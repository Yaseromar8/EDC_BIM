"""La escala fijada a mano y la versión que se mira (docs/archivos/41). Sin base: que las consultas valgan en PostgreSQL y que
los permisos de carpeta se cumplan lo mide herramientas/ensayo_autor_de_marca.py."""
from contextlib import contextmanager
from datetime import datetime, timezone
import json
import re
import uuid
from pathlib import Path

from flask import Flask, g
import pytest

import routes.documents as documents
import routes.pdf_tools as pdf

PLANO, V1, V2 = (str(uuid.uuid4()) for _ in range(3))
AHORA = datetime(2026, 12, 29, 15, 0, tzinfo=timezone.utc)
FILA = (0.05, 'm', 'Ana', AHORA, V2, 2, None)
RUTA = '/api/pdf/calibration'


class Cursor:
    def __init__(self, filas):
        self.filas, self.hecho = filas, []

    def execute(self, sql, params=()):
        self.hecho.append((sql, params))

    def fetchone(self):
        return self.filas.pop(0) if self.filas else None

    def fetchall(self):
        return self.filas.pop(0) if self.filas else []


@pytest.fixture
def montar(monkeypatch):
    def _montar(filas, permitido=True, nivel='edit'):
        cur, actos, pedido = Cursor(filas), [], []
        con = type('Con', (), {'cursor': lambda s: cur, 'commit': lambda s: actos.append('commit')})()

        @contextmanager
        def conexion():
            yield con
        monkeypatch.setattr(pdf, 'get_db_connection', conexion)
        monkeypatch.setattr(pdf, 'guardia_de_recurso', lambda *a, **k: None)
        monkeypatch.setattr(pdf, 'get_effective_permission', lambda *a, **k: nivel)
        monkeypatch.setattr(pdf, 'registrar_actividad', lambda cursor, *a: actos.append(a))

        def permiso(usuario, nodo, obra, exigido, acto):
            pedido.append((nodo, exigido, acto))
            return None if permitido else (json.dumps({'success': False, 'error': acto}), 403)
        monkeypatch.setattr(pdf, 'check_folder_permission', permiso)
        app = Flask('t')
        app.register_blueprint(pdf.pdf_tools_bp)
        app.before_request(lambda: setattr(g, 'current_user', {'id': 7, 'name': 'Ana', 'email': 'ana@x.invalid'}))
        return app.test_client(), cur, actos, pedido
    return _montar


CUERPO = {'node_id': PLANO, 'page': 1, 'units_per_pdf': 0.05, 'display_unit': 'm', 'version_id': V2}


def test_fijarla_exige_editar_en_la_carpeta(montar):
    cliente, cur, actos, pedido = montar([('OBRA',)], permitido=False)
    r = cliente.put(RUTA, json=CUERPO)
    assert r.status_code == 403 and pedido == [(PLANO, 'edit', 'fijar la escala del plano')]
    assert not actos and not any('INSERT' in q for q, _ in cur.hecho)


@pytest.mark.parametrize('cambio', [{'units_per_pdf': x} for x in (0, -1, 'NaN', 'Infinity', 'x', None, 1e9)]
                         + [{'page': x} for x in (0, -1, 'x', None, 99999)] + [{'display_unit': 'pulgadas'}, {'display_unit': ['m']}])
def test_una_escala_imposible_no_se_guarda(montar, cambio):
    cliente, cur, actos, pedido = montar([])
    r = cliente.put(RUTA, json={**CUERPO, **cambio})
    assert r.status_code == 400 and not cur.hecho and not actos


def test_queda_constancia_en_el_mismo_acto(montar):
    antes = {'units_per_pdf': 0.02, 'display_unit': 'm', 'por': 'Luis', 'en': '2026-12-01T00:00:00'}
    cliente, cur, actos, _ = montar([('OBRA',), (V2,), FILA[:6] + (antes,), ('OBRA', 'PLANO.pdf')])
    r = cliente.put(RUTA, json=CUERPO)
    assert r.status_code == 200, r.get_json()
    assert r.get_json()['calibration'] == {'units_per_pdf': 0.05, 'display_unit': 'm', 'por': 'Ana', 'en': AHORA.isoformat(),
                                           'version_id': V2, 'version_number': 2, 'anterior': antes}
    (obra, accion, _tipo, entidad, nombre, por, detalle), fin = actos      # primero la constancia y después el commit
    assert (obra, accion, entidad, nombre, por, fin) == ('OBRA', 'set_plan_scale', PLANO, 'PLANO.pdf', 'ana@x.invalid', 'commit')
    assert detalle == {'pagina': 1, 'usuario_id': 7, 'version_id': V2, 'antes': antes,
                       'escala': {'units_per_pdf': 0.05, 'display_unit': 'm'}}


@pytest.mark.parametrize('nivel,puede', [('none', False), ('viewer', False), ('view_markup', False), ('edit', True), ('admin', True),
                                         ('uno que no existe', False)])
def test_la_pantalla_sabe_si_puede_fijarla(montar, nivel, puede):
    cliente, *_ = montar([[(1,) + FILA], ('OBRA',)], nivel=nivel)
    d = cliente.get(f'{RUTA}?node_id={PLANO}').get_json()
    assert d['puede_fijar'] is puede and d['calibrations']['1']['por'] == 'Ana' and d['calibrations']['1']['version_number'] == 2


def test_la_url_dice_que_version_abre_solo_si_se_le_pide(monkeypatch):
    app = Flask('t')
    monkeypatch.setattr(documents, '_blob_de_la_version', lambda v: ('gs://x', PLANO))
    monkeypatch.setattr(documents, '_acceso_al_recurso', lambda **k: None)
    monkeypatch.setattr(documents, 'generate_signed_url', lambda u: 'https://firmada')
    monkeypatch.setattr(documents, '_version_abierta', lambda n, v: {'version': {'id': v}, 'vigente': {'id': V2}})
    ruta = documents.get_signed_url_json
    while hasattr(ruta, '__wrapped__'):
        ruta = ruta.__wrapped__

    def pide(q):
        with app.test_request_context('/api/docs/signed-url?' + q):
            return ruta()[0].get_json()
    assert pide(f'version_id={V1}') == {'success': True, 'url': 'https://firmada'}
    assert pide(f'id={PLANO}&version_id={V1}&con_version=1')['version'] == {'id': V1}


def test_la_migracion_de_la_escala_es_aditiva():
    sql = Path(__file__).resolve().parents[1] / 'sql/57_autor_de_marca_y_escala.sql'
    codigo = re.sub(r'--.*', '', sql.read_text(encoding='utf-8'))
    for columna in ('file_version_id UUID', 'anterior JSONB'):
        assert f'ALTER TABLE pdf_calibrations ADD COLUMN IF NOT EXISTS {columna};' in codigo
    assert 'UPDATE pdf_calibrations' not in codigo
