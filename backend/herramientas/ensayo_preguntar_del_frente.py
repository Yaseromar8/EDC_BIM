#!/usr/bin/env python
"""Preguntar por frente (migración 55) contra PostgreSQL 18 REAL y NUEVO (docs/visor/91 §4).

Clúster desechable en una carpeta temporal (initdb). Crea `users` desde su DDL en el código, aplica
`sql/55_preguntar_del_frente.sql` con psql como ecd_migrator (dos veces) y ejerce `preguntar_del_frente.py` como
ecd_app. No usa ninguna base existente ni lee `.env`. Emite JSON y detiene el clúster.

    python -I herramientas/ensayo_preguntar_del_frente.py --pg-bin "C:/Program Files/PostgreSQL/18/bin" --confirm-disposable-only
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
MIG = ROOT / 'backend/sql/55_preguntar_del_frente.sql'
ROLLBACK = ROOT / 'backend/sql/55_preguntar_del_frente_rollback.sql'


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
    carpeta = Path(tempfile.mkdtemp(prefix='alephia_preguntar_')).resolve()
    datos = carpeta / 'data'
    with socket.socket() as s:
        s.bind(('127.0.0.1', 0))
        puerto = s.getsockname()[1]
    base = 'ecd_ensayo_preguntar_' + uuid.uuid4().hex[:8]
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
            c.execute('GRANT USAGE ON SCHEMA public TO ecd_app')
            c.execute('GRANT SELECT,INSERT,UPDATE,DELETE ON ALL TABLES IN SCHEMA public TO ecd_app')
            c.execute("INSERT INTO users(id,name,email,password_hash,role) VALUES (5,'u','u@x.invalid','x','user')")
            c.execute("INSERT INTO users(id,name,email,password_hash,role) VALUES (6,'Ana','a@x.invalid','x','user')")
        m.close()
        sys.path.insert(0, str(ROOT / 'backend'))
        import preguntar_del_frente as pf
        EST = {'version': 1, 'archivo': 'e.xlsx', 'reglas': [{'categoria': 'Muros', 'parametro': 'Comentarios'}]}
        EST2 = {'version': 1, 'archivo': 'e.xlsx', 'reglas': EST['reglas'] + [{'categoria': 'Puertas', 'parametro': 'Marca'}]}

        def sin_migracion():
            with conectar() as conn, conn.cursor() as cur:
                check(pf.leer(cur, 'F1')['servidor'] is False, 'leer sin tabla no dice servidor: false')
                try:
                    pf.guardar(cur, 'F1', 'estandar', EST, 5)
                except pf.Negativa as e:
                    check(e.codigo == 'MIGRATION_MISSING' and e.estado == 503, e.codigo)
                    return {}
                raise AssertionError('guardó sin tabla')
        caso('1 · sin la migración: leer servidor false y guardar 503', sin_migracion)

        def aplicar():
            r1, r2 = psql(MIG), psql(MIG)
            check(r1.returncode == 0, r1.stderr[-600:])
            check(r2.returncode == 0, 'segunda vez: ' + r2.stderr[-600:])
            r3 = psql(MIG, usuario='ecd_app')
            check(r3.returncode != 0 and 'ROLE_GUARD' in r3.stderr, 'ecd_app pudo aplicar la 55')
            return {}
        caso('2 · la 55 se aplica dos veces con psql, y ecd_app no puede', aplicar)

        def versiones():
            with conectar() as conn, conn.cursor() as cur:
                a = pf.guardar(cur, 'F1', 'estandar', EST, 5)
                b = pf.guardar(cur, 'F1', 'estandar', EST, 6)          # lo mismo: no crea otra
                c = pf.guardar(cur, 'F1', 'estandar', EST2, 6)
                pf.guardar(cur, 'F1', 'sinonimos', {'placas': ['Walls']}, 5)
                pf.guardar(cur, 'F2', 'estandar', EST2, 5)
                l = pf.leer(cur, 'F1')
            check((a['version'], b['sin_cambios'], c['version']) == (1, True, 2), (a, b, c))
            v = l['vigentes']
            check(v['estandar']['version'] == 2 and v['estandar']['n'] == 2 and v['estandar']['creado_por'] == 'Ana', v)
            check(v['estandar']['contenido'] == EST2 and v['sinonimos']['contenido'] == {'placas': ['Walls']}, v)
            check(v['aprendidas'] is None, v)
            check([x['version'] for x in l['versiones']['estandar']] == [2, 1], l['versiones'])
            check([x['vigente'] for x in l['versiones']['estandar']] == [True, False], l['versiones'])
            return {'versiones': l['versiones']['estandar']}
        caso('3 · versiones: lo mismo no crea otra, la nueva queda vigente, la vieja en el historial', versiones)

        def restaurar_y_quitar():
            with conectar() as conn, conn.cursor() as cur:
                r = pf.restaurar(cur, 'F1', 'estandar', 1, 5)
                check(r['version'] == 3 and pf.leer(cur, 'F1')['vigentes']['estandar']['contenido'] == EST, r)
                q = pf.guardar(cur, 'F1', 'estandar', None, 5)
                l = pf.leer(cur, 'F1')
                check(q['version'] == 4 and l['vigentes']['estandar']['contenido'] is None and l['vigentes']['estandar']['n'] == 0, l)
                try:
                    pf.restaurar(cur, 'F2', 'estandar', 3, 5)
                    raise AssertionError('restauró una versión de otro frente')
                except pf.Negativa as e:
                    check(e.codigo == 'NO_EXISTE', e.codigo)
                check(pf.leer(cur, 'F2')['vigentes']['estandar']['contenido'] == EST2, 'F2 cambió')
            return {}
        caso('4 · restaurar es versión nueva; quitar guarda vacío; otro frente no se toca', restaurar_y_quitar)

        def una_vigente_en_la_base():
            with conectar() as conn, conn.cursor() as cur:
                try:
                    cur.execute("UPDATE preguntar_del_frente SET vigente = true WHERE scope_id='F1' AND tipo='estandar'")
                    raise AssertionError('la base aceptó dos vigentes')
                except psycopg2.errors.UniqueViolation:
                    conn.rollback()
                try:
                    cur.execute("DELETE FROM preguntar_del_frente")
                    raise AssertionError('ecd_app pudo borrar versiones')
                except psycopg2.errors.InsufficientPrivilege:
                    conn.rollback()
            return {}
        caso('5 · una sola vigente (índice único) y ecd_app no borra versiones', una_vigente_en_la_base)

        def no_entendidas():
            with conectar() as conn, conn.cursor() as cur:
                pf.anotar_no_entendida(cur, 'F1', 'cuantos encofrados', '¿Cuántos encofrados?', ['encofrados'], 5)
                pf.anotar_no_entendida(cur, 'F1', 'cuantos encofrados', 'cuantos ENCOFRADOS', ['encofrados', 'x'], 6)
                pf.anotar_no_entendida(cur, 'F2', 'cuantos encofrados', 'cuantos encofrados', [], 6)
                l = pf.leer(cur, 'F1')['no_entendidas']
                check(len(l) == 1 and l[0]['veces'] == 2 and l[0]['frase'] == 'cuantos ENCOFRADOS', l)
                check(sorted(l[0]['dudas']) == ['encofrados', 'x'], l)
                for i in range(pf.MAX_NO_ENTENDIDAS + 5):
                    pf.anotar_no_entendida(cur, 'F1', f'frase {i}', f'frase {i}', [], 5)
                check(len(pf.leer(cur, 'F1')['no_entendidas']) == pf.MAX_NO_ENTENDIDAS, 'la lista crece sin fin')
                cur.execute("SELECT count(*) FROM preguntar_no_entendidas WHERE scope_id='F1'")
                check(cur.fetchone()[0] == pf.MAX_NO_ENTENDIDAS, 'quedan más de 200 en la base')
                pf.quitar_no_entendida(cur, 'F1', 'frase 0')
                check(len(pf.leer(cur, 'F2')['no_entendidas']) == 1, 'F2 tocado')
            return {}
        caso('6 · no entendidas: una por frase, cuenta veces, junta dudas, tope 200, por frente', no_entendidas)

        def rollback_se_niega():
            r = psql(ROLLBACK)
            check(r.returncode != 0 and 'tiene datos' in r.stderr, 'el rollback borró con datos')
            m = conectar('ecd_migrator')
            with m, m.cursor() as c:
                c.execute('DELETE FROM preguntar_no_entendidas')
                c.execute('DELETE FROM preguntar_del_frente')
            m.close()
            r = psql(ROLLBACK)
            check(r.returncode == 0, r.stderr[-400:])
            with conectar() as conn, conn.cursor() as cur:
                check(pf.leer(cur, 'F1')['servidor'] is False, 'tras el rollback, leer no dice servidor false')
            return {}
        caso('7 · el rollback se niega con datos; vacío, quita las tablas', rollback_se_niega)

        informe['veredicto'] = 'PASS' if all(c['estado'] == 'PASS' for c in informe['casos']) and len(informe['casos']) == 7 else 'FAIL'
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
