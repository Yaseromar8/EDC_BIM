"""CONJUNTOS DE MODELOS POR FRENTE (29-nov-2026, docs/visor/78, migración 54).

Con el hospital entero cargado (13 NWC, 692.447 fragmentos) la imagen tarda 0,2–3,8 s en completarse tras cada
movimiento; con 4 modelos, ~0,08 s (docs/visor/77). Lo estándar (ACC, Tandem) es trabajar con un CONJUNTO de modelos
(por disciplina) y no con la federación entera. Un conjunto es un nombre y la lista de `model_id` del frente
(model_config: estables al actualizar la versión de un modelo). Uno por frente puede ser el «por defecto»: con el que
abre el visor quien no ha elegido otro.

Quién: ver y guardar conjuntos, cualquiera con acceso a la obra (guardia_de_obra); marcar el «por defecto» del frente,
solo su administrador. Sin la migración 54: listar devuelve [] (el visor carga todo, como antes) y escribir responde
503 MIGRATION_MISSING.
"""

MAX_NOMBRE = 80
MAX_MODELOS = 500
MAX_ID = 100


class Negativa(Exception):
    def __init__(self, codigo, mensaje, estado=400):
        super().__init__(mensaje)
        self.codigo, self.mensaje, self.estado = codigo, mensaje, estado


def tabla_existe(cur):
    cur.execute("SELECT to_regclass('public.conjuntos_de_modelos')")
    fila = cur.fetchone()
    return bool(fila and fila[0])


def _exigir_tabla(cur):
    if not tabla_existe(cur):
        raise Negativa('MIGRATION_MISSING', 'Falta la migración 54 (conjuntos_de_modelos) en esta base.', 503)


def listar(cur, scope):
    """Los conjuntos del frente, por nombre. Sin la tabla: lista vacía (el visor carga todos los modelos)."""
    if not tabla_existe(cur):
        return []
    cur.execute("""SELECT id, nombre, modelos, por_defecto FROM conjuntos_de_modelos
                   WHERE scope_id = %s ORDER BY lower(nombre), id""", (scope,))
    return [{'id': int(r[0]), 'nombre': r[1], 'modelos': list(r[2] or []), 'porDefecto': bool(r[3])}
            for r in cur.fetchall()]


def validar(nombre, modelos):
    """El nombre limpio y la lista de modelos sin repetidos, en su orden; o Negativa."""
    if not isinstance(nombre, str) or not nombre.strip():
        raise Negativa('NOMBRE_VACIO', 'Ponle un nombre al conjunto.')
    nombre = ' '.join(nombre.split())
    if len(nombre) > MAX_NOMBRE:
        raise Negativa('NOMBRE_LARGO', f'El nombre admite hasta {MAX_NOMBRE} caracteres.')
    if not isinstance(modelos, list) or not modelos:
        raise Negativa('SIN_MODELOS', 'Un conjunto necesita al menos un modelo.')
    vistos, limpios = set(), []
    for m in modelos:
        if not isinstance(m, (str, int)) or isinstance(m, bool):
            raise Negativa('MODELO_INVALIDO', 'Lista de modelos no válida.')
        m = str(m).strip()
        if not m or len(m) > MAX_ID:
            raise Negativa('MODELO_INVALIDO', 'Lista de modelos no válida.')
        if m not in vistos:
            vistos.add(m)
            limpios.append(m)
    if len(limpios) > MAX_MODELOS:
        raise Negativa('DEMASIADOS_MODELOS', f'Un conjunto admite hasta {MAX_MODELOS} modelos.')
    return nombre, limpios


def _modelos_del_frente(cur, scope):
    cur.execute("SELECT model_id FROM model_config WHERE app_project_id = %s", (scope,))
    return {str(r[0]) for r in cur.fetchall()}


def guardar(cur, scope, usuario_id, nombre, modelos, conjunto_id=None):
    """Crea (sin id) o cambia (con id) un conjunto del frente. Solo modelos de ESTE frente. Devuelve el id."""
    _exigir_tabla(cur)
    nombre, modelos = validar(nombre, modelos)
    ajenos = [m for m in modelos if m not in _modelos_del_frente(cur, scope)]
    if ajenos:
        raise Negativa('MODELO_AJENO', 'Hay modelos que no son de este frente.')
    cur.execute("SELECT id FROM conjuntos_de_modelos WHERE scope_id = %s AND lower(nombre) = lower(%s)",
                (scope, nombre))
    repetido = cur.fetchone()
    if repetido and (conjunto_id is None or int(repetido[0]) != int(conjunto_id)):
        raise Negativa('NOMBRE_REPETIDO', f'Ya hay un conjunto «{nombre}» en este frente.', 409)
    if conjunto_id is None:
        cur.execute("""INSERT INTO conjuntos_de_modelos (scope_id, nombre, modelos, creado_por, actualizado_por)
                       VALUES (%s, %s, %s, %s, %s) RETURNING id""",
                    (scope, nombre, modelos, usuario_id, usuario_id))
        return int(cur.fetchone()[0])
    cur.execute("""UPDATE conjuntos_de_modelos SET nombre = %s, modelos = %s, actualizado_por = %s,
                          actualizado_en = now()
                   WHERE id = %s AND scope_id = %s RETURNING id""",
                (nombre, modelos, usuario_id, int(conjunto_id), scope))
    fila = cur.fetchone()
    if not fila:
        raise Negativa('NO_EXISTE', 'Ese conjunto no existe en este frente.', 404)
    return int(fila[0])


def borrar(cur, scope, conjunto_id):
    _exigir_tabla(cur)
    cur.execute("DELETE FROM conjuntos_de_modelos WHERE id = %s AND scope_id = %s RETURNING id",
                (int(conjunto_id), scope))
    if not cur.fetchone():
        raise Negativa('NO_EXISTE', 'Ese conjunto no existe en este frente.', 404)


def poner_por_defecto(cur, scope, conjunto_id):
    """Marca el conjunto por defecto del frente (o ninguno, con None). Uno solo: se quita el anterior antes."""
    _exigir_tabla(cur)
    cur.execute("UPDATE conjuntos_de_modelos SET por_defecto = false WHERE scope_id = %s AND por_defecto", (scope,))
    if conjunto_id is None:
        return
    cur.execute("UPDATE conjuntos_de_modelos SET por_defecto = true WHERE id = %s AND scope_id = %s RETURNING id",
                (int(conjunto_id), scope))
    if not cur.fetchone():
        raise Negativa('NO_EXISTE', 'Ese conjunto no existe en este frente.', 404)
