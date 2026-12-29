"""¿DE QUIÉN ES UNA MARCA DE PDF? De la CUENTA que la dibujó (migración 57, docs/archivos/40).

Hasta la 57 la marca solo guardaba el NOMBRE de su autor y las reglas comparaban nombres: dos personas que se llaman igual
veían los borradores la una de la otra y podían cambiarlos, publicarlos o borrarlos. `created_by` sigue siendo el nombre con
el que se firmó, para enseñarlo; quien decide es `created_by_id`.

Una marca sin cuenta (anterior a la 57 y con un nombre que llevan varias cuentas, o ninguna) se rige como hasta ahora, por el
nombre: no se adivina de quién es ni se le quita a nadie.
"""


def es_mia_sql(alias=''):
    """La condición, con dos huecos que rellena `de(usuario)`."""
    a = alias + '.' if alias else ''
    return '(%screated_by_id = %%s OR (%screated_by_id IS NULL AND %screated_by = %%s))' % (a, a, a)


def de(usuario):
    """[cuenta, nombre] para `es_mia_sql`. Sin nombre, NULL: no casa con nada."""
    u = usuario or {}
    return [u.get('id'), u.get('name') or None]


def es_mia(cuenta, nombre, usuario):
    """La misma regla con los datos ya leídos."""
    yo, mi_nombre = de(usuario)
    if cuenta is not None:
        return yo is not None and int(cuenta) == int(yo)
    return bool(mi_nombre) and nombre == mi_nombre
