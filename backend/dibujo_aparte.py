# -*- coding: utf-8 -*-
"""UN PLANO PESADO NO PUEDE TUMBAR EL SERVIDOR (docs/archivos/44).

29-dic-2026: la miniatura de 420 px del plano TP-000807 (12,3 MB en disco) gasta
2.669 MB, porque lleva dentro un escaneo de 18.876 x 35.826 puntos. El servidor
tiene 2 GB: Render lo mataba y se quedaba sin atender hasta 30 s.

DOS CAPAS:
  1. Cada dibujo corre en OTRO PROCESO, con tope de memoria y de tiempo. Si se
     pasa, falla ese dibujo; el servidor sigue. Y al acabar devuelve su memoria.
  2. La hoja que es un escaneo gigante se dibuja con PDFium (mosaicos.HojaConEscaneo),
     que es lo que hace que ese plano SALGA en vez de fallar: 204 MB.

Se lanza como programa (`python dibujo_aparte.py`) y NO con fork: en el proceso
de gunicorn hay hilos y conexiones de Google que un fork dejaria a medias. El
hijo no recibe el entorno del servidor: un PDF de fuera no comparte proceso con
las claves.

El tope de memoria solo existe en Linux (RLIMIT_AS). En una PC con Windows el
dibujo va aparte igual, sin tope.
"""
import json
import os
import subprocess
import sys
import tempfile
import threading

# La memoria del plan de Render. Si se sube de plan, se dice en esa variable.
MEMORIA_SERVIDOR_MB = int(os.environ.get('ALEPHIA_MEMORIA_SERVIDOR_MB') or 2048)
MARGEN_MB = 250          # para lo que el servidor pida mientras se dibuja
DIBUJO_MB = (400, 1500)  # ni menos (no sale ni lo corriente) ni mas
PLAZO_S = 600            # el mas lento medido: 58 s en la laptop, y Render es mas lento
DEL_ENTORNO = ('PATH', 'HOME', 'LANG', 'LC_ALL', 'TMPDIR', 'TEMP', 'TMP', 'SYSTEMROOT', 'LD_LIBRARY_PATH',
               'PYTHONPATH')


class NoSePudo(Exception):
    """Ese PDF no se pudo dibujar. El servidor esta bien."""


# ── EN EL SERVIDOR ───────────────────────────────────────────────────────────

_en_curso = set()
_candado = threading.Lock()
_cerrado = False


def cortar():
    """El proceso se cierra: se corta lo que se este dibujando y no se empieza nada mas.

    Un plano lento tarda minutos en Render, y con un unico proceso nadie atenderia
    mientras tanto. Lo cortado queda sin su copia y lo retoma puesta_al_dia.py.
    """
    global _cerrado
    with _candado:
        _cerrado = True
        for hijo in _en_curso:
            hijo.kill()


def cerrado():
    return _cerrado


def _correr(texto, entorno):
    """(codigo, salida, error) del hijo. Queda apuntado para que `cortar` lo alcance."""
    with _candado:
        if _cerrado:
            raise NoSePudo('el servidor se cierra')
        hijo = subprocess.Popen([sys.executable, os.path.abspath(__file__)], stdin=subprocess.PIPE,
                                stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True,
                                encoding='utf-8', errors='replace', env=entorno)
        _en_curso.add(hijo)
    try:
        salida, error = hijo.communicate(texto, timeout=PLAZO_S)
        return hijo.returncode, salida, error
    except subprocess.TimeoutExpired:
        hijo.kill()
        hijo.communicate()
        raise NoSePudo('tardo mas de %s s' % PLAZO_S)
    finally:
        with _candado:
            _en_curso.discard(hijo)


def _memoria_para_dibujar():
    """Lo que queda libre AHORA, en MB. Un tope fijo o tira planos que caben (el
    ST-004133 pide 1.330) o no protege cuando el servidor esta cargado. Se dibuja
    de uno en uno (RASTER_PDF), asi que basta con descontar este proceso."""
    minimo, maximo = DIBUJO_MB
    try:
        with open('/proc/self/status', encoding='ascii', errors='replace') as f:
            usada = next(int(linea.split()[1]) // 1024 for linea in f if linea.startswith('VmRSS'))
    except (OSError, StopIteration):
        return maximo            # Windows: ahi no hay tope
    return max(minimo, min(maximo, MEMORIA_SERVIDOR_MB - MARGEN_MB - usada))


def _encargar(orden):
    """Lanza el hijo y devuelve su respuesta. `NoSePudo` con el motivo si falla."""
    entorno = {k: os.environ[k] for k in DEL_ENTORNO if k in os.environ}
    orden = dict(orden, memoria_mb=_memoria_para_dibujar())
    try:
        codigo, salida, error = _correr(json.dumps(orden), entorno)
    except OSError as e:
        raise NoSePudo('no se pudo lanzar el dibujo: %s' % str(e)[:120])
    for linea in reversed((salida or '').splitlines()):
        if linea.startswith('RES::'):
            res = json.loads(linea[5:])
            if res.get('error'):
                raise NoSePudo(res['error'])
            return res
    raise NoSePudo('el dibujo se corto (codigo %s): %s' % (codigo, (error or '').strip()[-160:]))


def miniatura(ruta, max_px):
    """La primera pagina de un PDF en disco, como imagen PIL."""
    from PIL import Image
    with tempfile.TemporaryDirectory(prefix='alephia-dibujo-') as carpeta:
        salida = os.path.join(carpeta, 'hoja.png')
        _encargar({'hacer': 'miniatura', 'ruta': ruta, 'max_px': int(max_px), 'salida': salida})
        with Image.open(salida) as imagen:
            return imagen.convert('RGB')


def _entregar(carpeta, teselas, escribir):
    for z, x, y in teselas:
        with open(os.path.join(carpeta, '%d_%d_%d' % (z, x, y)), 'rb') as f:
            escribir(z, x, y, f.read())


def mosaico(ruta, escribir):
    """Como `mosaicos.preparar`: (manifiesto, resumen), y cada tesela por `escribir`."""
    with tempfile.TemporaryDirectory(prefix='alephia-dibujo-') as carpeta:
        res = _encargar({'hacer': 'mosaico', 'ruta': ruta, 'carpeta': carpeta})
        _entregar(carpeta, res['teselas'], escribir)
        return res['manifiesto'], res['resumen']


def teselas(ruta, man, z, pares):
    """[(x, y, bytes)] de un nivel, para las laminas que no se dibujan en el servidor."""
    hechas = []
    with tempfile.TemporaryDirectory(prefix='alephia-dibujo-') as carpeta:
        res = _encargar({'hacer': 'teselas', 'ruta': ruta, 'carpeta': carpeta, 'manifiesto': man,
                         'z': int(z), 'pares': [list(p) for p in pares]})
        _entregar(carpeta, res['teselas'], lambda _z, x, y, datos: hechas.append((x, y, datos)))
    return hechas


# ── EN EL HIJO ───────────────────────────────────────────────────────────────

def _limitarse(memoria_mb):
    try:
        import resource
        tope = int(memoria_mb) * 1024 * 1024
        resource.setrlimit(resource.RLIMIT_AS, (tope, tope))
        os.nice(5)              # atender a la gente va primero
    except ImportError:
        pass                    # Windows


def _pagina_a_png(ruta, max_px, salida):
    """Dos motores, como siempre: PyMuPDF y, si no puede, pypdfium2."""
    import mosaicos
    fallos = []
    try:
        motor = mosaicos._motor()
        doc = motor.open(ruta)
        try:
            if doc.page_count < 1:
                raise ValueError('el PDF no tiene paginas')
            pagina = doc.load_page(0)
            if not mosaicos.lleva_escaneo_gigante(pagina):
                escala = max_px / max(pagina.rect.width, pagina.rect.height, 1)
                pagina.get_pixmap(matrix=motor.Matrix(escala, escala), alpha=False).save(salida)
                return
        finally:
            doc.close()
    except Exception as e:
        fallos.append('pymupdf: %s' % (str(e) or type(e).__name__)[:120])
    try:
        import pypdfium2
        doc = pypdfium2.PdfDocument(ruta)
        try:
            pagina = doc[0]
            escala = max_px / max(pagina.get_width(), pagina.get_height(), 1)
            pagina.render(scale=escala).to_pil().convert('RGB').save(salida)
            return
        finally:
            doc.close()
    except Exception as e:
        fallos.append('pypdfium2: %s' % (str(e) or type(e).__name__)[:120])
    raise NoSePudo(' | '.join(fallos))


def _hacer(orden):
    import mosaicos
    if orden['hacer'] == 'miniatura':
        _pagina_a_png(orden['ruta'], orden['max_px'], orden['salida'])
        return {}
    hechas = []

    def escribir(z, x, y, datos):
        with open(os.path.join(orden['carpeta'], '%d_%d_%d' % (z, x, y)), 'wb') as f:
            f.write(datos)
        hechas.append([z, x, y])

    if orden['hacer'] == 'mosaico':
        man, resumen = mosaicos.preparar(orden['ruta'], escribir)
        return {'manifiesto': man, 'resumen': resumen, 'teselas': hechas}
    man, z, pares = orden['manifiesto'], orden['z'], orden['pares']
    doc = mosaicos._motor().open(orden['ruta'])
    try:
        pagina = doc.load_page(0)
        caja, nivel, t = pagina.rect, man['niveles'][z], mosaicos.TESELA
        if mosaicos.lleva_escaneo_gigante(pagina):
            hoja = mosaicos.HojaConEscaneo(orden['ruta'], caja)
            escala = mosaicos.plan(caja.width, caja.height, niveles=len(man['niveles']))[z]['escala']
            hoja.reservar(escala, min(x for x, _y in pares) * t, min(y for _x, y in pares) * t,
                          min(nivel['ancho'], (max(x for x, _y in pares) + 1) * t),
                          min(nivel['alto'], (max(y for _x, y in pares) + 1) * t))
        else:
            hoja = pagina.get_displaylist()
        for x, y in pares:
            datos = mosaicos.tesela_a_demanda(hoja, man, z, x, y)
            if datos is not None:
                escribir(z, x, y, datos)
    finally:
        doc.close()
    return {'teselas': hechas}


def _principal():
    orden = json.loads(sys.stdin.read())
    _limitarse(orden['memoria_mb'])
    try:
        res = _hacer(orden)
    except MemoryError:
        res = {'error': 'no cabe en %s MB' % orden['memoria_mb']}
    except Exception as e:
        res = {'error': (str(e) or type(e).__name__)[:300]}
    print('RES::' + json.dumps(res), flush=True)


if __name__ == '__main__':
    _principal()
