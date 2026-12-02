"""Ver archivos CAD (DWG, Civil 3D, RVT, IFC...) dentro del CDE de Documentos.

Los archivos de Docs viven en Google Cloud Storage. El visor de Autodesk no sabe
leer un DWG: solo lee SVF/SVF2, el formato que produce Model Derivative. Es lo
mismo que hace ACC por dentro — cuando subes un DWG, Autodesk lo traduce en
segundo plano y luego lo muestra con este mismo visor.

Asi que el camino es: GCS -> bucket OSS de APS -> traduccion -> URN -> visor.

La traduccion arranca AL SUBIR (pretraducir_en_fondo, hilo desde
upload-confirm), como hace ACC: cuando alguien pulsa "Ver", el modelo ya esta
listo o en curso. Fue al reves hasta el 28-ago-2026 ("bajo demanda, solo se
gastan creditos en lo que alguien abre"): el dueno decidio pagar la traduccion
de todo CAD subido a cambio de aperturas sin espera. El endpoint /translate
sigue existiendo como red de seguridad para lo subido antes o si el hilo
muere. El resultado queda guardado en file_versions.metadata (columna JSONB
que ya existia), de modo que las aperturas siguientes son inmediatas y no
hizo falta ninguna migracion de esquema.

Se guarda POR VERSION a proposito: una version nueva del DWG es otro archivo y
hay que volver a traducirla.
"""
import base64
import json
import os
import tempfile
import time
import zipfile
from urllib.parse import quote, urljoin, urlparse

import requests
from concurrent.futures import ThreadPoolExecutor as _ThreadPoolExecutor
from flask import Blueprint, request, jsonify, g

from politica import publico_en_lectura

from aps import get_internal_token
from db import get_db_connection
from gcs_manager import get_blob_data

docs_cad_bp = Blueprint('docs_cad', __name__)

APS_BASE = 'https://developer.api.autodesk.com'

# Formatos que Model Derivative sabe traducir y que aparecen en una obra civil.
CAD_EXTENSIONS = (
    '.dwg', '.dxf', '.dwf', '.dwfx',          # AutoCAD / Civil 3D
    '.rvt', '.rfa',                            # Revit
    '.ifc',                                    # IFC / openBIM
    '.nwd', '.nwc',                            # Navisworks
    '.dgn',                                    # MicroStation
    '.3dm', '.sat', '.step', '.stp', '.iges', '.igs',
    '.obj', '.fbx', '.stl',
)

# Traducciones que superan esto se dan por perdidas y se pueden relanzar.
STALE_SECONDS = 60 * 60

# Formatos que un DWG puede llevar ENGANCHADOS sin contenerlos: ortofotos,
# imagenes insertadas y xrefs. AutoCAD guarda solo la RUTA a estos archivos, no
# su contenido, asi que subir el .dwg suelto llega siempre incompleto — es lo
# que avisa Autodesk con "Missing reference ... not uploaded".
#
# SOLO raster. Los xrefs entre dibujos quedan FUERA a proposito: dos planos en
# la misma carpeta casi nunca se referencian entre si, y al incluirlos cada uno
# arrastraba al otro — con archivos de 400 MB el paquete se vuelve absurdo.
# Saber que DWG referencia a cual exige leer el propio DWG; hasta entonces, mas
# vale quedarse corto que empaquetar de mas.
REFERENCE_EXTENSIONS = (
    '.tif', '.tiff', '.jpg', '.jpeg', '.png', '.bmp', '.gif',   # ortofotos e imagenes
    '.ecw', '.sid', '.jp2', '.j2k',                              # raster comprimido de cartografia
    '.tfw', '.jgw', '.pgw', '.wld',                              # world files (georreferencia)
)

# Formatos que ADMITEN referencias externas. Un RVT o un IFC se bastan solos.
HOST_EXTENSIONS = ('.dwg', '.dxf', '.dgn')

# Tope del paquete. Una ortofoto puede pesar cientos de MB y el backend vive en
# una instancia modesta: mejor un aviso claro que quedarse sin memoria.
MAX_PACKAGE_BYTES = 1024 * 1024 * 1024   # 1 GB
# Por encima de esto la subida va troceada (S3 exige multipart en piezas).
PART_SIZE = 90 * 1024 * 1024


def is_cad_file(name):
    return bool(name) and name.lower().endswith(CAD_EXTENSIONS)


def _bucket_key():
    """Bucket propio, derivado del client id (los buckets son globales en APS)."""
    cid = (os.getenv('APS_CLIENT_ID') or 'ecd').lower()
    safe = ''.join(ch for ch in cid if ch.isalnum())[:18]
    return os.getenv('APS_DOCS_BUCKET') or ('ecd-docs-cad-%s' % safe)


def _headers(token, extra=None):
    h = {'Authorization': 'Bearer %s' % token}
    if extra:
        h.update(extra)
    return h


def _ensure_bucket(token):
    """Crea el bucket si no existe. 409 = ya estaba, que es exito."""
    key = _bucket_key()
    r = requests.post(
        '%s/oss/v2/buckets' % APS_BASE,
        headers=_headers(token, {'Content-Type': 'application/json'}),
        json={'bucketKey': key, 'policyKey': 'persistent'},
        timeout=30)
    if r.status_code in (200, 409):
        return key, None
    return None, 'No se pudo preparar el bucket APS: %s' % r.text[:200]


# Autodesk firma como mucho 25 trozos por peticion (signeds3upload, `parts`).
PARTES_POR_TANDA = 25


def _firmar_tanda(token, bucket, object_key, primera, cuantas, upload_key=None):
    """URL firmadas para los trozos `primera`..`primera + cuantas - 1` (60 min).

    La primera tanda abre la subida y trae su `uploadKey`; las siguientes la
    reutilizan, porque todos los trozos son de la MISMA subida multiparte."""
    url = ('%s/oss/v2/buckets/%s/objects/%s/signeds3upload?firstPart=%d&parts=%d&minutesExpiration=60'
           % (APS_BASE, bucket, object_key, primera, cuantas))
    if upload_key:
        url += '&uploadKey=%s' % upload_key
    r = requests.get(url, headers=_headers(token), timeout=60)
    if not r.ok:
        return None, 'No se pudo pedir la URL de subida: %s' % r.text[:200]
    info = r.json()
    if not info.get('urls'):
        return None, 'APS no devolvio URL de subida'
    return info, None


def _upload_to_oss(token, bucket, object_key, source, size=None, avisar=None):
    """Sube por S3 firmado (la subida directa a OSS esta descontinuada).

    `source` puede ser bytes o un fichero abierto en binario — un paquete con
    ortofotos no cabe comodamente en memoria.

    Tres pasos: pedir URL(es) firmada(s), PUT a S3, y confirmar a APS. Si el
    tamaño supera PART_SIZE se pide una URL por trozo, porque S3 no admite un
    PUT unico ilimitado.

    `avisar(hechas, total)` se llama al empezar y tras cada bloque. Es lo unico
    que sabe de verdad como va este tramo: hasta que Autodesk no acepta el
    fichero no hay manifiesto, y la pantalla se quedaba en 0% durante minutos
    —tres minutos y medio con el DWG de 260 MB— para saltar despues a 99%.
    """
    if size is None:
        size = len(source) if isinstance(source, (bytes, bytearray)) else None
    partes = 1
    if size:
        partes = max(1, (size + PART_SIZE - 1) // PART_SIZE)
    def _contar(hechas):
        if avisar:
            try:
                avisar(hechas, partes)
            except Exception:
                pass          # contar el avance jamas puede tumbar una subida
    _contar(0)

    # minutesExpiration=60, el maximo. Autodesk firma para DOS MINUTOS por
    # defecto (se veia en la URL: X-Amz-Expires=119) y un modelo de obra no cabe
    # en dos minutos: la URL caducaba a mitad de subida y el trozo moria con un
    # EOF de SSL, que ademas no se parece en nada a "ha caducado".
    #
    # EN TANDAS DE 25 (2-dic-2026, docs/visor/85). Autodesk firma como mucho 25
    # trozos por peticion: con trozos de 90 MB eso eran los 2 GB del tope de
    # subida. Los RVT de arquitectura del hospital pesan hasta 3,1 GB, asi que el
    # resto se pide con la MISMA uploadKey (`firstPart`), y cada tanda justo
    # antes de usarla: sus URL tambien caducan a los 60 minutos.
    info, error = _firmar_tanda(token, bucket, object_key, 1, min(partes, PARTES_POR_TANDA))
    if error:
        return None, error
    upload_key = info.get('uploadKey')
    urls = list(info.get('urls') or [])

    class _Ventana:
        """Un tramo del fichero como objeto legible: requests lo envia a
        trocitos (8 KB) directamente desde disco, con Content-Length del
        tramo. Leer cada parte entera con read(PART_SIZE) ponia 90 MB en RAM
        por trozo — asi tumbo el hilo de un DWG de 260 MB a la instancia de
        512 MB (los dos 502 y el 503 que vio el dueno). Y el tamano de parte
        no puede bajar: 90 MB x 25 partes es lo que permite el tope de subida
        de 2 GB con una sola tanda de URLs firmadas."""
        def __init__(self, fichero, inicio, tam):
            self._f, self._ini, self._tam, self._pos = fichero, inicio, tam, 0

        def __len__(self):
            return self._tam

        def rebobinar(self):
            self._pos = 0

        def read(self, n=-1):
            if self._pos >= self._tam:
                return b''
            if n is None or n < 0:
                n = self._tam - self._pos
            n = min(n, self._tam - self._pos)
            self._f.seek(self._ini + self._pos)
            datos = self._f.read(n)
            self._pos += len(datos)
            return datos

    def _subir_trozo(url, datos, numero):
        """Con reintentos. Un modelo de 300 MB cruzando la red de una obra se
        corta: perder la subida entera por un corte de un trozo es tirar diez
        minutos de espera del usuario."""
        ultimo = None
        for intento in range(3):
            try:
                if hasattr(datos, 'rebobinar'):
                    datos.rebobinar()
                put = requests.put(url, data=datos, timeout=1800)
                if put.ok:
                    return None
                ultimo = 'Autodesk rechazo el bloque %d (%s)' % (numero, put.status_code)
            except Exception as e:
                ultimo = 'Se corto la conexion en el bloque %d: %s' % (numero, str(e)[:120])
            time.sleep(2 * (intento + 1))
        return ultimo

    if isinstance(source, (bytes, bytearray)):
        total = len(source)
        trozo_de = lambda i: source[(i - 1) * PART_SIZE:i * PART_SIZE]
    else:
        source.seek(0, os.SEEK_END)
        total = source.tell()
        trozo_de = lambda i: _Ventana(source, (i - 1) * PART_SIZE, min(PART_SIZE, total - (i - 1) * PART_SIZE))
    if size is None and total:
        partes = max(1, (total + PART_SIZE - 1) // PART_SIZE)   # sin tamaño declarado, el del contenido

    es_fichero = not isinstance(source, (bytes, bytearray))
    for i in range(1, partes + 1):
        if es_fichero and (i - 1) * PART_SIZE >= total:
            break                                  # como antes: el fichero se acabó antes que el tamaño declarado
        if i > len(urls):
            mas, error = _firmar_tanda(token, bucket, object_key, i, min(PARTES_POR_TANDA, partes - i + 1),
                                       upload_key)
            if error:
                return None, error
            urls.extend(mas.get('urls') or [])
            if i > len(urls):
                return None, 'APS no devolvio URL para el bloque %d' % i
        fallo = _subir_trozo(urls[i - 1], trozo_de(i), i)
        if fallo:
            return None, fallo
        _contar(i)

    done = requests.post(
        '%s/oss/v2/buckets/%s/objects/%s/signeds3upload' % (APS_BASE, bucket, object_key),
        headers=_headers(token, {'Content-Type': 'application/json'}),
        json={'uploadKey': upload_key}, timeout=300)
    if not done.ok:
        return None, 'APS rechazo el cierre de la subida: %s' % done.text[:200]

    obj = done.json()
    return obj.get('objectId'), None


def _urn_of(object_id):
    """URN en base64 URL-SAFE sin relleno, que es lo que espera Model Derivative.

    Antes usaba base64 estandar. Ese alfabeto incluye '/' y '+', y el urn viaja
    DENTRO de la ruta al consultar el manifiesto:

        GET /modelderivative/v2/designdata/<urn>/manifest

    Una barra ahi parte la ruta y la peticion se va a otro sitio. Medido sobre
    3.000 nombres de fichero realistas y sobre nombres con tildes y enies, no
    salio ni uno: por eso nunca dio la cara. Pero es cuestion del contenido
    exacto de los bytes, no de suerte, y el dia que salga sera un fallo
    incomprensible en un solo modelo.

    El cambio es seguro: url-safe y estandar dan EXACTAMENTE el mismo resultado
    salvo justo en esos casos, asi que los urn ya guardados siguen valiendo.
    """
    return base64.urlsafe_b64encode(object_id.encode('utf-8')).decode('utf-8').rstrip('=')


def _start_translation(token, urn, force=False, root_filename=None,
                       master_views=False, vistas_pdf=False):
    """Lanza la traduccion a SVF2 (2D y 3D).

    SIN forzar por defecto. Con `x-ads-force` cada peticion rehace el trabajo
    desde cero, y dos llamadas casi simultaneas chocaban con un 409 Conflict
    ("conflicts with a previous request that is in-progress"): la primera
    traducia bien y la segunda devolvia error. Sin forzar, una llamada
    repetida sobre un trabajo ya lanzado responde 200 y se limita a informar
    del que ya existe — que es justo lo que queremos.

    rootFilename + compressedUrn irian aqui si algun dia se aceptan ZIP con
    referencias externas (xrefs de Civil). Por ahora, archivo suelto.
    """
    formato = {'type': 'svf2', 'views': ['2d', '3d']}

    # VISTA MAESTRA: solo si se PIDE, nunca por defecto.
    #
    # 'generateMasterViews' hace que Autodesk componga vistas 3D con toda la
    # geometria del modelo aunque el Revit no publique ninguna. Es tentador
    # encenderlo siempre —resuelve el "no se ve el 3D" de un plumazo— y se probo
    # asi: un modelo que publicaba 2 laminas paso a mostrar 8 vistas, 6 de ellas
    # vistas de fase internas (Existente, Derribado, Reposicion...) que el autor
    # NO habia publicado.
    #
    # Y ahi esta el problema: un ECD tiene que ensenar lo que el modelo EMITE.
    # Quien modela decide que se comparte; generar vistas por nuestra cuenta es
    # ensenar algo que nadie aprobo, y en una obra con revisiones y codigos de
    # idoneidad eso es justo lo contrario de lo que se persigue.
    #
    # Asi que queda como una accion explicita, para el caso en que alguien
    # necesita ver la geometria de un modelo que no publica 3D y asume lo que
    # eso significa.
    if master_views and root_filename and str(root_filename).lower().endswith('.rvt'):
        formato['advanced'] = {'generateMasterViews': True}

    # LAS VISTAS 2D DE UN DWG, DIBUJADAS POR AUTOCAD (21-sep-2026). Sin esto,
    # Autodesk traduce el DWG con su conversor antiguo, que lo redibuja con sus
    # propias reglas: en las presentaciones salian capas que el cadista dejo
    # apagadas. El dueno: «debemos respetar el CAD original; lo que se ve en CAD
    # en mi PC, que se vea igual en la web». Con '2dviews': 'pdf' cada vista 2D
    # --el espacio modelo y cada presentacion-- la dibuja el motor de AutoCAD,
    # como al imprimir: capas, ventanas, capas inutilizadas por ventana, orden
    # de dibujo. Es lo que hace ACC: medido en su visor con el mismo DWG, sus
    # cuatro vistas 2D son PDF.
    if vistas_pdf:
        formato.setdefault('advanced', {})['2dviews'] = 'pdf'

    payload = {
        'input': {'urn': urn},
        'output': {
            'destination': {'region': 'us'},
            'formats': [formato],
        },
    }
    if root_filename:
        # SOLO si de verdad es un ZIP. 'compressedUrn' le dice a Autodesk "lo que
        # te mande es un paquete: abrelo y busca dentro este archivo". Para un
        # DWG que viaja con sus ortofotos es correcto; para un RVT suelto NO, y
        # entonces Autodesk intenta descomprimir un fichero que no es un ZIP y
        # responde 'Tr worker fail to download' — un mensaje que suena a problema
        # de red y manda a buscar donde no es. Costo dos traducciones y una
        # comparacion byte a byte del fichero descubrirlo.
        if str(root_filename).lower().endswith('.zip'):
            payload['input']['compressedUrn'] = True
            payload['input']['rootFilename'] = root_filename
    cabeceras = {'Content-Type': 'application/json'}
    if force:
        cabeceras['x-ads-force'] = 'true'
    r = requests.post(
        '%s/modelderivative/v2/designdata/job' % APS_BASE,
        headers=_headers(token, cabeceras), json=payload, timeout=60)
    # 409 = ya hay un trabajo en marcha para este mismo archivo. No es un fallo:
    # es exactamente el estado que buscabamos.
    if r.status_code == 409:
        return {'result': 'in-progress'}, None
    if r.status_code not in (200, 201):
        return None, 'Model Derivative rechazo el trabajo: %s' % r.text[:200]
    return r.json(), None


def _first_error(manifest):
    """Primer mensaje de error del manifiesto, para guardar la causa real."""
    for d in (manifest or {}).get('derivatives', []):
        for msg in (d.get('messages') or []):
            if msg.get('type') == 'error':
                t = msg.get('message')
                if isinstance(t, list):
                    t = ' | '.join(str(x) for x in t)
                return str(t)[:300]
    return None


def _tam_en_autodesk(token, bucket, object_key):
    """Cuanto pesa el objeto en el almacen de Autodesk, o None si no esta.

    Sirve para saber si lo que hay alli es el fichero ENTERO. Ver
    `_esta_entero`, que es quien decide.
    """
    try:
        det = requests.get(
            '%s/oss/v2/buckets/%s/objects/%s/details' % (APS_BASE, bucket, object_key),
            headers=_headers(token), timeout=30)
        if not det.ok:
            return None
        return int(det.json().get('size') or 0) or None
    except Exception:
        return None


def _progreso_de_subida(cad):
    """Cuanto lleva enviado a Autodesk, en porcentaje, a partir de los bloques.

    Con un solo bloque no hay nada que repartir y se devuelve cadena vacia: el
    visor vuelve al circulo, que es mas honesto que una barra inventada.
    """
    hechas = cad.get('bloques')
    total = cad.get('bloques_total')
    if not total or total < 2 or hechas is None:
        return ''
    return '%d%%' % min(99, int(round(100.0 * hechas / total)))


def _esta_entero(token, bucket, object_key, node):
    """¿Esta en Autodesk el fichero de esta version, y COMPLETO?

    EL DEFECTO QUE ESTO CORRIGE. Antes bastaba con que el objeto pesara mas de
    cero. Una subida que llegaba cortada quedaba asi para siempre: Autodesk
    respondia «the drawing file is invalid», el usuario pulsaba «Volver a
    intentarlo», el backend veia «ya esta subido» y relanzaba la traduccion
    SOBRE LA MISMA COPIA MALA. Medido en produccion el 15-sep-2026 con un DWG
    de 260,3 MB: fallaba siempre aqui, ACC lo traducia sin problema, y subido
    de nuevo como archivo nuevo tradujo tambien aqui.

    Solo se compara cuando el fichero viaja SUELTO. Si lleva referencias, lo
    que sube es un paquete comprimido y su tamaño no es el del documento.
    """
    tam_alla = _tam_en_autodesk(token, bucket, object_key)
    if not tam_alla:
        return False
    esperado = 0 if node.get('refs') else (node.get('size') or 0)
    if esperado and tam_alla != esperado:
        print('[CAD] la copia en Autodesk de %s no coincide (%d de %d bytes): se vuelve a subir'
              % (node.get('name'), tam_alla, esperado))
        return False
    return True


def _manifest(token, urn):
    r = requests.get(
        '%s/modelderivative/v2/designdata/%s/manifest' % (APS_BASE, urn),
        headers=_headers(token), timeout=30)
    if r.status_code == 404:
        return None, None                     # aun no hay manifiesto: recien lanzado
    if not r.ok:
        return None, 'No se pudo leer el estado: %s' % r.text[:200]
    return r.json(), None


def _object_key_for(node, pdf=False):
    """Clave estable del objeto en APS para esta VERSION del archivo.

    Cambia si el dibujo pasa a llevar referencias: subir una ortofoto a la
    carpeta cambia la clave, luego cambia el URN, luego se retraduce. Es lo
    correcto — el dibujo completo NO es el mismo modelo que el dibujo suelto.

    Con `pdf` --las vistas dibujadas por AutoCAD, ver `_start_translation`-- es
    OTRO objeto y por tanto otro URN: la traduccion de siempre se sigue viendo
    mientras se prepara la nueva, y ningun plano se queda sin poder abrirse.
    """
    marca = '-pdf2d' if pdf else ''
    if node.get('refs'):
        return 'docs-%s%s-pkg.zip' % (node['v_id'] or node['id'], marca)
    ext = os.path.splitext(node['name'])[1].lower()
    return 'docs-%s%s%s' % (node['v_id'] or node['id'], marca, ext)


def _urn_for(node, bucket, pdf=False):
    """URN deducido de bucket + clave. Deterministico.

    Antes el URN se guardaba en la base y esa copia era la fuente de verdad;
    si una escritura fallida la pisaba, el archivo quedaba inalcanzable aunque
    Autodesk ya lo hubiera traducido. Ahora se recalcula siempre y la fuente de
    verdad es el manifiesto de APS. La base solo cachea el estado.
    """
    return _urn_of('urn:adsk.objects:os.object:%s/%s' % (bucket, _object_key_for(node, pdf=pdf)))


# ── Persistencia: la traduccion se guarda en la VERSION, no en el nodo ──────
def _load_node(node_id, version_id=None):
    """El documento y su version ACTUAL, o la version pedida.

    UNA VERSION CONCRETA (21-sep-2026). El visor de planos abria siempre la
    version actual: al elegir la V1 en el portal, el plano no cambiaba (el
    dueno: «las versiones existen; solo que al elegir otra no se actualiza»).
    Ahora se carga la pedida, y tiene que ser de ESTE documento: una version de
    otro no existe aqui. Cada version tiene su propio objeto en Autodesk
    (`_object_key_for` usa su id) y su propio estado de traduccion.
    """
    if version_id is not None:
        import uuid as _uuid
        try:
            _uuid.UUID(str(version_id))
        except (ValueError, AttributeError, TypeError):
            return None
    with get_db_connection() as conn:
        cur = conn.cursor()
        if version_id is not None:
            cur.execute("""
                SELECT n.id, n.name, n.model_urn, v.gcs_urn, n.current_version_id,
                       COALESCE(v.size_bytes, 0) AS tam,
                       -- El metadato del nodo solo vale para la version actual
                       -- (archivos antiguos sin versionar): igual que abajo.
                       COALESCE(CASE WHEN v.id = n.current_version_id THEN n.metadata END,
                                '{}'::jsonb) || COALESCE(v.metadata, '{}'::jsonb),
                       v.id, n.parent_id
                FROM file_nodes n
                JOIN file_versions v ON v.id = %s AND v.file_node_id = n.id
                WHERE n.id = %s AND n.is_deleted = FALSE
            """, (str(version_id), node_id))
        else:
            cur.execute("""
                SELECT n.id, n.name, n.model_urn, n.gcs_urn, n.current_version_id,
                       COALESCE(n.size_bytes, 0) AS tam,
                       -- El metadato puede estar en la version o, en archivos
                       -- antiguos sin versionar, en el propio nodo. Se fusionan con
                       -- la version a la derecha, que es la que manda.
                       COALESCE(n.metadata, '{}'::jsonb) || COALESCE(v.metadata, '{}'::jsonb),
                       v.id, n.parent_id
                FROM file_nodes n
                LEFT JOIN file_versions v ON v.id = n.current_version_id
                WHERE n.id = %s AND n.is_deleted = FALSE
            """, (node_id,))
        row = cur.fetchone()
        if not row:
            return None
        node = {
            'id': row[0], 'name': row[1], 'model_urn': row[2], 'gcs_urn': row[3],
            'version_id': row[4], 'size': row[5] or 0, 'meta': row[6] or {},
            'v_id': row[7], 'parent_id': row[8], 'refs': [],
            # La version que se pidio (None = la actual): el trabajo en segundo
            # plano tiene que traducir ESA, no la actual.
            'version_pedida': str(version_id) if version_id is not None else None,
        }

        # Referencias: los archivos de LA MISMA CARPETA que este dibujo puede
        # necesitar. El usuario sube el DWG y sus ortofotos como documentos
        # normales del CDE; el empaquetado es cosa nuestra y no se ve.
        #
        # `skip_refs` es la marca de rendicion: si el paquete ya hizo fracasar
        # una traduccion, se vuelve al dibujo suelto. Mas vale el plano sin su
        # ortofoto que una pantalla de error — y hay formatos raster que tumban
        # al extractor de Autodesk (visto con .ecw: exit code -1073741831).
        salta_refs = bool(((node['meta'] or {}).get('cad') or {}).get('skip_refs'))
        if not salta_refs and node['parent_id'] and node['name'].lower().endswith(HOST_EXTENSIONS):
            cur.execute("""
                SELECT name, gcs_urn, COALESCE(size_bytes, 0)
                FROM file_nodes
                WHERE parent_id = %s AND id <> %s AND is_deleted = FALSE
                  AND node_type = 'FILE' AND gcs_urn IS NOT NULL
                ORDER BY name
            """, (node['parent_id'], node['id']))
            for nombre, gcs, tam in cur.fetchall():
                if nombre.lower().endswith(REFERENCE_EXTENSIONS):
                    node['refs'].append({'name': nombre, 'gcs_urn': gcs, 'size': tam or 0})
    return node


def _cargar(node_id, version_id=None):
    """`_load_node` con la version solo si se pidio una."""
    return _load_node(node_id, version_id) if version_id else _load_node(node_id)


def _save_cad_meta(node, patch):
    """Guarda el estado de traduccion. Si el nodo no tiene fila de version
    (archivos antiguos, anteriores al versionado), cae al propio nodo."""
    meta = dict(node['meta'].get('cad') or {})
    meta.update(patch)
    with get_db_connection() as conn:
        cur = conn.cursor()
        if node['v_id']:
            cur.execute(
                "UPDATE file_versions SET metadata = COALESCE(metadata,'{}'::jsonb) "
                "|| jsonb_build_object('cad', %s::jsonb) WHERE id = %s",
                (json.dumps(meta), node['v_id']))
        else:
            cur.execute(
                "UPDATE file_nodes SET metadata = COALESCE(metadata,'{}'::jsonb) "
                "|| jsonb_build_object('cad', %s::jsonb) WHERE id = %s",
                (json.dumps(meta), node['id']))
        conn.commit()
    return meta


# ── LAS VISTAS DE AUTOCAD ('2dviews': 'pdf') ─────────────────────────────────

def _admite_vistas_pdf(node):
    """Solo los DWG: la opcion '2dviews' de Autodesk es para dibujos de AutoCAD."""
    return str((node or {}).get('name') or '').lower().endswith('.dwg')


def _save_cad_meta_pdf(node, patch):
    """El estado de la traduccion con vistas de AutoCAD, en `cad.vistas_pdf`.

    Aparte del de siempre (`cad.urn`, `cad.status`), que sigue siendo el de la
    traduccion antigua: el lector anterior la usa, y es la que se enseña
    mientras se prepara la nueva. Se acumula en el propio nodo para que los
    avisos de un mismo trabajo no se pisen entre si.
    """
    cad = dict((node.get('meta') or {}).get('cad') or {})
    rama = dict(cad.get('vistas_pdf') or {})
    rama.update(patch)
    meta = _save_cad_meta(node, {'vistas_pdf': rama})
    cad['vistas_pdf'] = rama
    node['meta'] = dict(node.get('meta') or {}, cad=meta if isinstance(meta, dict) else cad)
    return rama


def _copiar_en_oss(token, bucket, origen, destino):
    """Copia un objeto dentro del almacen de Autodesk, sin volver a subirlo.

    Pasar a las vistas de AutoCAD un DWG que ya estaba en Autodesk no exige
    mover otra vez sus cientos de MB desde nuestro almacen: la copia la hace
    Autodesk en su lado. Si no la acepta, se sube como siempre.
    """
    from urllib.parse import quote
    try:
        r = requests.put('%s/oss/v2/buckets/%s/objects/%s/copyto/%s'
                         % (APS_BASE, bucket, quote(origen, safe=''), quote(destino, safe='')),
                         headers=_headers(token), timeout=300)
        if r.ok:
            return True
        print('[CAD pdf] Autodesk no hizo la copia (%s): se sube desde el almacen' % r.status_code)
    except Exception as e:
        print('[CAD pdf] la copia en Autodesk fallo: %s' % str(e)[:120])
    return False


def _build_package(node):
    """Arma el ZIP con el dibujo y sus referencias. Devuelve (fichero, tam, raiz).

    Va a un fichero TEMPORAL, no a memoria: una ortofoto puede pesar cientos de
    MB y el backend corre en una instancia modesta.

    Todo se escribe PLANO, en la raiz del ZIP. AutoCAD guarda las rutas de sus
    referencias de forma relativa o sin ruta, y con todo junto en el mismo nivel
    es como mas veces resuelve.
    """
    total = (node.get('size') or 0) + sum(r['size'] for r in node['refs'])
    if total > MAX_PACKAGE_BYTES:
        return None, 0, None, ('El dibujo y sus referencias suman %d MB, mas del limite. '
                               'Sube menos imagenes a esa carpeta o reduce su tamaño.'
                               % (total // (1024 * 1024)))

    tmp = tempfile.TemporaryFile()
    try:
        with zipfile.ZipFile(tmp, 'w', zipfile.ZIP_DEFLATED, allowZip64=True) as z:
            contenido, _ = get_blob_data(node['gcs_urn'])
            if not contenido:
                return None, 0, None, 'El dibujo esta vacio en GCS'
            z.writestr(os.path.basename(node['name']), contenido)
            for ref in node['refs']:
                try:
                    datos, _ = get_blob_data(ref['gcs_urn'])
                except Exception:
                    datos = None
                if datos:
                    # Una referencia que no se pueda leer no debe tumbar el
                    # paquete: el dibujo se vera incompleto, pero se vera.
                    z.writestr(os.path.basename(ref['name']), datos)
        tam = tmp.tell()
        tmp.seek(0)
        return tmp, tam, os.path.basename(node['name']), None
    except Exception as e:
        try:
            tmp.close()
        except Exception:
            pass
        return None, 0, None, 'No se pudo armar el paquete: %s' % e


# Un mismo fichero no viaja dos veces A LA VEZ hacia Autodesk: la subida lo
# pre-traduce en un hilo y, si alguien lo abre en ese instante, /translate
# lanzaria OTRO hilo con los mismos 260 MB. El candado hace que el segundo
# se vaya sin hacer nada; el sondeo de /status les sirve a los dos.
_PRETRADUCCIONES_EN_CURSO = set()
_CANDADO_PRETRADUCCION = __import__('threading').Lock()

# LA COLA, ACOTADA A DOS. Cada pre-traduccion baja el fichero entero de GCS a
# un temporal y lo reenvia a Autodesk: es pesada en disco y en red. Con un
# hilo suelto por fichero, cargar 100 planos lanzaba 100 a la vez y mataba la
# instancia (512 MB, disco efimero) -- la misma muerte que provoco un solo
# DWG de 260 MB antes de trocear la subida. Con dos obreros, los 100 entran
# igual: hacen COLA y van saliendo. Nadie espera delante de la pantalla,
# porque esto es de fondo por definicion.
# CUATRO desde el 28-ago-2026: la instancia paso de 0,1 CPU / 512 MB al plan
# de 1 CPU / 2 GB. El dos era el techo para caber en 512 MB con ficheros de
# cientos de MB, no una virtud -- y con cuatro, un lote de planos se prepara
# en la mitad de tiempo. Si algun dia se vuelve a estrechar la instancia,
# ESTE es el numero que hay que bajar.
_COLA_TRADUCCION = _ThreadPoolExecutor(max_workers=4,
                                       thread_name_prefix='cad-pretrad')


def encolar_pretraduccion(node_id, forzar=False, master=False, vistas_pdf=False,
                          version_id=None):
    """Mete una pre-traduccion en la cola. Nunca lanza hilos sueltos.

    `vistas_pdf`: si es un DWG, con sus vistas 2D dibujadas por AutoCAD (ver
    `_start_translation`). Lo piden la subida y el lector nuevo.
    """
    try:
        extra = (True,) if vistas_pdf else ()
        con_version = {'version_id': str(version_id)} if version_id else {}
        _COLA_TRADUCCION.submit(pretraducir_en_fondo, str(node_id), forzar, master, *extra,
                                **con_version)
        return True
    except Exception as e:
        print('[CAD pre] no se pudo encolar %s: %s' % (node_id, str(e)[:120]))
        return False


def pretraducir_en_fondo(node_id, forzar=False, master=False, vistas_pdf=False,
                         version_id=None):
    """Traduce un CAD sin que nadie espere: el camino de ACC.

    Mismo flujo idempotente que el endpoint /translate pero fuera de una
    peticion HTTP. Lo lanzan en un hilo las confirmaciones de subida y el
    propio /translate cuando toca trabajo pesado (mover el fichero de GCS a
    Autodesk tarda minutos con planos grandes; hacerlo dentro de la peticion
    era el fallo documentado del navegador que se cansa antes).

    Es best-effort a conciencia: cualquier tropiezo se imprime y se abandona,
    porque /status cuenta la verdad y reintentar siempre es posible. Refleja
    rama a rama el endpoint — incluido que el fichero suelto recien subido va
    SIN root_filename (pasarlo hizo que Autodesk tratara un RVT como un ZIP).

    Con `vistas_pdf` y un DWG, prepara la traduccion con las vistas dibujadas
    por AutoCAD: otro objeto (ver `_object_key_for`), su estado en
    `cad.vistas_pdf`, y si el dibujo ya estaba en Autodesk se copia alli mismo.
    """
    clave = '%s:pdf' % node_id if vistas_pdf else node_id
    if version_id:
        clave = '%s@%s' % (clave, version_id)
    with _CANDADO_PRETRADUCCION:
        if clave in _PRETRADUCCIONES_EN_CURSO:
            return
        _PRETRADUCCIONES_EN_CURSO.add(clave)
    try:
        node = _cargar(node_id, version_id)
        if not node or not is_cad_file(node['name']) or not node['gcs_urn']:
            return
        pdf = bool(vistas_pdf) and _admite_vistas_pdf(node)

        def guardar(patch):
            return _save_cad_meta_pdf(node, patch) if pdf else _save_cad_meta(node, patch)
        extra = {'vistas_pdf': True} if pdf else {}
        # SE ANOTA QUE EMPIEZA, para que la lista pueda decirlo. Hasta hoy el
        # primer rastro llegaba al TERMINAR de mover el fichero a Autodesk
        # (minutos con un plano grande), asi que durante ese rato la pantalla no
        # tenia nada que contar y parecia que la traduccion no habia arrancado.
        guardar({'status': 'subiendo', 'started_at': time.time()})
        token, error = get_internal_token()
        if error or not token:
            print('[CAD pre] sin credenciales APS: %s' % error)
            return
        bucket, error = _ensure_bucket(token)
        if error:
            print('[CAD pre] bucket: %s' % error)
            return
        urn = _urn_for(node, bucket, pdf=pdf)

        manifest, _err = _manifest(token, urn)
        if not forzar and manifest and manifest.get('status') in ('success', 'inprogress', 'pending'):
            guardar({'urn': urn, 'status': 'success' if manifest.get('status') == 'success' else 'inprogress'})
            return

        object_key = _object_key_for(node, pdf=pdf)
        ya_subido = _esta_entero(token, bucket, object_key, node)

        if ya_subido and not node.get('refs'):
            ok, error = _start_translation(token, urn, force=forzar or master,
                                           root_filename=node.get('name'),
                                           master_views=master, **extra)
            if error:
                print('[CAD pre] traduccion: %s' % error)
                return
            guardar({'urn': urn, 'status': 'inprogress'})
            print('[CAD pre] %s: ya estaba en Autodesk, traduccion lanzada' % node['name'])
            return

        # Lo que se cuenta aqui es el UNICO avance real de este tramo: no hay
        # manifiesto hasta que Autodesk acepta el fichero.
        def _avance(hechas, total):
            guardar({'status': 'subiendo', 'bloques': hechas, 'bloques_total': total})

        raiz = None
        if node.get('refs'):
            paquete, tam, raiz, error = _build_package(node)
            if error:
                print('[CAD pre] paquete: %s' % error)
                return
            object_id, error = _upload_to_oss(token, bucket, object_key, paquete, size=tam,
                                                 avisar=_avance)
            try:
                paquete.close()
            except Exception:
                pass
            if error:
                print('[CAD pre] subida: %s' % error)
                return
        elif pdf and _esta_entero(token, bucket, _object_key_for(node), node) \
                and _copiar_en_oss(token, bucket, _object_key_for(node), object_key):
            # El dibujo ya estaba en Autodesk (el de la traduccion de siempre):
            # se copia alli mismo en vez de volver a subir sus cientos de MB.
            object_id = 'urn:adsk.objects:os.object:%s/%s' % (bucket, object_key)
        else:
            tmp = tempfile.NamedTemporaryFile(delete=False, suffix='.cad')
            try:
                from gcs_manager import descargar_a_fichero
                tam = descargar_a_fichero(node['gcs_urn'], tmp)
                if not tam:
                    print('[CAD pre] %s vacio en GCS' % node['name'])
                    return
                tmp.seek(0)
                object_id, error = _upload_to_oss(token, bucket, object_key, tmp, size=tam,
                                                 avisar=_avance)
            except Exception as e:
                print('[CAD pre] GCS: %s' % e)
                return
            finally:
                try:
                    tmp.close()
                    os.unlink(tmp.name)
                except Exception:
                    pass
            if error:
                print('[CAD pre] subida: %s' % error)
                return

        urn = _urn_of(object_id)
        guardar({'urn': urn, 'status': 'inprogress', 'bloques': None,
                 'bloques_total': None,
                 'started_at': time.time(), 'object_key': object_key,
                 'refs': [r['name'] for r in node.get('refs') or []], 'error': None})
        # SE FUERZA SIEMPRE, porque acabamos de cambiar los bytes. La clave del
        # objeto es estable, asi que el URN de despues es el MISMO de antes: si
        # Autodesk ya tenia un resultado para ese URN --por ejemplo el `failed`
        # de la copia rota que acabamos de reemplazar-- una peticion sin
        # `x-ads-force` responde 200 y se limita a informar del trabajo viejo.
        # Sin esto, volver a subir no servia de nada: el dibujo seguia dando
        # «the drawing file is invalid» con los bytes buenos ya en Autodesk.
        # No hay riesgo del 409 que evita el `force` por defecto: aqui dentro
        # solo se entra tras subir, y con el candado de `_PRETRADUCCIONES_EN_CURSO`.
        _job, error = _start_translation(token, urn, force=True, root_filename=raiz,
                                         master_views=master, **extra)
        if error:
            guardar({'status': 'failed', 'error': error})
            print('[CAD pre] traduccion: %s' % error)
            return
        print('[CAD pre] %s: subido y traduciendose%s' % (node['name'], ' (vistas de AutoCAD)' if pdf else ''))
    except Exception as e:
        print('[CAD pre] %s' % e)
    finally:
        with _CANDADO_PRETRADUCCION:
            _PRETRADUCCIONES_EN_CURSO.discard(clave)


def _guardia_del_plano(node):
    """Traducir un plano, o preguntar por su traduccion, exige poder ABRIRLO.

    Estas dos rutas no comprobaban nada por dentro. No se notaba porque el
    perimetro central las cortaba a TODOS menos al administrador de la entidad:
    no sabia de que obra eran (13-sep-2026, reproducido). Al ensenarle a
    resolverlas, la puerta de la obra deja de bastar: sin esta guardia cualquier
    miembro veria el plano de una carpeta sin acceso con solo conocer su id.

    Se exige lo mismo que para abrir un PDF: pertenecer a la obra DEL NODO y
    tener al menos «Ver» en su carpeta. None si se puede seguir.
    """
    from perimetro_de_obra import guardia_del_documento
    negativa = guardia_del_documento(node_id=node['id'], accion='ver este plano')
    if negativa:
        return negativa
    try:
        import permiso_documental as _pd
        with get_db_connection() as conn:
            return _pd.guardia(conn.cursor(), getattr(g, 'current_user', None),
                               node['model_urn'], 'ver este plano', minimo='viewer',
                               node_id=node['id'])
    except Exception as e:
        # FAIL-CLOSED, como la apertura de documentos: si no se puede decidir,
        # no se entrega.
        print('[CAD] permiso del plano sin resolver: %s' % e)
        return jsonify({'success': False, 'error': 'No se pudo verificar el acceso'}), 503


# ── Vinculo explicito con una version ya preparada en Autodesk Docs ────────

def _acc_link_vigente(node):
    """El vinculo pertenece a los bytes de ESTA version de ALEPHIA Docs."""
    link = (node.get('meta') or {}).get('acc_link') or {}
    return link if link.get('gcs_urn') == node.get('gcs_urn') else None


def _acc_admin_guard(node):
    """El token APS explora todos los hubs: solo el custodio global lo usa."""
    from administracion_de_obra import es_entity_admin
    if es_entity_admin(getattr(g, 'current_user', None)):
        return None
    return jsonify({'success': False, 'error': 'Solo el administrador de la instancia puede vincular ACC'}), 403


def _acc_get(path):
    token, error = get_internal_token()
    if error or not token:
        return None, 'No se pudo conectar con Autodesk'
    try:
        response = requests.get('%s/%s' % (APS_BASE, path),
                                headers=_headers(token), timeout=30)
        if response.status_code != 200:
            return None, 'Autodesk no permitio consultar este recurso (%s)' % response.status_code
        return response.json(), None
    except (requests.RequestException, ValueError):
        return None, 'No se pudo consultar Autodesk Docs'


def _acc_segment(value):
    """Un identificador APS es un segmento, nunca una URL arbitraria."""
    value = str(value or '')
    if not value or len(value) > 512 or any(ord(c) < 32 for c in value):
        return None
    return quote(value, safe='')


def _guardar_acc_link(node, link):
    tabla = 'file_versions' if node['v_id'] else 'file_nodes'
    clave = node['v_id'] or node['id']
    with get_db_connection() as conn:
        cur = conn.cursor()
        if link is None:
            cur.execute('UPDATE %s SET metadata = COALESCE(metadata, \'{}\'::jsonb) - \'acc_link\' '
                        'WHERE id = %%s' % tabla, (clave,))
        else:
            cur.execute('UPDATE %s SET metadata = jsonb_set(COALESCE(metadata, \'{}\'::jsonb), '
                        "'{acc_link}', %%s::jsonb, true) WHERE id = %%s" % tabla,
                        (json.dumps(link), clave))
        conn.commit()


@docs_cad_bp.route('/api/docs/cad/acc-link', methods=['GET', 'POST', 'DELETE'])
def cad_acc_link():
    """Liga una version Docs con una version ACC; nunca copia ni traduce bytes."""
    data = request.args if request.method == 'GET' else (request.get_json(silent=True) or {})
    node = _cargar(data.get('node_id'), data.get('version_id'))
    if not node or not is_cad_file(node['name']):
        return jsonify({'success': False, 'error': 'Plano no encontrado'}), 404
    negativa = _guardia_del_plano(node)
    if negativa:
        return negativa
    if request.method == 'GET':
        link = _acc_link_vigente(node)
        bridge_state = None
        if not link:
            from acc_emergency_bridge import status_and_link
            bridge_state, link = status_and_link(node)
        return jsonify({'success': True, 'link': link,
                        'bridge': ({'status': bridge_state.get('status'),
                                    'error': bridge_state.get('error'),
                                    'paused': bridge_state.get('paused', False)}
                                   if bridge_state else None)})
    negativa = _acc_admin_guard(node)
    if negativa:
        return negativa
    if request.method == 'DELETE':
        _guardar_acc_link(node, None)
        return jsonify({'success': True, 'link': None})

    project_id = str(data.get('project_id') or '')
    item_id = str(data.get('item_id') or '')
    acc_version_id = str(data.get('acc_version_id') or '')
    segmentos = [_acc_segment(v) for v in (project_id, item_id, acc_version_id)]
    if any(v is None for v in segmentos):
        return jsonify({'success': False, 'error': 'Falta proyecto, archivo o version ACC'}), 400

    # No basta con recibir un URN del navegador: se comprueba que la version
    # pertenece al item dentro del proyecto y que el nombre coincide con el
    # documento al que se asociara. Nunca se acepta un URN externo arbitrario.
    versions, error = _acc_get('data/v1/projects/%s/items/%s/versions' % tuple(segmentos[:2]))
    if error:
        return jsonify({'success': False, 'error': error}), 502
    chosen = next((v for v in versions.get('data') or [] if v.get('id') == acc_version_id), None)
    if not chosen:
        return jsonify({'success': False, 'error': 'La version no pertenece a ese archivo ACC'}), 400
    attributes = chosen.get('attributes') or {}
    acc_name = attributes.get('name') or attributes.get('displayName') or ''
    if acc_name.casefold() != node['name'].casefold():
        return jsonify({'success': False, 'error': 'Los nombres de ambos archivos no coinciden'}), 400
    link = {
        'project_id': project_id, 'item_id': item_id,
        'version_id': acc_version_id, 'version_number': attributes.get('versionNumber'),
        'name': acc_name,
        'viewer_urn': base64.urlsafe_b64encode(acc_version_id.encode('utf-8')).decode('ascii').rstrip('='),
        'gcs_urn': node['gcs_urn'],
        'linked_at': int(time.time()),
        'linked_by': (getattr(g, 'current_user', None) or {}).get('id'),
    }
    _guardar_acc_link(node, link)
    return jsonify({'success': True, 'link': link})


@docs_cad_bp.route('/api/docs/cad/acc-browse', methods=['GET'])
def cad_acc_browse():
    """Explorador ACC solo para el administrador de la instancia."""
    node = _cargar(request.args.get('node_id'), request.args.get('version_id'))
    if not node or not is_cad_file(node['name']):
        return jsonify({'success': False, 'error': 'Plano no encontrado'}), 404
    negativa = _guardia_del_plano(node)
    if negativa:
        return negativa
    negativa = _acc_admin_guard(node)
    if negativa:
        return negativa
    level = request.args.get('level')
    hub = _acc_segment(request.args.get('hub_id'))
    project = _acc_segment(request.args.get('project_id'))
    folder = _acc_segment(request.args.get('folder_id'))
    item = _acc_segment(request.args.get('item_id'))
    if level == 'hubs':
        path = 'project/v1/hubs'
    elif level == 'projects' and hub:
        path = 'project/v1/hubs/%s/projects' % hub
    elif level == 'topFolders' and hub and project:
        path = 'project/v1/hubs/%s/projects/%s/topFolders' % (hub, project)
    elif level == 'contents' and project and folder:
        path = 'data/v1/projects/%s/folders/%s/contents' % (project, folder)
    elif level == 'versions' and project and item:
        path = 'data/v1/projects/%s/items/%s/versions' % (project, item)
    else:
        return jsonify({'success': False, 'error': 'Ruta ACC invalida'}), 400
    cursor = request.args.get('cursor')
    if cursor:
        parsed = urlparse(urljoin(APS_BASE + '/', cursor))
        if (len(cursor) > 2048 or parsed.scheme != 'https'
                or parsed.netloc != 'developer.api.autodesk.com'
                or parsed.path != '/' + path or not parsed.query or parsed.fragment):
            return jsonify({'success': False, 'error': 'Pagina ACC invalida'}), 400
        path = path + '?' + parsed.query
    result, error = _acc_get(path)
    if error:
        return jsonify({'success': False, 'error': error}), 502
    siguiente = (result.get('links') or {}).get('next')
    if isinstance(siguiente, dict):
        siguiente = siguiente.get('href')
    return jsonify({'success': True, 'data': result.get('data') or [],
                    'next': siguiente if isinstance(siguiente, str) else None})


@docs_cad_bp.route('/api/docs/cad/acc-bridge/folder', methods=['GET', 'PUT'])
def cad_acc_bridge_folder():
    """Interruptor temporal para UNA carpeta Docs; no importa archivos previos."""
    negative = _acc_admin_guard(None)
    if negative:
        return negative
    data = request.args if request.method == 'GET' else (request.get_json(silent=True) or {})
    import uuid as _uuid
    try:
        local_id = str(_uuid.UUID(str(data.get('local_folder_id'))))
    except (ValueError, TypeError, AttributeError):
        return jsonify({'success': False, 'error': 'Carpeta ALEPHIA invalida'}), 400
    model_urn = str(data.get('model_urn') or '')
    if not model_urn:
        return jsonify({'success': False, 'error': 'Falta proyecto ALEPHIA'}), 400
    with get_db_connection() as conn:
        cur = conn.cursor()
        cur.execute("""SELECT name FROM file_nodes WHERE id = %s AND model_urn = %s
                       AND node_type = 'FOLDER' AND is_deleted = FALSE""",
                    (local_id, model_urn))
        local = cur.fetchone()
    if not local:
        return jsonify({'success': False, 'error': 'Carpeta ALEPHIA no encontrada'}), 404
    from acc_emergency_bridge import (bridge_service_enabled, folder_bridge_config,
                                      set_folder_bridge)
    current = folder_bridge_config(local_id, model_urn)
    if request.method == 'GET':
        return jsonify({'success': True, 'folder': local[0], 'bridge': current,
                        'service_enabled': bridge_service_enabled()})
    if data.get('enabled') is False:
        if not current:
            return jsonify({'success': False, 'error': 'Esta carpeta no tiene puente'}), 400
        bridge = {**current, 'enabled': False, 'updated_at': int(time.time())}
    elif data.get('enabled') is True:
        project_id = str(data.get('project_id') or '')
        folder_id = str(data.get('folder_id') or '')
        if not _acc_segment(project_id) or not _acc_segment(folder_id):
            return jsonify({'success': False, 'error': 'Proyecto o carpeta ACC invalido'}), 400
        remote, error = _acc_get('data/v1/projects/%s/folders/%s' %
                                 (_acc_segment(project_id), _acc_segment(folder_id)))
        if error:
            return jsonify({'success': False, 'error': error}), 502
        target = (remote or {}).get('data') or {}
        if target.get('type') != 'folders' or target.get('id') != folder_id:
            return jsonify({'success': False, 'error': 'ACC no confirmo la carpeta destino'}), 400
        bridge = {'enabled': True, 'project_id': project_id, 'folder_id': folder_id,
                  'project_name': str(data.get('project_name') or '')[:160],
                  'folder_name': (target.get('attributes') or {}).get('displayName') or
                                 (target.get('attributes') or {}).get('name') or '',
                  'updated_at': int(time.time()),
                  'updated_by': (getattr(g, 'current_user', None) or {}).get('id')}
    else:
        return jsonify({'success': False, 'error': 'Falta enabled true/false'}), 400
    if not set_folder_bridge(local_id, model_urn, bridge):
        return jsonify({'success': False, 'error': 'No se pudo guardar el puente'}), 409
    return jsonify({'success': True, 'bridge': bridge,
                    'service_enabled': bridge_service_enabled()})


@docs_cad_bp.route('/api/docs/cad/acc-bridge/retry', methods=['POST'])
def cad_acc_bridge_retry():
    data = request.get_json(silent=True) or {}
    node = _cargar(data.get('node_id'), data.get('version_id'))
    if not node:
        return jsonify({'success': False, 'error': 'Plano no encontrado'}), 404
    negative = _guardia_del_plano(node) or _acc_admin_guard(node)
    if negative:
        return negative
    from acc_emergency_bridge import retry_failed
    if not retry_failed(node):
        return jsonify({'success': False, 'error':
                        'La copia en ACC puede haberse creado; requiere conciliacion antes de reintentar'}), 409
    return jsonify({'success': True, 'status': 'queued'})


def _traducir_con_vistas_autocad(node, forzar, master, verificar):
    """El camino del lector nuevo para un DWG: sus vistas dibujadas por AutoCAD.

    Nunca deja un plano sin abrir:
      - si la traduccion nueva ya esta, se da esa;
      - si no, se encola UNA vez y MIENTRAS TANTO se da la de siempre, si
        existe, con `preparando_vistas` para que el lector lo diga;
      - si no hay ninguna, se espera a la nueva como a cualquier traduccion.
    Si la nueva FALLO, devuelve None y sigue el camino de siempre: mejor el
    plano como hasta hoy que ningun plano. Solo un administrador con `force`
    la vuelve a intentar.

    Devuelve (cuerpo, codigo), o None.
    """
    cad = (node.get('meta') or {}).get('cad') or {}
    rama = cad.get('vistas_pdf') or {}
    if rama.get('status') in ('failed', 'timeout') and not forzar:
        return None
    urn_pdf = _urn_for(node, _bucket_key(), pdf=True)
    if (not forzar and not master and not verificar and rama.get('status') == 'success'
            and rama.get('urn') == urn_pdf):
        return {'success': True, 'status': 'success', 'urn': urn_pdf, 'cached': True,
                'origen': 'guardado', 'vistas': 'autocad'}, 200

    token, error = get_internal_token()
    if error or not token:
        return {'success': False, 'error': 'Sin credenciales APS'}, 502
    bucket, error = _ensure_bucket(token)
    if error:
        return {'success': False, 'error': error}, 502
    urn_pdf = _urn_for(node, bucket, pdf=True)

    en_curso = False
    if not forzar:
        manifest, _err = _manifest(token, urn_pdf)
        estado = (manifest or {}).get('status')
        if estado == 'success':
            _save_cad_meta_pdf(node, {'urn': urn_pdf, 'status': 'success'})
            return {'success': True, 'status': 'success', 'urn': urn_pdf, 'cached': True,
                    'vistas': 'autocad'}, 200
        if estado in ('inprogress', 'pending'):
            en_curso = True
        elif estado in ('failed', 'timeout'):
            _save_cad_meta_pdf(node, {'urn': urn_pdf, 'status': estado,
                                      'error': _first_error(manifest)})
            print('[CAD pdf] %s: Autodesk no pudo con las vistas de AutoCAD; se sigue con la '
                  'traduccion de siempre' % node.get('name'))
            return None
    if not en_curso:
        encolar_pretraduccion(node['id'], forzar, master, vistas_pdf=True,
                              version_id=node.get('version_pedida'))
        _save_cad_meta_pdf(node, {'urn': urn_pdf, 'status': 'inprogress',
                                  'started_at': time.time()})

    # Mientras tanto, la de siempre, si ya existe.
    urn_antigua = _urn_for(node, bucket)
    lista = cad.get('status') == 'success' and cad.get('urn') == urn_antigua
    if not lista:
        antigua, _err = _manifest(token, urn_antigua)
        lista = bool(antigua and antigua.get('status') == 'success')
    if lista:
        return {'success': True, 'status': 'success', 'urn': urn_antigua, 'cached': True,
                'origen': 'guardado', 'vistas': 'anteriores', 'preparando_vistas': True}, 200
    return {'success': True, 'status': 'inprogress', 'urn': urn_pdf, 'vistas': 'autocad',
            'progress': 'Preparando las vistas del dibujo…'}, 200


def _estado_con_vistas_autocad(node):
    """/status para la traduccion con vistas de AutoCAD de un DWG."""
    rama = ((node.get('meta') or {}).get('cad') or {}).get('vistas_pdf') or {}
    token, error = get_internal_token()
    if error or not token:
        return jsonify({'success': False, 'error': 'Sin credenciales APS'}), 502
    urn = rama.get('urn') or _urn_for(node, _bucket_key(), pdf=True)
    manifest, error = _manifest(token, urn)
    if error:
        return jsonify({'success': False, 'error': error}), 502
    if manifest is None:
        return jsonify({'success': True, 'status': 'inprogress', 'fase': 'subiendo',
                        'progress': _progreso_de_subida(rama), 'urn': urn, 'vistas': 'autocad'})
    status = manifest.get('status', 'inprogress')
    if status in ('success', 'failed', 'timeout') and rama.get('status') != status:
        _save_cad_meta_pdf(node, {'status': status, 'finished_at': time.time(),
                                  'error': _first_error(manifest) if status != 'success' else None})
    if status in ('failed', 'timeout'):
        # No salio: el lector vuelve a pedir la traduccion de siempre.
        return jsonify({'success': True, 'status': 'retry_legacy',
                        'detalle': _first_error(manifest) or ''})
    return jsonify({'success': True, 'status': status, 'progress': manifest.get('progress', ''),
                    'urn': urn, 'vistas': 'autocad'})


@docs_cad_bp.route('/api/docs/cad/translate', methods=['POST'])
def translate_cad():
    """Prepara un CAD para verse: lo sube a APS y lanza la traduccion.

    Es idempotente: si ya esta traducido devuelve el URN sin gastar nada, y si
    hay una traduccion en curso informa del progreso en vez de duplicarla.
    """
    data = request.get_json(silent=True) or {}
    node_id = data.get('node_id')
    if not node_id:
        return jsonify({'success': False, 'error': 'Falta node_id'}), 400

    node = _cargar(node_id, data.get('version_id'))
    if not node:
        return jsonify({'success': False, 'error': 'Archivo no encontrado'}), 404
    negativa = _guardia_del_plano(node)
    if negativa:
        return negativa
    if not is_cad_file(node['name']):
        return jsonify({'success': False, 'error': 'Este archivo no es CAD'}), 400
    if not node['gcs_urn']:
        return jsonify({'success': False, 'error': 'El archivo no tiene contenido'}), 400

    # Un cliente antiguo podria llamar /translate aunque Docs ya este usando
    # el puente temporal. No gastar creditos de Model Derivative a espaldas de
    # esa decision; los documentos sin esta marca siguen el camino intacto.
    if (node.get('meta') or {}).get('acc_emergency_bridge'):
        return jsonify({'success': False, 'error':
                        'Esta version usa el puente temporal ACC; consulta su estado en Docs'}), 409

    # Forzar rehace la traduccion y la vuelve a cobrar aunque ya estuviera hecha.
    # Venia del cliente sin mirar nada: bastaba mandar force=true en un bucle para
    # gastar creditos a voluntad. Solo un administrador puede pedirlo.
    from flask import g as _g
    _u = getattr(_g, 'current_user', None)
    es_admin = bool(_u and _u.get('role') == 'admin')
    # 'force' rehace la traduccion desde cero y la vuelve a cobrar: mandarlo en un
    # bucle es gastar creditos a voluntad. Como la vista 3D completa, solo admin.
    forzar = bool(data.get('force')) and es_admin
    # Peticion explicita de vista 3D completa (ver _start_translation).
    master = bool(data.get('vista_3d_completa')) and es_admin

    # LAS VISTAS DE AUTOCAD, si las pide el lector y es un DWG (ver
    # `_traducir_con_vistas_autocad`). Quien no las pide sigue exactamente como
    # hasta hoy.
    if data.get('vistas') == 'autocad' and _admite_vistas_pdf(node):
        respuesta = _traducir_con_vistas_autocad(node, forzar, master, bool(data.get('verificar')))
        if respuesta is not None:
            return jsonify(respuesta[0]), respuesta[1]

    # YA TRADUCIDO: SE CONTESTA CON LO GUARDADO, SIN IR A AUTODESK.
    #
    # Abrir un plano ya traducido pagaba en CADA apertura crear el bucket (POST
    # a APS), leer el manifiesto (GET a APS) y volver a escribir en la base el
    # mismo estado que ya estaba guardado: de 0,9 a 1,2 s medidos en produccion
    # el 15-sep-2026, antes de que el visor empezara siquiera a cargar.
    #
    # Solo vale si el URN guardado es el de ESTA version con ESTE empaquetado.
    # `_urn_for` es determinista (bucket + version + si lleva referencias): una
    # version nueva, o una ortofoto nueva en la carpeta, dan otro URN y siguen
    # el camino de siempre. Y si el visor no consigue abrir el URN guardado
    # --Autodesk ya no lo tiene, por ejemplo--, vuelve a pedir con `verificar`
    # y se comprueba contra Autodesk como antes.
    guardado = (node.get('meta') or {}).get('cad') or {}
    if (not forzar and not master and not data.get('verificar')
            and guardado.get('status') == 'success' and guardado.get('urn')
            and guardado['urn'] == _urn_for(node, _bucket_key())):
        return jsonify({'success': True, 'status': 'success', 'urn': guardado['urn'],
                        'cached': True, 'origen': 'guardado'})

    token, error = get_internal_token()
    if error or not token:
        return jsonify({'success': False, 'error': 'Sin credenciales APS'}), 502

    bucket, error = _ensure_bucket(token)
    if error:
        return jsonify({'success': False, 'error': error}), 502

    urn = _urn_for(node, bucket)

    # Lo primero: preguntarle a APS. Si ya esta traducido —o traduciendose— no
    # se sube nada ni se lanza nada. Esto hace la llamada idempotente aunque
    # entren dos a la vez, que es lo que rompia antes.
    if not forzar:
        manifest, _err = _manifest(token, urn)
        if manifest:
            estado = manifest.get('status')
            if estado == 'success':
                _save_cad_meta(node, {'urn': urn, 'status': 'success'})
                return jsonify({'success': True, 'status': 'success', 'urn': urn, 'cached': True})
            if estado in ('inprogress', 'pending'):
                _save_cad_meta(node, {'urn': urn, 'status': 'inprogress'})
                return jsonify({'success': True, 'status': 'inprogress',
                                'progress': manifest.get('progress', ''), 'urn': urn})

    # Clave estable por version: re-traducir sobrescribe en vez de acumular.
    object_key = _object_key_for(node)

    # ¿YA ESTA EL FICHERO EN AUTODESK? Antes no se preguntaba: se miraba solo el
    # manifiesto, y si no habia manifiesto se volvia a subir TODO. Con un Revit de
    # 159 MB eso son casi 400 segundos, el navegador se cansa antes y el usuario
    # ve "no se pudo contactar con el servidor" — y al reintentar, vuelta a subir.
    #
    # El manifiesto y el objeto son dos cosas distintas: el fichero puede estar
    # subido y la traduccion sin lanzar. Es exactamente el caso que se atascaba.
    # Y ENTERO: una copia cortada dejaba el archivo muerto para siempre (ver
    # `_esta_entero`). Si no coincide con el tamaño de esta version, se vuelve
    # a subir por el camino de abajo.
    ya_subido = _esta_entero(token, bucket, object_key, node)

    if ya_subido and not node.get('refs'):
        print('[CAD] el fichero ya estaba en Autodesk: se lanza la traduccion sin volver a subir')
        # Sin root_filename: este camino es para el fichero SUELTO, no para un
        # paquete. Pasarlo aqui fue el error que hizo que Autodesk tratara un RVT
        # de 159 MB como si fuera un ZIP.
        ok, error = _start_translation(token, urn, force=forzar or master,
                                       root_filename=node.get('name'),
                                       master_views=master)
        if error:
            return jsonify({'success': False, 'error': error}), 502
        _save_cad_meta(node, {'urn': urn, 'status': 'inprogress'})
        return jsonify({'success': True, 'status': 'inprogress', 'urn': urn})

    # LO PESADO, FUERA DE LA PETICION. Mover el fichero de GCS a Autodesk
    # tarda minutos con un plano grande, y hacerlo aqui dentro era el fallo
    # documentado arriba: "el navegador se cansa antes y el usuario ve 'no se
    # pudo contactar con el servidor'". El aviso de arriba mitigaba el
    # REINTENTO (no re-subir lo ya subido) pero el primer viaje seguia siendo
    # en linea, y con un DWG de 260 MB volvio a pasar. El mismo flujo corre
    # ahora en un hilo (pretraducir_en_fondo, con su candado anti-duplicados)
    # y esta respuesta vuelve al instante: el frontend ya sondea /status, que
    # trata la fase sin manifiesto como 'inprogress 0%'.
    if node.get('version_pedida'):
        encolar_pretraduccion(node['id'], forzar, master, version_id=node['version_pedida'])
    else:
        encolar_pretraduccion(node['id'], forzar, master)
    _save_cad_meta(node, {'urn': urn, 'status': 'inprogress'})
    return jsonify({'success': True, 'status': 'inprogress', 'urn': urn,
                    'progress': 'Subiendo el archivo a Autodesk…'})


@docs_cad_bp.route('/api/docs/cad/compartido/<share_id>', methods=['GET'])
@publico_en_lectura(motivo='vista por enlace publico de un CAD YA traducido; '
                           'valida el enlace (revocado/vencido) y solo LEE el '
                           'manifiesto -- jamas lanza una traduccion, que es '
                           'lo que cuesta creditos')
def cad_de_enlace_publico(share_id):
    """(traducido?, urn) para un invitado. Nunca gasta creditos.

    LA REGLA DE COSTE NO CAMBIA: un enlace publico puede reenviarse a
    cualquiera, y dejar que un desconocido dispare traducciones seria una
    puerta abierta a vaciar la cuota de Autodesk. Lo que SI se puede es
    mostrar lo que alguien de la obra ya tradujo: eso no cuesta nada.
    Si no esta traducido, el invitado recibe `listo: false` y la pantalla le
    ofrece descargar el original -- no un error.
    """
    # UN ID MAL FORMADO NO ES UN ERROR DEL SERVIDOR. La columna es UUID: al
    # comparar contra basura, Postgres lanza y la ruta devolvia 500 -- feo, y
    # ademas cuenta al de fuera que algo se rompio. Un enlace que no existe se
    # dice como lo que es.
    import uuid as _uuid
    try:
        _uuid.UUID(str(share_id))
    except (ValueError, AttributeError, TypeError):
        return jsonify({'success': False, 'error': 'Enlace invalido'}), 404

    with get_db_connection() as conn:
        cur = conn.cursor()
        cur.execute("""SELECT s.expires_at, s.revoked, f.id, f.name
                         FROM document_shares s
                         JOIN file_nodes f ON s.file_node_id = f.id
                        WHERE s.id = %s""", (share_id,))
        fila = cur.fetchone()
    if not fila:
        return jsonify({'success': False, 'error': 'Enlace invalido'}), 404
    expires_at, revoked, node_id, nombre = fila
    if revoked:
        return jsonify({'success': False, 'error': 'Este enlace fue revocado.'}), 410
    if expires_at:
        from datetime import datetime, timezone
        if datetime.now(timezone.utc) > expires_at:
            return jsonify({'success': False, 'error': 'Este enlace expiro.'}), 410
    if not is_cad_file(nombre):
        return jsonify({'success': True, 'es_cad': False, 'listo': False})

    node = _load_node(node_id)
    if not node:
        return jsonify({'success': False, 'error': 'Archivo no encontrado'}), 404

    token, error = get_internal_token()
    if error or not token:
        return jsonify({'success': True, 'es_cad': True, 'listo': False})
    cad = node['meta'].get('cad') or {}
    rama = cad.get('vistas_pdf') or {}
    if _admite_vistas_pdf(node) and rama.get('status') == 'success' and rama.get('urn'):
        manifest, error = _manifest(token, rama['urn'])
        if manifest and manifest.get('status') == 'success':
            return jsonify({'success': True, 'es_cad': True, 'listo': True,
                            'urn': rama['urn'], 'nombre': nombre})
    urn = cad.get('urn') or _urn_for(node, _bucket_key())
    manifest, error = _manifest(token, urn)
    listo = bool(manifest and manifest.get('status') == 'success')
    return jsonify({'success': True, 'es_cad': True, 'listo': listo,
                    'urn': urn if listo else None,
                    'nombre': nombre})


def _anotar_apertura(node):
    """Abrir un plano en el visor CAD también es «se entregó el acceso» (registro_de_descargas.py).

    Los PDF ya lo anotaban al pedir el fichero; el DWG y el RVT, que viajan por Autodesk, no dejaban rastro: ni
    para la supervisión («quién vio este plano») ni para «Visualizados recientemente» del tablero (docs/visor/59
    §6.1). El registro tiene su propio freno por persona y documento, así que el sondeo de esta ruta no repite.
    """
    try:
        from registro_de_descargas import registrar
        registrar(getattr(g, 'current_user', None), None, 'visor CAD', node_id=node['id'])
    except Exception:
        pass   # el registro nunca puede impedir que se abra un plano


@docs_cad_bp.route('/api/docs/cad/status', methods=['GET'])
def cad_status():
    """Progreso de la traduccion. El frontend consulta esto mientras espera."""
    node_id = request.args.get('node_id')
    if not node_id:
        return jsonify({'success': False, 'error': 'Falta node_id'}), 400

    node = _cargar(node_id, request.args.get('version_id'))
    if not node:
        return jsonify({'success': False, 'error': 'Archivo no encontrado'}), 404
    negativa = _guardia_del_plano(node)
    if negativa:
        return negativa
    _anotar_apertura(node)
    if request.args.get('vistas') == 'autocad' and _admite_vistas_pdf(node):
        return _estado_con_vistas_autocad(node)

    cad = node['meta'].get('cad') or {}

    token, error = get_internal_token()
    if error or not token:
        return jsonify({'success': False, 'error': 'Sin credenciales APS'}), 502

    # Se deriva del bucket + version: aunque la base tenga basura de un intento
    # anterior, el estado real se puede consultar igualmente.
    urn = cad.get('urn') or _urn_for(node, _bucket_key())

    manifest, error = _manifest(token, urn)
    if error:
        return jsonify({'success': False, 'error': error}), 502
    if manifest is None:
        # SIN MANIFIESTO NO HAY TRADUCCION TODAVIA: el fichero sigue viajando.
        # Antes se contestaba '0%' durante todo ese rato --tres minutos y medio
        # con el DWG de 260 MB-- y despues se saltaba al 99% de Autodesk. El
        # dueno lo dijo tal cual: «el porcentaje no es coherente». Ahora se
        # cuenta lo que de verdad esta pasando, y se dice que fase es.
        return jsonify({'success': True, 'status': 'inprogress', 'fase': 'subiendo',
                        'progress': _progreso_de_subida(cad), 'urn': urn})

    status = manifest.get('status', 'inprogress')
    progress = manifest.get('progress', '')
    if status in ('success', 'failed', 'timeout') and cad.get('status') != status:
        # 'success' con mensajes de aviso es normal en Civil 3D: los objetos
        # propios de Civil se traducen como graficos proxy.
        _save_cad_meta(node, {'status': status, 'finished_at': time.time()})

    # RENDICION ELEGANTE: si lo que fracaso fue el PAQUETE, se prescinde de las
    # referencias y se reintenta con el dibujo suelto. El usuario acaba viendo
    # su plano —sin la ortofoto— en vez de un error.
    if status in ('failed', 'timeout') and node.get('refs'):
        _save_cad_meta(node, {'skip_refs': True, 'pkg_error': _first_error(manifest)})
        return jsonify({
            'success': True, 'status': 'retry_plain',
            'aviso': ('No se pudo procesar %s junto al dibujo. Se muestra el plano '
                      'sin esa imagen.' % ', '.join(r['name'] for r in node['refs'])),
        })

    payload = {'success': True, 'status': status, 'progress': progress, 'urn': urn}
    if status in ('failed', 'timeout'):
        # El motivo EXACTO de Autodesk. Sin esto, la pantalla acusaba siempre al
        # archivo ("puede estar danado"), y hubo un caso real donde el fichero
        # estaba intacto y el error decia 'Tr worker fail to download': un fallo
        # suyo, transitorio, que al reintentar tradujo sin tocar nada. Acusar al
        # archivo manda al usuario a buscar donde no es.
        payload['detalle'] = _first_error(manifest) or ''
    if status == 'success' and cad.get('pkg_error'):
        payload['aviso'] = ('El plano se ve completo salvo la imagen adjunta, que '
                            'Autodesk no pudo procesar. Si la necesitas, subela en '
                            'formato GeoTIFF (.tif + .tfw).')
    return jsonify(payload)


@docs_cad_bp.route('/api/docs/cad/estados', methods=['POST'])
def cad_estados():
    """Como va la preparacion de varios planos, para pintarlo en la LISTA.

    ACC pone «Procesando» y un circulo en la fila mientras prepara el modelo, y
    la fecha que enseña es la del fin de ese proceso. Aqui no se veia NADA -- ni
    preparando, ni listo, ni fallido -- y por eso parecia que la traduccion no
    arrancaba hasta que alguien abria el archivo. Medido el 15/16-sep-2026: si
    arranca al subir; lo que faltaba era CONTARLO.

    La traduccion habitual usa exclusivamente lo guardado en la version.
    Solo el puente temporal concilia hasta cinco vistas pendientes por consulta
    para que su fila termine de mostrar «Procesando» sin abrir el archivo.

    Estados: 'subiendo' (viajando a Autodesk), 'inprogress' (traduciendo),
    'success', 'failed', 'atascado' (empezo y no termino en una hora) y
    'sin_preparar' (nadie lo ha preparado todavia).
    """
    data = request.get_json(silent=True) or {}
    ids = [str(x) for x in (data.get('node_ids') or []) if x][:300]
    if not ids:
        return jsonify({'success': True, 'estados': {}})

    from routes.documents import verify_project_access
    usuario = getattr(g, 'current_user', None)

    try:
        with get_db_connection() as conn:
            cur = conn.cursor()
            cur.execute("""
                SELECT n.id::text, n.name, n.model_urn, v.metadata
                  FROM file_nodes n
                  LEFT JOIN file_versions v ON v.id = n.current_version_id
                 WHERE n.id = ANY(%s::uuid[]) AND n.is_deleted = FALSE
            """, (ids,))
            filas = cur.fetchall()
    except Exception as e:
        # Un listado sin estados se pinta igual que antes: sin adornos.
        print('[CAD estados] %s' % str(e)[:120])
        return jsonify({'success': True, 'estados': {}})

    ahora = time.time()
    permitido = {}
    estados = {}
    bridge_pending = []
    bridge_running = None
    bridge_active = False
    for node_id, nombre, model_urn, meta in filas:
        if not is_cad_file(nombre or ''):
            continue
        if model_urn not in permitido:
            permitido[model_urn] = bool(verify_project_access(usuario, model_urn))
        if not permitido[model_urn]:
            continue
        bridge = ((meta or {}).get('acc_emergency_bridge') or {})
        if bridge:
            if bridge_running is None:
                from acc_emergency_bridge import bridge_service_enabled
                bridge_running = bridge_service_enabled()
            status = bridge.get('status')
            if bridge_running and status in ('queued', 'uploading', 'preparing'):
                bridge_active = True
            estados[node_id] = ('pausado' if not bridge_running and status in ('queued', 'uploading', 'preparing')
                                else 'procesando' if status in ('queued', 'uploading', 'preparing')
                                else 'failed' if status == 'error'
                                else 'success' if status == 'ready' else 'sin_preparar')
            if bridge_running and status == 'preparing':
                bridge_pending.append((node_id, meta))
            continue
        cad = ((meta or {}).get('cad') or {})
        estado = cad.get('status') or 'sin_preparar'
        # Un DWG con vistas de AutoCAD: manda su estado, salvo que la
        # traduccion de siempre ya este lista (se abre con ella mientras tanto).
        rama = cad.get('vistas_pdf') or {}
        if rama.get('status') and estado != 'success':
            cad, estado = rama, rama['status']
        if estado in ('subiendo', 'inprogress'):
            empezo = cad.get('started_at')
            try:
                if empezo and (ahora - float(empezo)) > STALE_SECONDS:
                    estado = 'atascado'
            except (TypeError, ValueError):
                pass
        estados[node_id] = estado
    # Sólo los trabajos del puente pendientes: conciliar un lote acotado por
    # consulta, nunca lanzar una petición APS por cada fila de la carpeta.
    # La rotación evita que un archivo lento impida consultar los siguientes.
    if bridge_pending:
        from acc_emergency_bridge import schedule_status_check
        limit = 5
        offset = (int(ahora // 15) * limit) % len(bridge_pending)
        selected = (bridge_pending + bridge_pending)[offset:offset + min(limit, len(bridge_pending))]
        selected_meta = {node_id: meta for node_id, meta in selected}
        try:
            with get_db_connection() as conn:
                cur = conn.cursor()
                cur.execute("""SELECT n.id::text, v.id, v.gcs_urn
                               FROM file_nodes n JOIN file_versions v
                                 ON v.id = n.current_version_id
                              WHERE n.id = ANY(%s::uuid[]) AND n.is_deleted = FALSE""",
                            (list(selected_meta),))
                versions = cur.fetchall()
            for node_id, version_id, gcs_urn in versions:
                schedule_status_check({'id': node_id, 'v_id': version_id,
                                       'gcs_urn': gcs_urn, 'meta': selected_meta[node_id]})
        except Exception:
            # El listado sigue disponible aunque la conciliación falle.
            pass
    return jsonify({'success': True, 'estados': estados,
                    'bridge_pending': bridge_active})
