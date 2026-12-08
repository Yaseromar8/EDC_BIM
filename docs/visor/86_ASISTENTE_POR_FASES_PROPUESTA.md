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
