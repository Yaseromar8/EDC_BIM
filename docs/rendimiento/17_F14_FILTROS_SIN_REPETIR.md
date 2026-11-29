# 17 · F1.4: el clic de filtro sin repetir lo que no cambia (29-nov-2026)

**Pedido del dueño:** «Sí, vamos». Es el punto 3 del doc 14. Filters CORE sigue reabierto por el dueño para F0/F1.

## Antes de diseñar, medir

El doc 14 midió 2,6 s de pantalla congelada por clic con 300.000 piezas. Con el perfil y cada parte medida por
separado (150.000 piezas), un clic gastaba:

| Parte | Por clic | ¿Cambia entre clics? |
|---|---|---|
| El puente clona la Rosetta entera (`structuredClone`) | 488 ms | No: solo cuando un modelo carga o se va |
| `model.js` serializa la Rosetta para su huella (`JSON.stringify`) | 155 ms | No |
| La firma de la petición serializa otra vez la Rosetta | (incluido arriba) | No |
| `filtersCore` recorre todas las claves de todas las filas | 382 ms | No: solo con el inventario |
| **Contar facetas y coincidencias** (lo que depende del clic) | ~200 ms | Sí |

**Conclusión:** más de tres cuartos de cada clic eran trabajo repetido. No hacía falta reescribir Filtros (el índice
columnar completo del doc 10), sino dejar de repetir.

## Diseño (foto inmutable + memoización exacta)

- **`lib/fotoDeRosetta.js` (nuevo).** El visor escribe la Rosetta **en sitio** (`Viewer.jsx`), así que Filtros
  necesita una copia.
  - Ahora la copia se hace **una vez por cambio**, se **congela** y se reutiliza mientras el original no cambie.
  - En cada clic se comprueba si cambió, entrada a entrada y de forma exacta, que es más barato que clonar. Si cambió
    un solo valor, una clave o un modelo, se hace otra foto.
  - El paso del WIP ajeno que marca las hojas sin fragmentos se aplica a la copia nueva antes de congelarla.
- **Huella por identidad.** Un mapa congelado de una foto no puede cambiar, así que su identidad ES su contenido.
  - `model.js` (`_rosettaFingerprint`) y la firma de la petición en `filtersCore` usan esa identidad en vez de
    serializar.
  - Los mapas que no vienen de una foto siguen con la huella de siempre.
  - Se respeta la regla escrita en `model.js`: dos contenidos distintos nunca comparten índice. Como mucho, un índice
    se rehace sin necesidad.
- **`filtersCore`:** las claves «Grupo::Propiedad» de las filas se recuerdan por lista de filas **y** revisión.
  - El puente hace una lista nueva cuando la revisión cambia, también en las ediciones en sitio que la incrementan.
  - Sin revisión, se calculan siempre.

## Juez: `origin/main` contra `origin/main` + solo estos tramos

`scratchpad/f1/aplicar_f14.py` aplica los tramos sobre `origin/main`, sin el WIP ajeno del disco.
`scratchpad/f1/comparar_f14.mjs` ejecuta los dos sobre el mismo inventario, cada uno como lo hace su puente:
- **antes:** clonando la Rosetta en cada clic;
- **ahora:** con la foto reutilizada.

**13 de 13 escenarios idénticos**, con 52.000 y con 300.000 piezas: facetas (valores, conteos, totales y dbIds),
coincidencias y estado.
- Sin selección, una categoría, un nivel que falta en un modelo, «(No aplica)», «(Unassigned)», homónimo
  cualificado, alias suelto (inválido en los dos), combinada, modelo oculto y cero coincidencias.
- **La Rosetta cambiada en sitio** (otros dbId para un tercio del modelo B y uno del A): idéntico, y el dbId nuevo
  aparece en las coincidencias. La foto se rehízo.
- **Propiedad nueva en sitio con revisión nueva** (como los campos derivados de la Planilla): idéntico, y la
  propiedad nueva se filtra.

## Medido (300.000 piezas, índice ya construido)

| | Antes | Ahora |
|---|---|---|
| Clic de filtro, panel de 2 propiedades | **2,4 s** | **0,14 s** |
| Clic de filtro, panel de 5 propiedades | 2,4 s | 0,14 s |
| Quitar la selección (coinciden las 300.000) | 3,1 s | 0,6 s |
| Panel artificial de 13 propiedades (comparador) | 4,0 s | 1,5 s |

## Bancos

- `pruebas/fotoDeRosetta.prueba.mjs` (nuevo): **34/34**.
  - Mismo contenido que `structuredClone`; congelada; original intacto; escribir en la foto falla.
  - Nunca se reutiliza con 8 tipos de cambio (valor, clave nueva, quitada, renombrada con la misma cuenta, modelo
    nuevo, quitado, sustituido, 1 por "1").
  - Varias fuentes y `preparar`; huellas distintas.
  - **Umbral de escala:** lo escribí como «comprobar 3× más barato que clonar» antes de medir. Medido da 2,4× con
    claves cortas, así que la prueba exige «más barato» e imprime la proporción. Se dice aquí para que no parezca un
    umbral ajustado en silencio.
- Filtros (28 bancos, incluidos `runtime`, `runtimeMutants` y `b5Lifecycle`, que montan el puente): en verde salvo
  las 4 ajenas de siempre (`interacciones` ×2 SOURCE_DRIFT de `InventoryDataGrid`, Playwright y
  `b5BackendPayload`).
- Vistas guardadas V2 (63, 150, 117), inventoryIdentity, inventarioPorModelo y filasParaTabla: en verde.
- Compila.

## Lo que queda

- **Abrir Filtros la primera vez** con 300.000 piezas: ~2,5 s una sola vez por inventario. Son el índice y dos
  recorridos de todas las claves (`knownPropertyNames` y las claves cualificadas): se pueden unir.
- **Quitar la selección** sigue costando 0,6 s: construir y congelar 300.000 coincidencias.
- **Sin probar:** el visor real con el hospital.

## Al publicar

- Nuevo: `lib/fotoDeRosetta.js` y su banco.
- Solo los tramos sobre `origin/main`, porque los tres llevan WIP ajeno en el disco: `lib/filterRuntimeBridge.js`,
  `aps/utils/model.js` y `lib/filtersCore.js`. En `origin/main` el puente no tiene el paso de las hojas sin
  fragmentos, así que su tramo es `rosetta:fotoRosetta([host.rosettaToDbId || {}])[0]` (está en `aplicar_f14.py`).
