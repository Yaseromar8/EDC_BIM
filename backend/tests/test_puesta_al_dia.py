"""Los planos que se quedaron sin su copia rapida se retoman solos (docs/archivos/42).

Origen, 29-dic-2026: 66 PDF de 3.043 sin mosaico en el almacen; la lista de espera
vive en la memoria del proceso y se perdia al reciclarse o desplegarse.
"""
import os
import subprocess
import sys
import time

import pytest

import gcs_manager
import mosaicos_almacen
import puesta_al_dia as pad
from routes import documents as doc

RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


class _Blob:
    def __init__(self, cubo, nombre):
        self.cubo, self.name = cubo, nombre

    def exists(self):
        self.cubo.miradas.append(self.name)
        if self.cubo.caido:
            raise OSError('sin red')
        return self.name in self.cubo.objetos

    def reload(self):
        pass

    @property
    def time_created(self):
        t = self.cubo.objetos.get(self.name)
        return None if t is None else type('T', (), {'timestamp': lambda _s, t=t: t})()

    def upload_from_string(self, _datos, content_type=None):
        self.cubo.objetos[self.name] = time.time()

    def delete(self):
        self.cubo.objetos.pop(self.name, None)


class _Cubo:
    def __init__(self):
        self.objetos, self.miradas, self.caido = {}, [], False

    def blob(self, nombre):
        return _Blob(self, nombre)


def urn(n):
    return 'multi-tenant/proyectos/OBRA/%d.pdf' % n


@pytest.fixture
def banco(monkeypatch):
    """Un almacen de mentira y una preparacion que deja su manifiesto. `falla`: urn -> veces que falla."""
    cubo, hechas, falla = _Cubo(), [], {}
    monkeypatch.setattr(gcs_manager, 'get_or_create_thumbnail', lambda u, px=420, *a, **k: (b'x', 'image/jpeg'))
    monkeypatch.setattr(gcs_manager, 'crear_vista_previa', lambda u: None)

    def preparar(u):
        hechas.append(u)
        if falla.get(u, 0) > 0:
            falla[u] -= 1
            return False
        cubo.objetos[mosaicos_almacen.nombre_manifiesto(u)] = time.time()
        return True
    monkeypatch.setattr(mosaicos_almacen, 'preparar', preparar)
    return cubo, hechas, falla


def al_dia(cubo, urns):
    return pad.ponerse_al_dia(cubo, urns, dormir=lambda _s: None)


def test_prepara_solo_los_que_faltan_y_en_orden(banco):
    cubo, hechas, _ = banco
    cubo.objetos[mosaicos_almacen.nombre_manifiesto(urn(2))] = 1
    c = al_dia(cubo, [urn(1), urn(2), urn(3)])
    assert hechas == [urn(1), urn(3)]
    assert (c['mirados'], c['preparados'], c['cortado']) == (3, 2, None)


def test_el_siguiente_arranque_no_repite_nada(banco):
    cubo, hechas, _ = banco
    al_dia(cubo, [urn(1), urn(2)])
    hechas.clear()
    assert al_dia(cubo, [urn(1), urn(2)])['preparados'] == 0
    assert hechas == []


def test_lo_que_se_perdio_a_medias_se_retoma(banco):
    """El caso real: 5 planos subidos, el proceso se va tras el segundo."""
    cubo, hechas, _ = banco
    al_dia(cubo, [urn(1), urn(2)])
    hechas.clear()
    al_dia(cubo, [urn(n) for n in range(1, 6)])
    assert hechas == [urn(3), urn(4), urn(5)]


def test_el_plano_que_tumbo_el_proceso_no_se_repite(banco):
    cubo, hechas, _ = banco
    cubo.objetos[urn(1) + doc._SUFIJO_MARCA] = time.time() - 60
    c = al_dia(cubo, [urn(1), urn(2)])
    assert hechas == [urn(2)] and (c['saltados'], c['preparados']) == (1, 1)


def test_un_corte_de_red_se_reintenta_en_la_misma_vuelta(banco):
    cubo, _hechas, falla = banco
    falla[urn(1)] = 1
    c = al_dia(cubo, [urn(1), urn(2)])
    assert (c['preparados'], c['no_se_pudo']) == (2, 0)
    assert urn(1) + pad.SUFIJO_NO_SE_PUDO not in cubo.objetos


def test_un_pdf_imposible_se_marca_y_no_se_baja_en_cada_arranque(banco):
    cubo, hechas, falla = banco
    falla[urn(1)] = 99
    c = al_dia(cubo, [urn(1), urn(2)])
    assert (c['preparados'], c['no_se_pudo']) == (1, 1)
    hechas.clear()
    assert al_dia(cubo, [urn(1), urn(2)])['saltados'] == 1
    assert hechas == []
    cubo.objetos[urn(1) + pad.SUFIJO_NO_SE_PUDO] = time.time() - doc._MARCA_CADUCA_S - 60
    al_dia(cubo, [urn(1)])
    assert hechas, 'pasada una semana se vuelve a intentar'


def test_un_error_de_un_plano_no_frena_a_los_demas(banco, monkeypatch):
    cubo, hechas, _ = banco
    buena = mosaicos_almacen.preparar

    def con_error(u):
        if u == urn(1):
            raise RuntimeError('roto')
        return buena(u)
    monkeypatch.setattr(mosaicos_almacen, 'preparar', con_error)
    c = al_dia(cubo, [urn(1), urn(2)])
    assert hechas == [urn(2)] and (c['preparados'], c['no_se_pudo'], c['cortado']) == (1, 1, None)


def test_tope_por_arranque_y_los_imposibles_no_lo_gastan(banco, monkeypatch):
    cubo, hechas, _ = banco
    monkeypatch.setattr(pad, 'POR_VUELTA', 2)
    for n in (1, 2, 3):
        cubo.objetos[urn(n) + pad.SUFIJO_NO_SE_PUDO] = time.time()
    c = al_dia(cubo, [urn(n) for n in range(1, 9)])
    assert hechas == [urn(4), urn(5)] and c['cortado'] == 'tope por arranque'


def test_con_el_almacen_caido_no_insiste(banco):
    cubo, hechas, _ = banco
    cubo.caido = True
    c = al_dia(cubo, [urn(n) for n in range(500)])
    assert len(cubo.miradas) == pad.FALLOS_SEGUIDOS_DEL_ALMACEN and hechas == []
    assert c['cortado'].startswith('el almacen no contesta')


def test_si_el_proceso_se_cierra_no_marca_a_nadie_como_imposible(banco, monkeypatch):
    from concurrent.futures import ThreadPoolExecutor
    cubo, _hechas, falla = banco
    falla[urn(1)] = 99
    cola = ThreadPoolExecutor(max_workers=1)
    monkeypatch.setattr(doc, '_COLA_MINIATURAS', cola)
    vueltas = []

    def dormir(_s):
        vueltas.append(1)
        cola.shutdown(wait=False, cancel_futures=True)
    c = pad.ponerse_al_dia(cubo, [urn(1), urn(2)], dormir=dormir)
    assert c['cortado'] == 'el proceso se cierra'
    assert not [o for o in cubo.objetos if o.endswith(pad.SUFIJO_NO_SE_PUDO)]


def test_la_consulta_pide_lo_vigente_y_lo_que_cabe(monkeypatch):
    import contextlib
    import db
    visto = {}

    class _Cur:
        def execute(self, sql, params):
            visto['sql'], visto['params'] = ' '.join(sql.split()), params

        def fetchall(self):
            return [('b.pdf',), ('a.pdf',), ('b.pdf',)]

    @contextlib.contextmanager
    def conexion():
        yield type('C', (), {'cursor': lambda _s: _Cur()})()
    monkeypatch.setattr(db, 'get_db_connection', conexion)
    assert pad.pdf_vigentes() == ['b.pdf', 'a.pdf']
    assert 'is_deleted = FALSE' in visto['sql'] and 'DESC' in visto['sql']
    assert visto['params'][-1] == mosaicos_almacen.MAX_ORIGEN


def test_solo_arranca_sirviendo_de_verdad(monkeypatch):
    monkeypatch.setattr(pad, '_una_vuelta', lambda: None)
    monkeypatch.setenv('GCS_BUCKET_NAME', 'cubo-de-prueba')
    monkeypatch.delitem(sys.modules, 'gunicorn.arbiter', raising=False)
    assert pad.arrancar() is None, 'ni en pruebas ni en guiones'
    monkeypatch.setitem(sys.modules, 'gunicorn.arbiter', object())
    hilo = pad.arrancar()
    assert hilo is not None and hilo.daemon, 'no retiene al proceso al reciclarse'
    monkeypatch.setenv('ALEPHIA_SIN_PUESTA_AL_DIA', '1')
    assert pad.arrancar() is None


def test_al_cerrarse_el_proceso_no_se_queda_terminando_la_lista():
    """Con 20 trabajos de 1 s en la cola REAL, el proceso sale con el que esta en curso, no con los 20."""
    guion = ("import sys, time; sys.path.insert(0, %r)\n"
             "from routes import documents as d\n"
             "for _ in range(20): d._COLA_MINIATURAS.submit(time.sleep, 1)\n"
             "print('LISTO', time.time(), flush=True)\n") % RAIZ
    r = subprocess.run([sys.executable, '-c', guion], capture_output=True, text=True, timeout=120,
                       cwd=RAIZ, env={**os.environ, 'GCS_BUCKET_NAME': 'cubo-de-prueba'})
    fin = time.time()
    marca = [l for l in r.stdout.splitlines() if l.startswith('LISTO')]
    assert marca, r.stderr[-800:]
    assert fin - float(marca[0].split()[1]) < 8


# ── con el dibujo en otro proceso (docs/archivos/44) ────────────────────────

def test_el_plano_cortado_al_cerrarse_no_se_marca_como_imposible(banco, monkeypatch):
    """El servidor se recicla a mitad de un plano sano: que siga pendiente, no una semana sin copia."""
    import dibujo_aparte
    cubo, hechas, falla = banco
    monkeypatch.setattr(dibujo_aparte, '_cerrado', False)
    real = mosaicos_almacen.preparar

    def se_cierra_en_el_segundo(u):
        if u == urn(2):
            hechas.append(u)
            dibujo_aparte.cortar()
            return False
        return real(u)
    monkeypatch.setattr(mosaicos_almacen, 'preparar', se_cierra_en_el_segundo)
    cuenta = pad.ponerse_al_dia(cubo, [urn(1), urn(2), urn(3)], dormir=lambda s: None)
    assert cuenta['cortado'] == 'el proceso se cierra' and cuenta['preparados'] == 1
    assert hechas == [urn(1), urn(2)], 'no se empieza otro'
    assert not [n for n in cubo.objetos if n.endswith((pad.SUFIJO_NO_SE_PUDO, '__preparando'))]


def test_al_cerrarse_no_se_baja_el_pdf_para_los_pasos_que_quedan(banco, monkeypatch):
    import dibujo_aparte
    cubo, hechas, falla = banco
    monkeypatch.setattr(dibujo_aparte, '_cerrado', True)
    previas = []
    monkeypatch.setattr(gcs_manager, 'crear_vista_previa', previas.append)
    assert doc._preparar_un_pdf(cubo, urn(1)) == 'sin_mosaico'
    assert not previas and not hechas


def test_al_salir_se_sueltan_los_que_esperan_y_se_corta_el_que_se_dibuja(monkeypatch):
    import dibujo_aparte
    llamadas = []
    monkeypatch.setattr(dibujo_aparte, 'cortar', lambda: llamadas.append('cortar'))

    class Cola:
        def shutdown(self, wait, cancel_futures):
            llamadas.append(('soltar', wait, cancel_futures))
    monkeypatch.setattr(doc, '_COLA_MINIATURAS', Cola())
    doc._soltar_lo_que_espera()
    assert llamadas == [('soltar', False, True), 'cortar']


def test_un_error_del_programa_no_marca_planos_sanos(banco, monkeypatch):
    cubo, hechas, falla = banco

    def roto(b, u):
        raise AttributeError('algo del codigo')
    monkeypatch.setattr(doc, '_preparar_un_pdf', roto)
    cuenta = pad.ponerse_al_dia(cubo, [urn(1), urn(2)], dormir=lambda s: None)
    assert cuenta['no_se_pudo'] == 2 and cuenta['preparados'] == 0
    assert not [n for n in cubo.objetos if n.endswith(pad.SUFIJO_NO_SE_PUDO)]
