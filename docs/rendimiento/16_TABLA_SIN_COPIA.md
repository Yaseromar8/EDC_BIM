# 16 · La tabla de inventario sin copiar las filas (29-nov-2026)

**Pedido del dueño:** «Sí, vamos». Es el punto 2 del doc 14.

## El problema

`InventoryDataGrid.jsx` recibía el inventario global y **clonaba cada fila** (`{ ...row }`) para la tabla. Con el
hospital completo (300.000 piezas) eso era **+895 MB**: casi la mitad de la memoria del inventario. Además, abrir la
tabla congelaba la pantalla 2,6 s.

## Por qué se puede quitar

**La tabla no escribe sobre sus filas.** Al editar (una celda o en bloque), `updateInventoryRows` crea filas
**nuevas**, tanto en su lista como en la global; las demás siguen siendo las mismas. Revisado en el código: ninguna
escritura en sitio sobre las filas de la tabla.

**Lo único que hacía la copia, se conserva exacto:**
- la fila sin `Name` pero con `name` recibe `Name`. Esa fila, y solo esa, se copia: la global no se toca;
- la lista de columnas: las claves que no son metadatos internos, en el mismo orden de primera aparición. Ahora cada
  clave distinta se mira una vez.

**Lo que cambia, a mejor:** el único escritor en sitio de las filas globales son los campos derivados de la Planilla
(`camposDerivadosVisor.aplicarAlInventario`), cuando cambia el itemizado. Antes la tabla se quedaba con los valores
viejos hasta reabrirla; ahora muestra los vigentes.

## Cambio

- `lib/filasParaTabla.js` (nuevo, función pura).
- `InventoryDataGrid.jsx`: el bloque de la copia pasa a ser una llamada a esa función, más el `import`. Es un tramo
  propio; el fichero lleva WIP ajeno, así que se publica **solo este tramo** sobre `origin/main`.

## Medido (300.000 piezas, inventario sintético del doc 14)

| | Antes (copia) | Ahora |
|---|---|---|
| Memoria extra de la tabla | **895 MB** | **2 MB** |
| Memoria total (inventario + tabla) | 1.921 MB | **1.029 MB** |
| Abrir la tabla (pantalla sin responder) | 2,6 s | 0,8 s |

## Pruebas

- `pruebas/filasParaTabla.prueba.mjs`: **11/11**. El juez es el algoritmo anterior, copiado literal de
  `origin/main`, sobre filas reales del normalizador y filas trampa:
  - mismas filas: claves, orden y valores;
  - mismas columnas, en el mismo orden;
  - 302 de 304 filas son las mismas (solo se copian las 2 que necesitan `Name`);
  - el inventario global no se modifica;
  - editar desde la tabla crea filas nuevas y deja intacta la global.
  - **Mutante** (escribir `Name` sobre la fila global): **2 fallas**. El banco lo detecta.
- inventoryIdentity 17, filtersCore 38, runtime 19, b5Lifecycle 5 e inventarioPorModelo 41: en verde.
- `filtersCore.interacciones` ×2 siguen fallando por lo mismo que antes (SOURCE_DRIFT: no encuentran la firma del
  componente `InventoryDataGrid`), no por este tramo.
- Compila sin errores.

**Sin probar:** la tabla real en el visor con el inventario del hospital. Lo natural es en su prueba local o al
publicar.

## Lo que queda del doc 14

3. **F1.4 · índice columnar de Filtros:** el clic de 2,6 s con 300.000 piezas.
4. F3 · propiedades bajo demanda, si tras esto la memoria (~1 GB con 300.000 piezas) sigue siendo un problema.
