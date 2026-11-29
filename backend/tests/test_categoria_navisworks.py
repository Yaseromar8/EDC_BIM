"""La categoría de las piezas de un modelo de NAVISWORKS (NWC/NWD), sin tocar la de Revit (29-nov-2026,
docs/rendimiento/11).

Visto con el PL de Sechura: Filtros mostraba en «Revit Category» los NIVELES («Primer Nivel», «<Sin nivel>») porque
la categoría se toma del segundo nodo del árbol, que en un RVT es la categoría y en un NWC es el nivel. Navisworks
deja la categoría real en el elemento («Componente › Categoría»), y solo Navisworks escribe «Item › Source File» e
«Icon». Lo que no puede cambiar: un RVT, ni una sola fila; y un NWC, las MISMAS piezas (solo su categoría).
"""
import json

import pytest

from tests.test_inventario_sin_memoria import _extraer, _modelo_pequeno, _modelo_nwc
from routes.inventory import es_de_navisworks, categoria_de_navisworks


def _nodo(oid, nombre, ext, props=None):
    return {'objectid': oid, 'name': nombre, 'externalId': ext, 'properties': props or {}}


def _item(tipo, icono):
    return {'Item': {'Name': 'x', 'Type': tipo, 'Icon': icono, 'Source File': 'PL-100010.rvt'}}


def _nwc_real(con_categoria=True):
    """La forma medida en el PL de Sechura: NWC → archivo RVT → NIVEL → categoría → familia → tipo → ELEMENTO → sólido."""
    arbol = [{'objectid': 1, 'name': 'PL.nwc', 'objects': [
        {'objectid': 2, 'name': 'PL-100010.rvt', 'objects': [
            {'objectid': 3, 'name': 'Primer Nivel', 'objects': [
                {'objectid': 4, 'name': 'Tuberías', 'objects': [
                    {'objectid': 5, 'name': 'Tipos de tubería', 'objects': [
                        {'objectid': 6, 'name': 'TBS Ø4"', 'objects': [
                            {'objectid': 7, 'name': 'Tipos de tubería', 'objects': [
                                {'objectid': 8, 'name': 'APS-SIS-AGUA FRIA-(CIS)'}]}]}]}]}]},
            {'objectid': 9, 'name': '<Sin nivel>', 'objects': [
                {'objectid': 10, 'name': 'Accesorios de tubería', 'objects': [
                    {'objectid': 11, 'name': 'Codo', 'objects': [
                        {'objectid': 12, 'name': 'Codo 90', 'objects': [
                            {'objectid': 13, 'name': 'Codo', 'objects': [
                                {'objectid': 14, 'name': 'APS-SIS-AGUA FRIA-(CIS)'}]}]}]}]}]}]}]}]
    elemento_tubo = {**_item('Tuberías: Tipos de tubería: TBS', 'Composite Object'),
                     'Tipo de sistema': {'Categoría': 'Sistemas de tuberías'},
                     'Nivel de referencia': {'Categoría': 'Niveles'}}
    elemento_codo = _item('Accesorios de tubería: Codo: Codo 90', 'Composite Object')
    if con_categoria:
        elemento_tubo['Componente'] = {'Categoría': 'Tuberías'}
        elemento_codo['Componente'] = {'Categoría': 'Accesorios de tubería'}
    objetos = [
        _nodo(1, 'PL.nwc', 'r'), _nodo(2, 'PL-100010.rvt', 'f', _item('Archivo', 'File')),
        _nodo(3, 'Primer Nivel', 'n1', _item('Capa', 'Layer')), _nodo(4, 'Tuberías', 'c1', _item('Categoría', 'Collection')),
        _nodo(5, 'Tipos de tubería', 'fa1', _item('Familia', 'Collection')), _nodo(6, 'TBS Ø4"', 'ti1', _item('Tipo', 'Collection')),
        _nodo(7, 'Tipos de tubería', 'el1', elemento_tubo),
        _nodo(8, 'APS-SIS-AGUA FRIA-(CIS)', 'g1', _item('Sólido', 'Geometry')),
        _nodo(9, '<Sin nivel>', 'n2', _item('Capa', 'Layer')), _nodo(10, 'Accesorios de tubería', 'c2', _item('Categoría', 'Collection')),
        _nodo(11, 'Codo', 'fa2', _item('Familia', 'Collection')), _nodo(12, 'Codo 90', 'ti2', _item('Tipo', 'Collection')),
        _nodo(13, 'Codo', 'el2', elemento_codo), _nodo(14, 'APS-SIS-AGUA FRIA-(CIS)', 'g2', _item('Sólido', 'Geometry')),
    ]
    return objetos, arbol


def _categorias(filas):
    return {f['external_id']: (f['properties'] if isinstance(f['properties'], dict)
                               else json.loads(f['properties']))['__category__']['__category__'] for f in filas}


# ── Reconocer Navisworks ─────────────────────────────────────────────────────────────────────────────────────────

def test_navisworks_se_reconoce_por_item_source_file_e_icon():
    assert es_de_navisworks(_item('Sólido', 'Geometry'))


@pytest.mark.parametrize('props', [
    {},                                                                      # nada
    {'Elemento': {'Categoría': 'Tuberías'}},                                 # un RVT con su pestaña Elemento
    {'Item': {'Name': 'x', 'Type': 'Sólido'}},                               # Item sin Source File ni Icon
    {'Item': {'Source File': 'a.rvt'}},                                      # sin Icon
    {'Item': {'Icon': 'Geometry', 'Source File': '  '}},                     # Source File vacío
    {'Item': 'no es un grupo'},
])
def test_un_rvt_o_algo_incompleto_no_es_navisworks(props):
    assert not es_de_navisworks(props)


def test_la_categoria_sale_del_elemento_y_no_de_sus_otros_grupos():
    props = {**_item('Sólido', 'Geometry'), 'Componente': {'Categoría': 'Tuberías'},
             'Tipo de sistema': {'Categoría': 'Sistemas de tuberías'}, 'Nivel de referencia': {'Categoría': 'Niveles'}}
    assert categoria_de_navisworks(props) == 'Tuberías'
    assert categoria_de_navisworks({**_item('Sólido', 'Geometry'), 'Element': {'Category': 'Pipes'}}) == 'Pipes'
    assert categoria_de_navisworks(_item('Sólido', 'Geometry')) is None


# ── Extracción completa (el extractor de verdad con el Autodesk de mentira) ─────────────────────────────────────

def test_en_un_nwc_la_categoria_es_la_del_elemento_y_no_el_nivel(monkeypatch):
    objetos, arbol = _nwc_real()
    filas, trabajos, _ = _extraer(monkeypatch, objetos, arbol)
    assert trabajos[-1]['status'] == 'success', trabajos[-1]
    assert _categorias(filas) == {'g1': 'Pipes', 'g2': 'Pipe Fittings'}


def test_un_nwc_guarda_las_mismas_piezas_que_antes(monkeypatch):
    """Con la categoría real, el filtro de ejes MEP (que busca «Nombre de tipo», que el NWC no trae ahí) no puede
    empezar a descartar sus tuberías: se guardan las mismas piezas que con la categoría topológica."""
    objetos, arbol = _nwc_real()
    filas, _, _ = _extraer(monkeypatch, objetos, arbol)
    assert sorted(f['external_id'] for f in filas) == ['g1', 'g2']


def test_un_nwc_exportado_sin_propiedades_sigue_como_antes(monkeypatch):
    objetos, arbol = _nwc_real(con_categoria=False)
    filas, _, _ = _extraer(monkeypatch, objetos, arbol)
    assert _categorias(filas) == {'g1': 'Primer Nivel', 'g2': '<Sin nivel>'}    # sin dato, no se inventa


@pytest.mark.parametrize('modelo', [_modelo_pequeno, _modelo_nwc])
def test_los_modelos_sin_marca_de_navisworks_no_cambian(monkeypatch, modelo):
    """Revit (y el NWC de prueba sin la marca «Item»): la categoría topológica de siempre."""
    objetos, arbol = modelo()
    filas, _, _ = _extraer(monkeypatch, objetos, arbol)
    assert set(_categorias(filas).values()) == {'Pipes'}


def test_un_rvt_con_elemento_categoria_distinta_sigue_con_la_del_arbol(monkeypatch):
    arbol = [{'objectid': 1, 'name': 'Modelo', 'objects': [
        {'objectid': 2, 'name': 'Muros', 'objects': [
            {'objectid': 3, 'name': 'Muro básico', 'objects': [
                {'objectid': 4, 'name': 'Concreto 20', 'objects': [{'objectid': 10, 'name': 'Muro básico [2001]'}]}]}]}]}]
    objetos = [_nodo(1, 'Modelo', 'm'), _nodo(2, 'Muros', 'c:Muros'), _nodo(3, 'Muro básico', 'f'),
               _nodo(4, 'Concreto 20', 't', {'Datos de identidad': {'Nombre de tipo': 'Concreto 20'}}),
               _nodo(10, 'Muro básico [2001]', 'e-2001', {'Elemento': {'Categoría': 'NO DEBE GANAR'},
                                                          'Componente': {'Categoría': 'TAMPOCO'}})]
    filas, _, _ = _extraer(monkeypatch, objetos, arbol)
    assert _categorias(filas) == {'e-2001': 'Walls'}
