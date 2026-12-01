# 80 · IDs de 8 cifras que salían como fechas

30-nov-2026 · en local, sin commit · visto por el propietario en la Planilla y en su Excel (Máncora, AR).

## 1 · La causa

`lib/inventoryTabla.js` (`fechaDeTexto`, desde el 23-oct, `3d2a1ca6`) leía como fecha **cualquier** valor de 8 cifras con
forma AAAAMMDD. Un ID de Revit como 21110203 se convertía en «03/02/2111» (año 2111, mes 02, día 03) en la Planilla,
en el orden, en los filtros «antes/después» y en el Excel (20630422 → 22/04/2063). Los que no forman una fecha válida
(21110193: día 93; 11423628: mes 42) seguían como números: por eso solo «algunos» IDs.

La forma compacta no se puede quitar: los parámetros DSI de fecha la usan (`04_20_DSI_FinReal1` = 20260924, en los
bancos de criterios de medida y del Excel).

## 2 · Lo hecho: se decide por COLUMNA

`fechaCompactaEnColumna(filas, campo)`: en una columna, «AAAAMMDD» es fecha salvo que ALGÚN valor de 8 cifras de esa
columna no sea una fecha válida (entonces es una columna de números: IDs). Sin nombres de parámetros en el código.
- `leerValor(raw, { fechaCompacta })`; sin opciones, como siempre.
- `tipoDeColumna` devuelve `fechaCompacta`; `textoDeCelda(raw, tipo)` y `celdaParaExcel(raw, tipo)` lo usan.
- `filtrar` y `ordenar` aceptan `fechaCompactaDe(campo)`; el valor escrito en el filtro se lee con la misma regla.
- La rejilla (`InventoryDataGrid.jsx`, hunk propio) decide con la columna **entera** (`flattenedData`), no con la muestra.

## 3 · Pruebas

| Prueba | Resultado |
|---|---|
| `inventoryTabla` (+13: IDs vs fechas DSI, celda, orden, filtro «=», filtro «antes de», la columna entera manda, sin opciones como siempre) | 88/88 |
| `inventoryExport` (+2: ID → número en el Excel; fecha DSI → fecha) | 40/40 |
| `criteriosDeMedida` · `planillaPerfil` (+porModelo) · `camposDerivados` · `planillaPartidas` · `planillaCobertura` · `planillaPlantilla` · `filasParaTabla` · `inventoryCatalogo` | todo verde |
| `filtersCore.popout` · `popoutScale` · `runtime` | verde; `interacciones` con los mismos 2 SOURCE_DRIFT de antes |
| build del visor | OK |

## 4 · Por qué hay varias columnas de «ID» (respuesta al propietario)

En un NWC exportado de Revit conviven identificadores de cosas distintas:

| Columna | Qué identifica |
|---|---|
| `Id › IntegerValue` · `ID de elemento › Value` | el ElementId del elemento en Revit (el mismo número por dos vías: la categoría «Id» de Navisworks y el parámetro de Revit) |
| `Tipo › Id` | el ElementId del TIPO de familia: lo comparten todas las instancias de ese tipo |
| `Item › GUID` · `Tipo › IfcGUID` | identificadores globales (GUID de Navisworks del elemento; GUID IFC del tipo) |
| `Id. elemento` (2/0/1/0/0/119/0/0/0) | la posición del nodo en el árbol del NWC: es lo que enlaza la fila con la pieza del visor; cambia si cambia la estructura del NWC |

Para contar o auditar elementos de Revit: `Id › IntegerValue` (o `ID de elemento`); por tipo: `Tipo › Id`.

## 5 · Corrección de rendimiento (30-nov)

La primera versión decidía «¿es fecha?» recorriendo, para cada columna visible, todas las filas de lo filtrado: con
151.000 filas abrir la Planilla pasó de 44 s a 196 s (medido; ver docs/visor/81 §5). Ahora:
- se decide sobre el inventario entero (`rawData`), una vez por carga, no cada vez que cambia lo filtrado;
- es una pregunta perezosa: solo se hace cuando aparece un «AAAAMMDD» que sería una fecha válida (en la muestra del
  tipo, en una celda visible, al filtrar u ordenar, al exportar). Una columna de IDs corta en su primer valor que no es
  fecha;
- solo se examinan textos de 8 a 12 caracteres.
Abrir la Planilla volvió a 44,5 s (publicado: 44,4 s). Banco: `inventoryTabla.prueba.mjs` 96/96.
