# -*- coding: utf-8 -*-
"""COLUMNAS PREPARADAS (10-dic-2026, docs/visor/90).

Medido en el hospital (284.089 elementos, 61 modelos): pedir UNA columna nueva costaba 37,7 s, porque por cada modelo el
servidor leía de la base el modelo entero para sacar esa columna (`vista=columnas`), y lo guardado iba por el JUEGO de
columnas pedido junto, así que otra pregunta no lo aprovechaba. Aquí cada columna de un modelo se escribe UNA vez, en
su propio gzip, en la misma pasada por las filas; después cualquier pregunta junta las que necesite sin tocar la base.

Formato de una columna: una línea `[external_id, valor]` por pieza que TIENE esa propiedad (también vacía o nula: para
Filtros no es lo mismo «vacía» que «no está»), en el orden de las filas. `juntar` rehace con ellas exactamente las
líneas de `vista=columnas` (inventario_columnas.valores_de): misma cabecera, mismas piezas, mismos valores.

Sin Flask ni base de datos: tests/test_columnas_preparadas.py.
"""
import gzip
import hashlib
import json
import zlib

import inventario_columnas as ic

# Sube con cualquier cambio del formato: va en el nombre de cada fichero guardado.
VERSION = 1

_NIVEL = 6
# Una columna se comprime mientras se recorren las filas, todas a la vez (un modelo MEP pasa de 500 columnas). Con la
# ventana de 4 KB y memLevel 5, cada compresor abierto ocupa ~32 KB en vez de ~256 KB; las columnas son repetitivas y
# casi no pierden compresión.
_VENTANA_BITS = 12
_MEM_NIVEL = 5


def _linea(datos):
    return json.dumps(datos, ensure_ascii=False, separators=(",", ":"), default=str).encode("utf-8") + b"\n"


class Escritor:
    """Todas las columnas de un modelo, fila a fila: un gzip por columna (clave cruda `Grupo::Nombre`)."""

    def __init__(self):
        self._c = {}           # clave -> [compresor, trozos]

    def anadir(self, fila):
        props = fila.get("properties")
        if not isinstance(props, dict):
            return
        ext = fila.get("external_id")
        for grupo, valores in props.items():
            if not isinstance(valores, dict):
                continue                       # inventario_columnas.valores_de tampoco las sirve
            for nombre, valor in valores.items():
                k = ic.clave(grupo, nombre)
                e = self._c.get(k)
                if e is None:
                    e = self._c[k] = [zlib.compressobj(_NIVEL, zlib.DEFLATED, 16 + _VENTANA_BITS, _MEM_NIVEL), []]
                trozo = e[0].compress(_linea([ext, valor]))
                if trozo:
                    e[1].append(trozo)

    def resultado(self):
        """{clave: gzip}. El escritor queda vacío."""
        salida = {}
        for k, (compresor, trozos) in self._c.items():
            trozos.append(compresor.flush())
            salida[k] = b"".join(trozos)
        self._c = {}
        return salida


def juntar(claves, columnas):
    """Las líneas de `vista=columnas` (bytes, sin el salto final) para `claves`, con los gzip de `columnas`.

    Primera línea `{"claves": claves}`; luego `[external_id, {posición: valor}]` por pieza con alguna de ellas. Una
    clave sin fichero es una columna que ninguna pieza tiene. Las piezas salen en el orden en que aparecen columna a
    columna (el visor las busca por `external_id`)."""
    por_pieza = {}
    for i, k in enumerate(claves):
        cuerpo = columnas.get(k)
        if not cuerpo:
            continue
        posicion = str(i)
        for linea in gzip.decompress(cuerpo).splitlines():
            if not linea:
                continue
            ext, valor = json.loads(linea)
            por_pieza.setdefault(ext, {})[posicion] = valor
    lineas = [json.dumps({"claves": claves}, ensure_ascii=False).encode("utf-8")]
    lineas.extend(_linea([ext, presentes])[:-1] for ext, presentes in por_pieza.items())
    return lineas


def _resumen(clave):
    return hashlib.sha256(clave.encode("utf-8")).hexdigest()[:16]


def etiqueta_de_columna(huella, clave):
    """Una columna de una versión de un modelo: inmutable, la huella va en el nombre."""
    return '"%s.col.v%d.%s"' % (huella, VERSION, _resumen(clave))


def etiqueta_de_listas(huella):
    """La marca de que TODAS las columnas de esa versión están guardadas: se escribe la última."""
    return '"%s.columnas.v%d"' % (huella, VERSION)
