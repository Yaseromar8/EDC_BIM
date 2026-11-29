"""Un modelo sin inventario ya no deja el frente entero sin inventario (29-nov-2026, docs/rendimiento/13, Fase C).

Antes: con un NWC recién subido a un frente de quince, /api/inventory respondía 409 y los otros catorce se quedaban
sin inventario hasta que el nuevo terminara de extraerse. Ahora la LECTURA sirve los listos y dice cuáles faltan.

Lo que no puede pasar:
  * servir las filas de OTRA versión de un modelo pendiente (propiedades viejas sobre piezas nuevas);
  * un «200 vacío» cuando no hay ningún modelo listo (sigue el 409 con los nombres);
  * saltarse la guardia de metadata humana anterior;
  * que la caché (servidor o navegador) confunda la lectura parcial con la completa;
  * cambiar la regla estricta de `_ensure_readable`, que siguen usando sus llamadores.
"""
import contextlib
import gzip
import json
import sys

import pytest
from flask import Flask

import inventory_http as ih
from inventory_identity import IdentityError, source_identity

URN_A = 'urn:adsk.wipprod:fs.file:vf.AAAA?version=1'
URN_B = 'urn:adsk.wipprod:fs.file:vf.BBBB?version=2'
URN_B_VIEJA = 'urn:adsk.wipprod:fs.file:vf.BBBB?version=1'
URN_C = 'urn:adsk.wipprod:fs.file:vf.CCCC?version=1'
FRENTE = '1_CENTRO_SALUD'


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
    def __init__(self, cursor):
        self._c = cursor

    def cursor(self):
        return self._c


def _fuente(urn):
    version, linaje = source_identity(urn)
    return (linaje, version, 1)


def _linaje(urn):
    return source_identity(urn)[1]


@pytest.fixture
def guardia(monkeypatch):
    llamadas = []
    monkeypatch.setattr(ih, '_ensure_no_hidden_legacy_user_data', lambda conn, scopes: llamadas.append(list(scopes)))
    return llamadas


def test_un_modelo_pendiente_no_bloquea_los_listos(guardia):
    cur = _Cursor(fuentes=[_fuente(URN_A)], modelos=[(URN_A, None, 'AR.nwc'), (URN_C, None, 'PL.nwc')])
    parcial = ih._lectura(_Conn(cur), [FRENTE])
    assert parcial['modelos'] == ['PL.nwc']
    # PL no tiene inventario de ninguna versión; su linaje se aparta igual (no hay filas: no cambia nada).
    assert parcial['excluir'] == {FRENTE: frozenset({_linaje(URN_C)})}
    assert guardia == [[FRENTE]]                  # la guardia de metadata humana corre también en la parcial


def test_la_version_vieja_de_un_modelo_pendiente_no_se_sirve(guardia):
    # B está configurado en v2, pero lo extraído es la v1: esas filas no son las piezas que se ven.
    cur = _Cursor(fuentes=[_fuente(URN_A), _fuente(URN_B_VIEJA)],
                  modelos=[(URN_A, None, 'AR.nwc'), (URN_B, None, 'PL.nwc')])
    parcial = ih._lectura(_Conn(cur), [FRENTE])
    assert parcial['modelos'] == ['PL.nwc']
    assert parcial['excluir'] == {FRENTE: frozenset({_linaje(URN_B)})}


def test_sin_ningun_modelo_listo_sigue_el_409_con_nombres(guardia):
    cur = _Cursor(fuentes=[_fuente(URN_B_VIEJA)], modelos=[(URN_B, None, 'PL.nwc'), (URN_C, None, None)])
    with pytest.raises(IdentityError) as exc:
        ih._lectura(_Conn(cur), [FRENTE])
    assert exc.value.code == 'INVENTORY_REEXTRACTION_REQUIRED'
    assert exc.value.details['modelos'] == ['PL.nwc', URN_C]
    assert guardia == []


def test_todo_listo_es_la_lectura_completa_de_siempre(guardia):
    cur = _Cursor(fuentes=[_fuente(URN_A), _fuente(URN_C)], modelos=[(URN_A, None, 'AR.nwc'), (URN_C, None, 'PL.nwc')])
    assert ih._lectura(_Conn(cur), [FRENTE]) is None
    assert guardia == [[FRENTE]]


def test_la_regla_estricta_no_cambia(guardia):
    cur = _Cursor(fuentes=[_fuente(URN_A)], modelos=[(URN_A, None, 'AR.nwc'), (URN_C, None, 'PL.nwc')])
    with pytest.raises(IdentityError) as exc:
        ih._ensure_readable(_Conn(cur), [FRENTE])
    assert exc.value.code == 'INVENTORY_REEXTRACTION_REQUIRED' and exc.value.details['modelos'] == ['PL.nwc']


def test_la_guardia_de_metadata_humana_tambien_niega_la_parcial(monkeypatch):
    def niega(conn, scopes):
        raise IdentityError('LEGACY_USER_DATA_PENDING')
    monkeypatch.setattr(ih, '_ensure_no_hidden_legacy_user_data', niega)
    cur = _Cursor(fuentes=[_fuente(URN_A)], modelos=[(URN_A, None, 'AR.nwc'), (URN_C, None, 'PL.nwc')])
    with pytest.raises(IdentityError) as exc:
        ih._lectura(_Conn(cur), [FRENTE])
    assert exc.value.code == 'LEGACY_USER_DATA_PENDING'


def test_otro_error_de_lectura_no_se_vuelve_parcial(monkeypatch):
    def prohibido(conn, scopes):
        raise IdentityError('FORBIDDEN_SCOPE')
    monkeypatch.setattr(ih, '_ensure_readable', prohibido)
    with pytest.raises(IdentityError) as exc:
        ih._lectura(object(), [FRENTE])
    assert exc.value.code == 'FORBIDDEN_SCOPE'


def test_la_huella_parcial_cambia_cuando_cambia_lo_pendiente():
    uno = {'modelos': ['PL.nwc'], 'excluir': {}}
    dos = {'modelos': ['PL.nwc', 'IE.nwc'], 'excluir': {}}
    apartado = {'modelos': ['PL.nwc'], 'excluir': {FRENTE: frozenset({'urn:adsk.wipprod:dm.lineage:BBBB'})}}
    assert ih._huella_parcial('r1', None) == 'r1'
    huellas = {ih._huella_parcial('r1', p) for p in (uno, dos, apartado)}
    assert len(huellas) == 3 and 'r1' not in huellas
    assert ih._huella_parcial('r1', uno) == ih._huella_parcial('r1', {'modelos': ['PL.nwc'], 'excluir': {}})


def test_la_cabecera_lleva_los_nombres_sin_tildes_crudas():
    valor = ih._cabecera_pendientes({'modelos': ['Instalación sanitaria.nwc'], 'excluir': {}})
    assert valor.isascii() and json.loads(valor) == ['Instalación sanitaria.nwc']


# ── Las tres rutas de lectura, con la base simulada ────────────────────────────────────────────────────────────────

LINAJE_A, LINAJE_B = 'urn:adsk.wipprod:dm.lineage:AAAA', 'urn:adsk.wipprod:dm.lineage:BBBB'
FILAS = [
    {'scope_id': FRENTE, 'source_lineage': LINAJE_A, 'source_urn': URN_A, 'external_id': 'a1', 'properties': {}},
    {'scope_id': FRENTE, 'source_lineage': LINAJE_B, 'source_urn': URN_B_VIEJA, 'external_id': 'b1', 'properties': {}},
]


@pytest.fixture
def servidor(monkeypatch):
    estado = {'parcial': None}

    class Repo:
        def __init__(self, conn):
            pass

        def iter_inventory(self, scope, *, allowed_scopes, include_props=True):
            return iter([dict(f) for f in FILAS])

    monkeypatch.setattr(ih, 'get_db_connection', contextlib.nullcontext)
    monkeypatch.setattr(ih, 'InventoryIdentityRepository', Repo)
    monkeypatch.setattr(ih, '_read_scopes', lambda conn, forced: [FRENTE])
    monkeypatch.setattr(ih, '_lectura', lambda conn, scopes: estado['parcial'])
    monkeypatch.setattr(ih, '_clave_de_cache', lambda conn, scopes, include_props: ('r1', tuple(scopes), include_props))
    monkeypatch.setattr(ih, '_revision_state', lambda conn, scopes: (2, None, 'r1'))
    ih._cache.clear()
    ih._construcciones.clear()
    monkeypatch.setattr(ih, '_cache_bytes', 0)
    return estado


app = Flask(__name__)
PENDIENTE_B = {'modelos': ['PL.nwc'], 'excluir': {FRENTE: frozenset({LINAJE_B})}}


def _inventario():
    with app.test_request_context('/api/inventory?project_id=1', headers={'Accept-Encoding': 'gzip'}):
        r = ih.read_inventory_request()
        return r.status_code, r.headers.get('X-Inventario-Pendiente'), json.loads(gzip.decompress(r.get_data()))


def _version():
    with app.test_request_context('/api/inventory/version?project_id=1'):
        r = ih.inventory_version_request()
        return r.status_code, r.get_json()


def test_lectura_completa_igual_que_siempre(servidor):
    estado, cabecera, filas = _inventario()
    assert estado == 200 and cabecera is None and [f['external_id'] for f in filas] == ['a1', 'b1']
    estado, cuerpo = _version()
    assert estado == 200 and 'pendientes' not in cuerpo and cuerpo['last_updated'] == 'r1'


def test_lectura_parcial_sirve_los_listos_y_nombra_los_pendientes(servidor):
    servidor['parcial'] = PENDIENTE_B
    estado, cabecera, filas = _inventario()
    assert estado == 200 and json.loads(cabecera) == ['PL.nwc']
    assert [f['external_id'] for f in filas] == ['a1']          # la v1 de PL no se sirve
    estado, cuerpo = _version()
    assert estado == 200 and cuerpo['pendientes'] == ['PL.nwc']
    assert cuerpo['last_updated'] != 'r1' and cuerpo['revision'] == cuerpo['last_updated']


def test_la_cache_del_servidor_no_mezcla_parcial_y_completa(servidor):
    servidor['parcial'] = PENDIENTE_B
    assert [f['external_id'] for f in _inventario()[2]] == ['a1']
    servidor['parcial'] = None                                   # PL terminó de extraerse
    assert [f['external_id'] for f in _inventario()[2]] == ['a1', 'b1']
    servidor['parcial'] = PENDIENTE_B
    assert [f['external_id'] for f in _inventario()[2]] == ['a1']


def test_el_esquema_no_describe_lo_que_no_se_sirve(servidor, monkeypatch):
    filas = [dict(FILAS[0], properties={'Elemento': {'Categoría': 'Muros'}}),
             dict(FILAS[1], properties={'Tubería': {'Diámetro': '4"'}})]
    monkeypatch.setattr(sys.modules[__name__], 'FILAS', filas)
    servidor['parcial'] = PENDIENTE_B
    with app.test_request_context('/api/inventory/schema'):
        r = ih.inventory_schema_request()
        texto = json.dumps(r.get_json(), ensure_ascii=False)
    assert r.status_code == 200 and 'Categoría' in texto and 'Diámetro' not in texto
