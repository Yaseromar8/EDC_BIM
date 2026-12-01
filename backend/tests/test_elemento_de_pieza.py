"""A qué elemento pertenece cada pieza (docs/visor/81). Los árboles son los medidos en los NWC del hospital."""
import elemento_de_pieza as E


def arbol(nodos):
    """nodos: {id: (padre, externalId, propiedades propias)} -> funciones para la regla."""
    padre = {k: v[0] for k, v in nodos.items()}

    def antepasados(i):
        out, p = [], padre.get(i)
        while p is not None:
            out.append(p)
            p = padre.get(p)
        return out

    def elemento(i):
        return E.elemento_de_pieza(nodos[i][2], nodos[i][1], antepasados(i),
                                   lambda n: nodos[n][2] if n in nodos else {}, lambda n: nodos[n][1] if n in nodos else None)
    return elemento


item = lambda icono, **mas: {'Item': {'Icon': icono, **mas}}
con_id = lambda icono, eid, **mas: {**item(icono), 'Id': {'IntegerValue': eid}, **mas}

# El cartel del AR: File → Collection (RVT vinculado) → Layer → Collection ×3 → Composite (EL ELEMENTO, con Id)
#   → Insert Group → Composite → Geometry ×3 (una por material).
CARTEL = {
    1: (None, '', item('File')),
    9: (1, '7', item('Collection')),
    96818: (9, '7/1', item('Layer')),
    97889: (96818, '7/1/1', item('Collection')),
    98090: (97889, '7/1/1/4', item('Collection')),
    98883: (98090, '7/1/1/4/4', item('Collection')),
    98909: (98883, '7/1/1/4/4/0', con_id('Composite Object', 2182502, Tipo={'Nombre': 'SI_07-293C'})),
    98911: (98909, '7/1/1/4/4/0/0', item('Insert Group')),
    98912: (98911, '7/1/1/4/4/0/0/0', item('Composite Object')),
    98913: (98912, '7/1/1/4/4/0/0/0/0', {**item('Geometry', Name='PANTONE NEGRO'), 'Material de Revit': {'Name': 'Negro'}}),
    98914: (98912, '7/1/1/4/4/0/0/0/1', item('Geometry', Name='BLANCO')),
    98915: (98912, '7/1/1/4/4/0/0/0/2', item('Geometry', Name='ACRILICO')),
}


def test_las_tres_piezas_del_cartel_son_un_elemento():
    el = arbol(CARTEL)
    assert {el(98913), el(98914), el(98915)} == {'7/1/1/4/4/0'}


def test_mismo_id_en_otro_rvt_vinculado_es_otro_elemento():
    # En PL, el ElementId 2182502 es también un codo de otro RVT vinculado.
    nodos = dict(CARTEL)
    nodos.update({
        2: (1, '2', item('Collection')),
        3: (2, '2/0', item('Layer')),
        4: (3, '2/0/1', con_id('Composite Object', 2182502)),
        5: (4, '2/0/1/0', item('Geometry')),
    })
    el = arbol(nodos)
    assert el(5) == '2/0/1' and el(98913) == '7/1/1/4/4/0'


def test_familia_anidada_con_su_propio_id_es_su_propio_elemento():
    nodos = dict(CARTEL)
    nodos.update({
        200: (98909, '7/1/1/4/4/0/1', con_id('Composite Object', 999)),   # anidada compartida, con su Id
        201: (200, '7/1/1/4/4/0/1/0', item('Geometry')),
    })
    el = arbol(nodos)
    assert el(201) == '7/1/1/4/4/0/1' and el(98913) == '7/1/1/4/4/0'


def test_sin_ningun_id_en_la_rama_la_pieza_es_el_elemento():
    # Un RVT directo, un DWG o un IFC: sin «Id › IntegerValue»; como hasta ahora, una fila por hoja.
    nodos = {1: (None, 'raiz', {}), 2: (1, 'muros', {'Datos de identidad': {'Nombre de tipo': 'M1'}}),
             3: (2, 'muro-a', {'Cotas': {'Área': 4}}), 4: (2, 'muro-b', {'Cotas': {'Área': 5}})}
    el = arbol(nodos)
    assert el(3) == 'muro-a' and el(4) == 'muro-b'


def test_no_sube_por_encima_de_una_coleccion():
    # Un Id en una colección (p. ej. «ID de elemento» de un nivel) no convierte la colección en elemento.
    nodos = {1: (None, '', item('File')), 2: (1, '2', con_id('Layer', 77)), 3: (2, '2/0', item('Geometry'))}
    assert arbol(nodos)(3) == '2/0'


def test_la_pieza_con_su_propio_id_es_su_elemento():
    nodos = {1: (None, '', item('File')), 2: (1, '2/0', con_id('Geometry', 5))}
    assert arbol(nodos)(2) == '2/0'


def test_valores_en_lista_y_vacios():
    assert E.tiene_id_de_revit({'Id': {'IntegerValue': ['', 12]}})
    assert not E.tiene_id_de_revit({'Id': {'IntegerValue': ['', None]}})
    assert not E.tiene_id_de_revit({'Id': {'IntegerValue': ''}})
    assert not E.tiene_id_de_revit({'Id': 'x'}) and not E.tiene_id_de_revit(None)
    assert E.icono({'Item': {'Icon': ['Composite Object']}}) == 'Composite Object'


def test_elemento_sin_external_id_cae_en_la_pieza():
    nodos = {1: (None, '', item('File')), 2: (1, None, con_id('Composite Object', 3)), 3: (2, '2/0/0', item('Geometry'))}
    assert arbol(nodos)(3) == '2/0/0'
