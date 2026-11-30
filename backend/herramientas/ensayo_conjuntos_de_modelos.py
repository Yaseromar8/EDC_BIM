#!/usr/bin/env python
"""Conjuntos de modelos (migración 54) contra PostgreSQL 18 REAL y NUEVO (docs/visor/78).

Clúster desechable en una carpeta temporal (initdb). Crea `users` y `model_config` desde su DDL en el código, aplica
`sql/54_conjuntos_de_modelos.sql` con psql como ecd_migrator (dos veces) y ejerce `conjuntos_de_modelos.py` como
ecd_app. No usa ninguna base existente ni lee `.env`. Emite JSON y detiene el clúster.

    python -I herramientas/ensayo_conjuntos_de_modelos.py --pg-bin "C:/Program Files/PostgreSQL/18/bin" --confirm-disposable-only
"""
import argparse
import ast
import json
import os
from pathlib import Path
import socket
import subprocess
import sys
import tempfile
import uuid

sys.dont_write_bytecode = True
import psycopg2

ROOT = Path(__file__).resolve().parents[2]
MIG = ROOT / 'backend/sql/54_conjuntos_de_modelos.sql'
ROLLBACK = ROOT / 'backend/sql/54_conjuntos_de_modelos_rollback.sql'


def check(cond, msg):
    if not cond:
        raise AssertionError(msg)


def ddl_literal(relative, table, function=None):
    tree = ast.parse((ROOT / relative).read_text(encoding='utf-8-sig'))
    if function:
        tree = [n for n in tree.body if isinstance(n, ast.FunctionDef) and n.name == function][0]
    vals = [n.value for n in ast.walk(tree) if isinstance(n, ast.Constant) and isinstance(n.value, str)
            and ('CREATE TABLE IF NOT EXISTS "' + table + '"' in n.value or 'CREATE TABLE IF NOT EXISTS ' + table + ' (' in n.value)]
    check(len(vals) == 1, 'DDL ambiguo o ausente: ' + table)
    return vals[0]


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--pg-bin', required=True)
    ap.add_argument('--confirm-disposable-only', action='store_true')
    args = ap.parse_args()
    if not args.confirm_disposable_only:
        ap.error('Requiere --confirm-disposable-only')
    pg_bin = Path(args.pg_bin)
    for k in list(os.environ):
        if k.startswith(('PG', 'DB_')) or k == 'DATABASE_URL':
            del os.environ[k]
    carpeta = Path(tempfile.mkdtemp(prefix='alephia_conjuntos_')).resolve()
    datos = carpeta / 'data'
    with socket.socket() as s:
        s.bind(('127.0.0.1', 0))
        puerto = s.getsockname()[1]
    base = 'ecd_ensayo_conjuntos_' + uuid.uuid4().hex[:8]
    flags = getattr(subprocess, 'CREATE_NO_WINDOW', 0)
    informe = {'veredicto': 'NO_EJECUTADO', 'casos': []}

    def pg(nombre, *argv, capturar=True):
        salida = {'capture_output': True} if capturar else {'stdout': subprocess.DEVNULL, 'stderr': subprocess.DEVNULL}
        return subprocess.run([str(pg_bin / nombre), *map(str, argv)], **salida, stdin=subprocess.DEVNULL, text=True,
                              errors='replace', timeout=120, creationflags=flags)

    def psql(fichero, usuario='ecd_migrator'):
        return pg('psql.exe', '-h', '127.0.0.1', '-p', puerto, '-U', usuario, '-d', base, '-v', 'ON_ERROR_STOP=1', '-f', fichero)

    def conectar(usuario='ecd_app', bd=base):
        return psycopg2.connect(host='127.0.0.1', port=puerto, dbname=bd, user=usuario, password='',
                                passfile=str(carpeta / 'sin-pass'), connect_timeout=5)

    def caso(nombre, fn):
        try:
            informe['casos'].append({'caso': nombre, 'estado': 'PASS', **(fn() or {})})
        except Exception as e:
            informe['casos'].append({'caso': nombre, 'estado': 'FAIL', 'error': f'{type(e).__name__}: {str(e)[:800]}'})

    arrancado = False
    try:
        check(pg('initdb.exe', '-D', datos, '-U', 'ecd_migrator', '--auth=trust', '--encoding=UTF8', '--locale=C').returncode == 0, 'initdb')
        arrancado = True
        pg('pg_ctl.exe', '-D', datos, '-l', carpeta / 'pg.log', '-o', f'-h 127.0.0.1 -p {puerto}', '-w', '-t', '30', 'start', capturar=False)
        admin = conectar('ecd_migrator', 'postgres')
        admin.autocommit = True
        with admin.cursor() as c:
            c.execute(f'CREATE DATABASE {base}')
            c.execute('CREATE ROLE ecd_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE')
        admin.close()
        m = conectar('ecd_migrator')
        with m, m.cursor() as c:
            c.execute(ddl_literal('backend/esquema_base.py', 'users'))
            c.execute(ddl_literal('backend/routes/digital_twin.py', 'model_config', 'ensure_model_config_table'))
            c.execute('GRANT USAGE ON SCHEMA public TO ecd_app')
            c.execute('GRANT SELECT,INSERT,UPDATE,DELETE ON ALL TABLES IN SCHEMA public TO ecd_app')
            c.execute("INSERT INTO users(id,name,email,password_hash,role) VALUES (5,'u','u@x.invalid','x','user')")
            for i, scope in [(1, 'F1'), (2, 'F1'), (3, 'F1'), (9, 'F2')]:
                c.execute("INSERT INTO model_config(model_id,name,urn,source,app_project_id) VALUES (%s,%s,%s,'DOCS',%s)",
                          (str(i), f'M{i}.nwc', f'urn{i}', scope))
        m.close()
        sys.path.insert(0, str(ROOT / 'backend'))
        import conjuntos_de_modelos as cm

        def sin_migracion():
            with conectar() as conn, conn.cursor() as cur:
                check(cm.listar(cur, 'F1') == [], 'listar sin tabla no es []')
                try:
                    cm.guardar(cur, 'F1', 5, 'MEP', ['1'])
                except cm.Negativa as e:
                    check(e.codigo == 'MIGRATION_MISSING' and e.estado == 503, e.codigo)
                    return {}
                raise AssertionError('guardó sin tabla')
        caso('1 · sin la migración: listar [] y guardar 503', sin_migracion)

        def aplicar():
            r1, r2 = psql(MIG), psql(MIG)
            check(r1.returncode == 0, r1.stderr[-600:])
            check(r2.returncode == 0, 'segunda vez: ' + r2.stderr[-600:])
            r3 = psql(MIG, usuario='ecd_app')
            check(r3.returncode != 0 and 'ROLE_GUARD' in r3.stderr, 'ecd_app pudo aplicar la 54')
            return {}
        caso('2 · la 54 se aplica dos veces con psql, y ecd_app no puede', aplicar)

        def guardar_y_cambiar():
            with conectar() as conn, conn.cursor() as cur:
                a = cm.guardar(cur, 'F1', 5, 'Arquitectura', ['1', '2'])
                b = cm.guardar(cur, 'F1', 5, 'MEP', ['3'])
                cm.guardar(cur, 'F1', 5, 'Arquitectura y Estructura', ['1', '2', '3'], a)
                lista = cm.listar(cur, 'F1')
            check([x['nombre'] for x in lista] == ['Arquitectura y Estructura', 'MEP'], lista)
            check(lista[0]['modelos'] == ['1', '2', '3'] and lista[1]['id'] == b, lista)
            return {'conjuntos': lista}
        caso('3 · crear, cambiar (nombre y modelos) y listar por nombre', guardar_y_cambiar)

        def negativas():
            codigos = []
            with conectar() as conn, conn.cursor() as cur:
                for fn in (lambda: cm.guardar(cur, 'F1', 5, 'mep', ['1']),                 # mismo nombre, otra caja
                           lambda: cm.guardar(cur, 'F1', 5, 'Otro', ['9']),                # modelo de F2
                           lambda: cm.guardar(cur, 'F1', 5, 'X', ['1'], 999999),           # id inexistente
                           lambda: cm.borrar(cur, 'F2', cm.listar(cur, 'F1')[0]['id'])):   # de otro frente
                    try:
                        fn()
                        codigos.append('SIN NEGATIVA')
                    except cm.Negativa as e:
                        codigos.append(e.codigo)
                conn.rollback()
            check(codigos == ['NOMBRE_REPETIDO', 'MODELO_AJENO', 'NO_EXISTE', 'NO_EXISTE'], codigos)
            return {'codigos': codigos}
        caso('4 · nombre repetido, modelo de otro frente y ajenos: se niegan', negativas)

        def un_solo_por_defecto():
            with conectar() as conn, conn.cursor() as cur:
                ids = [x['id'] for x in cm.listar(cur, 'F1')]
                cm.poner_por_defecto(cur, 'F1', ids[0])
                cm.poner_por_defecto(cur, 'F1', ids[1])
                marcados = [x['id'] for x in cm.listar(cur, 'F1') if x['porDefecto']]
                check(marcados == [ids[1]], marcados)
                cm.poner_por_defecto(cur, 'F1', None)
                check(not any(x['porDefecto'] for x in cm.listar(cur, 'F1')), 'quedó alguno por defecto')
                cm.poner_por_defecto(cur, 'F1', ids[0])
            with conectar() as conn, conn.cursor() as cur:   # el índice único lo garantiza también en la base
                try:
                    cur.execute("UPDATE conjuntos_de_modelos SET por_defecto = true WHERE scope_id='F1'")
                    raise AssertionError('la base aceptó dos por defecto')
                except psycopg2.errors.UniqueViolation:
                    conn.rollback()
            return {}
        caso('5 · un solo «por defecto» por frente (código e índice único)', un_solo_por_defecto)

        def rollback_se_niega_y_borrar():
            r = psql(ROLLBACK)
            check(r.returncode != 0 and 'tiene datos' in r.stderr, 'el rollback borró con datos')
            with conectar() as conn, conn.cursor() as cur:
                for x in cm.listar(cur, 'F1'):
                    cm.borrar(cur, 'F1', x['id'])
                check(cm.listar(cur, 'F1') == [], 'no se borraron')
            r = psql(ROLLBACK)
            check(r.returncode == 0, r.stderr[-400:])
            with conectar() as conn, conn.cursor() as cur:
                check(cm.listar(cur, 'F1') == [], 'tras el rollback, listar no es []')
            return {}
        caso('6 · el rollback se niega con datos; vacío, quita la tabla', rollback_se_niega_y_borrar)

        informe['veredicto'] = 'PASS' if all(c['estado'] == 'PASS' for c in informe['casos']) and len(informe['casos']) == 6 else 'FAIL'
    except Exception as e:
        informe['veredicto'] = 'ERROR'
        informe['error'] = f'{type(e).__name__}: {str(e)[:800]}'
    finally:
        if arrancado:
            pg('pg_ctl.exe', '-D', datos, '-m', 'fast', '-w', '-t', '30', 'stop')
    print(json.dumps(informe, ensure_ascii=False, indent=1))
    sys.exit(0 if informe['veredicto'] == 'PASS' else 1)


if __name__ == '__main__':
    main()
