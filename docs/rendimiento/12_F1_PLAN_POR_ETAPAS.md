# 12 · F1 (inventario grande sin congelar): mapa real y plan por etapas (29-nov-2026)

**Pedido del dueño:** F1, para que abrir el inventario del PL de Sechura (~52.000 piezas tras quitar los ejes) no
congele el visor. Continúa los documentos 10 (F0) y 11 (capa plata).

**Nada construido todavía.** Este documento es el mapa (un agente de exploración leyó el código) y el plan.

## Lo que hay hoy (verificado en el código)

**Carga, todo en el hilo de la pantalla y sin Web Worker:**
1. Versión.
2. Caché IndexedDB: ninguna con más de 50.000 filas.
3. Descarga línea a línea con `JSON.parse` por fila y normalización por fila (`inventarioPorFilas.js`,
   `inventoryNormalizers.js`). Solo cede el control **entre trozos de red**: con red rápida son tareas largas, y la
   pantalla se congela.
4. `tagInventory`:
   - campos derivados de la Planilla, que es otra pasada completa;
   - `window.postgresInventory`;
   - evento `inventory-ready`, que dispara Filtros.
5. Esquema → `viewer-schema-extracted`, que dispara Seguimiento, BIM 5D y **otra vez Filtros**.

**Cada fila es un objeto con cada propiedad DOS veces** («Grupo::Prop» y «Prop» suelta). Ocupa ~7–16 KB, y la memoria
la domina la forma de cada objeto, no los valores. Doc 04 midió un hospital de 95.000 filas: 1.561 MB retenidos,
2.330 MB de pico y 54 s.

**Quién lee las filas.** Muchos recorren **todas las claves de todas las filas**:
- el índice de facetas de Filtros (y `filtersCore.js:35`, en **cada** cálculo y sin caché);
- el perfil de la Planilla;
- los campos del Tablero;
- el buscador de la tabla.

Y la tabla hace una **copia `{...fila}` de todas las filas**.

**Ficheros protegidos (AGENTS.md §6) que leen `window.postgresInventory`** como lista de objetos (`Object.keys(fila)`,
`fila[clave]`):
- `LOB4DExtension.js`;
- `ViewerLabelsBar.jsx`;
- `ViewerFacade.js`.

No se pueden tocar, así que **cualquier F1 tiene que seguir ofreciéndoles una lista de filas**, aunque por dentro sea
otra cosa.

**También cerrados:**
- Vistas guardadas V2, `inventoryConfig` e identidad B1. Filters CORE está reabierto para F0/F1.
- Hay WIP ajeno en `App.jsx`, `InventoryDataGrid.jsx` y `AvancePorAgrupacion.jsx`.

## Por qué no se hace F1 «de golpe»

El índice columnar completo (doc 10) obliga a rehacer cómo leen datos unas diez pantallas. Varias de ellas son
protegidas o tienen trabajo ajeno, así que el riesgo de romper algo es alto. Lo profesional es **por etapas**, cada
una medida y con los bancos existentes como juez.

## Plan

| Etapa | Qué | Riesgo | Efecto esperado |
|---|---|---|---|
| **F1.1 · Medir** | Inventario sintético con la forma del PL (52.000 piezas, ~200 propiedades). El visor real lo carga en Chrome sin ventana y se mide cuánto dura cada paso (descargar, parsear, normalizar, derivados, Filtros ×2, tabla), los bloqueos de la pantalla y la memoria | Ninguno | Números de «antes» |
| **F1.2 · Ceder el control al cargar** | La descarga y la normalización ceden cada ~2.000 filas, con un aviso de progreso «Cargando inventario 18.000 / 52.000» | Bajo (mismo código, con pausas) | **La pantalla deja de congelarse** mientras carga (puede tardar lo mismo) |
| **F1.3 · No calcular dos veces** | Filtros una sola vez por carga; `known` y la huella de la Rosetta en caché por revisión; la tabla sin copiar todas las filas | Bajo-medio (Filters CORE, reabierto) | Menos segundos y menos memoria en cada carga **y en cada clic de filtro** |
| **F1.4 · Índice columnar** | Lo del doc 10: columnas codificadas en un Worker, propiedades bajo demanda y una **lista de filas «virtual»** para los ficheros protegidos | Alto, y se decide con los números de F1.1–F1.3 | Memoria ÷10 y caché local posible |

**Juez de cada etapa:**
- bancos de Filters, Planilla, inventario por filas y vistas guardadas, en verde;
- la huella de `probar-inventario-pesado` idéntica: mismas filas y mismos valores;
- medición antes y después;
- y la prueba del dueño con el PL real.

## F1.1 · MEDIDO (29-nov-2026)

**Cómo se midió.**
- `scratchpad/f1/generar_inventario.py` genera un inventario sintético con la forma del PL: **52.000 piezas × ~198
  propiedades**, 17 MB en gzip y 257 MB sin comprimir.
- `scratchpad/f1/medir_carga.mjs` lo carga con **el código real del visor** (lector por filas, normalizador y núcleo de
  Filtros, con la foto del puente) y mide cuánto dura cada paso y el **bloqueo más largo**: un latido cada 5 ms; si se
  retrasa, es pantalla congelada.
- Perfil de CPU con `--cpu-prof`.

| Paso | Tiempo | Bloqueo más largo |
|---|---|---|
| Leer y normalizar las 52.000 piezas | 9–11 s | **0,05 s** (ya cede entre trozos: **no congela**) |
| **Filtros al abrir** | **6,9 s** | **6,9 s seguidos** ← el congelamiento |
| Filtros, segunda vez (índice reutilizado) | 0,6 s | 0,6 s |
| Clic en un filtro | 0,44 s | 0,44 s |
| Copia `{...fila}` de la tabla | 0,1 s | +155 MB |
| **Memoria total** | | **1.587 MB** |

**Conclusión:** **F1.2 («ceder al cargar») no hacía falta**: la carga ya no congela. El congelamiento era el índice de
Filtros.

**Perfil de CPU:**
- `propertyName` + `add`: ~3,9 s. Es el catálogo de nombres, `knownPropertyNames`, que recorre 20 millones de claves
  para ~400 distintas.
- `_buildFacetIndex`: 1,8 s. Normaliza todas las columnas de todas las piezas.
- `calculateFilterResult`: 1,1 s. Repite el recorrido de todas las claves en cada cálculo.
- (`withInventoryIdentity`, 4,4 s, es de la carga, que no congela: queda para después.)

## F1.3 · HECHO EN LOCAL (29-nov-2026, sin commit)

Filters CORE reabierto por el dueño para F0/F1.

**Cambios:**
- `lib/filterPropertyIdentity.js · knownPropertyNames`: cada clave distinta se analiza **una vez**. Mismo resultado,
  en el mismo orden de primera aparición.
- `aps/utils/model.js · _buildFacetIndex`: **columnas bajo demanda**.
  - La fila preparada guarda su fila.
  - `valor(columna, i)` y `urnsConValor(columna)` se calculan la primera vez que se piden y quedan en caché hasta que
    el índice se reconstruye.
  - Misma semántica que el `Map` por fila de antes: claves propias, sin dbId/source_urn/model_urn, valor normalizado
    no vacío.
  - Se conserva el texto `knownPropertyNames(allData)` que vigila el banco de mutantes.
- `lib/filtersCore.js`: el conjunto `known` mira cada clave distinta una vez. No se guarda entre cálculos, para no
  arriesgar datos viejos.

**Medido, mismo inventario:**

| | Antes | Ahora |
|---|---|---|
| **Filtros al abrir** | **6,9 s** de bloqueo | **0,5 s** |
| Filtros, segunda vez | 0,6 s | 0,28 s |
| Clic en un filtro | 0,44 s | 0,2 s |
| **Memoria total** | **1.587 MB** | **359 MB** |

**Mismos resultados.** `scratchpad/f1/comparar_filtros.mjs` ejecuta el código de `origin/main` y el nuevo sobre el
mismo inventario: dos modelos (uno sin parte de las propiedades), vacíos reales y un homónimo entre grupos.
- **10 de 10 escenarios idénticos**: facetas (valores, conteos, totales, dbIds), coincidencias y estado.
- 9 filtran de verdad: sin selección, una categoría, un nivel ausente en un modelo, «(No aplica)», «(Unassigned)»,
  homónimo cualificado, combinada, modelo oculto y cero coincidencias.
- 1 es inválida en los dos.

**Bancos:**
- Filters: 24 de 28 en verde. Los 4 de siempre fallan por motivos ajenos, comprobados uno a uno: SOURCE_DRIFT de
  `InventoryDataGrid.jsx` ×2, Playwright y datos por la entrada.
- Visor: 63, 150, 117, 20, 20, 13, 27 y 33 en verde. La compilación sale sin errores.
- ESLint: 8 avisos antiguos en líneas no tocadas de `model.js`.

**Sin probar:** con el PL real en el navegador. Lo hace el dueño al publicar.

**Al publicar:** `model.js` y `filtersCore.js` llevan WIP ajeno (`NON_RENDERABLE_LEAF`, `nonRenderableRowKeys`). Se
suben **solo estos tramos** sobre `origin/main`.

## Decisión del dueño

¿Seguimos así: **F1.1 → F1.2 → F1.3**, publicando lo que alivie, y F1.4 después, con números?

## Fase A · DESCARTADA (29-nov-2026)

**Qué era:** quitar del normalizador la copia `{...fila}` de `withInventoryIdentity` (perfil de CPU: ~4,4 s de la
carga) asignando la identidad sobre la fila recién creada (`asignarInventoryIdentity`).

**Por qué se descartó:** al validarla se midieron el tiempo de carga y la huella de los datos (idénticos), pero **no la
memoria**. Al medir el hospital completo apareció el error. Mismo inventario de 52.000 piezas, mismo script:

| | Con Fase A | Publicado (con la copia) |
|---|---|---|
| Leer y normalizar | 6,2 s | 12,7 s |
| **Memoria del inventario** | **1.249 MB** | **180 MB** |
| Filtros al abrir | 1,97 s | 0,65 s |
| Copia de la tabla | 5,4 s | 0,15 s |

**La causa:** la fila se construye clave a clave, con 384 claves, y V8 la deja en modo diccionario, que es lento y
pesado. La copia `{...fila}` crea un objeto compacto con una forma compartida por todas las filas. **Esa copia no era
un desperdicio: es la que compacta.**

Los dos ficheros vuelven a ser idénticos a `origin/main`.

**Lección:** cualquier cambio en la forma de las filas se valida también con la memoria y con los pasos
posteriores (Filtros y tabla), no solo con el paso que se tocó.
