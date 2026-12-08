# 86 · Asistente de auditoría en el visor: cómo lo abordaría, por fases (8-dic-2026)

SOLO propuesta, nada construido. Responde al doc 84 de Tandem (`84_ASISTENTE_TIPO_TANDEM_PROPUESTA.md`, de otra sesión): lo que se midió del asistente de Tandem y lo que choca con las
reglas del propietario. Se apoya en lo que ya existe: Filtros (`a65a74d7`, clic en 0,3–0,4 s a escala del hospital),
Planilla (selección en ~0,4 s, doc 24, en local) e inventario estrecho con catálogo de columnas (doc 21, E1–E4).

## 1 · La idea en una frase

**Las cifras las calcula siempre ALEPHIA (el visor o el servidor), nunca una IA.** El asistente es una forma más
rápida de pedirlas. Así cada respuesta se puede corroborar: trae la consulta exacta que se hizo y el botón «ver las
filas», que abre la Planilla con esos elementos. Esto cumple la regla del 22 y 24-oct («cada cifra debe poder
corroborarse») aunque algún día entre una IA, porque la IA solo elegiría la consulta.

## 2 · Lo que ya tenemos y Tandem resuelve con IA (escalones 1–4 del doc 84 de Tandem)

| Lo que hace Tandem (12–25 s) | Lo nuestro hoy, sin IA |
|---|---|
| Aislar nivel, modelos o categoría; mostrar todo | Filtros: una casilla, 0,3–0,4 s con el hospital |
| Elementos por modelo y por nivel | Recuentos de Filtros, al lado de cada valor |
| «¿Qué tengo seleccionado?» | Planilla «Seguir el 3D» → «Seleccionado en el modelo» |
| Un filtro y contar; dos condiciones | Dos facetas en Filtros; el total sale arriba |
| Colorear por propiedad | Temas de color de Filtros (Tandem no tiene esto: pinta a mano) |

Lo que nos falta es **preguntarlo en una sola caja**, en vez de saber dónde está cada casilla.

## 3 · Fases, de lo simple a lo complejo

### F0 · La caja de preguntas, sin IA (solo el visor)

Un panel angosto, como el de Tandem: frase de presentación, 4 preguntas sugeridas, una caja y el historial de la
sesión. La caja no entiende lenguaje libre: **reconoce palabras del propio frente**, que salen del catálogo de columnas
y de los valores de Filtros («columnas», «Nivel 1», «ST», «Puertas»), más unos pocos verbos fijos (aislar, mostrar
todo, contar, colorear, seleccionado, planta).

- «columnas nivel 1» → aplica las dos facetas en Filtros, aísla y responde «279 elementos», con «ver las filas».
- Si no reconoce algo, lo dice y ofrece los valores que sí existen. No adivina.
- Respuesta: al instante. Usa el mismo motor que Filtros y Planilla.

Medida de éxito: los escalones 1–4 del doc 84 de Tandem contestados bien, cada uno en menos de 1 s, frente a los 12–233 s de
Tandem. La prueba de las puertas, que en Tandem falló dos veces, tiene que salir.

### F1 · Sumas y auditorías exactas en el servidor (sin IA)

Es donde Tandem falla. Con el inventario estrecho, el navegador no tiene todas las columnas. El servidor sí, en
PostgreSQL B1, así que se calcula allí, solo leyendo:

- **Sumar** un campo numérico (longitud, área, volumen) de lo filtrado, agrupado por nivel, modelo o categoría, **con
  su unidad** (la del catálogo). Sin límite de 500: las 16.937 tuberías entran enteras.
- **Auditorías fijas**: parámetro vacío (Marca, Nivel, código de partida), elementos sin nivel por modelo y
  categoría, valores fuera de un rango, el mismo tipo con valores distintos y duplicados por identidad.
- Cada resultado trae una tabla y tres botones: **Aislar** en el 3D (por claves de elemento, el camino de Planilla),
  **Ver en la Planilla** y **Excel**.

Objetivo: menos de 3 s con el hospital (284.089 filas). Se demuestra antes en un ensayo con PostgreSQL desechable,
igual que E1 del doc 21.

### F2 · Auditorías guardadas por frente (sin IA)

La «biblioteca de indicaciones» de Tandem, pero con reglas: el administrador guarda una auditoría («columnas sin Marca
en ST») y cualquiera la vuelve a correr. Al subir una versión nueva, la misma auditoría compara antes y después
(«332 → 41 sin Marca»). Es el uso que pidió el propietario: auditoría y revisión de modelos.

### F3 · IA solo para traducir la pregunta (solo si el propietario levanta la regla)

La IA recibe la pregunta libre y **elige** una de las consultas de F0–F2 con sus parámetros, sacados del catálogo. No
suma, no cuenta y no inventa: el número lo da el servidor y se muestra la consulta usada. Solo lectura, por usuario,
con tope de gasto. La clave va en el entorno de Render y la pone él, nunca en el chat. Qué IA usar lo decide él.

Sin herramientas de geometría: interferencias y normas (escalón 7) quedan fuera, como en Tandem.

## 4 · Orden y por qué

1. **F0 y F1 primero.** No necesitan levantar ninguna regla. F0 iguala a Tandem en lo simple, pero al instante; F1 le
   gana donde Tandem falla (sumas exactas, auditorías completas).
2. **F2** cuando F1 esté en uso.
3. **F3** solo si, usando F0–F2, la caja de palabras se queda corta. Decide el propietario.

Cada fase se mide con la misma escalera de preguntas que se usó con Tandem (doc 84 de Tandem, §2): respuesta, acierto y tiempo,
lado a lado.

## 5 · Decisiones del propietario

1. ¿Empezamos por **F0 + F1**, sin IA?
2. F1: ¿qué auditorías fijas primero? Propuesta: Marca vacía, sin nivel y sin código de partida.
3. F0: ¿dónde va el panel? Propuesta: un icono más en el carril izquierdo, «Preguntar», que abre a la izquierda como
   Filtros.

## 6 · Decidido por el propietario (8-dic-2026)

1. **Se empieza por F0 + F1, sin IA.**
2. **Auditorías de F1, por orden:**
   1. parámetro vacío, **eligiendo él el parámetro** (no solo Marca), para usarlo con los de su estándar;
   2. elementos sin nivel, por modelo y categoría;
   3. elementos sin código de partida;
   4. niveles con nombre repetido o mal escrito;
   5. elementos duplicados.
3. **Icono «Preguntar» en el carril izquierdo**, que se abre como Filtros.
4. **La caja de F0 tolera su forma de escribir:** mayúsculas, errores de tipeo y sinónimos. Se prueba con **frases suyas
   reales**, no solo con la escalera de Tandem.
5. **F4 anotada, sin construir:** cruce de información con IA al nivel de sus asistentes de incidencias (modelo
   contra planos, contrato y Excel). Él decide cuándo se levanta la regla de «nada de IA».
6. **Nada se publica sin su autorización.**

### F4 · Cruce de información con IA (más adelante; NO construir)

Al nivel de los asistentes de incidencias del propietario: cruzar el modelo con planos, contrato y Excel. Requisitos
que ya se saben:
- las cifras siguen saliendo de ALEPHIA (F1) y la IA cita de dónde sale cada dato;
- solo lectura, y se activa por usuario;
- la clave la pone el propietario en el entorno, nunca en el chat;
- tiene tope de gasto.

Se diseña cuando él levante la regla.

## 7 · F0 + F1 hechos en local (8-dic-2026, sin commit)

> Cambio pedido por el dueño, el mismo día y con una captura de Tandem: el acceso pasa del carril izquierdo a la barra
> superior, a la derecha, con su icono.

**Un cambio frente al §3:** F1 **no** va al servidor. Calcula en el visor, sobre **las mismas filas que la Planilla**
(`window.postgresInventory`). Las columnas que falten se piden a demanda, con el mismo `asegurarColumnas` que usa la
Planilla, y la suma usa su mismo `calcular`. Así salen las mismas cifras que en la Planilla, sin servidor nuevo y sin
migración. Si un frente grande llega a ir lento, se pasa al servidor; hoy no hace falta (medido abajo).

### Qué hay

| Pieza | Fichero |
|---|---|
| Entender la frase (reglas, sin IA): mayúsculas, tildes, letras cambiadas, sinónimos es/en, «piso 2», «3er nivel» | `frontend-react/src/lib/preguntar/{texto,sinonimos,entender}.js` |
| Responder: contar, sumar y las 5 auditorías, por modelo / categoría / nivel | `frontend-react/src/lib/preguntar/responder.js` |
| Panel «Preguntar»: botón **PREGUNTAR** arriba a la derecha (junto a Vistas Guardadas, como el asistente de Tandem); el panel se abre **a la derecha**, independiente del carril izquierdo (Filtros puede seguir abierto) y corre el cubo de vistas para no taparlo | `frontend-react/src/components/PreguntarPanel.jsx`, `TopBar.jsx` |
| Enganche: estado propio, panel y evento para abrir la Planilla | `App.jsx` |
| Bancos | `frontend-react/pruebas/preguntar.entender.prueba.mjs`, `preguntar.responder.prueba.mjs` |

Cada respuesta dice **cómo se calculó** (qué columna se miró, cuántos sin dato) y trae los botones **Aislar**,
**Ver en la Planilla** y **Copiar tabla**. Cada fila de la tabla aísla sus elementos. Lo que no entiende, lo dice:
**no cuenta el frente entero** cuando hay una palabra que no reconoce.

Las 5 auditorías:
1. **Parámetro vacío:** «marca vacía», «comentarios vacíos». Con «parámetro vacío» a secas sale una lista para
   elegir la columna.
2. **Sin nivel:** se mira Nivel, Nivel base, Restricción de base y Nivel de referencia, en español e inglés. Sale por
   modelo y categoría.
3. **Sin código de partida:** la columna se reconoce por el nombre (en PQT8, `Datos::03_05_DSI_CodigoDePartida`).
4. **Niveles mal escritos:** el mismo nivel escrito de varias formas («NIVEL 01» / «Nivel 1» / «Primer nivel») o con
   una letra cambiada. Nunca junta el 1 con el 2.
5. **Duplicados:** mismo modelo, misma categoría y misma caja al milímetro en el visor.

### Pruebas

- `node frontend-react/pruebas/preguntar.entender.prueba.mjs`: **36/36 frases, 5/5 piezas**. Incluye la escalera de
  Tandem y frases escritas a su manera, como «CUANTAS COLUNMAS AY EN EL PISO 2», «MUESTRAME LAS VIGAS DE ESTRUCUTRAS»,
  «QUE TENGO SELECIONADO» o «LOSAS DEL TERCER PISO».
- `node frontend-react/pruebas/preguntar.responder.prueba.mjs`: **19/19 casos, 5/5 piezas**, sobre un frente hecho a
  mano con las cifras contadas a ojo.
- Visor local (`localhost:5173`, frente PQT8 local, 3.102 filas, 4 modelos). Respuestas en **2–32 ms**; la primera
  que pide una columna nueva tardó 284 ms. Resultados:
  - «niveles mal escritos»: 3 casos reales, «M.S.N.M» / «M.S.N.N», «NIVEL 01» / «Nivel 1» y «Nivel 2» / «NIVEL 02»;
  - «sin código de partida»: 2.249 de 3.102;
  - «duplicados»: 13 sitios, 17 elementos de más;
  - «AISLA LOS MUROS DEL NIVEL 1»: aísla 13 muros (3 + 10 en dos modelos), y «Ver en la Planilla» abre la Planilla
    con «13 filas».

### Fallos que destapó el frente real, ya corregidos y añadidos al banco

- «parámetro vacío» se leía como la columna «Perímetro». Ahora pregunta cuál.
- «tuberías» se usaba dos veces: como categoría y como un nivel que se llama «Tuberia». Ahora una palabra da una sola
  faceta, salvo que delante ponga «nivel».
- «colunmas» en un frente **sin columnas** respondía «3.102 elementos en el frente». Ahora dice «En este frente no
  hay «columnas»… 0 elementos».
- «volumen total» no encontraba la columna Volumen. Ahora sí.

### Lo que falta

- **Frases suyas reales.** Las del banco están imitadas de cómo escribe en el chat. Cada frase que falle se añade al
  banco.
- Probarlo con **CS_SECHURA** (284.089 filas), por tiempo. En local no está.
- Detalle conocido: en una sesión de prueba el carril saltó una vez a Filtros, y al repetir el mismo gesto no volvió
  a pasar. Ninguno de los eventos de Preguntar abre Filtros.

## 8 · v2: corrección general tras la prueba en producción (8-dic-2026, en local, sin commit)

El dueño probó F0+F1 en producción con CS_SECHURA y pidió una corrección **general**, no frase a frase, con estas
reglas: nada sobra, una sola gramática, un solo diccionario, lo que no se calcula se dice y un banco por combinaciones.

### 8.1 · Las reglas, y dónde se cumplen

| Regla | Cómo |
|---|---|
| **Nada sobra** | `entender` marca el uso de cada palabra. Si queda una sin usar que no está en la lista cerrada de relleno (`RELLENO`, `sinonimos.js`), la respuesta es `duda`: el problema arriba, en grande, con botones. **Nunca una cifra.** |
| **Una gramática** | acción + medida + filtros (categoría, nivel, modelo, columna = valor, medida con unidad) + agrupar (nivel, modelo, categoría, columna) + revisión (vacío, sin nivel, sin partida, duplicados, niveles mal escritos). Una sola función, `entender`, para todas. |
| **Un diccionario** | `sinonimos.js` + `niveles.js`. «cada nivel» = «por nivel»; «nivel 1» = «primer nivel» = «n1» = «NIVEL 01»; un nivel nombrado incluye **sus variantes mal escritas** («Nivle 1») y la respuesta lo dice («nivel «Nivel 1», «Primer Nivel» o «NIVEL 01»»). |
| **Sinónimos de obra** | «placas», «pilares»… por frente: botón ««placas» es la categoría…» → se guarda y se vuelve a preguntar. Hoy en este navegador (`localStorage`, clave por `scope_id`). Compartirlos entre usuarios pide guardarlos en el servidor (migración): **decisión del dueño**. |
| **Lo que no se calcula** | interferencias («atraviesan», «cruzan», «chocan»), geometría («distancia», «pendiente»…), normas y costos → `noPuedo`, sin cifra. Si la palabra es una **columna del frente** («Pendiente» de una tubería), gana la columna. |
| **No bloquear** | `asegurarColumnas(filas, claves, { soloFilas, alAvanzar })`: solo baja los modelos con filas que interesan (los de la categoría/nivel/modelo pedidos), con avance «Leyendo Marca: 3 de 26 modelos…». La caja **nunca** se deshabilita y se puede preguntar otra cosa mientras tanto. |
| **¿Qué tengo seleccionado?** | uno: tabla con Nombre, Categoría, Nivel, Modelo, Código de partida, Marca, Tipo, Material, Longitud, Área, Volumen, Comentarios; varios: lista y recuento por categoría. Bajando solo las columnas de esos elementos. |

### 8.2 · Lo que destapó el frente real (PQT8 local) y ya está corregido

- «cuenta» se leía «cuesta» (costos) → las palabras cortas de «no lo calculo» van exactas.
- «volumen de 7 vigas» daba «Volumen = 7» → una columna de medida con un número sin unidad ni «=» no es filtro.
- «pisos» se leía «peso» → en palabras de 4 letras no se perdona ningún error de tipeo.
- «columns» se leía «volumen» (2 errores) → las palabras de medida admiten 1 como mucho.
- «columas» en un frente sin columnas decía «no hay «columns»» → dice «columnas».
- **Dos columnas con el mismo nombre** («Cotas::Pendiente» vacía y «Restricciones::Pendiente» con datos): «tuberías con
  pendiente vacía» decía **65 de 65** (falso). Ahora se bajan las dos y se usa la que tiene datos en esos elementos:
  **0 de 65**, comprobado contra las filas.
- Un filtro de medida que da 0 dice qué medidas hay («Diámetro que hay: 200 mm, 250 mm, 300 mm»), para que el cero se
  pueda comprobar.
- Con una categoría que no existe, ya no se baja nada antes de decirlo.

### 8.3 · Pruebas

- `node frontend-react/pruebas/preguntar.responder.prueba.mjs`: **banco por combinaciones**. Cruza verbo × medida ×
  categoría (sinónimos, mayúsculas, errores) × nivel (8 formas del 1, ordinales, «n1», «NIVLE 3», sótano, azotea) ×
  modelo × agrupación (7) sobre un frente de prueba de 3 modelos que escriben los niveles distinto. **183.744 frases**;
  la ejecución normal prueba 6.125 (una de cada 30, siempre las mismas): **6.125/6.125 correctas** contra un oráculo que
  cuenta sobre la verdad de cada fila, y **875/875** frases con una palabra inyectada que sobra («rojas», «7», «del
  bloque b», «que atraviesan vigas»…) **sin cifra**. `TODAS=1` las prueba todas (≈ 20 min): resultado abajo.
- `node frontend-react/pruebas/preguntar.entender.prueba.mjs`: **43/43**, las frases del 8-dic, la escalera de Tandem,
  las escritas a su manera, sinónimo del frente, «Responder sin», seleccionado, grupos de niveles.
- `inventarioEstrecho.prueba.mjs` **41/41** (4 casos nuevos de `soloFilas`/`alAvanzar`); `inventarioPorModelo` 75/75,
  `columnasADemanda` 8/8; `capturarVistaV2` 63/63, `restaurarVistaV2` 150/150, `inventoryConfig` 20/20,
  `frenteDeVistas` 20/20. Lint limpio en lo tocado. Build correcto.
- Visor local, PQT8 (3.102 filas, 3 modelos): las frases del 8-dic y las de §8.2, respuestas en 20–630 ms; la
  primera de una columna nueva (Función) 0,63 s leyendo 3 modelos; con el filtro de tuberías, 1 modelo.

Pasada completa (`TODAS=1`) con los arreglos del hospital (§8.5) y la agrupación por disciplina: **234.432/234.432
correctas, 33.491/33.491 sin cifra**. **Contra qué se compara:** un oráculo que cuenta y suma sobre la verdad guardada
en cada fila del frente de prueba (`_v`: categoría, nivel, modelo, Marca vacía, volumen, longitud, diámetro), sin pasar
por `entender` ni `responder`. Correcta = los mismos elementos (por clave), la misma suma (± 0,005) y la misma tabla
agrupada; con una palabra inyectada que sobra, correcta = sin cifra.

### 8.5 · Probado en el hospital (CS_SECHURA) desde Chrome, sin publicar

El banco del visor (`localhost:5181`, docs/visor/03 §9.6) con este código, reenviando `/api` al backend de producción;
sesión del dueño; 284.089 filas, 61 modelos en el inventario, 21 cargados en el visor. Solo lecturas.

| Pregunta | Respuesta | Tiempo |
|---|---|---|
| «CUANTAS COLUMAS HAY EN EL NIVLE 1» | **4.811** (nivel «Primer Nivel» o «Nivel 1», Structural Columns) | 0,3 s (la primera, 19 s esperando categorías y niveles de 48 modelos, en frío) |
| «¿cuántos elementos hay en cada nivel?» | tabla por nivel, 284.089 | 2,0 s |
| «¿cuántos modelos hay cargados…?» | **61 modelos**, uno por archivo | 3,1 s |
| «elementos por disciplina» | 14 disciplinas | 0,4 s |
| «muros del nivel 2 con marca vacía» | 13.330 de 13.332. **Contrastado con el modelo en el visor** (`getProperties`): 80 muros repartidos por los 3 modelos que los tienen, los 80 con la propiedad «Datos de identidad › Marca» vacía en el propio modelo; los 2 con Marca dicen «1697» y «1887» en el visor y en el servidor | 1,5 s |
| «¿cuántas tuberías de 4 pulgadas hay?» | 2.835. La respuesta lo dice: «Columna Cotas::Tamaño; valores que entran (101,6 mm ± 5 %): «Ø4"» 2.785, «4"ø» 50» (4" = 101,6 mm, se igualó en milímetros) | 4,6 s en frío (antes 26 s) |
| «volumen de las columnas por nivel» | 4.233,6 m³ en 8.878 (comprobado sumando Cotas::Volumen en las filas: 4.233,62) | 0,2 s |
| «longitud de las tuberías por nivel» | 29.692,4 m en 29.717 (comprobado: Cotas::Longitud 29.692,4) | 0,3 s |
| «tuberías de 6 pulgadas» (columnas en frío) | 305 | **12,8 s**, caja libre, avance «12 columnas: n de 16 modelos» |
| «puertas con Fabricante vacío» (en frío) | 774 de 774 | 4,6 s |
| «¿qué tuberías atraviesan vigas?» | «Eso no lo calculo: interferencias» | 0,1 s |
| «aisla placas del segundo nivel» | «No entendí «placas»» + elegir categoría / responder sin ella | 0,1 s |
| «¿qué tengo seleccionado?» (una columna) | Nombre, Categoría, Nivel, Modelo, Disciplina, Partida, Tipo, Material… | 2,3 s, 1 modelo |

Fallos que destapó el hospital, corregidos y en el banco:
- **«tuberías» contaba los «Tubos»** (44.518 conductos eléctricos de los modelos EE: en Revit en castellano «Tubos» es
  Conduits). Sumaba 74.235 «tuberías» y bajaba 33 modelos. Ahora «tuberías» = Pipes (29.717).
- **«de 4 pulgadas» pedía 171 columnas** (todas las que contienen «tamaño» o «diámetro»: «Tamaño de conducto»,
  «Diámetro de barra»…). Ahora solo las que se llaman Diámetro/Tamaño/Size.
- **«por modelo» agrupaba por disciplina** (14). Ahora «por modelo» = por archivo y «por disciplina/especialidad» =
  ST, AR, EE…

**Lo que sigue pesando es el servidor:** cada modelo tarda 1–8 s en devolver sus columnas aunque sean 0–5 KB (22
peticiones = 57 s de red, 449 KB, 6 a la vez). Bajar menos modelos ya está hecho; lo siguiente sería en el backend
(`/api/inventory?vista=columnas`), fuera de este cambio.

### 8.4 · Lo que falta

- La latencia por modelo de `/api/inventory?vista=columnas` en producción (§8.5): decide el dueño si se mira.
- Sinónimos compartidos por frente (servidor + migración): decide el dueño.
- «pisos» se entiende como niveles («¿cuántos pisos tiene estructuras?»), no como la categoría Floors (eso es «losas»).
