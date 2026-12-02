# 21 · Paso 3: datos a demanda, como Tandem (2-dic-2026) · DISEÑO, sin construir

**Pedido del dueño:** «Paso 3» (doc 20 §2): abrir el modelo completo sin bajar al navegador todas las propiedades de
todas las piezas. Este documento es el diseño, para aprobarlo antes de programar. Sigue el F3 de los docs 10, 12 y 18.

## 1 · Lo que hay hoy (medido y leído en `origin/main`)

- Al abrir un frente, el visor baja **cada propiedad de cada pieza** (`/api/inventory`, una pieza gzip por modelo) y
  arma `window.postgresInventory`: filas de **~250 claves**, cada propiedad dos veces (`Grupo::Nombre` y `Nombre`).
- Con el hospital (300.000 piezas): **~26 s** para abrir en Chrome y ~1 GB de memoria (doc 18).
- **14 partes del visor leen esas filas.** El mapa completo, con fichero y línea, está en el anexo.

**Cuánto se usa de verdad.** Medido el 2-dic en la base local, con las propiedades que el código lee por nombre:
identidad, nodo y categoría; familia DSI de partida (código, nombre, unidad, cantidades manuales, fechas); ubicación,
zona, subzona y localizador; ejecutado; medidas nativas (`Cotas::`/`Dimensions::` longitud, área, volumen, barra);
`Dynamo_Volumen`, `Live Edit::*` y `Planilla::*`.

| Frente | Filas | Propiedades por fila | Las usadas siempre | Su peso |
|---|---|---|---|---|
| 1_CANAL | 13.766 | ~249 | ~55 | **22 %** |
| 1_DRENAJE | 2.954 | ~211 | ~58 | **26 %** |

Lo que más pesa y nadie lee al abrir son los grupos `Construcción`, `Otros`, `Datos de identidad`, `Parámetros IFC` y
DSI no usados (`CodigoPlaneamiento`, `Tipologia`, `Estado`…). **Falta medirlo con los RVT del hospital** cuando estén
subidos (E0).

## 2 · La idea: inventario «estrecho» y columnas a demanda

No se rehace el visor. Las filas siguen siendo filas, como hasta ahora. Varios ficheros protegidos (`LOB4DExtension.js`,
`ViewerLabelsBar.jsx`) las leen así y no se tocan. Lo que cambia es **cuántas columnas traen**:

1. **Al abrir: columnas «de base».** Identidad, más las familias de arriba, más las **del propio frente**: las facetas
   de Filtros guardadas, las columnas visibles de la Planilla y de las vistas guardadas, los campos de los gráficos
   del Tablero y los criterios de medida. Unas 55–80 de ~250.
2. **El catálogo de columnas, aparte.** Una lista pequeña con todos los nombres de propiedad del frente, cuántas
   piezas tienen dato y si es número (con unidad). Con eso, la lista de columnas de la Planilla, la de Filtros y la
   del Tablero siguen mostrando **todas**, aunque no estén bajadas.
3. **Una columna cuando hace falta.** Al elegir una faceta, colorear por algo, añadir una columna a la tabla o a un
   gráfico, o al exportar a Excel una columna que no estaba, el visor pide **solo esa columna** para todas las piezas
   del frente. La escribe en las filas (el mecanismo de «claves escritas en sitio» que ya existe) y sube la revisión.
   Se guarda en la caché del navegador por versión del modelo: la segunda vez es inmediata.
4. **La ficha completa de un elemento** ya sale del visor de Autodesk (`getProperties`): no cambia.

**Lo que se gana:** con las cifras de arriba, la apertura y la memoria bajan **a una cuarta o tercera parte**. Con el
hospital, de ~26 s a unos 6–9 s, y de ~1 GB a ~250–350 MB. Es una estimación por proporción: se mide en E0 y E4.

## 3 · Qué cambia en cada pantalla

| Pantalla | Hoy lee | Con el paso 3 |
|---|---|---|
| Filtros y temas de color | Las columnas elegidas, todas las filas | Igual. Si la faceta no está bajada, se pide antes de calcular («Cargando columna…») |
| Planilla: lista de columnas, elegir columnas | Todas las claves de todas las filas | El catálogo. Elegir una no bajada la pide |
| Planilla: buscador | Todas las columnas | **Las bajadas.** Ver decisión D1 |
| Planilla: Partidas, totales, Valorización, «Medir con…» | Familia DSI y medidas nativas | Igual (son columnas de base). «Medir con…» ofrece del catálogo las numéricas y pide la elegida |
| Planilla: deducción de qué columna es código, descripción o unidad (`perfilarCampos`) | Los valores de todas las columnas | Las bajadas. Con modelos DSI basta. Ver decisión D2 |
| Excel de la tabla | Las columnas visibles | Pide las visibles que falten y luego exporta |
| Edición en la tabla | — | Sin cambios |
| Tablero | Todas las claves (`discoverFields`) | El catálogo. Pide las columnas del gráfico |
| 5D (BudgetTree), lista de partidas de Avance, PDF con volúmenes | Nombres fijos | Columnas de base: sin cambios |
| 4D, rótulos de zona y agrupación | Nombres fijos y búsqueda de nombre en 400 filas | Columnas de base. El «escaneo por parámetro» pide su columna |
| Vistas guardadas | Las propiedades guardadas en la vista | Las pide al restaurar, antes de comprobarlas |
| Panel de propiedades, selección | Visor de Autodesk | Sin cambios |

## 4 · Etapas

Cada etapa queda detrás de un **interruptor por frente** hasta que la pruebes. Lo publicado sigue igual mientras tanto.

| Etapa | Qué | Juez |
|---|---|---|
| **E0 · Medir** | Con los RVT del hospital ya subidos: claves por fila, peso de las columnas de base, tiempo de apertura y memoria en tu Chrome. Sin tocar nada | Los números, con o sin el paso 3 |
| **E1 · Servidor** | En `/api/inventory`: (a) la pieza por modelo en versión **estrecha**; (b) el **catálogo** de columnas por modelo; (c) **una o varias columnas** de un modelo, alineadas con sus piezas. Las tres inmutables por huella, como la pieza de hoy | pytest. La pieza estrecha + todas sus columnas = la pieza completa, byte a byte, en un ensayo con PostgreSQL desechable |
| **E2 · Carga estrecha en el visor** | Con el interruptor: abrir con la pieza estrecha y el catálogo; Filtros, Planilla y Tablero leen el catálogo; pedir columnas a demanda | Bancos actuales en verde (Filtros, Planilla, Vistas V2, inventario…). Banco nuevo: abrir estrecho + pedir las columnas da **el mismo resultado** que abrir completo |
| **E3 · Bordes** | Buscador, «Medir con…», Excel, restaurar vistas y escaneo por parámetro del 4D con columnas a demanda | Bancos y tu prueba con un frente real |
| **E4 · Por defecto** | Interruptor encendido por defecto, tras tu visto bueno. Medir otra vez el hospital | Los números de E0, antes y después |

**Fuera de este paso:** totales de la Planilla calculados en el servidor y `skipPropertyDb`. Solo si tras E4 hacen falta.

## 5 · Decisiones tuyas

- **D1 · Buscador de la Planilla.** Busca en las columnas bajadas. ¿Basta así, o añadimos un «buscar en todas las
  propiedades» que pregunte al servidor (más trabajo)?
- **D2 · Deducción de columnas de partida.** Hoy se deduce mirando los valores de todas las columnas. Con las tuyas
  (DSI) sale igual. Si algún día un modelo trae el código de partida en una columna que no es DSI, habría que añadir
  esa columna a las de base del frente. ¿Te vale?
- **D3 · Interruptor.** ¿Se prueba primero en un frente (por ejemplo, el del hospital con los RVT de estructuras) y
  luego se extiende?

## Anexo · Quién lee el inventario (origin/main `eea8ac72`)

- Publicación: `App.jsx:931` `tagInventory` (`window.postgresInventory`, revisión, `inventory-ready`). Cargas:
  `App.jsx:622` / `lib/inventarioPorModelo.js:76` (por modelo), `App.jsx:2429` (frente entero), `App.jsx:3063` (ruta
  «gemelo», con su propio normalizador sin claves `Grupo::`, a revisar).
- Filtros y color: `filterRuntimeBridge.js:22`, `filtersCore.js:44`, `aps/utils/model.js:479` (`_buildFacetIndex`),
  `filterVisualDriver.js:145`.
- Planilla: `InventoryDataGrid.jsx` (carga 711, catálogo 1088, buscador 1026, totales 1225, Excel 1168, edición 947
  y 1628), `TablaDePartidas.jsx`, `lib/planillaPerfil.js:215`, `lib/planillaPartidas.js`, `lib/camposDerivados.js:100`.
- Valorización: `lib/valorizacionDelMes.js:144`. Tablero: `components/dashboard/engine.js:52`. 5D:
  `components/budgetEngine.js:34`. Avance: `App.jsx:1447`. PDF: `Viewer.jsx:3934`.
- 4D: `LOB4DExtension.js:1639`, `1657`, `1677`, `2074`, `3959`. Rótulos: `ViewerLabelsBar.jsx:167`.
- Vistas V2: `lib/restaurarVistaV2.js:855`, `lib/preflightFiltros.js:105`.
- Servidor: `backend/inventory_http.py` (`inventory_models_request` 660, `_construir_pieza` 681, `_gzip_de_filas` 382),
  `inventory_identity.py:620` (`_inventory_rows`, siempre trae todo `properties`). Hoy ningún endpoint devuelve solo
  algunas columnas.

## Estado (2-dic-2026, en local, sin commit; detrás de `?estrecho=1`)

| Etapa | Hecho | Comprobado |
|---|---|---|
| E1 servidor | `inventario_columnas.py`, vistas `base`/`catalogo`/`columnas` en `inventory_http.py`; los vacíos viajan como presentes | `tests/test_inventario_columnas.py` 69/69; suite backend 2.941 + las 2 de siempre |
| E2 visor | `lib/columnasADemanda.js`, `inventarioPorModelo.js` (`estrecho`, `asegurarColumnas`, `columnasSinBajar`), Filtros (`filterRuntimeBridge.js`), Planilla (selector con catálogo, visibles por defecto = bajadas, pide al elegir), Tablero | Datos reales: 1_DRENAJE 2.954 + 1_CANAL 13.766 filas, estrecho + columnas = completo, valor a valor. Visor local Drenaje: 71 vs 205 claves por fila; filtro por una propiedad no bajada = 2.508 coincidencias exactas en 0,75 s; columna elegida en la Planilla, bajada y mostrada |
| E3 | Vistas guardadas: las columnas de la vista se piden antes de comprobar sus filtros (`clavesDeVistaV2`, `lectorConColumnas` en App, sin tocar el restaurador CLOSED); buscar en un parámetro, agrupar, filtrar u ordenar por una columna no bajada la pide; Excel avisa si una visible aún no llegó | Banco `inventarioEstrecho` 19/19. **Sin probar en vivo** la restauración (no hay vistas v2 en la base local). 4D: el escaneo por parámetro (fichero protegido) cae a las propiedades del visor de Autodesk si no encuentra el dato |
| E4 | — | Falta medir el hospital: exige publicar E1 |

## E4 · Medido en producción (2-dic-2026, Chrome del dueño, CS_SECHURA, 26 RVT, 144.478 filas)

Producción `4efaaa21` (backend) y visor `1244a187`. Mismo frente, misma pestaña, abriendo con `?estrecho=0` y `?estrecho=1`.

| | Normal | Estrecho |
|---|---|---|
| Inventario listo, con caché del navegador | 17,3 s · 18,0 s | **7,2 s · 6,9 s** |
| Todo listo (26 modelos 3D + Filtros) | ~58 s · 69 s | **39,7 s · 45,2 s** |
| Inventario listo, primera vez (sin caché) | 26,8 s (18,3 MB) | **100,6 s** (4,4 MB) |
| Propiedades por fila | 185 | **32** |

- **Primera vez en estrecho, lenta**: el servidor prepara la pieza estrecha y el catálogo de cada modelo la primera vez
  que se piden (hasta 15,8 s y 10,9 s por modelo, cada uno lee el modelo entero de la base), y las completas ya las
  tenía en su caché. Pasa una vez por versión de modelo y servidor; luego el navegador las guarda. Arreglo propuesto:
  prepararlas en el servidor al terminar cada extracción.
- **Memoria: sin dato válido.** `performance.memory` subió con cada recarga en la misma pestaña, fuera cual fuera el
  modo (959 → 1.672 → 1.785 → 2.539 → 3.330 → 4.055 MB, cerca del tope de 4.192): mide la pestaña acumulada y los
  modelos 3D, no el inventario. Hay que medir cada modo en una pestaña nueva (Administrador de tareas de Chrome).

### Arreglo de la primera vez (2-dic-2026, en local)

- **Una lectura** por modelo para base y catálogo (`_construir_base_y_catalogo`): antes eran dos lecturas completas
  (15,8 s + 10,9 s en el peor modelo de Sechura).
- **Guardadas en GCS** (`inventario-vistas/<frente+linaje>/<huella>.<vista>.v<N>.gz`, inmutables): cualquier proceso
  del servidor, y también tras un reinicio o un despliegue, las lee de ahí antes de construir. Sin GCS se sirve igual,
  sin guardar; un fallo de GCS no tumba la petición.
- **Preparadas al terminar cada extracción** (`preparar_vistas`, en un hilo aparte: la extracción ya dijo «completa» y
  su candado no se alarga). Los modelos que ya estaban extraídos se preparan la primera vez que alguien los abre en
  estrecho, y desde ahí quedan guardados para todos.
- Pruebas: `tests/test_inventario_columnas.py` 76/76 (una lectura = los mismos bytes que dos; lo guardado se lee sin
  reconstruir; huella y versión en el nombre; se prepara una vez; sin GCS y con GCS caído, se sirve igual; un fallo al
  preparar no rompe la extracción).

### Medido tras desplegar `6cef1271` (2-dic-2026, Sechura, 26 RVT, 144.478 filas)

| Inventario listo | Normal | Estrecho antes | Estrecho ahora |
|---|---|---|---|
| Primera vez en un navegador (sin su caché) | 26,8 s | 100,6 s | **17,3 s** (vistas leídas de GCS: ≤ 0,95 s por modelo) |
| Con la caché del navegador | 17,3–18,0 s | 6,9–7,2 s | 6,9–7,2 s |
| Primera vez de todas tras una extracción nueva | — | — | se preparan al terminar la extracción |

La apertura que construyó y guardó las 26 vistas por primera vez tardó 109 s (la de antes de que existieran). Desde ahí,
estrecho es más rápido que normal en los dos casos.

### Activado por defecto (2-dic-2026, «vamos» del dueño)

`inventarioEstrechoActivo` devuelve `true` salvo `?estrecho=0` en la visita, o `localStorage['alephia.inventarioEstrecho']`
= `"apagado"` (o `{"apagado":["<frente>"]}`) en un navegador. Los enlaces compartidos siguen leyendo el frente entero,
como antes (no usan las piezas por modelo). Pendiente: medir la memoria con cada modo en una pestaña nueva.
