"""Inventory HTTP boundary: one qualified repository, exact scopes and real ACLs.

No schema creation, legacy promotion or global externalId joins happen here.
The share route may provide a server-resolved scope; a query parameter cannot.
"""

import gzip
import hashlib
import io
import json
import os
import threading
from collections import OrderedDict

from flask import Response, current_app, g, jsonify, request

from db import get_db_connection, resolve_project_id
from inventory_identity import (
    IDENTITY_FIELDS, IdentityError, InventoryIdentityRepository, element_key,
    source_identity,
)


IDENTITY_FORMAT = "scope-lineage-external-v1"


def identity_error_response(exc):
    code = exc.code
    status = 400
    if code in {"FORBIDDEN_SCOPE", "UNRESOLVED_SCOPE"}:
        status = 403
    elif code == "AUTH_REQUIRED":
        status = 401
    elif code in {"ELEMENT_NOT_FOUND", "NOT_FOUND", "IDENTITY_NOT_FOUND", "LEGACY_NOT_FOUND"}:
        status = 404
    elif code in {"LEGACY_AMBIGUOUS", "STALE_SNAPSHOT", "SNAPSHOT_CONFLICT",
                  "IDENTITY_CONFLICT", "INVENTORY_REEXTRACTION_REQUIRED",
                  "NO_PROMOTION", "STALE_GENERATION", "STALE_ACTIVE_URN", "SNAPSHOT_CONTENT_CONFLICT",
                  "LEGACY_USER_DATA_PENDING"}:
        status = 409
    messages = {
        "LEGACY_AMBIGUOUS": "La identidad es ambigua. Seleccione el elemento con su Source y frente.",
        "INVENTORY_REEXTRACTION_REQUIRED": "El inventario necesita reextracción cualificada antes de consultarse. Los datos anteriores se conservan.",
        "FORBIDDEN_SCOPE": "No tiene acceso a este frente.",
        "UNRESOLVED_SCOPE": "No se pudo verificar la obra de este frente.",
        "AUTH_REQUIRED": "Autenticación requerida.",
        "IDENTITY_CONFLICT": "Las referencias de identidad de la petición no coinciden.",
        "LEGACY_USER_DATA_PENDING": "Este frente tiene metadata humana anterior sin migrar. No se muestra el inventario a medias: sus datos siguen guardados.",
    }
    # Domain details may contain candidates from other scopes: never serialize them. La única excepción son
    # los modelos sin inventario de `_ensure_readable`, que salen del `model_config` del frente ya autorizado.
    if code == "INVENTORY_REEXTRACTION_REQUIRED" and (exc.details or {}).get("modelos"):
        modelos = [str(m) for m in exc.details["modelos"]][:20]
        lista = ", ".join(modelos)
        return jsonify({"error": f"El inventario de {lista} no está listo. El resto se conserva: "
                                 f"reextráelo desde «⋯ → Reextraer inventario» de ese modelo.",
                        "code": code, "modelos": modelos}), status
    return jsonify({"error": messages.get(code, "No se pudo completar la operación de Inventory."),
                    "code": code}), status


def _unavailable(exc):
    current_app.logger.error("Inventory unavailable (%s)", type(exc).__name__)
    return jsonify({"error": "Inventory no está disponible. No se ha aplicado ningún cambio.",
                    "code": "INVENTORY_UNAVAILABLE"}), 503


def authorize_scope(conn, scope_id, *, forced_scope=None, lock=False):
    """Resolve authority from project references/config, never from element data."""
    if not isinstance(scope_id, str) or not scope_id or scope_id == "global":
        raise IdentityError("INVALID_SCOPE")
    if forced_scope is not None:
        if scope_id != forced_scope:
            raise IdentityError("FORBIDDEN_SCOPE")
        return resolve_project_id(scope_id)
    user = getattr(g, "current_user", None) or {}
    if not user:
        raise IdentityError("AUTH_REQUIRED")
    project_id = resolve_project_id(scope_id)
    if not project_id:
        raise IdentityError("UNRESOLVED_SCOPE")
    if user.get("role") != "admin":
        with conn.cursor() as cursor:
            cursor.execute(
                "SELECT 1 FROM project_users WHERE project_id=%s AND user_id=%s"
                + (" FOR SHARE" if lock else ""), (project_id, user.get("id")))
            if not cursor.fetchone():
                raise IdentityError("FORBIDDEN_SCOPE")
    return str(project_id)


def _known_scopes(conn):
    with conn.cursor() as cursor:
        cursor.execute("""
            SELECT scope_id FROM inventory_identity_b1.sources
            UNION SELECT app_project_id FROM public.model_config WHERE app_project_id IS NOT NULL
            UNION SELECT model_urn FROM public.inventory_assets WHERE model_urn IS NOT NULL
        """)
        return sorted({row[0] for row in cursor.fetchall() if row[0] and row[0] not in ("global", "__cmp__")})


def _authorized_scopes(conn):
    result = []
    if not getattr(g, "current_user", None):
        raise IdentityError("AUTH_REQUIRED")
    for scope in _known_scopes(conn):
        try:
            authorize_scope(conn, scope)
            result.append(scope)
        except IdentityError as exc:
            if exc.code not in {"FORBIDDEN_SCOPE", "UNRESOLVED_SCOPE"}:
                raise
    return result


def _read_scopes(conn, forced_scope):
    if forced_scope is not None:
        authorize_scope(conn, forced_scope, forced_scope=forced_scope)
        return [forced_scope]
    scope = request.args.get("model_urn")
    requested_project = request.args.get("project_id")
    project_id = None
    if requested_project:
        project_id = authorize_scope(conn, requested_project)
    if scope and scope != "global":
        actual_project = authorize_scope(conn, scope)
        if project_id is not None and actual_project != project_id:
            raise IdentityError("IDENTITY_CONFLICT")
        return [scope]  # Exact equality, no LIKE/case folding/front suffix guessing.
    scopes = _authorized_scopes(conn)
    return [s for s in scopes if project_id is None or str(resolve_project_id(s)) == project_id]


def _ensure_readable(conn, scopes):
    """Never represent unmigrated native inventory as a successful empty result.

    This is a read-readiness check, NOT evidence to promote human legacy rows.
    Operational legacy promotion is disabled in the repository independently.
    """
    with conn.cursor() as cursor:
        for scope in scopes:
            cursor.execute("SELECT source_lineage,active_urn,generation FROM inventory_identity_b1.sources WHERE scope_id=%s", (scope,))
            sources = {row[0]: (row[1], row[2]) for row in cursor.fetchall()}
            cursor.execute("SELECT urn,item_id,name FROM public.model_config WHERE app_project_id=%s", (scope,))
            configured = cursor.fetchall()
            # Se revisan todos antes de negarse, para decir CUÁLES faltan (26-nov-2026, rendimiento/05 §7):
            # «necesita reextracción» sin nombre obligaba a adivinar qué modelo del frente lo bloqueaba.
            faltan = []
            for urn, item_id, nombre in configured:
                try:
                    version, lineage = source_identity(urn, item_id=item_id or None)
                except IdentityError:
                    faltan.append(nombre or urn)
                    continue
                if sources.get(lineage, (None,))[0] != version:
                    faltan.append(nombre or urn)
            if faltan:
                raise IdentityError("INVENTORY_REEXTRACTION_REQUIRED", modelos=faltan)
            if configured:
                # Current model_config is the declared read scope, not proof of
                # all historical Sources. Orphan legacy rows remain untouched
                # and cannot veto complete, qualified current snapshots or be
                # silently promoted into them. Human promotion stays disabled.
                continue
            cursor.execute("SELECT DISTINCT source_urn FROM public.inventory_assets WHERE model_urn=%s", (scope,))
            for (urn,) in cursor.fetchall():
                try:
                    _, lineage = source_identity(urn)
                except IdentityError as exc:
                    raise IdentityError("INVENTORY_REEXTRACTION_REQUIRED") from exc
                state = sources.get(lineage)
                # A tombstone from explicit removal is known absence, not missing data.
                if state is None or (state[0] is None and state[1] == 0):
                    raise IdentityError("INVENTORY_REEXTRACTION_REQUIRED")
        _ensure_no_hidden_legacy_user_data(conn, scopes)


def _ensure_no_hidden_legacy_user_data(conn, scopes):
    """Serving an element without its legacy human metadata is a false success.

    The canonical projection joins inventory_identity_b1.user_data. A legacy row
    in public.asset_user_data that is attributable to this scope AND matches an
    element now served canonically would simply stop appearing, with 200 and no
    signal: the value is still in the database and gone from the screen. That is
    not promotion pending, it is data the reader believes was never there.

    So the read fails closed instead. It does NOT promote: promotion needs
    demonstrated coverage and stays disabled. Rows that cannot be attributed to
    a scope -- model_urn NULL, the shape of the seven unresolved production
    rows -- are NOT counted here: they are already quarantined by absence of
    identity, and blocking every scope on them would be fail-closed against
    nothing. Once a row is promoted for its triple, it is served and no longer
    withheld.
    """
    with conn.cursor() as cursor:
        cursor.execute("SELECT to_regclass('public.asset_user_data')")
        if cursor.fetchone()[0] is None:
            return
        for scope in scopes:
            cursor.execute("""
                SELECT COUNT(*) FROM public.asset_user_data a
                 WHERE a.model_urn = %s
                   AND EXISTS (SELECT 1 FROM inventory_identity_b1.elements e
                                WHERE e.scope_id = a.model_urn AND e.external_id = a.external_id)
                   AND NOT EXISTS (SELECT 1 FROM inventory_identity_b1.user_data u
                                    WHERE u.scope_id = a.model_urn AND u.external_id = a.external_id)
            """, (scope,))
            if cursor.fetchone()[0]:
                raise IdentityError("LEGACY_USER_DATA_PENDING")


# ── Inventario «una vez por revisión» (20-oct-2026, docs/rendimiento/01 §P1) ──
# Medido en producción: el inventario del Canal (19.889 filas, 66,5 MB) tardaba 8,4 s hasta el primer
# byte, casi todo gzip nivel 9 sobre el cuerpo entero, y cada petición pedía ~340 MB. Se repetía para
# cada usuario aunque nada hubiera cambiado: 3–4 a la vez tras «Actualizar modelos» bastaban para un
# OOM en 2 GB. Ahora el cuerpo comprimido se guarda por (scopes, include_props) junto con la clave de
# su estado; mientras la clave no cambie, todos reciben esos mismos bytes. La autorización y la
# comprobación de lectura (_read_scopes, _ensure_readable) siguen corriendo en CADA petición.
# Si llegan varias a la vez sin caché, solo una construye; las demás esperan y reutilizan.
_GZIP_NIVEL = 6  # nivel 9 costaba ~4× más CPU por un 7 % menos de bytes
_CACHE_MAX_BYTES = int(os.getenv("INVENTORY_CACHE_MB", "128")) * 1024 * 1024
_cache = OrderedDict()  # (scopes, include_props) -> (clave_de_estado, cuerpo_gzip)
_cache_bytes = 0
_cache_lock = threading.Lock()
_construcciones = {}  # (scopes, include_props) -> threading.Lock: una sola construcción a la vez


def _revision_state(conn, scopes):
    """Lo que ya publica /api/inventory/version: el navegador decide su caché con esto."""
    with conn.cursor() as cursor:
        cursor.execute("""SELECT scope_id,source_lineage,active_urn,generation
            FROM inventory_identity_b1.sources WHERE scope_id=ANY(%s)
            ORDER BY scope_id,source_lineage""", (scopes,))
        states = cursor.fetchall()
        cursor.execute("""SELECT count(*),max(o.updated_at) FROM inventory_identity_b1.occurrences o
            JOIN inventory_identity_b1.sources s USING(scope_id,source_lineage)
            WHERE o.scope_id=ANY(%s) AND o.source_urn=s.active_urn""", (scopes,))
        count, last_updated = cursor.fetchone()
        cursor.execute("SELECT max(updated_at) FROM inventory_identity_b1.user_data WHERE scope_id=ANY(%s)", (scopes,))
        user_updated = cursor.fetchone()[0]
    # La versión de las reglas de la capa «plata» entra en la huella (29-nov-2026, inventario_derivado.py): una
    # regla nueva cambia lo que se sirve sin cambiar el bronce, y sin esto la caché del navegador y la del servidor
    # seguirían sirviendo lo de antes.
    from inventario_derivado import VERSION_DE_REGLAS
    partes = [IDENTITY_FORMAT, states, str(last_updated), str(user_updated)]
    if VERSION_DE_REGLAS:
        partes.append({"reglas": VERSION_DE_REGLAS})
    revision = hashlib.sha256(json.dumps(partes, sort_keys=True, default=str).encode()).hexdigest()
    return count, user_updated, revision


def _clave_de_cache(conn, scopes, include_props):
    """Más estricta que la revisión del navegador: añade cuántas filas de usuario hay (un borrado no
    mueve max(updated_at)) y qué instantáneas son visibles (las lee get_inventory)."""
    _count, _user_updated, revision = _revision_state(conn, scopes)
    with conn.cursor() as cursor:
        cursor.execute("SELECT count(*) FROM inventory_identity_b1.user_data WHERE scope_id=ANY(%s)", (scopes,))
        user_rows = cursor.fetchone()[0]
        cursor.execute("""SELECT count(*), count(*) FILTER (WHERE read_visible)
            FROM inventory_identity_b1.snapshots WHERE scope_id=ANY(%s)""", (scopes,))
        snapshots = cursor.fetchone()
    return (revision, user_rows, tuple(snapshots), tuple(scopes), include_props)


def _cache_get(ranura, clave):
    with _cache_lock:
        guardado = _cache.get(ranura)
        if guardado and guardado[0] == clave:
            _cache.move_to_end(ranura)
            return guardado[1]
    return None


def _cache_put(ranura, clave, cuerpo):
    global _cache_bytes
    with _cache_lock:
        anterior = _cache.pop(ranura, None)
        if anterior:
            _cache_bytes -= len(anterior[1])
        if len(cuerpo) > _CACHE_MAX_BYTES:
            return
        _cache[ranura] = (clave, cuerpo)
        _cache_bytes += len(cuerpo)
        while _cache_bytes > _CACHE_MAX_BYTES and _cache:
            _, (_, viejo) = _cache.popitem(last=False)
            _cache_bytes -= len(viejo)


def _construir_cuerpo(scopes, include_props):
    """El inventario ya comprimido, escrito fila a fila (11-nov-2026, docs/rendimiento/02).

    Antes se juntaban todas las filas, luego su JSON entero y luego el gzip: medido, ~17 MB de memoria por
    cada 1.000 elementos. El JSON de una lista es «[» + sus elementos separados por «,» + «]», así que
    escribiendo cada fila al compresor según llega de la base sale la misma lista y en memoria solo queda
    lo comprimido.

    UNA FILA POR LÍNEA. Entre fila y fila va un salto de línea, que en JSON es espacio en blanco: quien lo
    lea entero (`JSON.parse`, `json.loads`) obtiene la misma lista de siempre, y el visor puede leerlo línea
    a línea sin tener nunca el texto entero en memoria (frontend-react/src/lib/inventarioPorFilas.js). Medido en
    Chrome: por encima de ~512 MB de JSON el texto entero no cabe en una cadena y el inventario no cargaba.
    Dentro de una fila no hay saltos de línea: json.dumps los escribe escapados.
    """
    from inventario_derivado import derivar_fila   # capa «plata»: lo interpretado, al servir (bronce intacto)
    salto = bytes([10])
    salida = io.BytesIO()
    with gzip.GzipFile(fileobj=salida, mode="wb", compresslevel=_GZIP_NIVEL, mtime=0) as comprimido:
        comprimido.write(b"[" + salto)
        primera = True
        with get_db_connection() as conn:
            repo = InventoryIdentityRepository(conn)
            for scope in scopes:
                # Las reglas necesitan las propiedades. Pedido SIN propiedades (include_props=false: solo lo usan
                # guiones de diagnóstico, ninguna pantalla) se sirve como siempre, sin reglas: por contrato ese
                # modo no las lee de la base (tests/test_inventario_por_revision.py).
                for row in repo.iter_inventory(scope, allowed_scopes=scopes, include_props=include_props):
                    if derivar_fila(row) is None:
                        continue                   # un eje MEP de Navisworks: no es una pieza (inventario_derivado)
                    if not primera:
                        comprimido.write(b",")
                    comprimido.write(json.dumps(row, ensure_ascii=False, separators=(",", ":"),
                                                default=str).encode("utf-8"))
                    comprimido.write(salto)
                    primera = False
        comprimido.write(b"]")
    return salida.getvalue()


def read_inventory_request(*, forced_scope=None):
    try:
        include_props = request.args.get("include_props", "true").lower() == "true"
        with get_db_connection() as conn:
            scopes = _read_scopes(conn, forced_scope)
            _ensure_readable(conn, scopes)
            clave = _clave_de_cache(conn, scopes, include_props)
        # La conexión vuelve al pool antes de esperar a otra construcción.
        ranura = (tuple(scopes), include_props)
        cuerpo = _cache_get(ranura, clave)
        origen = "hit"
        if cuerpo is None:
            with _cache_lock:
                cerrojo = _construcciones.setdefault(ranura, threading.Lock())
            with cerrojo:
                cuerpo = _cache_get(ranura, clave)  # otra petición pudo construirlo mientras esperábamos
                if cuerpo is None:
                    cuerpo = _construir_cuerpo(scopes, include_props)
                    _cache_put(ranura, clave, cuerpo)
                    origen = "miss"
        acepta_gzip = "gzip" in request.accept_encodings
        response = Response(cuerpo if acepta_gzip else gzip.decompress(cuerpo),
                            content_type="application/json; charset=utf-8")
        if acepta_gzip:
            response.headers["Content-Encoding"] = "gzip"
        response.headers["Vary"] = "Accept-Encoding"
        response.headers["Cache-Control"] = "private, no-store"
        response.headers["X-Inventory-Identity"] = IDENTITY_FORMAT
        response.headers["X-Inventory-Cache"] = origen
        return response
    except IdentityError as exc:
        return identity_error_response(exc)
    except Exception as exc:
        return _unavailable(exc)


def inventory_version_request(*, forced_scope=None):
    try:
        with get_db_connection() as conn:
            scopes = _read_scopes(conn, forced_scope)
            _ensure_readable(conn, scopes)
            count, user_updated, revision = _revision_state(conn, scopes)
        # Existing clients compare these three keys; include pointer/generation in
        # last_updated so same-count version switches cannot keep a stale cache.
        return jsonify({"count": count, "last_updated": revision,
                        "user_updated": str(user_updated) if user_updated else "",
                        "identity_format": IDENTITY_FORMAT, "revision": revision})
    except IdentityError as exc:
        return identity_error_response(exc)
    except Exception as exc:
        return _unavailable(exc)


def _qualified_identity(repo, conn, value, declarations, allowed):
    if not isinstance(value, dict) or any(k not in value for k in IDENTITY_FIELDS):
        raise IdentityError("INCOMPLETE_IDENTITY")
    identity = {k: value[k] for k in IDENTITY_FIELDS}
    project_id = authorize_scope(conn, identity["scope_id"], lock=True)
    allowed.add(identity["scope_id"])
    for declaration in (value, declarations):
        for key in IDENTITY_FIELDS:
            if key in declaration and declaration[key] != identity[key]:
                raise IdentityError("IDENTITY_CONFLICT")
        if "element_key" in declaration and declaration["element_key"] != element_key(**identity):
            raise IdentityError("IDENTITY_CONFLICT")
        for alias in ("scope", "scope_urn", "project"):
            if alias in declaration and declaration[alias] != identity["scope_id"]:
                raise IdentityError("IDENTITY_CONFLICT")
        if "project_id" in declaration and str(declaration["project_id"]) != project_id:
            raise IdentityError("IDENTITY_CONFLICT")
        if "externalId" in declaration and declaration["externalId"] != identity["external_id"]:
            raise IdentityError("IDENTITY_CONFLICT")
        if "model_urn" in declaration and declaration["model_urn"] != identity["scope_id"]:
            # Full rows historically use model_urn=source_urn, lite rows=scope.
            if declaration.get("source_urn") != declaration["model_urn"]:
                raise IdentityError("IDENTITY_CONFLICT")
        if "source_urn" in declaration:
            version, lineage = source_identity(declaration["source_urn"])
            if lineage != identity["source_lineage"]:
                raise IdentityError("IDENTITY_CONFLICT")
            with conn.cursor() as cursor:
                cursor.execute("SELECT active_urn FROM inventory_identity_b1.sources WHERE scope_id=%s AND source_lineage=%s",
                               (identity["scope_id"], lineage))
                row = cursor.fetchone()
            if not row or row[0] != version:
                raise IdentityError("STALE_SNAPSHOT")
    return identity


def patch_inventory_request(*, bulk=False):
    try:
        if not getattr(g, "current_user", None):
            raise IdentityError("AUTH_REQUIRED")
        data = request.get_json(silent=True)
        if not isinstance(data, dict) or not isinstance(data.get("fieldName"), str) or "fieldValue" not in data:
            raise IdentityError("INVALID_PATCH")
        with get_db_connection() as conn:
            repo = InventoryIdentityRepository(conn)
            allowed = set()
            qualified_key = "identities" if bulk else "identity"
            legacy_key = "external_ids" if bulk else "external_id"
            if qualified_key in data:
                values = data[qualified_key] if bulk else [data[qualified_key]]
                if not isinstance(values, list) or not values or len(values) > 10000:
                    raise IdentityError("INVALID_IDENTITIES")
                identities = [_qualified_identity(repo, conn, value, data, allowed) for value in values]
                if bulk and legacy_key in data and data[legacy_key] != [i["external_id"] for i in identities]:
                    raise IdentityError("IDENTITY_CONFLICT")
            else:
                if "source_lineage" in data or "element_key" in data or "source_urn" in data:
                    raise IdentityError("INCOMPLETE_IDENTITY")
                external_ids = data.get(legacy_key) if bulk else [data.get(legacy_key)]
                if not isinstance(external_ids, list) or not external_ids or len(external_ids) > 10000:
                    raise IdentityError("INVALID_IDENTITIES")
                # Uniqueness and the eventual write must see the same Source
                # universe. Publications take the shared counterpart; a rival
                # cannot appear between legacy resolution and the atomic bulk.
                with conn.cursor() as cursor:
                    cursor.execute("SELECT pg_advisory_xact_lock(hashtextextended(%s,0))",
                                   ("inventory_identity_b1:legacy-promotion",))
                allowed.update(_authorized_scopes(conn))
                declared_scope = data.get("scope_id")
                if declared_scope is not None:
                    authorize_scope(conn, declared_scope, lock=True)
                identities = [repo.resolve_legacy_identity(ext, allowed_scopes=allowed,
                              scope_id=declared_scope, active_only=False) for ext in external_ids]
                for identity in identities:
                    authorize_scope(conn, identity["scope_id"], lock=True)
            result = repo.bulk_update(identities, data["fieldName"], data["fieldValue"], allowed_scopes=allowed)
            conn.commit()  # No partial success: every identity, ACL and write share this transaction.
        return jsonify({"status": "ok", **result})
    except IdentityError as exc:
        return identity_error_response(exc)
    except Exception as exc:
        return _unavailable(exc)


def inventory_schema_request():
    try:
        with get_db_connection() as conn:
            scopes = _read_scopes(conn, None)
            _ensure_readable(conn, scopes)
            repo = InventoryIdentityRepository(conn)
            keys = set()
            sampled = 0
            for scope in scopes:
                # Fila a fila: para mirar 2.000 elementos no se trae el frente entero (docs/rendimiento/02).
                for row in repo.iter_inventory(scope, allowed_scopes=scopes):
                    from inventario_derivado import derivar_fila
                    if derivar_fila(row) is None:
                        continue                   # el esquema, de las mismas piezas que se sirven
                    for category, values in row["properties"].items():
                        if isinstance(values, dict):
                            keys.update((category, name) for name in values)
                        else:
                            keys.add(("General", category))
                    sampled += 1
                    if sampled >= 2000:
                        break
                if sampled >= 2000:
                    break
        schema = [{"id": f"{category}::{name}", "name": name, "category": category}
                  for category, name in sorted(keys)]
        defaults = [
            ("Item::Category", "Revit Category (EN)", "System"),
            ("Elemento::Categoría", "Revit Category (ES)", "System"),
            ("Datos de identidad::Categoría", "Revit Category (ID)", "System"),
            ("__category__::__category__", "Revit Category (Native)", "System"),
            ("Standard::Revit Categories", "Revit Categories", "Standard"),
            ("Item::Type", "Revit Type", "System"),
            ("Standard::Sources", "Sources", "Standard"),
            ("System::Tandem Category", "Tandem Category", "System"),
        ]
        present = {item["id"] for item in schema}
        schema.extend({"id": key, "name": name, "category": category}
                      for key, name, category in defaults if key not in present)
        return jsonify({"schema": schema, "identity_format": IDENTITY_FORMAT})
    except IdentityError as exc:
        return identity_error_response(exc)
    except Exception as exc:
        return _unavailable(exc)
