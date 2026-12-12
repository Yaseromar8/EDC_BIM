"""Preguntar por frente, compartido (10-dic-2026, docs/visor/91 §4, migración 55).

La lógica SQL la ensaya `herramientas/ensayo_preguntar_del_frente.py` contra PostgreSQL 18 real y desechable. Aquí: la
validación de la forma y lo que decide la ruta (acceso a la obra, solo el administrador cambia, errores claros).
"""
import contextlib

import pytest
from flask import Flask, g

import preguntar_del_frente as pf

ESTANDAR = {'version': 1, 'archivo': 'estandar.xlsx',
            'reglas': [{'fila': 2, 'categoria': 'Muros', 'parametro': 'Comentarios', 'obligatorio': True}]}
FICHA = {'v': 1, 'accion': 'contar', 'filtros': []}


# ── Validación ──────────────────────────────────────────────────────────────────────────────────────────────────────

def test_lo_valido_pasa_y_cuenta():
    assert pf.validar('estandar', ESTANDAR) == (ESTANDAR, 1)
    assert pf.validar('sinonimos', {'placas': ['Walls']})[1] == 1
    assert pf.validar('aprendidas', {'cuantos encofrados': {'frase': 'x', 'ficha': FICHA}})[1] == 1
    assert pf.validar('sinonimos', None) == (None, 0), 'None = quitar'


PASOS = [{'nombre': 'muros', 'ficha': FICHA}, {'nombre': 'pct', 'calculo': {'op': 'porcentaje', 'de': ['muros', 'muros']}}]


def test_una_frase_aprendida_de_claude_guarda_sus_fichas():
    assert pf.validar('aprendidas', {'esta bien el metrado': {'frase': 'x', 'ficha': FICHA, 'pasos': PASOS}})[1] == 1


@pytest.mark.parametrize('pasos', [
    [], 'x', [7], [{'nombre': 'a'}], [{'ficha': FICHA}], [{'nombre': 'a', 'ficha': {}}], [{**PASOS[0], 'calculo': PASOS[1]['calculo']}],
    [{'nombre': 'a', 'ficha': FICHA, 'cifra': '53.148'}],                                                 # la cifra no se guarda
    [{'nombre': 'a', 'ficha': {**FICHA, 'filtros': [{'tipo': 'elementos', 'claves': ['x']}]}}],          # ni los elementos
    [{'nombre': 'a', 'calculo': {'op': 'suma'}}], [PASOS[0]] * (pf.MAX_PASOS + 1),
])
def test_pasos_aprendidos_que_no_valen(pasos):
    with pytest.raises(pf.Negativa) as e:
        pf.validar('aprendidas', {'frase': {'ficha': FICHA, 'pasos': pasos}})
    assert e.value.codigo == 'CONTENIDO_INVALIDO'


@pytest.mark.parametrize('tipo,contenido,codigo', [
    ('otra', {}, 'TIPO_INVALIDO'),
    ('estandar', [], 'CONTENIDO_INVALIDO'),
    ('estandar', {'reglas': []}, 'CONTENIDO_INVALIDO'),
    ('estandar', {'reglas': [{'categoria': 'Muros'}]}, 'CONTENIDO_INVALIDO'),
    ('estandar', {'reglas': [{'categoria': 'Muros', 'parametro': 'x' * 301}]}, 'CONTENIDO_INVALIDO'),
    ('estandar', {'reglas': [{'categoria': 'M', 'parametro': 'P'}] * (pf.MAX_REGLAS + 1)}, 'DEMASIADAS_REGLAS'),
    ('sinonimos', {'placas': 'Walls'}, 'CONTENIDO_INVALIDO'),
    ('sinonimos', {'placas': []}, 'CONTENIDO_INVALIDO'),
    ('sinonimos', {'': ['Walls']}, 'CONTENIDO_INVALIDO'),
    ('sinonimos', {str(i): ['W'] for i in range(pf.MAX_ENTRADAS + 1)}, 'DEMASIADAS_ENTRADAS'),
    ('aprendidas', {'frase': {'ficha': {}}}, 'CONTENIDO_INVALIDO'),
    ('aprendidas', {'frase': 'contar'}, 'CONTENIDO_INVALIDO'),
    ('aprendidas', {'frase': {'ficha': FICHA, 'relleno': 'x' * (pf.MAX_BYTES + 1)}}, 'DEMASIADO_GRANDE'),
])
def test_lo_que_no_vale_se_dice(tipo, contenido, codigo):
    with pytest.raises(pf.Negativa) as e:
        pf.validar(tipo, contenido)
    assert e.value.codigo == codigo


def test_la_huella_no_depende_del_orden_de_las_claves():
    assert pf.huella({'a': 1, 'b': [1, 2]}) == pf.huella({'b': [1, 2], 'a': 1})
    assert pf.huella({'a': 1}) != pf.huella({'a': 2}) and len(pf.huella(None)) == 64


# ── La ruta ─────────────────────────────────────────────────────────────────────────────────────────────────────────

@pytest.fixture
def ruta(monkeypatch):
    import routes.preguntar as rp
    import perimetro_de_obra
    estado = {'admin': False, 'negar': False, 'llamadas': [], 'commits': 0, 'sin_tabla': False}

    class Conn:
        def cursor(self):
            return object()

        def commit(self):
            estado['commits'] += 1

    @contextlib.contextmanager
    def conexion():
        yield Conn()

    def sin_tabla_o(fn):
        def envuelta(*a):
            if estado['sin_tabla']:
                raise pf.Negativa('MIGRATION_MISSING', 'Falta la migración 55 (preguntar_del_frente) en esta base.', 503)
            return fn(*a)
        return envuelta

    monkeypatch.setattr(rp, 'get_db_connection', conexion)
    monkeypatch.setattr(rp, 'guardia_de_obra', lambda obra, accion: (({'error': 'no'}, 403) if estado['negar'] else None))
    monkeypatch.setattr(perimetro_de_obra, '_es_admin_de_esta_obra', lambda u, o: estado['admin'])
    monkeypatch.setattr(pf, 'leer', lambda cur, scope: {'servidor': not estado['sin_tabla'], 'vigentes': {},
                                                       'versiones': {}, 'no_entendidas': []})
    for nombre in ('guardar', 'restaurar', 'anotar_no_entendida', 'quitar_no_entendida'):
        monkeypatch.setattr(pf, nombre, sin_tabla_o((lambda n: lambda *a: estado['llamadas'].append((n, a[1:]))
                                                     or {'version': 3, 'sin_cambios': False})(nombre)))
    app = Flask(__name__)
    app.register_blueprint(rp.preguntar_bp)
    app.before_request(lambda: setattr(g, 'current_user', {'id': 7, 'name': 'Ana'}))
    return app.test_client(), estado


def test_leer_dice_si_puede_editar(ruta):
    cli, estado = ruta
    r = cli.get('/api/preguntar/frente?project=CS_SECHURA')
    assert r.status_code == 200 and r.get_json()['puede_editar'] is False and r.get_json()['servidor'] is True
    estado['admin'] = True
    assert cli.get('/api/preguntar/frente?project=CS_SECHURA').get_json()['puede_editar'] is True


def test_sin_frente_o_sin_acceso_no_se_sigue(ruta):
    cli, estado = ruta
    assert cli.get('/api/preguntar/frente').status_code == 400
    assert cli.post('/api/preguntar/frente', json={'accion': 'guardar'}).get_json()['code'] == 'SIN_FRENTE'
    estado['negar'] = True
    assert cli.get('/api/preguntar/frente?project=OTRA').status_code == 403
    assert cli.post('/api/preguntar/no-entendida', json={'project': 'OTRA', 'accion': 'anotar'}).status_code == 403
    assert estado['llamadas'] == []


def test_solo_el_administrador_guarda_y_restaura(ruta):
    cli, estado = ruta
    cuerpo = {'project': 'CS_SECHURA', 'accion': 'guardar', 'tipo': 'estandar', 'contenido': ESTANDAR}
    r = cli.post('/api/preguntar/frente', json=cuerpo)
    assert r.status_code == 403 and r.get_json()['code'] == 'SOLO_ADMIN' and estado['llamadas'] == []
    estado['admin'] = True
    r = cli.post('/api/preguntar/frente', json=cuerpo)
    assert r.status_code == 200 and r.get_json()['version'] == 3 and estado['commits'] == 1
    assert estado['llamadas'][-1] == ('guardar', ('CS_SECHURA', 'estandar', ESTANDAR, 7))
    cli.post('/api/preguntar/frente', json={'project': 'CS_SECHURA', 'accion': 'restaurar', 'tipo': 'estandar', 'version': 1})
    assert estado['llamadas'][-1] == ('restaurar', ('CS_SECHURA', 'estandar', 1, 7))
    assert cli.post('/api/preguntar/frente', json={'project': 'CS_SECHURA', 'accion': 'borrar'}).status_code == 400


def test_cualquiera_anota_una_no_entendida_pero_quitarla_es_del_administrador(ruta):
    cli, estado = ruta
    r = cli.post('/api/preguntar/no-entendida', json={'project': 'CS_SECHURA', 'accion': 'anotar', 'clave': 'cuantos encofrados',
                                                      'frase': '¿Cuántos encofrados?', 'dudas': ['encofrados']})
    assert r.status_code == 200 and estado['llamadas'][-1][0] == 'anotar_no_entendida'
    r = cli.post('/api/preguntar/no-entendida', json={'project': 'CS_SECHURA', 'accion': 'quitar', 'clave': 'cuantos encofrados'})
    assert r.status_code == 403 and r.get_json()['code'] == 'SOLO_ADMIN'
    estado['admin'] = True
    assert cli.post('/api/preguntar/no-entendida', json={'project': 'CS_SECHURA', 'accion': 'quitar',
                                                         'clave': 'cuantos encofrados'}).status_code == 200


def test_sin_la_migracion_escribir_responde_503_y_leer_dice_sin_servidor(ruta):
    cli, estado = ruta
    estado['admin'], estado['sin_tabla'] = True, True
    assert cli.get('/api/preguntar/frente?project=CS_SECHURA').get_json()['servidor'] is False
    r = cli.post('/api/preguntar/frente', json={'project': 'CS_SECHURA', 'accion': 'guardar', 'tipo': 'sinonimos',
                                                 'contenido': {'placas': ['Walls']}})
    assert r.status_code == 503 and r.get_json()['code'] == 'MIGRATION_MISSING' and estado['commits'] == 0


def test_un_cuerpo_demasiado_grande_se_rechaza_antes_de_leerlo(ruta):
    cli, estado = ruta
    estado['admin'] = True
    r = cli.post('/api/preguntar/frente', data='x' * (pf.MAX_BYTES + 70 * 1024), content_type='application/json')
    assert r.status_code == 413 and estado['llamadas'] == []
