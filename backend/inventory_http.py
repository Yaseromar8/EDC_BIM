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
import time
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
                  "LEGACY_USER_DATA_PENDING", "INVENTORY_PIECE_STALE", "INVENTORY_PER_MODEL_UNAVAILABLE"}:
        status = 409
    messages = {
        "LEGACY_AMBIGUOUS": "La identidad es ambigua. Seleccione el elemento con su Source y frente.",
        "INVENTORY_REEXTRACTION_REQUIRED": "El inventario necesita reextracción cualificada antes de consultarse. Los datos anteriores se conservan.",
        "FORBIDDEN_SCOPE": "No tiene acceso a este frente.",
        "UNRESOLVED_SCOPE": "No se pudo verificar la obra de este frente.",
        "AUTH_REQUIRED": "Autenticación requerida.",
        "IDENTITY_CONFLICT": "Las referencias de identidad de la petición no coinciden.",
        "LEGACY_USER_DATA_PENDING": "Este frente tiene metadata humana anterior sin migrar. No se muestra el inventario a medias: sus datos siguen guardados.",
        "INVENTORY_PIECE_STALE": "El inventario de ese modelo cambió mientras se pedía. Vuelva a pedir la lista de modelos.",
        "INVENTORY_PER_MODEL_UNAVAILABLE": "Este frente no se puede leer por modelos; use el inventario del frente entero.",
        "INVALID_PIECE": "Falta el frente, el linaje o la huella del modelo pedido.",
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
    # MODELOS PENDIENTES (29-nov-2026, docs/rendimiento/13, Fase C). La regla de esta función NO cambia: con un
    # modelo sin inventario se niega (409). Lo que añade es, en el error, qué se podría servir sin ese modelo
    # (`exc.parcial`); solo la lectura (`_lectura`) lo usa. Las escrituras siguen como siempre.
    faltan = []
    excluir = {}      # frente -> linajes cuya versión con inventario NO es la del modelo configurado
    listos = 0
    with conn.cursor() as cursor:
        for scope in scopes:
            cursor.execute("SELECT source_lineage,active_urn,generation FROM inventory_identity_b1.sources WHERE scope_id=%s", (scope,))
            sources = {row[0]: (row[1], row[2]) for row in cursor.fetchall()}
            cursor.execute("SELECT urn,item_id,name FROM public.model_config WHERE app_project_id=%s", (scope,))
            configured = cursor.fetchall()
            # Se revisan todos antes de negarse, para decir CUÁLES faltan (26-nov-2026, rendimiento/05 §7):
            # «necesita reextracción» sin nombre obligaba a adivinar qué modelo del frente lo bloqueaba.
            pendientes, servidos = set(), set()
            for urn, item_id, nombre in configured:
                try:
                    version, lineage = source_identity(urn, item_id=item_id or None)
                except IdentityError:
                    faltan.append(nombre or urn)
                    continue
                if sources.get(lineage, (None,))[0] != version:
                    faltan.append(nombre or urn)
                    pendientes.add(lineage)
                else:
                    servidos.add(lineage)
                    listos += 1
            # Si el modelo pendiente tiene inventario de OTRA versión, esas filas no se sirven: serían las
            # propiedades de la versión vieja pegadas a las piezas de la nueva.
            if pendientes - servidos:
                excluir[scope] = frozenset(pendientes - servidos)
            if configured:
                # Current model_config is the declared read scope, not proof of
                # all historical Sources. Orphan legacy rows remain untouched
                # and cannot veto complete, qualified current snapshots or be
                # silently promoted into them. Human promotion stays disabled.
                continue
            # Frente sin model_config (antiguo): sin lectura parcial, como siempre.
            nombres = {"modelos": list(faltan)} if faltan else {}
            cursor.execute("SELECT DISTINCT source_urn FROM public.inventory_assets WHERE model_urn=%s", (scope,))
            for (urn,) in cursor.fetchall():
                try:
                    _, lineage = source_identity(urn)
                except IdentityError as exc:
                    raise IdentityError("INVENTORY_REEXTRACTION_REQUIRED", **nombres) from exc
                state = sources.get(lineage)
                # A tombstone from explicit removal is known absence, not missing data.
                if state is None or (state[0] is None and state[1] == 0):
                    raise IdentityError("INVENTORY_REEXTRACTION_REQUIRED", **nombres)
    if faltan:
        exc = IdentityError("INVENTORY_REEXTRACTION_REQUIRED", modelos=faltan)
        # Parcial solo si queda ALGO que servir: un frente sin ningún modelo listo sigue siendo un 409, nunca un
        # «200 vacío» que parezca un inventario sin piezas.
        exc.parcial = {"modelos": list(faltan), "excluir": excluir} if listos else None
        raise exc
    _ensure_no_hidden_legacy_user_data(conn, scopes)


def _lectura(conn, scopes):
    """La comprobación de LECTURA (inventario, versión, esquema): None si todo el frente está listo; si falta algún
    modelo pero otros están listos, qué falta y qué filas no servir. Las escrituras no pasan por aquí.

    Hasta el 29-nov-2026 un solo modelo sin inventario dejaba el frente entero sin inventario: con los NWC del
    hospital, uno recién subido bloqueaba todos los demás. Ahora se sirven los listos y se dice cuáles faltan.
    """
    try:
        _ensure_readable(conn, scopes)
        return None
    except IdentityError as exc:
        parcial = getattr(exc, "parcial", None)
        if exc.code != "INVENTORY_REEXTRACTION_REQUIRED" or not parcial:
            raise
        # La misma guardia que la lectura completa: nada de metadata humana anterior escondida.
        _ensure_no_hidden_legacy_user_data(conn, scopes)
        return parcial


def _huella_parcial(revision, parcial):
    """La revisión de una lectura parcial no es la de la completa: cuando el modelo pendiente llega, cambia."""
    if not parcial:
        return revision
    excluir = sorted((s, sorted(ls)) for s, ls in parcial["excluir"].items())
    partes = [revision, {"pendientes": sorted(map(str, parcial["modelos"])), "excluir": excluir}]
    return hashlib.sha256(json.dumps(partes, sort_keys=True).encode()).hexdigest()


def _cabecera_pendientes(parcial):
    """Los nombres van en JSON ASCII (las tildes, escapadas): una cabecera HTTP no las lleva con seguridad."""
    return json.dumps([str(m) for m in parcial["modelos"]][:50], ensure_ascii=True)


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
        # SIN LEER TODAS LAS FILAS (29-nov-2026, docs/rendimiento/19, migración 53). Antes: count(*) y
        # max(updated_at) sobre TODAS las filas activas del frente. Con el hospital (~193.000 filas de ~200
        # propiedades) pasaba de los 30 s del statement_timeout y el inventario del frente entero respondía 503.
        # Mismos dos valores, exactos: cuántas filas tiene cada versión activa lo guarda su instantánea sellada
        # (`snapshots.row_count`; las filas de una instantánea no se borran ni se añaden), y la última edición de
        # cada versión (un renombrado escribe en `occurrences`) es una entrada del índice de la migración 53.
        cursor.execute("""SELECT COALESCE(sum(x.row_count),0), max(u.ultima)
            FROM inventory_identity_b1.sources s
            JOIN inventory_identity_b1.snapshots x
              ON x.scope_id=s.scope_id AND x.source_lineage=s.source_lineage AND x.source_urn=s.active_urn
            CROSS JOIN LATERAL (SELECT max(o.updated_at) AS ultima FROM inventory_identity_b1.occurrences o
                WHERE o.scope_id=s.scope_id AND o.source_lineage=s.source_lineage AND o.source_urn=s.active_urn) u
            WHERE s.scope_id=ANY(%s)""", (scopes,))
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


def _construir_cuerpo(scopes, include_props, excluir=None):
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
    def filas(repo):
        for scope in scopes:
            # Las reglas necesitan las propiedades. Pedido SIN propiedades (include_props=false: solo lo usan
            # guiones de diagnóstico, ninguna pantalla) se sirve como siempre, sin reglas: por contrato ese
            # modo no las lee de la base (tests/test_inventario_por_revision.py).
            fuera = (excluir or {}).get(scope) or ()
            for row in repo.iter_inventory(scope, allowed_scopes=scopes, include_props=include_props):
                if fuera and row.get("source_lineage") in fuera:
                    continue                       # modelo pendiente: su inventario es de otra versión (Fase C)
                yield row
    return _gzip_de_filas(filas)


def _gzip_de_filas(filas, transformar=None):
    """La lista JSON comprimida, una fila por línea (el formato de `_construir_cuerpo`), con la capa «plata»
    aplicada. `filas(repo)` da las filas leídas de la base; la conexión sigue abierta mientras se recorren.
    `transformar(fila)`, si se da, va DESPUÉS de la capa plata (la pieza estrecha, docs/rendimiento/21)."""
    from inventario_derivado import derivar_fila   # capa «plata»: lo interpretado, al servir (bronce intacto)
    salto = bytes([10])
    salida = io.BytesIO()
    with gzip.GzipFile(fileobj=salida, mode="wb", compresslevel=_GZIP_NIVEL, mtime=0) as comprimido:
        comprimido.write(b"[" + salto)
        primera = True
        with get_db_connection() as conn:
            repo = InventoryIdentityRepository(conn)
            for row in filas(repo):
                if derivar_fila(row) is None:
                    continue                       # un eje MEP de Navisworks: no es una pieza (inventario_derivado)
                if transformar is not None:
                    row = transformar(row)
                if not primera:
                    comprimido.write(b",")
                comprimido.write(json.dumps(row, ensure_ascii=False, separators=(",", ":"),
                                            default=str).encode("utf-8"))
                comprimido.write(salto)
                primera = False
        comprimido.write(b"]")
    return salida.getvalue()


def read_inventory_request(*, forced_scope=None):
    # Por modelo (docs/rendimiento/15), por la MISMA ruta y no por dos nuevas, como el manifiesto y las teselas del
    # lector: `?modelos=1` es la lista con las huellas y `?linaje=&huella=` una pieza. Mismas guardias de sesión y
    # perímetro, y el techo de rutas del perfil portal (tests/test_perfil_portal.py) no se mueve.
    if request.args.get("linaje") is not None or request.args.get("huella") is not None:
        return inventory_piece_request(forced_scope=forced_scope)
    if request.args.get("modelos") is not None:
        if request.args.get("columnas") is not None:      # columnas de todo el frente (docs/visor/90)
            return inventory_columns_request(forced_scope=forced_scope)
        return inventory_models_request(forced_scope=forced_scope)
    try:
        include_props = request.args.get("include_props", "true").lower() == "true"
        with get_db_connection() as conn:
            scopes = _read_scopes(conn, forced_scope)
            parcial = _lectura(conn, scopes)
            clave = _clave_de_cache(conn, scopes, include_props)
            if parcial:
                clave = (clave, _huella_parcial("", parcial))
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
                    cuerpo = (_construir_cuerpo(scopes, include_props, excluir=parcial["excluir"]) if parcial
                              else _construir_cuerpo(scopes, include_props))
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
        if parcial:
            response.headers["X-Inventario-Pendiente"] = _cabecera_pendientes(parcial)
        return response
    except IdentityError as exc:
        return identity_error_response(exc)
    except Exception as exc:
        return _unavailable(exc)


def inventory_version_request(*, forced_scope=None):
    try:
        with get_db_connection() as conn:
            scopes = _read_scopes(conn, forced_scope)
            parcial = _lectura(conn, scopes)
            count, user_updated, revision = _revision_state(conn, scopes)
            revision = _huella_parcial(revision, parcial)
        # Existing clients compare these three keys; include pointer/generation in
        # last_updated so same-count version switches cannot keep a stale cache.
        cuerpo = {"count": count, "last_updated": revision,
                  "user_updated": str(user_updated) if user_updated else "",
                  "identity_format": IDENTITY_FORMAT, "revision": revision}
        if parcial:
            cuerpo["pendientes"] = [str(m) for m in parcial["modelos"]][:50]   # el visor avisa, sin bloquear
        return jsonify(cuerpo)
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
            parcial = _lectura(conn, scopes)
            excluir = parcial["excluir"] if parcial else {}
            repo = InventoryIdentityRepository(conn)
            keys = set()
            sampled = 0
            for scope in scopes:
                # Fila a fila: para mirar 2.000 elementos no se trae el frente entero (docs/rendimiento/02).
                for row in repo.iter_inventory(scope, allowed_scopes=scopes):
                    from inventario_derivado import derivar_fila
                    if row.get("source_lineage") in (excluir.get(scope) or ()):
                        continue                   # modelo pendiente (Fase C): no se describe lo que no se sirve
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


# ── INVENTARIO POR MODELO (29-nov-2026, docs/rendimiento/15) ─────────────────────────────────────────────────────
# Medido para el hospital completo (doc 14): 300.000 piezas son 41 s de CPU para armar el cuerpo del frente (de 2 a
# 4 minutos en Render, con el corte a los 300 s) y 95 MB por usuario, y se repetía ENTERO con cualquier cambio de
# cualquier modelo. Pero la instantánea de cada modelo está SELLADA (identidad B1): lo único que cambia de un modelo
# es su metadata humana y su versión activa. Así que el inventario se sirve también por modelo, como piezas
# inmutables con huella, el patrón estándar de los recursos versionados:
#   GET /api/inventory?model_urn=<frente>&modelos=1  -> la lista: cada modelo con su huella (sin caché: barata)
#   GET /api/inventory?model_urn=<frente>&linaje=<L>&huella=<H>  -> las filas de ese modelo, gzip,
#       `Cache-Control: immutable` y ETag. Si la huella ya no es la vigente, 409 INVENTORY_PIECE_STALE.
# Las piezas, en el orden de la lista y leídas seguidas, son EXACTAMENTE el cuerpo de /api/inventory: mismo orden
# (frente, linaje, versión, elemento), mismos modelos (los pendientes de la Fase C no están), misma capa plata.
# La comprobación de lectura y la autorización corren en CADA petición, como en /api/inventory.

def _piezas(conn, scope, excluir=()):
    """Los modelos con inventario servible del frente, en el orden de `_construir_cuerpo`, con su huella."""
    from inventario_derivado import VERSION_DE_REGLAS
    with conn.cursor() as cursor:
        # Sin leer todas las filas (docs/rendimiento/19): cuántas, de la instantánea sellada; la última edición,
        # del índice de la migración 53. Mismos valores que el count(*)/max(updated_at) de antes.
        cursor.execute("""SELECT s.source_lineage, s.active_urn, s.generation,
                COALESCE((SELECT x.row_count FROM inventory_identity_b1.snapshots x
                  WHERE x.scope_id=s.scope_id AND x.source_lineage=s.source_lineage AND x.source_urn=s.active_urn), 0),
                (SELECT max(o.updated_at) FROM inventory_identity_b1.occurrences o
                  WHERE o.scope_id=s.scope_id AND o.source_lineage=s.source_lineage AND o.source_urn=s.active_urn),
                (SELECT count(*) FROM inventory_identity_b1.user_data u
                  WHERE u.scope_id=s.scope_id AND u.source_lineage=s.source_lineage),
                (SELECT max(u.updated_at) FROM inventory_identity_b1.user_data u
                  WHERE u.scope_id=s.scope_id AND u.source_lineage=s.source_lineage)
            FROM inventory_identity_b1.sources s
            WHERE s.scope_id=%s AND s.active_urn IS NOT NULL
            ORDER BY s.source_lineage""", (scope,))
        filas = cursor.fetchall()
        cursor.execute("SELECT urn,item_id,name FROM public.model_config WHERE app_project_id=%s", (scope,))
        configurados = cursor.fetchall()
    nombres = {}
    for urn, item_id, nombre in configurados:
        try:
            nombres.setdefault(source_identity(urn, item_id=item_id or None)[1], nombre or urn)
        except IdentityError:
            continue
    piezas = []
    for linaje, activa, generacion, n_filas, filas_al, n_humanas, humanas_al in filas:
        if linaje in excluir or not n_filas:
            continue                               # pendiente (Fase C) o sin filas: no hay pieza que servir
        partes = [IDENTITY_FORMAT, VERSION_DE_REGLAS, scope, linaje, activa, generacion,
                  n_filas, str(filas_al), n_humanas, str(humanas_al)]
        piezas.append({"scope_id": scope, "linaje": linaje, "source_urn": activa,
                       "nombre": nombres.get(linaje, linaje), "filas": n_filas,
                       "huella": hashlib.sha256(json.dumps(partes, default=str).encode()).hexdigest()})
    return piezas


def inventory_models_request(*, forced_scope=None):
    try:
        with get_db_connection() as conn:
            scopes = _read_scopes(conn, forced_scope)
            if "__cmp__" in scopes:
                raise IdentityError("INVENTORY_PER_MODEL_UNAVAILABLE")
            parcial = _lectura(conn, scopes)
            excluir = parcial["excluir"] if parcial else {}
            modelos = [p for scope in scopes for p in _piezas(conn, scope, excluir.get(scope) or ())]
        cuerpo = {"identity_format": IDENTITY_FORMAT, "modelos": modelos}
        if parcial:
            cuerpo["pendientes"] = [str(m) for m in parcial["modelos"]][:50]
        response = jsonify(cuerpo)
        response.headers["Cache-Control"] = "private, no-store"
        return response
    except IdentityError as exc:
        return identity_error_response(exc)
    except Exception as exc:
        return _unavailable(exc)


def _construir_pieza(scope, linaje, activa):
    version, del_linaje = source_identity(activa)
    if (version, del_linaje) != (activa, linaje):
        raise IdentityError("INVENTORY_PER_MODEL_UNAVAILABLE")   # nunca servir otra versión bajo esta huella
    return _gzip_de_filas(lambda repo: repo.iter_inventory(scope, allowed_scopes=[scope], source_urn=activa))


# ── PASO 3 · VISTAS DE UNA PIEZA (2-dic-2026, docs/rendimiento/21, inventario_columnas.py) ─────────────────────────
# Por la MISMA petición de pieza (`?linaje=&huella=`), con `&vista=`:
#   base                         las filas con solo las propiedades de base (las que el visor lee al abrir);
#   catalogo                     todas las columnas del modelo, con cuántas piezas tienen dato y si son número;
#   columnas&claves=["G::N",…]   esas columnas por pieza: una línea `[external_id, v1, …]` por pieza con algún dato.
# Las tres salen de las MISMAS filas que la pieza completa, con la capa plata aplicada antes; misma huella, mismas
# guardias. Sin `vista`, la pieza de siempre.
VISTAS_DE_PIEZA = ("base", "catalogo", "columnas")


def _filas_servidas(repo, scope, activa):
    from inventario_derivado import derivar_fila
    for row in repo.iter_inventory(scope, allowed_scopes=[scope], source_urn=activa):
        if derivar_fila(row) is not None:
            yield row


def _construir_vista(scope, linaje, activa, vista, claves=None):
    import inventario_columnas as ic
    version, del_linaje = source_identity(activa)
    if (version, del_linaje) != (activa, linaje):
        raise IdentityError("INVENTORY_PER_MODEL_UNAVAILABLE")
    if vista == "base":
        return _gzip_de_filas(lambda repo: repo.iter_inventory(scope, allowed_scopes=[scope], source_urn=activa),
                              transformar=ic.estrechar)
    salto = bytes([10])
    salida = io.BytesIO()
    with gzip.GzipFile(fileobj=salida, mode="wb", compresslevel=_GZIP_NIVEL, mtime=0) as comprimido:
        with get_db_connection() as conn:
            repo = InventoryIdentityRepository(conn)
            if vista == "catalogo":
                catalogo = ic.Catalogo()
                for row in _filas_servidas(repo, scope, activa):
                    catalogo.anadir(row)
                comprimido.write(json.dumps(catalogo.resultado(), ensure_ascii=False,
                                            separators=(",", ":")).encode("utf-8"))
            else:
                comprimido.write(json.dumps({"claves": claves}, ensure_ascii=False).encode("utf-8") + salto)
                for row in _filas_servidas(repo, scope, activa):
                    linea = ic.valores_de(row, claves)
                    if linea is not None:
                        comprimido.write(json.dumps(linea, ensure_ascii=False, separators=(",", ":"),
                                                    default=str).encode("utf-8") + salto)
    return salida.getvalue()


# ── VISTAS PREPARADAS Y GUARDADAS (2-dic-2026, docs/rendimiento/21 §E4) ──────────────────────────────────────────
# Medido en producción con Sechura (26 RVT): la primera apertura en estrecho tardó 100,6 s porque cada proceso del
# servidor preparaba, la primera vez que se le pedían, la vista base (hasta 15,8 s por modelo) y el catálogo (10,9 s),
# leyendo DOS veces el modelo entero de la base; y lo preparado vivía solo en la memoria de ESE proceso: otro proceso,
# un reinicio o un despliegue volvían a empezar. Ahora:
#   - base y catálogo salen de UNA lectura (`_construir_base_y_catalogo`);
#   - lo construido se guarda en GCS con la huella y la versión en el nombre (inmutable: una huella, unos bytes), y
#     cualquier proceso lo lee de ahí antes de construir;
#   - al terminar una extracción se preparan las dos (`preparar_vistas`), así nadie espera al abrir.
# Sin GCS (pruebas, local sin bucket) todo sigue funcionando: solo no se guarda.
_PREFIJO_VISTAS = "inventario-vistas"


def _etiqueta_de_vista(huella, vista, claves=None):
    import inventario_columnas as ic
    sufijo = ".%s.v%d" % (vista, ic.VERSION_COLUMNAS)
    if claves:
        sufijo += "." + hashlib.sha256(json.dumps(claves).encode()).hexdigest()[:16]
    return '"' + huella + sufijo + '"'


def _nombre_guardado(scope, linaje, etiqueta):
    carpeta = hashlib.sha256(json.dumps([scope, linaje]).encode()).hexdigest()[:24]
    return "%s/%s/%s.gz" % (_PREFIJO_VISTAS, carpeta, etiqueta.strip('"'))


# Si GCS falla (p. ej. 403 por la facturación del proyecto, 10-dic-2026), no se insiste: durante la pausa no se le
# pregunta y las columnas se sirven como sin GCS. Sin esto, cada modelo se construía, no se guardaba y se volvía a
# construir en cada pregunta, cargando la base sin terminar nunca.
_PAUSA_ALMACEN_S = float(os.getenv("INVENTORY_PAUSA_ALMACEN_S", "300"))
_almacen_pausado_hasta = 0.0


def _pausar_almacen():
    global _almacen_pausado_hasta
    if not _almacen_en_pausa():
        print("[inventario] almacén con fallos: %d s sin usarlo" % _PAUSA_ALMACEN_S)
    _almacen_pausado_hasta = time.monotonic() + _PAUSA_ALMACEN_S


def _almacen_en_pausa():
    return time.monotonic() < _almacen_pausado_hasta


def _bucket_de_vistas():
    nombre = os.environ.get("GCS_BUCKET_NAME")
    if not nombre or nombre == "TU_BUCKET_AQUI":
        return None
    from gcs_manager import get_storage_client
    return get_storage_client().bucket(nombre)


def _almacen_leer(nombre):
    """Los bytes guardados, o None (no está, o no hay GCS, o falló: se construye)."""
    try:
        bucket = _bucket_de_vistas()
        if bucket is None or _almacen_en_pausa():
            return None
        from google.cloud.exceptions import NotFound
        try:
            return bucket.blob(nombre).download_as_bytes()
        except NotFound:
            return None
    except Exception as exc:
        print("[inventario] vista guardada no leída (%s): %s" % (nombre, str(exc)[:120]))
        _pausar_almacen()
        return None


def _almacen_guardar(nombre, datos):
    try:
        bucket = _bucket_de_vistas()
        if bucket is None or _almacen_en_pausa():
            return False
        from gcs_manager import CACHE_INMUTABLE
        blob = bucket.blob(nombre)
        blob.cache_control = CACHE_INMUTABLE
        blob.upload_from_string(datos, content_type="application/gzip")
        return True
    except Exception as exc:
        print("[inventario] vista no guardada (%s): %s" % (nombre, str(exc)[:120]))
        _pausar_almacen()
        return False


def _construir_base_y_catalogo(scope, linaje, activa, columnas=None):
    """(base, catálogo) en UNA lectura: el catálogo mira cada fila completa (con la capa plata) y la base la escribe
    estrecha. Los mismos bytes que `_construir_vista(…, 'base')` y `_construir_vista(…, 'catalogo')` por separado.
    `columnas` (columnas_preparadas.Escritor), si se da, recibe también cada fila: todas las columnas en la misma
    lectura (docs/visor/90)."""
    import inventario_columnas as ic
    version, del_linaje = source_identity(activa)
    if (version, del_linaje) != (activa, linaje):
        raise IdentityError("INVENTORY_PER_MODEL_UNAVAILABLE")
    catalogo = ic.Catalogo()

    def estrechar_contando(row):
        catalogo.anadir(row)
        if columnas is not None:
            columnas.anadir(row)
        return ic.estrechar(row)
    base = _gzip_de_filas(lambda repo: repo.iter_inventory(scope, allowed_scopes=[scope], source_urn=activa),
                          transformar=estrechar_contando)
    salida = io.BytesIO()
    with gzip.GzipFile(fileobj=salida, mode="wb", compresslevel=_GZIP_NIVEL, mtime=0) as comprimido:
        comprimido.write(json.dumps(catalogo.resultado(), ensure_ascii=False, separators=(",", ":")).encode("utf-8"))
    return base, salida.getvalue()


def _servir_vista(scope, linaje, pieza, vista, claves, etiqueta):
    """(bytes, origen) de una vista: GCS si ya está; si no, se construye (base y catálogo juntos) y se guarda."""
    huella, activa = pieza["huella"], pieza["source_urn"]
    guardado = _almacen_leer(_nombre_guardado(scope, linaje, etiqueta))
    if guardado is not None:
        return guardado, "almacen"
    if vista in ("base", "catalogo"):
        base, catalogo = _construir_base_y_catalogo(scope, linaje, activa)
        _guardar_base_y_catalogo(scope, linaje, huella, base, catalogo)
        return (base if vista == "base" else catalogo), "miss"
    cuerpo = _construir_vista(scope, linaje, activa, vista, claves)
    _almacen_guardar(_nombre_guardado(scope, linaje, etiqueta), cuerpo)
    return cuerpo, "miss"


def _guardar_base_y_catalogo(scope, linaje, huella, base, catalogo):
    for nombre_vista, cuerpo in (("base", base), ("catalogo", catalogo)):
        otra = _etiqueta_de_vista(huella, nombre_vista)
        _cache_put(("pieza", scope, linaje, otra), huella, cuerpo)
        _almacen_guardar(_nombre_guardado(scope, linaje, otra), cuerpo)


def preparar_vistas(scope, linaje):
    """Deja preparadas y guardadas la base, el catálogo y cada columna (docs/visor/90) de la versión vigente de un
    modelo. Para llamarla al terminar una extracción (routes/inventory.py). True si construyó algo; False si ya
    estaba todo, no hay pieza o no hay GCS. Si falta todo, es UNA lectura de la base."""
    if _bucket_de_vistas() is None:
        return False
    with get_db_connection() as conn:
        pieza = next((p for p in _piezas(conn, scope) if p["linaje"] == linaje), None)
    if pieza is None:
        return False
    huella = pieza["huella"]
    etiquetas = [_etiqueta_de_vista(huella, v) for v in ("base", "catalogo")]
    faltan_vistas = not all(_almacen_leer(_nombre_guardado(scope, linaje, e)) is not None for e in etiquetas)
    faltan_columnas = not _columnas_listas(scope, linaje, huella)
    if not faltan_vistas and not faltan_columnas:
        return False
    if faltan_vistas and faltan_columnas:
        import columnas_preparadas as cp
        escritor = cp.Escritor()
        base, catalogo = _construir_base_y_catalogo(scope, linaje, pieza["source_urn"], columnas=escritor)
        _guardar_base_y_catalogo(scope, linaje, huella, base, catalogo)
        _subir_columnas(scope, linaje, huella, escritor.resultado(), en_segundo_plano=False)
    elif faltan_vistas:
        _servir_vista(scope, linaje, pieza, "base", None, etiquetas[0])
    else:
        _preparar_columnas(scope, linaje, pieza, en_segundo_plano=False)
    return True


# ── COLUMNAS DEL FRENTE EN UNA PETICIÓN (10-dic-2026, docs/visor/90, columnas_preparadas.py) ───────────────────────
# Medido con el hospital (61 modelos): una columna nueva = 60 peticiones `vista=columnas`, 37,7 s en frío (cada una
# leía su modelo entero de la base) y 14 s aunque el servidor ya la tuviera (idas y vueltas, 6 a la vez). Ahora:
#   GET /api/inventory?model_urn=<frente>&modelos=1&columnas=["G::N",…][&linajes=[…]]
# devuelve en UNA respuesta las líneas de `vista=columnas` de cada modelo que tiene alguna de esas columnas, sacadas de
# ficheros preparados por columna (GCS). Mismas guardias que la pieza (frente único, alcance, lectura parcial, versión
# vigente). Lo que no se pudo servir va en la cabecera, `faltan`, con su motivo: el visor dice qué modelo falta y no
# da la cifra como completa. Por la MISMA ruta (como `modelos=1` y las piezas): un servidor sin esto ignora `columnas`
# y devuelve la lista de modelos, barata; el visor lo reconoce y vuelve a pedir por modelo.
_TOPE_COLUMNAS_S = float(os.getenv("INVENTORY_COLUMNAS_TOPE_S", "35"))   # el visor corta a los 45 s sin avance
_MAX_LINAJES = 500
_obreros_columnas = None
_obreros_subida = None
_obreros_lock = threading.Lock()
_construir_columnas_a_la_vez = threading.BoundedSemaphore(2)   # cada una lee un modelo entero: 1 CPU, 2 GB
_recien = {}          # (scope, linaje, huella) -> {clave: gzip}: lo construido mientras se sube a GCS
_recien_lock = threading.Lock()
_SUBIR_EN_SEGUNDO_PLANO = True   # las pruebas lo apagan para ver el resultado sin esperar hilos


def _obreros():
    global _obreros_columnas, _obreros_subida
    with _obreros_lock:
        if _obreros_columnas is None:
            from concurrent.futures import ThreadPoolExecutor
            _obreros_columnas = ThreadPoolExecutor(max_workers=8, thread_name_prefix="inventario-columnas")
            _obreros_subida = ThreadPoolExecutor(max_workers=4, thread_name_prefix="inventario-columnas-gcs")
    return _obreros_columnas, _obreros_subida


def _columnas_listas(scope, linaje, huella):
    """True si TODAS las columnas de esa versión están preparadas (en memoria recién construidas, o su marca en GCS)."""
    import columnas_preparadas as cp
    with _recien_lock:
        if (scope, linaje, huella) in _recien:
            return True
    if _cache_get(("columnas-listas", scope, linaje), huella) is not None:
        return True
    if _almacen_leer(_nombre_guardado(scope, linaje, cp.etiqueta_de_listas(huella))) is not None:
        _cache_put(("columnas-listas", scope, linaje), huella, b"1")
        return True
    return False


def _leer_columna(scope, linaje, huella, clave):
    """El gzip de una columna preparada, o None. Memoria del proceso, luego lo recién construido, luego GCS."""
    import columnas_preparadas as cp
    ranura = ("columna", scope, linaje, clave)
    cuerpo = _cache_get(ranura, huella)
    if cuerpo is not None:
        return cuerpo
    with _recien_lock:
        cuerpo = (_recien.get((scope, linaje, huella)) or {}).get(clave)
    if cuerpo is None:
        cuerpo = _almacen_leer(_nombre_guardado(scope, linaje, cp.etiqueta_de_columna(huella, clave)))
    if cuerpo is not None:
        _cache_put(ranura, huella, cuerpo)
    return cuerpo


def _subir_columnas(scope, linaje, huella, columnas, en_segundo_plano=True):
    """Guarda cada columna en GCS y, si TODAS se guardaron, la marca de «listas». Mientras sube, se sirven de memoria."""
    import columnas_preparadas as cp
    clave_m = (scope, linaje, huella)
    with _recien_lock:
        _recien[clave_m] = columnas

    def subir():
        try:
            bien = all(_almacen_guardar(_nombre_guardado(scope, linaje, cp.etiqueta_de_columna(huella, k)), cuerpo)
                       for k, cuerpo in columnas.items())
            if bien and _almacen_guardar(_nombre_guardado(scope, linaje, cp.etiqueta_de_listas(huella)),
                                         json.dumps(sorted(columnas), ensure_ascii=False).encode("utf-8")):
                _cache_put(("columnas-listas", scope, linaje), huella, b"1")
            else:
                print("[inventario] columnas de %s no guardadas enteras: se prepararán de nuevo" % linaje[-12:])
                _pausar_almacen()
        except Exception as exc:
            print("[inventario] columnas no guardadas (%s): %s" % (linaje[-12:], str(exc)[:120]))
        finally:
            with _recien_lock:
                if _recien.get(clave_m) is columnas:
                    del _recien[clave_m]

    if en_segundo_plano and _SUBIR_EN_SEGUNDO_PLANO:
        _obreros()[1].submit(subir)
    else:
        subir()


def _construir_columnas(scope, linaje, activa):
    """Todas las columnas de un modelo en UNA lectura de sus filas servidas (con la capa plata, como `vista=columnas`)."""
    import columnas_preparadas as cp
    version, del_linaje = source_identity(activa)
    if (version, del_linaje) != (activa, linaje):
        raise IdentityError("INVENTORY_PER_MODEL_UNAVAILABLE")
    escritor = cp.Escritor()
    with get_db_connection() as conn:
        for row in _filas_servidas(InventoryIdentityRepository(conn), scope, activa):
            escritor.anadir(row)
    return escritor.resultado()


def _preparar_columnas(scope, linaje, pieza, en_segundo_plano=True, forzar=False):
    """Prepara todas las columnas de la versión vigente de un modelo, una sola vez aunque la pidan varios a la vez.
    Devuelve {clave: gzip} si las construyó esta llamada; None si ya estaban (léanse con `_leer_columna`)."""
    huella = pieza["huella"]
    with _cache_lock:
        cerrojo = _construcciones.setdefault(("columnas", scope, linaje), threading.Lock())
    with cerrojo:
        if not forzar and _columnas_listas(scope, linaje, huella):
            return None
        with _construir_columnas_a_la_vez:
            columnas = _construir_columnas(scope, linaje, pieza["source_urn"])
        _subir_columnas(scope, linaje, huella, columnas, en_segundo_plano=en_segundo_plano)
        return columnas


def _vista_en_cache(scope, linaje, pieza, vista, claves=None):
    """Una vista de pieza con la memoria del proceso, como `inventory_piece_request` (una sola construcción a la vez)."""
    huella = pieza["huella"]
    etiqueta = _etiqueta_de_vista(huella, vista, claves)
    ranura = ("pieza", scope, linaje, etiqueta)
    cuerpo = _cache_get(ranura, huella)
    if cuerpo is None:
        with _cache_lock:
            cerrojo = _construcciones.setdefault(ranura, threading.Lock())
        with cerrojo:
            cuerpo = _cache_get(ranura, huella)
            if cuerpo is None:
                cuerpo, _origen = _servir_vista(scope, linaje, pieza, vista, claves, etiqueta)
                _cache_put(ranura, huella, cuerpo)
    return cuerpo


def _columnas_de_pieza(scope, pieza, claves):
    """Las líneas de `vista=columnas` de un modelo para las `claves` que su catálogo tiene, o None si no tiene
    ninguna. Con GCS, de las columnas preparadas (se preparan la primera vez); sin GCS, como antes."""
    import columnas_preparadas as cp
    linaje, huella = pieza["linaje"], pieza["huella"]
    catalogo = json.loads(gzip.decompress(_vista_en_cache(scope, linaje, pieza, "catalogo")))
    tiene = {c.get("clave") for c in catalogo.get("columnas") or ()}
    presentes = [k for k in claves if k in tiene]
    if not presentes:
        return None
    if _bucket_de_vistas() is None or _almacen_en_pausa():     # sin GCS, o GCS fallando: como antes, por modelo
        return gzip.decompress(_vista_en_cache(scope, linaje, pieza, "columnas", presentes)).splitlines()

    def leer_todas():
        if not _columnas_listas(scope, linaje, huella):
            return None
        leidas = {}
        for k in presentes:
            cuerpo = _leer_columna(scope, linaje, huella, k)
            if cuerpo is None:
                return None                     # marca sin fichero: se rehace (nunca una columna a medias)
            leidas[k] = cuerpo
        return leidas

    columnas = leer_todas()
    if columnas is None:
        construidas = _preparar_columnas(scope, linaje, pieza, forzar=_columnas_listas(scope, linaje, huella))
        columnas = leer_todas() if construidas is None else construidas
        if columnas is None:
            raise RuntimeError("columnas preparadas sin leer")
    return cp.juntar(presentes, columnas)


def _leer_linajes(texto):
    if texto is None:
        return None
    linajes = json.loads(texto)
    if (not isinstance(linajes, list) or not linajes or len(linajes) > _MAX_LINAJES
            or not all(isinstance(x, str) and 0 < len(x) <= 200 for x in linajes)):
        raise ValueError("linajes")
    return set(linajes)


def inventory_columns_request(*, forced_scope=None):
    from concurrent.futures import wait
    import inventario_columnas as ic
    try:
        try:
            claves = ic.leer_claves(request.args.get("columnas"))
            linajes = _leer_linajes(request.args.get("linajes"))
        except ValueError:
            raise IdentityError("INVALID_PIECE")
        with get_db_connection() as conn:
            scopes = _read_scopes(conn, forced_scope)
            if len(scopes) != 1:
                raise IdentityError("INVALID_PIECE")            # de UN frente, como la pieza
            scope = scopes[0]
            if scope == "__cmp__":
                raise IdentityError("INVENTORY_PER_MODEL_UNAVAILABLE")
            parcial = _lectura(conn, scopes)
            excluir = (parcial["excluir"].get(scope) or ()) if parcial else ()
            piezas = [p for p in _piezas(conn, scope, excluir) if linajes is None or p["linaje"] in linajes]
        # La conexión vuelve al pool antes de esperar. Cada modelo, en un hilo; los que no acaben a tiempo siguen
        # preparándose y se dicen en `faltan`: al reintentar ya están.
        obreros = _obreros()[0]
        futuros = [(p, obreros.submit(_columnas_de_pieza, scope, p, claves)) for p in piezas]
        _, sin_acabar = wait([f for _, f in futuros], timeout=_TOPE_COLUMNAS_S)
        modelos, faltan, lineas = [], [], []
        for p, futuro in futuros:
            falta = {"linaje": p["linaje"], "nombre": str(p.get("nombre") or p["linaje"])}
            if futuro in sin_acabar:
                faltan.append({**falta, "motivo": "sin terminar en %d s; se sigue preparando" % _TOPE_COLUMNAS_S})
                continue
            try:
                propias = futuro.result()
            except Exception as exc:
                print("[inventario] columnas de %s no servidas: %s" % (p["linaje"][-12:], str(exc)[:160]))
                faltan.append({**falta, "motivo": "no se pudo leer"})
                continue
            if propias is None:
                continue                                    # el modelo no tiene ninguna de esas columnas
            modelos.append({"linaje": p["linaje"], "huella": p["huella"], "lineas": len(propias)})
            lineas.extend(propias)
        cabecera = {"version": 1, "claves": claves, "modelos": modelos, "faltan": faltan}
        if parcial:
            cabecera["pendientes"] = [str(m) for m in parcial["modelos"]][:50]
        salida = io.BytesIO()
        with gzip.GzipFile(fileobj=salida, mode="wb", compresslevel=_GZIP_NIVEL, mtime=0) as comprimido:
            comprimido.write(json.dumps(cabecera, ensure_ascii=False).encode("utf-8"))
            for linea in lineas:
                comprimido.write(b"\n" + linea)
        response = Response(salida.getvalue(), content_type="application/gzip")
        response.headers["Cache-Control"] = "private, no-store"
        response.headers["X-Inventory-Columnas"] = "1"
        response.headers["X-Inventory-Identity"] = IDENTITY_FORMAT
        return response
    except IdentityError as exc:
        return identity_error_response(exc)
    except Exception as exc:
        return _unavailable(exc)


def inventory_piece_request(*, forced_scope=None):
    try:
        linaje, huella = request.args.get("linaje"), request.args.get("huella")
        if not linaje or not huella:
            raise IdentityError("INVALID_PIECE")
        vista, claves = request.args.get("vista") or None, None
        if vista is not None and vista not in VISTAS_DE_PIEZA:
            raise IdentityError("INVALID_PIECE")
        if vista == "columnas":
            import inventario_columnas as ic
            try:
                claves = ic.leer_claves(request.args.get("claves"))
            except ValueError:
                raise IdentityError("INVALID_PIECE")
        with get_db_connection() as conn:
            scopes = _read_scopes(conn, forced_scope)
            if len(scopes) != 1:
                raise IdentityError("INVALID_PIECE")            # una pieza es de UN frente: model_urn obligatorio
            scope = scopes[0]
            if scope == "__cmp__":
                raise IdentityError("INVENTORY_PER_MODEL_UNAVAILABLE")
            parcial = _lectura(conn, scopes)
            excluir = (parcial["excluir"].get(scope) or ()) if parcial else ()
            pieza = next((p for p in _piezas(conn, scope, excluir) if p["linaje"] == linaje), None)
            if pieza is None or pieza["huella"] != huella:
                raise IdentityError("INVENTORY_PIECE_STALE")
        etiqueta = ('"' + huella + '"') if vista is None else _etiqueta_de_vista(huella, vista, claves)
        if etiqueta in [e.strip() for e in (request.headers.get("If-None-Match") or "").split(",")]:
            response = Response(status=304)
        else:
            ranura = ("pieza", scope, linaje) if vista is None else ("pieza", scope, linaje, etiqueta)
            cuerpo = _cache_get(ranura, huella)
            origen = "hit"
            if cuerpo is None:
                with _cache_lock:
                    cerrojo = _construcciones.setdefault(ranura, threading.Lock())
                with cerrojo:
                    cuerpo = _cache_get(ranura, huella)
                    if cuerpo is None:
                        if vista is None:
                            cuerpo, origen = _construir_pieza(scope, linaje, pieza["source_urn"]), "miss"
                        else:
                            cuerpo, origen = _servir_vista(scope, linaje, pieza, vista, claves, etiqueta)
                        _cache_put(ranura, huella, cuerpo)
            # El cuerpo va COMPRIMIDO como contenido (no como Content-Encoding): el visor lo guarda tal cual en su
            # caché y lo descomprime al leerlo, así en disco ocupa lo mismo que en la red.
            response = Response(cuerpo, content_type="application/gzip")
            response.headers["X-Inventory-Cache"] = origen
        response.headers["ETag"] = etiqueta
        response.headers["Cache-Control"] = "private, max-age=31536000, immutable"
        response.headers["X-Inventory-Identity"] = IDENTITY_FORMAT
        return response
    except IdentityError as exc:
        return identity_error_response(exc)
    except Exception as exc:
        return _unavailable(exc)
