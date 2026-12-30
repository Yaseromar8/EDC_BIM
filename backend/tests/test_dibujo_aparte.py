# -*- coding: utf-8 -*-
"""Un plano pesado no puede tumbar el servidor (docs/archivos/44, 29-dic-2026).

El caso real: TP-000807, 12,3 MB, con un escaneo de 676 megapixeles dentro. Aqui
se fabrica uno del mismo tipo (1 bit por punto, enorme) para no depender de el.
"""
import io
import json
import os
import subprocess
import sys
import threading
import time

import pytest

fitz = pytest.importorskip('pymupdf')
Image = pytest.importorskip('PIL.Image')

import dibujo_aparte
import mosaicos
import mosaicos_almacen as alm

LADO = 9000         # 81 megapixeles: por encima del umbral


def _pdf(ruta, lado=None, veces=1):
    """Hoja A1 con lineas; con `lado`, ademas un escaneo de ese lado."""
    from PIL import ImageDraw
    doc = fitz.open()
    p = doc.new_page(width=2384, height=1684)
    p.draw_rect(fitz.Rect(20, 20, 2364, 1664), width=4)
    # Lineas y no letras: sin la fuente dentro del PDF cada motor pone la suya.
    for i in range(12):
        p.draw_line((100 + i * 90, 1500), (140 + i * 90, 1610), width=3)
        p.draw_rect(fitz.Rect(1700 + (i % 4) * 150, 60 + (i // 4) * 400, 1800 + (i % 4) * 150, 300 + (i // 4) * 400), width=2)
    for n in range(veces if lado else 0):
        im = Image.new('1', (lado + n, lado), 1)
        d = ImageDraw.Draw(im)
        for i in range(0, lado, lado // 18):
            d.rectangle((0, i, lado, i + lado // 90), fill=0)
        b = io.BytesIO()
        im.save(b, 'PNG')
        p.insert_image(fitz.Rect(400 + n * 1200 // veces, 200, 400 + (n + 1) * 1200 // veces, 1400), keep_proportion=False, stream=b.getvalue())
    doc.save(str(ruta))
    doc.close()
    return str(ruta)


@pytest.fixture(scope='module')
def planos(tmp_path_factory):
    c = tmp_path_factory.mktemp('planos')
    return {'normal': _pdf(c / 'normal.pdf'), 'gigante': _pdf(c / 'gigante.pdf', LADO),
            'varias': _pdf(c / 'varias.pdf', 5000, 4)}


@pytest.fixture
def aqui_no_se_dibuja(monkeypatch):
    """Si alguien dibuja en ESTE proceso, la prueba cae."""
    def prohibido(*a, **k):
        raise AssertionError('se dibujo en el proceso del servidor')
    monkeypatch.setattr(mosaicos, 'preparar', prohibido)
    monkeypatch.setattr(mosaicos, 'una_tesela', prohibido)
    monkeypatch.setattr(fitz.Page, 'get_pixmap', prohibido)


def _dif(a, b):
    from PIL import ImageChops, ImageStat
    return ImageStat.Stat(ImageChops.difference(a.convert('L'), b.convert('L'))).mean[0]


# ── 1 · fuera del proceso del servidor ──────────────────────────────────────

@pytest.mark.parametrize('cual', ['normal', 'gigante'])
def test_miniatura_y_mosaico_se_dibujan_en_otro_proceso(planos, aqui_no_se_dibuja, cual):
    import gcs_manager
    im = gcs_manager._rasterizar_pdf_de_fichero(planos[cual], 420)
    assert im is not None and im.size == (420, 297)
    assert im.convert('L').getextrema()[0] < 90, 'salio en blanco'
    hechas = {}
    man, resumen = dibujo_aparte.mosaico(planos[cual], lambda z, x, y, d: hechas.__setitem__((z, x, y), d))
    assert resumen['teselas'] == len(hechas) == sum(n['columnas'] * n['filas'] for n in man['niveles'] if n['z'] in man['preparados'])
    assert Image.open(io.BytesIO(hechas[(0, 0, 0)])).size == (512, 512)


def test_el_hijo_no_recibe_las_claves_del_servidor(planos, monkeypatch):
    monkeypatch.setenv('DB_PASSWORD', 'no-debe-salir')
    visto = {}
    real = subprocess.Popen
    monkeypatch.setattr(dibujo_aparte.subprocess, 'Popen', lambda *a, **k: visto.update(k) or real(*a, **k))
    dibujo_aparte.miniatura(planos['normal'], 100)
    assert 'DB_PASSWORD' not in visto['env'] and set(visto['env']) <= set(dibujo_aparte.DEL_ENTORNO)


# ── 2 · si falla, falla solo ese plano ──────────────────────────────────────

def test_un_pdf_roto_dice_el_motivo_y_el_servidor_sigue(tmp_path):
    import gcs_manager
    roto = tmp_path / 'roto.pdf'
    roto.write_bytes(b'%PDF-1.4 cortado')
    assert gcs_manager._rasterizar_pdf_de_fichero(str(roto), 420) is None
    assert 'pymupdf' in gcs_manager.ULTIMO_ERROR_RASTER and 'pypdfium2' in gcs_manager.ULTIMO_ERROR_RASTER


def test_el_que_tarda_demasiado_se_corta(planos, monkeypatch):
    monkeypatch.setattr(dibujo_aparte, 'PLAZO_S', 0.01)
    with pytest.raises(dibujo_aparte.NoSePudo, match='tardo mas'):
        dibujo_aparte.miniatura(planos['normal'], 420)


def test_si_el_hijo_muere_de_golpe_es_un_fallo_y_no_una_caida(planos, monkeypatch):
    monkeypatch.setattr(dibujo_aparte, '_correr', lambda *a: (-9, '', ''))
    with pytest.raises(dibujo_aparte.NoSePudo, match='se corto'):
        dibujo_aparte.mosaico(planos['normal'], lambda *a: None)


def test_al_cerrarse_el_servidor_se_corta_el_dibujo_y_no_empieza_otro(planos, monkeypatch, tmp_path):
    """Un plano lento son minutos en Render: con un unico proceso, minutos sin nadie atendiendo."""
    lento = tmp_path / 'lento.py'
    lento.write_text('import sys, time; sys.stdin.read(); time.sleep(60)')
    monkeypatch.setattr(dibujo_aparte, '_cerrado', False)
    monkeypatch.setattr(dibujo_aparte, '__file__', str(lento))
    fallos = []

    def dibuja():
        try:
            dibujo_aparte.miniatura(planos['normal'], 420)
        except dibujo_aparte.NoSePudo as e:
            fallos.append(str(e))
    hilo = threading.Thread(target=dibuja)
    hilo.start()
    tope = time.time() + 10
    while not dibujo_aparte._en_curso and time.time() < tope:
        time.sleep(0.02)
    assert dibujo_aparte._en_curso, 'no llego a empezar'
    t0 = time.time()
    dibujo_aparte.cortar()
    hilo.join(10)
    assert not hilo.is_alive() and time.time() - t0 < 5 and 'se corto' in fallos[0]
    assert not dibujo_aparte._en_curso
    with pytest.raises(dibujo_aparte.NoSePudo, match='se cierra'):
        dibujo_aparte.miniatura(planos['normal'], 420)


@pytest.mark.skipif(sys.platform == 'win32', reason='el tope de memoria solo existe en Linux')
def test_el_que_no_cabe_en_su_tope_falla_el_solo(planos, monkeypatch):
    monkeypatch.setattr(dibujo_aparte, '_memoria_para_dibujar', lambda: 20)
    with pytest.raises(dibujo_aparte.NoSePudo):
        dibujo_aparte.miniatura(planos['gigante'], 420)


@pytest.mark.skipif(sys.platform == 'win32', reason='el tope de memoria solo existe en Linux')
def test_el_hijo_se_pone_el_tope_que_se_le_pide(planos):
    codigo = ('import dibujo_aparte, resource; dibujo_aparte._limitarse(700); '
              'print(resource.getrlimit(resource.RLIMIT_AS)[0])')
    r = subprocess.run([sys.executable, '-c', codigo], capture_output=True, text=True,
                       cwd=os.path.dirname(os.path.abspath(dibujo_aparte.__file__)))
    assert int(r.stdout) == 700 * 1024 * 1024


@pytest.mark.parametrize('usada, tope', [(100, 1500), (300, 1498), (700, 1098), (1700, 400)])
def test_el_tope_es_lo_que_el_servidor_tiene_libre(monkeypatch, usada, tope):
    import builtins
    real = builtins.open
    monkeypatch.setattr(dibujo_aparte, 'MEMORIA_SERVIDOR_MB', 2048)
    monkeypatch.setattr(builtins, 'open', lambda r, *a, **k: io.StringIO('Name:\tx\nVmRSS:\t%d kB\n' % (usada * 1024))
                        if r == '/proc/self/status' else real(r, *a, **k))
    assert dibujo_aparte._memoria_para_dibujar() == tope


# ── 3 · la hoja con el escaneo gigante ──────────────────────────────────────

def test_solo_la_del_escaneo_gigante_cambia_de_motor(planos):
    for cual, espera in (('normal', False), ('gigante', True)):
        doc = fitz.open(planos[cual])
        assert mosaicos.lleva_escaneo_gigante(doc.load_page(0)) is espera
        assert mosaicos.conviene_aparte(doc.load_page(0)) is espera
        doc.close()


def test_la_de_muchas_imagenes_sigue_con_mupdf_pero_aparte():
    """El ST-004133: 73 imagenes. PDFium las guarda todas a la vez y gasta MAS."""
    class Hoja:
        def get_images(self, full):
            return [(i, 0, 47183, 703) for i in range(58)] + [(99, 0, 9750, 9750)]
    assert mosaicos.lleva_escaneo_gigante(Hoja()) is False
    assert mosaicos.conviene_aparte(Hoja()) is True


def test_sus_teselas_encajan_en_su_sitio(planos):
    """Cada tesela, frente al dibujo exacto (el de MuPDF a 6000 px, reducido):
    moviendola un punto a cualquier lado tiene que parecerse MENOS, no mas."""
    doc = fitz.open(planos['gigante'])
    pagina = doc.load_page(0)
    grande = 6000 / pagina.rect.width
    pix = pagina.get_pixmap(matrix=fitz.Matrix(grande, grande), alpha=False)
    exacto = Image.frombytes('RGB', (pix.width, pix.height), pix.samples)
    hoja = mosaicos.HojaConEscaneo(planos['gigante'], pagina.rect)
    for z in (0, 1):
        nivel = mosaicos.plan(pagina.rect.width, pagina.rect.height)[z]
        referencia = exacto.resize((nivel['ancho'], nivel['alto']), Image.BOX)
        for col in range(nivel['columnas']):
            for fila in range(nivel['filas']):
                t = Image.open(io.BytesIO(mosaicos.una_tesela(hoja, nivel, col, fila)))
                x, y = col * 512, fila * 512
                assert t.size == (min(512, nivel['ancho'] - x), min(512, nivel['alto'] - y))

                def dif(dx, dy):
                    m = 4
                    trozo = referencia.crop((x + m, y + m, x + t.width - m, y + t.height - m))
                    return _dif(trozo, t.crop((m + dx, m + dy, t.width - m + dx, t.height - m + dy)))
                quieta = dif(0, 0)
                for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1), (0, 2), (0, -2)):
                    assert quieta <= dif(dx, dy) + 0.2, (z, col, fila, dx, dy, quieta)
    doc.close()


def test_un_trozo_dibujado_solo_es_igual_que_recortado_de_la_hoja_entera(planos):
    doc = fitz.open(planos['gigante'])
    caja = doc.load_page(0).rect
    nivel = mosaicos.plan(caja.width, caja.height)[1]
    entera = mosaicos.HojaConEscaneo(planos['gigante'], caja)
    entera.reservar(nivel['escala'], 0, 0, nivel['ancho'], nivel['alto'])
    for x, y in ((0, 0), (2, 1), (nivel['columnas'] - 1, nivel['filas'] - 1)):
        zona = (x * 512, y * 512, min(nivel['ancho'], (x + 1) * 512), min(nivel['alto'], (y + 1) * 512))
        sola = entera._dibujar(nivel['escala'], *zona)
        assert sola.size == (zona[2] - zona[0], zona[3] - zona[1])
        assert _dif(sola, entera._zona[3].crop(zona)) < 1.5
    doc.close()


# ── 4 · a demanda ───────────────────────────────────────────────────────────

class _Cubo:
    def __init__(self):
        self.objetos = {}

    def blob(self, nombre):
        return type('B', (), {'name': nombre, 'exists': lambda s: False})()

    def list_blobs(self, prefix=''):
        return []


@pytest.mark.parametrize('cual', ['normal', 'gigante', 'varias'])
def test_a_demanda_la_pesada_va_aparte_y_la_normal_como_siempre(planos, monkeypatch, cual):
    subidas, aparte = [], []
    real = dibujo_aparte.teselas
    monkeypatch.setattr(alm, '_bucket', lambda: _Cubo())
    monkeypatch.setattr(alm, '_subir', lambda b, nombre, datos, *a: subidas.append((nombre, datos)))
    monkeypatch.setattr(alm.dibujo_aparte, 'teselas', lambda *a: aparte.append(1) or real(*a))
    laminas = alm._Laminas()
    monkeypatch.setattr(laminas, '_ruta_pdf', lambda b, blob: planos[cual])
    monkeypatch.setattr(alm, '_LAMINAS', laminas)
    doc = fitz.open(planos[cual])
    man = mosaicos.manifiesto(doc.load_page(0), 4, preparados=[0, 1, 2])
    doc.close()
    assert sorted(alm.asegurar_teselas('obra/%s.pdf' % cual, man, 3, [(3, 3), (4, 3)])) == [(3, 3), (4, 3)]
    assert len(subidas) == 2 and all(Image.open(io.BytesIO(d)).size == (512, 512) for _n, d in subidas)
    assert bool(aparte) is (cual != 'normal')
    # el mosaico ya hecho (manifiesto sin nada especial) tambien se protege: se mira la hoja
    assert json.dumps(man).count('aparte') == 0


# ── 5 · el que no sale no se repite cada vez que alguien entra ──────────────

def test_la_miniatura_que_no_sale_no_se_reintenta_en_una_hora(monkeypatch):
    import gcs_manager
    import routes.documents as doc
    intentos, reloj, sale = [], [1000000.0], [False]

    class Cola:
        def submit(self, f, *a):
            f(*a)
    monkeypatch.setattr(doc, '_COLA_MINIATURAS', Cola())
    monkeypatch.setattr(doc, '_MINIATURA_NO_SALIO', {})
    monkeypatch.setattr(doc.time, 'time', lambda: reloj[0])
    monkeypatch.setattr(gcs_manager, 'get_or_create_thumbnail',
                        lambda u, px: intentos.append(u) or ((b'jpg', 'image/jpeg') if sale[0] else (None, None)))
    assert [doc._encolar_miniaturas(['a.pdf']) for _ in range(5)] == [1, 0, 0, 0, 0]
    assert intentos == ['a.pdf'], 'cinco entradas en la carpeta eran cinco descargas y cinco dibujos'
    assert doc._encolar_miniaturas(['b.pdf']) == 1, 'a los demas no les afecta'
    reloj[0] += 3601
    sale[0] = True
    assert doc._encolar_miniaturas(['a.pdf']) == 1
    assert doc._encolar_miniaturas(['a.pdf']) == 1, 'la que ya sale no queda castigada'
