"""CAPA «PLATA» DEL INVENTARIO: lo que ALEPHIA INTERPRETA de los datos crudos, calculado al servir (29-nov-2026,
docs/rendimiento/11 §«Solución de fondo»).

Arquitectura por capas (la «medallón» de la ingeniería de datos: bronce / plata / oro):
  BRONCE  lo que llegó de Autodesk, guardado una vez y SELLADO (inventory_identity_b1.snapshots/occurrences).
          Nunca se reescribe por mejorar una regla: una versión tiene un inventario, y su huella no cambia.
  PLATA   este módulo. Reglas que interpretan el bronce y MEJORAN con el tiempo. Se aplican a cada fila al servirla,
          así que una mejora llega a TODOS los modelos, viejos y nuevos, sin reextraer ni subir versiones.
  ORO     lo que consumen Filtros, Planilla y Tablero.

Por qué así (lo vivido el 29-nov-2026): la categoría de los NWC se arregló primero AL EXTRAER, y el PL de Sechura no
pudo reextraerse: «Esta versión ya tiene su inventario extraído, y no se reemplaza» (el bronce está sellado, y debe
estarlo). Reemplazar inventarios sellados uno a uno no escala ni es seguro.

REGLA DE ESTE MÓDULO: una regla solo puede MIRAR la fila y escribir campos DERIVADOS; no borra ni cambia datos de la
fuente ni datos de usuario. Toda regla nueva o cambiada sube VERSION_DE_REGLAS: entra en la huella de versión del
inventario (inventory_http._revision_state), y con ella se renuevan la caché del servidor y la del navegador.

Sin Flask ni base de datos: tests/test_categoria_navisworks.py.
"""

VERSION_DE_REGLAS = 2   # 1: categoría de Navisworks · 2: ejes MEP de Navisworks fuera

# ── Regla 1 · Categoría de las piezas de Navisworks (NWC/NWD) ───────────────────────────────────────────────────
# La categoría que se guarda al extraer («el segundo nodo del árbol») es la buena en un RVT traducido directo, donde
# ese nodo ES la categoría. En un NWC el árbol es NWC → archivo RVT → NIVEL → categoría → familia → tipo → elemento
# → sólido, y ese nodo es el nivel: el PL de Sechura mostraba «Primer Nivel» y «<Sin nivel>» como «Revit Category».
# Navisworks deja la categoría real en el ELEMENTO («Componente», en inglés «Element»), que las piezas heredan al
# extraer. Solo Navisworks escribe en cada nodo «Item › Source File» e «Item › Icon»: así se reconoce sin adivinar,
# y un RVT traducido directo no la tiene, así que esta regla nunca lo toca.
CATEGORIA_EN_NAVISWORKS = (
    ('Componente', 'Categoría'), ('Element', 'Category'), ('Elemento', 'Categoría'),
    ('Tipo de Revit', 'Categoría'), ('Revit Type', 'Category'),
)


def es_de_navisworks(props):
    item = props.get('Item') if isinstance(props, dict) else None
    return isinstance(item, dict) and bool(str(item.get('Source File') or '').strip()) \
        and bool(str(item.get('Icon') or '').strip())


def categoria_de_navisworks(props):
    """La categoría de Revit que Navisworks dejó en el elemento, o None si no la exportó."""
    for grupo, campo in CATEGORIA_EN_NAVISWORKS:
        g = props.get(grupo)
        if isinstance(g, dict):
            v = str(g.get(campo) or '').strip()
            if v and v != '(Unassigned)':
                return v
    return None


def _regla_categoria_navisworks(props):
    if not es_de_navisworks(props):
        return
    categoria = categoria_de_navisworks(props)
    if not categoria:
        return                                   # NWC exportado sin propiedades: sin dato no se inventa
    from routes.inventory import normalize_revit_category   # la misma normalización que Revit («Tuberías» → «Pipes»)
    grupo = props.get('__category__')
    if not isinstance(grupo, dict):
        grupo = {}
        props['__category__'] = grupo
    grupo['__category__'] = normalize_revit_category(categoria)


# ── Regla 2 · Los EJES de tuberías y accesorios de Navisworks no son piezas ─────────────────────────────────────
# Revit genera para cada tubería, conexión o conducto su LÍNEA DE EJE como elemento aparte, con los parámetros del
# elemento copiados: si cuentan, la Planilla mide dos veces. En un RVT traducido directo ya se descartan al extraer
# (ejes_mep.py). En un NWC llegan en una categoría propia («Eje») y se colaban. Medido el 29-nov-2026 en el PL de
# Sechura (83.501 filas): 31.609 ejes, todos y solo ellos con «Category › BuiltInCategory» terminado en
# «CenterLine» (17.609 OST_PipeCurvesCenterLine + 14.000 OST_PipeFittingCenterLine); ninguna otra categoría tenía
# uno. Ese identificador es el interno de Revit, igual en cualquier idioma: más seguro que la palabra «Eje».
# Solo se mira en filas de Navisworks: un RVT no pasa nunca por aquí. Fuera de lo SERVIDO, no del inventario
# guardado (el bronce no se toca).
def es_eje_de_navisworks(props):
    if not es_de_navisworks(props):
        return False
    grupo = props.get('Category')
    valor = str(grupo.get('BuiltInCategory') or '').strip() if isinstance(grupo, dict) else ''
    return valor.lower().endswith('centerline')


REGLAS = (_regla_categoria_navisworks,)


def derivar_fila(row):
    """Aplica las reglas a una fila servida (la de InventoryIdentityRepository.iter_inventory).

    Devuelve la fila, o None si no debe servirse (un eje MEP de Navisworks). Quien sirve la salta.
    """
    props = row.get('properties') if isinstance(row, dict) else None
    if isinstance(props, dict):
        if es_eje_de_navisworks(props):
            return None
        for regla in REGLAS:
            regla(props)
    return row
