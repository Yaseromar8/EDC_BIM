# 78 · Conjuntos de modelos: qué se carga del frente

29-nov-2026 · en local, sin commit · decidido por el propietario («OK VAMOS») tras el doc 77.

## 1 · El problema, medido (doc 77)

Hospital de Sechura, frente 1_CENTRO_SALUD, 13–14 NWC. Con todos cargados la imagen tarda 0,2–3,8 s en
completarse tras cada movimiento y la memoria llega a 3,0–3,5 GB de 4,19. Con 4 modelos, ~0,08 s y estable. Los
interruptores de efectos (sombra, aristas…) no dieron una diferencia clara; el número de modelos sí.

## 2 · Lo que se hizo (como ACC y Tandem)

- **Cargado ≠ visible.** Cada modelo tiene una casilla «cargado» en el panel Modelos. Lo no cargado se descarga del
  visor (`unloadModel`: libera memoria, `hideModel` no) y no entra en el inventario, Filtros, la Planilla ni 4D.
  El ojo sigue siendo ocultar/mostrar lo cargado. Nunca se puede dejar cero modelos.
- **Conjuntos del frente** (servidor, migración 54, tabla `conjuntos_de_modelos`): «Guardar como conjunto» con lo
  cargado; los ve todo el equipo; se eligen en el selector «Cargar» (Todos / cada conjunto / Personalizado).
- **Por defecto del frente:** lo marca solo el administrador de la obra (`_es_admin_de_esta_obra`, 403 SOLO_ADMIN).
  Es con lo que abre quien no ha elegido nada en su equipo.
- **Con qué abre cada uno:** su última elección en ese equipo (localStorage `alephia.modelosCargados.<frente>`) →
  el conjunto por defecto → todos (lo de siempre). La vista compartida por enlace carga todos.
- **Saved Views:** si una vista pide un modelo no cargado (`viewer-request-models`), se añade a lo cargado. El
  restaurador no se tocó.
- **Inventario:** la precarga espera la selección del frente (máx. 4 s; si llega tarde y deja modelos fuera, se
  recarga). Las piezas de los modelos no cargados se quedan en la caché del navegador: volver a cargarlos no baja nada.

## 3 · Ficheros

| Fichero | Qué |
|---|---|
| `backend/sql/54_conjuntos_de_modelos.sql` (+ `_rollback`) | tabla, índice único de un solo «por defecto», permisos a `ecd_app` |
| `backend/conjuntos_de_modelos.py` | listar / validar / guardar / borrar / poner_por_defecto; 503 MIGRATION_MISSING sin tabla |
| `backend/routes/digital_twin.py` | `GET/POST /api/config/project/conjuntos` (hunk propio; el fichero lleva otro trabajo local) |
| `frontend-react/src/lib/conjuntosDeModelos.js` | lógica pura |
| `frontend-react/src/lib/useConjuntosDeModelos.js` | hook de App |
| `frontend-react/src/lib/inventarioPorModelo.js` | `soloLinajes` |
| `frontend-react/src/App.jsx` | hunks: hook, `modelosCargados` al visor, Filtros, 4D, LOB4D; precarga y recarga |
| `frontend-react/src/components/TandemSidebar.jsx` | pasa la lista entera y los conjuntos al panel Modelos |
| `frontend-react/src/components/SourceFilesPanel.jsx` / `.css` | barra «Cargar» y casilla por modelo |
| `frontend-react/src/lib/inventoryNormalizers.js` | opción `valores` (mapa de textos compartido entre normalizadores) |
| `frontend-react/src/lib/planillaPerfil.js` | perfil por modelo, `excluir`, lo que el perfil ya vio (lleva además WIP local del 26-oct: publicar por hunks) |
| `frontend-react/src/lib/camposDerivados.js` · `src/utils/camposDerivadosVisor.js` | tramos y sobrescribir los campos |
| `frontend-react/pruebas/planillaPerfil.porModelo.prueba.mjs` (nuevo) · `inventarioPorModelo.prueba.mjs` | bancos |
| `frontend-react/src/lib/filterRuntimeBridge.js` | avisos sin cambio no recalculan (lleva además WIP AJENO sin commitear: hojas sin fragmentos / `NON_RENDERABLE_LEAF`; publicar solo el hunk de `refresh`) |
| `frontend-react/src/lib/filtersCore.js` | claves de las filas solo si hacen falta |
| `frontend-react/pruebas/filtersCore.avisosSinCambio.prueba.mjs` (nuevo) | banco |
| `frontend-react/src/aps/utils/model.js` | nombres de propiedad por modelo (lleva además WIP AJENO: `NON_RENDERABLE_LEAF`/hojas sin fragmentos; publicar solo lo propio) |
| `frontend-react/src/lib/inventoryIdentity.js` | registro de claves escritas en sitio |
| `frontend-react/pruebas/filtersCore.nombresPorModelo.prueba.mjs` (nuevo) | banco |
| `frontend-react/src/lib/fotoDeRosetta.js` | foto por modelo |
| `frontend-react/pruebas/fotoDeRosetta.prueba.mjs` · `filtersCore.filasPorModelo.prueba.mjs` (nuevo) | bancos |

## 4 · Pruebas (29-nov, reales)

| Prueba | Resultado |
|---|---|
| `node frontend-react/pruebas/conjuntosDeModelos.prueba.mjs` | 28/28 |
| `inventarioPorModelo.prueba.mjs` | 47/47 |
| `capturarVistaV2` / `restaurarVistaV2` / `savedViewV2` | 63/63 · 150/150 · 117/117 |
| `inventoryConfig` / `frenteDeVistas` | 20/20 · 20/20 |
| `filtersCore` / `.runtime` / `.savedViewsBoundary` | 38 contrato verde · 19/19 · 6/6 |
| `backend/tests/test_conjuntos_de_modelos.py` | 19/19 |
| `ensayo_conjuntos_de_modelos.py` (PG18 desechable) | 6/6 PASS |
| `python -m pytest -q` | 3173 pasan, **1 falla**: `test_reconstruccion_desde_cero` (tablas `tableros*`, `cad_review_*`, `grupo*_documentos`, `vinculos_de_sustento` de otro trabajo local sin bootstrap; ninguna es de este cambio) |
| `vite build` | OK |

### 4.1 · En el navegador con el hospital (29-nov, banco 5181 → backend de producción, su sesión)

Mismo recorrido de cámara (6 posiciones fijas + órbita de 150 cuadros), Chrome del propietario:

| | 13 modelos | 4 modelos (AR, ST, PL, ME) |
|---|---|---|
| Imagen completa tras mover (mediana / máx.) | 644 / 697 ms | **97 / 195 ms** |
| Órbita | 145 fps, 0 tirones | 143 fps, 0 tirones |
| Memoria del montón JS | 2.559 MB | **1.555 MB** |
| Piezas en el inventario | 336.866 | 151.259 |

- Recargar la página abre con los 4 (la elección se recuerda) y el inventario baja solo esos 4.
- **Defecto encontrado y corregido:** desmarcar 9 casillas seguidas lanzaba 9 recargas del inventario en paralelo y la
  pestaña se colgó (montón ~3,7 GB). Ahora: una sola recarga 600 ms después de la última casilla, y nunca dos a la vez
  (si llega otro aviso, una más al terminar). Probado: marcar 2 seguidas → una recarga, 6 modelos, 181.551 piezas.
- **Pendiente (no es de este cambio, pero ahora se nota más):** cambiar un modelo tarda **~59–69 s** en poner al día
  el inventario, con **un bloqueo de ~22 s**. Medido con `longtask` y los eventos: ~18,6 s ocurren dentro de
  `tagInventory`, antes de `inventory-ready`, es decir en los campos derivados de la Planilla
  (`aplicarDerivados` → `deducirRoles(filas)` → `perfilarCampos` sobre las 9.586 columnas de todas las filas; solo
  recorrer las claves ya cuesta 1,3 s). Este frente tiene itemizado, así que también pasa al abrir el frente. Lo
  demás (~3,7 s) es el aviso del esquema y Filtros.

### 4.2 · Perfil de la Planilla por modelo (hecho, 29-nov)

Medido con marcas temporales (retiradas): de los 17,8 s de `aplicarDerivados`, **14,4 s son `perfilarCampos`**
(6.049 parámetros, 70 millones de valores, 1 millón de textos distintos); `deducirRoles` sin perfil 1,4 s, claves
0,5 s, estado por elemento 1,5 s. En este frente no sale ninguna columna de códigos: todo da «Sin partida».

Arreglo, con el mismo resultado: el perfil de cada modelo se calcula una vez y se recuerda por `linaje|huella` (sus
filas dependen solo de su pieza del inventario); el del frente se arma sumando los de sus modelos en su orden
(`planillaPerfil.js`, `perfilarPorTramos`; detalle de por qué es exacto en el comentario). El cargador por modelo
dice qué filas son de cada modelo (`tramosDelInventario`). Si los tramos no cuadran, el cálculo de siempre.

| Prueba | Resultado |
|---|---|
| `planillaPerfil.porModelo.prueba.mjs` (juez: perfilar todo junto; tope de 20.000 cruzando modelos, gemelo «X»/«Datos::X» en otro modelo, quitar uno, otro orden, tramos inválidos, roles y campos derivados fila a fila) | 17/17 |
| `inventarioPorModelo` (+3 casos de tramos) | 50/50 |
| `planillaPerfil` · `camposDerivados` · `planillaCobertura` · `planillaItemizado` · `planillaPartidas` · `planillaPlantilla` · `inventoryTabla` · `filasParaTabla` · `recorridoDePartida` | 25 · 16 · 16 · 40 · 44 · 20 · 75 · 11 · 6, todo verde |

En el hospital (Chrome, 5 ↔ 6 modelos):

| | Antes | Ahora |
|---|---|---|
| Bloqueo más largo al cambiar un modelo | 21,3–22,3 s | **7,1 s** |
| Bloqueo total | 26,2 s | 13,9 s (quitar) · 6,0 s (añadir) |
| Hasta que el inventario está al día | 59–69 s | ~49 s |

### 4.3 · Cambiar de modelos sin releer los demás (hecho, 29-nov)

1. **Un normalizador por modelo** (`inventarioPorModelo.js`, con el mapa de textos compartido para no duplicar
   cadenas): se recuerdan las filas y el esquema de cada modelo junto al inventario devuelto. La siguiente carga
   (`previo` = el inventario en memoria del mismo frente) reutiliza los modelos con la misma pieza (`linaje|huella`) y
   lee solo los demás. Quitar uno no lee nada; añadir uno lee ese; tras una extracción, solo el que cambió. Las filas
   se unen en el orden de la lista y el esquema por primera aparición: idéntico a leerlos todos (banco).
2. **Los campos de la Planilla se sobrescriben** en vez de quitarlos y volver a ponerlos: borrar una propiedad de
   150.000 filas las dejaba en modo diccionario de V8 (medido: recorrerlas 2,9 s con 151.000 filas frente a 1,3 s
   con 181.000). El perfil y las claves excluyen esos campos; el capítulo se quita solo donde ya no corresponde.
3. **Lo que el perfil ya vio no se vuelve a recorrer:** los códigos de cada parámetro con forma de código salen de
   sus valores distintos (si no llegaron al tope de 20.000; ningún relleno tiene forma de código) y las claves de las
   filas, de la lista del perfil (mismo orden). `deducirRoles` 1,8 s → ~0; claves 1,6 s → 0.

| Prueba | Resultado |
|---|---|
| `inventarioPorModelo` (§ reutilizar: quitar, añadir, añadir el primero, versión nueva, previo ajeno, esquema propio de cada carga) | 75/75 |
| `planillaPerfil.porModelo` (+ filas reutilizadas con campos, quitar un modelo, otro itemizado, sin itemizado, `excluir`, códigos y claves del perfil frente a recorrer las filas, tope de 20.000) | 34/34 |
| `inventoryNormalizers.plantillas` · `inventarioPorFilas` · bancos de la Planilla · vistas · Filtros | todo verde |

En el hospital (Chrome, 4 ↔ 5 modelos), medido con `longtask`, `long-animation-frame` y marcas temporales (retiradas):

| | Al empezar | Ahora |
|---|---|---|
| Quitar un modelo: inventario al día | 59–69 s | **6,2 s** |
| Añadir un modelo: inventario al día | ~50 s | **7,1 s** |
| Nuestro trabajo al publicar el inventario (unir modelos + Planilla + publicar) | ~22 s congelado | **~0,5 s** (unir 13 ms, Planilla 0,17–0,25 s, `tagInventory` 0,3–0,4 s) |
| Memoria con 4 modelos, ya asentada | 1.555 MB | 1.447 MB |

### 4.4 · Filtros (reabierto con autorización del propietario, 29-nov: «lo necesario para el profesionalismo y escalabilidad»)

Medido con los eventos `filter-progress` del propio motor (`computeMs`): al quitar UN modelo, Filtros calculaba
**6 veces** (1,97 + 2,70 + 0,41 + 0,54 + 0,60 + 0,59 = 6,8 s). Uno al cambiar los modelos, otro al llegar el
inventario, y **cuatro por `viewer-geometry-loaded`**, que LMV lanza por cada modelo que sigue cargado; cada aviso
forzaba el cálculo entero (`force:true`). Lo que se tomó en §4.3 por «el visor descargando» (2,2–2,7 s) era Filtros.

1. **Avisos sin cambio no recalculan** (`filterRuntimeBridge.js`, `refresh`): `inventory-ready`, `rosetta-ready`,
   `viewer-geometry-loaded` y `viewer-model-loaded` piden SIN forzar; si la firma de la petición (intención,
   revisión del inventario, Rosetta, modelos listos) no cambió, el cálculo daría lo mismo y solo se vuelve a
   APLICAR el resultado vigente al visor (lo que el aviso necesita: geometría nueva que aislar o pintar).
2. **Las claves de las filas solo se juntan si hacen falta** (`filtersCore.js`): sirven únicamente para validar una
   propiedad filtrada que no está en el esquema. Antes: 1,2 s en cada inventario nuevo aunque no hubiera filtros.

| Prueba | Resultado |
|---|---|
| Los 27 bancos `filtersCore.*` antes y después (código de salida y recuentos de cada uno) | **idénticos**. Ya fallaban antes, igual: `b5Memory` (pide `--expose-gc`), `popoutBrowser` (pide playwright), `b5BackendPayload` (pide un payload del backend), `interacciones` e `interaccionesIntegradas` (SOURCE_DRIFT: buscan un texto de `InventoryDataGrid.jsx` que ya no está) |
| `filtersCore.avisosSinCambio.prueba.mjs` (nuevo): cada aviso sin cambio no recalcula y sí reaplica; Rosetta o inventario que cambian, sí; restaurando una vista v2, nada; validación de propiedades igual | 9/9 — con el código anterior, **4 fallan** (el banco detecta el problema) |

En el hospital, quitar un modelo: **3 cálculos en vez de 6** (2,40 + 1,85 + 0,44 s), bloqueo total 5,5 s (antes
6,75 s), inventario al día en 5,2 s.

### 4.5 · Filtros espera al inventario y recuerda los nombres de propiedad por modelo (hecho, 29-nov)

3. **Esperar al inventario que viene** (`filtersCore.aplazar`, puente y `useConjuntosDeModelos`): quien cambia los
   modelos cargados marca `window.__inventarioEnCamino`; mientras tanto Filtros guarda la intención y publica
   PENDIENTE («Actualizando filtros…», código `INVENTORY_PENDING`) sin calcular, y calcula UNA vez cuando llega el
   inventario (la marca se quita justo antes de publicarlo). Plazo de 2 minutos: una marca olvidada no deja Filtros
   esperando. Si la recarga falla, se quita la marca y se recalcula con lo que hay. No se marca mientras se restaura
   una vista v2 (el restaurador manda). Antes se calculaba con el inventario VIEJO y la lista NUEVA de modelos, y ese
   resultado se tiraba al llegar el nuevo.
4. **Nombres de propiedad por modelo** (`aps/utils/model.js`, `_nombresDePropiedad`): las claves de las filas de cada
   modelo se recuerdan por su tramo mientras sus filas sean las mismas (comprobado fila a fila por identidad; la
   rejilla crea filas nuevas al editar). Las claves que alguien escribe en sitio se declaran
   (`inventoryIdentity.declararClavesEscritasEnSitio`; hoy solo los campos derivados de la Planilla) y se buscan
   siempre en las filas. **Invariante:** quien escriba una clave nueva en filas ya cargadas debe declararla.

| Prueba | Resultado |
|---|---|
| `filtersCore.avisosSinCambio` (+3: aplazar y calcular una vez con la intención acumulada; marca vieja; recarga fallida) | 12/12 |
| `filtersCore.nombresPorModelo` (nuevo; juez: `knownPropertyNames` sobre todas las filas): primera vez, recordado, quitar y volver a poner, edición con clave nueva y con clave quitada, campos derivados en sitio que aparecen y desaparecen, un capítulo en una sola fila, tramos inválidos, misma clave con otras filas | 16/16 |
| Los 27 `filtersCore.*` de siempre | idénticos a la línea base (mismos 5 que ya fallaban) |
| Vistas, conjuntos, inventario, Planilla | todo verde |

En el hospital (dos vueltas de cada):

| | Al empezar el día | Ahora |
|---|---|---|
| Quitar un modelo: inventario al día | 59–69 s | **2,6 s** |
| Quitar un modelo: congelamiento total | ~26 s (uno de 22 s) | **2,1 s** (el mayor 1,5 s) |
| Añadir un modelo: inventario al día | ~50 s | 8,4 s (lee ese modelo) |
| Añadir un modelo: congelamiento total | ~26 s | 3,6–4,6 s (el mayor 2,4–2,6 s) |
| Cálculos de Filtros por cambio | 6 | 2 |

**Lo que queda:** preparar las filas del índice (~0,5 s por cálculo: resolver cada pieza en la Rosetta e
`inventoryRowKey`) y la foto de la Rosetta, que se compara entera en cada petición (40–250 ms, varias veces por
cambio). Lo primero se puede recordar por modelo como los nombres; lo segundo necesita que el visor diga cuándo cambia
la Rosetta (hoy se escribe en sitio y por eso se compara).

### 4.6 · Filas preparadas por modelo y foto de la Rosetta por modelo (hecho, 29-nov)

5. **Arreglo de memoria del §4.5.4:** la caché de nombres guardaba referencias a las filas de hasta 48 modelos,
   también de los DESCARGADOS, y eso impedía liberar su memoria (y no servía: al volver a cargar un modelo sus filas
   son objetos nuevos). Ahora solo guarda los modelos de la lista actual.
6. **Foto de la Rosetta por modelo** (`fotoDeRosetta.js`): al cambiar un modelo, los mapas de los demás se
   reutilizan —la misma copia congelada, la misma huella— si su contenido es el mismo en todas las fuentes. Contrato
   de `preparar`: por modelo, y sin tocar los mapas que llegan congelados. El `preparar` del puente (marcas de hojas
   sin fragmentos, WIP AJENO) se ajustó a ese contrato con una línea (`Object.isFrozen`): publicarla con ese WIP.
7. **Filas preparadas por modelo** (`aps/utils/model.js`, `_buildFacetIndex`): lo que sale de cada fila (no participa,
   sin resolver, hoja sin geometría o fila preparada con su `rowKey`) se recuerda por tramo y se reutiliza si son las
   mismas filas (identidad) y la Rosetta de la que dependió es la misma (mapa de su URN y respaldo por linaje, por
   identidad). Las repetidas se descartan después, en orden, con un único `vistos`, como siempre. Solo los modelos
   de la lista actual.

| Prueba | Resultado |
|---|---|
| `fotoDeRosetta` (+13: quitar, cambiar un valor, cambiar las marcas, añadir, sin cambios, contenido final = foto desde cero) | 47/47 |
| `filtersCore.filasPorModelo` (nuevo; juez: el mismo cálculo sin tramos y, para las repetidas, un recuento absoluto): recordado, filtro activo, quitar, terminar de indexar, edición, repetidas entre modelos, respaldo por linaje, dos versiones a la vez, Rosetta sin foto/vacía/nula, tramos inválidos | 16/16 — mutantes: ignorar la Rosetta 10/16, ignorar la identidad de las filas 14/16, sin `vistos` global 15/16 (los tres detectados) |
| `filtersCore.nombresPorModelo` (+1: no se guardan las filas de un modelo descargado) | 17/17 |
| Los 27 `filtersCore.*` | idénticos a la línea base |

En el hospital (segunda vuelta de cada cambio; la primera vez que se añade un modelo tras abrir la página es más lenta
porque se perfila y se prepara por primera vez):

| | Al empezar el día | §4.5 | Ahora |
|---|---|---|---|
| Quitar: inventario al día | 59–69 s | 2,6 s | **2,1 s** |
| Quitar: congelamiento total | ~26 s | 2,1 s | **1,4 s** (el mayor 0,75 s) |
| Quitar: cálculos de Filtros | 6 | 1,05 + 0,4 s | **0,49 + 0,39 s** |
| Añadir: congelamiento total | ~26 s | 3,6–4,6 s | **2,7 s** (en frío, 6,4 s) |

**Plan anterior (ya hecho, §4.5.4 y §4.6):** cada cálculo que queda **reconstruye el índice de Filtros entero**
(`_buildFacetIndex` en `aps/utils/model.js`): recorrer las ~60 millones de claves para `knownPropertyNames` cuesta
1,1–1,3 s por sí solo (medido con `Object.keys` y con `for…in`: lo mismo) y pasa dos veces por cambio. Lo escalable
es un **índice por modelo** (como ya tienen el inventario y la Planilla): reutilizar las filas preparadas y los
nombres de propiedad de cada modelo mientras no cambien. La condición para hacerlo bien: las ediciones EN SITIO de
la rejilla (que hoy solo incrementan `markInventoryRevision`) tienen que invalidar el índice del modelo editado, si no
Filtros mostraría valores viejos. Requiere distinguir «inventario nuevo» de «edición en sitio» en `inventoryIdentity`.

**Lo que queda además:** la primera apertura del frente perfila todos los modelos una vez (14 s con 5 modelos del
hospital), y el propio Autodesk Viewer tarda lo suyo en cargar la geometría de un modelo.

## 5 · Para publicar (cuando el propietario lo autorice, por acto)

1. Aplicar `54_conjuntos_de_modelos.sql` como `ecd_migrator` en Cloud SQL.
2. Backend (Manual Deploy) → visor (Manual Deploy).
Sin la 54 o sin el backend nuevo, el visor funciona igual: carga/descarga y la elección local van; guardar conjuntos
dice que no se pudo.
