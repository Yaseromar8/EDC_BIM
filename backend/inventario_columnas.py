# -*- coding: utf-8 -*-
"""INVENTARIO ESTRECHO Y COLUMNAS A DEMANDA (2-dic-2026, docs/rendimiento/21, paso 3 · E1).

Hoy cada pieza de un modelo viaja con TODAS sus propiedades (~250 por fila); el visor usa de forma fija unas 55 (medido
en 1_CANAL y 1_DRENAJE: el 22–26 % de los bytes). Este módulo parte la pieza en tres vistas de los MISMOS datos:

  base      cada fila con solo las propiedades de BASE (las que el visor lee por nombre al abrir);
  catalogo  todas las columnas del modelo: cuántas piezas tienen dato, cuántas son número y unos ejemplos;
  columnas  unas columnas concretas, por pieza: `[external_id, {posición: valor}]` con las que la pieza TIENE (también
            vacías o nulas: para Filtros no es lo mismo «vacía» que «no está»).

Garantía (tests/test_inventario_columnas.py): base + las columnas que faltan = la fila completa, propiedad a propiedad.

LA BASE SE ELIGE POR NOMBRE DE PROPIEDAD, NO POR GRUPO. El visor también lee los nombres «sueltos» (sin `Grupo::`), y
cuando dos grupos tienen el mismo nombre gana el último con dato. Si la base llevara solo `Cotas::Volumen` y no
`Otros::Volumen`, el «Volumen» suelto podría salir distinto que con la fila completa. Por nombre, salen los dos.

Sin Flask ni base de datos.
"""
import json
import re

# Sube con cualquier cambio de la base o del formato: entra en la etiqueta de caché de las tres vistas.
VERSION_COLUMNAS = 1

# Grupos que van siempre enteros: nodo y categoría (identidad de la pieza) y lo que escribe el usuario.
GRUPOS_DE_BASE = frozenset({'__node__', '__category__', 'Live Edit'})

# Nombres que el visor lee al abrir (mapa en docs/rendimiento/21, anexo):
_NOMBRES_DE_BASE = re.compile(
    # partida DSI: código, nombre, unidad, cantidades manuales, metrado y fechas (Planilla, Valorización, 5D, Avance)
    r'_DSI_(SYP_)?(CodigoDePartida|NombreDePartida|Unidad|Longitud|Area|Volumen|Peso|Metrado|'
    r'InicioProgramado|InicioReal|FinProgramado|FinReal|Ubicacion|SubUbicacion|Zona|SubZona|Localizador)\d?$'
    # zonas, agrupaciones y ejecutado (4D, rótulos; ViewerLabelsBar busca estas palabras en los nombres)
    r'|clasificaci|localizador|zona|paquete|sector|frente|tramo|nivel|ejecutad|estado|avance'
    # medidas nativas (Planilla «Cotas::/Dimensions::», 5D por nombre suelto) y las fijas del PDF y del 4D
    r'|^(Longitud|Length|Curve Length|Área|Area|Surface Area|Volumen|Volume|Weight|Mass|Peso|'
    r'Longitud total de barra|Total Bar Length|Diámetro de barra|Bar Diameter|Dynamo_Volumen|Vaciado_Nro)$',
    re.IGNORECASE)

MAX_CLAVES = 40          # por petición de columnas
_MAX_EJEMPLOS = 5
_MAX_LARGO_EJEMPLO = 60
_NUMERO = re.compile(r'^\s*[-+]?(\d+[.,]?\d*|[.,]\d+)([eE][-+]?\d+)?(\s*[^\d\s].{0,6})?\s*$')


def es_de_base(grupo, nombre):
    return grupo in GRUPOS_DE_BASE or bool(_NOMBRES_DE_BASE.search(str(nombre or '')))


def _con_dato(v):
    if v is None:
        return False
    if isinstance(v, (list, tuple)):
        return any(_con_dato(x) for x in v)
    return str(v).strip() != ''


def estrechar(fila):
    """La misma fila con solo las propiedades de base (copia: la original no se toca)."""
    props = fila.get('properties')
    if not isinstance(props, dict):
        return fila
    base = {}
    for grupo, valores in props.items():
        if not isinstance(valores, dict):
            if grupo in GRUPOS_DE_BASE:
                base[grupo] = valores
            continue
        if grupo in GRUPOS_DE_BASE:
            base[grupo] = valores
            continue
        dentro = {n: v for n, v in valores.items() if es_de_base(grupo, n)}
        if dentro:
            base[grupo] = dentro
    return {**fila, 'properties': base}


def clave(grupo, nombre):
    return '%s::%s' % (grupo, nombre)


def partir_clave(texto):
    grupo, sep, nombre = str(texto or '').partition('::')
    if not sep or not grupo or not nombre:
        raise ValueError(texto)
    return grupo, nombre


class Catalogo:
    """Todas las columnas de un modelo, acumuladas fila a fila (memoria: una entrada por columna)."""

    def __init__(self):
        self._c = {}

    def anadir(self, fila):
        props = fila.get('properties')
        if not isinstance(props, dict):
            return
        for grupo, valores in props.items():
            if not isinstance(valores, dict):
                continue
            for nombre, v in valores.items():
                e = self._c.get((grupo, nombre))
                if e is None:
                    e = self._c[(grupo, nombre)] = {'presentes': 0, 'n': 0, 'numericos': 0, 'ejemplos': []}
                e['presentes'] += 1                  # la tiene, aunque esté vacía
                if not _con_dato(v):
                    continue
                e['n'] += 1
                texto = v if isinstance(v, str) else json.dumps(v, ensure_ascii=False, default=str)
                if isinstance(v, (int, float)) or _NUMERO.match(texto):
                    e['numericos'] += 1
                if len(e['ejemplos']) < _MAX_EJEMPLOS:
                    corto = texto.strip()[:_MAX_LARGO_EJEMPLO]
                    if corto not in e['ejemplos']:
                        e['ejemplos'].append(corto)

    def resultado(self):
        columnas = [{'clave': clave(g, n), 'grupo': g, 'nombre': n, 'base': es_de_base(g, n), **e}
                    for (g, n), e in sorted(self._c.items())]
        return {'version': VERSION_COLUMNAS, 'columnas': columnas}


def leer_claves(texto):
    """Las claves pedidas (`["Grupo::Nombre", …]`), validadas. ValueError si no valen."""
    try:
        claves = json.loads(texto or '')
    except (TypeError, ValueError):
        raise ValueError('claves')
    if not isinstance(claves, list) or not claves or len(claves) > MAX_CLAVES:
        raise ValueError('claves')
    vistas = []
    for c in claves:
        if not isinstance(c, str):
            raise ValueError('claves')
        partir_clave(c)
        if c not in vistas:
            vistas.append(c)
    return vistas


def valores_de(fila, claves):
    """`[external_id, {posición: valor}]` con las claves que la pieza TIENE (aunque estén vacías o sean nulas), o None
    si no tiene ninguna. La posición es la de `claves` («"0"», «"3"»…)."""
    props = fila.get('properties') if isinstance(fila.get('properties'), dict) else {}
    presentes = {}
    for i, c in enumerate(claves):
        grupo, nombre = partir_clave(c)
        g = props.get(grupo)
        if isinstance(g, dict) and nombre in g:
            presentes[str(i)] = g[nombre]
    return [fila.get('external_id'), presentes] if presentes else None
