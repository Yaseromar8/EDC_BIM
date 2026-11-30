"""Conjuntos de modelos por frente (29-nov-2026, docs/visor/78, migración 54).

La lógica SQL la ensaya `herramientas/ensayo_conjuntos_de_modelos.py` contra PostgreSQL 18 real. Aquí: la validación y
lo que decide la ruta (acceso a la obra, solo el administrador marca el «por defecto», errores en lenguaje claro).
"""
import contextlib

import pytest
from flask import Flask, g

import conjuntos_de_modelos as cm


# ── Validación ──────────────────────────────────────────────────────────────────────────────────────────────────────

def test_nombre_limpio_y_modelos_sin_repetir_en_su_orden():
    nombre, modelos = cm.validar('  Arquitectura   +  Estructura ', ['12', 12, '7', ' 12 '])
    assert nombre == 'Arquitectura + Estructura' and modelos == ['12', '7']


@pytest.mark.parametrize('nombre,modelos,codigo', [
    ('', ['1'], 'NOMBRE_VACIO'), ('   ', ['1'], 'NOMBRE_VACIO'), (None, ['1'], 'NOMBRE_VACIO'),
    ('x' * 81, ['1'], 'NOMBRE_LARGO'),
    ('MEP', [], 'SIN_MODELOS'), ('MEP', None, 'SIN_MODELOS'), ('MEP', '1', 'SIN_MODELOS'),
    ('MEP', [True], 'MODELO_INVALIDO'), ('MEP', [{'id': 1}], 'MODELO_INVALIDO'), ('MEP', [''], 'MODELO_INVALIDO'),
    ('MEP', ['x' * 101], 'MODELO_INVALIDO'),
    ('MEP', [str(i) for i in range(501)], 'DEMASIADOS_MODELOS'),
])
def test_lo_que_no_vale_se_dice(nombre, modelos, codigo):
    with pytest.raises(cm.Negativa) as e:
        cm.validar(nombre, modelos)
    assert e.value.codigo == codigo and e.value.estado == 400


# ── La ruta ─────────────────────────────────────────────────────────────────────────────────────────────────────────

@pytest.fixture
def ruta(monkeypatch):
    import routes.digital_twin as dt
    import perimetro_de_obra
    estado = {'admin': False, 'negar': False, 'llamadas': [], 'commits': 0}

    class Conn:
        def cursor(self):
            return object()

        def commit(self):
            estado['commits'] += 1

    @contextlib.contextmanager
    def conexion():
        yield Conn()

    monkeypatch.setattr('db.get_db_connection', conexion)
    monkeypatch.setattr(dt, 'guardia_de_obra',
                        lambda obra, accion: (({'error': 'no'}, 403) if estado['negar'] else None))
    monkeypatch.setattr(perimetro_de_obra, '_es_admin_de_esta_obra', lambda u, o: estado['admin'])
    monkeypatch.setattr(cm, 'listar', lambda cur, scope: [{'id': 1, 'nombre': 'MEP', 'modelos': ['7'], 'porDefecto': False}])
    for nombre in ('guardar', 'borrar', 'poner_por_defecto'):
        monkeypatch.setattr(cm, nombre, (lambda n: lambda *a: estado['llamadas'].append((n, a[1:])))(nombre))
    app = Flask(__name__)

    def pedir(metodo, consulta='', cuerpo=None):
        with app.test_request_context('/api/config/project/conjuntos' + consulta, method=metodo, json=cuerpo):
            g.current_user = {'id': 5, 'role': 'user'}
            r = app.make_response(dt.conjuntos_de_modelos_route())
            return r.status_code, r.get_json()
    return estado, pedir


def test_leer_los_conjuntos_del_frente(ruta):
    estado, pedir = ruta
    codigo, datos = pedir('GET', '?project=1_CENTRO_SALUD')
    assert codigo == 200 and datos['conjuntos'][0]['nombre'] == 'MEP'


def test_sin_frente_400_y_sin_acceso_a_la_obra_lo_que_diga_la_guardia(ruta):
    estado, pedir = ruta
    assert pedir('GET')[0] == 400
    estado['negar'] = True
    assert pedir('GET', '?project=1_CENTRO_SALUD')[0] == 403
    assert pedir('POST', cuerpo={'project': '1_CENTRO_SALUD', 'accion': 'guardar', 'nombre': 'x', 'modelos': ['1']})[0] == 403
    assert estado['llamadas'] == []


def test_guardar_lo_puede_cualquiera_con_acceso_y_confirma(ruta):
    estado, pedir = ruta
    codigo, datos = pedir('POST', cuerpo={'project': '1_CENTRO_SALUD', 'accion': 'guardar', 'nombre': 'MEP', 'modelos': ['7']})
    assert codigo == 200 and estado['llamadas'] == [('guardar', ('1_CENTRO_SALUD', 5, 'MEP', ['7'], None))]
    assert estado['commits'] == 1 and datos['conjuntos']


def test_el_por_defecto_solo_lo_marca_el_administrador_de_la_obra(ruta):
    estado, pedir = ruta
    codigo, datos = pedir('POST', cuerpo={'project': '1_CENTRO_SALUD', 'accion': 'por_defecto', 'id': 1})
    assert codigo == 403 and datos['code'] == 'SOLO_ADMIN' and estado['llamadas'] == []
    estado['admin'] = True
    assert pedir('POST', cuerpo={'project': '1_CENTRO_SALUD', 'accion': 'por_defecto', 'id': 1})[0] == 200
    assert estado['llamadas'] == [('poner_por_defecto', ('1_CENTRO_SALUD', 1))]


def test_accion_desconocida_400_sin_tocar_nada(ruta):
    estado, pedir = ruta
    assert pedir('POST', cuerpo={'project': '1_CENTRO_SALUD', 'accion': 'renombrar'})[0] == 400
    assert estado['llamadas'] == [] and estado['commits'] == 0


def test_una_negativa_sale_con_su_codigo_y_su_estado(ruta, monkeypatch):
    estado, pedir = ruta

    def repetido(*a):
        raise cm.Negativa('NOMBRE_REPETIDO', 'Ya hay un conjunto «MEP» en este frente.', 409)
    monkeypatch.setattr(cm, 'guardar', repetido)
    codigo, datos = pedir('POST', cuerpo={'project': '1_CENTRO_SALUD', 'accion': 'guardar', 'nombre': 'MEP', 'modelos': ['7']})
    assert codigo == 409 and datos['code'] == 'NOMBRE_REPETIDO' and 'Ya hay' in datos['error'] and estado['commits'] == 0
