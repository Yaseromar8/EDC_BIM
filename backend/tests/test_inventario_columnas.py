"""Paso 3 · E1: la pieza estrecha, el catálogo y las columnas a demanda (docs/rendimiento/21, inventario_columnas.py).

Lo que no puede pasar:
  * que la pieza estrecha + las columnas que faltan NO sean la fila completa;
  * que un nombre «suelto» que el visor lee (Volumen, 03_05_DSI_CodigoDePartida1…) salga distinto que con la fila
    completa porque la base lleve ese nombre de un grupo y no de otro;
  * que falte en la base algo que el visor lee al abrir (lista sacada del código del visor);
  * que las vistas se salten la capa plata, la huella o la autorización de la pieza.
"""
import gzip
import json

import pytest

import inventario_columnas as ic
import inventory_http as ih
from tests.test_inventario_por_modelo import (FRENTE, LA, LB, VA, VB, app, base, rutas)  # noqa: F401  (fixtures)

# Una fila con la forma real (grupos de un RVT de 1_CANAL, medido el 2-dic-2026).
FILA = {
    'scope_id': FRENTE, 'external_id': 'e1', 'name': 'Muro',
    'properties': {
        '__node__': {'__node_type__': 'leaf', '__elemento__': 'e1'},
        '__category__': {'__category__': 'Revit Walls'},
        'Datos': {'03_05_DSI_CodigoDePartida1': '06.06.01.05.06', '03_04_DSI_NombreDePartida1': 'Encofrado',
                  '02_01_DSI_Unidad1': 'm2', '01_11_DSI_Ubicacion': 'San Felipe', '00_05_DSI_SYP_SubZona': 'Z-3',
                  '01_02_DSI_Localizador': 'L-12', '04_20_DSI_FinReal1': '2026-11-20',
                  '05_01_DSI_CodigoPlaneamiento': 'CP-9', '05_02_DSI_Tipologia': 'T1'},
        'Cotas': {'Volumen': '3.2 m³', 'Área': '12 m²', 'Longitud': '4 m', 'Anchura': '0.25 m'},
        'Otros': {'Volumen': '', 'Fase de creación': 'Nueva construcción'},
        'Construcción': {'Función': 'Exterior', 'Estructura': 'Hormigón'},
        'Datos de identidad': {'Marca de tipo': 'MT-1', 'Comentarios': ''},
        'Live Edit': {'Notas': 'revisar'},
    },
}


def _todas_las_claves(fila):
    return [ic.clave(g, n) for g, d in fila['properties'].items() if isinstance(d, dict) for n in d]


def test_estrecha_mas_columnas_es_la_fila_completa():
    estrecha = ic.estrechar(FILA)
    faltan = [c for c in _todas_las_claves(FILA) if c not in _todas_las_claves(estrecha)]
    linea = ic.valores_de(FILA, faltan)
    rehecha = json.loads(json.dumps(estrecha))
    for i, v in linea[1].items():
        g, n = ic.partir_clave(faltan[int(i)])
        rehecha['properties'].setdefault(g, {})[n] = v
    assert linea[0] == 'e1'
    assert {g: dict(d) for g, d in rehecha['properties'].items()} == FILA['properties']


def test_la_fila_original_no_se_toca():
    antes = json.dumps(FILA, sort_keys=True)
    ic.estrechar(FILA)
    assert json.dumps(FILA, sort_keys=True) == antes


def test_la_base_lleva_lo_que_el_visor_lee_y_deja_lo_demas():
    p = ic.estrechar(FILA)['properties']
    assert p['__node__'] == FILA['properties']['__node__'] and p['Live Edit'] == {'Notas': 'revisar'}
    assert set(p['Datos']) == {'03_05_DSI_CodigoDePartida1', '03_04_DSI_NombreDePartida1', '02_01_DSI_Unidad1',
                               '01_11_DSI_Ubicacion', '00_05_DSI_SYP_SubZona', '01_02_DSI_Localizador',
                               '04_20_DSI_FinReal1'}
    assert set(p['Cotas']) == {'Volumen', 'Área', 'Longitud'}                      # Anchura no
    assert 'Construcción' not in p and 'Datos de identidad' not in p


def test_un_nombre_suelto_sale_igual_porque_la_base_lleva_todos_sus_grupos():
    # «Volumen» está en Cotas y en Otros: van los dos, como en la fila completa.
    p = ic.estrechar(FILA)['properties']
    assert 'Volumen' in p['Cotas'] and 'Volumen' in p['Otros']
    for grupo in ('Datos', 'Cotas', 'Otros', 'Construcción', 'X'):
        for nombre in ('Volumen', 'Anchura', '03_05_DSI_CodigoDePartida1', 'Función'):
            assert ic.es_de_base(grupo, nombre) == ic.es_de_base('Otro grupo', nombre)


# Los nombres que el visor lee por nombre al abrir (docs/rendimiento/21, anexo): Planilla (planillaPartidas.js),
# 5D (budgetEngine.js), Avance (App.jsx), 4D y rótulos (LOB4DExtension.js, ViewerLabelsBar.jsx), PDF (Viewer.jsx).
LEIDOS_POR_EL_VISOR = (
    ['03_05_DSI_CodigoDePartida%s' % i for i in ('', 1, 2, 3, 4, 5)]
    + ['03_04_DSI_NombreDePartida%s' % i for i in ('', 1, 2, 3, 4)]
    + ['02_01_DSI_Unidad%s' % i for i in ('', 1, 2, 3, 4)]
    + ['02_02_DSI_Longitud1', '02_04_DSI_Area2', '02_05_DSI_Volumen3', '02_06_DSI_Peso', '02_06_DSI_Peso4',
       '03_06_DSI_Metrado1', '04_01_DSI_InicioProgramado1', '04_02_DSI_InicioReal1', '04_10_DSI_FinProgramado1',
       '04_20_DSI_FinReal1', '01_11_DSI_Ubicacion', '01_12_DSI_SubUbicacion', '01_13_DSI_Zona', '01_14_DSI_SubZona',
       '01_02_DSI_Localizador', '00_05_DSI_SYP_SubZona', '05_10_DSI_SYP_Ejecutado_Acumulado', 'EJECUTADO',
       'Length', 'Longitud', 'Curve Length', 'Longitud total de barra', 'Total Bar Length', 'Diámetro de barra',
       'Bar Diameter', 'Area', 'Área', 'Surface Area', 'Volume', 'Volumen', 'Weight', 'Mass', 'Peso',
       'Dynamo_Volumen', 'Vaciado_Nro', 'Clasificación', 'Paquete', 'Sector', 'Tramo', 'Nivel', 'Estado'])


@pytest.mark.parametrize('nombre', LEIDOS_POR_EL_VISOR)
def test_todo_lo_que_el_visor_lee_al_abrir_esta_en_la_base(nombre):
    assert ic.es_de_base('Datos', nombre), nombre


def test_el_catalogo_cuenta_datos_numeros_y_ejemplos():
    cat = ic.Catalogo()
    cat.anadir(FILA)
    cat.anadir({**FILA, 'properties': {'Cotas': {'Volumen': '1,5 m³', 'Anchura': ''}, 'Raro': 'no es grupo'}})
    columnas = {c['clave']: c for c in cat.resultado()['columnas']}
    assert columnas['Cotas::Volumen']['n'] == 2 and columnas['Cotas::Volumen']['numericos'] == 2
    assert columnas['Cotas::Volumen']['ejemplos'] == ['3.2 m³', '1,5 m³'] and columnas['Cotas::Volumen']['base']
    assert columnas['Cotas::Anchura']['n'] == 1 and columnas['Cotas::Anchura']['presentes'] == 2   # vacía: está
    assert columnas['Construcción::Función']['numericos'] == 0 and not columnas['Construcción::Función']['base']
    assert columnas['Otros::Volumen']['n'] == 0 and columnas['Otros::Volumen']['presentes'] == 1   # vacía en todas


def test_claves_validas_y_no_validas():
    assert ic.leer_claves('["Datos::A","Cotas::B","Datos::A"]') == ['Datos::A', 'Cotas::B']
    for malo in (None, '', 'x', '[]', '{"a":1}', '["sin-grupo"]', '[1]', json.dumps(['G::N%d' % i for i in range(41)])):
        with pytest.raises(ValueError):
            ic.leer_claves(malo)


def test_una_pieza_sin_ninguna_de_las_columnas_no_viaja_y_vacia_no_es_ausente():
    assert ic.valores_de(FILA, ['Nada::X', 'Otros::Nada']) is None
    assert ic.valores_de(FILA, ['Nada::X', 'Otros::Volumen']) == ['e1', {'1': ''}]     # vacía, pero la tiene
    assert ic.valores_de(FILA, ['Construcción::Función']) == ['e1', {'0': 'Exterior'}]
    assert ic.valores_de({'external_id': 'x', 'properties': {'G': {'N': None}}}, ['G::N']) == ['x', {'0': None}]


# ── La ruta: misma pieza, tres vistas ───────────────────────────────────────────────────────────────────────────────

def _vista(linaje, huella, vista, claves=None, **cabeceras):
    url = f'/api/inventory?model_urn={FRENTE}&linaje={linaje}&huella={huella}&vista={vista}'
    if claves is not None:
        url += '&claves=' + json.dumps(claves)
    with app.test_request_context(url, headers=cabeceras):
        r = app.make_response(ih.read_inventory_request())
        return r.status_code, r.get_data(), r.headers


def _completa(linaje, huella):
    with app.test_request_context(f'/api/inventory?model_urn={FRENTE}&linaje={linaje}&huella={huella}'):
        return json.loads(gzip.decompress(app.make_response(ih.read_inventory_request()).get_data()))


def test_la_vista_base_es_la_pieza_con_menos_propiedades(rutas):
    estado, cuerpo, cabeceras = _vista(LA, 'hA', 'base')
    assert estado == 200 and 'immutable' in cabeceras['Cache-Control']
    assert cabeceras['ETag'] == '"hA.base.v%d"' % ic.VERSION_COLUMNAS
    estrecha, completa = json.loads(gzip.decompress(cuerpo)), _completa(LA, 'hA')
    assert [f['external_id'] for f in estrecha] == [f['external_id'] for f in completa]
    assert [ic.estrechar(f) for f in completa] == estrecha


def test_la_capa_plata_va_antes_el_eje_tampoco_esta_en_las_vistas(rutas):
    _, cuerpo, _ = _vista(LB, 'hB', 'base')
    assert [f['external_id'] for f in json.loads(gzip.decompress(cuerpo))] == ['b1', 'b2']
    _, cuerpo, _ = _vista(LB, 'hB', 'columnas', ['Item::Source File', 'Elemento::Categoría'])
    lineas = [json.loads(l) for l in gzip.decompress(cuerpo).decode().splitlines()]
    assert lineas[0] == {'claves': ['Item::Source File', 'Elemento::Categoría']}
    assert [l[0] for l in lineas[1:]] == ['b1', 'b2']


def test_el_catalogo_y_las_columnas_salen_de_las_mismas_filas(rutas):
    _, cuerpo, cabeceras = _vista(LA, 'hA', 'catalogo')
    cat = json.loads(gzip.decompress(cuerpo))
    assert cat['version'] == ic.VERSION_COLUMNAS
    assert {c['clave']: c['n'] for c in cat['columnas']} == {'Elemento::Categoría': 2, 'Elemento::Marca': 1}
    _, cuerpo, cab = _vista(LA, 'hA', 'columnas', ['Elemento::Marca'])
    assert [json.loads(l) for l in gzip.decompress(cuerpo).decode().splitlines()][1:] == [['a2', {'0': 'M-1'}]]
    assert cab['ETag'] != cabeceras['ETag'] and cab['ETag'].startswith('"hA.columnas.')


def test_las_vistas_respetan_huella_y_permisos(rutas, monkeypatch):
    assert _vista(LA, 'h-vieja', 'base')[0] == 409
    assert _vista(LA, 'hA', 'otra')[0] == 400
    assert _vista(LA, 'hA', 'columnas')[0] == 400                              # sin claves
    assert _vista(LA, 'hA', 'columnas', ['sin-grupo'])[0] == 400

    def prohibido(conn, forced):
        from inventory_identity import IdentityError
        raise IdentityError('FORBIDDEN_SCOPE')
    monkeypatch.setattr(ih, '_read_scopes', prohibido)
    assert _vista(LA, 'hA', 'catalogo')[0] == 403


def test_cada_vista_tiene_su_cache_y_su_304(rutas):
    _, _, cab = _vista(LA, 'hA', 'base')
    assert cab['X-Inventory-Cache'] == 'miss' and _vista(LA, 'hA', 'base')[2]['X-Inventory-Cache'] == 'hit'
    assert _vista(LA, 'hA', 'base', **{'If-None-Match': cab['ETag']})[0] == 304
    assert _vista(LA, 'hA', 'catalogo', **{'If-None-Match': cab['ETag']})[0] == 200   # otra vista, otra etiqueta


# ── Vistas preparadas y guardadas (docs/rendimiento/21 §E4) ─────────────────────────────────────────────────────────

@pytest.fixture
def almacen(monkeypatch):
    guardado = {}
    monkeypatch.setattr(ih, '_almacen_leer', lambda nombre: guardado.get(nombre))
    monkeypatch.setattr(ih, '_almacen_guardar', lambda nombre, datos: guardado.__setitem__(nombre, datos) or True)
    monkeypatch.setattr(ih, '_bucket_de_vistas', lambda: object())
    return guardado


def test_base_y_catalogo_en_una_lectura_son_los_mismos_bytes(rutas):
    base, catalogo = ih._construir_base_y_catalogo(FRENTE, LB, VB)
    assert base == ih._construir_vista(FRENTE, LB, VB, 'base')
    assert catalogo == ih._construir_vista(FRENTE, LB, VB, 'catalogo')


def test_lo_construido_se_guarda_y_otro_proceso_lo_lee_sin_reconstruir(rutas, almacen, monkeypatch):
    construcciones = []
    original = ih._construir_base_y_catalogo
    monkeypatch.setattr(ih, '_construir_base_y_catalogo', lambda *a: construcciones.append(a) or original(*a))
    estado, base, cab = _vista(LA, 'hA', 'base')
    assert estado == 200 and cab['X-Inventory-Cache'] == 'miss' and len(construcciones) == 1
    assert len(almacen) == 2                                   # base y catálogo, de la misma lectura
    ih._cache.clear()                                          # otro proceso, o tras un reinicio
    estado, catalogo, cab = _vista(LA, 'hA', 'catalogo')
    assert estado == 200 and cab['X-Inventory-Cache'] == 'almacen' and len(construcciones) == 1
    assert json.loads(gzip.decompress(catalogo))['columnas']
    ih._cache.clear()
    assert _vista(LA, 'hA', 'base')[1] == base                 # mismos bytes desde el almacén


def test_la_etiqueta_y_el_nombre_guardado_llevan_huella_y_version(rutas):
    e = ih._etiqueta_de_vista('hA', 'base')
    assert e == '"hA.base.v%d"' % ic.VERSION_COLUMNAS
    assert ih._nombre_guardado(FRENTE, LA, e).endswith('/hA.base.v%d.gz' % ic.VERSION_COLUMNAS)
    assert ih._nombre_guardado(FRENTE, LA, e) != ih._nombre_guardado(FRENTE, LB, e)


def test_al_terminar_la_extraccion_se_preparan_una_vez(rutas, almacen):
    assert ih.preparar_vistas(FRENTE, LA) is True
    # base y catálogo, y desde el 10-dic-2026 también cada columna y su marca (docs/visor/90, test_columnas_preparadas)
    guardadas = sorted(n.rsplit('/', 1)[-1].split('.', 1)[1] for n in almacen)
    assert [n for n in guardadas if not n.startswith('col.')] == [
        'base.v%d.gz' % ic.VERSION_COLUMNAS, 'catalogo.v%d.gz' % ic.VERSION_COLUMNAS, 'columnas.v1.gz']
    assert sum(n.startswith('col.') for n in guardadas) == 2   # Elemento::Categoría y Elemento::Marca
    assert ih.preparar_vistas(FRENTE, LA) is False             # ya estaban
    assert ih.preparar_vistas(FRENTE, 'urn:adsk.wipprod:dm.lineage:NOESTA') is False


def test_sin_gcs_no_se_guarda_ni_se_prepara_y_se_sirve_igual(rutas, monkeypatch):
    monkeypatch.setattr(ih, '_bucket_de_vistas', lambda: None)
    assert ih._almacen_leer('x') is None and ih._almacen_guardar('x', b'y') is False
    assert ih.preparar_vistas(FRENTE, LA) is False
    assert _vista(LA, 'hA', 'base')[0] == 200


def test_un_fallo_del_almacen_no_tumba_la_peticion(rutas, monkeypatch):
    class Roto:
        def blob(self, nombre):
            raise RuntimeError('GCS caído')
    monkeypatch.setattr(ih, '_bucket_de_vistas', lambda: Roto())
    assert ih._almacen_leer('x') is None and ih._almacen_guardar('x', b'y') is False
    assert _vista(LA, 'hA', 'catalogo')[0] == 200


def test_preparar_tras_la_extraccion_va_aparte_y_un_fallo_no_rompe_nada(monkeypatch):
    import threading
    import routes.inventory as ri
    llamadas, hecho = [], threading.Event()

    def falla(scope, linaje):
        llamadas.append((scope, linaje))
        hecho.set()
        raise RuntimeError('base caída')
    monkeypatch.setattr(ih, 'preparar_vistas', falla)
    ri._preparar_vistas_en_fondo(FRENTE, 'urn:adsk.wipprod:fs.file:vf.AAAA?version=3')   # no lanza
    assert hecho.wait(5) and llamadas == [(FRENTE, LA)]
    fuente = open(ri.__file__, encoding='utf-8').read()
    assert "_preparar_vistas_en_fondo(target_urn, urn)" in fuente[fuente.index('def extract_metadata_task'):]
