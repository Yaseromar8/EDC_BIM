"""La categoría de las piezas de NAVISWORKS (NWC/NWD), calculada AL SERVIR, sin tocar Revit ni el inventario sellado
(29-nov-2026, docs/rendimiento/11).

Visto con el PL de Sechura: Filtros mostraba en «Revit Category» los NIVELES («Primer Nivel», «<Sin nivel>»), porque
la categoría guardada al extraer es la del segundo nodo del árbol, que en un RVT es la categoría y en un NWC el nivel.
Arreglarlo AL EXTRAER chocó con el inventario sellado («Esta versión ya tiene su inventario extraído…»). La solución
es la capa «plata» (inventario_derivado.py): el bronce no cambia, y la regla se aplica a cada fila al servirla.

Lo que no puede pasar: que cambie lo que se EXTRAE (ni en Revit ni en NWC), que una fila de Revit salga distinta,
o que la huella de versión no cambie cuando cambian las reglas (las cachés servirían lo de antes).
"""
import copy
import gzip
import json

import pytest

from tests.test_inventario_sin_memoria import _extraer, _modelo_pequeno, _modelo_nwc
from inventario_derivado import (VERSION_DE_REGLAS, categoria_de_navisworks, derivar_fila, es_de_navisworks)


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


def _revit_muro():
    arbol = [{'objectid': 1, 'name': 'Modelo', 'objects': [
        {'objectid': 2, 'name': 'Muros', 'objects': [
            {'objectid': 3, 'name': 'Muro básico', 'objects': [
                {'objectid': 4, 'name': 'Concreto 20', 'objects': [{'objectid': 10, 'name': 'Muro básico [2001]'}]}]}]}]}]
    objetos = [_nodo(1, 'Modelo', 'm'), _nodo(2, 'Muros', 'c:Muros'), _nodo(3, 'Muro básico', 'f'),
               _nodo(4, 'Concreto 20', 't', {'Datos de identidad': {'Nombre de tipo': 'Concreto 20'}}),
               _nodo(10, 'Muro básico [2001]', 'e-2001', {'Elemento': {'Categoría': 'NO DEBE GANAR'},
                                                          'Componente': {'Categoría': 'TAMPOCO'}})]
    return objetos, arbol


def _filas_servidas(monkeypatch, modelo):
    """Las filas como las entrega iter_inventory (propiedades como diccionario), a partir de la extracción real."""
    objetos, arbol = modelo()
    filas, trabajos, _ = _extraer(monkeypatch, objetos, arbol)
    assert trabajos[-1]['status'] == 'success', trabajos[-1]
    return [{'external_id': f['external_id'], 'name': f.get('name'),
             'properties': f['properties'] if isinstance(f['properties'], dict) else json.loads(f['properties'])}
            for f in filas]


def _cat(fila):
    return fila['properties']['__category__']['__category__']


# ── Reconocer Navisworks ─────────────────────────────────────────────────────────────────────────────────────────

def test_navisworks_se_reconoce_por_item_source_file_e_icon():
    assert es_de_navisworks(_item('Sólido', 'Geometry'))


@pytest.mark.parametrize('props', [
    {}, {'Elemento': {'Categoría': 'Tuberías'}}, {'Item': {'Name': 'x', 'Type': 'Sólido'}},
    {'Item': {'Source File': 'a.rvt'}}, {'Item': {'Icon': 'Geometry', 'Source File': '  '}}, {'Item': 'no es un grupo'},
])
def test_un_rvt_o_algo_incompleto_no_es_navisworks(props):
    assert not es_de_navisworks(props)


def test_la_categoria_sale_del_elemento_y_no_de_sus_otros_grupos():
    props = {**_item('Sólido', 'Geometry'), 'Componente': {'Categoría': 'Tuberías'},
             'Tipo de sistema': {'Categoría': 'Sistemas de tuberías'}, 'Nivel de referencia': {'Categoría': 'Niveles'}}
    assert categoria_de_navisworks(props) == 'Tuberías'
    assert categoria_de_navisworks({**_item('Sólido', 'Geometry'), 'Element': {'Category': 'Pipes'}}) == 'Pipes'
    assert categoria_de_navisworks(_item('Sólido', 'Geometry')) is None


# ── BRONCE: lo extraído no cambia (por eso reextraer una versión sellada no choca) ────────────────────────────────

def test_lo_que_se_extrae_de_un_nwc_es_lo_de_siempre(monkeypatch):
    filas = _filas_servidas(monkeypatch, _nwc_real)
    assert {f['external_id']: _cat(f) for f in filas} == {'g1': 'Primer Nivel', 'g2': '<Sin nivel>'}


# ── PLATA: al servir ─────────────────────────────────────────────────────────────────────────────────────────────

def test_al_servir_un_nwc_lleva_la_categoria_del_elemento(monkeypatch):
    filas = [derivar_fila(f) for f in _filas_servidas(monkeypatch, _nwc_real)]
    assert {f['external_id']: _cat(f) for f in filas} == {'g1': 'Pipes', 'g2': 'Pipe Fittings'}


def test_al_servir_un_nwc_solo_cambia_la_categoria(monkeypatch):
    crudas = _filas_servidas(monkeypatch, _nwc_real)
    servidas = [derivar_fila(copy.deepcopy(f)) for f in crudas]
    for antes, despues in zip(crudas, servidas):
        distinto = {g for g in set(antes['properties']) | set(despues['properties'])
                    if antes['properties'].get(g) != despues['properties'].get(g)}
        assert distinto == {'__category__'}
        assert {k: v for k, v in antes.items() if k != 'properties'} == \
               {k: v for k, v in despues.items() if k != 'properties'}


def test_un_nwc_exportado_sin_propiedades_sigue_como_antes(monkeypatch):
    filas = [derivar_fila(f) for f in _filas_servidas(monkeypatch, lambda: _nwc_real(con_categoria=False))]
    assert {f['external_id']: _cat(f) for f in filas} == {'g1': 'Primer Nivel', 'g2': '<Sin nivel>'}


@pytest.mark.parametrize('modelo', [_modelo_pequeno, _modelo_nwc, _revit_muro])
def test_una_fila_de_revit_sale_identica(monkeypatch, modelo):
    """Revit (también uno con «Elemento›Categoría» y «Componente›Categoría» distintas puestas a propósito) y el NWC
    de prueba sin la marca «Item»: la fila servida es EXACTAMENTE la extraída."""
    crudas = _filas_servidas(monkeypatch, modelo)
    assert [derivar_fila(copy.deepcopy(f)) for f in crudas] == crudas


def test_derivar_no_rompe_con_filas_raras():
    assert derivar_fila({'external_id': 'x'}) == {'external_id': 'x'}                     # sin propiedades
    assert derivar_fila({'properties': None}) == {'properties': None}
    nwc_sin_grupo = {'properties': {**_item('Sólido', 'Geometry'), 'Componente': {'Categoría': 'Tuberías'},
                                    '__category__': 'no es un grupo'}}
    assert _cat(derivar_fila(nwc_sin_grupo)) == 'Pipes'


def test_el_cuerpo_servido_aplica_las_reglas(monkeypatch):
    """El cuerpo REAL que construye inventory_http (gzip, una fila por línea), con un repositorio de mentira."""
    import inventory_http as H
    crudas = _filas_servidas(monkeypatch, _nwc_real)

    class Repo:
        def __init__(self, conn):
            pass

        def iter_inventory(self, scope, **k):
            return iter(copy.deepcopy(crudas))

    class Conn:
        def __enter__(self):
            return self

        def __exit__(self, *a):
            return False

    monkeypatch.setattr(H, 'InventoryIdentityRepository', Repo)
    monkeypatch.setattr(H, 'get_db_connection', lambda: Conn())
    servidas = json.loads(gzip.decompress(H._construir_cuerpo(['1_CENTRO_SALUD'], True)))
    assert {f['external_id']: _cat(f) for f in servidas} == {'g1': 'Pipes', 'g2': 'Pipe Fittings'}


def test_la_huella_de_version_cambia_con_las_reglas(monkeypatch):
    """Sin esto, la caché del navegador y la del servidor seguirían sirviendo lo de antes de una regla nueva."""
    import inventory_http as H
    import inventario_derivado as D

    class Cursor:
        def __init__(self):
            self.n = 0

        def __enter__(self):
            return self

        def __exit__(self, *a):
            return False

        def execute(self, *a):
            self.n += 1

        def fetchall(self):
            return [('1_CENTRO_SALUD', 'linaje', 'urn', 3)]

        def fetchone(self):
            return (83501, '2026-11-29') if self.n == 2 else ('2026-11-28',)

    class Conn:
        def cursor(self):
            return Cursor()

    _, _, con_reglas = H._revision_state(Conn(), ['1_CENTRO_SALUD'])
    monkeypatch.setattr(D, 'VERSION_DE_REGLAS', VERSION_DE_REGLAS + 1)
    _, _, con_otras = H._revision_state(Conn(), ['1_CENTRO_SALUD'])
    assert con_reglas != con_otras
