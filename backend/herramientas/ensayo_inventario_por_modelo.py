#!/usr/bin/env python
"""Inventario POR MODELO contra PostgreSQL 18 REAL y NUEVO (docs/rendimiento/15).

Crea un clúster desechable en una carpeta temporal (initdb), aplica el esquema de identidad B1 real
(`sql/31_inventory_identity.sql`) y las tablas que lee la comprobación de lectura, publica instantáneas con el
repositorio REAL (`InventoryIdentityRepository.publish_snapshot`), edita con su `update_element` real, y llama a las
funciones REALES de `inventory_http` (SQL incluido). No usa ninguna base existente ni lee `.env`.

Comprueba:
  1. las piezas, en el orden de la lista, son EXACTAMENTE el cuerpo de /api/inventory;
  2. la huella de un modelo solo cambia cuando cambia ESE modelo (edición humana, versión nueva);
  3. Fase C: un modelo configurado sin su versión extraída no está en la lista, sí en `pendientes`, y el frente
     entero tampoco lo sirve;
  4. una huella vieja se niega (409) y una vigente se sirve como gzip inmutable;
  5. a escala (--filas, por omisión 50.000 en un modelo): cuánto tarda la LISTA (va en cada apertura) y la pieza.

LÍMITES: la autorización (`_read_scopes`) se sustituye por el frente del ensayo: no cambia con esta entrega y la
cubren `ensayo_inventory_b1_integrado.py` y la suite. Datos sintéticos. Emite JSON; no escribe nada fuera de su
carpeta temporal y detiene el clúster al terminar.

    python -I herramientas/ensayo_inventario_por_modelo.py --pg-bin "C:/Program Files/PostgreSQL/18/bin" \\
        --confirm-disposable-only [--filas 50000]
"""
import argparse
import ast
import base64
from contextlib import contextmanager
import gzip
import importlib
import json
import os
from pathlib import Path
import secrets
import socket
import subprocess
import sys
import tempfile
import time
import uuid

sys.dont_write_bytecode = True
import psycopg2

ROOT = Path(__file__).resolve().parents[2]
DDL = ROOT / 'backend/sql/31_inventory_identity.sql'
FRENTE = 'PM_FRENTE'


def check(condition, message):
    if not condition:
        raise AssertionError(message)


def ddl_literal(relative, table, function=None):
    tree = ast.parse((ROOT / relative).read_text(encoding='utf-8-sig'))
    if function:
        tree = [n for n in tree.body if isinstance(n, ast.FunctionDef) and n.name == function][0]
    valores = [n.value for n in ast.walk(tree) if isinstance(n, ast.Constant) and isinstance(n.value, str)
               and ('CREATE TABLE IF NOT EXISTS "' + table + '"' in n.value
                    or 'CREATE TABLE IF NOT EXISTS ' + table + ' (' in n.value)]
    check(len(valores) == 1, 'DDL ambiguo o ausente: ' + table)
    return valores[0]


def version(documento, numero=1):
    return base64.urlsafe_b64encode(f'urn:adsk.wipprod:fs.file:vf.{documento}?version={numero}'.encode()).decode().rstrip('=')


def linaje(documento):
    return 'urn:adsk.wipprod:dm.lineage:' + documento


def fila(ext, **props):
    return {'external_id': ext, 'name': ext, 'material': 'M', 'installation_status': 'Nativo', 'vaciado_nro': '',
            'properties': {'Elemento': {'Categoría': 'Muros', **props}, '__category__': {'__category__': 'Walls'}}}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--pg-bin', required=True)
    parser.add_argument('--confirm-disposable-only', action='store_true')
    parser.add_argument('--filas', type=int, default=50000)
    args = parser.parse_args()
    if not args.confirm_disposable_only:
        parser.error('Requiere --confirm-disposable-only; no acepta una base existente.')
    pg_bin = Path(args.pg_bin)
    for key in list(os.environ):
        if key.startswith(('PG', 'DB_')) or key in ('DATABASE_URL', 'SESSION_PEPPER', 'APP_SECRET'):
            del os.environ[key]
    os.environ.update(DDL_EN_CALIENTE='false', ALLOW_DEMO_TOKEN='false', LOG_LEVEL='CRITICAL',
                      APP_SECRET=secrets.token_hex(32), SESSION_PEPPER=secrets.token_hex(32))
    carpeta = Path(tempfile.mkdtemp(prefix='alephia_inventario_por_modelo_')).resolve()
    datos = carpeta / 'data'
    with socket.socket() as s:
        s.bind(('127.0.0.1', 0))
        puerto = s.getsockname()[1]
    base = 'ecd_ensayo_por_modelo_' + uuid.uuid4().hex[:10]
    flags = getattr(subprocess, 'CREATE_NO_WINDOW', 0)
    informe = {'veredicto': 'NO_EJECUTADO', 'cluster': {'puerto': puerto, 'base': base, 'carpeta': str(datos)},
               'casos': [], 'medidas': {}}

    def pg(nombre, *argv):
        lanzar = nombre == 'pg_ctl.exe' and 'start' in argv
        salida = {'stdout': subprocess.DEVNULL, 'stderr': subprocess.DEVNULL} if lanzar else {'capture_output': True}
        r = subprocess.run([str(pg_bin / nombre), *map(str, argv)], **salida, stdin=subprocess.DEVNULL, text=True,
                           errors='replace', timeout=120, creationflags=flags)
        check(r.returncode == 0, 'PG local falló: ' + nombre)

    conectar_crudo = psycopg2.connect

    def conectar(usuario='ecd_app', bd=base):
        return conectar_crudo(host='127.0.0.1', port=puerto, dbname=bd, user=usuario, password='',
                              passfile=str(carpeta / 'sin-pass'), connect_timeout=5)

    @contextmanager
    def transaccion(usuario='ecd_app'):
        conn = conectar(usuario)
        try:
            with conn:
                yield conn
        finally:
            conn.close()

    def caso(nombre, operacion):
        try:
            informe['casos'].append({'caso': nombre, 'estado': 'PASS', **(operacion() or {})})
        except Exception as exc:
            informe['casos'].append({'caso': nombre, 'estado': 'FAIL', 'error': f'{type(exc).__name__}: {str(exc)[:1500]}'})

    arrancado = False
    try:
        pg('initdb.exe', '-D', datos, '-U', 'ecd_migrator', '--auth=trust', '--encoding=UTF8', '--locale=C')
        arrancado = True
        pg('pg_ctl.exe', '-D', datos, '-l', carpeta / 'postgres.log', '-o', f'-h 127.0.0.1 -p {puerto}', '-w', '-t', '30', 'start')
        admin = conectar('ecd_migrator', 'postgres')
        try:
            admin.autocommit = True
            with admin.cursor() as cur:
                cur.execute("SELECT current_setting('data_directory'), current_setting('server_version_num')")
                directorio, version_pg = cur.fetchone()
                check(Path(directorio).resolve() == datos and int(version_pg) // 10000 == 18, 'No es el clúster nuevo')
                informe['cluster']['version'] = version_pg
                cur.execute(f'CREATE DATABASE {base}')
                cur.execute('CREATE ROLE ecd_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS')
        finally:
            admin.close()
        with transaccion('ecd_migrator') as conn:
            with conn.cursor() as cur:
                cur.execute(ddl_literal('backend/esquema_base.py', 'inventory_assets'))
                cur.execute(ddl_literal('backend/db.py', 'asset_user_data', 'ensure_asset_user_data_table'))
                cur.execute(ddl_literal('backend/routes/digital_twin.py', 'model_config', 'ensure_model_config_table'))
                cur.execute('ALTER TABLE model_config ADD COLUMN IF NOT EXISTS default_view_guid TEXT')
                cur.execute('GRANT USAGE ON SCHEMA public TO ecd_app')
                cur.execute('GRANT SELECT,INSERT,UPDATE,DELETE ON ALL TABLES IN SCHEMA public TO ecd_app')
                cur.execute('GRANT USAGE,SELECT ON ALL SEQUENCES IN SCHEMA public TO ecd_app')
                cur.execute(DDL.read_text(encoding='utf-8-sig'))

        os.environ.update(DB_HOST='127.0.0.1', DB_PORT=str(puerto), DB_NAME=base, DB_USER='ecd_app', DB_PASS='')
        sys.path.insert(0, str(ROOT / 'backend'))
        db = importlib.import_module('db')
        db.init_db_pool()
        nucleo = importlib.import_module('inventory_identity')
        ih = importlib.import_module('inventory_http')
        Repo, IdentityError = nucleo.InventoryIdentityRepository, nucleo.IdentityError
        ih._read_scopes = lambda conn, forzado: [FRENTE]          # LÍMITE declarado: la autorización no se ensaya aquí
        from flask import Flask
        app = Flask('ensayo_por_modelo')

        def configurar(documento, numero=1, nombre=None):
            with transaccion('ecd_migrator') as conn, conn.cursor() as cur:
                cur.execute("""INSERT INTO model_config(model_id,name,urn,source,app_project_id,item_id)
                               VALUES (%s,%s,%s,'DOCS',%s,%s)
                               ON CONFLICT(model_id) DO UPDATE SET urn=EXCLUDED.urn""",
                            (FRENTE + ':' + documento, nombre or documento + '.nwc', version(documento, numero),
                             FRENTE, linaje(documento)))

        def publicar(documento, numero, filas, anterior=None):
            configurar(documento, numero)
            with transaccion() as conn:
                repo = Repo(conn)
                estado = repo.active_snapshot(FRENTE, version(documento, numero), allowed_scopes=[FRENTE])
                repo.publish_snapshot(FRENTE, version(documento, numero), filas, expected_active_urn=anterior,
                                      expected_generation=estado['generation'], allowed_scopes=[FRENTE],
                                      item_id=linaje(documento))

        def frente_entero():
            with db.get_db_connection() as conn:
                parcial = ih._lectura(conn, [FRENTE])
            return json.loads(gzip.decompress(ih._construir_cuerpo(
                [FRENTE], True, excluir=parcial['excluir']) if parcial else ih._construir_cuerpo([FRENTE], True)))

        def lista():
            with app.test_request_context(f'/api/inventory?model_urn={FRENTE}&modelos=1'):
                r = app.make_response(ih.read_inventory_request())
                return r.status_code, r.get_json()

        def pieza(m, huella=None, **cab):
            url = f'/api/inventory?model_urn={FRENTE}&linaje={m["linaje"]}&huella={huella or m["huella"]}'
            with app.test_request_context(url, headers=cab):
                r = app.make_response(ih.read_inventory_request())
                return r.status_code, r.get_data(), r.headers

        def piezas_juntas(modelos):
            juntas = []
            for m in modelos:
                estado, cuerpo, _ = pieza(m)
                check(estado == 200, f'pieza {m["nombre"]}: {estado}')
                juntas.extend(json.loads(gzip.decompress(cuerpo)))
            return juntas

        # Tres modelos; B con un homónimo de A para que el orden importe.
        publicar('DocA', 1, [fila('a-' + str(i), Marca=f'M{i}') for i in range(30)])
        publicar('DocB', 1, [fila('b-' + str(i)) for i in range(20)] + [fila('a-1', Marca='homónimo')])
        publicar('DocC', 1, [fila('c-' + str(i), Nivel='N1') for i in range(10)])

        def igual_al_frente():
            estado, l = lista()
            check(estado == 200 and [m['nombre'] for m in l['modelos']] == ['DocA.nwc', 'DocB.nwc', 'DocC.nwc'], f'lista {l}')
            entero, juntas = frente_entero(), piezas_juntas(l['modelos'])
            check(juntas == entero and len(entero) == 61, f'{len(juntas)} filas por modelo vs {len(entero)} del frente')
            return {'filas': len(entero), 'modelos': len(l['modelos'])}
        caso('1 · las piezas en orden son exactamente el frente entero', igual_al_frente)

        def huellas():
            return {m['nombre']: m['huella'] for m in lista()[1]['modelos']}

        def solo_cambia_el_editado():
            antes = huellas()
            check(huellas() == antes, 'la huella no es estable')
            with transaccion() as conn:
                Repo(conn).update_element({'scope_id': FRENTE, 'source_lineage': linaje('DocB'), 'external_id': 'b-3'},
                                          'status', 'Ejecutado', allowed_scopes=[FRENTE])
            despues = huellas()
            check(despues['DocB.nwc'] != antes['DocB.nwc'], 'editar B no cambió su huella')
            check(despues['DocA.nwc'] == antes['DocA.nwc'] and despues['DocC.nwc'] == antes['DocC.nwc'], 'cambió otra')
            check(piezas_juntas(lista()[1]['modelos']) == frente_entero(), 'tras editar, piezas ≠ frente')
            return {}
        caso('2a · una edición humana cambia SOLO la huella de su modelo', solo_cambia_el_editado)

        def version_nueva():
            antes = huellas()
            publicar('DocA', 2, [fila('a-' + str(i), Marca=f'V2-{i}') for i in range(25)], anterior=version('DocA', 1))
            despues = huellas()
            check(despues['DocA.nwc'] != antes['DocA.nwc'], 'la versión nueva no cambió su huella')
            check(despues['DocB.nwc'] == antes['DocB.nwc'] and despues['DocC.nwc'] == antes['DocC.nwc'], 'cambió otra')
            entero = frente_entero()
            check(piezas_juntas(lista()[1]['modelos']) == entero and len(entero) == 56, 'tras v2, piezas ≠ frente')
            return {'filas': len(entero)}
        caso('2b · una versión nueva cambia SOLO la huella de su modelo', version_nueva)

        def fase_c():
            configurar('DocC', 2)                         # el visor ya carga la v2 de C; su inventario es aún la v1
            estado, l = lista()
            check(estado == 200 and [m['nombre'] for m in l['modelos']] == ['DocA.nwc', 'DocB.nwc'], f'lista {l}')
            check(l.get('pendientes') == ['DocC.nwc'], f'pendientes {l.get("pendientes")}')
            entero = frente_entero()
            check(not any(f['source_lineage'] == linaje('DocC') for f in entero), 'el frente sirve la v1 de C')
            check(piezas_juntas(l['modelos']) == entero, 'con C pendiente, piezas ≠ frente')
            viejo = {'linaje': linaje('DocC'), 'huella': 'x'}
            check(pieza(viejo)[0] == 409, 'la pieza de C pendiente se sirvió')
            return {'pendientes': l['pendientes']}
        caso('3 · un modelo pendiente no está en la lista ni en el frente', fase_c)

        def huella_vieja_y_cabeceras():
            m = lista()[1]['modelos'][0]
            estado, cuerpo, cab = pieza(m, huella='0' * 64)
            check(estado == 409 and json.loads(cuerpo)['code'] == 'INVENTORY_PIECE_STALE', f'huella vieja: {estado}')
            estado, cuerpo, cab = pieza(m)
            check(estado == 200 and cab['Content-Type'] == 'application/gzip' and cab['ETag'] == f'"{m["huella"]}"'
                  and 'immutable' in cab['Cache-Control'], 'cabeceras de la pieza')
            check(pieza(m, **{'If-None-Match': f'"{m["huella"]}"'})[0] == 304, 'sin 304')
            return {}
        caso('4 · huella vieja 409; vigente gzip inmutable; 304 si ya la tiene', huella_vieja_y_cabeceras)

        def a_escala():
            props = {f'P{k:03d}': f'valor {k} de una propiedad con texto' for k in range(200)}   # anchas, como las reales
            grande = [fila(f'g-{i}', **props, Marca=f'G{i}') for i in range(args.filas)]
            t0 = time.perf_counter()
            publicar('DocGrande', 1, grande)
            publicar_s = time.perf_counter() - t0
            tiempos = []
            for _ in range(5):
                t0 = time.perf_counter()
                estado, l = lista()
                tiempos.append(time.perf_counter() - t0)
                check(estado == 200, 'lista a escala')
            m = next(x for x in l['modelos'] if x['nombre'] == 'DocGrande.nwc')
            ih._cache.clear()
            t0 = time.perf_counter()
            estado, cuerpo, cab = pieza(m)
            frio = time.perf_counter() - t0
            t0 = time.perf_counter()
            pieza(m)
            caliente = time.perf_counter() - t0
            check(estado == 200 and len(json.loads(gzip.decompress(cuerpo))) == args.filas, 'pieza grande')
            informe['medidas'] = {'filas_modelo_grande': args.filas, 'publicar_s': round(publicar_s, 1),
                                  'lista_ms_mediana': round(sorted(tiempos)[2] * 1000), 'pieza_fria_s': round(frio, 2),
                                  'pieza_caliente_ms': round(caliente * 1000), 'pieza_MB': round(len(cuerpo) / 1048576, 1)}
            return {}
        caso('5 · a escala: la lista sigue siendo barata', a_escala)

        # ── docs/rendimiento/19: la última edición sin leer todas las filas (migración 53) ──────────────────────
        CONSULTA_ANTERIOR = """SELECT count(*),max(o.updated_at) FROM inventory_identity_b1.occurrences o
            JOIN inventory_identity_b1.sources s USING(scope_id,source_lineage)
            WHERE o.scope_id=ANY(%s) AND o.source_urn=s.active_urn"""

        def mismos_valores():
            with transaccion() as conn, conn.cursor() as cur:
                cur.execute(CONSULTA_ANTERIOR, ([FRENTE],))
                antes = cur.fetchone()
            with transaccion() as conn:
                n, _, _ = ih._revision_state(conn, [FRENTE])
                with conn.cursor() as cur:
                    cur.execute("""SELECT COALESCE(sum(x.row_count),0), max(u.ultima)
                        FROM inventory_identity_b1.sources s JOIN inventory_identity_b1.snapshots x
                          ON x.scope_id=s.scope_id AND x.source_lineage=s.source_lineage AND x.source_urn=s.active_urn
                        CROSS JOIN LATERAL (SELECT max(o.updated_at) AS ultima FROM inventory_identity_b1.occurrences o
                            WHERE o.scope_id=s.scope_id AND o.source_lineage=s.source_lineage AND o.source_urn=s.active_urn) u
                        WHERE s.scope_id=ANY(%s)""", ([FRENTE],))
                    ahora = cur.fetchone()
            check(tuple(antes) == tuple(ahora) and n == antes[0], f'anterior {antes} / ahora {ahora} / revisión {n}')
            # Referencia: la consulta anterior SIN el índice (lo que hay hoy en producción).
            with transaccion() as conn, conn.cursor() as cur:
                cur.execute('EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) ' + CONSULTA_ANTERIOR, ([FRENTE],))
                plan = cur.fetchone()[0][0]
            informe['medidas']['anterior_sin_indice'] = {'ms': round(plan['Execution Time'], 1),
                'paginas': plan['Plan'].get('Shared Hit Blocks', 0) + plan['Plan'].get('Shared Read Blocks', 0)}
            return {'filas': antes[0], 'ultima_edicion': str(antes[1])}
        caso('6 · mismas cifras que la consulta anterior (filas y última edición)', mismos_valores)

        def aplicar_53():
            for fichero in ('53_indice_ultima_edicion_inventario.sql',):
                r = subprocess.run([str(pg_bin / 'psql.exe'), '-h', '127.0.0.1', '-p', str(puerto), '-U', 'ecd_migrator',
                                    '-d', base, '-v', 'ON_ERROR_STOP=1', '-f', str(ROOT / 'backend/sql' / fichero)],
                                   capture_output=True, text=True, errors='replace', timeout=600, creationflags=flags)
                check(r.returncode == 0, f'{fichero}: {r.stderr[-800:]}')
            # Dos veces: idempotente
            r = subprocess.run([str(pg_bin / 'psql.exe'), '-h', '127.0.0.1', '-p', str(puerto), '-U', 'ecd_migrator', '-d', base,
                                '-v', 'ON_ERROR_STOP=1', '-f', str(ROOT / 'backend/sql/53_indice_ultima_edicion_inventario.sql')],
                               capture_output=True, text=True, errors='replace', timeout=600, creationflags=flags)
            check(r.returncode == 0, 'la 53 aplicada dos veces falló')
            with transaccion('ecd_migrator') as conn, conn.cursor() as cur:
                # Válido según PostgreSQL (no según el texto de la consola, que en Windows desfigura las tildes).
                cur.execute("""SELECT i.indisvalid FROM pg_index i
                    WHERE i.indexrelid = to_regclass('inventory_identity_b1.b1_occurrences_snapshot_updated_idx')""")
                fila = cur.fetchone()
                check(fila is not None and fila[0] is True, f'índice 53 no válido o ausente: {fila}')
                cur.execute('ANALYZE inventory_identity_b1.occurrences')
            return {'indisvalid': True}
        caso('7 · la migración 53 se aplica con psql, dos veces, y el índice queda válido', aplicar_53)

        def plan_y_tiempos():
            def explicar(sql_):
                with transaccion() as conn, conn.cursor() as cur:
                    cur.execute('EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) ' + sql_, ([FRENTE],))
                    plan = cur.fetchone()[0][0]
                texto = json.dumps(plan)
                return {'ms': round(plan['Execution Time'], 1), 'paginas': plan['Plan'].get('Shared Hit Blocks', 0)
                        + plan['Plan'].get('Shared Read Blocks', 0), 'usa_indice_53': 'b1_occurrences_snapshot_updated_idx' in texto}
            nueva = """SELECT COALESCE(sum(x.row_count),0), max(u.ultima)
                FROM inventory_identity_b1.sources s JOIN inventory_identity_b1.snapshots x
                  ON x.scope_id=s.scope_id AND x.source_lineage=s.source_lineage AND x.source_urn=s.active_urn
                CROSS JOIN LATERAL (SELECT max(o.updated_at) AS ultima FROM inventory_identity_b1.occurrences o
                    WHERE o.scope_id=s.scope_id AND o.source_lineage=s.source_lineage AND o.source_urn=s.active_urn) u
                WHERE s.scope_id=ANY(%s)"""
            antes, ahora = explicar(CONSULTA_ANTERIOR), explicar(nueva)
            informe['medidas']['ultima_edicion'] = {'anterior': antes, 'nueva': ahora}
            check(ahora['usa_indice_53'], 'la consulta nueva no usa el índice de la 53')
            check(ahora['paginas'] * 20 < antes['paginas'], f'la nueva no lee mucho menos: {ahora} vs {antes}')
            t0 = time.perf_counter()
            estado, l = lista()
            informe['medidas']['lista_con_indice_ms'] = round((time.perf_counter() - t0) * 1000)
            check(estado == 200, 'lista con índice')
            return {}
        caso('8 · con el índice, la última edición es una entrada del índice, no todas las filas', plan_y_tiempos)

        def renombrar():
            antes = huellas()
            with transaccion() as conn:
                _, _, rev_antes = ih._revision_state(conn, [FRENTE])
            with transaccion() as conn:
                Repo(conn).update_element({'scope_id': FRENTE, 'source_lineage': linaje('DocGrande'), 'external_id': 'g-7'},
                                          'Name', 'Renombrada', allowed_scopes=[FRENTE])
            despues = huellas()
            with transaccion() as conn:
                _, _, rev_despues = ih._revision_state(conn, [FRENTE])
            check(despues['DocGrande.nwc'] != antes['DocGrande.nwc'], 'renombrar no cambió la huella de su modelo')
            check(all(despues[k] == antes[k] for k in antes if k != 'DocGrande.nwc'), 'renombrar cambió otra huella')
            check(rev_despues != rev_antes, 'renombrar no cambió la revisión del frente')
            return {}
        caso('9 · renombrar un elemento cambia la huella de su modelo y la revisión (con el índice)', renombrar)

        fallas = [c for c in informe['casos'] if c['estado'] != 'PASS']
        informe['veredicto'] = 'PASS' if not fallas and len(informe['casos']) == 10 else 'FAIL'
    except Exception as exc:
        informe['veredicto'] = 'ERROR'
        informe['error'] = f'{type(exc).__name__}: {str(exc)[:1500]}'
    finally:
        if arrancado:
            try:
                pg('pg_ctl.exe', '-D', datos, '-m', 'fast', '-w', '-t', '30', 'stop')
                informe['cluster']['detenido'] = True
            except Exception:
                informe['cluster']['detenido'] = False
    print(json.dumps(informe, ensure_ascii=False, indent=2))
    sys.exit(0 if informe['veredicto'] == 'PASS' else 1)


if __name__ == '__main__':
    main()
