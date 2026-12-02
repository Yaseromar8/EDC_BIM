"""El árbol de una vista llega «vacío» mientras Autodesk lo prepara (1-dic-2026); sin red ni base.

En producción, NWC subidos dos minutos antes acabaron en «Expecting value: line 1 column 1 (char 0)»: Autodesk contestó
200 SIN CUERPO al pedir el árbol (routes/inventory.py, Fase 2.1), y solo se esperaba ante un 202.
"""
import json

import pytest
import requests

import routes.inventory as inv
from inventory_identity import IdentityError


class Resp:
    def __init__(self, status, cuerpo=b''):
        self.status_code = status
        self.ok = 200 <= status < 300
        self.content = cuerpo if isinstance(cuerpo, bytes) else json.dumps(cuerpo).encode()

    def json(self):
        return json.loads(self.content)   # vacío -> ValueError, como requests

    def raise_for_status(self):
        if self.status_code >= 400:
            raise requests.HTTPError(str(self.status_code))


ARBOL = {'data': {'objects': [{'objectid': 1, 'objects': [{'objectid': 2}]}]}}


def _pedir(monkeypatch, pasos):
    pasos = list(pasos)
    avisos = []
    monkeypatch.setattr(inv, '_aps', lambda metodo, url, **kw: pasos.pop(0))
    return lambda: inv._arbol_de_autodesk('https://aps/arbol', {}, avisos.append, dormir=lambda s: None), avisos


def test_un_200_sin_cuerpo_se_espera_como_un_202(monkeypatch):
    pedir, avisos = _pedir(monkeypatch, [Resp(200), Resp(202, {'result': 'success'}), Resp(200), Resp(200, ARBOL)])
    assert pedir() == ARBOL['data']['objects']
    assert avisos == [1, 2, 3]


def test_si_nunca_llega_lo_dice_en_castellano_y_no_con_el_error_de_python(monkeypatch):
    pedir, _ = _pedir(monkeypatch, [Resp(200)] * inv.ARBOL_INTENTOS)
    with pytest.raises(Exception) as e:
        pedir()
    assert 'árbol del modelo' in str(e.value) and 'Expecting value' not in str(e.value)
    assert '200, 0 bytes' in str(e.value)


def test_un_202_eterno_tambien_termina_con_su_motivo(monkeypatch):
    pedir, _ = _pedir(monkeypatch, [Resp(202, {'result': 'success'})] * inv.ARBOL_INTENTOS)
    with pytest.raises(Exception) as e:
        pedir()
    assert 'sigue preparando el árbol' in str(e.value)


def test_un_arbol_legible_sin_objetos_sigue_siendo_incompleto(monkeypatch):
    pedir, _ = _pedir(monkeypatch, [Resp(200, {'data': {}})])
    with pytest.raises(IdentityError) as e:
        pedir()
    assert 'INCOMPLETE_APS_HIERARCHY' in str(e.value)


def test_un_error_de_autodesk_no_se_espera(monkeypatch):
    pedir, avisos = _pedir(monkeypatch, [Resp(404)])
    with pytest.raises(requests.HTTPError):
        pedir()
    assert avisos == []


def test_la_extraccion_pide_el_arbol_por_aqui():
    fuente = open(inv.__file__, encoding='utf-8').read()
    cuerpo = fuente[fuente.index('def extract_metadata_task'):]
    assert 'hier_objects = _arbol_de_autodesk(' in cuerpo and 'hier_resp.json()' not in cuerpo
