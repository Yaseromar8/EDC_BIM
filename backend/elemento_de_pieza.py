# -*- coding: utf-8 -*-
"""A QUÉ ELEMENTO PERTENECE CADA PIEZA (30-nov-2026, docs/visor/81).

Un NWC exportado de Revit guarda cada elemento así (medido en los cuatro NWC del hospital):

    File → Collection (RVT vinculado) → Layer (nivel) → Collection (categoría/familia/tipo)
      → Composite Object   ← EL ELEMENTO: lleva sus propiedades de Revit, entre ellas «Id › IntegerValue»
          → Insert Group → Composite Object
              → Geometry   ← una PIEZA por material: solo trae «Item» y «Material de Revit»

El extractor guarda las piezas (las hojas del árbol) con las propiedades de sus antepasados copiadas: un elemento
partido en tres piezas eran tres filas, y la Planilla lo contaba tres veces (hospital, 4 modelos: 151.259 filas para
114.160 elementos; 101.014 filas con código de partida para 77.252 elementos).

El ElementId de Revit NO identifica al elemento dentro de un NWC: un NWC junta varios RVT vinculados y cada uno numera
por su cuenta (en PL, el 2182502 es una válvula y un codo). Tampoco basta «vínculo + ElementId» con las filas guardadas
(ME: 9.454 filas mal agrupadas). Hace falta el árbol, y el árbol solo lo tiene la extracción. La regla:

    el elemento de una pieza es el nodo MÁS CERCANO, subiendo desde ella, que tiene SU PROPIO «Id › IntegerValue»,
    sin pasar por encima de una colección (File, Layer, Collection, Group: ahí ya no hay elementos).

Así cada RVT vinculado y cada familia anidada compartida (con su propio Id) quedan como elementos distintos. Sin ningún
nodo así en su rama (un RVT directo, un DWG, un IFC: ahí la hoja ya es el elemento), el elemento es la propia pieza:
como hasta ahora. Comprobado contra el árbol del visor en los cuatro modelos: misma partición, 0 filas en conflicto.

Función pura, sin red ni base: tests/test_elemento_de_pieza.py.
"""

COLECCIONES = frozenset({'File', 'Layer', 'Collection', 'Group'})


def _primero(valor):
    """El JSON de Autodesk a veces trae listas: el primer valor con dato."""
    if isinstance(valor, list):
        for x in valor:
            if x is not None and str(x).strip() not in ('', 'None'):
                return x
        return None
    return valor


def tiene_id_de_revit(propiedades):
    """¿Este nodo lleva SU PROPIO «Id › IntegerValue»?"""
    grupo = propiedades.get('Id') if isinstance(propiedades, dict) else None
    if not isinstance(grupo, dict):
        return False
    valor = _primero(grupo.get('IntegerValue'))
    return valor is not None and str(valor).strip() not in ('', 'None')


def icono(propiedades):
    item = propiedades.get('Item') if isinstance(propiedades, dict) else None
    return _primero(item.get('Icon')) if isinstance(item, dict) else None


def elemento_de_pieza(propias_de_la_pieza, externo_de_la_pieza, antepasados, propiedades_de, externo_de):
    """externalId del elemento al que pertenece una pieza.

    `antepasados`: los identificadores de sus antepasados, del MÁS CERCANO al más lejano.
    `propiedades_de(id)`: las propiedades PROPIAS de ese nodo (no las heredadas), o {}.
    `externo_de(id)`: su externalId, o None.
    """
    if tiene_id_de_revit(propias_de_la_pieza):
        return externo_de_la_pieza
    for nodo in antepasados:
        propias = propiedades_de(nodo) or {}
        if icono(propias) in COLECCIONES:
            break
        if tiene_id_de_revit(propias):
            return externo_de(nodo) or externo_de_la_pieza
    return externo_de_la_pieza
