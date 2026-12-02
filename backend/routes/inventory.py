from esquema_congelado import solo_con_ddl
import os
import json
import threading
import time
import requests
import psycopg2
from datetime import datetime
from ejes_mep import es_eje_mep
from elemento_de_pieza import elemento_de_pieza
from flask import Blueprint, request, jsonify

inventory_bp = Blueprint('inventory', __name__)

# Memoria temporal para progreso (en un entorno PROD debería ser Redis/DB)
EXTRACTION_JOBS = {}

# Guard contra extracciones concurrentes del MISMO modelo (urn+scope). Evita que
# un Update/Relink dispare dos extracciones a la vez (backend + frontend) que se
# pisen purgando/insertando -> data parcial o duplicada. Belt-and-suspenders
# sobre el fix de "el frontend sondea el job del backend".
import threading as _threading
_EXTRACTING_KEYS = set()
_EXTRACTING_LOCK = _threading.Lock()


@solo_con_ddl
def ensure_inventory_identity():
    """Migra inventory_assets a identidad (model_urn, external_id) -> un elemento
    es una sola fila por frente, así un duplicado es IMPOSIBLE por diseño (lo
    impone la BD, no un DELETE ni un decode base64).

    Idempotente y SEGURO: solo migra si no hay colisiones (verificado: 0). Si las
    hubiera, mantiene la llave vieja y avisa, sin romper el arranque.
    """
    try:
        from db import get_db_connection
        with get_db_connection() as conn:
            cur = conn.cursor()
            cur.execute("""SELECT 1 FROM pg_constraint
                           WHERE conrelid = 'inventory_assets'::regclass AND contype = 'u'
                             AND conname = 'inventory_assets_modelext_key'""")
            if cur.fetchone():
                return  # ya migrado
            cur.execute("SELECT COUNT(*) - COUNT(DISTINCT (model_urn, external_id)) FROM inventory_assets")
            collisions = cur.fetchone()[0] or 0
            if collisions > 0:
                print(f"[migracion] inventory_assets: {collisions} colisiones en (model_urn, external_id); "
                      f"se MANTIENE la llave vieja (revisar manualmente).")
                return
            cur.execute("ALTER TABLE inventory_assets DROP CONSTRAINT IF EXISTS inventory_assets_composite_key")
            cur.execute("ALTER TABLE inventory_assets ADD CONSTRAINT inventory_assets_modelext_key UNIQUE (model_urn, external_id)")
            conn.commit()
            print("[migracion] inventory_assets: identidad -> (model_urn, external_id). Duplicados imposibles por diseño.")
    except Exception as e:
        print(f"[migracion] ensure_inventory_identity: {e}")

@solo_con_ddl
def ensure_extraction_jobs_table():
    """Estado de jobs en Postgres: visible entre workers de gunicorn y persistente
    si un worker se reinicia (la memoria por-proceso no basta en produccion)."""
    try:
        from db import get_db_connection
        with get_db_connection() as conn:
            cur = conn.cursor()
            cur.execute("""CREATE TABLE IF NOT EXISTS extraction_jobs (
                job_id TEXT PRIMARY KEY, status TEXT, progress INTEGER,
                message TEXT, updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP)""")
            # De que obra es el trabajo. Sin esto, el sondeo de estado no puede
            # resolver obra y bajo ENFORCE devolvia 403 al usuario legitimo.
            cur.execute("ALTER TABLE extraction_jobs ADD COLUMN IF NOT EXISTS model_urn TEXT")
            conn.commit()
    except Exception as e:
        print(f"[jobs] ensure table: {e}")

def set_job(job_id, data):
    """Escribe el estado en memoria (rapido/granular) y lo persiste en Postgres
    (cross-worker). El tracking nunca debe romper la extraccion -> best-effort."""
    EXTRACTION_JOBS[job_id] = data
    try:
        from db import get_db_connection
        with get_db_connection() as conn:
            cur = conn.cursor()
            cur.execute("""INSERT INTO extraction_jobs (job_id, status, progress, message, model_urn, updated_at)
                           VALUES (%s,%s,%s,%s,%s,NOW())
                           ON CONFLICT (job_id) DO UPDATE SET status=EXCLUDED.status,
                             progress=EXCLUDED.progress, message=EXCLUDED.message,
                             model_urn=COALESCE(EXCLUDED.model_urn, extraction_jobs.model_urn),
                             updated_at=NOW()""",
                        (job_id, data.get('status'), data.get('progress'), data.get('message'),
                         data.get('model_urn')))
            conn.commit()
    except Exception:
        pass

def get_job(job_id):
    """Memoria primero (mismo worker); si no, Postgres (otro worker). Detecta jobs
    colgados: si lleva >10 min 'pending' sin avanzar, el worker probablemente murio."""
    job = EXTRACTION_JOBS.get(job_id)
    if job:
        return job
    try:
        from db import get_db_connection
        from datetime import datetime, timezone, timedelta
        with get_db_connection() as conn:
            cur = conn.cursor()
            cur.execute("SELECT status, progress, message, updated_at FROM extraction_jobs WHERE job_id = %s", (job_id,))
            row = cur.fetchone()
            if row:
                status, progress, message, updated = row
                if status == 'pending' and updated and (datetime.now(timezone.utc) - updated.replace(tzinfo=timezone.utc)) > timedelta(minutes=10):
                    return {'status': 'error', 'progress': progress or 0, 'message': 'La extraccion se interrumpio (worker reiniciado).'}
                return {'status': status, 'progress': progress, 'message': message}
    except Exception:
        pass
    return None

APS_MD_URL = "https://developer.api.autodesk.com/modelderivative/v2/designdata"

# LLAMADAS A AUTODESK CON PLAZO (20-oct-2026).
# Sin `timeout`, una petición que Autodesk no contesta deja el hilo esperando PARA SIEMPRE: el
# trabajo se queda en «intento 1», el frente queda bloqueado (409) porque el modelo ya apunta a la
# versión nueva, y ni «Reextraer» entra, porque el hilo colgado sigue reteniendo el modelo. Visto en
# producción con el RVT más pesado de 1_DRENAJE. Ahora cada llamada tiene plazo (10 s para conectar,
# 120 s sin recibir nada) y se reintenta con pausa ante cortes, plazos vencidos, 429 y 5xx. Si aun
# así no contesta, la extracción FALLA con su motivo: un error se ve y se reintenta; un cuelgue no.
APS_PLAZO = (10, 120)

# Por encima de estos nodos no se usa el GET de respaldo, que trae la colección entera de una vez
# (docs/rendimiento/05): la respuesta entera y su conversión a Python. 30.000 nodos son ~15.000 elementos de
# un NWC; con el perfil del banco, varios cientos de MB de una vez. Más ya pone en riesgo los 2 GB del servidor.
RESPALDO_MAX_NODOS = 30000
APS_REINTENTABLES = (429, 500, 502, 503, 504)


def _aps(metodo, url, intentos=3, **kw):
    kw.setdefault('timeout', APS_PLAZO)
    ultimo = None
    for i in range(intentos):
        try:
            resp = requests.request(metodo, url, **kw)
        except (requests.Timeout, requests.ConnectionError) as e:
            ultimo = e
            print(f"[Extractor] Autodesk sin respuesta ({type(e).__name__}), intento {i + 1}/{intentos}: {url[:120]}")
        else:
            if resp.status_code not in APS_REINTENTABLES or i == intentos - 1:
                return resp
            print(f"[Extractor] Autodesk {resp.status_code}, intento {i + 1}/{intentos}: {url[:120]}")
        if i < intentos - 1:
            time.sleep(5 * (i + 1))
    raise ultimo

# =====================================================================
# NORMALIZACIÓN DE CATEGORÍAS REVIT (ES → EN)
# Revit exporta categorías en el idioma del template del proyecto.
# Este mapa unifica nombres en español a sus equivalentes en inglés.
# =====================================================================
REVIT_CATEGORY_ES_TO_EN = {
    'Muros': 'Walls',
    'Suelos': 'Floors',
    'Modelos genéricos': 'Generic Models',
    'Armadura estructural': 'Structural Rebar',
    'Bordes de losa': 'Slab Edges',
    'Aparatos sanitarios': 'Plumbing Fixtures',
    'Puertas': 'Doors',
    'Ventanas': 'Windows',
    'Pilares estructurales': 'Structural Columns',
    'Pilares': 'Columns',
    'Vigas': 'Beams',
    'Techos': 'Ceilings',
    'Cubiertas': 'Roofs',
    'Escaleras': 'Stairs',
    'Tramos': 'Stair Runs',
    'Descansillos': 'Stair Landings',
    'Barandillas': 'Railings',
    'Líneas': 'Lines',
    'Tuberías': 'Pipes',
    'Conductos': 'Ducts',
    'Bandejas de cables': 'Cable Trays',
    'Mobiliario': 'Furniture',
    'Equipos mecánicos': 'Mechanical Equipment',
    'Equipos eléctricos': 'Electrical Equipment',
    'Iluminación': 'Lighting Fixtures',
    'Rampas': 'Ramps',
    'Áreas': 'Areas',
    'Habitaciones': 'Rooms',
    'Niveles': 'Levels',
    'Rejillas': 'Grids',
    'Cimentación estructural': 'Structural Foundations',
    'Conexiones estructurales': 'Structural Connections',
    'Armazón estructural': 'Structural Framing',
    'Estructura': 'Structural Framing',
    'Refuerzo de área estructural': 'Structural Area Reinforcement',
    'Refuerzo de trayectoria estructural': 'Structural Path Reinforcement',
    'Cerramientos': 'Curtain Walls',
    'Montantes de cerramiento': 'Curtain Wall Mullions',
    'Paneles de cerramiento': 'Curtain Panels',
    'Sistemas de tuberías': 'Piping Systems',
    'Accesorios de tuberías': 'Pipe Fittings',
    'Accesorios de tubería': 'Pipe Fittings',
    'Topografía': 'Topography',
    'Vegetación': 'Planting',
    'Forjados': 'Floors',
}

import re as _re

def _is_filename(name):
    """Detecta si un nombre de nodo es un archivo vinculado, no una categoría."""
    if _re.search(r'\.(dwg|rvt|ifc|nwc|nwd)$', name, _re.IGNORECASE):
        return True
    if _re.match(r'^[A-Z0-9_\-]+$', name) and len(name) > 3:
        return True
    return False

def normalize_revit_category(raw_cat):
    """Normaliza una categoría de Revit: traduce ES→EN y detecta linked models."""
    if not raw_cat or raw_cat == '(Unassigned)':
        return raw_cat or '(Unassigned)'
    trimmed = str(raw_cat).strip()
    if _is_filename(trimmed):
        return '(Linked Model)'
    return REVIT_CATEGORY_ES_TO_EN.get(trimmed, trimmed)


def get_internal_token():
    from aps import get_internal_token as aps_token
    return aps_token()

def sanitize_urn(urn):
    """
    Convierte un URN base64 estandar a base64 URL-safe.
    Autodesk Model Derivative API requiere URL-safe base64:
      - '+' -> '-'
      - '/' -> '_'
      - Eliminar '=' de padding
    Si el URN es texto plano (urn:adsk...), primero lo codifica.
    """
    if urn.startswith('urn:adsk'):
        import base64
        urn = base64.b64encode(urn.encode()).decode()
    # Convertir a URL-safe base64
    urn = urn.replace('+', '-').replace('/', '_').rstrip('=')
    return urn

def _extraction_source_context(conn, urn, target_urn, scope_hint=None, puede_entrar=None, compartir=False):
    """Identidad demostrable y destino exacto; no afirma propiedad APS de un URN nuevo.

    La admision previa al vinculo se conserva para DOCS: un Source nunca
    registrado puede solicitarse a un frente autorizado. Si el registro ya
    lo atribuye a otra obra, se rechaza; no se acepta una declaracion cliente
    como prueba de propiedad. __cmp__ exige un linaje registrado y una obra
    inequivoca; su scope de almacenamiento es interno, no una obra nueva.

    `scope_hint` (solo __cmp__): el FRENTE desde el que se compara. Un mismo
    documento de ACC puede estar vinculado en frentes de MAS DE UNA obra --
    medido en produccion el 18-sep-2026: los modelos HD de drenaje viven en
    `1_DRENAJE` (PQT8_TALARA) y en el frente de interferencias--, y entonces
    el registro solo no dice de que obra es la extraccion temporal: el
    comparador de versiones de esos modelos moria con SOURCE_SCOPE_AMBIGUOUS.
    El frente declarado NO es una prueba de propiedad: solo sirve para elegir
    entre las obras que el registro YA conoce para ese linaje, y la sesion
    tiene que poder entrar en el (lo comprueba la ruta con `authorize_scope`).
    Un frente que no este registrado para el linaje no cambia nada.

    COMPARTIR un documento con OTRA obra (24-oct-2026, decision del propietario: el
    frente de interferencias necesita el modelo HD 011264@011268, que ya es de
    PQT8_TALARA). Se admite solo si quien lo pide PUEDE ENTRAR en una obra donde el
    documento ya esta vinculado: eso es la prueba de autoridad sobre el modelo, no
    una declaracion del cliente. `puede_entrar(frente) -> bool` la da la ruta con la
    sesion; `compartir=True` lo pasa la ruta al hilo, que ya no tiene sesion, despues
    de haberlo comprobado. Sin una de las dos, la regla de antes sigue intacta.
    """
    from db import resolve_project_id
    from inventory_identity import IdentityError, es_urn_de_docs, source_identity

    normalized, source_lineage = source_identity(urn)
    # Un modelo de ALEPHIA Docs solo se compara con modelos de Docs, y uno de ACC solo con los de ACC: un linaje de
    # un tipo no puede ser el del otro, y así un modelo de ACC nunca pregunta a la base por los de Docs
    # (docs/archivos/29, F4).
    pedido_de_docs = es_urn_de_docs(normalized)
    if not isinstance(target_urn, str) or not target_urn.strip() or target_urn != target_urn.strip():
        raise IdentityError('INVALID_SCOPE')
    with conn.cursor() as cursor:
        cursor.execute("SELECT app_project_id, urn, item_id FROM public.model_config")
        config_rows = cursor.fetchall()
    related = []
    for configured_scope, configured_urn, configured_item in config_rows:
        if es_urn_de_docs(configured_urn) != pedido_de_docs:
            continue
        try:
            configured_normalized, configured_lineage = source_identity(configured_urn)
        except IdentityError:
            continue
        if configured_lineage != source_lineage:
            continue
        # Incluye versiones previas del mismo documento; nunca model_id/slot.
        source_identity(configured_urn, configured_item)
        configured_project = resolve_project_id(configured_scope)
        if not configured_project:
            raise IdentityError('SOURCE_PROJECT_UNRESOLVED')
        related.append((configured_scope, configured_project, configured_item,
                        configured_normalized))
    known_projects = {entry[1] for entry in related}
    # Las filas del registro que cuentan para decidir el item_id: todas, salvo
    # cuando el frente declarado resuelve una ambiguedad entre obras (abajo).
    candidates = related
    if target_urn == '__cmp__':
        if not related:
            raise IdentityError('SOURCE_NOT_REGISTERED')
        if len(known_projects) == 1:
            project_id = next(iter(known_projects))
        else:
            elegidas = [entry for entry in related
                        if isinstance(scope_hint, str) and entry[0] == scope_hint]
            if not elegidas:
                raise IdentityError('SOURCE_SCOPE_AMBIGUOUS')
            project_id = elegidas[0][1]
            candidates = [entry for entry in related if entry[1] == project_id]
        authorization_scopes = sorted({entry[0] for entry in candidates})
    else:
        project_id = resolve_project_id(target_urn)
        if not project_id:
            raise IdentityError('PROJECT_UNRESOLVED')
        if known_projects and project_id not in known_projects:
            duenas = sorted({entry[0] for entry in related})
            if not (compartir or (puede_entrar and any(puede_entrar(s) for s in duenas))):
                raise IdentityError('SOURCE_PROJECT_CONFLICT')
        authorization_scopes = [target_urn]
    exact = [entry for entry in related
             if entry[0] == target_urn and entry[3] == normalized]
    applicable = exact or [entry for entry in related if entry[0] == target_urn] or candidates
    item_ids = {entry[2] for entry in applicable if entry[2] is not None}
    if len(item_ids) > 1:
        raise IdentityError('ITEM_LINEAGE_CONFLICT')
    item_id = next(iter(item_ids)) if item_ids else None
    source_identity(normalized, item_id)
    documento_de_docs = None
    if pedido_de_docs:
        # UN DOCUMENTO DE DOCS ES DE SU OBRA. Su inventario solo entra en un frente de esa misma obra, se haya
        # vinculado por donde se haya vinculado: «compartir» entre obras es cosa de ACC, no de Docs.
        documento_de_docs = source_lineage.rsplit(':', 1)[1]
        with conn.cursor() as cursor:
            cursor.execute("SELECT model_urn FROM file_nodes WHERE id = %s::uuid AND NOT COALESCE(is_deleted, FALSE)",
                           (documento_de_docs,))
            fila = cursor.fetchone()
        if not fila:
            raise IdentityError('UNKNOWN_DOCS_VERSION')
        if str(resolve_project_id(fila[0]) or '') != str(project_id):
            raise IdentityError('SOURCE_PROJECT_CONFLICT')
    return {'source_urn': normalized, 'source_lineage': source_lineage,
            'item_id': item_id, 'project_id': project_id, 'documento_de_docs': documento_de_docs,
            'authorization_scopes': authorization_scopes,
            'registered_source': bool(related),
            'linked_in_scope': any(entry[0] == target_urn for entry in related),
            'compartido': target_urn != '__cmp__' and bool(known_projects) and project_id not in known_projects}


# Tope de seguridad de la paginación de propiedades: 2.000.000 de objetos. No es el límite de tamaño de un
# modelo (ese era la memoria, y ya no aplica): solo evita un bucle sin fin si Autodesk nunca diera la última página.
EXTRACCION_MAX_PAGINAS = 4000
# Cada cuántos segundos se renueva el estado del trabajo mientras se guarda el inventario en la base.
LATIDO_DE_GUARDADO = 30


class _Carrete:
    """Los nodos de Autodesk en disco, comprimidos, en el orden en que llegaron.

    Sustituye a la lista que guardaba el modelo entero en memoria mientras se extraía (docs/rendimiento/02).
    Es un fichero temporal del sistema: se borra al cerrarlo, o al morir el proceso.
    """

    def __init__(self):
        import tempfile
        self._f = tempfile.TemporaryFile(prefix='extraccion_')
        self._n = 0

    def __len__(self):
        return self._n

    def guardar(self, nodo):
        import struct
        import zlib
        datos = zlib.compress(json.dumps(nodo).encode('ascii'), 1)
        self._f.seek(0, 2)
        self._f.write(struct.pack('<I', len(datos)))
        self._f.write(datos)
        self._n += 1

    def __iter__(self):
        import struct
        import zlib
        posicion = 0
        for _ in range(self._n):
            self._f.seek(posicion)
            (largo,) = struct.unpack('<I', self._f.read(4))
            datos = self._f.read(largo)
            posicion += 4 + largo
            yield json.loads(zlib.decompress(datos))

    def vaciar(self):
        self._f.seek(0)
        self._f.truncate()
        self._n = 0

    def close(self):
        try:
            self._f.close()
        except Exception:
            pass


class _PropiedadesEnDisco:
    """Las propiedades de los nodos PADRE, en disco y con una caché pequeña en memoria (26-nov-2026,
    docs/rendimiento/05).

    El arreglo de noviembre dejó en memoria solo las propiedades de los padres porque en un modelo Revit son
    pocos (categorías, familias, tipos). En un NWC no: cada elemento es padre de su pieza de geometría, y los
    padres son más que las piezas. Medido en producción: PL del Centro de Salud, 184.814 nodos y 101.313
    padres. En el banco con ese perfil, la extracción crecía ~13 MB por cada 1.000 elementos (tracemalloc; el
    proceso real ocupa más): PL, ~1,1 GB solo en esto, encima de lo que el servidor ya tiene. Con esto, casi
    plano (109 MB con 20.000 elementos). Se usa como el diccionario de antes (`[oid] = props`, `.get(oid, {})`, `clear()`) y
    devuelve lo mismo: el JSON de Autodesk, ida y vuelta.

    La caché sirve porque la colección llega por hermanos: los elementos de un mismo tipo piden los mismos
    antepasados uno detrás de otro. Lo devuelto no se modifica (`deep_merge` solo lee la fuente).
    """

    def __init__(self, cache=1024):
        import tempfile
        from collections import OrderedDict
        self._f = tempfile.TemporaryFile(prefix='padres_')
        self._sitio = {}
        self._cache = OrderedDict()
        self._max = cache

    def __len__(self):
        return len(self._sitio)

    def __contains__(self, oid):
        return oid in self._sitio

    def __setitem__(self, oid, props):
        import zlib
        datos = zlib.compress(json.dumps(props).encode('ascii'), 1)
        self._f.seek(0, 2)
        self._sitio[oid] = (self._f.tell(), len(datos))
        self._f.write(datos)
        self._cache.pop(oid, None)

    def get(self, oid, defecto=None):
        if oid in self._cache:
            self._cache.move_to_end(oid)
            return self._cache[oid]
        sitio = self._sitio.get(oid)
        if sitio is None:
            return defecto
        import zlib
        self._f.seek(sitio[0])
        props = json.loads(zlib.decompress(self._f.read(sitio[1])))
        self._cache[oid] = props
        if len(self._cache) > self._max:
            self._cache.popitem(last=False)
        return props

    def clear(self):
        self._f.seek(0)
        self._f.truncate()
        self._sitio.clear()
        self._cache.clear()

    def close(self):
        try:
            self._f.close()
        except Exception:
            pass


def _fallo_con_motivo(resp):
    """Como `raise_for_status`, pero el error lleva lo que contestó Autodesk: un 400 sin su motivo obligó a
    adivinar (docs/rendimiento/05 §6)."""
    if resp.status_code >= 400:
        cuerpo = ' '.join(str(getattr(resp, 'text', '') or '').split())[:300]
        raise Exception(f"Autodesk respondió {resp.status_code}" + (f": {cuerpo}" if cuerpo else ''))


# TANDAS DE 1000 Y TRES A LA VEZ (docs/rendimiento/09, medido 27-nov-2026 con el PL de Sechura, 157.332 objetos):
#   tanda de 500  -> 3,3 s  => ~17 min solo en pedir (el visor publicado se rendía a los 12)
#   tanda de 1000 -> 2,1 s  => ~5,5 min
# 1000 es el máximo que admite `properties:query`. Las tandas van en paralelo, pero cada respuesta se ENTREGA en orden y
# en ESTE hilo (`recibir` escribe en estructuras que no son seguras entre hilos), y nunca hay más de EN_PARALELO
# respuestas en memoria. Los datos son los mismos: la misma consulta, solo más grande y simultánea.
# (Se midió también leer `properties.db` entero: 457 MB y valores en otro formato -- «0.0» por «No» --: descartado.)
POR_IDENTIFICADORES = 1000
EN_PARALELO = 3


def _propiedades_por_identificadores(query_url, headers, ids, recibir, job_id, cuantos):
    """Las propiedades de `ids` con `properties:query` + `$in`, por lotes. Si Autodesk rechaza un lote (400),
    se parte en lotes más pequeños, hasta 50; si aun así lo rechaza, falla con su motivo."""
    from concurrent.futures import ThreadPoolExecutor

    def pedir(lote):
        cuerpo = {'query': {'$in': ['objectid'] + list(lote)}, 'pagination': {'limit': len(lote), 'offset': 0}}
        for intento in range(20):
            resp = _aps('POST', query_url, headers={**headers, 'Content-Type': 'application/json'}, json=cuerpo)
            if resp.status_code != 202:
                return resp
            time.sleep(5)
        raise Exception("Autodesk tardó demasiado en preparar las propiedades.")

    def traer(lote):
        """Las colecciones de un lote (varias si Autodesk obligó a partirlo), sin entregarlas todavía."""
        resp = pedir(lote)
        if resp.status_code == 400 and len(lote) > 50:
            mitad = len(lote) // 2
            return traer(lote[:mitad]) + traer(lote[mitad:])
        _fallo_con_motivo(resp)
        return [_aps_collection(resp)]

    lotes = [ids[i:i + POR_IDENTIFICADORES] for i in range(0, len(ids), POR_IDENTIFICADORES)]
    hechos = 0
    with ThreadPoolExecutor(max_workers=EN_PARALELO, thread_name_prefix='props') as pool:
        en_vuelo = []
        siguiente = 0
        while siguiente < len(lotes) or en_vuelo:
            while siguiente < len(lotes) and len(en_vuelo) < EN_PARALELO:
                en_vuelo.append(pool.submit(traer, lotes[siguiente]))
                siguiente += 1
            primero = en_vuelo.pop(0)
            try:
                colecciones = primero.result()
            except Exception:
                for f in en_vuelo:
                    f.cancel()
                raise
            for coleccion in colecciones:
                recibir(coleccion)
            hechos += 1
            set_job(job_id, {'status': 'pending',
                             'progress': min(40 + int(25 * hechos / max(1, len(lotes))), 65),
                             'message': f'Descargando propiedades por identificadores ({cuantos()} de {len(ids)})...'})


# 15 min: Autodesk arma el árbol la primera vez que se le pide, y con un NWC grande recién subido 3 min no bastaron
# (1-dic-2026). Cada intento renueva el trabajo, así que `get_job` no lo da por muerto mientras espera.
ARBOL_INTENTOS = 180
ARBOL_ESPERA = 5


def _arbol_de_autodesk(url, headers, avisar, dormir=None):
    """Los objetos del árbol de una vista (`data.objects`), esperando mientras Autodesk lo prepara.

    «Todavía no» llega de dos formas. Un 202, como dice su documentación, y un «200» SIN CUERPO: visto en producción
    el 1-dic-2026 con NWC subidos dos minutos antes, que acababan en «Expecting value: line 1 column 1 (char 0)» en
    vez de inventario. Las dos se esperan. Si tras ARBOL_INTENTOS sigue sin árbol, se dice en castellano, nunca ese
    mensaje de Python. Un árbol que llega pero no trae la lista de objetos sigue siendo INCOMPLETE_APS_HIERARCHY."""
    from inventory_identity import IdentityError
    dormir = dormir or time.sleep
    vacio = None
    for intento in range(ARBOL_INTENTOS):
        resp = _aps('GET', url, headers=headers)
        if resp.status_code != 202:
            resp.raise_for_status()
            try:
                payload = resp.json()
            except ValueError:
                vacio = f'{resp.status_code}, {len(resp.content or b"")} bytes'
                print(f"[Extractor] Fase 2.1 - Autodesk respondió {vacio} sin árbol legible, "
                      f"intento {intento + 1}/{ARBOL_INTENTOS}")
            else:
                data = payload.get('data') if isinstance(payload, dict) else None
                objetos = data.get('objects') if isinstance(data, dict) else None
                if resp.status_code != 200 or not isinstance(objetos, list):
                    raise IdentityError('INCOMPLETE_APS_HIERARCHY')
                return objetos
        if intento < ARBOL_INTENTOS - 1:
            avisar(intento + 1)
            dormir(ARBOL_ESPERA)
    if vacio:
        raise Exception(f"Autodesk aún no entrega el árbol del modelo (respondió {vacio}, "
                        f"{ARBOL_INTENTOS} veces en {ARBOL_INTENTOS * ARBOL_ESPERA // 60} min). "
                        f"Suele pasar con un modelo recién subido: vuelve a extraerlo en unos minutos.")
    raise Exception(f"Autodesk sigue preparando el árbol del modelo tras {ARBOL_INTENTOS * ARBOL_ESPERA // 60} min: "
                    f"vuelve a extraerlo en unos minutos.")


def _aps_collection(response):
    """Una coleccion ausente/malformada NO es una extraccion vacia completa."""
    from inventory_identity import IdentityError
    response.raise_for_status()
    payload = response.json()
    data = payload.get('data') if isinstance(payload, dict) else None
    collection = data.get('collection') if isinstance(data, dict) else None
    if response.status_code != 200 or not isinstance(collection, list):
        raise IdentityError('INCOMPLETE_APS_COLLECTION')
    if any(not isinstance(row, dict) for row in collection):
        raise IdentityError('INVALID_APS_ROW')
    return collection


def _vista_extraida(scope_id, source_urn):
    """{'guid','name'} de la vista con que se extrajo esa versión en ese frente, o None."""
    try:
        from db import get_db_connection
        with get_db_connection() as conn:
            cur = conn.cursor()
            cur.execute("SELECT view_guid, view_name FROM inventory_vista_extraida "
                        "WHERE scope_id = %s AND source_urn = %s", (scope_id, source_urn))
            fila = cur.fetchone()
            return {'guid': fila[0], 'name': fila[1]} if fila else None
    except Exception as e:
        print(f"[Extractor] vista extraída no consultada: {str(e)[:120]}")
        return None


def _apuntar_vista_extraida(scope_id, source_urn, vista):
    try:
        from db import get_db_connection
        with get_db_connection() as conn:
            cur = conn.cursor()
            cur.execute("""INSERT INTO inventory_vista_extraida (scope_id, source_urn, view_guid, view_name)
                           VALUES (%s, %s, %s, %s)
                           ON CONFLICT (scope_id, source_urn) DO UPDATE
                              SET view_guid = EXCLUDED.view_guid, view_name = EXCLUDED.view_name,
                                  extraido_en = now()""",
                        (scope_id, source_urn, vista.get('guid'), vista.get('name')))
            conn.commit()
    except Exception as e:
        print(f"[Extractor] vista extraída no apuntada: {str(e)[:120]}")


def _misma_vista(a, b):
    from vista_del_modelo import _clave
    if not a or not b:
        return False
    if a.get('name') and b.get('name'):
        return _clave(a['name']) == _clave(b['name'])
    return bool(a.get('guid')) and a.get('guid') == b.get('guid')


def _preparar_vistas_en_fondo(scope, urn):
    """Al terminar una extracción, deja preparadas y guardadas la vista estrecha y el catálogo del modelo
    (inventory_http.preparar_vistas, docs/rendimiento/21 §E4), en un hilo aparte: la extracción ya dijo «completa» y
    su candado no se alarga. Un fallo aquí solo se anota: la vista se construirá al pedirla, como antes."""
    def preparar():
        try:
            from inventory_identity import source_identity
            from inventory_http import preparar_vistas
            t0 = time.time()
            if preparar_vistas(scope, source_identity(urn)[1]):
                print(f"[Extractor] vistas estrecha y catálogo preparadas en {time.time() - t0:.1f} s")
        except Exception as e:
            print(f"[Extractor] vistas no preparadas (se harán al pedirlas): {str(e)[:160]}")
    threading.Thread(target=preparar, daemon=True, name='preparar-vistas').start()


def extract_metadata_task(urn, target_urn, job_id, purge_source_urns=None, scope_hint=None,
                          reuse_existing_snapshot=False, vista_pedida=None, compartir=False):
    """ Tarea en segundo plano para extraer metadata de Autodesk.

    purge_source_urns: Sources de OTRO linaje que se retiran (sin borrar historia)
    en la misma transaccion que publica la extraccion completa. CAS se captura
    ANTES de APS; una descarga antigua no puede reactivar un modelo retirado.
    La firma se conserva para los callers update/relink/upload.
    scope_hint: el frente desde el que compara el usuario (solo __cmp__); ver
    `_extraction_source_context`. """
    # Clave de concurrencia: mismo modelo + mismo scope
    _key = None
    carrete = filas = props_by_id = None   # el modelo en disco mientras se extrae; se cierran (y se borran) en el finally
    try:
        print(f"\n[Extractor] ===== INICIO JOB: {job_id} =====")
        print(f"[Extractor] URN recibido (raw): {urn}")

        # Sanitizar URN a URL-safe base64
        urn = sanitize_urn(urn)
        _key = f"{urn}::{target_urn}"
        with _EXTRACTING_LOCK:
            if _key in _EXTRACTING_KEYS:
                print(f"[Extractor] Ya hay una extracción en curso para {_key}; este job se omite.")
                _key = None  # no liberar lo que no tomamos
                from inventory_identity import IdentityError
                raise IdentityError('EXTRACTION_IN_PROGRESS')
            _EXTRACTING_KEYS.add(_key)
        print(f"[Extractor] URN sanitizado: {urn}")
        print(f"[Extractor] Target URN: {target_urn}")

        from db import get_db_connection
        from inventory_identity import InventoryIdentityRepository, IdentityError, SnapshotRows, source_identity
        with get_db_connection() as conn:
            source_context = _extraction_source_context(conn, urn, target_urn, scope_hint=scope_hint, compartir=compartir)
            urn = source_context['source_urn']
            # LA VISTA MANDA (vista_del_modelo). El inventario guardado de esta versión solo se
            # reutiliza si salió de la MISMA vista que se pide; si no se sabe de cuál salió (anterior
            # a la 38) o es otra, se extrae de nuevo. Reutilizarlo era lo que dejaba al Canal con
            # elementos sin pieza en lo dibujado.
            if (reuse_existing_snapshot and vista_pedida and target_urn != '__cmp__'
                    and not _misma_vista(_vista_extraida(target_urn, urn), vista_pedida)):
                print("[Extractor] El inventario guardado no es de la vista pedida: se extrae de nuevo.")
                reuse_existing_snapshot = False
            if reuse_existing_snapshot and source_context['linked_in_scope']:
                raise IdentityError('MODEL_ALREADY_LINKED')
            repository = InventoryIdentityRepository(conn)
            expected = repository.active_snapshot(
                target_urn, urn, allowed_scopes=[target_urn])
            reused = None
            if reuse_existing_snapshot:
                reused = repository.reactivate_existing_snapshot(
                    target_urn, urn, expected_active_urn=expected['active_urn'],
                    expected_generation=expected['generation'], allowed_scopes=[target_urn])
            # active_snapshot registra Source/generation: retirar mientras APS
            # trabaja invalida tambien una primera publicacion en vuelo (ABA).
            conn.commit()
        if reused:
            set_job(job_id, {'status': 'success', 'progress': 100,
                             'model_urn': target_urn, 'reused_snapshot': True,
                             'message': f"Inventario guardado de esta version reactivado: {reused['row_count']} elementos."})
            return
        retire = []
        for old_source in purge_source_urns or []:
            old_normalized, old_lineage = source_identity(old_source)
            if old_lineage != source_context['source_lineage']:
                retire.append(old_normalized)
        retire = list(dict.fromkeys(retire))
        set_job(job_id, {'status': 'pending', 'progress': 0,
                         'model_urn': source_context['project_id'] if target_urn == '__cmp__' else target_urn,
                         'message': 'Conectando con Autodesk...'})
        token_result = get_internal_token()
        if isinstance(token_result, tuple):
            token, err = token_result
        else:
            token, err = token_result, None
            
        if err or not token:
            raise Exception(f"Token error: {err}")
        print(f"[Extractor] Token obtenido OK")
        set_job(job_id, {'status': 'pending', 'progress': 10, 'message': 'Autenticacion exitosa. Consultando modelo...'})

        # Fase 1: GUID
        set_job(job_id, {'status': 'pending', 'progress': 20, 'message': 'Buscando metadatos 3D del modelo...'})
        uid_url = f"{APS_MD_URL}/{urn}/metadata"
        headers = {'Authorization': f'Bearer {token}'}
        
        print(f"[Extractor] Fase 1 - GET {uid_url}")
        resp = _aps('GET', uid_url, headers=headers)
        print(f"[Extractor] Fase 1 - Status: {resp.status_code}")
        
        if resp.status_code != 200:
            print(f"[Extractor] Fase 1 - Body: {resp.text[:500]}")
            resp.raise_for_status()
            
        metadata = resp.json().get('data', {}).get('metadata', [])
        print(f"[Extractor] Fase 1 - Encontradas {len(metadata)} vistas")
        
        if not metadata:
            raise Exception("No se encontraron metadatos para este URN.")
        
        # --- Selección inteligente de GUID ---
        # Prioridad 1: default_view_guid de model_config (configurado por el usuario)
        # Prioridad 2: Vista 3D con más elementos (leaf nodes)
        # Prioridad 3: Primera vista de cualquier tipo
        configured_guid = None
        try:
            from db import get_db_connection
            with get_db_connection() as conn:
                cursor = conn.cursor()
                cursor.execute(
                    "SELECT default_view_guid FROM model_config WHERE urn = %s AND app_project_id = %s AND default_view_guid IS NOT NULL",
                    (urn, target_urn if target_urn != '__cmp__' else source_context['authorization_scopes'][0])
                )
                row = cursor.fetchone()
                if row and row[0]:
                    configured_guid = row[0]
                    print(f"[Extractor] default_view_guid encontrado en model_config: {configured_guid}")
        except Exception as db_err:
            print(f"[Extractor] Advertencia: No se pudo consultar model_config: {db_err}")
        configured_name = None
        if target_urn != '__cmp__':
            try:
                from db import get_db_connection
                with get_db_connection() as conn:
                    cursor = conn.cursor()
                    cursor.execute("SELECT default_view_name FROM model_config "
                                   "WHERE urn = %s AND app_project_id = %s", (urn, target_urn))
                    row = cursor.fetchone()
                    configured_name = row[0] if row and row[0] else None
            except Exception as db_err:
                print(f"[Extractor] default_view_name no consultado: {str(db_err)[:120]}")

        guid = None
        vista_usada = None
        available_guids = set()
        views_3d = []
        for view in metadata:
            print(f"[Extractor]   Vista: {view.get('name')} (role={view.get('role')}, guid={view.get('guid')})")
            available_guids.add(view.get('guid'))
            if view.get('role') == '3d':
                views_3d.append(view)

        # Intentar usar el GUID configurado si existe y está disponible en el manifest
        from vista_del_modelo import resolver_vista, mensaje_de_vista_ausente
        pedido_nombre = (vista_pedida or {}).get('name') or configured_name
        pedido_guid = (vista_pedida or {}).get('guid') or configured_guid
        vista_usada, como = resolver_vista(
            [{'name': v.get('name'), 'guid': v.get('guid')} for v in metadata], pedido_nombre, pedido_guid)
        if como == 'no_existe':
            raise Exception(mensaje_de_vista_ausente(pedido_nombre))
        if vista_usada:
            guid = vista_usada['guid']
            print(f"[Extractor] Vista elegida ({como}): {vista_usada.get('name')} ({guid})")
            if not configured_name and target_urn != '__cmp__':
                # Modelos anteriores a la 38: se aprende el nombre de su GUID, una vez.
                try:
                    from db import get_db_connection
                    with get_db_connection() as conn:
                        cursor = conn.cursor()
                        cursor.execute("UPDATE model_config SET default_view_name = %s WHERE urn = %s "
                                       "AND app_project_id = %s AND default_view_name IS NULL",
                                       (vista_usada.get('name'), urn, target_urn))
                        conn.commit()
                except Exception as db_err:
                    print(f"[Extractor] nombre de vista no aprendido: {str(db_err)[:120]}")
        else:
            if configured_guid:
                print(f"[Extractor] ADVERTENCIA: default_view_guid '{configured_guid}' no encontrado en manifest, usando fallback")
            # Fallback INTELIGENTE: elegir la vista 3D con más nodos hoja
            if len(views_3d) == 1:
                guid = views_3d[0]['guid']
                print(f"[Extractor] Fallback: única vista 3D: {guid} (vista: {views_3d[0].get('name')})")
            elif len(views_3d) > 1:
                print(f"[Extractor] Fallback: evaluando {len(views_3d)} vistas 3D para elegir la más completa...")
                best_guid = None
                best_count = -1
                best_name = '?'
                for v3d in views_3d:
                    v_guid = v3d['guid']
                    try:
                        v_resp = requests.get(f"{APS_MD_URL}/{urn}/metadata/{v_guid}", headers=headers, timeout=30)
                        v_resp.raise_for_status()
                        v_objects = v_resp.json().get('data', {}).get('objects', [])
                        # Contar hojas
                        leaf_count = 0
                        def _count_leaves(objs):
                            nonlocal leaf_count
                            for o in objs:
                                ch = o.get('objects', [])
                                if not ch:
                                    leaf_count += 1
                                else:
                                    _count_leaves(ch)
                        _count_leaves(v_objects)
                        print(f"[Extractor]   Vista '{v3d.get('name')}' (guid={v_guid}): {leaf_count} hojas")
                        if leaf_count > best_count:
                            best_count = leaf_count
                            best_guid = v_guid
                            best_name = v3d.get('name', '?')
                    except Exception as ve:
                        print(f"[Extractor]   Vista '{v3d.get('name')}' error: {ve}")
                if best_guid:
                    guid = best_guid
                    print(f"[Extractor] Fallback: mejor vista 3D seleccionada: {best_name} ({best_count} hojas, guid={guid})")
        if not guid:
            guid = metadata[0]['guid']
            print(f"[Extractor] Fallback final: primera vista disponible: {guid}")
        if not vista_usada:
            vista_usada = {'guid': guid, 'name': next((v.get('name') for v in metadata if v.get('guid') == guid), None)}
        print(f"[Extractor] GUID seleccionado final: {guid}")

        # Fase 2.1: Árbol Jerárquico (Para Herencia Tipo->Instancia). Va ANTES que las propiedades
        # (11-nov-2026): sabiendo qué nodos son padres, de cada página solo se retiene en memoria lo
        # que heredan las instancias; el resto va al carrete en disco.
        set_job(job_id, {'status': 'pending', 'progress': 70, 'message': 'Descargando árbol jerárquico (Fusión Semántica)...'})
        # `forceget=true`: por encima de 20 MB Autodesk responde 413 si no se le pide expresamente; y
        # mientras prepara el árbol responde 202, que antes se tomaba como respuesta (y fallaba con
        # INCOMPLETE_APS_HIERARCHY). Los dos casos solo aparecen con modelos grandes.
        hier_url = f"{APS_MD_URL}/{urn}/metadata/{guid}?forceget=true"
        print(f"[Extractor] Fase 2.1 - GET {hier_url}")
        hier_objects = _arbol_de_autodesk(
            hier_url, headers,
            lambda n: set_job(job_id, {'status': 'pending', 'progress': 70,
                                       'message': f'Autodesk prepara el árbol del modelo (intento {n})...'}))

        parent_map = {}
        def build_parent_map(objects_list, parent_id):
            for obj in objects_list:
                obj_id = obj.get('objectid')
                if parent_id is not None:
                    parent_map[obj_id] = parent_id
                children = obj.get('objects', [])
                if children:
                    build_parent_map(children, obj_id)
        build_parent_map(hier_objects, None)
        print(f"[Extractor] Fase 2.1 - Jerarquía extraída: {len(parent_map)} relaciones padre-hijo")

        # Fase 2.2: Verificación Cruzada (Tree Leaves vs Properties Collection)
        # Detectar nodos hoja del árbol que NO están en el collection de propiedades.
        # Esto captura Revit Parts y elementos que la API de propiedades puede omitir.
        tree_all_nodes = {}  # objectid -> name, solo de los nodos con hijos: son los únicos cuyo nombre se consulta
        tree_leaf_ids = set()
        def catalog_tree(objects_list):
            for obj in objects_list:
                oid = obj.get('objectid')
                children = obj.get('objects', [])
                if not children:
                    tree_leaf_ids.add(oid)
                else:
                    tree_all_nodes[oid] = obj.get('name', 'Unnamed')
                    catalog_tree(children)
        catalog_tree(hier_objects)
        
        # ═══════════════════════════════════════════════════════════
        # FILTRO INTEGRAL: Set de nodos PADRES en el árbol SVF.
        # Cualquier nodo que sea padre de otros nodos NO es una
        # instancia física, sino un nodo de tipo/familia/categoría.
        # Esto funciona para TODAS las categorías de Revit sin
        # necesidad de listas negras específicas por nombre.
        # ═══════════════════════════════════════════════════════════
        tree_parent_ids = set(parent_map.values())
        print(f"[Extractor] Fase 2.2 - Detectados {len(tree_parent_ids)} nodos padre (serán excluidos como no-instancias)")
        
        # El árbol ya dio lo que hacía falta (padres, hojas y nombres de los padres): se suelta antes de
        # bajar las propiedades. Con 300.000 nodos son cientos de MB que no deben convivir con lo demás.
        del hier_objects

        # Fase 2: Extracción Properties (Paginada)
        # Usamos POST .../properties:query con paginación para garantizar cobertura total.
        # Fallback al GET legacy si el POST falla.
        #
        # MEMORIA CONSTANTE (11-nov-2026, docs/rendimiento/02). Antes cada página se sumaba a una lista con
        # el modelo entero y de ahí salían tres copias más (filas, filas preparadas y el JSON de la huella):
        # medido, ~31 MB por cada 1.000 elementos; 50.000 elementos pedían 1,6 GB en un servidor de 2 GB.
        # Ahora cada nodo va comprimido a un carrete en disco y en memoria solo quedan los identificadores
        # y las propiedades de los nodos PADRE (tipos, familias, categorías), que son las que se heredan.
        # Esas también van a disco (26-nov-2026, docs/rendimiento/05): en un NWC los padres son los elementos.
        set_job(job_id, {'status': 'pending', 'progress': 40, 'message': 'Descargando propiedades (paginado)...'})

        carrete = _Carrete()
        props_by_id = _PropiedadesEnDisco()
        names_by_id = {}
        externos_de_padres = {}   # objectid -> externalId de los nodos padre: el elemento de cada pieza (docs/visor/81)
        collection_ids = set()

        def _recibir(nodos):
            for node in nodos:
                oid = node.get('objectid')
                collection_ids.add(oid)
                if oid in tree_parent_ids:
                    props_by_id[oid] = node.get('properties', {})
                    names_by_id[oid] = node.get('name', 'Unnamed')
                    externos_de_padres[oid] = node.get('externalId')
                carrete.guardar(node)

        PAGE_SIZE = 500
        query_url = f"{APS_MD_URL}/{urn}/metadata/{guid}/properties:query"
        print(f"[Extractor] Fase 2 - POST paginado {query_url}")

        collection_ready = False
        try:
            offset = 0
            pagination_complete = False
            # Ya no hay tope de 100.000 elementos: el límite era la memoria, no Autodesk. Queda un tope de
            # seguridad muy por encima de cualquier modelo real, por si la paginación no terminara nunca.
            for page in range(EXTRACCION_MAX_PAGINAS):
                payload = {
                    'query': {},
                    'pagination': {'limit': PAGE_SIZE, 'offset': offset}
                }
                for attempt in range(20):
                    resp = _aps('POST', query_url, headers={**headers, 'Content-Type': 'application/json'}, json=payload)
                    if resp.status_code == 202:
                        pct = 40 + int((page * PAGE_SIZE) / max(1, PAGE_SIZE * 10) * 20)
                        set_job(job_id, {'status': 'pending', 'progress': min(pct, 65), 'message': f'Esperando respuesta de Autodesk (intento {attempt+1})...'})
                        time.sleep(5)
                        continue
                    break

                if resp.status_code == 202:
                    raise Exception("Timeout en paginación")
                _fallo_con_motivo(resp)
                batch = _aps_collection(resp)
                _recibir(batch)
                print(f"[Extractor] Fase 2 - Página {page+1}: +{len(batch)} elementos (total: {len(carrete)})")
                set_job(job_id, {'status': 'pending', 'progress': min(40 + page * 3, 65), 'message': f'Descargando propiedades ({len(carrete)} elementos)...'})

                if len(batch) < PAGE_SIZE:
                    pagination_complete = True
                    break  # Ultima pagina demostrada, no limite del bucle.
                offset += PAGE_SIZE
            if not pagination_complete:
                raise IdentityError('INCOMPLETE_EXTRACTION_PAGE_LIMIT')
            collection_ready = True
            print(f"[Extractor] Fase 2 - POST paginado completado: {len(carrete)} elementos totales")

        except IdentityError:
            raise  # limite/malformacion no se convierte en exito via fallback.
        except Exception as paginated_err:
            # POR IDENTIFICADORES, para cualquier tamaño (26-nov-2026, docs/rendimiento/05 §6–§7). Autodesk
            # rechaza la consulta por páginas con 400 «Invalid `query` format: not a JSON object» (visto con el
            # NWC de PL). Los identificadores ya están en el árbol: se piden con `$in` (forma documentada de
            # `properties:query`, la misma de la recuperación de 2.2), por lotes y con memoria constante.
            # Lo bajado a medias se tira.
            nodos_del_modelo = len(tree_leaf_ids) + len(tree_all_nodes)
            carrete.vaciar()
            props_by_id.clear()
            names_by_id.clear()
            collection_ids.clear()
            print(f"[Extractor] Fase 2 - POST paginado falló ({paginated_err}); {nodos_del_modelo} nodos: "
                  f"se piden por identificadores")
            try:
                _propiedades_por_identificadores(
                    query_url, headers, sorted(tree_leaf_ids | set(tree_all_nodes)), _recibir, job_id,
                    lambda: len(carrete))
                collection_ready = True
                print(f"[Extractor] Fase 2 - Por identificadores: {len(carrete)} elementos")
            except IdentityError:
                raise
            except Exception as ids_err:
                # ÚLTIMO RECURSO: el GET que trae la colección ENTERA de una vez (03 §6.5). Solo con modelos
                # pequeños: con uno grande agota la memoria y Render reinicia el servidor, con Docs y el visor.
                carrete.vaciar()
                props_by_id.clear()
                names_by_id.clear()
                collection_ids.clear()
                if nodos_del_modelo > RESPALDO_MAX_NODOS:
                    raise Exception(
                        f"Autodesk no entregó las propiedades ({ids_err}). El modelo es demasiado grande "
                        f"({nodos_del_modelo} nodos) para pedirlas de una vez sin riesgo para el servidor: "
                        f"vuelve a intentarlo más tarde.") from ids_err
                print(f"[Extractor] Fase 2 - Por identificadores falló ({ids_err}), usando GET legacy...")
            prop_url = f"{APS_MD_URL}/{urn}/metadata/{guid}/properties?forceget=true"
            max_retries = 30
            for attempt in (range(max_retries) if not collection_ready else ()):
                resp = _aps('GET', prop_url, headers=headers)
                print(f"[Extractor] Fase 2 (GET fallback) - Intento {attempt+1}/{max_retries}: status={resp.status_code}")
                if resp.status_code == 202:
                    pct = 40 + int((attempt / max_retries) * 25)
                    set_job(job_id, {'status': 'pending', 'progress': pct, 'message': f'Esperando respuesta de Autodesk (intento {attempt+1})...'})
                    time.sleep(5)
                    continue
                resp.raise_for_status()
                _recibir(_aps_collection(resp))
                collection_ready = True
                print(f"[Extractor] Fase 2 (GET fallback) - Recibidos {len(carrete)} elementos")
                break

        if not collection_ready:
            raise Exception("Autodesk tardó demasiado en preparar las propiedades.")

        # Fase 2.2 (sigue): hojas del árbol que la colección de propiedades no trajo.
        missing_leaf_ids = tree_leaf_ids - collection_ids
        
        if missing_leaf_ids:
            print(f"[Extractor] Fase 2.2 - [!] DETECTADOS {len(missing_leaf_ids)} nodos hoja en arbol AUSENTES del collection")
            print(f"[Extractor] Fase 2.2 - Intentando recuperar propiedades individuales para nodos faltantes...")
            set_job(job_id, {'status': 'pending', 'progress': 72, 'message': f'Recuperando {len(missing_leaf_ids)} elementos faltantes...'})
            
            # Intentar recuperar las propiedades de los nodos faltantes en lotes
            missing_list = list(missing_leaf_ids)
            BATCH = 50
            recovered = 0
            for i in range(0, len(missing_list), BATCH):
                batch_ids = missing_list[i:i+BATCH]
                try:
                    q_url = f"{APS_MD_URL}/{urn}/metadata/{guid}/properties:query"
                    q_payload = {
                        'query': {'$in': ['objectid'] + batch_ids}
                    }
                    q_resp = requests.post(q_url, headers={**headers, 'Content-Type': 'application/json'}, json=q_payload, timeout=30)
                    if q_resp.status_code == 200:
                        batch_results = _aps_collection(q_resp)
                        _recibir(batch_results)
                        recovered += len(batch_results)
                except Exception as gap_err:
                    print(f"[Extractor] Fase 2.2 - Error recuperando lote {i//BATCH}: {gap_err}")
            print(f"[Extractor] Fase 2.2 - Recuperados {recovered}/{len(missing_leaf_ids)} elementos faltantes")
        else:
            print(f"[Extractor] Fase 2.2 - [OK] Cobertura completa: {len(tree_leaf_ids)} hojas, todas presentes en collection")

        still_missing = tree_leaf_ids - collection_ids
        if still_missing:
            raise IdentityError('INCOMPLETE_MODEL_COVERAGE', missing_leaves=len(still_missing))

        # Fase 3: Inserción BD y Fusión Genética
        set_job(job_id, {'status': 'pending', 'progress': 80, 'message': 'Estructurando gemelo digital (Fusionando Familias)...'})

        # Nombres de los nodos padre: el de la colección si vino, y si no el del árbol (más completo).
        for oid, oname in tree_all_nodes.items():
            if oid not in names_by_id:
                names_by_id[oid] = oname

        import copy

        def _aplanar(v):
            """Un parametro tiene UN valor. Si APS devuelve varios, se elige.

            Cuando la misma propiedad existe en la instancia y en el tipo, la API
            de propiedades devuelve una LISTA, y esto la guardaba tal cual. En la
            base acababa como el texto '["ACERO CORRUGADO", ""]' y todo el que
            leyera ese campo veia una cadena con corchetes en vez del valor.

            Medido el 13-ago-2026 sobre 2.399.600 valores del inventario real:
            582.567 (24,3%) estaban guardados asi. De ellos, 131.180 llevaban
            dato DENTRO -- material, autor, cliente, fecha de emision del
            proyecto -- y se estaban perdiendo. Los otros 451.387 eran listas de
            cadenas vacias, que es otra cosa: ahi el parametro simplemente no
            esta relleno en el modelo, y aplanar lo deja en vacio, que es lo
            honesto.

            Se queda el PRIMER valor no vacio: en la practica es el de la
            instancia, que manda sobre el del tipo.
            """
            if not isinstance(v, (list, tuple)):
                return v
            for x in v:
                s = str(x).strip() if x is not None else ''
                if s and s != 'None':
                    return x
            return ''

        def deep_merge(target, source):
            for k, v in source.items():
                if isinstance(v, dict):
                    if k not in target or not isinstance(target[k], dict):
                        target[k] = {}
                    deep_merge(target[k], v)
                else:
                    v = _aplanar(v)
                    val_src = str(v).strip() if v is not None else ''
                    if val_src != '' and val_src != 'None':
                        target[k] = copy.deepcopy(v)

        # Las filas del inventario tampoco se juntan en memoria: cada una se valida y va a disco
        # (inventory_identity.SnapshotRows). Si este proceso muere a medias no se publica nada.
        filas = SnapshotRows(target_urn, urn, source_context['item_id'])
        total_instancias = 0
        skipped_nodes = 0
        ejes_descartados = 0   # ejes de tuberías/conexiones (ejes_mep.py): se dicen al terminar
        for node in carrete:
            name = node.get('name', 'Unnamed')
            external_id = node.get('externalId')
            objectid = node.get('objectid')
            if not external_id:
                if objectid in tree_leaf_ids:
                    raise IdentityError('INCOMPLETE_ELEMENT_IDENTITY')
                print(f"[Extractor] [!] Nodo sin externalId descartado: objectid={objectid}, name={name}")
                continue
                
            ancestral_path = []
            curr_id = parent_map.get(objectid)
            while curr_id is not None:
                ancestral_path.append(curr_id)
                curr_id = parent_map.get(curr_id)
            ancestral_path.reverse()
            
            merged_props = {}
            for anc_id in ancestral_path:
                anc_props = props_by_id.get(anc_id, {})
                deep_merge(merged_props, anc_props)
                
            my_props = node.get('properties', {})
            deep_merge(merged_props, my_props)

            # --- LIMPIEZA DE RUIDO (CIVIL 3D) ---
            # Eliminar grupos matemáticos irrelevantes para aligerar la base de datos
            keys_to_remove = [k for k in merged_props.keys() if k.startswith('Sub-entity')]
            for k in keys_to_remove:
                del merged_props[k]

            # --- DEDUPLICAR PREFIJO DE GRUPO EN NOMBRES DE PROPIEDADES (Civil 3D) ---
            # Civil 3D exporta propiedades como:
            #   "SCL_Datos_Metrados": { "SCL_Datos_Metrados - 01_13_DSI_Zona": "DRENAJE URBANO" }
            # El nombre ya contiene el grupo como prefijo. Lo limpiamos:
            #   "SCL_Datos_Metrados": { "01_13_DSI_Zona": "DRENAJE URBANO" }
            cleaned_props = {}
            for group_name, group_vals in merged_props.items():
                if not isinstance(group_vals, dict):
                    cleaned_props[group_name] = group_vals
                    continue
                cleaned_group = {}
                prefix1 = group_name + ' - '   # "SCL_Datos_Metrados - "
                prefix2 = group_name + ' – '   # En dash variant
                prefix3 = group_name + ' — '   # Em dash variant
                for prop_name, prop_val in group_vals.items():
                    clean_name = prop_name
                    import re
                    if prop_name.startswith(group_name) and len(prop_name) > len(group_name):
                        candidate = re.sub(r'^[\\s\\-\\_\\.]+', '', prop_name[len(group_name):])
                        if candidate:
                            clean_name = candidate
                    elif group_name.upper() == 'PROPERTY SETS':
                        match = re.match(r'^.*?\\s*[\\-\\u2013\\u2014]\\s*(.+)$', prop_name)
                        if match:
                            clean_name = match.group(1)
                    cleaned_group[clean_name] = prop_val
                cleaned_props[group_name] = cleaned_group
            merged_props = cleaned_props

            # Inyectar Category Topológico (Modelo SVF)
            # ancestral_path = [Root(0), Category(1), Family(2), Type(3)] 
            # Si se agrupó por niveles = [Root(0), Level(1), Category(2)]
            path_names = [names_by_id.get(anc_id, 'Unnamed') for anc_id in ancestral_path]
            
            revit_cat = '(Unassigned)'
            if len(path_names) > 1:
                candidate = path_names[1]
                # Si path_names[1] es un nombre de archivo (linked model),
                # buscar la categoría real más profundamente en la jerarquía.
                if _is_filename(candidate) and len(path_names) > 2:
                    candidate = path_names[2]
                revit_cat = candidate
            
            # Fallback: si todavía no tenemos categoría válida, intentar
            # leer de las propiedades del elemento (Item::Category o Elemento::Categoría)
            if revit_cat == '(Unassigned)' or _is_filename(revit_cat):
                item_cat = merged_props.get('Item', {}).get('Category', '')
                elem_cat = merged_props.get('Elemento', {}).get('Categoría', '')
                identity_cat = merged_props.get('Datos de identidad', {}).get('Categoría', '')
                for fallback in [item_cat, elem_cat, identity_cat]:
                    if fallback and str(fallback).strip() and str(fallback).strip() != '(Unassigned)':
                        revit_cat = str(fallback).strip()
                        break

            # Normalizar: ES→EN y linked models
            revit_cat = normalize_revit_category(revit_cat)

            # Inyectamos en la estructura que el frontend espera.
            # (NWC/NWD: aquí se guarda la categoría de siempre, la del árbol. La del elemento se calcula AL SERVIR,
            # en inventario_derivado.py: el inventario guardado está sellado y una mejora de reglas no debe obligar
            # a reextraer ni chocar con él -- 29-nov-2026, docs/rendimiento/11.)
            if '__category__' not in merged_props:
                merged_props['__category__'] = {}
            merged_props['__category__']['__category__'] = revit_cat
            
            # ═══════════════════════════════════════════════════════════
            # CLASIFICACIÓN INTEGRAL DE NODOS SVF
            # Prioridad 1: Si el nodo es PADRE de otros → es tipo/familia (NUNCA instancia)
            # Prioridad 2: Si es hoja del árbol → es instancia geométrica
            # Prioridad 3: Regex de nombre con [ID] → instancia (Revit/Civil3D)
            # Prioridad 4: ExternalId con ':' → categoría agrupadora
            # Prioridad 5: IFC con IfcGUID → instancia
            # Esta lógica funciona para TODAS las categorías de Revit
            # sin necesidad de filtros específicos por nombre.
            # ═══════════════════════════════════════════════════════════
            import re
            if objectid in tree_parent_ids:
                # INTEGRAL: Nodo padre → NUNCA es instancia física
                # Cubre: Tipos de tubería, Tipos de muro, Tipos de piso, etc.
                node_type = 'type'
            elif objectid in tree_leaf_ids:
                node_type = 'instance'
            elif re.search(r'\[[\dA-Fa-f]+\]', name):
                node_type = 'instance'
            elif ':' in external_id and not external_id.startswith('urn:'):
                node_type = 'category'
            elif 'IfcGUID' in merged_props.get('Element', {}):
                node_type = 'instance'  # IFC elements son instancias geométricas reales
            else:
                node_type = 'type'
            
            if '__node__' not in merged_props:
                merged_props['__node__'] = {}
            merged_props['__node__']['__node_type__'] = node_type
            
            # ═══════════════════════════════════════════════════════════
            # FILTRO DE COHERENCIA: Solo almacenar instancias geométricas
            # Los nodos 'type' y 'category' son artefactos del árbol SVF:
            #   - 'type':     Definición de familia (e.g., "000_SYP_Empedrado")
            #                 → Sus propiedades YA están heredadas por las instancias
            #                   gracias a la Fusión Genética (deep_merge ancestral).
            #   - 'category': Nodo agrupador (e.g., "Muros:", "Walls")
            #                 → Sin valor para auditoría.
            # Las instancias contienen toda la metadata de auditoría:
            #   Dimensions (Area, Volume, Length), Data (DSI_*), Constraints, etc.
            # ═══════════════════════════════════════════════════════════
            if node_type != 'instance':
                skipped_nodes += 1
                continue

            # --- FILTRO DE ELEMENTOS FANTASMAS (SISTEMAS/ANALÍTICOS) ---
            # Revit exporta lógicas analíticas invisibles (Piping Systems, Lines) 
            # que duplican la data (Length, Partida) del elemento físico principal.
            # Bloqueamos su ingreso a la BD para mantener la pureza de los metrados.
            BLACKLIST_CATEGORIES = {
                'Lines', 'Piping Systems', 'Duct Systems', 
                'Analytical Models', 'Pipe Insulations'
            }
            # revit_cat ya fue normalizado (ES->EN) en el paso previo
            if revit_cat in BLACKLIST_CATEGORIES:
                skipped_nodes += 1
                continue
            
            # --- FILTRO INTEGRAL: CENTERLINES MEP (REVIT) ---
            # En Revit, cada tubería/conexión/conducto genera DOS nodos SVF:
            #   1. La geometría 3D (tubería física) → tiene "Nombre de tipo"
            #   2. Su línea de eje (centerline) → NO tiene "Nombre de tipo"
            # Ambos heredan los mismos parámetros DSI, causando conteo doble.
            # Solución: descartar nodos MEP que carezcan de Type Name. Las categorías, en inglés Y en
            # español (26-oct-2026: «Uniones de tubería» no estaba y Interferencias guardó 439 ejes de
            # codos como conexiones). Ver ejes_mep.py.
            if es_eje_mep(revit_cat, merged_props):
                skipped_nodes += 1
                ejes_descartados += 1
                continue
            
            # A QUÉ ELEMENTO PERTENECE ESTA PIEZA (30-nov-2026, docs/visor/81, elemento_de_pieza.py). En un NWC cada
            # elemento de Revit llega partido en piezas por material: aquí queda dicho de cuál es cada una, para contar
            # por elemento y no por pieza. Sin un elemento en su rama (RVT directo, DWG, IFC), la pieza misma.
            merged_props['__node__']['__elemento__'] = elemento_de_pieza(
                node.get('properties', {}), external_id, list(reversed(ancestral_path)),
                lambda nodo: props_by_id.get(nodo, {}), externos_de_padres.get)

            filas.add({
                "name": name,
                "external_id": external_id,
                "properties": json.dumps(merged_props),
                "project_id": source_context['project_id'],
            })
            total_instancias += 1
            if total_instancias % 5000 == 0:
                set_job(job_id, {'status': 'pending', 'progress': 85,
                                 'message': f'Estructurando gemelo digital ({total_instancias} elementos)...'})

        carrete.close()
        filas.seal()
        print(f"[Extractor] Fase 3 - {total_instancias} instancias geométricas para insertar ({skipped_nodes} nodos type/category descartados, {ejes_descartados} de ellos ejes de tuberías/conexiones)")

        # Una extraccion completa puede tener cero instancias: publica el vacio
        # y cambia generation. No hereda filas de la version anterior.
        # No se añade datetime.now a cada fila: haria diferente el content_hash
        # de un reintento identico y destruiria la idempotencia del snapshot.
        set_job(job_id, {'status': 'pending', 'progress': 90,
                         'message': f'Guardando el inventario ({total_instancias} elementos)...'})
        # Guardar cientos de miles de filas tarda minutos y no pasa por set_job. Sin este latido, el sondeo
        # de estado (get_job) daria el trabajo por muerto a los 10 minutos sin novedad, estando vivo.
        guardado = threading.Event()

        def _latido():
            while not guardado.wait(LATIDO_DE_GUARDADO):
                set_job(job_id, {'status': 'pending', 'progress': 90,
                                 'message': f'Guardando el inventario ({total_instancias} elementos)...'})
        threading.Thread(target=_latido, daemon=True).start()
        try:
            with get_db_connection() as conn:
                repository = InventoryIdentityRepository(conn)
                publication = repository.publish_snapshot(
                    target_urn, urn, filas, expected_active_urn=expected['active_urn'],
                    expected_generation=expected['generation'], allowed_scopes=[target_urn],
                    item_id=source_context['item_id'], complete=True)
                if retire:
                    repository.deactivate_sources(target_urn, retire, allowed_scopes=[target_urn])
                conn.commit()
        finally:
            guardado.set()
        if target_urn != '__cmp__':
            _apuntar_vista_extraida(target_urn, urn, vista_usada)

        set_job(job_id, {'status': 'success', 'progress': 100,
                         'message': f'Extracción completa. {total_instancias} activos insertados'
                                    + (f' ({ejes_descartados} ejes de tuberías/conexiones descartados: no son elementos aparte).' if ejes_descartados else '.')})
        print(f"[Extractor] COMPLETADO: {total_instancias} activos insertados en PostgreSQL")
        print(f"[Extractor] ===== FIN JOB: {job_id} =====\n")
        if target_urn != '__cmp__':
            _preparar_vistas_en_fondo(target_urn, urn)

    except Exception as e:
        import traceback
        traceback.print_exc()
        print(f"[Extractor ERROR] {e}")
        mensaje = str(e)
        if getattr(e, 'code', None) == 'SNAPSHOT_CONTENT_CONFLICT':
            # Una versión tiene UN inventario. Otro distinto de la misma versión es, casi siempre,
            # otra vista (docs/visor/10). Se dice cuál hay, en vez de un código.
            previa = _vista_extraida(target_urn, sanitize_urn(urn)) if target_urn != '__cmp__' else None
            de_cual = f" con la vista «{previa['name']}»" if previa and previa.get('name') else ''
            mensaje = (f"Esta versión ya tiene su inventario extraído{de_cual}, y no se reemplaza: "
                       f"vuelve a importarla eligiendo esa vista, o sube una versión nueva desde Revit.")
        set_job(job_id, {'status': 'error', 'progress': 0,
                         'message': mensaje, 'code': getattr(e, 'code', 'EXTRACTION_FAILED')})
    finally:
        for temporal in (carrete, filas, props_by_id):
            if temporal is not None:
                temporal.close()
        # Liberar el guard de concurrencia para este modelo+scope
        if _key:
            with _EXTRACTING_LOCK:
                _EXTRACTING_KEYS.discard(_key)


@inventory_bp.route('/api/inventory/extract', methods=['POST'])
def start_extraction():
    data = request.get_json() or {}
    urn = data.get('urn')
    target_urn = data.get('target_urn') or urn
    # El frente desde el que se compara. Solo lo lee la extraccion temporal
    # del comparador; en las demas el destino ES el frente.
    scope_hint = data.get('scope') if target_urn == '__cmp__' else None
    reuse_existing_snapshot = data.get('reuse_existing_snapshot') is True and target_urn != '__cmp__'
    if scope_hint is not None and not isinstance(scope_hint, str):
        scope_hint = None

    if not urn:
        return jsonify({'error': 'Missing urn'}), 400

    # Sesion y ACL se comprueban SINCRONICAMENTE antes de crear job/hilo.
    # Los callers internos del extractor ya pasan por la guardia de su ruta.
    from db import get_db_connection
    from inventory_http import authorize_scope
    from inventory_identity import IdentityError
    try:
        with get_db_connection() as conn:
            if target_urn != '__cmp__':
                authorize_scope(conn, target_urn)

            def puede_entrar(frente):
                try:
                    authorize_scope(conn, frente)
                    return True
                except IdentityError:
                    return False
            context = _extraction_source_context(conn, urn, target_urn, scope_hint=scope_hint, puede_entrar=puede_entrar)
            if context.get('documento_de_docs'):
                # Quien lo pide tiene que poder ver el documento en Docs, como para abrirlo allí.
                from routes.docs_cad import _cargar, _guardia_del_plano
                nodo_de_docs = _cargar(context['documento_de_docs'])
                if not nodo_de_docs:
                    return jsonify({'error': 'Ese documento ya no está en Docs.', 'code': 'UNKNOWN_DOCS_VERSION'}), 404
                negativa = _guardia_del_plano(nodo_de_docs)
                if negativa:
                    return negativa
            if reuse_existing_snapshot and context['linked_in_scope']:
                return jsonify({'error': 'El modelo ya esta vinculado al frente.',
                                'code': 'MODEL_ALREADY_LINKED'}), 409
            if target_urn == '__cmp__':
                for authorized_scope in context['authorization_scopes']:
                    authorize_scope(conn, authorized_scope)
            urn = context['source_urn']
    except IdentityError as exc:
        forbidden = {'FORBIDDEN_SCOPE', 'UNRESOLVED_SCOPE', 'SOURCE_PROJECT_CONFLICT',
                     'SOURCE_NOT_REGISTERED', 'PROJECT_UNRESOLVED',
                     'SOURCE_PROJECT_UNRESOLVED'}
        status = 403 if exc.code in forbidden else 409
        if exc.code == 'AUTH_REQUIRED':
            status = 401
        return jsonify({'error': str(exc), 'code': exc.code}), status

    # Sanitize job_id: replace / with _ to avoid breaking Flask URL routing
    safe_urn = urn.replace('/', '_').replace('+', '-')
    job_id = f"job_{safe_urn}_{int(time.time())}"
    
    # Sembrar el job CON su obra antes de arrancar el hilo: el primer sondeo
    # de estado puede llegar antes de que el hilo escriba nada.
    set_job(job_id, {'status': 'queued', 'progress': 0,
                     'message': 'En cola', 'model_urn': context['project_id'] if target_urn == '__cmp__' else target_urn})

    # Iniciar hilo secundario
    task_kwargs = {'scope_hint': scope_hint}
    if reuse_existing_snapshot:
        task_kwargs['reuse_existing_snapshot'] = True
    if context.get('compartido'):
        # Ya comprobado arriba con la sesion: puede entrar en una obra donde el documento esta.
        task_kwargs['compartir'] = True
    # La vista elegida en la ventana de importar: se extrae CON ELLA (vista_del_modelo).
    vista_nombre = str(data.get('view_name') or '').strip() or None
    vista_guid = str(data.get('view_guid') or '').strip() or None
    if vista_nombre or vista_guid:
        task_kwargs['vista_pedida'] = {'name': vista_nombre, 'guid': vista_guid}
    thread = threading.Thread(target=extract_metadata_task, args=(urn, target_urn, job_id),
                              kwargs=task_kwargs)
    thread.daemon = True
    thread.start()

    return jsonify({'job_id': job_id}), 202


@inventory_bp.route('/api/inventory/extract/status/<job_id>', methods=['GET'])
def get_extraction_status(job_id):
    job = get_job(job_id)
    if not job:
        return jsonify({'error': 'Job not found'}), 404
        
    return jsonify({
        'status': job['status'],
        'progress': job['progress'],
        'message': job['message'],
        'reused_snapshot': bool(job.get('reused_snapshot'))
    })


@inventory_bp.route('/api/inventory/viewables/<path:urn>', methods=['GET'])
def get_model_viewables(urn):
    """
    Consulta las vistas publicadas (viewables) de un modelo ya traducido en ACC.
    Devuelve la lista de vistas 3D y 2D con su GUID y nombre.
    """
    try:
        from urllib.parse import unquote
        urn = unquote(urn)  # Decode %2F -> / etc.
        urn = sanitize_urn(urn)  # Convert to URL-safe base64
        
        token_result = get_internal_token()
        if isinstance(token_result, tuple):
            token, err = token_result
            if err:
                return jsonify({'error': f'Token error: {err}'}), 500
        else:
            token = token_result

        url = f"{APS_MD_URL}/{urn}/metadata"
        headers = {'Authorization': f'Bearer {token}'}
        
        print(f"[Viewables] Fetching: {url}")
        resp = requests.get(url, headers=headers, timeout=30)
        
        if resp.status_code == 202:
            return jsonify({'views': [], 'message': 'Model still processing'}), 202
        if resp.status_code == 401:
            return jsonify({'error': 'Autodesk token expired or invalid'}), 401
        resp.raise_for_status()
        
        metadata = resp.json().get('data', {}).get('metadata', [])
        
        views = []
        for view in metadata:
            views.append({
                'guid': view.get('guid'),
                'name': view.get('name', 'Unnamed View'),
                'role': view.get('role', 'unknown'),
                'is3D': view.get('role') == '3d'
            })
        
        print(f"[Viewables] Found {len(views)} views for URN: {urn[:40]}...")
        return jsonify({'views': views})
        
    except Exception as e:
        import traceback
        traceback.print_exc()
        print(f"[Viewables Error] {e}")
        return jsonify({'error': str(e)}), 500

