#!/usr/bin/env python
"""El autor de una marca es su CUENTA, y quién fija la escala a mano (migración 57), contra PostgreSQL REAL y NUEVO
(docs/archivos/40 y 41).

Clúster desechable en una carpeta temporal (initdb). Levanta el esquema con `bootstrap_esquema.construir()` y las migraciones
que usan las marcas, aplica la 57 con psql como ecd_migrator y ejerce las rutas de `routes/pdf_tools.py` como ecd_app, con dos
personas que se llaman igual. No usa ninguna base existente ni lee `.env`. Emite JSON, detiene el clúster y borra su carpeta.

    python herramientas/ensayo_autor_de_marca.py --pg-bin "C:/Program Files/PostgreSQL/18/bin" --confirm-disposable-only
"""
import argparse
import contextlib
import io
import json
import os
from pathlib import Path
import shutil
import socket
import subprocess
import sys
import tempfile
import uuid

sys.dont_write_bytecode = True
import dotenv
dotenv.load_dotenv = lambda *a, **k: False          # este ensayo no lee ningún `.env`
import psycopg2

ROOT = Path(__file__).resolve().parents[2]
SQL = ROOT / 'backend/sql'
MIG, ROLLBACK = SQL / '57_autor_de_marca_y_escala.sql', SQL / '57_autor_de_marca_y_escala_rollback.sql'
# Lo que las rutas de las marcas leen y el código no construye solo.
ANTES = ['08_capa16_tool_activation', '14_gap02_planos', '16_gap11core_issues', '17_issue_verificador', '36_marcas_por_version',
         '37_observacion_de_documento', '45_estados_de_issue', '46_nubes_de_issue', '47_nubes_numero_estable']
A, B, OTRO, ADMIN = 5, 6, 7, 1                      # A y B se llaman igual
EDITA, MARCA = 8, 9                                 # permisos de carpeta reales, solo para la escala
PERSONAS = {A: 'Juan Pérez', B: 'Juan Pérez', OTRO: 'Ana Ruiz', ADMIN: 'Admin', EDITA: 'Eva Edita', MARCA: 'Mario Marca'}


def check(cond, msg):
    if not cond:
        raise AssertionError(msg)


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
    carpeta = Path(tempfile.mkdtemp(prefix='alephia_autor_marca_')).resolve()
    datos = carpeta / 'data'
    with socket.socket() as s:
        s.bind(('127.0.0.1', 0))
        puerto = s.getsockname()[1]
    base = 'ecd_ensayo_autor_' + uuid.uuid4().hex[:8]
    informe = {'veredicto': 'NO_EJECUTADO', 'casos': []}

    def pg(nombre, *argv, capturar=True):
        salida = {'capture_output': True} if capturar else {'stdout': subprocess.DEVNULL, 'stderr': subprocess.DEVNULL}
        return subprocess.run([str(pg_bin / nombre), *map(str, argv)], **salida, stdin=subprocess.DEVNULL, text=True,
                              encoding='utf-8', errors='replace', timeout=120, creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0))

    def psql(*ficheros, usuario='ecd_migrator'):
        return pg('psql.exe', '-h', '127.0.0.1', '-p', puerto, '-U', usuario, '-d', base, '-v', 'ON_ERROR_STOP=1',
                  *[x for f in ficheros for x in ('-f', f)])

    def conectar(usuario='ecd_migrator', bd=base):
        return psycopg2.connect(host='127.0.0.1', port=puerto, dbname=bd, user=usuario, password='', connect_timeout=5)

    def sql(consulta, params=(), usuario='ecd_migrator'):
        c = conectar(usuario)
        try:
            with c, c.cursor() as cur:
                cur.execute(consulta, params)
                return cur.fetchall() if cur.description else cur.rowcount
        finally:
            c.close()

    def caso(nombre, fn):
        try:
            informe['casos'].append({'caso': nombre, 'estado': 'PASS', **(fn() or {})})
        except Exception as e:
            informe['casos'].append({'caso': nombre, 'estado': 'FAIL', 'error': f'{type(e).__name__}: {str(e)[:600]}'})

    arrancado = False
    try:
        check(pg('initdb.exe', '-D', datos, '-U', 'ecd_migrator', '--auth=trust', '--encoding=UTF8', '--locale=C').returncode == 0, 'initdb')
        arrancado = True
        pg('pg_ctl.exe', '-D', datos, '-l', carpeta / 'pg.log', '-o', f'-h 127.0.0.1 -p {puerto} -c fsync=off', '-w', '-t', '30', 'start', capturar=False)
        c = conectar(bd='postgres')
        c.autocommit = True
        with c.cursor() as cur:
            cur.execute(f'CREATE DATABASE {base}')
            cur.execute('CREATE ROLE ecd_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE')
            cur.execute('CREATE ROLE otro LOGIN SUPERUSER')
        c.close()

        sys.path.insert(0, str(ROOT / 'backend'))
        os.environ.update(DB_HOST='127.0.0.1', DB_PORT=str(puerto), DB_NAME=base, DB_USER='ecd_migrator', DB_PASS='')
        import db
        import bootstrap_esquema
        ruido = io.StringIO()
        with contextlib.redirect_stdout(ruido):
            fallos = bootstrap_esquema.construir()
        informe['esquema'] = {'fallos_del_bootstrap': fallos}
        r = psql(*[SQL / (m + '.sql') for m in ANTES])
        check(r.returncode == 0, 'migraciones previas: ' + r.stderr[-600:])
        sql('GRANT USAGE ON SCHEMA public TO ecd_app')
        sql('GRANT SELECT,INSERT,UPDATE,DELETE ON ALL TABLES IN SCHEMA public TO ecd_app')
        sql('GRANT USAGE,SELECT ON ALL SEQUENCES IN SCHEMA public TO ecd_app')
        # Como está producción hoy: sin las columnas. (El bootstrap de esta rama ya las crea.)
        sql('ALTER TABLE pdf_markups DROP COLUMN created_by_id')
        sql('ALTER TABLE pdf_calibrations DROP COLUMN file_version_id, DROP COLUMN anterior')

        for i, n in PERSONAS.items():
            sql("INSERT INTO users(id,name,email,password_hash,role) VALUES (%s,%s,%s,'x','user')", (i, n, 'u%d@x.invalid' % i))
        sql("UPDATE users SET role = 'admin' WHERE id = %s", (ADMIN,))
        obra = 'OBRA-ENSAYO'
        sql("INSERT INTO projects(id,name) VALUES (%s,'Ensayo')", (obra,))
        plano, v1, v2, carpeta_planos = (str(uuid.uuid4()) for _ in range(4))
        sql("INSERT INTO file_nodes(id,model_urn,node_type,name) VALUES (%s,%s,'FOLDER','PLANOS')", (carpeta_planos, obra))
        sql("INSERT INTO file_nodes(id,model_urn,node_type,name,parent_id) VALUES (%s,%s,'FILE','PLANO.pdf',%s)",
            (plano, obra, carpeta_planos))
        for uid, nivel in ((EDITA, 'edit'), (MARCA, 'view_markup')):
            sql("INSERT INTO project_users(project_id,user_id) VALUES (%s,%s)", (obra, uid))
            sql("INSERT INTO folder_permissions(folder_node_id,user_id,sujeto_id,permission_level) VALUES (%s,%s,%s,%s)",
                (carpeta_planos, uid, str(uid), nivel))
        # Una escala de antes de la 57: sin versión y sin anterior.
        sql("INSERT INTO pdf_calibrations(file_node_id,page,units_per_pdf,display_unit,updated_by) VALUES (%s,1,0.0176389,'m','Ana Ruiz')",
            (plano,))
        for v, n in ((v1, 1), (v2, 2)):
            sql("INSERT INTO file_versions(id,file_node_id,version_number,gcs_urn) VALUES (%s,%s,%s,'x')", (v, plano, n))
        sql('UPDATE file_nodes SET current_version_id = %s WHERE id = %s', (v2, plano))

        def vieja(nombre):
            return sql("""INSERT INTO pdf_markups(file_node_id,model_urn,page,kind,geometry,created_by,file_version_id)
                          VALUES (%s,%s,1,'arrow','{}',%s,%s) RETURNING id""", (plano, obra, nombre, v2))[0][0]
        viejas = {n: vieja(n) for n in ('Ana Ruiz', 'Juan Pérez', 'Quien Ya No Está')}
        viejas['sin nombre'] = vieja(None)

        def otro_rol():
            r = psql(MIG, usuario='otro')
            check(r.returncode != 0 and 'AUTOR_DE_MARCA_ROLE_GUARD' in r.stderr, r.stderr[-300:])
        caso('la migración se niega con otro rol', otro_rol)

        def migrar():
            antes = sql('SELECT id, created_by, created_at, style::text FROM pdf_markups ORDER BY id')
            escalas = 'SELECT page, units_per_pdf, display_unit, updated_by, updated_at FROM pdf_calibrations ORDER BY page'
            de_antes = sql(escalas)
            avisos = []
            for _ in range(2):
                r = psql(MIG)
                check(r.returncode == 0, r.stderr[-400:])
                avisos.append([x for x in r.stderr.splitlines() if 'Marcas con cuenta' in x][0].split('NOTICE:')[1].strip())
            check(avisos[0] == avisos[1] == 'Marcas con cuenta: 1. Sin cuenta por nombre repetido: 1. Sin cuenta porque nadie lleva ese nombre: 2.', avisos)
            check(antes == sql('SELECT id, created_by, created_at, style::text FROM pdf_markups ORDER BY id'), 'cambió algo más')
            check(dict(sql('SELECT id, created_by_id FROM pdf_markups')) == {viejas['Ana Ruiz']: OTRO, viejas['Juan Pérez']: None,
                  viejas['Quien Ya No Está']: None, viejas['sin nombre']: None}, 'reparto')
            check(de_antes == sql(escalas) and len(de_antes) == 1, 'cambió la escala')
            check(sql('SELECT file_version_id, anterior FROM pdf_calibrations') == [(None, None)], 'escala inventada')
            return {'aviso': avisos[0]}
        caso('la migración, dos veces: reparte solo lo seguro y no toca nada más', migrar)

        # ── Las rutas, como ecd_app ──
        db.db_pool.closeall()
        db.db_pool = None
        os.environ['DB_USER'] = 'ecd_app'
        db.init_db_pool()
        from flask import Flask, g
        import routes.pdf_tools as pdf
        import routes.issues as issues
        pdf.guardia_de_recurso = lambda *a, **k: None          # los permisos de carpeta y de obra no son lo que se mide aquí
        permiso_real = pdf._negativa_para_marcar
        pdf._negativa_para_marcar = lambda *a, **k: None
        pdf._puede_ver = lambda *a, **k: True
        app = Flask('ensayo')
        app.register_blueprint(pdf.pdf_tools_bp)
        quien = {'id': A}
        app.before_request(lambda: setattr(g, 'current_user', {'id': quien['id'], 'name': PERSONAS[quien['id']], 'email': 'u%d@x.invalid' % quien['id'],
                                                               'role': 'admin' if quien['id'] == ADMIN else 'user'}))
        cliente = app.test_client()

        def como(uid, metodo, ruta, **cuerpo):
            quien['id'] = uid
            with contextlib.redirect_stdout(ruido), contextlib.redirect_stderr(ruido):
                r = getattr(cliente, metodo)(ruta, **({'json': cuerpo} if metodo != 'get' else {}))
            return r.status_code, r.get_json()

        def lista(uid, version=v2):
            est, d = como(uid, 'get', f'/api/pdf/markups?node_id={plano}&version_id={version}')
            check(est == 200, (est, d))
            return {m['id']: m for m in d['markups']}, d

        def nueva(uid, kind='cloud', version=v2, **mas):
            est, d = como(uid, 'post', '/api/pdf/markups', node_id=plano, model_urn=obra, page=1, kind=kind, version_id=version,
                          geometry={'x': 1, 'y': 2, 'w': 30, 'h': 40}, **mas)
            check(est == 200, (est, d))
            return d['id']

        def crear():
            m = nueva(A)
            check(sql('SELECT created_by, created_by_id FROM pdf_markups WHERE id = %s', (m,)) == [('Juan Pérez', A)], 'cuenta')
            check(lista(A)[0][m]['mia'] is True, 'suya')
            check(m not in lista(B)[0], 'el homónimo ve el borrador')
        caso('el borrador de una persona no lo ve otra que se llama igual', crear)

        def ajeno():
            m, base_ = nueva(A), f'/api/pdf/markups/'
            res = {'cambiar': como(B, 'patch', base_ + str(m), color='#000000')[0], 'publicar': como(B, 'post', f'{base_}{m}/publicar')[0],
                   'borrar': como(B, 'delete', base_ + str(m))[0], 'comentar': como(B, 'post', f'{base_}{m}/comentarios', texto='x')[0],
                   'observar': como(B, 'post', f'{base_}{m}/observacion', titulo='x', responsable_id=OTRO, vence_en='2099-01-15')[0],
                   'leer_observacion': como(B, 'get', f'{base_}{m}/observacion')[0]}
            check(res == {'cambiar': 403, 'publicar': 403, 'borrar': 403, 'comentar': 404, 'observar': 404, 'leer_observacion': 404}, res)
            check(sql('SELECT publicado, style::text FROM pdf_markups WHERE id = %s', (m,))[0][0] is False, 'cambió')
            return res
        caso('ni cambiarla, publicarla, borrarla, comentarla ni observarla', ajeno)

        def propio():
            m, r = nueva(A), '/api/pdf/markups/'
            res = [como(A, 'patch', r + str(m), color='#112233')[0], como(A, 'post', f'{r}{m}/comentarios', texto='hola')[0],
                   como(A, 'post', f'{r}{m}/publicar')[0]]
            visto = lista(B)[0][m]
            check(res == [200, 200, 200] and visto['mia'] is False and visto['publicado'], (res, visto['mia']))
            retirar_ajena, retirar = como(B, 'post', f'{r}{m}/publicar', publicado=False)[0], como(A, 'post', f'{r}{m}/publicar', publicado=False)[0]
            check((retirar_ajena, retirar, como(A, 'delete', r + str(m))[0]) == (403, 200, 200), (retirar_ajena, retirar))
        caso('su autor sí puede todo; publicada, la ven los dos y solo es de uno', propio)

        def viejas_():
            a, b, o = lista(A)[0], lista(B)[0], lista(OTRO)[0]
            check(a[viejas['Juan Pérez']]['mia'] and b[viejas['Juan Pérez']]['mia'], 'la dudosa deja de verse')
            check(o[viejas['Ana Ruiz']]['mia'] and viejas['Ana Ruiz'] not in a and viejas['Quien Ya No Está'] not in o, 'antiguas')
        caso('las antiguas: la segura es de su cuenta y la dudosa sigue como estaba', viejas_)

        def renombrar():
            m = nueva(OTRO)
            PERSONAS[OTRO] = 'Ana Ruiz Soto'
            try:
                visto = lista(OTRO)[0][m]
                check(visto['mia'] and visto['created_by'] == 'Ana Ruiz', visto)
                check(como(OTRO, 'delete', f'/api/pdf/markups/{m}')[0] == 200, 'borrar')
            finally:
                PERSONAS[OTRO] = 'Ana Ruiz'
        caso('quien cambia de nombre conserva sus marcas, con el nombre con el que firmó', renombrar)

        def versiones():
            m = nueva(A, version=v1)
            check([x['marcas'] for x in lista(A)[1]['en_otras_versiones']] == [1], 'la suya no se cuenta')
            check(lista(B)[1]['en_otras_versiones'] == [], 'al homónimo se le cuenta')
            check(como(B, 'post', f'/api/pdf/markups/{m}/llevar')[0] == 404, 'llevar ajena')
            est, d = como(A, 'post', f'/api/pdf/markups/{m}/llevar')
            check(est == 200 and sql('SELECT created_by_id, llevada_de FROM pdf_markups WHERE id = %s', (d['id'],)) == [(A, m)], (est, d))
        caso('las de otra versión: contarlas y llevarlas a la vigente', versiones)

        def citas():
            foto = str(uuid.uuid4())
            sql("INSERT INTO file_nodes(id,model_urn,node_type,name) VALUES (%s,%s,'FILE','FOTO.jpg')", (foto, obra))
            m = nueva(A, 'nube')
            sql("UPDATE pdf_markups SET style = jsonb_build_object('fotos', jsonb_build_array(%s::text)) WHERE id = %s", (foto, m))
            ver = lambda u: len(como(u, 'get', f'/api/pdf/citado-en?node_id={foto}')[1]['citas'])
            check((ver(A), ver(B)) == (1, 0), (ver(A), ver(B)))
        caso('«Citado en» no enseña el borrador del homónimo', citas)

        def enviar():
            ma, mb = nueva(A), nueva(B)
            with app.test_request_context():
                g.current_user = {'id': A, 'name': 'Juan Pérez'}
                with db.get_db_connection() as conn:
                    cur = conn.cursor()
                    hechas = issues._publicar_marcas_del_borrador(cur, {'tipo': issues.iss.OBSERVACION, 'origen_tipo': 'PLANO', 'origen_id': plano,
                                                                        'evidencia': [{'marca': ma}, {'marca': mb}]})
                    mias = {k: v['mia'] for k, v in issues._marcas(cur, [ma, mb]).items()}
                    conn.commit()
            check(hechas == [ma] and mias == {ma: True, mb: False}, (hechas, mias))
        caso('al enviar una incidencia solo se publican las marcas de quien la envía', enviar)

        def del_plano():
            import perimetro_de_obra
            perimetro_de_obra.guardia_de_obra = lambda *a, **k: None
            for u in (A, B, OTRO):
                sql("INSERT INTO project_users(project_id,user_id) VALUES (%s,%s)", (obra, u))
            ma, mb = nueva(A), nueva(B)
            cuerpo = {'titulo': 'Cotas', 'responsable_id': OTRO, 'vence_en': '2099-01-15', 'version_id': v2}
            est, d = como(A, 'post', f'/api/pdf/planos/{plano}/observacion', marcas=[ma, mb], **cuerpo)
            check((est, d.get('code')) == (400, 'MARCA_AJENA'), (est, d))
            est, d = como(A, 'post', f'/api/pdf/planos/{plano}/observacion', marcas=[ma], **cuerpo)
            check(est == 201 and dict(sql('SELECT id, publicado FROM pdf_markups WHERE id IN (%s,%s)', (ma, mb))) == {ma: True, mb: False}, (est, d))
        caso('una incidencia del plano no puede llevarse el borrador del homónimo', del_plano)

        def admin():
            m = nueva(A)
            check(como(ADMIN, 'patch', f'/api/pdf/markups/{m}', color='#000000')[0] == 403, 'cambia lo ajeno')
            check(como(ADMIN, 'delete', f'/api/pdf/markups/{m}')[0] == 200, 'no borra')
        caso('el administrador, como hasta ahora: borra, no cambia', admin)

        # ── La escala fijada a mano (docs/archivos/41), con los permisos de carpeta de verdad ──
        def escalas(uid):
            est, d = como(uid, 'get', f'/api/pdf/calibration?node_id={plano}')
            check(est == 200, (est, d))
            return d['calibrations'], d['puede_fijar']

        def fijar(uid, factor, unidad='m', pagina=1, version=v2):
            return como(uid, 'put', '/api/pdf/calibration', node_id=plano, page=pagina, units_per_pdf=factor, display_unit=unidad,
                        version_id=version)

        def actos():
            return sql("SELECT entity_id, performed_by, details FROM activity_log WHERE action = 'set_plan_scale' ORDER BY id")

        def escala_con_permiso():
            pdf._negativa_para_marcar = permiso_real
            puede = [escalas(u)[1] for u in (EDITA, MARCA, ADMIN, OTRO)]
            check(puede == [True, False, True, False], puede)
            antes = sql('SELECT * FROM pdf_calibrations')
            est, d = fijar(MARCA, 0.05)
            check(est == 403 and 'escala' in d['error'], (est, d))
            check(sql('SELECT * FROM pdf_calibrations') == antes and not actos(), 'cambió sin permiso')
            return {'aviso': d['error']}
        caso('la escala la fija quien puede editar en la carpeta; quien solo marca, no', escala_con_permiso)

        def escala_con_historia():
            c = escalas(EDITA)[0]['1']
            check((c['por'], c['version_id'], c['anterior']) == ('Ana Ruiz', None, None), c)
            est, d = fijar(EDITA, 0.035278, version=v1)
            c = d['calibration']
            check(est == 200 and (c['por'], c['version_id'], c['version_number']) == ('Eva Edita', v1, 1), d)
            check((c['anterior']['por'], c['anterior']['units_per_pdf']) == ('Ana Ruiz', 0.0176389), c)
            check(escalas(MARCA)[0]['1'] == c, 'los demás leen otra cosa')
            d = fijar(EDITA, 0.035278)[1]['calibration']               # la misma escala, comprobada en la vigente
            check(d['version_number'] == 2 and d['anterior']['por'] == 'Ana Ruiz', d)
            d = fijar(EDITA, 7.0, 'cm')[1]['calibration']
            check(d['anterior']['units_per_pdf'] == 0.035278 and d['anterior']['por'] == 'Eva Edita', d)
            a = actos()
            check(len(a) == 3 and all(x[0] == plano and x[1] == 'u8@x.invalid' for x in a), a)
            check([x[2]['escala']['units_per_pdf'] for x in a] == [0.035278, 0.035278, 7.0] and a[0][2]['usuario_id'] == EDITA, a)
        caso('queda quién, cuándo, en qué versión y cuál había; el historial entero, en la actividad', escala_con_historia)

        def escala_mala():
            antes = sql('SELECT * FROM pdf_calibrations')
            for factor, unidad, pagina in ((0, 'm', 1), (-1, 'm', 1), ('NaN', 'm', 1), ('Infinity', 'm', 1), ('x', 'm', 1),
                                           (1, 'pulgadas', 1), (1, 'm', 0), (1, 'm', 'x')):
                check(fijar(EDITA, factor, unidad, pagina)[0] == 400, (factor, unidad, pagina))
            check(sql('SELECT * FROM pdf_calibrations') == antes and len(actos()) == 3, 'guardó algo')
        caso('una escala imposible no se guarda', escala_mala)

        def escala_o_nada():
            antes, real = sql('SELECT * FROM pdf_calibrations'), pdf.registrar_actividad

            def falla(*a, **k):
                raise RuntimeError('sin registro')
            pdf.registrar_actividad = falla
            try:
                check(fijar(EDITA, 0.5)[0] == 500, 'dijo que sí')
            finally:
                pdf.registrar_actividad = real
            check(sql('SELECT * FROM pdf_calibrations') == antes, 'cambió sin dejar rastro')
        caso('si no se puede dejar constancia, la escala no cambia', escala_o_nada)

        def abierta():
            import routes.documents as documents
            f = documents._version_abierta
            uno, dos = {'id': v1, 'version_number': 1}, {'id': v2, 'version_number': 2}
            check(f(plano, v1) == {'version': uno, 'vigente': dos}, f(plano, v1))
            check(f(plano, '') == f(plano, v2) == {'version': dos, 'vigente': dos}, f(plano, ''))
            check(f(str(uuid.uuid4()), v1) == {} and f('no-es-un-id', '') == {}, 'inventó una versión')
        caso('la vista rápida sabe qué versión abre y cuál es la vigente', abierta)

        def vuelta():
            db.db_pool.closeall()
            n, e = sql('SELECT count(*) FROM pdf_markups'), sql('SELECT page, units_per_pdf, updated_by FROM pdf_calibrations')
            r = psql(ROLLBACK)
            check(r.returncode == 0 and sql('SELECT count(*) FROM pdf_markups') == n, r.stderr[-300:])
            check(sql('SELECT page, units_per_pdf, updated_by FROM pdf_calibrations') == e, 'perdió la escala')
            check(psql(MIG).returncode == 0, 'reaplicar')
        caso('la vuelta atrás no pierde marcas y se puede volver a aplicar', vuelta)
        informe['veredicto'] = 'PASS' if all(c['estado'] == 'PASS' for c in informe['casos']) else 'FAIL'
        if informe['veredicto'] == 'FAIL':
            informe['registro'] = ruido.getvalue()[-1500:]
    except Exception as e:
        informe.update(veredicto='FAIL', error=f'{type(e).__name__}: {str(e)[:900]}')
    finally:
        if arrancado:
            pg('pg_ctl.exe', '-D', datos, '-m', 'immediate', '-w', 'stop', capturar=False)
        shutil.rmtree(carpeta, ignore_errors=True)
    print(json.dumps(informe, ensure_ascii=False, indent=1, default=str))
    return 0 if informe['veredicto'] == 'PASS' else 1


if __name__ == '__main__':
    sys.exit(main())
