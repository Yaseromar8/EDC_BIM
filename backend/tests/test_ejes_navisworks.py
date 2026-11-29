"""Los EJES de tuberías y accesorios de un NWC no se sirven como piezas (29-nov-2026, docs/rendimiento/11, regla 2 de
inventario_derivado.py).

Medido en el PL de Sechura (83.501 filas): 31.609 piezas en la categoría «Eje» de Navisworks, todas y solo ellas con
«Category › BuiltInCategory» terminado en «CenterLine» (17.609 OST_PipeCurvesCenterLine + 14.000
OST_PipeFittingCenterLine). En Revit ya se descartan al extraer (ejes_mep.py); en el NWC se colaban y la Planilla
mediría dos veces. Lo que no puede pasar: tocar una tubería real, tocar una fila de Revit, ni cambiar lo extraído.
"""
import copy
import gzip
import json

from inventario_derivado import derivar_fila, es_eje_de_navisworks
from tests.test_categoria_navisworks import _item, _nodo, _filas_servidas


def _eje(bic='OST_PipeCurvesCenterLine'):
    return {**_item('Sólido', 'Geometry'), 'Category': {'BuiltInCategory': bic, 'CategoryType': 'Model'}}


def _nwc_con_ejes():
    """NWC → archivo → nivel → «Tuberías» (con su tubo) y «Eje» (con los ejes del tubo y de un codo)."""
    arbol = [{'objectid': 1, 'name': 'PL.nwc', 'objects': [
        {'objectid': 2, 'name': 'PL-100010.rvt', 'objects': [
            {'objectid': 3, 'name': 'Primer Nivel', 'objects': [
                {'objectid': 4, 'name': 'Tuberías', 'objects': [
                    {'objectid': 5, 'name': 'Tipos de tubería', 'objects': [
                        {'objectid': 6, 'name': 'TBS Ø4"', 'objects': [
                            {'objectid': 7, 'name': 'Tipos de tubería', 'objects': [
                                {'objectid': 8, 'name': 'APS-SIS-AGUA FRIA-(CIS)'}]}]}]}]},
                {'objectid': 20, 'name': 'Eje', 'objects': [
                    {'objectid': 21, 'name': 'Eje'}, {'objectid': 22, 'name': 'Eje'}]}]}]}]}]
    tubo = {**_item('Tuberías: Tipos de tubería: TBS', 'Composite Object'), 'Componente': {'Categoría': 'Tuberías'},
            'Category': {'BuiltInCategory': 'OST_PipeCurves', 'CategoryType': 'Model'}}
    objetos = [
        _nodo(1, 'PL.nwc', 'r'), _nodo(2, 'PL-100010.rvt', 'f', _item('Archivo', 'File')),
        _nodo(3, 'Primer Nivel', 'n1', _item('Capa', 'Layer')), _nodo(4, 'Tuberías', 'c1', _item('Categoría', 'Collection')),
        _nodo(5, 'Tipos de tubería', 'fa1', _item('Familia', 'Collection')), _nodo(6, 'TBS Ø4"', 'ti1', _item('Tipo', 'Collection')),
        _nodo(7, 'Tipos de tubería', 'el1', tubo), _nodo(8, 'APS-SIS-AGUA FRIA-(CIS)', 'g1', _item('Sólido', 'Geometry')),
        _nodo(20, 'Eje', 'c-eje', _item('Categoría', 'Collection')),
        _nodo(21, 'Eje', 'eje-tubo', _eje('OST_PipeCurvesCenterLine')),
        _nodo(22, 'Eje', 'eje-codo', _eje('OST_PipeFittingCenterLine')),
    ]
    return objetos, arbol


def _servir(monkeypatch, crudas, include_props=True):
    import inventory_http as H

    class Repo:
        def __init__(self, conn):
            pass

        def iter_inventory(self, scope, include_props=True, **k):
            for f in copy.deepcopy(crudas):
                fila = {**f, 'scope_id': scope, 'source_urn': 'urn-v1',
                        'model_urn': 'urn-v1' if include_props else scope}
                if not include_props:
                    fila.pop('properties')
                yield fila

    class Conn:
        def __enter__(self):
            return self

        def __exit__(self, *a):
            return False

    monkeypatch.setattr(H, 'InventoryIdentityRepository', Repo)
    monkeypatch.setattr(H, 'get_db_connection', lambda: Conn())
    return json.loads(gzip.decompress(H._construir_cuerpo(['1_CENTRO_SALUD'], include_props)))


def test_un_eje_de_navisworks_se_reconoce_por_su_builtincategory():
    assert es_eje_de_navisworks(_eje('OST_PipeCurvesCenterLine'))
    assert es_eje_de_navisworks(_eje('OST_PipeFittingCenterLine'))
    assert es_eje_de_navisworks(_eje('OST_DuctCurvesCenterLine'))


def test_una_tuberia_real_no_es_un_eje():
    assert not es_eje_de_navisworks({**_item('Sólido', 'Geometry'), 'Category': {'BuiltInCategory': 'OST_PipeCurves'}})
    assert not es_eje_de_navisworks(_item('Sólido', 'Geometry'))                       # sin el dato
    assert not es_eje_de_navisworks({**_item('Sólido', 'Geometry'), 'Category': 'no es un grupo'})


def test_en_revit_la_regla_no_se_aplica():
    """Sin la marca de Navisworks no se mira (Revit ya descarta sus ejes al extraer, con su propia regla)."""
    assert not es_eje_de_navisworks({'Category': {'BuiltInCategory': 'OST_PipeCurvesCenterLine'}})
    fila = {'properties': {'Category': {'BuiltInCategory': 'OST_PipeCurvesCenterLine'}, 'Cotas': {'Longitud': '1 m'}}}
    assert derivar_fila(copy.deepcopy(fila)) == fila


def test_lo_extraido_sigue_teniendo_los_ejes(monkeypatch):
    """El bronce no se toca: los ejes siguen en lo guardado; solo no se sirven."""
    crudas = _filas_servidas(monkeypatch, _nwc_con_ejes)
    assert sorted(f['external_id'] for f in crudas) == ['eje-codo', 'eje-tubo', 'g1']


def test_al_servir_salen_solo_las_piezas(monkeypatch):
    crudas = _filas_servidas(monkeypatch, _nwc_con_ejes)
    servidas = _servir(monkeypatch, crudas)
    assert [f['external_id'] for f in servidas] == ['g1']
    assert servidas[0]['properties']['__category__']['__category__'] == 'Pipes'


def test_sin_propiedades_se_sirve_como_siempre(monkeypatch):
    """LÍMITE CONOCIDO: include_props=false (solo guiones de diagnóstico) no lee propiedades de la base, por contrato
    (test_inventario_por_revision), así que no puede aplicar reglas: sirve lo guardado tal cual, ejes incluidos."""
    crudas = _filas_servidas(monkeypatch, _nwc_con_ejes)
    ligeras = _servir(monkeypatch, crudas, include_props=False)
    assert sorted(f['external_id'] for f in ligeras) == ['eje-codo', 'eje-tubo', 'g1']
    assert all('properties' not in f for f in ligeras)
