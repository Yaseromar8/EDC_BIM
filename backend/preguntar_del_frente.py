"""PREGUNTAR POR FRENTE, compartido con el equipo (10-dic-2026, docs/visor/91 §4, migración 55).

Preguntar guarda por frente su ESTÁNDAR de parámetros, los SINÓNIMOS de obra y las frases APRENDIDAS («frase → ficha»),
y anota las frases que acabaron en «no entendí». Hasta la 55 vivía en el navegador de cada uno; aquí se guarda para el
equipo del frente.

Las fichas, los sinónimos y el estándar NO se interpretan aquí: el visor los valida contra el frente de hoy cada vez que
los usa (lib/preguntar/ficha.js, estandar.js). El servidor solo comprueba la FORMA y el TAMAÑO de lo que guarda.

Quién: leer, cualquiera con acceso a la obra; anotar una frase no entendida, también (es lo que pasa al preguntar);
cambiar el estándar, los sinónimos o lo aprendido, y quitar una frase de la lista, solo el administrador de la obra:
cambia lo que ve todo el equipo. Sin la migración 55: leer dice `servidor: false` y escribir responde 503
MIGRATION_MISSING (el visor sigue en el navegador).
"""
import hashlib
import json

TIPOS = ('estandar', 'sinonimos', 'aprendidas')
MAX_BYTES = 2 * 1024 * 1024
MAX_REGLAS = 5000
MAX_ENTRADAS = 2000
MAX_TEXTO = 300
MAX_NO_ENTENDIDAS = 200
MAX_PASOS = 30        # fichas y cuentas de una frase aprendida de Claude (docs/visor/93 §4)
HISTORIAL = 10


class Negativa(Exception):
    def __init__(self, codigo, mensaje, estado=400):
        super().__init__(mensaje)
        self.codigo, self.mensaje, self.estado = codigo, mensaje, estado


def tablas_existen(cur):
    cur.execute("SELECT to_regclass('public.preguntar_del_frente'), to_regclass('public.preguntar_no_entendidas')")
    fila = cur.fetchone()
    return bool(fila and fila[0] and fila[1])


def _exigir_tablas(cur):
    if not tablas_existen(cur):
        raise Negativa('MIGRATION_MISSING', 'Falta la migración 55 (preguntar_del_frente) en esta base.', 503)


def _texto(v, campo):
    if not isinstance(v, str) or not v.strip() or len(v) > MAX_TEXTO:
        raise Negativa('CONTENIDO_INVALIDO', f'{campo} no válido.')
    return v.strip()


def validar(tipo, contenido):
    """(contenido, n) listo para guardar, o Negativa. `None` = quitar (se guarda como versión vacía)."""
    if tipo not in TIPOS:
        raise Negativa('TIPO_INVALIDO', 'Tipo no válido.')
    if contenido is None:
        return None, 0
    if len(json.dumps(contenido, ensure_ascii=False).encode('utf-8')) > MAX_BYTES:
        raise Negativa('DEMASIADO_GRANDE', 'Es demasiado grande para guardarlo (más de 2 MB).', 413)
    if not isinstance(contenido, dict):
        raise Negativa('CONTENIDO_INVALIDO', 'Contenido no válido.')
    if tipo == 'estandar':
        reglas = contenido.get('reglas')
        if not isinstance(reglas, list) or not reglas:
            raise Negativa('CONTENIDO_INVALIDO', 'El estándar no tiene reglas.')
        if len(reglas) > MAX_REGLAS:
            raise Negativa('DEMASIADAS_REGLAS', f'El estándar admite hasta {MAX_REGLAS} reglas.')
        for r in reglas:
            if not isinstance(r, dict):
                raise Negativa('CONTENIDO_INVALIDO', 'Regla no válida.')
            _texto(r.get('categoria'), 'Categoría')
            _texto(r.get('parametro'), 'Parámetro')
        return contenido, len(reglas)
    if len(contenido) > MAX_ENTRADAS:
        raise Negativa('DEMASIADAS_ENTRADAS', f'Se admiten hasta {MAX_ENTRADAS}.')
    for clave, valor in contenido.items():
        _texto(clave, 'Palabra' if tipo == 'sinonimos' else 'Frase')
        if tipo == 'sinonimos':
            if not isinstance(valor, list) or not valor or len(valor) > 50:
                raise Negativa('CONTENIDO_INVALIDO', f'Sinónimo «{clave}» no válido.')
            for c in valor:
                _texto(c, 'Categoría')
        elif not isinstance(valor, dict) or not isinstance(valor.get('ficha'), dict) or not valor['ficha'].get('accion'):
            raise Negativa('CONTENIDO_INVALIDO', f'Frase aprendida «{clave}» sin ficha.')
        elif valor.get('pasos') is not None:
            _pasos(valor['pasos'], clave)
    return contenido, len(contenido)


def _pasos(pasos, clave):
    """Las fichas de una frase aprendida de Claude. Se guardan las fichas, nunca la cifra ni la lista de elementos."""
    mal = Negativa('CONTENIDO_INVALIDO', f'Frase aprendida «{clave}» con pasos no válidos.')
    if not isinstance(pasos, list) or not 1 <= len(pasos) <= MAX_PASOS:
        raise mal
    for p in pasos:
        if not isinstance(p, dict) or set(p) - {'nombre', 'ficha', 'calculo'} or not isinstance(p.get('nombre'), str):
            raise mal
        ficha, calculo = p.get('ficha'), p.get('calculo')
        if (ficha is None) == (calculo is None):
            raise mal
        if calculo is not None:
            if not isinstance(calculo, dict) or not calculo.get('op') or not isinstance(calculo.get('de'), list):
                raise mal
            continue
        if not isinstance(ficha, dict) or not ficha.get('accion'):
            raise mal
        filtros = ficha.get('filtros') or []
        if not isinstance(filtros, list) or any(not isinstance(f, dict) or 'claves' in f for f in filtros):
            raise mal


def huella(contenido):
    return hashlib.sha256(json.dumps(contenido, ensure_ascii=False, sort_keys=True, separators=(',', ':'))
                          .encode('utf-8')).hexdigest()


def _fecha(v):
    return v.isoformat() if hasattr(v, 'isoformat') else v


def leer(cur, scope):
    """{servidor, vigentes: {tipo: {version, contenido, n, creado_en, creado_por} | None}, versiones, no_entendidas}."""
    if not tablas_existen(cur):
        return {'servidor': False, 'vigentes': {t: None for t in TIPOS}, 'versiones': {t: [] for t in TIPOS},
                'no_entendidas': []}
    cur.execute("""SELECT p.tipo, p.version, p.contenido, p.n, p.creado_en, u.name
                     FROM preguntar_del_frente p LEFT JOIN users u ON u.id = p.creado_por
                    WHERE p.scope_id = %s AND p.vigente""", (scope,))
    vigentes = {t: None for t in TIPOS}
    for tipo, version, contenido, n, creado_en, nombre in cur.fetchall():
        if isinstance(contenido, str):
            contenido = json.loads(contenido)
        vigentes[tipo] = {'version': version, 'contenido': contenido, 'n': n, 'creado_en': _fecha(creado_en),
                          'creado_por': nombre or ''}
    cur.execute("""SELECT tipo, version, n, creado_en, nombre, vigente FROM (
                       SELECT p.tipo, p.version, p.n, p.creado_en, u.name AS nombre, p.vigente,
                              row_number() OVER (PARTITION BY p.tipo ORDER BY p.version DESC) AS fila
                         FROM preguntar_del_frente p LEFT JOIN users u ON u.id = p.creado_por
                        WHERE p.scope_id = %s) x
                    WHERE fila <= %s ORDER BY tipo, version DESC""", (scope, HISTORIAL))
    versiones = {t: [] for t in TIPOS}
    for tipo, version, n, creado_en, nombre, vigente in cur.fetchall():
        versiones[tipo].append({'version': version, 'n': n, 'creado_en': _fecha(creado_en), 'creado_por': nombre or '',
                                'vigente': bool(vigente)})
    cur.execute("""SELECT frase, dudas, veces, ultima FROM preguntar_no_entendidas
                    WHERE scope_id = %s ORDER BY ultima DESC LIMIT %s""", (scope, MAX_NO_ENTENDIDAS))
    no_entendidas = [{'frase': f, 'dudas': list(d or []), 'veces': v, 'ultima': _fecha(u)}
                     for f, d, v, u in cur.fetchall()]
    return {'servidor': True, 'vigentes': vigentes, 'versiones': versiones, 'no_entendidas': no_entendidas}


def guardar(cur, scope, tipo, contenido, usuario_id):
    """Guarda como versión nueva y vigente. Lo mismo que ya está no crea otra. Devuelve {version, sin_cambios}."""
    _exigir_tablas(cur)
    contenido, n = validar(tipo, contenido)
    h = huella(contenido)
    # Dos guardados a la vez del mismo frente y tipo: uno espera al otro (la versión no se repite).
    cur.execute('SELECT pg_advisory_xact_lock(hashtextextended(%s, 0))', (f'preguntar_del_frente:{scope}:{tipo}',))
    cur.execute("SELECT version, huella FROM preguntar_del_frente WHERE scope_id = %s AND tipo = %s AND vigente",
                (scope, tipo))
    actual = cur.fetchone()
    if (actual and actual[1] == h) or (not actual and contenido is None):
        return {'version': actual[0] if actual else None, 'sin_cambios': True}
    cur.execute("""UPDATE preguntar_del_frente SET vigente = false, retirado_por = %s, retirado_en = now()
                    WHERE scope_id = %s AND tipo = %s AND vigente""", (usuario_id, scope, tipo))
    cur.execute("SELECT COALESCE(MAX(version), 0) + 1 FROM preguntar_del_frente WHERE scope_id = %s AND tipo = %s",
                (scope, tipo))
    version = int(cur.fetchone()[0])
    cur.execute("""INSERT INTO preguntar_del_frente (scope_id, tipo, version, contenido, n, huella, creado_por)
                   VALUES (%s, %s, %s, %s, %s, %s, %s)""",
                (scope, tipo, version, None if contenido is None else json.dumps(contenido, ensure_ascii=False),
                 n, h, usuario_id))
    return {'version': version, 'sin_cambios': False}


def restaurar(cur, scope, tipo, version, usuario_id):
    """Vuelve a dejar vigente lo que tenía una versión anterior (como versión nueva: el historial no se reescribe)."""
    _exigir_tablas(cur)
    if tipo not in TIPOS:
        raise Negativa('TIPO_INVALIDO', 'Tipo no válido.')
    cur.execute("SELECT contenido FROM preguntar_del_frente WHERE scope_id = %s AND tipo = %s AND version = %s",
                (scope, tipo, int(version)))
    fila = cur.fetchone()
    if not fila:
        raise Negativa('NO_EXISTE', 'Esa versión no existe en este frente.', 404)
    contenido = json.loads(fila[0]) if isinstance(fila[0], str) else fila[0]
    return guardar(cur, scope, tipo, contenido, usuario_id)


def anotar_no_entendida(cur, scope, clave, frase, dudas, usuario_id):
    """Una frase que acabó en «no entendí»: una fila por frase normalizada (`clave`, la calcula el visor)."""
    _exigir_tablas(cur)
    clave, frase = _texto(clave, 'Frase'), _texto(frase, 'Frase')
    if not isinstance(dudas, list):
        dudas = []
    dudas = [d.strip()[:80] for d in dudas if isinstance(d, str) and d.strip()][:10]
    cur.execute("""INSERT INTO preguntar_no_entendidas (scope_id, clave, frase, dudas, ultimo_por)
                   VALUES (%s, %s, %s, %s, %s)
                   ON CONFLICT (scope_id, clave) DO UPDATE
                      SET veces = preguntar_no_entendidas.veces + 1, ultima = now(), frase = EXCLUDED.frase,
                          ultimo_por = EXCLUDED.ultimo_por,
                          dudas = (SELECT COALESCE(array_agg(DISTINCT d), '{}') FROM (
                                     SELECT unnest(preguntar_no_entendidas.dudas || EXCLUDED.dudas) AS d LIMIT 10) x)""",
                (scope, clave, frase, dudas, usuario_id))
    # La lista no crece sin fin: se quedan las 200 más recientes del frente.
    cur.execute("""DELETE FROM preguntar_no_entendidas WHERE scope_id = %s AND id NOT IN (
                       SELECT id FROM preguntar_no_entendidas WHERE scope_id = %s ORDER BY ultima DESC, id DESC LIMIT %s)""",
                (scope, scope, MAX_NO_ENTENDIDAS))


def quitar_no_entendida(cur, scope, clave):
    _exigir_tablas(cur)
    cur.execute("DELETE FROM preguntar_no_entendidas WHERE scope_id = %s AND clave = %s", (scope, _texto(clave, 'Frase')))
