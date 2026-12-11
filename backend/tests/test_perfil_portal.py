# -*- coding: utf-8 -*-
"""El perfil 'portal' sirve TODO lo que el portal usa, y nada del visor.

POR QUE EXISTE EL PERFIL
------------------------
El portal documental es lo que se ofrece a una entidad, y su perimetro auditable
no puede ser el de la plataforma entera. Medido: el portal y el visor solo
comparten /api/docs, /api/auth y /api/projects; todo lo demas del visor (civil,
inventario, 4D, comparador, IA) es superficie que una entidad pagaria en riesgo
sin usarla. Con DEPLOY_PROFILE=portal esos planos no se registran.

LAS DOS MITADES DE LA PROMESA
-----------------------------
1. COMPLETO: cada llamada que frontend-docs hace tiene su ruta en el perfil.
   Se mide contra el CODIGO del portal, no contra una lista escrita a mano --
   una lista a mano envejece, y este mismo dia se pago ese error dos veces.
2. RECORTADO: las familias del visor NO estan. Si vuelven a aparecer, el
   perimetro crecio sin que nadie lo decidiera.

El perfil se arranca en un SUBPROCESO: importar server.py dos veces con entornos
distintos en el mismo proceso deja estado a medias y miente.
"""
import io
import json
import os
import re
import subprocess
import sys

import pytest

BACKEND = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAIZ = os.path.dirname(BACKEND)
PORTAL_SRC = os.path.join(RAIZ, 'frontend-docs', 'src')

# Familias que el perfil portal NO debe servir. Si una ruta de estas aparece,
# el recorte dejo de recortar.
# La lista ANTERIOR era demasiado estrecha: decia '/api/inventory/extract' en vez
# de '/api/inventory', y por eso no vio que el perfil portal seguia sirviendo el
# inventario entero. Lo encontro el simulacro de primera entidad probando el
# perimetro de verdad. Una lista de prohibiciones mal recortada es peor que no
# tenerla: da por vigilado lo que no lo esta.
DEL_VISOR = ('/api/lob', '/api/compare', '/api/inventory', '/api/geo',
             '/api/link', '/api/dashboards', '/api/planilla', '/api/civil',
             '/api/rfis', '/api/redlines', '/api/presupuesto', '/api/schedule',
             '/api/build', '/api/hubs', '/api/images/proxy', '/api/preguntar')


def _rutas_del_perfil_portal():
    """Arranca el perfil en un subproceso y devuelve sus rutas."""
    codigo = (
        "import sys, json\n"
        "sys.path.insert(0, %r)\n"
        "import server\n"
        "print('RUTAS::' + json.dumps(sorted(str(r) for r in server.app.url_map.iter_rules())))\n"
    ) % BACKEND
    entorno = dict(os.environ)
    entorno['DEPLOY_PROFILE'] = 'portal'
    entorno.setdefault('APP_SECRET', 'x' * 32)
    r = subprocess.run([sys.executable, '-c', codigo], capture_output=True,
                       text=True, encoding='utf-8', errors='ignore',
                       cwd=BACKEND, env=entorno, timeout=300)
    for linea in (r.stdout or '').splitlines():
        if linea.startswith('RUTAS::'):
            return json.loads(linea[len('RUTAS::'):])
    raise AssertionError('el perfil portal no arranco:\n' + (r.stderr or '')[-1500:])


def _llamadas_del_portal():
    """Los prefijos /api/... literales que el codigo del portal construye."""
    llamadas = set()
    for raiz, _dirs, ficheros in os.walk(PORTAL_SRC):
        if 'node_modules' in raiz:
            continue
        for f in ficheros:
            if not f.endswith(('.jsx', '.js')):
                continue
            src = io.open(os.path.join(raiz, f), encoding='utf-8', errors='ignore').read()
            # SIN COMENTARIOS: una ruta mencionada en un comentario no es una
            # llamada. Ya dio un falso positivo real (/api/lo-que-sea-que-no-
            # existe, citado en un comentario de capacidades.js) y es la misma
            # debilidad que hubo que corregir en test_gap07_cliente_offline.
            src = chr(10).join(
                (l.split('//')[0] if '//' in l and 'http' not in l else l)
                for l in src.splitlines()
                if not l.strip().startswith(('*', '/*')))
            # hasta la primera interpolacion o cierre: el prefijo literal
            for m in re.finditer(r'/api/[A-Za-z0-9_/-]*', src):
                llamadas.add(m.group(0).rstrip('/'))
    return {c for c in llamadas if len(c) > len('/api/')}


@pytest.fixture(scope='module')
def rutas_portal():
    return _rutas_del_perfil_portal()


# Llamadas del portal que el perfil portal NO sirve A PROPOSITO. Una a una,
# con su motivo: sin motivo escrito esto seria una lista de tapaderas.
FUERA_DEL_PERFIL = {
    # El boton «publicar al visor». Publica un modelo del ECD al visor de
    # Autodesk -- pero en un despliegue solo-portal NO HAY visor al que
    # publicar: esa capacidad pertenece al producto visor. El boton respondera
    # 404 y su manejador de error lo dice; cuando una entidad contrate tambien
    # el visor, se despliega el perfil completo y el boton vuelve.
    '/api/modelos/publicar-desde-ecd',
}


def test_el_portal_no_pierde_ninguna_llamada(rutas_portal):
    texto_rutas = '\n'.join(rutas_portal)
    sin_servir = []
    for llamada in sorted(_llamadas_del_portal() - FUERA_DEL_PERFIL):
        # la llamada es un prefijo literal: basta con que alguna ruta lo lleve
        if llamada not in texto_rutas:
            sin_servir.append(llamada)
    assert not sin_servir, (
        'el portal llama a rutas que el perfil portal NO sirve -- desplegarlo '
        'asi romperia esas pantallas:\n  ' + '\n  '.join(sin_servir))


# Rutas del visor declaradas DIRECTAMENTE sobre la aplicacion (no en un
# blueprint): se registran pase lo que pase, asi que en el url_map aparecen
# siempre. A esas NO las puede juzgar la prueba del mapa -- las corta un
# before_request y por tanto solo se ven pidiendo. Las cubre, por
# comportamiento, test_las_rutas_del_visor_declaradas_sobre_la_app_no_se_sirven.
EN_EL_MAPA_PERO_CORTADAS = ('/api/inventory', '/api/civil/base-axis', '/api/build',
                            '/api/hubs', '/api/images/proxy', '/api/documents/link')


def test_el_perfil_portal_no_arrastra_al_visor(rutas_portal):
    de_mas = sorted({r for r in rutas_portal
                     if any(r.startswith(p) for p in DEL_VISOR)
                     and not any(r.startswith(c) for c in EN_EL_MAPA_PERO_CORTADAS)})
    assert not de_mas, (
        'el perfil portal sirve rutas del visor; el perimetro crecio sin que '
        'nadie lo decidiera:\n  ' + '\n  '.join(de_mas))


def test_el_recorte_es_real(rutas_portal):
    """Mas que un numero: si el recorte deja de recortar, esto lo dice.

    EL TECHO SE HA SUBIDO DOS VECES, Y CON MOTIVO LAS DOS. De 220 a 260 cuando
    la Fase III le anadio al portal cuatro herramientas del producto documental
    --submittals, planos, protocolos e issues/punch--, unas 40 rutas. De 260 a
    285 el 27-ago-2026: NG-03 anadio la familia `/api/cuaderno` entera (parte
    diario, asientos, instrucciones, ubicacion y clima -- 15 rutas), que es
    producto documental de obra, no visor. El portal ES el CDE: que crezca por
    ahi es exactamente lo que la fase persigue. De 285 a 286 el 20-sep-2026:
    UNA ruta, `/api/docs/mosaico`, las teselas del lector de laminas del propio
    portal (docs/archivos/15); manifiesto y teselas van por la misma a
    proposito, para no abrir dos.
    De 286 a 289 el 15-oct-2026: TRES rutas, una sola familia
    `/api/docs/sustento` (listar, crear y retirar un vinculo de sustento de
    metrados: la zona de un plano que sustenta un item de partida; estandar
    LDA, capa 3, docs/ux/ESTANDAR_LDA.md). Es producto documental del propio
    lector del portal, con guardia de obra y de carpeta en cada una.
    De 289 a 293 el 15-oct-2026: CUATRO rutas, una familia `/api/docs/grupos`
    (grupos de documentos: listar/crear, borrar, documentos del grupo y un
    documento del grupo). Los documentos viven en sus carpetas y el grupo solo
    apunta; cada ruta guarda obra, dueño y permiso de carpeta.

    Lo que este guardia protege NO es el numero: es que el portal no vuelva a
    arrastrar el visor, el 4D o la IA. Eso lo vigila
    `test_el_perfil_portal_no_arrastra_al_visor`, que mira POR FAMILIA y no por
    cuenta. Este se queda como alarma gruesa: si un dia salta, la pregunta no es
    «subimos el techo» sino «que se colo».
    """
    # El puente temporal Docs→ACC añade exactamente estas cuatro capacidades
    # documentales. No se eleva el presupuesto histórico de las demás rutas:
    # si entra una quinta ruta ACC o crece cualquier otra familia, esta alarma
    # vuelve a fallar y exige revisar el perímetro explícitamente.
    puente_acc = {
        '/api/docs/cad/acc-link',
        '/api/docs/cad/acc-browse',
        '/api/docs/cad/acc-bridge/folder',
        '/api/docs/cad/acc-bridge/retry',
    }
    rutas_acc = {r for r in rutas_portal if r.startswith('/api/docs/cad/acc-')}
    assert rutas_acc == puente_acc, (
        'el perímetro ACC cambió sin revisión: %s' % sorted(rutas_acc ^ puente_acc))
    # Revisión CAD de Docs, separada del puente ACC. Son 9 endpoints (GET/POST
    # y PATCH/DELETE comparten dos paths), todos acotados al plano y su obra.
    revision_cad = {
        '/api/docs/cad/reviews',
        '/api/docs/cad/reviews/<mark_id>',
        '/api/docs/cad/reviews/<mark_id>/publish',
        '/api/docs/cad/reviews/<mark_id>/attachments',
        '/api/docs/cad/reviews/<mark_id>/attachments/<attachment_id>',
        '/api/docs/cad/reviews/<mark_id>/photos',
        '/api/docs/cad/reviews/<mark_id>/photos/<attachment_id>',
    }
    rutas_revision = {r for r in rutas_portal if r.startswith('/api/docs/cad/reviews')}
    assert rutas_revision == revision_cad, (
        'el perímetro de revisión CAD cambió sin revisión: %s' %
        sorted(rutas_revision ^ revision_cad))
    # 293 -> 295 (16-oct-2026): PATCH /api/pdf/markups/<id> (citas, fotos y sello de una marca)
    # y GET /api/pdf/citado-en (que marcas citan un documento). Las dos con guardia de recurso.
    # 295 -> 297: POST /api/pdf/markups/<id>/llevar (marca a la versión vigente) y GET /api/pdf/citas-de
    # (aviso al suprimir lo citado).
    # 297 -> 300 (20-oct-2026): GET y POST /api/pdf/markups/<id>/observacion (levantar y leer la
    # observación de documento de una marca, migración 37) y POST /api/issues/<id>/comentar (comentario
    # que solo se añade). Producto documental del lector, con guardia de recurso las tres.
    # 300 -> 302 (30-oct-2026): DOS rutas, una familia `/api/docs/tableros` (listar/crear, y abrir/guardar/
    # renombrar/archivar un tablero): la pizarra de la obra en Docs, como los Tableros de ACC (docs/visor/57).
    # Producto documental del portal, con guardia de obra y de recurso (perimetro_de_obra: 'tableros').
    # 302 -> 303 (31-oct-2026): UNA ruta de la misma familia, `/api/docs/tableros/<tid>/miembros` (listar, invitar o
    # cambiar el rol, quitar o salir): los miembros de un tablero, como «Miembros del panel» de ACC (docs/visor/66,
    # migración 44). Pasa por la misma guardia del tablero (obra, recurso y, si es solo de invitados, miembro).
    # 303 -> 304 (31-oct-2026): UNA ruta de la misma familia, `POST /api/docs/tableros/<tid>/graficas`: View deja en un
    # tablero una gráfica que él calculó (docs/visor/68). Solo valida la forma de la gráfica; NO lee el inventario (el
    # portal sigue sin servirlo). Misma guardia del tablero, y el frente tiene que ser de la obra del tablero.
    # 304 -> 305 (2-nov-2026): `POST /api/pdf/planos/<node_id>/observacion`, la OBSERVACIÓN DEL PLANO entero (una sola,
    # con responsable, fecha y las marcas elegidas; docs/archivos/18). Producto documental del lector, con guardia de
    # recurso (el plano) y de obra, como la observación de una marca.
    # 305 -> 310 (2-nov-2026, migración 45): los estados de ACC en las incidencias. Cuatro ACTOS con su autoridad
    # --`enviar` (el borrador), `empezar` (En curso), `disputar` (En disputa) y `reafirmar`-- y `GET|PUT /api/issues/estados`
    # (los opcionales que usa la obra; cambiarlos, solo su administrador). Misma familia que corregir/verificar/anular.
    # 310 -> 312 (2-nov-2026, misma 45): `/estados` pasa a `/configuracion` (estados, subtipos, causas raíz y campos
    # propios de la obra) y dos rutas más de la incidencia: `editar` (reasignar a persona o empresa, observadores,
    # clasificación) y `adjuntar` (fotos y documentos de Docs de la misma obra). Misma guardia de recurso.
    # 312 -> 313 (2-nov-2026): `POST /api/issues/<id>/descartar`. Un BORRADOR se borra de verdad, como en ACC (antes
    # se anulaba y quedaba «Anulada» a la vista de toda la obra); lo enviado sigue sin borrarse. Misma guardia de
    # recurso que los demás actos, y solo su autor (un borrador ajeno no existe).
    # 313 -> 314 (3-nov-2026): `POST /api/pdf/markups/<id>/comentarios`. Comentarios en una marca, pedidos por el
    # dueño («no crear su panel sino colocarle comentarios»): solo se añaden, sin estado ni responsable (la opción B
    # de docs/ux/MARCAS_REVISION_LO_PROFESIONAL.md). Misma guardia de recurso que el resto de la marca.
    # 314 -> 315 (3-nov-2026): `GET/POST /api/issues/<id>/nubes`. Las nubes de una incidencia: a quién se asigna
    # cada una, sus rondas de entrega y devolución y si quedó levantada (migración 46, docs/archivos/23 y 24). Una
    # sola ruta para leer y para todos los actos, con la misma guardia de recurso que la incidencia.
    # 315 -> 316 (4-nov-2026): `POST /api/docs/carpetas/copiar-estructura`. Copiar las subcarpetas de una carpeta,
    # vacías, a otras (el dueño: «tengo 10 carpetas que tendrán las mismas subcarpetas»). Producto documental de
    # Archivos, con guardia de obra, «Ver» en la modelo y «Editar» en cada destino, y las reglas de crear carpeta.
    # 316 -> 318 (5-nov-2026, migración 48): `GET|POST /api/docs/enlaces` y `DELETE /api/docs/enlaces/<eid>`. Enlazar
    # un documento en otras carpetas sin copiarlo (el dueño: «un único archivo que sirve a varias calles»,
    # docs/archivos/27). Producto documental de Archivos, con guardia de obra, «Ver» en el documento y «Editar» en
    # cada carpeta; quitar exige «Editar» en la carpeta del enlace, con la obra sacada del propio enlace.
    # 318 -> 319 (5-nov-2026, migración 49): `GET|PUT|DELETE /api/docs/vista-de-apertura`. La vista con la que abre un
    # CAD (presentación y cámara) o un PDF (página y zoom) desde cada carpeta, la suya o una que lo enlaza (el dueño:
    # «esas carpetas representan distintas vistas», docs/archivos/28). Guardia de obra, «Ver» en el documento y
    # «Editar» en la carpeta para fijarla o restablecerla.
    # +2 (17-nov-2026, docs/archivos/32): `GET /api/docs/shared/<share_id>/contenido` y `.../archivo/<node_id>`. El
    # enlace público de una CARPETA: «Compartir» deja crearlo y la página pública solo sabía abrir un archivo, así
    # que esos enlaces —ya enviados por correo en el Excel del sustento de metrados de PQT8— no abrían. Solo lectura,
    # solo lo que hay dentro de la carpeta compartida y con la regla de salida del ECD.
    TECHO = 321
    sin_puente = [r for r in rutas_portal
                  if r not in puente_acc and r not in revision_cad]
    assert len(sin_puente) < TECHO, (
        'el perfil portal sirve %d rutas ajenas al puente (techo %d): antes de '
        'ampliarlo, mira QUE se añadió' % (len(sin_puente), TECHO))


def test_el_guardia_POR_FAMILIA_dispara_aunque_el_total_este_bajo_el_techo():
    """LO QUE EL PROPIETARIO EXIGIO COMPROBAR al aceptar el techo 220 -> 260.

    El numero es una alarma gruesa. La proteccion REAL es la de familias, y
    tiene que disparar aunque el total quepa de sobra bajo el techo: si el
    portal reimportara el visor, el 4D o la IA, eso NO es «crecer», es que el
    recorte dejo de recortar.

    Se simula la fuga: una lista de rutas PEQUEÑA --muy por debajo de 260-- pero
    con una ruta de cada familia excluida. El guardia tiene que verlas.
    """
    fuga = ['/api/activity', '/api/docs/list', '/api/auth/login',
            '/api/inventory', '/api/lob/datasets', '/api/ai/preguntar']
    assert len(fuga) < 260, 'la simulacion tiene que estar MUY por debajo del techo'
    de_mas = sorted({r for r in fuga
                     if any(r.startswith(p) for p in DEL_VISOR)
                     and not any(r.startswith(c) for c in EN_EL_MAPA_PERO_CORTADAS)})
    assert de_mas, (
        'el guardia por familia NO vio la fuga: con 6 rutas y tres familias '
        'excluidas dentro, deberia haber saltado. Si esto pasa, el techo '
        'numerico se habria convertido en la unica proteccion -- que es justo '
        'lo que no puede ocurrir.')
    # Y nombra CUALES, no solo que las hay.
    assert any('/api/inventory' in r or '/api/lob' in r or '/api/ai' in r
               for r in de_mas), de_mas


def test_las_rutas_del_visor_declaradas_sobre_la_app_no_se_sirven():
    """Las que NO viven en un blueprint hay que probarlas por COMPORTAMIENTO.

    23 rutas estan declaradas directamente sobre la aplicacion en server.py, asi
    que se registran pase lo que pase con los blueprints: estan en el url_map
    incluso en perfil portal. El corte lo hace un before_request, y por tanto
    solo se ve pidiendo. El simulacro encontro asi que /api/inventory contestaba
    200 en una instancia «solo portal».
    """
    guion = '\n'.join([
        'import sys, json',
        'sys.path.insert(0, %r)' % BACKEND,
        'import server',
        'c = server.app.test_client()',
        # OJO CON '/api/hubs': NO va aqui. Existe dos veces -- contra Autodesk
        # en server.py y contra la base local en routes/projects.py, que es de
        # donde el portal saca las municipalidades. Esta lista lo daba por
        # ruta del visor, y esa suposicion es la que dejo la pantalla de
        # proyectos vacia en la instancia de ensayo. Se prueba aparte, abajo.
        "rutas = ['/api/inventory', '/api/civil/base-axis', '/api/images/proxy',",
        "         '/api/hubs/b.x/projects/y/topFolders', '/api/build/status']",
        'res = {r: c.get(r).status_code for r in rutas}',
        "print('RES::' + json.dumps(res))",
    ])
    entorno = dict(os.environ)
    entorno['DEPLOY_PROFILE'] = 'portal'
    entorno.setdefault('APP_SECRET', 'x' * 32)
    r = subprocess.run([sys.executable, '-c', guion], capture_output=True, text=True,
                       encoding='utf-8', errors='ignore', cwd=BACKEND, env=entorno, timeout=300)
    linea = next((l for l in (r.stdout or '').splitlines() if l.startswith('RES::')), None)
    assert linea, 'no se pudo arrancar el perfil portal:\n' + (r.stderr or '')[-1200:]
    res = json.loads(linea[5:])
    servidas = [ruta for ruta, codigo_http in res.items() if codigo_http != 404]
    assert not servidas, (
        'el perfil portal SIRVE rutas del visor (deberian ser 404): '
        + ', '.join('%s->%s' % (r_, res[r_]) for r_ in servidas))


def test_el_portal_conserva_su_propia_ruta_de_hubs():
    """`/api/hubs` existe DOS veces: aqui contra Autodesk (server.py) y en
    routes/projects.py contra la base local, que es de donde el portal saca las
    municipalidades y sus obras.

    El recorte de perimetro por prefijo no puede distinguirlas, y al cortar
    '/api/hubs' mataba tambien la del portal. Medido el 20-ago-2026 MIRANDO LA
    PANTALLA de la instancia de ensayo: `/api/hubs` devolvia 404, el navegador
    lo bloqueaba por CORS, y eso hacia saltar la funcion que carga la pantalla
    de proyectos ANTES de pedir `/api/projects`. La entidad veia "No hay
    proyectos" y no llegaba a ningun documento.

    Un bloqueante que ninguna prueba de API podia ver, porque por API cada
    llamada funcionaba por separado.

    Las de Autodesk se apagan por PERFIL (`_ruta_del_visor`), que sabe cual es
    cual; el recorte por cadena no.
    """
    import io
    import os
    raiz = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    fuente = io.open(os.path.join(raiz, 'server.py'), encoding='utf-8').read()

    i = fuente.index('_SOLO_DEL_VISOR = (')
    lista = fuente[i:fuente.index('\n)', i)]
    # Solo las lineas que declaran algo, no los comentarios: la version anterior
    # de esta asercion casaba con el comentario que explica por que NO esta.
    declaradas = [l.strip() for l in lista.splitlines()
                  if l.strip().startswith("'") or l.strip().startswith('"')]
    assert not any('/api/hubs' in l for l in declaradas), (
        'cortar /api/hubs por prefijo deja la pantalla de proyectos vacia: '
        'el portal tiene su propia ruta con ese camino')

    assert 'def _ruta_del_visor' in fuente, (
        'las rutas de Autodesk se apagan por perfil, no por cadena')
    assert "@_ruta_del_visor('/api/hubs')" in fuente, (
        'la de Autodesk SI debe apagarse en perfil portal')
