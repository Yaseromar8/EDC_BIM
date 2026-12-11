# -*- coding: utf-8 -*-
"""PUESTA AL DÍA DE LAS COLUMNAS PREPARADAS (10-dic-2026, docs/visor/90 §2.C).

Los modelos extraídos ANTES de las columnas preparadas no tienen sus ficheros por columna en GCS: la primera pregunta
que los necesite los prepara (una lectura del modelo entero), y esa primera vez es lenta. Este guion los prepara de
antemano, uno a uno, con la misma función que corre al terminar una extracción (`inventory_http.preparar_vistas`).

LEE la base (las filas de cada modelo, una vez) y ESCRIBE en GCS (bucket `GCS_BUCKET_NAME`). No escribe en Postgres.
Contra producción, SOLO con autorización explícita del propietario y de noche: mientras corre, carga la base.

Por defecto solo LISTA qué modelos faltan (lee metadatos, no las filas). Para prepararlos hace falta `--ejecutar`.

    python backend/herramientas/preparar_columnas.py --frente <frente>                 # lista
    python backend/herramientas/preparar_columnas.py --frente <frente> --ejecutar --uno  # uno, para medir
    python backend/herramientas/preparar_columnas.py --frente <frente> --ejecutar        # todos

Se puede parar (Ctrl+C) y volver a lanzar: lo ya preparado se salta.
"""
import argparse
import os
import pathlib
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from dotenv import load_dotenv  # noqa: E402

load_dotenv(pathlib.Path(__file__).resolve().parent.parent.parent / '.env')
load_dotenv()

import inventory_http as ih  # noqa: E402
from db import get_db_connection  # noqa: E402


def main():
    p = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    p.add_argument('--frente', required=True, help='scope_id del frente (model_urn de /api/inventory)')
    p.add_argument('--linaje', help='solo este modelo')
    p.add_argument('--ejecutar', action='store_true', help='preparar de verdad (sin esto, solo lista)')
    p.add_argument('--uno', action='store_true', help='preparar solo el primero que falte (para medir)')
    a = p.parse_args()

    if ih._bucket_de_vistas() is None:
        sys.exit('Sin GCS_BUCKET_NAME: no hay dónde guardar las columnas. Nada que hacer.')
    with get_db_connection() as conn:
        piezas = [x for x in ih._piezas(conn, a.frente) if not a.linaje or x['linaje'] == a.linaje]
    faltan = [x for x in piezas if not ih._columnas_listas(a.frente, x['linaje'], x['huella'])]
    print('%d modelos en el frente, %d sin columnas preparadas.' % (len(piezas), len(faltan)))
    for x in faltan:
        print('  · %s  (%s filas)' % (x['nombre'], x['filas']))
    if not a.ejecutar or not faltan:
        return
    total = time.time()
    for i, x in enumerate(faltan[:1] if a.uno else faltan, 1):
        t0 = time.time()
        hecho = ih.preparar_vistas(a.frente, x['linaje'])
        print('[%d/%d] %s: %s en %.1f s' % (i, len(faltan), x['nombre'], 'preparado' if hecho else 'ya estaba', time.time() - t0),
              flush=True)
    print('Total: %.1f s.' % (time.time() - total))


if __name__ == '__main__':
    main()
