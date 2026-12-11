"""Columnas preparadas y columnas del frente en una petición (10-dic-2026, docs/visor/90).

Lo que no puede pasar:
  * que una columna juntada de sus ficheros preparados NO sea lo que da `vista=columnas` (mismas piezas, mismos
    valores; «vacía» y «nula» distintas de «no está»);
  * que la petición del frente se salte una guardia de la pieza (alcance, frente único, lectura parcial, claves);
  * que un modelo que no responde o falla deje la respuesta colgada o se dé por servido: va en `faltan`;
  * que se lea la base más de una vez por versión de modelo, o que una marca sin fichero dé una columna a medias;
  * que sin GCS deje de funcionar, o que con GCS fallando se reconstruya cada modelo en cada pregunta.
"""
import gzip
import json
import random
import time

import pytest

import columnas_preparadas as cp
import inventario_columnas as ic
import inventory_http as ih
from tests.test_inventario_por_modelo import (FRENTE, LA, LB, app, base, rutas)  # noqa: F401  (fixtures)
from tests.test_inventario_columnas import almacen  # noqa: F401  (fixture)


# ── El módulo puro: juntar columnas preparadas = vista=columnas ────────────────────────────────────────────────────

def _fila_al_azar(azar, i):
    props = {}
    for g in ('Datos', 'Cotas', 'Otros'):
        if azar.random() < 0.2:
            continue
        grupo = {}
        for n in ('Marca', 'Volumen', 'Comentarios', 'Fase'):
            r = azar.random()
            if r < 0.3:
                continue                                         # no la tiene
            grupo[n] = azar.choice(['', None, 'M-%d' % i, 3.5, 7, ['a', None], {'x': 1}, 'Ñandú «1»'])
        props[g] = grupo
    if azar.random() < 0.1:
        props['Raro'] = 'no es un grupo'                          # valores_de tampoco lo sirve
    return {'external_id': 'e%d' % i, 'properties': props}


def _como_mapa(lineas):
    cabecera = json.loads(lineas[0])
    return cabecera, {json.dumps(l[0]): l[1] for l in (json.loads(x) for x in lineas[1:])}


@pytest.mark.parametrize('semilla', range(5))
def test_juntar_columnas_preparadas_es_vista_columnas(semilla):
    azar = random.Random(semilla)
    filas = [_fila_al_azar(azar, i) for i in range(300)]
    escritor = cp.Escritor()
    for f in filas:
        escritor.anadir(f)
    columnas = escritor.resultado()
    claves = ['Datos::Marca', 'Cotas::Volumen', 'Nada::Nada', 'Otros::Comentarios', 'Raro::x']
    esperado = [json.dumps({'claves': claves}, ensure_ascii=False)]
    esperado += [json.dumps(l, ensure_ascii=False, separators=(',', ':'), default=str)
                 for l in (ic.valores_de(f, claves) for f in filas) if l is not None]
    obtenido = [x.decode('utf-8') for x in cp.juntar(claves, columnas)]
    assert _como_mapa(obtenido) == _como_mapa(esperado)
    assert obtenido[0] == esperado[0]


def test_vacia_y_nula_estan_y_ausente_no():
    escritor = cp.Escritor()
    escritor.anadir({'external_id': 'a', 'properties': {'G': {'N': ''}}})
    escritor.anadir({'external_id': 'b', 'properties': {'G': {'N': None}}})
    escritor.anadir({'external_id': 'c', 'properties': {'G': {'Otra': 1}}})
    lineas = [json.loads(x) for x in cp.juntar(['G::N'], escritor.resultado())]
    assert lineas == [{'claves': ['G::N']}, ['a', {'0': ''}], ['b', {'0': None}]]


def test_los_nombres_llevan_huella_version_y_columna():
    a, b = cp.etiqueta_de_columna('h1', 'G::N'), cp.etiqueta_de_columna('h2', 'G::N')
    assert a != b and a.startswith('"h1.col.v%d.' % cp.VERSION)
    assert cp.etiqueta_de_columna('h1', 'G::M') != a
    assert cp.etiqueta_de_listas('h1') == '"h1.columnas.v%d"' % cp.VERSION


# ── La petición del frente ─────────────────────────────────────────────────────────────────────────────────────────

@pytest.fixture
def limpio(monkeypatch):
    monkeypatch.setattr(ih, '_SUBIR_EN_SEGUNDO_PLANO', False)
    ih._recien.clear()
    lecturas = []
    repo = ih.InventoryIdentityRepository

    class Contado(repo):
        def iter_inventory(self, scope, **k):
            lecturas.append(k.get('source_urn'))
            return super().iter_inventory(scope, **k)
    monkeypatch.setattr(ih, 'InventoryIdentityRepository', Contado)
    return lecturas


def _frente(claves, linajes=None):
    url = f'/api/inventory?model_urn={FRENTE}&modelos=1&columnas=' + json.dumps(claves)
    if linajes is not None:
        url += '&linajes=' + json.dumps(linajes)
    with app.test_request_context(url):
        r = app.make_response(ih.read_inventory_request())
    if r.status_code != 200:
        return r.status_code, None, None
    lineas = gzip.decompress(r.get_data()).decode('utf-8').split('\n')
    cabecera = json.loads(lineas[0])
    por_modelo, i = {}, 1
    for m in cabecera['modelos']:
        por_modelo[m['linaje']] = lineas[i:i + m['lineas']]
        i += m['lineas']
    assert i == len(lineas)
    assert r.headers['X-Inventory-Columnas'] == '1' and r.headers['Cache-Control'] == 'private, no-store'
    return 200, cabecera, por_modelo


def _de_la_pieza(linaje, huella, claves):
    from tests.test_inventario_columnas import _vista
    _, cuerpo, _ = _vista(linaje, huella, 'columnas', claves)
    return gzip.decompress(cuerpo).decode('utf-8').splitlines()


def test_una_peticion_da_lo_mismo_que_una_vista_columnas_por_modelo(rutas, almacen, limpio):
    estado, cabecera, por_modelo = _frente(['Elemento::Marca', 'Elemento::Categoría'])
    assert estado == 200 and cabecera['faltan'] == []
    assert [m['huella'] for m in cabecera['modelos']] == ['hA', 'hB']
    assert _como_mapa(por_modelo[LA]) == _como_mapa(_de_la_pieza(LA, 'hA', ['Elemento::Marca', 'Elemento::Categoría']))
    # LB no tiene «Marca»: su cabecera lleva solo las que tiene, igual que pedirle a su pieza esas mismas
    assert json.loads(por_modelo[LB][0]) == {'claves': ['Elemento::Categoría']}
    assert _como_mapa(por_modelo[LB]) == _como_mapa(_de_la_pieza(LB, 'hB', ['Elemento::Categoría']))
    assert [json.loads(x)[0] for x in por_modelo[LB][1:]] == ['b1', 'b2']          # el eje MEP, fuera (capa plata)


def test_un_modelo_sin_ninguna_de_esas_columnas_no_viaja(rutas, almacen, limpio):
    _, cabecera, por_modelo = _frente(['Elemento::Marca'])
    assert list(por_modelo) == [LA] and cabecera['faltan'] == []


def test_linajes_limita_los_modelos(rutas, almacen, limpio):
    _, cabecera, _ = _frente(['Elemento::Categoría'], [LB])
    assert [m['linaje'] for m in cabecera['modelos']] == [LB]


def test_se_lee_la_base_una_vez_por_modelo_y_despues_nunca(rutas, almacen, limpio, monkeypatch):
    _frente(['Elemento::Categoría'])
    lecturas_de_columnas = len(limpio)
    _frente(['Elemento::Marca'])                         # otra columna, otra pregunta: ya está preparada
    _frente(['Elemento::Categoría', 'Elemento::Marca'])
    assert len(limpio) == lecturas_de_columnas
    ih._cache.clear()                                   # otro proceso del servidor: lo lee de GCS, no de la base
    monkeypatch.setattr(ih, '_cache_bytes', 0)
    _, cabecera, _ = _frente(['Elemento::Marca'])
    assert len(limpio) == lecturas_de_columnas and cabecera['faltan'] == []
    assert any('.columnas.v%d' % cp.VERSION in n for n in almacen)                   # la marca, al final


def test_una_marca_sin_fichero_se_rehace_entera_nunca_a_medias(rutas, almacen, limpio, monkeypatch):
    _frente(['Elemento::Marca'])
    for nombre in [n for n in almacen if '.col.' in n]:
        del almacen[nombre]
    ih._cache.clear()
    monkeypatch.setattr(ih, '_cache_bytes', 0)
    antes = len(limpio)
    _, cabecera, por_modelo = _frente(['Elemento::Marca'])
    assert len(limpio) > antes and cabecera['faltan'] == []
    assert _como_mapa(por_modelo[LA]) == _como_mapa(_de_la_pieza(LA, 'hA', ['Elemento::Marca']))


def test_un_modelo_que_no_acaba_a_tiempo_va_en_faltan(rutas, almacen, limpio, monkeypatch):
    original = ih._columnas_de_pieza

    def lento(scope, pieza, claves):
        if pieza['linaje'] == LB:
            time.sleep(0.6)
        return original(scope, pieza, claves)
    monkeypatch.setattr(ih, '_columnas_de_pieza', lento)
    monkeypatch.setattr(ih, '_TOPE_COLUMNAS_S', 0.2)
    _, cabecera, por_modelo = _frente(['Elemento::Categoría'])
    assert list(por_modelo) == [LA]
    assert [(f['linaje'], f['nombre']) for f in cabecera['faltan']] == [(LB, 'PL.nwc')]
    assert 'sin terminar' in cabecera['faltan'][0]['motivo']


def test_un_modelo_que_falla_va_en_faltan_y_los_demas_se_sirven(rutas, almacen, limpio, monkeypatch):
    original = ih._columnas_de_pieza

    def falla(scope, pieza, claves):
        if pieza['linaje'] == LA:
            raise RuntimeError('GCS caído')
        return original(scope, pieza, claves)
    monkeypatch.setattr(ih, '_columnas_de_pieza', falla)
    _, cabecera, por_modelo = _frente(['Elemento::Categoría'])
    assert list(por_modelo) == [LB]
    assert cabecera['faltan'] == [{'linaje': LA, 'nombre': 'AR.nwc', 'motivo': 'no se pudo leer'}]


def test_lectura_parcial_no_sirve_el_modelo_pendiente(rutas, almacen, limpio):
    rutas['parcial'] = {'modelos': ['PL.nwc'], 'excluir': {FRENTE: frozenset({LB})}}
    _, cabecera, por_modelo = _frente(['Elemento::Categoría'])
    assert list(por_modelo) == [LA] and cabecera['pendientes'] == ['PL.nwc']


def test_mismas_guardias_que_la_pieza(rutas, almacen, limpio, monkeypatch):
    assert _frente([])[0] == 400                                    # sin claves
    assert _frente(['sin-grupo'])[0] == 400
    assert _frente(['G::N'] * 1 + ['G::%d' % i for i in range(ic.MAX_CLAVES)])[0] == 400
    with app.test_request_context(f'/api/inventory?model_urn={FRENTE}&modelos=1&columnas=["G::N"]&linajes=7'):
        assert app.make_response(ih.read_inventory_request()).status_code == 400
    rutas['scopes'] = [FRENTE, 'OTRO']
    assert _frente(['Elemento::Marca'])[0] == 400                   # de UN frente
    rutas['scopes'] = ['__cmp__']
    assert _frente(['Elemento::Marca'])[0] == 409

    def prohibido(conn, forced):
        from inventory_identity import IdentityError
        raise IdentityError('FORBIDDEN_SCOPE')
    monkeypatch.setattr(ih, '_read_scopes', prohibido)
    assert _frente(['Elemento::Marca'])[0] == 403


def test_sin_columnas_la_lista_de_modelos_sigue_igual(rutas):
    with app.test_request_context(f'/api/inventory?model_urn={FRENTE}&modelos=1'):
        r = app.make_response(ih.read_inventory_request())
    assert r.status_code == 200 and 'modelos' in r.get_json()


def test_sin_gcs_funciona_como_antes(rutas, limpio, monkeypatch):
    monkeypatch.setattr(ih, '_bucket_de_vistas', lambda: None)
    _, cabecera, por_modelo = _frente(['Elemento::Marca', 'Elemento::Categoría'])
    assert cabecera['faltan'] == []
    assert _como_mapa(por_modelo[LA]) == _como_mapa(_de_la_pieza(LA, 'hA', ['Elemento::Marca', 'Elemento::Categoría']))


# ── Al terminar una extracción ─────────────────────────────────────────────────────────────────────────────────────

def test_al_extraer_base_catalogo_y_columnas_salen_de_una_sola_lectura(rutas, almacen, limpio, monkeypatch):
    from tests.test_inventario_por_modelo import VA
    monkeypatch.setattr(ih, '_piezas', lambda conn, scope, excluir=(): [
        {'scope_id': FRENTE, 'linaje': LA, 'source_urn': VA, 'nombre': 'AR.nwc', 'filas': 2, 'huella': 'hA'}])
    assert ih.preparar_vistas(FRENTE, LA) is True
    assert len(limpio) == 1                                          # una lectura: base, catálogo y columnas
    assert ih.preparar_vistas(FRENTE, LA) is False                   # ya estaba todo
    nombres = list(almacen)
    assert any('.base.' in n for n in nombres) and any('.catalogo.' in n for n in nombres)
    assert any('.columnas.v' in n for n in nombres) and sum('.col.' in n for n in nombres) == 2
    ih._cache.clear()
    monkeypatch.setattr(ih, '_cache_bytes', 0)
    _, cabecera, por_modelo = _frente(['Elemento::Marca'])
    assert len(limpio) == 1 and cabecera['faltan'] == []             # la pregunta no vuelve a la base
    assert list(por_modelo) == [LA]


def test_si_solo_faltan_las_columnas_se_preparan_sin_rehacer_base(rutas, almacen, limpio, monkeypatch):
    from tests.test_inventario_por_modelo import VA
    monkeypatch.setattr(ih, '_piezas', lambda conn, scope, excluir=(): [
        {'scope_id': FRENTE, 'linaje': LA, 'source_urn': VA, 'nombre': 'AR.nwc', 'filas': 2, 'huella': 'hA'}])
    for v in ('base', 'catalogo'):
        almacen[ih._nombre_guardado(FRENTE, LA, ih._etiqueta_de_vista('hA', v))] = b'ya'
    assert ih.preparar_vistas(FRENTE, LA) is True
    assert almacen[ih._nombre_guardado(FRENTE, LA, ih._etiqueta_de_vista('hA', 'base'))] == b'ya'
    assert len(limpio) == 1 and any('.columnas.v' in n for n in almacen)


# ── Si GCS falla, no se insiste (10-dic-2026: 403 por la facturación del proyecto) ─────────────────────────────────

@pytest.fixture
def sin_pausa(monkeypatch):
    monkeypatch.setattr(ih, '_almacen_pausado_hasta', 0.0)


def test_si_gcs_no_guarda_no_se_reconstruye_en_cada_pregunta(rutas, almacen, limpio, sin_pausa, monkeypatch):
    monkeypatch.setattr(ih, '_almacen_guardar', lambda nombre, datos: False)      # GCS rechaza todo
    _, cabecera, por_modelo = _frente(['Elemento::Marca'])
    assert cabecera['faltan'] == [] and ih._almacen_en_pausa()
    lecturas = len(limpio)
    for _ in range(3):                                   # antes: cada pregunta volvía a construir el modelo entero
        _, cabecera, por_modelo = _frente(['Elemento::Marca'])
        assert cabecera['faltan'] == []
    assert len(limpio) <= lecturas + 2                   # a lo sumo una lectura por modelo, por el camino de siempre
    assert _como_mapa(por_modelo[LA]) == _como_mapa(_de_la_pieza(LA, 'hA', ['Elemento::Marca']))


def test_al_acabar_la_pausa_se_vuelve_a_usar_gcs(rutas, almacen, limpio, sin_pausa, monkeypatch):
    monkeypatch.setattr(ih, '_almacen_pausado_hasta', time.monotonic() - 1)        # la pausa ya pasó
    _, cabecera, _ = _frente(['Elemento::Marca'])
    assert cabecera['faltan'] == [] and not ih._almacen_en_pausa()
    assert any('.columnas.v%d' % cp.VERSION in n for n in almacen)                 # preparado y guardado


def test_un_403_pausa_el_almacen_y_no_se_le_vuelve_a_preguntar(sin_pausa, monkeypatch):
    llamadas = []
    mios = {'x.gz', 'y.gz', 'z.gz'}          # algún hilo de una prueba anterior puede seguir leyendo otros nombres

    class Blob:
        cache_control = None

        def __init__(self, nombre):
            self.nombre = nombre

        def download_as_bytes(self):
            if self.nombre in mios:
                llamadas.append('leer')
            raise RuntimeError('403 GET … billing account … delinquent')

        def upload_from_string(self, datos, content_type=None):
            if self.nombre in mios:
                llamadas.append('guardar')
            raise RuntimeError('403 POST … billing account … delinquent')

    class Bucket:
        def blob(self, nombre):
            return Blob(nombre)
    monkeypatch.setattr(ih, '_bucket_de_vistas', lambda: Bucket())
    assert ih._almacen_leer('x.gz') is None and ih._almacen_en_pausa()
    assert ih._almacen_leer('y.gz') is None and ih._almacen_guardar('y.gz', b'1') is False
    assert llamadas == ['leer']                          # durante la pausa no se llama a GCS
    monkeypatch.setattr(ih, '_almacen_pausado_hasta', 0.0)
    assert ih._almacen_guardar('z.gz', b'1') is False and llamadas == ['leer', 'guardar'] and ih._almacen_en_pausa()
