# 18 · El inventario se carga sin construir cada fila dos veces (29-nov-2026)

**Pedido del dueño:** «Seguimos con las demás fases». De lo pendiente, lo que más pesa con el hospital es la carga del
inventario en cada apertura, también desde la caché local, porque cada vez hay que normalizar todas las filas.

## Medir primero

**150.000 piezas, por etapas** (node, en bucle):

| Etapa | Tiempo | Memoria |
|---|---|---|
| Solo `JSON.parse` | 4,6 s | — |
| Normalizar sin la copia de identidad (fila clave a clave) | 15,6 s | **3,6 GB** (modo diccionario) |
| **Normalizador real** (con `withInventoryIdentity`, cuya copia `{...fila}` compacta) | **30,6 s** | 513 MB |

**Conclusión:** la mitad de la carga era construir cada fila dos veces. Primero clave a clave: con ~384 claves V8 la
deja en *modo diccionario*, lenta y pesada. Después se copiaba para que quedara compacta. Es la copia que la Fase A
quitó y por eso se descartó (doc 12).

## Diseño

**Plantillas por forma, sin generar código.** `new Function` sería más rápido, pero impediría una CSP sin
`unsafe-eval`.
- La fila se arma primero como dos listas: claves en orden de inserción y valores. Se aplican las mismas reglas:
  homónimos que no se pisan con vacíos, `__proto__` y la identidad aplicada la última.
- Se busca la **plantilla** de esa forma. Las piezas de un mismo tipo comparten claves, así que hay pocas formas:
  - cada clave tiene un número y la forma da una huella;
  - si dos formas coinciden en la huella, se compara la lista entera.
- La fila **nace como copia de la plantilla**, compacta y con forma compartida, y se rellenan sus valores sin añadir
  claves.

Cambia solo `lib/inventoryNormalizers.js`, que en el disco era idéntico a `origin/main`.

## Juez

- **Huella exacta contra `origin/main`** (`scratchpad/f1/comparar_normalizador.mjs`): PL de 52.000 piezas + filas
  trampa → **idéntico**. Misma huella `882959552`, mismo esquema `1850424147`, mismas claves en el mismo orden y
  mismos valores.
- **Banco permanente** `pruebas/inventoryNormalizers.plantillas.prueba.mjs`: **10/10**.
  - El juez es el normalizador anterior, copiado literal.
  - 3.006 filas: muchas formas, formas repetidas, homónimos vacíos y llenos, `PROPERTY SETS`, valores lista,
    claves numéricas, `constructor` y `toString`, `__proto__`, propiedades con nombre de metadato, grupos que no son
    objeto, linaje inválido y `element_key` vieja.
  - **Las filas son compactas**: se le pregunta al propio V8 (`%HasFastProperties`), con un control que comprueba que
    el instrumento sí distingue una fila en modo diccionario.
  - **Mutante** (fila sin plantilla, como la Fase A): solo 995 de 3.006 compactas → **falla**.
- Bancos que pasan por el normalizador: normalizadores, inventarioPorFilas, inventarioPorModelo, filasParaTabla,
  inventoryIdentity, filtersCore (38), runtime, b5Scale, Vistas V2 (63/150/117), inventoryConfig, frenteDeVistas y
  fotoDeRosetta. **Todos en verde.**

## Medido en Chrome (lo que importa)

`scratchpad/banco_carga`: el inventario sintético de **300.000 piezas** servido tal cual en gzip, como
`/api/inventory`. La misma página lo carga con el código de `origin/main` y con el del disco, alternando.

| | `origin/main` | Disco |
|---|---|---|
| Carga completa (descarga local + leer + normalizar) | 34,2 s / 36,3 s | **26,1 s / 26,8 s** |
| Tareas largas (pantalla sin responder) | 104 / 181 | **8 / 8** |
| La más larga | 207 / 539 ms | 265 / 294 ms |

**Corrección al doc 14:** sus «77 s» de carga eran de node, donde la cadena de streams web (descomprimir,
decodificar, trocear) es mucho más lenta que en el navegador. En Chrome el hospital completo tarda ~35 s con el código
publicado. En node, por streaming, los dos árboles tardan lo mismo (~59 s): allí el cuello es el stream, no el
normalizador.

## Lo que queda

- **~26 s** para abrir el hospital completo la primera vez en cada sesión, ahora sin congelar. Bajar mucho más exige
  no construir 300.000 filas de 384 claves: propiedades bajo demanda (F3) o un índice columnar. Es una decisión de
  arquitectura, porque hay ficheros protegidos que leen las filas como objetos.
- Abrir Filtros la primera vez (~2,5 s con 300.000 piezas) y quitar la selección (0,6 s).
