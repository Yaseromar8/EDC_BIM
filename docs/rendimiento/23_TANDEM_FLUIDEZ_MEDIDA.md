# 23 · Tandem: por qué va fluido, medido, y qué nos falta (7-dic-2026)

**Pedido del dueño:** «entra a Tandem, manipula el modelo, haz varias pruebas y ve cómo es
fluido y rápido, y qué nos faltaría».

**Cómo se midió:**
- **Dónde:** instalación HOSPITAL, en su Chrome. Equipo NVIDIA Ampere, 12 núcleos, 32 GB y pantalla de alta frecuencia, el mismo de docs/rendimiento/22.
- **Con qué:** guiones en la consola que mueven la cámara en cada fotograma y cuentan los fotogramas reales.
- **Repeticiones:** 3 por prueba, con la ventana delante.
- **Solo lectura:** no se guardó nada en Tandem. Una prueba de «aislar» dejó la escena en modo fantasma; se recargó la página y volvió a su estado.

---

## 1 · Qué es Tandem por dentro

| | Tandem (HOSPITAL) |
|---|---|
| Motor | **el mismo visor de Autodesk que usamos (LMV 7.127)**, con su SDK propio (DT 1.0.1028) |
| Dibujo | **WebGPU** (`GPUCanvasContext`), sin pedir nada al usuario |
| Modelos | 5 cargados, en formato OTG |
| Piezas dibujables | **141.408** fragmentos; Usage dice 119.094 elementos |
| Calidad encendida | sombra ambiental, antialias, aristas, líneas, fantasma, luz «Boardwalk» y dibujo progresivo. **No recorta calidad** |
| Caché en disco | **284 MB** en el sistema de ficheros privado del navegador (OPFS) |

## 2 · Las mediciones

### 2.1 Girar y acercarse

Giro de 360° en 4 s, y zoom de ida y vuelta en 3 s:

| Prueba | Imágenes/s | Fotograma típico | 5 % peor | Peor | Tirones >50 ms | Nítido al parar |
|---|---|---|---|---|---|---|
| Giro 0 | 116 | 7 ms | 14 ms | 139 ms | 1 | 55 ms |
| Giro 1 | 106 | 7 ms | 21 ms | 201 ms | 2 | 67 ms |
| Giro 2 | 101 | 7 ms | 21 ms | 49 ms | 0 | 75 ms |
| Giro 3 | 86 | 7 ms | 28 ms | 56 ms | 1 | 73 ms |
| Zoom 1 | 96 | 7 ms | 21 ms | 48 ms | 0 | 53 ms |
| Zoom 2 | 92 | 7 ms | 21 ms | 118 ms | 2 | 53 ms |
| Zoom 3 | 111 | 7 ms | 14 ms | 42 ms | 0 | — |

**Mientras gira, dibuja el modelo entero en cada imagen**: el progreso de dibujo es ≥ 99,2 % en las 343 muestras.
No esconde piezas al moverse. La fluidez viene del **motor WebGPU**, no de bajar la calidad.

### 2.2 Abrir

| | Tandem |
|---|---|
| Primera apertura de la sesión (visto, no cronometrado) | ~10 s |
| **Recarga, con su caché en disco** | visor a 2,4 s · primer modelo a 3,3 s · **los 5 completos a 7,1 s** |
| Cómo aparece | **modelo a modelo**: primero las instalaciones (MEP) y luego el resto. Se puede mirar desde el segundo 3 |

En frío, sin su caché, **no se midió**: habría que borrar los 284 MB de Tandem del navegador del dueño.

### 2.3 Seleccionar, aislar y encuadrar (por el visor, 5 muestras)

| | Tandem |
|---|---|
| Seleccionar → imagen nítida | 11 · 54 · 93 · 506 · 509 ms |
| Peticiones de red al hacer clic en una pieza | **0**: los datos de la pieza ya están en el navegador |
| Aislar 2.000 piezas | 203 ms |
| Encuadrar lo aislado | 597 ms (incluye el viaje de cámara de ~500 ms, doc de cámara del 10-sep) |
| Mostrar todo | 243 ms |
| Encuadrar todo | 621 ms |

### 2.4 Inventory (su tabla)

| | Tandem |
|---|---|
| Abrir Inventory con 117.895 filas | 1.ª vez: más de 8 s y menos de 33 s · 2.ª vez: **10,4 s** con la rueda girando |

Es su punto lento.

## 3 · Frente a nosotros (lo ya medido; **no es la misma obra**)

Nuestras cifras son de CS_SECHURA (26 RVT, producción, 2-dic, docs/rendimiento/22 §1.5) y del hospital en
docs/rendimiento/18 y 21. Para una comparación exacta hay que medir **nuestro** visor con el **mismo** hospital (§5).

| | Tandem | ALEPHIA View hoy |
|---|---|---|
| Motor por defecto | **WebGPU** | **WebGL**. WebGPU solo con `?graficos=webgpu` |
| Girar, con WebGPU | 86–116 imágenes/s, 5 % peor 14–28 ms | 141–142 imágenes/s, 5 % peor 7 ms (Sechura) |
| Girar, con WebGL (lo que ve todo el mundo) | — | 98–106 imágenes/s, peor fotograma **hasta 90 ms**, 3–6 tirones por vuelta |
| Nítido al parar | 53–75 ms | 135–183 ms |
| Reabrir | 7,1 s con 5 modelos | 10,7–12,2 s con 26 modelos (WebGPU) y 14,7–16,6 s (WebGL) |
| Datos de las piezas | ligeros y ya en el navegador; 0 peticiones al seleccionar | **bajan todas las propiedades de todas las piezas al abrir**: hospital ~26 s y ~1 GB (doc 21 §1) |
| Caché de geometría | **en disco del navegador (OPFS), 284 MB** | **también en disco (OPFS, `otg_cache`, 4.280 MB)**; corregido el 8-dic (§3 quinquies) |
| Tabla de inventario | 10,4 s para 117.895 filas | rápida una vez cargada; el coste está antes, al bajar el inventario entero |

**Lectura:**
- El motor gráfico ya lo tenemos igual o mejor: con WebGPU giramos al tope de la pantalla. Lo que nos falta es **tenerlo encendido para todos**.
- Lo que más se nota al abrir no es el dibujo. Es **la cantidad de datos** que bajamos antes de dejar trabajar.

## 3 bis · Medido el mismo día: nuestro View con CS_SECHURA (WebGPU, su Chrome, producción, solo lectura)

**No es el mismo hospital.** El de Tandem es `100005-CSRC001`; el nuestro es `100017-CNSG001`.
CS_SECHURA ya tiene **49 RVT y 677.678 piezas**, casi **5 veces** el HOSPITAL de Tandem (5 modelos, 141.408).

| Especialidad | ST | EE | PL | FS | DT | ME | SC | IT | MG | TP |
|---|---|---|---|---|---|---|---|---|---|---|
| Modelos | 10 | 10 | 9 | 5 | 6 | 2 | 2 | 2 | 2 | 1 |
| Piezas (miles) | 243 | 162 | 85 | 49 | 45 | 44 | 30 | 17 | 2 | 0,2 |

### Abrir (recarga con caché, 2 veces)

| Hito | Recarga 1 | Recarga 2 | Tandem (5 modelos) |
|---|---|---|---|
| Visor listo | 1,7 s | 2,7 s | 2,4 s |
| Primer modelo listo | 2,7 s | 4,0 s | 3,3 s |
| Inventario en memoria (243.770 filas) | 9,9 s | 9,3 s | no lo baja |
| Los 26 primeros modelos añadidos | 16,9 s | 17,5 s | — |
| Los 49 modelos listos | ~30 s | ~30 s (registro por segundo) | **7,1 s** |
| **Primera imagen nítida** | **32,4 s** | **32,6 s** | — |
| Memoria del navegador (JS) | 1.176 MB | 1.129 MB | 453–663 MB |

- Entre los 8 y los 32 s **no hay ni una imagen nítida**: van entrando modelos y el dibujo nunca termina.
- El hilo principal estuvo ocupado 1,4 s (0–10 s), 3,2 s (10–20 s) y 5,1 s (20–33 s), con 13 congelaciones de 200 ms a 1 s.

### Girar (360° en 4 s)

| | Imágenes/s | Fotograma típico / 5 % peor | Peor | Nítido al parar |
|---|---|---|---|---|
| **Los 49**, primer giro tras abrir | 21 | 7 / 14 ms | **6.624 ms** (se congela 6,6 s) | 498 ms |
| **Los 49**, giros 2 y 3 | 132 · 132 | 7 / 7 ms | 271 · 278 ms | 417 · 441 ms |
| **Recorte del tamaño de Tandem** (19 modelos ME+PL+ST, 145.159 piezas, el resto oculto) | 141 · 138 · 135 | 7 / 7–14 ms | 14 · 14 · 49 ms | **69 · 79 · 81 ms** |
| Tandem HOSPITAL (141.408) | 86–116 | 7 / 14–28 ms | 42–201 ms | 53–75 ms |

- Con los 49, mientras gira solo se dibuja **un tercio** del modelo por imagen (progreso 0,33; Tandem, 1,0). Por eso se ven piezas que aparecen y desaparecen.
- Con el mismo tamaño que Tandem, nuestro motor va **igual o mejor**.
- Para el recorte se ocultaron piezas sin tocar nada guardado, y se restauraron las 49 visibilidades exactas (49/49).

### Seleccionar, aislar y encuadrar (el modelo ST mayor, 185.322 piezas)

| | Nosotros | Tandem |
|---|---|---|
| Seleccionar → nítido | 5–24 ms; clic real 36 ms, sin tareas largas | 11–509 ms |
| Aislar 2.000 | 25 ms | 203 ms |
| Mostrar todo | 19 ms | 243 ms |
| Encuadrar lo aislado | 1.385 ms | 597 ms |
| Volver a la vista anterior | 1.135 ms | — |

**Conclusión medida:**
- **El motor no es el problema.** Con WebGPU y el mismo tamaño somos tan fluidos como Tandem, o más.
- La diferencia está en **cuánto cargamos de golpe**: 49 modelos y 678 mil piezas, además del inventario entero. Tandem carga 5 modelos.
- El resultado es una primera imagen nítida a los 32 s, un primer giro congelado 6,6 s y 1,1 GB de memoria.

## 3 ter · Perfilado (7-dic-2026, misma tarde) · corrige lo anterior

### Las «imágenes por segundo» de §2 y §3 bis no eran las del visor

- **Qué contaba antes:** el ritmo del navegador (`requestAnimationFrame`), que va a 140/s aunque el visor no pinte nada nuevo.
- **Cómo se mide ahora:** se cuentan las imágenes que el visor de Autodesk **presenta de verdad** (`presentBuffer` y cambios de cámara), con el mismo giro de 360° en 4 s, 3 veces.

| | Imágenes reales por segundo | Qué trae cada imagen |
|---|---|---|
| Tandem HOSPITAL (141 mil piezas) | **29 · 20 · 17** | el modelo **entero** (progreso 1,0) |
| Nosotros, los 49 (678 mil) | **26 · 28 · 29** · otra recarga 36 · 28 | **un tercio** del modelo; el resto aparece al parar |
| Nosotros, recorte del tamaño de Tandem (145 mil) | **42 · 35 · 32** | parcial: las piezas ocultas siguen contando |

**Lo que cambia:**
- Tandem **no pinta más rápido** que nosotros: pinta menos imágenes por segundo, incluso.
- Lo que se percibe como «fluido» es que **cada imagen trae el modelo completo**, sin piezas que aparecen y desaparecen.
- Nosotros, con 49 modelos, pintamos rápido pero incompleto.
- La sensación de Tandem se consigue con **menos modelos cargados** (§4.0), no con un motor distinto.

### Dónde se va el tiempo al girar (los 49, giro instrumentado)

Se cronometraron todas las funciones del visor de Autodesk que dibujan y las **149 escuchas** de eventos del visor, incluidas las nuestras.

| Qué | Tiempo en 5,5 s |
|---|---|
| Bucle del visor (`tick`) | 1.089 ms en 2.168 vueltas, ninguna de más de 11 ms |
| Dibujo por partes (`renderSome`) | 552 ms, 162 veces |
| Sombra ambiental (`computeSSAO`) | 10 ms |
| **Todas nuestras escuchas juntas** | **< 15 ms** (la mayor, la barra de progreso: 12 ms) |

- **Nuestro código no frena el giro.** El tiempo es del visor de Autodesk, dibujando por partes 678 mil piezas.
- Tras el giro aparecieron 5 tareas seguidas de ~190 ms, a los 18 s. Origen sin identificar; solo se vio una vez.

### El congelamiento de 6,6 s del primer giro

| Intento | Primer giro tras abrir | Peor fotograma |
|---|---|---|
| 1 (§3 bis) | se congeló | **6.624 ms** |
| 2 (instrumentado) | no | 264 ms |
| 3 | no | **14 ms** |

**Sale 1 de 3 veces.** No se reproduce a voluntad y no tengo la causa. No propongo tocar nada por esto hasta verlo otra vez.

### Los 32 s hasta la primera imagen nítida

- **Ocurre en las 2 recargas:**
  - los 49 modelos terminan de cargar a los ~30 s;
  - la primera imagen nítida llega a los 32,5 s, justo al terminar el último.
- **No hay un culpable escondido:** mientras entran modelos, el dibujo nunca termina.
- **El hilo principal estuvo ocupado en tareas largas unos 9,7 s de esos 32 s**, en 13 congelaciones de 0,2 a 1 s, en plena carga.
- Se arregla cargando menos (§4.0 y §4.1).

## 3 quater · Los botones del panel izquierdo (7-dic-2026)

**Cómo se midió:** desde el clic real hasta tres momentos:
- el primer cambio en pantalla;
- el panel pintado;
- el 3D nítido.

También se cuenta el bloqueo del navegador (tareas largas). Con los dos visores ya cargados.

### Abrir paneles

| Tandem | Pintado | Bloqueo | | ALEPHIA | Pintado | Bloqueo |
|---|---|---|---|---|---|---|
| Filters (1.ª / 2.ª) | 138 / 61 ms | 93 / 0 ms | | Filters (1.ª / 2.ª) | 130 / 72 ms | 124 / 65 ms |
| Assets | 284 ms | 76 ms | | Files (1.ª / 2.ª) | 20 / 12 ms | 0 ms |
| Files | 196 ms | 188 ms | | Seguimiento | 7–10 ms | 0 ms |
| Systems | 365 ms | 415 ms | | **Tablero, abrir** (3 veces) | **4,6** · 1,34 · 1,03 s | **1,0–1,4 s** |
| Dashboards | 34 ms | 0 ms | | **Tablero, cerrar** (3 veces) | **4,6 s** la 1.ª; luego 6–7 ms | **4,6 s** la 1.ª; luego 0 |

**Abrir paneles: estamos a la par o mejor**, salvo el **Tablero**: bloquea 1–1,4 s al abrir y 4,6 s la primera vez que se cierra.

### Clics dentro de Filtros (ocultar y volver a mostrar)

| | Hasta ver el 3D nítido | Bloqueo |
|---|---|---|
| Tandem · quitar / volver un **modelo** (37 mil piezas) | 217 / 239 ms | 206 / 208 ms |
| Tandem · quitar / volver un **nivel** (13 mil) | 667 / 255 ms | 454 / 246 ms |
| ALEPHIA · quitar / volver **Eléctricas** (10 modelos, 64 mil filas, de 678 mil piezas) | **2,7 / 3,5 s** · otra vez 3,9 / 5,0 s | **2,7 / 3,5 s** · 3,9 / 5,1 s |

**Dónde se va el tiempo en el nuestro**, cronometrando las funciones del visor de Autodesk durante el clic:

| | Quitar | Volver |
|---|---|---|
| Visor de Autodesk: marcar piezas (`setFlagFragment`, 329 mil y 482 mil llamadas) | 71 ms | 113 ms |
| Visor de Autodesk: redibujar y quitar/añadir modelo | < 5 ms | < 5 ms |
| **Nuestro código** (bloqueo total menos lo anterior) | **~3,8 s** | **~4,9 s** |

- **El 95 % del tiempo de un clic en Filtros es nuestro cálculo**, no el visor de Autodesk.
- Aunque nuestro modelo es 4,8 veces mayor, escalar los 0,2–0,45 s de Tandem daría 1–2 s; tardamos 3–5 s.
- Al terminar se comprobó Sources 49 de 49: nada quedó oculto.

**Lo que hay que hacer** (sin código hasta tu visto bueno):
- Localizar en `filtersCore.js` y `filterRuntimeBridge.js` qué paso recorre las 243.770 filas en cada clic. Ojo: hay trabajo ajeno sin commitear en esos ficheros.
- Hacer que quitar o poner una casilla **solo toque las piezas de esa casilla**: es lo que hace Tandem.
- Lo mismo para el Tablero: qué se monta al abrir y qué se rehace al cerrar.

## 3 quinquies · ¿Por qué Tandem reabre rápido «al día siguiente» y nosotros no? (8-dic-2026)

**Pregunta del dueño:** «creo que Tandem solo carga una vez toda la data y el modelo, y luego, si vuelvo
de días o mañana, el modelo abre rápido. ¿Por qué el nuestro demora?».

### Lo que guarda cada uno en el disco del navegador (medido en su Chrome)

| | Tandem | ALEPHIA View |
|---|---|---|
| Geometría en disco (OPFS) | 284 MB | **`otg_cache`, 4.280 MB**: el visor de Autodesk ya la guarda, igual que en Tandem |
| Inventario | no lo baja | caché `alephia-inventario-piezas-v1` (8 MB); la petición tarda 0,48 s |
| IndexedDB | — | 20 MB (`edc_cde`, cola de subidas) |

**La primera idea era cierta solo a medias.**
- Nosotros **también** guardamos la geometría y **no** la volvemos a bajar.
- La diferencia está en **cómo abrimos los modelos**.

### Dónde se van los ~30 s al reabrir (con todo en caché)

`Viewer.jsx` abre los modelos **en una sola cola, uno detrás de otro** (`loadModelSequentially`, `Viewer.jsx:2231`). Por cada uno de los 49, hace esto antes de pasar al siguiente:

1. `Document.load` pide el **manifiesto** a Autodesk (red);
2. `downloadAecModelData` pide los **datos AEC** del modelo (red);
3. `loadDocumentNode` abre el modelo (la geometría sale del disco);
4. `fitToView` encuadra la cámara **en cada modelo** (49 encuadres durante la carga).

**Medido en la recarga:**
- 183 peticiones a `cdn.derivative.autodesk.com`, la última a los 21,6 s;
- cada modelo nuevo entra cada ~0,6 s, así que los 49 en serie suman ~30 s.

**Tandem:**
- abre 5 modelos, así que el mismo coste por modelo serían ~3 s;
- su dato de cada pieza lo sirve su propio servicio de una vez.

**Además, nuestro servidor:**
- 10 peticiones de ~1 s cada una al empezar, en paralelo: proyecto, vistas, conjuntos, pins…;
- `check-updates` tarda 3,5 s.

Es la latencia de Render; no bloquea el 3D, pero retrasa los paneles.

### ¿Está bien como funciona el nuestro?

**Funciona, pero no está bien para 49 modelos.**

- **Por qué hay cola:** se puso para que el primer modelo fije el desplazamiento común (`globalOffset`) antes que los demás. Si no, un modelo podía quedar descolocado.
- **El problema:** eso solo exige que **el primero** vaya solo. Los otros 48 podrían abrirse varios a la vez.

**Propuesta, sin código hasta tu visto bueno:**
1. El primer modelo, solo. Los demás, **de 4 a 6 a la vez** en lugar de 1.
   - Estimado: los ~30 s bajarían a ~6–10 s.
   - Es una estimación; hay que medirla en local antes de afirmarla.
2. **Un solo encuadre** al final (o al primer modelo), no 49.
3. Guardar el manifiesto y los datos AEC de cada versión en la caché del navegador. Una versión de un modelo no cambia, así que se piden una vez y no en cada apertura.
4. Y, sobre todo, el **conjunto por defecto** (§4.0): con 19 modelos en vez de 49, todo lo anterior se divide entre 2,5.

## 3 sexies · Con 61 modelos (8-dic-2026, el dueño subió 12 más)

Medido en su Chrome con WebGPU, recargando con caché:

| | 49 modelos (7-dic) | **61 modelos (8-dic)** |
|---|---|---|
| Piezas | 677.678 | **737.323** |
| Primer modelo | 2,2–3,3 s | 2,2 s |
| Inventario en memoria | 9,3–9,9 s | 8,5 s |
| Todos los modelos listos | ~30 s | **41,6 s** |
| Primera imagen nítida | 32,5 s | **43,7 s** |
| Memoria del navegador (JS) | 1.129–1.176 MB | **1.495 MB** |
| Giro: imágenes reales por segundo | 26–36 | 41 · 30 · 30 |
| Giro: parte del modelo en cada imagen | un tercio | **un tercio** (0,33) |
| Giro: peor fotograma | 14–296 ms | 21–35 ms |

**Ritmo de entrada de los modelos:**
- 43 a los 24 s, 57 a los 36 s y los 61 a los 41,6 s;
- con la cola en serie, cada modelo de más suma su tiempo a la apertura.

**La «velocidad de fotogramas objetivo»** (captura del dueño: «Media (30)») es `progressiveFpsTarget = 30`, **igual en Tandem**.
- El visor de Autodesk intenta mantener 30 imágenes por segundo y en cada una dibuja lo que cabe en ~33 ms.
- **Tandem**, con 141 mil piezas, cabe entero.
- **Nosotros**, con 737 mil, solo cabe un tercio. El resto aparece al parar.
- Subir el objetivo a 60 daría más imágenes, pero aún más incompletas. Bajarlo a 15 las completaría más, con un giro a saltos.
- **La palanca de verdad es cuántas piezas hay cargadas y visibles**, no este ajuste.

**En la captura del dueño, «Gráficos WebGPU» sale «no es compatible con este navegador».**
- En su Chrome de las pruebas, WebGPU sí está activo (`_useWebGPU = true`).
- Esa captura parece de **otro navegador o equipo**. Ahí el visor va con WebGL: más tirones, docs/rendimiento/22 §1.5.

## 3 septies · El «doble modelo»: ST-400010 es el encofrado (8-dic-2026)

El dueño vio losas y ductos dobles y señaló `100017-CNSG001-131-ZZ-MD-ST-400010.rvt`. El dueño aclara que **es el modelo de encofrado**.

Medido comparando los identificadores de Revit (misma pieza = mismo identificador):
- ST-400010 tiene 376.224 piezas y ocupa toda la parcela (x −77…71 m, y −92…77 m, z −6,3…23,1 m);
- repite el 72 % de ST-101010 (103.163 piezas), el 60 % de ST-301010 y el 41 % de ST-300010;
- con los demás ST comparte ~3.300 (base común), con arquitectura menos de 90.

**No es un fallo del visor:** el encofrado se modeló sobre las mismas piezas de concreto, así que con los dos cargados cada pieza se dibuja dos veces en el mismo sitio. Además suma un 50 % de piezas a la obra (737 mil → sin él, ~361 mil).
- **Qué hacer:** que no esté en el conjunto por defecto; cargarlo solo cuando se trabaja el encofrado (un conjunto «Encofrado» aparte).

## 4 · Qué nos falta, por orden de efecto (revisado con lo medido en §3 bis)

0. **Abrir con un conjunto ligero, no con los 49.** Ya existe y está publicado: son los «Conjuntos de modelos», `5e3b9299`. Se usan en el panel Modelos, con el selector «Cargar» y el botón «Guardar como conjunto».
   - Hoy CS_SECHURA abre con **todos** porque no hay ningún conjunto marcado «por defecto». La regla es: tu última elección; si no hay, el «por defecto»; si no hay, todos.
   - Basta con que el administrador marque uno «por defecto», por ejemplo ST+PL+ME. Con ese tamaño, la imagen queda nítida en 69–81 ms al parar (Tandem, 53–75 ms).
   - **Sin código.**
1. **Que lo cargado se vea antes.** Hoy no hay imagen nítida hasta los 32 s, porque los modelos entran uno tras otro y el dibujo nunca termina.
   - Tandem enseña el primer modelo a los 3 s y deja girar.
   - Opción a estudiar: pintar y dejar nítido lo ya cargado mientras entra el resto, o cargar primero el conjunto por defecto y el resto solo si se pide.
2. **El primer giro tras abrir se congeló 6,6 s una vez de tres** (§3 ter). Tandem no lo hizo en ninguna prueba.
   - **Causa sin averiguar.** Puede ser del visor de Autodesk (preparar la geometría en la tarjeta) o nuestro.
   - Hay que perfilarlo antes de tocar nada.
3. **WebGPU por defecto, con vuelta a WebGL si el equipo no puede.** Es lo que da a Tandem la suavidad al girar.
   - Faltan tres cosas:
     - desplegar `7b5e2d2c` (selección visible) y `348dc378`;
     - probar en WebGPU colores por filtro, temas, marcas, comparador y AR;
     - **portar los sombreadores del 4D/LOB** (`LOB4DExtension.js`, protegido, necesita tu permiso) y de la ortofoto, que hoy no se dibujan en WebGPU.
   - Mientras tanto, se puede encender **solo cuando la obra no usa 4D ni ortofoto**.
4. **No bajar todo el inventario al abrir** (doc 21, «Paso 3», diseñado y sin construir).
   - Tandem baja una ficha ligera por pieza y deja trabajar desde el segundo 3.
   - Nosotros bajamos ~250 propiedades por pieza antes de que el visor sea útil, y solo usamos el 22–26 %.
   - Es lo que más tarda en el hospital.
5. **Que el modelo aparezca por partes.** Tandem muestra el primer modelo a los 3,3 s y añade los demás encima.
   - Hay que medir cuándo pintamos la primera imagen útil con 26 modelos.
   - Pintar primero la especialidad más liviana, o la que se eligió, da la misma sensación.
6. **Caché de geometría en disco (OPFS): YA LA TENEMOS** (§3 quinquies, medido el 8-dic). En su Chrome, `otg_cache` ocupa 4.280 MB. Lo que nos frena es abrir los modelos en serie.
7. **Viajes de cámara suaves.** Ya está a la par: medido el 23-oct, ~490 ms frente a ~500 ms.

**Lo que NO hace falta copiar:**
- Tandem no tiene ningún truco de calidad: dibuja todo, con sombras y aristas.
- Su Inventory es más lento que el nuestro una vez cargado.

## 5 · Plan para acercarnos a Tandem (8-dic-2026, con lo medido en 61 modelos)

Objetivo, con las cifras de Tandem como referencia: modelo visible a ~3 s, nítido al parar, clic del panel izquierdo por debajo de 0,3 s.

| # | Qué | Código | Efecto esperado (a medir antes/después) |
|---|---|---|---|
| A | **Conjunto por defecto ligero, sin encofrado** (§3 septies, §4.0) | No: lo guarda el administrador | La mayor palanca: menos piezas = cada imagen completa al girar, como Tandem |
| B | **Cargar en paralelo**: el primer modelo solo, el resto de 4 en 4, y un único encuadre al final (§3 quinquies) | Sí, `Viewer.jsx` (cola `loadModelSequentially`) | Hoy 41,6 s en serie; la red ya lo permite. Cifra real solo midiendo |
| C | **Filtros: tocar solo las piezas afectadas** por la casilla (§3 quater) | Sí, `filtersCore.js` / `filterRuntimeBridge.js` (hoy con cambios ajenos sin commitear: hay que coordinar) | 3–5 s por clic → objetivo < 0,3 s |
| D | **Inventario a demanda** (§4.4, doc 21 «Paso 3») | Sí, diseñado sin construir | Quita ~8,5 s de la apertura |
| E | **WebGPU para todos con vuelta a WebGL**, y que el panel de ajustes de Autodesk diga la verdad | Sí; el 4D necesita permiso (`LOB4DExtension.js` protegido) | Giro más suave en equipos con WebGL |
| F | Tablero: abrir 1,0–1,4 s y cerrar 4,6 s la primera vez (§3 quater) | Sí | Perfilar antes de tocar |

Orden propuesto: **A hoy (sin código)**, luego **B** en local con medición antes/después en el mismo Chrome, luego **C**, **D**, **E**, **F**. Nada se publica sin tu visto bueno.

## 6 · Lo que se ve distinto, además de la fluidez (8-dic-2026)

1. **Panel Filtros**: hecho en local (v2 aprobada por el dueño): `docs/ux/FILTROS_PANEL_SOBRIO.md`.
2. **Ventana «Propiedades» de fábrica** flotando sobre el modelo, aunque esté vacía («No hay propiedades para mostrar»). Tandem las muestra en un panel lateral fijo.
3. **Barra de herramientas de fábrica** de Autodesk abajo al centro. Tandem la quita: la navegación va arriba a la izquierda y abajo una barra fina (rótulos, «Facility Details»).
4. **Fondo del visor**: el nuestro sale lila liso; el de Tandem, gris claro neutro.
5. **Buscador de elementos** arriba al centro («Search HOSPITAL»); nosotros no lo tenemos en la barra superior.
6. **Rótulos de nivel** sobre el modelo (Nivel 1, Nivel 2…).
   - Lo nuestro equivalente está en `ViewerLabelsBar.jsx`, protegido.

## 7 · ACC en el celular (captura del dueño, 8-dic-2026)

Abrió `ES Edificio 101010_Navisworks` en la app de ACC, con «Nuevo visor» activado, y va fluido. Esa vista es la de ST-400010.
- Es **un solo modelo**: 42.018 fragmentos medidos en nuestro visor. Los 61 de CS_SECHURA suman unas 17 veces más.
- La app de ACC abre un modelo cada vez.
- Comparación justa: abrir en nuestro View, en el mismo celular, un conjunto con solo ese modelo, y medir.
- Lo que hace por dentro «Nuevo visor» no se puede saber desde una captura; no se afirma nada de su motor.

## 8 · Corte «macizo» frente a Revizto «hueco», y piezas que desaparecen al acercarse (8-dic-2026)

**El relleno rayado del corte no es geometría.** Leído en el código de LMV 7.133:
- con un plano de corte activo, todos los materiales pasan a dos caras (`side = DoubleSide`);
- las caras interiores que deja ver el corte se pintan en el sombreador con un rayado (`calculateHatchPattern`, preferencia `displaySectionHatches`, por defecto encendida);
- no se calcula ninguna «tapa»: el aspecto macizo es pintura por píxel sobre la misma geometría.
- **Conclusión:** dejarlo hueco como Revizto no baja ni la memoria ni la carga. El peso es el mismo.
- El aspecto de Revizto se acerca apagando `displaySectionHatches`: se ve el interior de la pieza en vez del rayado. Hay que probarlo en pantalla. Según LMV, no aplica a cajas de sección.

**Las piezas que desaparecen al acercarse o alejarse y vuelven al parar** son el dibujo progresivo (§3 sexies):
- con los 61 modelos, en cada imagen solo cabe un tercio;
- el resto se completa cuando la cámara se detiene.
- Tandem no lo hace porque cabe entero (141 mil piezas).
- Remedio: menos piezas cargadas (conjunto por defecto sin el encofrado, §3 septies).
- Apagar el dibujo progresivo lo quita, pero el giro va a saltos.

## 9 · Filtros: el clic, de 3,7–6,0 s a 0,3–0,4 s (8-dic-2026, en local, sin commit)

**Causa medida.** Banco en node con el código real, a la escala del hospital: 243.770 filas, 61 modelos, 6 propiedades.

| Paso del clic | Antes | Después |
|---|---|---|
| Facetas (`calculateBucketsFromPostgres`) | 0,20–0,30 s | igual |
| **Repartir coincidencias por modelo** (`filtersCore.js`) | **3,5–5,7 s** | **0,01–0,14 s** |
| Total por clic (ocultar 10 modelos / volver / con predicado) | 3,7 / 5,5 / 1,1 s | 0,28 / 0,30 / 0,26 s |

- El reparto recorría las 244 mil coincidencias **una vez por modelo** (61 veces), con dos `_safeUrn` por pieza: ~15 millones de vueltas.
  - Cuadra con producción: 2,7–5 s, y «volver» más lento que «quitar».
- Ahora es una sola pasada, con la URN segura recordada por modelo.
- **Oráculo:** el reparto viejo, recalculado aparte, da exactamente lo mismo en 9 casos: sin y con ocultos, con predicado, cero coincidencias y URN repetida (listas distintas, mismo contenido).

**Resaltar al pasar el ratón por un valor** (como Tandem):
- `TandemFilterPanel.jsx` avisa con el evento `filtros-resaltar-valor`; `filterRuntimeBridge.js` usa `viewer.impl.highlightObjectNode(model, id, on, true)`, en modo simple: solo la bandera de la pieza.
- Espera 120 ms antes de pintar, salta las piezas seleccionadas y quita exactamente lo que puso.
- Se limpia al salir del panel, al cerrarlo y al desmontar Filtros.
- No resalta valores de más de 60.000 piezas.
- Prueba: `pruebas/filtersCore.resaltarAlPasar.prueba.mjs`, 6/6.

**Pruebas de Filtros:** 46/50 en verde. Los 4 fallos no dependen de este cambio:
- `popoutBrowser`: falta `playwright`;
- `b5BackendPayload`: necesita un backend que aquí no corre;
- `interacciones` e `interaccionesIntegradas`: SOURCE_DRIFT en `InventoryDataGrid.jsx`, un fichero con cambios ajenos que no se tocó.

**Falta:**
- verlo en el visor real con su sesión: el tiempo del clic de punta a punta (con el dibujo del visor) y el aspecto del resaltado;
- después, su visto bueno.
