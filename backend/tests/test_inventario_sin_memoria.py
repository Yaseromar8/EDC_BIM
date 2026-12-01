"""El inventario de un modelo pesado no se junta en memoria (docs/rendimiento/02, paso 1).

Medido el 11-nov-2026 con el código anterior: extraer costaba ~31 MB por cada 1.000 elementos y servir el
inventario ~22 MB por cada 1.000; 50.000 elementos no cabían en el servidor de 2 GB. Ahora los nodos de
Autodesk y las filas del snapshot van a disco, y el cuerpo de /api/inventory se escribe fila a fila.

Lo que estas pruebas sostienen es que NADA de lo que se guarda o se sirve cambió: misma huella del snapshot,
mismas filas, mismo JSON. La medición de memoria está en el banco (docs/rendimiento/03).
"""
import datetime
import gzip
import json
import os
import random
from contextlib import contextmanager

import pytest

os.environ.setdefault('APP_SECRET', 'x' * 32)

import inventory_identity as ii  # noqa: E402
from inventory_identity import IdentityError, InventoryIdentityRepository, SnapshotRows  # noqa: E402

URN = 'urn:adsk.wipprod:fs.file:vf.Pesado?version=3'
SCOPE = '1_HOSPITAL'


def _fila(ext, **mas):
    return {'external_id': ext, 'name': 'Elemento ' + ext, 'project_id': '7',
            'properties': {'Cotas': {'Longitud': '1.50 m', 'n': 3, 'x': 1.25}, 'Texto': {'ñ': 'Á é — 日本'}}, **mas}


# ── la huella ──

def _aleatorio(r, fondo=0):
    tipo = r.randrange(7 if fondo < 3 else 5)
    if tipo == 0:
        return r.choice(['', 'a', 'Tubería Ø50', 'x' * r.randrange(40), 'comilla " y \\ barra', 'línea\nnueva'])
    if tipo == 1:
        return r.randrange(-10 ** 12, 10 ** 12)
    if tipo == 2:
        return r.uniform(-1e6, 1e6)
    if tipo == 3:
        return r.choice([True, False, None])
    if tipo == 4:
        return r.choice([0.1, 1e-07, 1e21, -0.0, 3.0])
    if tipo == 5:
        return [_aleatorio(r, fondo + 1) for _ in range(r.randrange(4))]
    return {'k%d' % r.randrange(50): _aleatorio(r, fondo + 1) for _ in range(r.randrange(5))}


@pytest.mark.parametrize('semilla', range(25))
def test_la_huella_por_filas_es_la_misma_que_la_de_la_lista(semilla):
    r = random.Random(semilla)
    filas = [{'external_id': 'e%d' % i, 'properties': {'g': _aleatorio(r)}, 'native_metadata': {}}
             for i in range(r.randrange(0, 12))]
    assert ii._fingerprint_rows(ii._canonical(f) for f in filas) == ii._fingerprint(filas)


def test_la_huella_de_cero_filas_es_la_de_la_lista_vacia():
    assert ii._fingerprint_rows(iter(())) == ii._fingerprint([])


# ── las filas en disco ──

def test_las_filas_en_disco_salen_ordenadas_y_con_la_forma_de_siempre():
    with SnapshotRows(SCOPE, URN) as filas:
        for ext in ['b', 'a', 'Z', 'ñ', 'a0']:
            filas.add(_fila(ext, cualquiera={'dato': 1}))
        filas.seal()
        salida = list(filas.rows())
    assert [f['external_id'] for f in salida] == sorted(['b', 'a', 'Z', 'ñ', 'a0'])
    assert len(salida) == 5
    uno = salida[0]
    assert uno['name'] == 'Elemento Z' and uno['project_id'] == '7'
    assert uno['material'] is None and uno['last_updated'] is None
    assert uno['native_metadata'] == {'cualquiera': {'dato': 1}}      # lo que no es campo propio, a native_metadata
    assert uno['properties']['Texto'] == {'ñ': 'Á é — 日本'}


def test_un_identificador_repetido_se_rechaza_al_llegar():
    with SnapshotRows(SCOPE, URN) as filas:
        filas.add(_fila('a'))
        with pytest.raises(IdentityError) as error:
            filas.add(_fila('a'))
    assert error.value.code == 'DUPLICATE_EXTERNAL_ID'


def test_una_fila_invalida_se_rechaza_igual_que_en_la_lista():
    with SnapshotRows(SCOPE, URN) as filas:
        with pytest.raises(IdentityError) as error:
            filas.add({'external_id': '', 'properties': {}})
        assert error.value.code == 'INVALID_IDENTIFIER'
        with pytest.raises(IdentityError) as error:
            filas.add({'external_id': 'a', 'properties': {'x': float('nan')}})
        assert error.value.code == 'INVALID_JSON'
        with pytest.raises(IdentityError) as error:
            filas.add({'external_id': 'a', 'scope_id': 'otro', 'properties': {}})
        assert error.value.code == 'ROW_IDENTITY_CONFLICT'
        assert len(filas) == 0


def test_sin_sellar_no_se_lee_y_sellado_no_admite_mas():
    with SnapshotRows(SCOPE, URN) as filas:
        filas.add(_fila('a'))
        with pytest.raises(IdentityError):
            list(filas.canonical_rows())
        filas.seal()
        with pytest.raises(IdentityError) as error:
            filas.add(_fila('b'))
        assert error.value.code == 'INVALID_ROWS'


# ── publicar: lista y disco escriben lo mismo ──

class _Cursor:
    def __init__(self, conn):
        self.conn = conn

    def __enter__(self):
        return self

    def __exit__(self, *a):
        return False

    def execute(self, sentencia, args=None):
        self.conn.sentencias.append((' '.join(str(sentencia).split())[:60], args))

    def fetchone(self):
        return self.conn.respuestas.pop(0)


class _Conexion:
    autocommit = False

    def __init__(self, respuestas):
        self.respuestas = list(respuestas)
        self.sentencias = []
        self.valores = []

    def cursor(self, **kw):
        return _Cursor(self)


def _publicar(monkeypatch, filas, respuestas=((None, 0), None), lote=None):
    conn = _Conexion(respuestas)

    def execute_values(cursor, sentencia, lista, **kw):
        for tupla in lista:
            conn.valores.append((' '.join(sentencia.split())[:45],
                                 tuple(getattr(v, 'adapted', v) for v in tupla)))
    monkeypatch.setattr(ii, 'execute_values', execute_values)
    if lote:
        monkeypatch.setattr(ii, '_PUBLISH_BATCH', lote)
    resultado = InventoryIdentityRepository(conn).publish_snapshot(
        SCOPE, URN, filas, expected_active_urn=None, expected_generation=0, allowed_scopes=[SCOPE])
    return resultado, conn


def _huella_guardada(conn):
    return next(args for texto, args in conn.sentencias if 'INSERT INTO inventory_identity_b1.snapshots' in texto)


def test_publicar_desde_disco_escribe_lo_mismo_que_desde_la_lista(monkeypatch):
    r = random.Random(11)
    crudas = [_fila('e%04d' % i, extra=_aleatorio(r)) for i in r.sample(range(2000), 137)]
    de_lista, conn_lista = _publicar(monkeypatch, list(crudas))
    with SnapshotRows(SCOPE, URN) as filas:
        for cruda in crudas:
            filas.add(cruda)
        filas.seal()
        de_disco, conn_disco = _publicar(monkeypatch, filas, lote=10)      # 14 lotes: nada se pierde entre lotes
    assert de_disco == de_lista and de_lista['row_count'] == 137 and de_lista['created']
    assert _huella_guardada(conn_disco) == _huella_guardada(conn_lista)   # misma huella, mismo recuento
    por_tabla = lambda conn, tabla: sorted((v for t, v in conn.valores if tabla in t), key=repr)  # noqa: E731
    assert por_tabla(conn_disco, 'elements') == por_tabla(conn_lista, 'elements')
    assert por_tabla(conn_disco, 'occurrences') == por_tabla(conn_lista, 'occurrences')
    assert len(por_tabla(conn_disco, 'occurrences')) == 137


def test_la_huella_que_se_guarda_es_la_que_se_guardaba_antes(monkeypatch):
    """Una versión ya extraída con el código anterior debe reconocerse como idéntica al reextraerla."""
    crudas = [_fila('b'), _fila('a', otra='x')]
    _, conn = _publicar(monkeypatch, crudas)
    preparadas = sorted((ii._prepare_row(c, SCOPE, 'urn:adsk.wipprod:dm.lineage:Pesado',
                                         ii.source_identity(URN)[0]) for c in crudas),
                        key=lambda f: f['external_id'])
    assert _huella_guardada(conn)[-1] == ii._fingerprint(preparadas)


def test_un_snapshot_sin_sellar_o_de_otro_modelo_no_se_publica(monkeypatch):
    with SnapshotRows(SCOPE, URN) as filas:
        filas.add(_fila('a'))
        with pytest.raises(IdentityError) as error:
            _publicar(monkeypatch, filas)
        assert error.value.code == 'INVALID_ROWS'
    with SnapshotRows('otro_frente', URN) as filas:
        filas.seal()
        with pytest.raises(IdentityError) as error:
            _publicar(monkeypatch, filas)
        assert error.value.code == 'ROW_IDENTITY_CONFLICT'
    with SnapshotRows(SCOPE, URN.replace('version=3', 'version=4')) as filas:
        filas.seal()
        with pytest.raises(IdentityError) as error:
            _publicar(monkeypatch, filas)
        assert error.value.code == 'ROW_IDENTITY_CONFLICT'


def test_un_iterador_a_medias_sigue_sin_aceptarse(monkeypatch):
    with pytest.raises(IdentityError) as error:
        _publicar(monkeypatch, (f for f in [_fila('a')]))
    assert error.value.code == 'INVALID_ROWS'


def test_reextraer_lo_mismo_no_escribe_y_lo_distinto_es_conflicto(monkeypatch):
    crudas = [_fila('a'), _fila('b')]
    _, primera = _publicar(monkeypatch, crudas)
    huella = _huella_guardada(primera)[-1]
    activo = ii.source_identity(URN)[0]
    with SnapshotRows(SCOPE, URN) as filas:
        for cruda in crudas:
            filas.add(cruda)
        filas.seal()
        resultado, conn = _publicar(monkeypatch, filas, respuestas=((activo, 0), (huella, 2, True)))
    assert resultado['created'] is False and conn.valores == []
    with SnapshotRows(SCOPE, URN) as filas:
        filas.add(_fila('a'))
        filas.add(_fila('b', cambio='sí'))
        filas.seal()
        with pytest.raises(IdentityError) as error:
            _publicar(monkeypatch, filas, respuestas=((activo, 0), (huella, 2, True)))
    assert error.value.code == 'SNAPSHOT_CONTENT_CONFLICT'


# ── servir: el cuerpo fila a fila es el mismo JSON ──

def _cuerpo(monkeypatch, filas_por_frente, props=True):
    import inventory_http as ih

    class Repo:
        def __init__(self, conn):
            pass

        def iter_inventory(self, scope, *, allowed_scopes, include_props=True):
            return iter(filas_por_frente[scope])
    monkeypatch.setattr(ih, 'get_db_connection', lambda: _nulo())
    monkeypatch.setattr(ih, 'InventoryIdentityRepository', Repo)
    return ih._construir_cuerpo(list(filas_por_frente), props)


@contextmanager
def _nulo():
    yield None


def test_el_cuerpo_fila_a_fila_es_el_mismo_json_que_el_de_la_lista(monkeypatch):
    r = random.Random(5)
    frentes = {'A': [{'external_id': 'e%d' % i, 'last_updated': datetime.datetime(2026, 11, 11, 8, i % 60),
                      'properties': {'g': _aleatorio(r)}, 'texto': 'Ñandú — 日本'} for i in range(40)],
               'B': [{'external_id': 'z', 'properties': {}}]}
    esperado = json.dumps([f for filas in frentes.values() for f in filas], ensure_ascii=False,
                          separators=(',', ':'), default=str).encode('utf-8')
    cuerpo = gzip.decompress(_cuerpo(monkeypatch, frentes))
    salto = bytes([10])
    # Quien lo lee entero obtiene la lista de siempre: los saltos de línea son espacio en blanco de JSON...
    assert json.loads(cuerpo) == json.loads(esperado)
    # ...y quitándolos queda, byte a byte, el JSON que se servía antes.
    assert cuerpo.replace(salto, b'') == esperado


def test_el_cuerpo_lleva_una_fila_por_linea(monkeypatch):
    """El visor lo lee línea a línea (lib/inventarioPorFilas.js): cada fila entera en su línea, ninguna partida."""
    filas = [{'external_id': 'e%d' % i, 'properties': {'g': {'texto': 'dos' + chr(10) + 'líneas ] , [', 'n': i}}}
             for i in range(5)]
    salto = bytes([10])
    lineas = gzip.decompress(_cuerpo(monkeypatch, {'A': filas[:3], 'B': filas[3:]})).split(salto)
    assert lineas[0] == b'[' and lineas[-1] == b']' and len(lineas) == 5 + 2
    leidas = [json.loads(linea.decode('utf-8').lstrip(',')) for linea in lineas[1:-1]]
    assert leidas == filas                                  # el salto de dentro de un valor va escapado
    assert [linea[:1] for linea in lineas[1:-1]] == [b'{', b',', b',', b',', b',']


def test_el_cuerpo_de_un_frente_vacio_es_una_lista_vacia(monkeypatch):
    cuerpo = gzip.decompress(_cuerpo(monkeypatch, {'A': []}))
    assert json.loads(cuerpo) == [] and cuerpo.split() == [b'[', b']']


def test_get_inventory_es_la_lista_de_iter_inventory():
    repo = InventoryIdentityRepository(_Conexion([]))
    repo.iter_inventory = lambda scope, **kw: iter([{'external_id': 'a'}, {'external_id': 'b'}])
    assert repo.get_inventory('x', allowed_scopes=['x']) == [{'external_id': 'a'}, {'external_id': 'b'}]


def test_leer_valida_antes_de_pedir_una_sola_fila():
    repo = InventoryIdentityRepository(_Conexion([]))
    with pytest.raises(IdentityError) as error:
        repo.iter_inventory('x', allowed_scopes=['otro'])
    assert error.value.code == 'FORBIDDEN_SCOPE'


# ── extraer: el carrete y el orden de llegada ──

def test_el_carrete_devuelve_los_nodos_tal_cual_y_en_orden():
    from routes.inventory import _Carrete
    nodos = [{'objectid': i, 'name': 'Ñ %d — 日本' % i, 'properties': {'g': {'v': [1.5, '', None, 'x' * i]}}}
             for i in range(300)]
    carrete = _Carrete()
    for nodo in nodos:
        carrete.guardar(nodo)
    assert len(carrete) == 300 and list(carrete) == nodos
    assert list(carrete) == nodos                       # se puede recorrer más de una vez
    carrete.vaciar()
    assert len(carrete) == 0 and list(carrete) == []
    carrete.guardar({'objectid': 1})
    assert list(carrete) == [{'objectid': 1}]
    carrete.close()


class _Respuesta:
    status_code = 200

    def __init__(self, cuerpo):
        self._cuerpo = cuerpo
        self.text = ''

    def json(self):
        return json.loads(json.dumps(self._cuerpo))

    def raise_for_status(self):
        pass


def _extraer(monkeypatch, objetos, arbol, tam_pagina_falso=None, olvidar=(), paginacion_rota=False, in_roto=False):
    """Corre extract_metadata_task entera contra un Autodesk de mentira; devuelve (filas publicadas, trabajos)."""
    import db
    from routes import inventory

    publicadas, trabajos, pedidos = [], [], []

    class Repo:
        def __init__(self, conn):
            pass

        def active_snapshot(self, *a, **k):
            return {'active_urn': None, 'generation': 0}

        def publish_snapshot(self, scope, urn, rows, **k):
            assert isinstance(rows, SnapshotRows) and rows.sealed       # completo, y no una lista en memoria
            publicadas.extend(rows.rows())
            return {'created': True}

    class Conn:
        autocommit = False

        def commit(self):
            pass

        def cursor(self, **k):
            return self

        def __enter__(self):
            return self

        def __exit__(self, *a):
            return False

        def execute(self, *a):
            pass

        def fetchone(self):
            return None

    @contextmanager
    def conexion():
        yield Conn()

    def aps(metodo, url, intentos=3, **kw):
        pedidos.append(url.rsplit('/', 1)[-1])
        if url.endswith('/metadata'):
            return _Respuesta({'data': {'metadata': [{'name': '{3D}', 'role': '3d', 'guid': 'g1'}]}})
        if url.endswith('/properties:query'):
            consulta = kw['json']
            if '$in' in consulta['query']:
                pedidas = consulta['query']['$in'][1:]
                if in_roto:
                    r = _Respuesta({'developerMessage': 'consulta no valida'})
                    r.status_code, r.text = 400, '{"developerMessage": "consulta no valida"}'
                    return r
                return _Respuesta({'data': {'collection': [o for o in objetos if o['objectid'] in pedidas]}})
            if paginacion_rota:
                raise Exception('Autodesk no pagina')
            pag = consulta['pagination']
            visibles = [o for o in objetos if o['objectid'] not in olvidar]
            return _Respuesta({'data': {'collection': visibles[pag['offset']:pag['offset'] + pag['limit']]}})
        if url.endswith('/properties?forceget=true'):                     # el GET de respaldo: todo de una vez
            return _Respuesta({'data': {'collection': list(objetos)}})
        return _Respuesta({'data': {'objects': arbol}})

    monkeypatch.setattr(db, 'get_db_connection', conexion)
    monkeypatch.setattr(ii, 'InventoryIdentityRepository', Repo)
    monkeypatch.setattr(inventory, '_extraction_source_context', lambda *a, **k: {
        'source_urn': ii.source_identity(URN)[0], 'source_lineage': ii.source_identity(URN)[1],
        'project_id': '7', 'item_id': None, 'linked_in_scope': False, 'authorization_scopes': [SCOPE]})
    monkeypatch.setattr(inventory, 'set_job', lambda _id, datos: trabajos.append(datos))
    monkeypatch.setattr(inventory, 'get_internal_token', lambda: ('tok', None))
    monkeypatch.setattr(inventory, '_aps', aps)
    monkeypatch.setattr(inventory, '_apuntar_vista_extraida', lambda *a: None)
    monkeypatch.setattr(inventory.requests, 'post', lambda url, **kw: aps('POST', url, **kw))
    inventory.extract_metadata_task(URN, SCOPE, 'pesado-%d' % len(objetos))
    return publicadas, trabajos, pedidos


def _modelo_pequeno():
    """Raíz → Tuberías → Tipo DN50 → tres tubos. El TIPO llega el último en la colección, después de sus instancias."""
    arbol = [{'objectid': 1, 'name': 'Model', 'objects': [
        {'objectid': 2, 'name': 'Tuberías', 'objects': [
            {'objectid': 9, 'name': 'Tipo DN50', 'objects': [
                {'objectid': 3, 'name': 'Tubo [301]'}, {'objectid': 4, 'name': 'Tubo [302]'},
                {'objectid': 5, 'name': 'Tubo [303]'}]}]}]}]
    tubo = lambda oid: {'objectid': oid, 'name': 'Tubo [30%d]' % (oid - 2), 'externalId': 'ext-%d' % oid,  # noqa: E731
                        'properties': {'Cotas': {'Longitud': '%d.00 m' % oid, 'Diámetro': ['', '']},
                                       'Datos de identidad': {'Marca': 'M%d' % oid}}}
    objetos = [{'objectid': 1, 'name': 'Model', 'externalId': 'doc', 'properties': {}},
               {'objectid': 2, 'name': 'Tuberías', 'externalId': 'cat:1', 'properties': {}},
               tubo(3), tubo(4), tubo(5),
               {'objectid': 9, 'name': 'Tipo DN50', 'externalId': 'tipo-9',
                'properties': {'Datos de identidad': {'Nombre de tipo': 'DN50', 'Marca': 'del tipo'},
                               'Cotas': {'Diámetro': '50 mm'}}}]
    return objetos, arbol


def test_la_instancia_hereda_de_su_tipo_aunque_el_tipo_llegue_despues(monkeypatch):
    objetos, arbol = _modelo_pequeno()
    filas, trabajos, _ = _extraer(monkeypatch, objetos, arbol)
    assert trabajos[-1]['status'] == 'success', trabajos[-1]
    assert [f['external_id'] for f in filas] == ['ext-3', 'ext-4', 'ext-5']     # solo instancias; ni tipo ni categoría
    tres = filas[0]['properties']
    assert tres['Datos de identidad'] == {'Nombre de tipo': 'DN50', 'Marca': 'M3'}   # hereda el tipo; manda la instancia
    assert tres['Cotas'] == {'Diámetro': '50 mm', 'Longitud': '3.00 m'}              # la lista vacía no pisa lo heredado
    assert tres['__category__'] == {'__category__': 'Pipes'}
    # Sin «Id › IntegerValue» en su rama (un RVT): la pieza es su propio elemento (docs/visor/81).
    assert tres['__node__'] == {'__node_type__': 'instance', '__elemento__': 'ext-3'}
    assert filas[0]['project_id'] == '7' and filas[0]['name'] == 'Tubo [301]'
    assert '3 activos' in trabajos[-1]['message']


def test_una_hoja_que_la_paginacion_no_trajo_se_recupera(monkeypatch):
    objetos, arbol = _modelo_pequeno()
    filas, trabajos, pedidos = _extraer(monkeypatch, objetos, arbol, olvidar={4})
    assert trabajos[-1]['status'] == 'success', trabajos[-1]
    assert [f['external_id'] for f in filas] == ['ext-3', 'ext-4', 'ext-5']
    assert pedidos.count('properties:query') == 2                                # la página y la recuperación


def test_una_hoja_irrecuperable_sigue_siendo_un_error_y_no_un_inventario_a_medias(monkeypatch):
    objetos, arbol = _modelo_pequeno()
    arbol[0]['objects'][0]['objects'][0]['objects'].append({'objectid': 77, 'name': 'Fantasma [1]'})
    filas, trabajos, _ = _extraer(monkeypatch, objetos, arbol)
    assert filas == [] and trabajos[-1]['status'] == 'error'
    assert trabajos[-1]['code'] == 'INCOMPLETE_MODEL_COVERAGE'


def test_el_arbol_se_pide_antes_que_las_propiedades(monkeypatch):
    objetos, arbol = _modelo_pequeno()
    _, _, pedidos = _extraer(monkeypatch, objetos, arbol)
    assert pedidos == ['metadata', 'g1?forceget=true', 'properties:query']


def test_mientras_se_guarda_el_trabajo_sigue_dando_senales_de_vida(monkeypatch):
    """Guardar un modelo enorme tarda minutos: sin latido, el sondeo lo daría por muerto a los 10 minutos."""
    import time
    from routes import inventory
    objetos, arbol = _modelo_pequeno()
    monkeypatch.setattr(inventory, 'LATIDO_DE_GUARDADO', 0.01)
    lento = ii.SnapshotRows.rows

    def rows(self):
        time.sleep(0.15)                 # una publicación que tarda
        return lento(self)
    monkeypatch.setattr(ii.SnapshotRows, 'rows', rows)
    _, trabajos, _ = _extraer(monkeypatch, objetos, arbol)
    guardando = [t for t in trabajos if 'Guardando el inventario' in (t.get('message') or '')]
    assert len(guardando) >= 3 and trabajos[-1]['status'] == 'success'
    cuantos = len(trabajos)
    time.sleep(0.08)
    assert len(trabajos) == cuantos      # terminado el guardado, el latido calla


def test_ya_no_hay_tope_de_cien_mil_elementos():
    from pathlib import Path
    from routes import inventory
    fuente = Path(inventory.__file__).read_text(encoding='utf-8')
    assert 'max_pages = 200' not in fuente
    assert inventory.EXTRACCION_MAX_PAGINAS * 500 >= 2_000_000


def test_la_extraccion_no_guarda_el_modelo_en_una_lista():
    """Guardia contra la regresión: las tres listas que juntaban el modelo entero no vuelven."""
    from pathlib import Path
    from routes import inventory
    fuente = Path(inventory.__file__).read_text(encoding='utf-8')
    for junta in ('all_items', 'inventory_data', 'collection.extend('):
        assert junta not in fuente, junta


# ── NWC: los padres son los elementos (26-nov-2026, docs/rendimiento/05) ─────────────────────────────

def test_las_propiedades_en_disco_devuelven_lo_mismo_que_el_diccionario():
    from routes.inventory import _PropiedadesEnDisco
    props = {n: {'Elemento': {'Nombre': 'Tubo %d' % n, 'Diámetro': ['50 mm', '']}, 'Cotas': {'L': n * 1.5},
                 'Texto': 'ñandú — ü'} for n in range(1, 40)}
    disco = _PropiedadesEnDisco(cache=4)                      # caché diminuta: casi todo sale del disco
    try:
        for n, p in props.items():
            disco[n] = p
        assert len(disco) == 39 and 7 in disco and 99 not in disco
        for _ in range(2):                                    # dos pasadas: del disco y de la caché
            for n in list(props) + list(reversed(list(props))):
                assert disco.get(n, {}) == props[n]
        assert disco.get(99, {}) == {}
        disco.clear()
        assert len(disco) == 0 and disco.get(1, {}) == {}
    finally:
        disco.close()


def _modelo_nwc():
    """Archivo → Tuberías → Tipo → ELEMENTO → geometría, como un NWC: el elemento (con sus propiedades) es el
    padre de su pieza de geometría, que es la hoja y la fila del inventario."""
    arbol = [{'objectid': 1, 'name': 'PL.nwc', 'objects': [
        {'objectid': 2, 'name': 'Tuberías', 'objects': [
            {'objectid': 3, 'name': 'Tipo DN50', 'objects': [
                {'objectid': 10, 'name': 'Tubo [10]', 'objects': [{'objectid': 11, 'name': 'Sólido'}]},
                {'objectid': 20, 'name': 'Tubo [20]', 'objects': [{'objectid': 21, 'name': 'Sólido'}]}]}]}]}]
    objetos = [{'objectid': 1, 'name': 'PL.nwc', 'externalId': 'doc', 'properties': {}},
               {'objectid': 2, 'name': 'Tuberías', 'externalId': 'cat', 'properties': {}},
               {'objectid': 3, 'name': 'Tipo DN50', 'externalId': 'tipo',
                'properties': {'Datos de identidad': {'Nombre de tipo': 'DN50'}}},
               {'objectid': 10, 'name': 'Tubo [10]', 'externalId': 'el-10',
                'properties': {'Elemento': {'Marca': 'M10', 'Longitud': '3.00 m'}}},
               {'objectid': 11, 'name': 'Sólido', 'externalId': 'geo-11',
                'properties': {'Geometría': {'Primitivas': '12'}}},
               {'objectid': 20, 'name': 'Tubo [20]', 'externalId': 'el-20',
                'properties': {'Elemento': {'Marca': 'M20', 'Longitud': '4.00 m'}}},
               {'objectid': 21, 'name': 'Sólido', 'externalId': 'geo-21',
                'properties': {'Geometría': {'Primitivas': '8'}}}]
    return objetos, arbol


def test_en_un_nwc_la_pieza_hereda_de_su_elemento(monkeypatch):
    objetos, arbol = _modelo_nwc()
    filas, trabajos, _ = _extraer(monkeypatch, objetos, arbol)
    assert trabajos[-1]['status'] == 'success', trabajos[-1]
    assert [f['external_id'] for f in filas] == ['geo-11', 'geo-21']
    once = filas[0]['properties']
    assert once['Elemento'] == {'Marca': 'M10', 'Longitud': '3.00 m'}          # lo del elemento padre
    assert once['Datos de identidad'] == {'Nombre de tipo': 'DN50'} and once['Geometría'] == {'Primitivas': '12'}
    assert filas[1]['properties']['Elemento']['Marca'] == 'M20'                 # cada pieza, de SU elemento


def test_las_propiedades_de_los_padres_no_se_guardan_en_un_diccionario():
    """Guardia: en un NWC los padres son los elementos; un dict con sus propiedades es el modelo entero."""
    from pathlib import Path
    from routes import inventory
    fuente = Path(inventory.__file__).read_text(encoding='utf-8')
    assert 'props_by_id = {}' not in fuente and 'props_by_id = _PropiedadesEnDisco()' in fuente


def test_si_falla_la_paginacion_un_modelo_pequeno_tambien_va_por_identificadores(monkeypatch):
    """El 400 de Autodesk a la consulta por páginas afecta a todos los modelos: ninguno baja todo de una vez."""
    objetos, arbol = _modelo_nwc()
    esperado, _, _ = _extraer(monkeypatch, objetos, arbol)
    filas, trabajos, pedidos = _extraer(monkeypatch, objetos, arbol, paginacion_rota=True)
    assert trabajos[-1]['status'] == 'success', trabajos[-1]
    assert 'properties?forceget=true' not in pedidos
    assert filas == esperado


def test_el_get_que_trae_todo_queda_como_ultimo_recurso_de_un_modelo_pequeno(monkeypatch):
    objetos, arbol = _modelo_nwc()
    filas, trabajos, pedidos = _extraer(monkeypatch, objetos, arbol, paginacion_rota=True, in_roto=True)
    assert trabajos[-1]['status'] == 'success', trabajos[-1]
    assert 'properties?forceget=true' in pedidos
    assert [f['external_id'] for f in filas] == ['geo-11', 'geo-21']


def test_un_modelo_grande_no_usa_el_respaldo_y_pide_por_identificadores(monkeypatch):
    """El caso de PL (26-nov): la paginación da 400. Se piden las propiedades por `$in` con los identificadores
    del árbol, por lotes; el GET que trae todo de una vez ni se pide. El inventario es el mismo."""
    from routes import inventory
    objetos, arbol = _modelo_nwc()
    esperado, _, _ = _extraer(monkeypatch, objetos, arbol)
    monkeypatch.setattr(inventory, 'RESPALDO_MAX_NODOS', 5)          # el modelo de prueba tiene 7 nodos
    monkeypatch.setattr(inventory, 'POR_IDENTIFICADORES', 3)         # tres lotes
    filas, trabajos, pedidos = _extraer(monkeypatch, objetos, arbol, paginacion_rota=True)
    assert trabajos[-1]['status'] == 'success', trabajos[-1]
    assert 'properties?forceget=true' not in pedidos
    assert pedidos.count('properties:query') == 1 + 3                 # la página que falla y tres lotes
    assert filas == esperado


def test_si_autodesk_rechaza_tambien_por_identificadores_falla_con_su_motivo(monkeypatch):
    from routes import inventory
    objetos, arbol = _modelo_nwc()
    monkeypatch.setattr(inventory, 'RESPALDO_MAX_NODOS', 5)
    filas, trabajos, pedidos = _extraer(monkeypatch, objetos, arbol, paginacion_rota=True, in_roto=True)
    assert filas == [] and trabajos[-1]['status'] == 'error'
    assert 'Autodesk respondió 400' in trabajos[-1]['message'] and 'consulta no valida' in trabajos[-1]['message']
    assert 'properties?forceget=true' not in pedidos


def _modelo_nwc_con_vinculos():
    """Como los NWC del hospital (docs/visor/81): File → RVT vinculado → Layer → Composite (EL ELEMENTO, con Id)
    → Insert Group → Composite → Geometry ×2 (una pieza por material). Y otro RVT vinculado con un elemento que tiene
    el MISMO ElementId (cada RVT numera por su cuenta)."""
    item = lambda icono, **mas: {'Item': {'Icon': icono, **mas}}  # noqa: E731
    arbol = [{'objectid': 1, 'name': 'H.nwc', 'objects': [
        {'objectid': 2, 'name': 'AR.rvt', 'objects': [
            {'objectid': 3, 'name': 'Primer Nivel', 'objects': [
                {'objectid': 4, 'name': 'Cartel SI-07', 'objects': [
                    {'objectid': 5, 'name': 'Cartel SI-07', 'objects': [
                        {'objectid': 6, 'name': 'Cartel SI-07', 'objects': [
                            {'objectid': 7, 'name': 'PANTONE NEGRO'}, {'objectid': 8, 'name': 'BLANCO'}]}]}]}]}]},
        {'objectid': 12, 'name': 'PL.rvt', 'objects': [
            {'objectid': 13, 'name': 'Primer Nivel', 'objects': [
                {'objectid': 14, 'name': 'Codo', 'objects': [{'objectid': 15, 'name': 'PVC'}]}]}]}]}]
    objetos = [
        {'objectid': 1, 'name': 'H.nwc', 'externalId': '', 'properties': item('File')},
        {'objectid': 2, 'name': 'AR.rvt', 'externalId': '0', 'properties': item('Collection')},
        {'objectid': 3, 'name': 'Primer Nivel', 'externalId': '0/0', 'properties': item('Layer')},
        {'objectid': 4, 'name': 'Cartel SI-07', 'externalId': '0/0/0',
         'properties': {**item('Composite Object'), 'Id': {'IntegerValue': 2182502}, 'Tipo Personalizar': {'Código de Partida': 'C.30.01'}}},
        {'objectid': 5, 'name': 'Cartel SI-07', 'externalId': '0/0/0/0', 'properties': item('Insert Group')},
        {'objectid': 6, 'name': 'Cartel SI-07', 'externalId': '0/0/0/0/0', 'properties': item('Composite Object')},
        {'objectid': 7, 'name': 'PANTONE NEGRO', 'externalId': '0/0/0/0/0/0', 'properties': item('Geometry', Material='NEGRO')},
        {'objectid': 8, 'name': 'BLANCO', 'externalId': '0/0/0/0/0/1', 'properties': item('Geometry', Material='BLANCO')},
        {'objectid': 12, 'name': 'PL.rvt', 'externalId': '1', 'properties': item('Collection')},
        {'objectid': 13, 'name': 'Primer Nivel', 'externalId': '1/0', 'properties': item('Layer')},
        {'objectid': 14, 'name': 'Codo', 'externalId': '1/0/0', 'properties': {**item('Composite Object'), 'Id': {'IntegerValue': 2182502}}},
        {'objectid': 15, 'name': 'PVC', 'externalId': '1/0/0/0', 'properties': item('Geometry')},
    ]
    return objetos, arbol


def test_nwc_cada_pieza_dice_su_elemento_y_el_mismo_id_en_otro_vinculo_es_otro(monkeypatch):
    objetos, arbol = _modelo_nwc_con_vinculos()
    filas, trabajos, _ = _extraer(monkeypatch, objetos, arbol)
    assert trabajos[-1]['status'] == 'success', trabajos[-1]
    elemento = {f['external_id']: f['properties']['__node__']['__elemento__'] for f in filas}
    # Las dos piezas del cartel son UN elemento; el codo, con el mismo ElementId en otro RVT, es otro.
    assert elemento == {'0/0/0/0/0/0': '0/0/0', '0/0/0/0/0/1': '0/0/0', '1/0/0/0': '1/0/0'}
    # Las piezas siguen guardándose (el dato crudo) y heredan lo del elemento, como hasta ahora.
    assert all(f['properties']['Tipo Personalizar'] == {'Código de Partida': 'C.30.01'} for f in filas if f['external_id'].startswith('0/'))
