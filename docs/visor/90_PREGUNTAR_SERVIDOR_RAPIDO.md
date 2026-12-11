# 90 · Preguntar, Parte 1: servidor rápido — medición y propuesta

10-dic-2026 · **SOLO MEDICIÓN Y PROPUESTA. No se ha tocado el backend ni la base de datos.** Meta del dueño: cualquier
pregunta en 1 a 2 s en frío con el hospital (284.089 elementos, 61 modelos), sin depender de lo que el navegador ya tenga
guardado.

## 1 · Dónde se va el tiempo (medido)

Banco :5181 contra el backend de producción (Virginia). Solo lectura. Lo único que escribe el servidor es lo de siempre al
servir una columna: guarda esa vista en GCS. Para medir envolví `fetch` en la página y anoté, por cada petición de
columnas, el tiempo hasta el primer byte, el tamaño y la cabecera `X-Inventory-Cache`:

- `miss`: el servidor la construyó;
- `almacen`: la leyó de GCS;
- `hit`: la tenía en memoria.

La clave de sesión no se leyó ni se registró. Pregunta usada: «elementos sin fase de creación», una columna que nadie
había pedido y que existe en 60 de los 61 modelos.

| Caso | Peticiones | Origen | Hasta el primer byte, por petición | Total de la pregunta |
|---|---|---|---|---|
| **Frío de verdad** (nadie la pidió nunca) | 60 | 60 `miss` | mín 0,7 s · mediana 2,2 s · p90 8,8 s · máx 13,2 s | **37,7 s** |
| Servidor la tiene en memoria; el navegador no | 60 | 60 `hit` | mín 0,33 s · mediana 0,63 s · máx 2,6 s | **14,0 s** (12,1 s de red) |
| El navegador ya la tiene | 0 | — | — | **0,10–0,17 s** de cálculo («Cómo lo calculé») |

Los 60 modelos juntos pesan **1,4 MB** comprimidos: el problema no es el volumen. Para comparar, una ida y vuelta a
`/api/health` desde el banco tarda **0,3–0,8 s** (la primera, 3,6 s).

**Por qué:**

1. **Una petición por modelo.** La caja pide cada columna nueva modelo a modelo, 6 a la vez. Con 61 modelos son ~10
   vueltas de 0,6–1,6 s cada una **aunque el servidor ya tenga la columna**: 12 s solo de idas y vueltas.
2. **En frío, el servidor relee el modelo entero por cada columna.** `_construir_vista(…, 'columnas')` recorre todas
   las filas del modelo en Postgres, con todas sus propiedades (`iter_inventory`), para sacar 1 columna. El servidor
   tiene **1 proceso, 8 hilos y 1 CPU** (`backend/package.json`): las 6 lecturas a la vez compiten por la misma CPU, y
   por eso hay modelos de 13 s.
3. **Lo guardado no se reutiliza entre preguntas.** La vista guardada se nombra por el juego de columnas pedido junto
   (`_etiqueta_de_vista`, hash de la lista). Pedir «Comentarios» y luego «Comentarios + Nivel base» son dos
   construcciones distintas.
4. **El atasco en «34 de 35»** es este mismo mecanismo: un modelo cuya lectura no acaba. Desde `9bd79a47` se corta a
   los 45 s, se dice qué modelo falta y se ofrece reintentar. La causa de fondo es la 2.

**Conclusión: el cálculo ya es instantáneo; todo el tiempo está en traer la columna.** No hay ajuste del navegador que
llegue a 1–2 s: subir de 6 a 12 modelos a la vez bajaría el caso `hit` a unos 7 s y empeoraría el frío (más
lecturas peleando por 1 CPU).

## 2 · Propuesta: columnas preparadas por modelo + una sola petición por pregunta

**A. Preparar cada columna una vez, al extraer.** Al terminar una extracción ya se lee el modelo entero una vez, para la
base y el catálogo (`_construir_base_y_catalogo`). En esa misma lectura se escribe también **cada columna en su propio
fichero** de GCS:

- nombre `inventario-vistas/<frente+linaje>/<huella>.col.<hash de la columna>.gz`;
- contenido: las mismas líneas `[external_id, valor]` que hoy;
- inmutable por huella: una versión nueva del modelo trae su huella nueva.

Sin lecturas extra de la base.

**B. Una sola petición por pregunta.** Ruta nueva de solo lectura:

`GET /api/inventory/columnas-del-frente?model_urn=<frente>&claves=[…]`

1. Mismas guardias que la pieza: frente único, alcance del usuario y huellas vigentes.
2. Trae de GCS, en paralelo (hilos, sin CPU), los ficheros `(modelo, columna)` que hagan falta. Antes mira una
   memoria del proceso: una columna pedida hace un minuto no vuelve a GCS.
3. Devuelve un solo gz con un bloque por modelo, más **la lista de los modelos que no pudo servir**. El visor sigue
   diciendo cuáles faltan y ofreciendo «Reintentar». Nunca da la cifra como completa.
4. Si un fichero no existe (modelo extraído antes de este cambio), lo construye como hoy, solo para ese modelo, y lo
   guarda.

**C. Puesta al día de lo ya extraído.** Un guion de una vez que prepara las columnas de los modelos vigentes:

- una lectura por modelo, de noche;
- unos 61 modelos en el hospital;
- estimado en **10–20 min de servidor** (por medir en el primer modelo antes de lanzarlo entero).

**D. En el visor:** `asegurarColumnas` usa la ruta nueva. Se mantiene la ruta de hoy como respaldo si la nueva falla,
y se mantienen el tope de 45 s, el aviso de modelos que faltan y «Reintentar».

**Tiempo esperado.** Son 60 lecturas pequeñas de GCS en paralelo (~0,2–0,5 s) más un viaje de ~1,4 MB (~0,5 s).
Total **~1–1,5 s en frío de navegador**, y menos si la columna está en la memoria del servidor. Se medirá con el mismo
método de este documento, sin dar la cifra antes de medirla.

## 3 · Riesgo

| Qué | Riesgo | Cómo se acota |
|---|---|---|
| Ruta nueva | Que se salte una guardia de alcance | Reutiliza las funciones de la pieza (`_read_scopes`, `_piezas`, huella) y lleva pruebas pytest de que otro frente o una huella vieja reciben 409/403 como hoy |
| Ficheros en GCS | ~300 columnas × 61 modelos ≈ 18.000 ficheros pequeños (~100–300 MB en total, estimado) | Mismo bucket y prefijo que las vistas de hoy; inmutables; coste despreciable |
| Puesta al día (C) | Carga sobre la base de producción mientras corre | De noche, de uno en uno, con su autorización explícita; se puede parar y reanudar |
| Extracción más larga | Escribir todas las columnas alarga cada extracción | Se mide; si pesa, se hace en segundo plano tras la extracción |
| Memoria (2 GB) | Juntar columnas grandes en una respuesta | Se escribe en continuo; tope por petición |
| **Base de datos** | **Ningún cambio de esquema, ninguna migración, ninguna escritura en Postgres** | — |

Lo que **no** cambia: las cifras. Son las mismas filas y los mismos valores, solo traídos de otra manera. El banco
`inventarioEstrecho` y un banco nuevo de la ruta lo comprobarán.

## 4 · Lo que necesito de usted para seguir

1. **OK para tocar el backend** con A + B + D en local, con pruebas, sin publicar.
2. **OK aparte, más adelante, para la puesta al día C contra producción**, de noche. Es lectura de la base y escritura
   en GCS.

Partes 2 y 3: el estándar, los sinónimos y las frases deben ser **por frente y compartidos entre usuarios**. Hoy los
sinónimos viven solo en el navegador de cada uno (`localStorage`), así que eso pide **tablas nuevas en la base: una
migración**. La propondré con su forma exacta antes de escribirla. Para la Parte 2 necesito además **el Excel del
estándar**.

## 5 · Hecho en local (10-dic-2026, con su OK «si»): A + B + D, sin publicar

Nada empujado ni desplegado. Ninguna escritura en la base de producción. La puesta al día (C) está escrita y **no se ha
ejecutado**.

**Backend**

- `backend/columnas_preparadas.py` (nuevo, puro). `Escritor` escribe cada columna de un modelo en su gzip mientras se
  recorren las filas. Cada compresor ocupa ~32 KB, así que caben modelos con más de 500 columnas en 2 GB. `juntar`
  rehace con esos ficheros las líneas exactas de `vista=columnas`.
- `backend/inventory_http.py`:
  - `GET /api/inventory?model_urn=&modelos=1&columnas=[…][&linajes=[…]]`, **por la misma ruta**: el techo de rutas del
    perfil portal no se mueve. Tiene las mismas guardias que la pieza (`_read_scopes`, frente único, `_lectura`,
    `_piezas` con la huella vigente).
  - Cada modelo se sirve en un hilo con un tope de 35 s (el visor corta a los 45 s). Lo que no acaba o falla va en
    `faltan` con su motivo y sigue preparándose: el reintento ya lo encuentra.
  - Si un modelo no tiene sus columnas preparadas, se preparan **todas** en una lectura. Lo hacen como mucho 2 a la vez
    (1 CPU, 2 GB), se sirven de memoria mientras suben a GCS, y la marca «listas» se escribe la última. Una marca sin
    su fichero se rehace entera: nunca se sirve una columna a medias.
  - `preparar_vistas` (al terminar una extracción) saca base, catálogo y columnas **de una sola lectura** cuando falta
    todo.
  - Sin GCS (local), sirve como antes, con `vista=columnas` por modelo.
- `backend/herramientas/preparar_columnas.py` (C): por defecto **solo lista** qué modelos faltan; prepara únicamente
  con `--ejecutar`, y `--uno` sirve para medir. Se puede parar y reanudar.

**Visor**

- `frontend-react/src/lib/inventarioPorModelo.js`: primero **una sola petición para todo el frente**. Si el servidor
  responde JSON (versión anterior: ignora `columnas` y da la lista de modelos), vuelve al camino por modelo y no lo
  reintenta en la sesión. Así cualquier orden de despliegue es seguro y nunca baja el inventario entero.
- Una huella distinta da `PiezaCaducada` y no escribe nada. Los modelos en `faltan` no se escriben y no se dan por
  leídos: el aviso y «Reintentar» de Preguntar siguen igual.

**Pruebas (ejecutadas)**

| Banco | Resultado |
|---|---|
| `python -m pytest -q backend/tests/test_columnas_preparadas.py` | **20/20** |
| Bancos de inventario del backend (columnas, por modelo, preparadas, perfil portal) | **119/119** |
| Suite completa `python -m pytest -q` | 3.286 bien, **1 fallo anterior**: `test_reconstruccion_desde_cero` (tablas `cad_review_*`, `tableros*`), que **falla igual en una copia limpia de `origin/main`** |
| `node frontend-react/pruebas/inventarioEstrecho.prueba.mjs` | **55/55**: 45 de antes + 10 nuevos |
| Todos los bancos del visor | 81 bien, 7 fallan, **los 7 también sin estos cambios**: 3 de entorno de Filters, 2 `SOURCE_DRIFT` de `InventoryDataGrid.jsx`, `inventoryIdentity` («PIEZAS is not defined») y `restaurarVistaV2` (no termina en 120 s) |

Una prueba existente cambió, por cambio de comportamiento pedido: `test_al_terminar_la_extraccion_se_preparan_una_vez`
contaba 2 ficheros guardados y ahora comprueba por nombre base, catálogo, la marca de columnas y 2 columnas.

Las pruebas comprueban, entre otras cosas:

- la petición del frente da **lo mismo** que `vista=columnas` modelo a modelo, también con 5 semillas de filas al azar
  que incluyen vacíos, nulos, listas y grupos que no son diccionarios;
- **se lee la base una vez por versión de modelo**, y otra columna u otro proceso ya no vuelven a leerla;
- las guardias de la pieza devuelven los mismos códigos: 400, 403 y 409.

**Lo que falta: medir el tiempo real.** En el banco local la base es la de producción, a través del backend desplegado,
y no hay Postgres local. Para medir los 1–2 s con el hospital hay que **publicar el backend** (después el visor, con el
mismo método de medida del §1) o ejecutar un backend local contra la base de producción. Las dos cosas necesitan su
autorización. La cifra no se da hasta medirla.
