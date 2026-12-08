# 24 · Planilla ↔ modelo: por qué «sufre» al seleccionar (8-dic-2026)

Se midió en la pestaña de producción del propietario, con CS_SECHURA: 61 modelos y 284.089 filas en Planilla, con
«Seguir el 3D» activo. Solo se leyó: no se guardó nada; lo único que cambió fue la selección del visor.

## 1 · Lo medido

| Acción | Bloqueo del hilo principal (tareas largas) | Cuándo se marca la fila |
|---|---|---|
| Elegir una pieza en el 3D (`setAggregateSelection`) | 3.446 ms + 903 ms + 1.276 ms ≈ **5,6 s** | a los **3.483 ms** |
| Solo la señal `inventory-selection-sync` con una pieza | 1.648 + 844 + 1.289 + 86 ≈ **3,9 s** | — |
| Solo la señal `inventory-selection-sync` vacía | **0,9 s** | — |
| Solo la señal `inventory-highlight-row` (marcar y desplazar la fila) | 0,22 s | — |

La señal que avisa a Planilla de que la selección cambió es lo que bloquea. El visor no es el problema. El clic en
una fila de Planilla vuelve como eco por el mismo camino (fila → `setAggregateSelection` → `inventory-selection-sync`),
por eso las dos direcciones van lentas.

La fila tarda en marcarse por el bloqueo. `getProperties` responde rápido, pero su respuesta espera en cola detrás de
los 3,4 s.

## 2 · La causa (código)

Cada vez que cambia la selección, `InventoryDataGrid.jsx` recorre las 284.089 filas **seis o siete veces**:

1. el efecto de `ambitoPartidas` → `refineInventorySelection(flattenedData, …)`;
2. `seleccionDelModelo` → `filasQueTocan` → `refineInventorySelection(rawData, …)` + `filasTabla.filter`;
3. `filasDePartidas` → `filasQueTocan(flattenedData, ambitoPartidas, …)` otra vez;
4. `displayList` → `inventoryRowKey` de cada fila;
5. `ordenVisible` → `inventoryRowKey` de cada fila.

En cada vuelta, por cada fila, se rehacen claves de texto:
- `inventoryRowKey`: `JSON.stringify` de la identidad;
- `viewerElementKey`: tres expresiones regulares (`_safeUrn`) más `JSON.stringify`;
- `refineInventorySelection` además recuenta el universo entero con `String(dbId)`.

Es el mismo patrón que tenía el clic de Filters (doc 23 §9): un trabajo pequeño, multiplicado por 284.089 filas y
repetido varias veces.

## 3 · Propuesta (el mismo resultado, sin cambiar lo que ve el usuario)

- **Clave de cada fila, una sola vez.** Se guarda `inventoryRowKey(fila)` y la clave del visor en un `WeakMap` por
  objeto fila. La identidad de una fila no cambia al editar un valor: una edición crea un objeto nuevo o no toca
  `scope_id/source_lineage/external_id`. Hay que comprobarlo antes de hacerlo.
- **`_safeUrn` una vez por modelo.** Con 61 URN distintas, no hace falta una vez por fila.
- **Recuento del universo, una vez por inventario.** Se guarda en un `WeakMap` por lista; ahora se rehace en cada
  selección.
- **No repetir el refinado.** `ambitoPartidas` y `seleccionDelModelo` piden lo mismo y pueden compartir una sola
  pasada.

Objetivo: elegir en el 3D o en la tabla en **menos de 0,5 s** con el hospital. Se demuestra con un banco en node a
esa escala y un oráculo: algoritmo viejo frente al nuevo, mismas filas y en el mismo orden. Las pruebas de
Planilla y Filtros tienen que seguir en verde, y la medida final se repite en su pestaña después de desplegar.

Fuera de alcance: `Viewer.jsx` (tiene trabajo ajeno sin commitear). Mover el aviso a Planilla antes de
`getProperties` ahorraría poco una vez quitado el bloqueo.

## 4 · Hecho en local (8-dic-2026, autorizado: «SI»)

Al final solo se tocaron dos funciones comunes. `InventoryDataGrid.jsx` y `Viewer.jsx` siguen igual.

- `lib/inventoryIdentity.js` · `inventoryRowKey` guarda la clave de cada fila en un `WeakMap`, junto con los siete
  campos de los que sale (`scope_id`, `source_lineage`, `external_id`, `element_key`, `source_urn`, `model_urn`,
  `dbId`). Si alguno cambia, por ejemplo al editar en sitio, se recalcula. Si la fila ya trae `element_key` válida,
  se devuelve esa misma cadena.
- `lib/filtersCore.js` · `refineInventorySelection` ya no construye la clave del visor de cada fila. Descompone las
  pocas claves de la selección, `[urnSegura, id]`, solo si son canónicas, y pregunta a cada fila por su modelo y su
  id. `_safeUrn` se calcula una vez por URN, y el recuento del universo se hace solo si hace falta.

**Banco en node a escala del hospital** (284.089 filas, 61 modelos; recalcula lo que hace la Planilla en cada
selección; media de 2 vueltas después de una de calentamiento):

| Caso | Antes | Después |
|---|---|---|
| 1 pieza | 3.863 ms | 428 ms |
| 5 piezas | 4.270 ms | 440 ms |
| 300 piezas | 3.917 ms | 531 ms |
| 2 filas antiguas sin identidad | 3.688 ms | 386 ms |

En los cuatro casos el oráculo da salidas idénticas: mismas filas, mismo orden, misma posición de la fila marcada.
También da lo mismo con filas editadas en sitio, linaje inválido, URN con `+/=` y claves raras en la selección.

**Pruebas:** 47 de 52 en verde (filtersCore*, inventario*, elementos*, planilla*, tabla*, partidas*). Las 5 que fallan
fallan igual sin este cambio: `popoutBrowser` (sin Playwright), `b5BackendPayload` (sin backend), `interacciones`
e `interaccionesIntegradas` (SOURCE_DRIFT en `InventoryDataGrid.jsx`) e `inventoryIdentity` (lee código de
`InventoryDataGrid.jsx` que cambió: `PIEZAS`/`clavesDePiezas`). La compilación sale bien.

**Visor local** (PQT8_TALARA, 3.102 filas):
- clic en la fila «Suelo [3279870]» → la pieza queda seleccionada en el 3D y Planilla la pone arriba en
  «Seleccionado en el modelo · 1»;
- seleccionarla desde el 3D → el grupo aparece a los 90 ms; al limpiar la selección, desaparece.

Falta medirlo con el hospital en su pestaña después de desplegar.
