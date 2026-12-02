"""RVT de más de 2 GB hacia Autodesk: las URL firmadas se piden en tandas de 25 (2-dic-2026, routes/docs_cad.py).

Autodesk firma como mucho 25 trozos por petición; con trozos de 90 MB eso eran 2 GB. Los RVT de arquitectura del
hospital pesan hasta 3,1 GB. Lo que no puede pasar: pedir más de 25 de golpe, mezclar subidas (otra uploadKey), saltarse
o repetir un trozo, o cerrar la subida con otra clave.
"""
import io
from urllib.parse import parse_qs, urlparse

import routes.docs_cad as dc


class Resp:
    def __init__(self, ok=True, datos=None, status=200):
        self.ok, self._d, self.status_code, self.text = ok, datos or {}, status, ''

    def json(self):
        return self._d


def _simular(monkeypatch, partes_totales):
    pedidas, subidas, cierres = [], [], []

    def get(url, headers=None, timeout=None):
        q = parse_qs(urlparse(url).query)
        primera, cuantas = int(q['firstPart'][0]), int(q['parts'][0])
        pedidas.append((primera, cuantas, q.get('uploadKey', [None])[0]))
        assert cuantas <= 25
        return Resp(datos={'uploadKey': 'K1', 'urls': ['u%d' % i for i in range(primera, primera + cuantas)]})

    def put(url, data=None, timeout=None):
        subidas.append((url, len(data) if hasattr(data, '__len__') else None))
        return Resp()

    def post(url, headers=None, json=None, timeout=None):
        cierres.append(json)
        return Resp(datos={'objectId': 'urn:adsk.objects:os.object:b/o'})

    monkeypatch.setattr(dc.requests, 'get', get)
    monkeypatch.setattr(dc.requests, 'put', put)
    monkeypatch.setattr(dc.requests, 'post', post)
    monkeypatch.setattr(dc, 'PART_SIZE', 10)                 # trozos de 10 bytes: mismo cálculo, sin 3 GB en memoria
    datos = io.BytesIO(b'x' * (10 * partes_totales - 3))     # el último trozo, más corto
    return datos, pedidas, subidas, cierres


def test_mas_de_25_trozos_se_piden_en_tandas_de_la_misma_subida(monkeypatch):
    datos, pedidas, subidas, cierres = _simular(monkeypatch, 35)      # 3,1 GB a 90 MB = 35 trozos
    avance = []
    objeto, error = dc._upload_to_oss('t', 'b', 'o', datos, size=10 * 35 - 3, avisar=lambda h, t: avance.append(h))
    assert error is None and objeto == 'urn:adsk.objects:os.object:b/o'
    assert pedidas == [(1, 25, None), (26, 10, 'K1')]
    assert [u for u, _ in subidas] == ['u%d' % i for i in range(1, 36)]
    assert [n for _, n in subidas][-1] == 7 and all(n == 10 for _, n in subidas[:-1])
    assert cierres == [{'uploadKey': 'K1'}] and avance[-1] == 35


def test_hasta_25_trozos_una_sola_tanda_como_antes(monkeypatch):
    datos, pedidas, subidas, _ = _simular(monkeypatch, 25)
    assert dc._upload_to_oss('t', 'b', 'o', datos, size=247)[1] is None
    assert pedidas == [(1, 25, None)] and len(subidas) == 25


def test_bytes_en_memoria_tambien_por_tandas(monkeypatch):
    _, pedidas, subidas, _ = _simular(monkeypatch, 30)
    assert dc._upload_to_oss('t', 'b', 'o', b'y' * 297)[1] is None
    assert pedidas == [(1, 25, None), (26, 5, 'K1')] and len(subidas) == 30
