# -*- coding: utf-8 -*-
"""LOS PLANOS QUE SE QUEDARON SIN SU COPIA RAPIDA SE RETOMAN SOLOS (docs/archivos/42).

La preparacion de un plano (miniatura, vista previa y mosaico) espera su turno en
la MEMORIA del proceso. Si el proceso se recicla o se despliega con planos en
espera, la lista se pierde. Contado el 29-dic-2026 en el almacen: 66 PDF de 3.043
sin mosaico, 52 de ellos de dos subidas (29 y 30-oct).

NO HAY UNA LISTA NUEVA QUE CUIDAR. Lo pendiente se deduce de lo que existe: un PDF
vigente que cabe en el tope y no tiene manifiesto. Asi se recupera sea cual sea el
motivo, tambien lo perdido antes de existir este modulo, y sin migracion.

LO QUE CUIDA, porque el servidor es de 1 CPU y 2 GB y atiende a todos a la vez:
  · espera unos minutos tras arrancar: un despliegue no coincide con esto;
  · pasa por la cola de UN hilo de las miniaturas y mete un plano cada vez, con
    una pausa: lo que alguien suba mientras tanto se cuela entre dos;
  · el plano que tumbo el proceso lleva su marca (`__preparando`, ver
    routes/documents.py) y no se repite; el que no se puede dibujar (dañado,
    con clave) lleva la suya y tampoco se baja en cada arranque;
  · como mucho `POR_VUELTA` planos por arranque;
  · cada plano se dibuja en otro proceso con tope de memoria (dibujo_aparte.py): el
    demasiado pesado falla solo. Se retiro el 29-dic-2026 por no tener eso.

ABRIR SIGUE SIN DIBUJAR (14-oct-2026): esto no depende de que nadie abra nada.
`ALEPHIA_SIN_PUESTA_AL_DIA=1` lo apaga.
"""
import logging
import os
import sys
import threading
import time
from concurrent.futures import CancelledError

logger = logging.getLogger(__name__)

ESPERA_AL_ARRANCAR_S = 180
PAUSA_ENTRE_PLANOS_S = 5
PAUSA_ENTRE_MIRADAS_S = 0.02
POR_VUELTA = 100
# Si el almacen no contesta, no se insiste miles de veces: se deja para el
# siguiente arranque.
FALLOS_SEGUIDOS_DEL_ALMACEN = 5
SUFIJO_NO_SE_PUDO = '__sin_mosaico'


class _SeCierra(Exception):
    """La cola ya no admite trabajo: el proceso se recicla o se despliega."""


def pdf_vigentes():
    """Los PDF vivos de todas las obras que caben en el tope, el mas reciente primero."""
    from db import get_db_connection
    import mosaicos_almacen
    with get_db_connection() as conn:
        cur = conn.cursor()
        cur.execute("""SELECT gcs_urn FROM file_nodes
                        WHERE is_deleted = FALSE AND node_type = 'FILE' AND gcs_urn IS NOT NULL
                          AND (lower(gcs_urn) LIKE %s OR lower(gcs_urn) LIKE %s)
                          AND COALESCE(size_bytes, 0) <= %s
                        ORDER BY COALESCE(updated_at, created_at) DESC NULLS LAST""",
                    ('%.pdf', '%.pdfx', mosaicos_almacen.MAX_ORIGEN))
        return list(dict.fromkeys(r[0] for r in cur.fetchall()))


def ponerse_al_dia(bucket, urns, dormir=time.sleep):
    """Prepara los que falten, de uno en uno. Devuelve la cuenta de lo que hizo."""
    import dibujo_aparte
    import mosaicos_almacen
    from routes import documents as doc
    cuenta = {'mirados': 0, 'preparados': 0, 'saltados': 0, 'no_se_pudo': 0, 'cortado': None}

    def intentar(urn):
        # En la cola de siempre, y esperando a que acabe: nunca hay mas de uno nuestro dentro.
        try:
            turno = doc._COLA_MINIATURAS.submit(doc._preparar_un_pdf, bucket, urn)
        except RuntimeError:
            raise _SeCierra()
        try:
            hecho = turno.result()
        except CancelledError:
            raise _SeCierra()
        except Exception as e:
            logger.error('[puesta al dia] %s: %s', urn, str(e)[:160])
            hecho = 'error'         # fallo el programa, no el dibujo: no se marca el plano
        if hecho != 'hecho' and dibujo_aparte.cerrado():
            raise _SeCierra()       # se corto a medias: no es culpa del plano, no se marca
        return hecho

    seguidos, repetir = 0, []
    try:
        for urn in urns:
            if cuenta['preparados'] + len(repetir) >= POR_VUELTA:
                cuenta['cortado'] = 'tope por arranque'
                break
            cuenta['mirados'] += 1
            try:
                listo = bucket.blob(mosaicos_almacen.nombre_manifiesto(urn)).exists()
                seguidos = 0
            except Exception as e:
                seguidos += 1
                if seguidos >= FALLOS_SEGUIDOS_DEL_ALMACEN:
                    cuenta['cortado'] = 'el almacen no contesta: %s' % str(e)[:120]
                    break
                continue
            if listo:
                dormir(PAUSA_ENTRE_MIRADAS_S)
                continue
            if doc._marca_reciente(bucket, urn + SUFIJO_NO_SE_PUDO):
                cuenta['saltados'] += 1
                continue
            hecho = intentar(urn)
            if hecho == 'hecho':
                cuenta['preparados'] += 1
            elif hecho == 'saltado':
                cuenta['saltados'] += 1
            else:
                repetir.append(urn)
            dormir(PAUSA_ENTRE_PLANOS_S)

        # UN SEGUNDO INTENTO antes de darlo por imposible: un corte de red no debe
        # dejar un plano sano sin copia una semana.
        for urn in repetir:
            hecho = intentar(urn)
            if hecho == 'hecho':
                cuenta['preparados'] += 1
            else:
                cuenta['no_se_pudo'] += 1
                if hecho == 'error':
                    continue
                try:
                    bucket.blob(urn + SUFIJO_NO_SE_PUDO).upload_from_string(b'', content_type='text/plain')
                except Exception as e:
                    logger.error('[puesta al dia] sin marca para %s: %s', urn, str(e)[:120])
            dormir(PAUSA_ENTRE_PLANOS_S)
    except _SeCierra:
        cuenta['cortado'] = 'el proceso se cierra'
    return cuenta


def _una_vuelta():
    time.sleep(ESPERA_AL_ARRANCAR_S)
    try:
        from gcs_manager import get_storage_client
        bucket = get_storage_client().bucket(os.environ.get('GCS_BUCKET_NAME'))
        cuenta = ponerse_al_dia(bucket, pdf_vigentes())
        if cuenta['preparados'] or cuenta['no_se_pudo'] or cuenta['cortado']:
            print('[puesta al dia] %s' % cuenta, flush=True)
    except Exception as e:
        print('[puesta al dia] no se pudo: %s' % str(e)[:200], flush=True)


def arrancar():
    """Lanza la vuelta en un hilo aparte. Solo sirviendo de verdad (gunicorn): ni en pruebas ni en guiones."""
    if 'gunicorn.arbiter' not in sys.modules or not os.environ.get('GCS_BUCKET_NAME'):
        return None
    if os.environ.get('ALEPHIA_SIN_PUESTA_AL_DIA', '').strip() == '1':
        return None
    # `daemon`: no retiene al proceso cuando toca reciclarse.
    hilo = threading.Thread(target=_una_vuelta, name='puesta-al-dia', daemon=True)
    hilo.start()
    return hilo
