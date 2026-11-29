"""Inventario POR MODELO (29-nov-2026, docs/rendimiento/15).

Medido para el hospital completo (doc 14): con 300.000 piezas el frente entero cuesta 41 s de CPU y 95 MB por usuario,
y se rehacía entero con cualquier cambio. Ahora cada modelo es una pieza inmutable con huella. Lo que no puede pasar:
  * que las piezas, leídas en orden, no sean EXACTAMENTE /api/inventory (mismas filas, mismo orden, misma capa plata);
  * servir una pieza con una huella que ya no es la vigente (409 y el visor vuelve a pedir la lista);
  * servir un modelo pendiente (Fase C) o una versión que no es la activa;
  * saltarse la autorización o la comprobación de lectura;
  * que la huella no cambie cuando cambia lo que se sirve (metadata humana, versión, reglas).
"""
import contextlib
import gzip
import json

import pytest
from flask import Flask

import inventory_http as ih
from inventory_identity import IdentityError, source_identity

FRENTE = '1_CENTRO_SALUD'
URN_A = 'urn:adsk.wipprod:fs.file:vf.AAAA?version=3'
URN_B = 'urn:adsk.wipprod:fs.file:vf.BBBB?version=1'
VA, LA = source_identity(URN_A)
VB, LB = source_identity(URN_B)


def _fila(version, linaje, ext, **props):
    return {'scope_id': FRENTE, 'source_lineage': linaje, 'source_urn': version, 'model_urn': version,
            'external_id': ext, 'name': ext, 'properties': {'Elemento': {'Categoría': 'Muros', **props}}}


# El eje MEP de Navisworks (capa plata) tiene que desaparecer igual en las piezas que en el frente entero.
EJE = {**_fila(VB, LB, 'b-eje'), 'properties': {'Item': {'Source File': 'PL.nwc', 'Icon': 'Geometry'},
                                                'Category': {'BuiltInCategory': 'OST_PipeCurvesCenterLine'}}}
FILAS = [_fila(VA, LA, 'a1'), _fila(VA, LA, 'a2', Marca='M-1'), _fila(VB, LB, 'b1'), EJE, _fila(VB, LB, 'b2')]


@pytest.fixture
def base(monkeypatch):
    class Repo:
        def __init__(self, conn):
            pass

        def iter_inventory(self, scope, *, allowed_scopes, include_props=True, source_urn=None):
            assert scope in allowed_scopes
            for f in FILAS:
                if source_urn is None or f['source_urn'] == source_urn:
                    yield json.loads(json.dumps(f))

    monkeypatch.setattr(ih, 'InventoryIdentityRepository', Repo)
    monkeypatch.setattr(ih, 'get_db_connection', contextlib.nullcontext)


def _lista(cuerpo):
    return json.loads(gzip.decompress(cuerpo))


def test_las_piezas_en_orden_son_el_inventario_del_frente_entero(base):
    entero = gzip.decompress(ih._construir_cuerpo([FRENTE], True))
    piezas = [_lista(ih._construir_pieza(FRENTE, LA, VA)), _lista(ih._construir_pieza(FRENTE, LB, VB))]
    juntas = [f for p in piezas for f in p]
    assert juntas == json.loads(entero)
    assert [f['external_id'] for f in juntas] == ['a1', 'a2', 'b1', 'b2']     # el eje, fuera en los dos caminos


def test_el_formato_es_el_de_siempre_una_fila_por_linea(base):
    texto = gzip.decompress(ih._construir_pieza(FRENTE, LA, VA)).decode()
    lineas = texto.split('\n')
    assert lineas[0] == '[' and lineas[-1] == ']' and lineas[2].startswith(',{')


def test_una_pieza_nunca_es_otra_version_que_la_suya(base):
    with pytest.raises(IdentityError) as exc:
        ih._construir_pieza(FRENTE, LB, VA)          # la versión de A bajo el linaje de B
    assert exc.value.code == 'INVENTORY_PER_MODEL_UNAVAILABLE'


# ── La lista y su huella ────────────────────────────────────────────────────────────────────────────────────────────

class _Cursor:
    def __init__(self, fuentes, modelos):
        self.fuentes, self.modelos, self._r = fuentes, modelos, []

    def __enter__(self):
        return self

    def __exit__(self, *a):
        return False

    def execute(self, sql, params=None):
        self._r = self.fuentes if 'inventory_identity_b1.sources' in sql else self.modelos

    def fetchall(self):
        return self._r


class _Conn:
    def __init__(self, fuentes, modelos=()):
        self._c = _Cursor(fuentes, list(modelos))

    def cursor(self):
        return self._c


def _fuente(linaje, activa, gen=1, n=2, al='2026-11-29 10:00', humanas=0, humanas_al=None):
    return (linaje, activa, gen, n, al, humanas, humanas_al)


def test_la_lista_va_en_orden_con_nombres_y_sin_pendientes_ni_vacios():
    conn = _Conn([_fuente(LA, VA), _fuente(LB, VB), _fuente('urn:adsk.wipprod:dm.lineage:VACIO', 'X', n=0)],
                 [(URN_A, None, 'AR.nwc'), (URN_B, None, 'PL.nwc')])
    piezas = ih._piezas(conn, FRENTE)
    assert [(p['linaje'], p['nombre'], p['filas']) for p in piezas] == [(LA, 'AR.nwc', 2), (LB, 'PL.nwc', 2)]
    assert [p['linaje'] for p in ih._piezas(conn, FRENTE, frozenset({LB}))] == [LA]   # pendiente: fuera


def test_la_huella_cambia_con_todo_lo_que_cambia_lo_servido(monkeypatch):
    import inventario_derivado
    huella = lambda **k: ih._piezas(_Conn([_fuente(LA, VA, **k)]), FRENTE)[0]['huella']
    base = huella()
    assert huella() == base                                            # determinista
    distintas = {huella(gen=2), huella(n=3), huella(al='2026-11-30'), huella(humanas=1),
                 huella(humanas=1, humanas_al='2026-11-29 11:00')}
    assert base not in distintas and len(distintas) == 5
    monkeypatch.setattr(inventario_derivado, 'VERSION_DE_REGLAS', 99)
    assert huella() != base                                            # una regla nueva de la capa plata
    otra_version = ih._piezas(_Conn([_fuente(LA, 'OTRA')]), FRENTE)[0]['huella']
    assert otra_version != base


# ── Las dos rutas, con la base simulada ─────────────────────────────────────────────────────────────────────────────

app = Flask(__name__)


@pytest.fixture
def rutas(base, monkeypatch):
    estado = {'parcial': None, 'scopes': [FRENTE], 'lecturas': 0, 'construcciones': 0}
    piezas = {LA: {'scope_id': FRENTE, 'linaje': LA, 'source_urn': VA, 'nombre': 'AR.nwc', 'filas': 2, 'huella': 'hA'},
              LB: {'scope_id': FRENTE, 'linaje': LB, 'source_urn': VB, 'nombre': 'PL.nwc', 'filas': 3, 'huella': 'hB'}}

    def lectura(conn, scopes):
        estado['lecturas'] += 1
        return estado['parcial']

    def construir(scope, linaje, activa):
        estado['construcciones'] += 1
        return ORIGINAL_CONSTRUIR(scope, linaje, activa)

    monkeypatch.setattr(ih, '_read_scopes', lambda conn, forced: estado['scopes'])
    monkeypatch.setattr(ih, '_lectura', lectura)
    monkeypatch.setattr(ih, '_piezas', lambda conn, scope, excluir=(): [p for l, p in piezas.items() if l not in excluir])
    monkeypatch.setattr(ih, '_construir_pieza', construir)
    ih._cache.clear()
    ih._construcciones.clear()
    monkeypatch.setattr(ih, '_cache_bytes', 0)
    return estado


ORIGINAL_CONSTRUIR = ih._construir_pieza


def _lista_de_modelos():
    with app.test_request_context(f'/api/inventory?model_urn={FRENTE}&modelos=1'):
        r = app.make_response(ih.read_inventory_request())
        return r.status_code, r.get_json(), r.headers


def _pieza(linaje, huella, **cabeceras):
    with app.test_request_context(f'/api/inventory?model_urn={FRENTE}&linaje={linaje}&huella={huella}',
                                  headers=cabeceras):
        r = app.make_response(ih.read_inventory_request())
        return r.status_code, r.get_data(), r.headers


def test_la_lista_dice_los_modelos_y_no_se_guarda(rutas):
    estado, cuerpo, cabeceras = _lista_de_modelos()
    assert estado == 200 and [m['nombre'] for m in cuerpo['modelos']] == ['AR.nwc', 'PL.nwc']
    assert 'pendientes' not in cuerpo and cabeceras['Cache-Control'] == 'private, no-store'


def test_la_lista_con_un_pendiente_lo_nombra_y_no_lo_ofrece(rutas):
    rutas['parcial'] = {'modelos': ['PL.nwc'], 'excluir': {FRENTE: frozenset({LB})}}
    _, cuerpo, _ = _lista_de_modelos()
    assert [m['linaje'] for m in cuerpo['modelos']] == [LA] and cuerpo['pendientes'] == ['PL.nwc']


def test_una_pieza_vigente_se_sirve_comprimida_e_inmutable(rutas):
    estado, cuerpo, cabeceras = _pieza(LA, 'hA')
    assert estado == 200 and cabeceras['Content-Type'] == 'application/gzip'
    assert 'Content-Encoding' not in cabeceras                         # el gzip ES el contenido
    assert cabeceras['ETag'] == '"hA"' and 'immutable' in cabeceras['Cache-Control']
    assert [f['external_id'] for f in _lista(cuerpo)] == ['a1', 'a2']
    assert cabeceras['X-Inventory-Cache'] == 'miss'
    assert _pieza(LA, 'hA')[2]['X-Inventory-Cache'] == 'hit' and rutas['construcciones'] == 1


def test_la_huella_vieja_es_409_para_volver_a_pedir_la_lista(rutas):
    estado, cuerpo, _ = _pieza(LA, 'h-vieja')
    assert estado == 409 and json.loads(cuerpo)['code'] == 'INVENTORY_PIECE_STALE'
    assert rutas['construcciones'] == 0


def test_un_modelo_pendiente_no_se_sirve_como_pieza(rutas):
    rutas['parcial'] = {'modelos': ['PL.nwc'], 'excluir': {FRENTE: frozenset({LB})}}
    assert _pieza(LB, 'hB')[0] == 409


def test_si_el_navegador_ya_la_tiene_304_sin_construir(rutas):
    estado, cuerpo, cabeceras = _pieza(LA, 'hA', **{'If-None-Match': '"hA"'})
    assert estado == 304 and cuerpo == b'' and cabeceras['ETag'] == '"hA"' and rutas['construcciones'] == 0


def test_la_comprobacion_de_lectura_corre_en_cada_peticion(rutas):
    _pieza(LA, 'hA')
    _pieza(LA, 'hA')
    _pieza(LA, 'hA', **{'If-None-Match': '"hA"'})
    assert rutas['lecturas'] == 3


def test_sin_frente_concreto_no_hay_pieza(rutas):
    rutas['scopes'] = [FRENTE, 'OTRO']
    assert _pieza(LA, 'hA')[0] == 400


def test_la_comparacion_no_se_lee_por_modelos(rutas):
    rutas['scopes'] = ['__cmp__']
    assert _lista_de_modelos()[0] == 409 and _pieza(LA, 'hA')[0] == 409


def test_sin_permiso_sobre_el_frente_403(rutas, monkeypatch):
    def prohibido(conn, forced):
        raise IdentityError('FORBIDDEN_SCOPE')
    monkeypatch.setattr(ih, '_read_scopes', prohibido)
    assert _lista_de_modelos()[0] == 403 and _pieza(LA, 'hA')[0] == 403


def test_sin_parametros_de_modelo_es_la_lectura_de_siempre(rutas, monkeypatch):
    monkeypatch.setattr(ih, '_clave_de_cache', lambda conn, scopes, include_props: ('r', tuple(scopes), include_props))
    with app.test_request_context(f'/api/inventory?model_urn={FRENTE}', headers={'Accept-Encoding': 'gzip'}):
        r = app.make_response(ih.read_inventory_request())
    assert r.status_code == 200 and r.headers['Content-Encoding'] == 'gzip' and 'ETag' not in r.headers
    assert [f['external_id'] for f in _lista(r.get_data())] == ['a1', 'a2', 'b1', 'b2']


def test_faltan_parametros_400(rutas):
    with app.test_request_context(f'/api/inventory?model_urn={FRENTE}&linaje={LA}'):
        assert app.make_response(ih.read_inventory_request()).status_code == 400
