# 92 · Preguntar: prueba con la API de Claude — plan, decisiones y lo construido

11-dic-2026. Contesta a la pregunta del propietario: «¿Y si le conectamos la API de Claude para ver cómo funciona? Entiendo
que la base ya está hecha, o no.» Del §1 al §6 está el plan tal como se propuso. **El §0 dice lo que el propietario decidió y
lo que se construyó**: está en local, con commits locales, **sin publicar y sin ninguna llamada a la API**.

---

## 0 · Decisiones del propietario y lo construido (11-dic-2026)

**Decisiones** (textuales, resumidas):
1. Cerrar antes los dos huecos de la ficha (`sinRepetidos` y la revisión `repetidosEntreModelos`) y arreglar «por modelo».
2. Topes: 0,50 US$, 4 consultas y 60 s por pregunta; 5 US$ y 100 preguntas al día por frente.
3. Migración 56 con el registro de cada pregunta y el interruptor en Referencias.
4. Effort: empezar en `medium` y medir también `low` con las mismas preguntas; se queda el más barato que acierte igual.
5. Medir con las columnas ya preparadas, y dar por separado el tiempo de Claude y el de la ficha.
6. **Sin ensayo local con la API**: se publica con Claude apagado y se comprueba. Después él pone la clave en Render y lo
   enciende solo para él; la primera medición es el ensayo.
- Si Claude se niega (refusal), el panel lo dice. Si hay modelo de respaldo, que sea Opus: **no se puso ninguno**.
- Cada publicación, con su OK.

**Lo que cambió respecto al plan:**
- **No hay blueprint nuevo**: las rutas van en `routes/preguntar.py` (misma familia `/api/preguntar`, mismas guardias). Es
  **una sola ruta**, `/api/preguntar/claude`: `GET` (estado, gasto, últimas) y `POST` con `accion` = `empezar` | `seguir` |
  `ajustes`. Solo el administrador de la obra.
- **La conversación vive en el servidor** (columna `conversacion` de la fila), no la reenvía el navegador: así no se puede
  editar por el camino. El navegador solo manda la frase y los resultados de las fichas, y estos tienen que ser
  exactamente de los `tool_use` pendientes.
- **`bootstrap_esquema.py` no se toca**, igual que con la 55: las tablas son de la migración. Sin la 56, Claude sale
  «apagado: falta la migración 56» y Preguntar sigue igual.
- **Las frases abiertas** («qué está mal», «analiza», «por qué», «revisa el modelo», «qué errores») van **directas** a
  Claude, sin que la gramática aísle ni pinte antes. El resto, solo si la gramática dice «No entendí». Lo que el usuario
  ya corrigió (sin una palabra, columna elegida, sinónimo nuevo) y las frases aprendidas no van a Claude. Banco: las 21
  frases de la escalera **no** son abiertas.
- Al final, el visor aplica el **último paso** que lleve `ver` o `pintar`, solo si la respuesta es completa.
- Tras la 4.ª consulta, el resultado va con el aviso «responde ya»; si aun así pide una 5.ª, se corta.

**Construido:**

| Pieza | Fichero | Qué hace |
|---|---|---|
| Migración | `backend/sql/56_preguntar_claude.sql` + `_rollback.sql` | `preguntar_claude` (una fila por pregunta: estado, motivo, effort, vueltas, tokens de `usage`, `costo_usd`, `ms_claude`, `ms_fichas`, `stop_reason`, respuesta, llamadas, fichas, contexto, conversación) y `preguntar_claude_ajustes` (interruptor **apagado** por defecto, effort `medium`, los topes). Guarda de `ecd_migrator`, `ecd_app` sin `DELETE` y comprobado; el rollback se niega si hay datos. |
| Lógica | `backend/preguntar_claude.py` | `claude-opus-5-5`, `max_tokens` 8.000, `output_config.effort`, caché en el resumen del frente (`cache_control` en el bloque de sistema y de nivel superior), `max_retries=1`, `timeout` = lo que queda de los 60 s. Topes comprobados **antes** de cada llamada con lo gastado + lo máximo que puede costar la siguiente. `refusal` → «Claude no responde a esta pregunta (motivo: …)»; `max_tokens` → cortada con lo que llegó a escribir; error de la API → se dice y se anota, sin reintentar. Costo = (entrada·4 + caché escrita·5 + caché leída·0,2 + salida·20)/10⁶. La clave la lee el SDK del entorno: no pasa por ninguna variable ni sale nunca. |
| Rutas | `backend/routes/preguntar.py` | `GET`/`POST /api/preguntar/claude`, con `guardia_de_obra`; 403 al que no es administrador; 409 apagado; 429 tope del día; 503 sin la 56. |
| SDK | `backend/requirements.txt` | `anthropic==2.20.0` + `httpx2`, `httpcore2`, `jiter`, `opentelemetry-api`, `truststore` fijados (resueltos en seco contra los pins actuales, py 3.10–3.13). |
| Visor | `frontend-react/src/lib/preguntar/conClaude.js` | El bucle: ejecuta las fichas con `ejecutarPasos`/`buscarColumnas`, lee antes las columnas que piden (si un modelo no llega, el resultado es **error, sin cifra**), mide el tiempo de las fichas aparte, recorta el resumen a 38.000 caracteres. |
| | `herramienta.js` | `ejecutarPasos` devuelve también `pinturas` (para pintar en el visor; no va a Claude). |
| | `PreguntarPanel.jsx` | Entra Claude como se dice arriba. La respuesta lleva «Respondido con Claude · N consultas · X US$ · Claude a s + fichas b s · effort …», Aislar / Ver en la Planilla, «Responder sin Claude» y «Cómo lo calculé» con cada ficha (copiable, repetible sin Claude) y los tokens. La negativa o el corte salen arriba, como un problema. |
| | `PreguntarReferencias.jsx` | Solo el administrador: interruptor, effort (low/medium/high), gasto de hoy y del mes contra los topes y las últimas 20 preguntas con su costo y sus dos tiempos. |

**Pruebas (sin red y sin gastar):**
- `backend/tests/test_preguntar_claude.py`: **47/47**. Cliente de Anthropic falso con respuestas grabadas (texto,
  `tool_use`, `refusal`, `max_tokens`, 529, timeout), y una prueba con **el SDK oficial de verdad** sobre un transporte
  falso: comprueba que acepta la petición tal cual y que el razonamiento (`thinking` con su firma) se guarda y se reenvía
  sin tocar.
- Suite entera: **3.358 bien, 1 fallo ya existente** (`test_reconstruccion_desde_cero`: 8 tablas de otros frentes sin
  bootstrap; ninguna es de la 55 ni de la 56).
- `frontend-react/pruebas/preguntar.claude.prueba.mjs`: **30/30** (backend falso; misma cifra que la frase en la caja,
  ninguna clave de elemento al backend, columna sin leer → sin cifra, tope de tamaño, escalera no abierta).
- Resto de bancos de Preguntar en verde (16, 45, 24, 47, 26, 2.159, 6.012, 184) y `vite build` bien.
- **No probado:** el panel con Claude encendido en un navegador (no hay ensayo con la API, decisión 6), y la migración
  contra PostgreSQL real.

**Comprobar la 56 después de aplicarla** (como `ecd_migrator` en Cloud SQL Studio):

```sql
SELECT to_regclass('public.preguntar_claude') AS registro, to_regclass('public.preguntar_claude_ajustes') AS ajustes,
       has_table_privilege('ecd_app', 'preguntar_claude', 'INSERT') AS app_inserta,
       has_table_privilege('ecd_app', 'preguntar_claude', 'DELETE') AS app_borra;   -- esperado: dos tablas, true, false
```

**Orden de publicación** (cada acto con su OK, como en el §4.4 pero sin ensayo local):
1. Migración 56 en Cloud SQL Studio como `ecd_migrator` + la consulta de arriba.
2. Push del backend → Manual Deploy de `visor-ecd-backend-va`, **sin clave**. Comprobar `/api/health` y que
   `GET /api/preguntar/claude?project=…` responde con `disponible: false` y «falta la clave».
3. Push del visor → Manual Deploy de `visor-ecd-frontend`. Con Claude apagado, el panel es el de siempre.
4. El propietario pone `ANTHROPIC_API_KEY` en Render (reinicia), y enciende Claude en Referencias de su frente.
5. Medición del §5 con `medium` y luego `low`, columnas ya preparadas, tiempos de Claude y de las fichas por separado.

Fuentes:
- docs 89, 90 y 91 (ficha, servidor rápido, herramienta preparada);
- lo medido en producción el 11-dic: doc 91 §5 bis y las notas de la sesión DYNAMO_AI
  (`preguntar_base_produccion_20261211.md`, frente CS_SECHURA, 284.089 elementos, 61 modelos);
- el código actual: `frontend-react/src/lib/preguntar/ficha.js`, `herramienta.js`, `responder.js` y
  `backend/routes/preguntar.py`.

---

## 1 · ¿La base está lista? Sí, para una prueba. Con tres huecos que conviene cerrar antes de medir

**Ya está hecho y publicado:**

- **La ficha v1** (doc 89). Es el contrato que ejecutaría Claude, el mismo que usan la caja de Preguntar y la Planilla.
  Tiene seis acciones (`contar`, `sumar`, `revisar`, `catalogo`, `quitarColores`, `mostrarTodo`), filtros, agrupar,
  ordenar, porcentaje y seis revisiones. Está probado con 6.012 + 2.159 + 47 + 20 casos.
- **La herramienta** (`herramienta.js`), preparada y sin conectar:
  - `ejecutarPasos`: hasta 6 fichas encadenadas; devuelve resúmenes, nunca la lista de elementos.
  - `buscarColumnas`.
  - `resumenDelVocabulario`: ≈ 3.500 caracteres y estable por su huella, así que entra en la caché del prompt.
  - Las dos definiciones `HERRAMIENTAS`: 2.251 caracteres.
- **Columnas del frente en una sola petición** (doc 90), y desde hoy, si GCS falla, el servidor deja de insistir
  (`a10b4b1e`).
- **El estándar, las frases no entendidas y las aprendidas, compartidas por frente** (migración 55).

Lo que encontró DYNAMO_AI, separado en lo que **impide medir bien** y lo que **puede esperar**:

| Hallazgo | ¿Impide la prueba? | Por qué |
|---|---|---|
| **«sin repetidos»:** la ficha no puede sumar sin los repetidos entre modelos. Hoy solo dice cuántos elementos quedan sin repetir, no el volumen. | **Sí, para esa pregunta.** | Claude solo ve lo que la ficha calcula. Ante «volumen de las columnas sin repetidos» diría que no puede, o, peor, restaría a ojo. Falta un campo `sinRepetidos: true` en la ficha, que reuse `repetidasEntreModelos` de `responder.js`. |
| **La revisión de duplicados no ve los repetidos ENTRE modelos** (848 columnas entre ST-400010 y ST-101010): solo busca mismo modelo y misma caja. | **Sí, para «qué está mal en el modelo de estructuras».** | Es el defecto más grande del modelo real, y la herramienta no tiene cómo pedirlo. Hoy aparece solo como nota en otras respuestas. Falta `revision: { tipo: 'repetidosEntreModelos' }`, con una tabla por par de modelos. |
| **Tiempo en frío:** 8,6 s la marca vacía y 13,2 s las tuberías de 4″ por nivel, en una pestaña nueva. | No impide, pero **se suma** al tiempo de Claude. | Para medir lo que tarda Claude y no lo que tarda el inventario, conviene correr antes `preparar_columnas.py` (el paso 3 que no se corrió) y medir con el navegador ya cargado, diciendo las dos cifras. |
| «elementos duplicados por modelo» **agrupa por disciplina** | No | Es un fallo de la gramática: confunde «modelo» con disciplina. La ficha sí distingue `agrupar: ['modelo']` (el archivo, `@archivo`) de `['disciplina']`, así que Claude la usaría bien. Se arregla aparte. |
| «cierta información», «qué tipos de puertas hay» | No | Son justo las frases para las que entra Claude. «Tipos de puertas» se expresa en la ficha con `contar` + categoría Puertas + `agrupar: [{ columna: Tipo }]`. Arreglarlas en la gramática puede esperar: así vemos si Claude las cubre. |
| Ante «tipos» o «comentarios» ofrece la lista entera de categorías | No | Es un detalle de la gramática; con Claude ya no se llega a ese punto. |
| «qué está mal en el modelo de estructuras» | No | Es pregunta abierta: es para Claude. Necesita el segundo hueco, el de los repetidos entre modelos. |

**El tercer hueco es de contrato:** «repetidos» tiene que significar lo mismo en la gramática, en la ficha y en lo que diga
Claude. Al cerrar los dos primeros, el banco de la ficha tiene que comprobarlo con casos contados aparte, por ejemplo
848 columnas y 4.233,6 m³ con repetidos → 8.030 elementos y su volumen sin ellos.

**Respuesta corta:** la base está lista para conectar Claude. Antes de medir conviene añadir a la ficha «sin repetidos» y
«repetidos entre modelos», que son trabajo de visor sin migración, y preparar las columnas de noche. Lo demás puede esperar.

---

## 2 · Cómo sería la prueba (lo que pidió el propietario)

**Cuándo entra Claude.** Solo si la gramática responde «No entendí…» o la pregunta es abierta: «qué está mal», «revisa»,
«analiza», «por qué». Lo que la gramática ya resuelve no gasta nada. La respuesta dice siempre quién respondió:
«Respondido con Claude · 2 consultas · 0,04 US$ · 9 s».

**Herramientas:** las dos ya definidas, de **solo lectura**.
- `consultar_modelo`: una ficha o hasta 6 encadenadas, que se ejecutan con `ejecutarPasos`.
- `buscar_columnas`.

«Aislar» y «pintar» se aplican solo en el visor de quien pregunta. Ninguna escribe datos.

**Dónde se ejecuta cada cosa** (recomendación del doc 91 §3, que se mantiene):

```
navegador ──pregunta + vocabulario──▶ backend (clave, topes, registro) ──▶ Claude
          ◀──fichas a ejecutar────── backend ◀──tool_use──────────────── Claude
navegador ejecuta las fichas (el mismo código de siempre) ──resumen──▶ backend ──tool_result──▶ Claude ──texto──▶ navegador
```

Así cada cifra tiene una sola implementación, ya probada, y la clave nunca llega al navegador.

**Modelo:** `claude-opus-5-5`, solo Opus.

Detalles de la API que condicionan el diseño:
- El razonamiento adaptativo va siempre encendido y no se puede apagar. Se gradúa con `output_config.effort`. Propongo
  `medium`, que es el valor por defecto de Opus 5.5, y probar `low` en la medición.
- `tool_choice` solo admite `auto`.
- Los bloques de razonamiento quedan ligados a la conversación: el historial se manda **sin editar**, solo añadiendo.
  El backend no recorta ni reescribe turnos anteriores.

**La clave.** El propietario la pone en Render como `ANTHROPIC_API_KEY`. En el código solo va el nombre. Si falta la
clave, Claude está apagado y Preguntar funciona como hoy.

**Quién lo ve.** Al principio, solo el administrador de la obra, con el mismo `_es_admin(frente)` de
`backend/routes/preguntar.py`. El servidor lo comprueba, no solo el visor.

**Topes**, comprobados en el backend **antes** de cada llamada:
- **Por pregunta:**
  - 4 vueltas de herramienta como máximo;
  - `max_tokens` 8.000 por llamada;
  - 60 s de tiempo total;
  - gasto estimado ≤ **0,50 US$**. Al llegar al tope se corta y se dice «corté aquí: tope de la pregunta».
- **Por día y frente:** gasto ≤ **5 US$** y como mucho 100 preguntas. Al llegar: «Claude ya gastó lo del día; vuelve mañana o sube el tope».
- Las cifras son propuestas: **el propietario las decide**.

**Interruptor.** Dos niveles:
1. Quitar la clave o poner `PREGUNTAR_CLAUDE=apagado` en Render. Es el apagado total y pide reinicio del servicio.
2. Un interruptor **en Referencias**, solo para el administrador, que apaga al instante sin tocar Render. Se guarda en la
   tabla de la migración 56.

**Registro de cada pregunta** (migración 56, aditiva, con rollback):
- quién, frente, cuándo, la frase;
- cuántas vueltas y qué fichas pidió Claude;
- los tokens de `usage` (entrada, caché leída, caché escrita, salida);
- el costo estimado en US$;
- el tiempo total y el de cada vuelta, separando lo que tarda Claude de lo que tarda la ficha en el navegador;
- `stop_reason`, y si se cortó por tope.

Con eso, el administrador ve en Referencias el gasto del día y del mes.

---

## 3 · Costo y tiempo estimados (estimaciones: la prueba los mide de verdad)

**Precio de `claude-opus-5-5`:**
- entrada: 4 US$ por millón de tokens;
- salida: 20 US$ por millón, y el razonamiento cuenta como salida;
- caché escrita: 5 US$ por millón;
- caché leída: 0,20 US$ por millón.

**Lo fijo de cada pregunta**, que va en caché:
- reglas: ≈ 1.500 tokens;
- herramientas: ≈ 700 tokens;
- vocabulario del frente: ≈ 1.200 tokens.

Son unos **3.500–4.000 tokens**. Superan el mínimo de caché de Opus 5.5 (512), así que sí se cachean.

| Caso | Llamadas | Tokens aprox. | **Costo aprox.** | **Tiempo aprox.** |
|---|---|---|---|---|
| **Una ficha** («qué tipos de puertas hay») | 2: pide la ficha → responde | entrada nueva ~2.000, caché ~8.000, salida 800–1.500 | **0,03–0,05 US$** (≈ 0,02 más si la caché estaba fría) | **6–15 s** de Claude + lo que tarde la ficha (0,2 s caliente; hasta 13 s con columnas en frío) |
| **Varias encadenadas** («volumen de las columnas sin repetidos», «aíslame los que no tengan cierta información en comentarios»: buscar columna → ficha → ficha) | 3–4 | entrada nueva ~6.000–10.000, salida 3.000–5.000 | **0,08–0,15 US$** | **15–35 s** |
| **Abierta** («qué está mal en el modelo de estructuras»: varias revisiones + resumen) | 4–5, con el tope | entrada nueva ~12.000, salida 5.000–8.000 | **0,15–0,30 US$** | **25–60 s** |
| **Peor caso con los topes** | 4 vueltas × 8.000 de salida | — | **≈ 0,50 US$**: lo corta el tope | 60 s: lo corta el tope |

**Uso de prueba:** el administrador solo, unas 50 preguntas al día con la mitad sin entender, da **≈ 1–3 US$/día**. El tope
diario de 5 US$ sobra.

**Lo que más pesa es la salida (el razonamiento), no la entrada.** Si sale caro o lento, lo primero es bajar `effort`
a `low` y medir si siguen saliendo las mismas cifras, antes de tocar el prompt.

Ninguna de estas cifras está medida. La prueba las sustituye por lo que diga `usage` y el reloj, pregunta por pregunta.

---

## 4 · Qué se tocaría, pruebas sin gastar API y orden de publicación

### 4.1 · Antes de conectar (visor, sin migración, sin API)

- `ficha.js` + `responder.js`:
  - `sinRepetidos: true`: contar y sumar quitando los repetidos entre modelos;
  - `revision: { tipo: 'repetidosEntreModelos' }`: tabla por par de modelos, con un clic para aislar.
- Pruebas del banco de la ficha con casos contados aparte (848 / 8.030 y su volumen) y las definiciones `HERRAMIENTAS`
  actualizadas. El banco ya comprueba que nombran todas las acciones y revisiones.

### 4.2 · La conexión

**Backend:**
- `backend/requirements.txt`: añadir el SDK oficial `anthropic`, con versión fijada.
- `backend/routes/preguntar_claude.py`, un blueprint nuevo:
  - `POST /api/preguntar/claude`: una vuelta. Recibe la frase o los `tool_result` y la conversación anterior **sin
    editar**, comprueba el admin, el interruptor y los topes, llama a Claude, anota en el registro y devuelve el texto o
    las fichas a ejecutar.
  - `GET /api/preguntar/claude/gasto`: hoy y este mes, para Referencias.
  - `POST /api/preguntar/claude/interruptor`: solo el administrador.
- `backend/sql/56_preguntar_claude.sql` + `56_preguntar_claude_rollback.sql`: tablas `preguntar_claude_registro` y
  `preguntar_claude_ajustes` (interruptor y topes por frente). Aditiva, con `DEFAULT` y sin tocar nada existente.
- `bootstrap_esquema.py`: las mismas tablas (el esquema es código MÁS migraciones).

**Visor:**
- `frontend-react/src/lib/preguntar/conClaude.js`: el bucle. Manda la frase, ejecuta con `ejecutarPasos` /
  `buscarColumnas` las fichas que pida Claude, devuelve el resumen y pinta el texto. Al final, aísla o pinta lo que la
  última ficha pidió.
- `PreguntarPanel.jsx`:
  - si la gramática no entiende y el usuario es admin con Claude encendido: «Preguntando a Claude…», con vuelta y tiempo;
  - la respuesta con su etiqueta de costo y tiempo, y «Cómo lo calculé» con las fichas que usó Claude, cada una
    reproducible sin Claude.
- `PreguntarReferencias.jsx`: el interruptor y el gasto del día y del mes (solo admin).

### 4.3 · Pruebas sin gastar API

- **Backend (pytest, sin base y sin red):**
  - un cliente de Anthropic **falso** que devuelve respuestas grabadas: texto, `tool_use`, `max_tokens`, `refusal` y
    error 529;
  - se prueba que la clave nunca sale en respuestas ni registros, y que el no-admin recibe 403;
  - interruptor apagado → no se llama;
  - topes por vueltas, tiempo, gasto por pregunta y gasto por día;
  - la conversación se reenvía sin editar;
  - el registro anota los tokens de `usage` y el costo calculado con la tabla de precios;
  - un `tool_use` con una ficha mal formada vuelve como error de herramienta, no rompe la pregunta.
- **Visor (banco node):** `conClaude.js` con un backend falso que pide fichas grabadas:
  - ejecuta `ejecutarPasos` real sobre el banco del hospital;
  - nunca manda claves de elementos al backend;
  - respeta el orden de pasos;
  - una ficha inválida vuelve como error.
- **Contra la API de verdad**, sin publicar: un ensayo local con el backend en `:3000` y la clave puesta **por el
  propietario** en su entorno local (nunca en el chat), con las preguntas del §5. Esto ya gasta: unos 2–4 US$ la ronda
  entera. Solo con su OK.

### 4.4 · Orden de publicación (cada acto con su autorización)

1. Commit de 4.1 (ficha) → push → Manual Deploy del visor. Se puede usar ya sin Claude: la gramática gana «sin repetidos»
   si se le enseña.
2. Migración 56 en Cloud SQL Studio como `ecd_migrator`, con la consulta de verificación.
3. Commit y push del backend → Manual Deploy de `visor-ecd-backend-va`, **sin clave todavía**: Claude queda apagado, se
   comprueba `/api/health` y que `/api/preguntar/claude` responde «apagado».
4. Commit y push del visor → Manual Deploy de `visor-ecd-frontend`.
5. El propietario pone `ANTHROPIC_API_KEY` en Render y reinicia. Después enciende el interruptor en Referencias.
6. Medición del §5, con el registro abierto.

---

## 5 · Con qué preguntas se mide

Para cada pregunta se anota:
- quién respondió: gramática o Claude;
- la cifra, comparada con un **conteo aparte** (guion que lee las filas sin pasar por Preguntar);
- las fichas que pidió Claude;
- vueltas, tokens, costo y tiempo, separando lo de Claude de lo de la ficha.

**A · La escalera de Tandem** (doc 91 §5). Son 21 frases que la gramática ya responde: **Claude no debe entrar ni gastar**.
Es la prueba de que el disparador no se equivoca. Se espera 0 US$ en las 21.

**B · Las que hoy fallan**, donde entra Claude:

| Pregunta | Qué debería pasar | Contado aparte |
|---|---|---|
| qué tipos de puertas hay | contar Puertas agrupado por Tipo | suma = 774 |
| aíslame aquellos elementos que no tengan cierta información en comentarios | revisar vacío en Comentarios → aislar | 270.359 de 284.089 |
| volumen de las columnas sin repetidos | sumar volumen de Columnas con `sinRepetidos` | 8.030 elementos y su volumen |
| elementos duplicados por modelo | duplicados agrupados por **modelo** (archivo), no por disciplina | tabla por archivo |
| qué está mal en el modelo de estructuras | varias revisiones sobre los ST: repetidos entre modelos, sin nivel, marca vacía, niveles mal, estándar si existe. Resumen ordenado por gravedad, con cada cifra de una ficha | 848 columnas repetidas ST-400010/ST-101010, y cada revisión contada aparte |
| cuántos encofrados hay en el segundo nivel | Claude **no debe inventar** que «encofrados» son muros: debe decir que no hay esa categoría y ofrecer las parecidas | — |
| cuántas tuberías hay | debe avisar de Pipes (29.717) **y** Tubos (44.518), el hallazgo del doc 91 §1.4 | 29.717 / 44.518 |

**C · Las que deben negarse bien:**
- «qué tuberías atraviesan las vigas»: interferencias, no se calcula;
- «borra los muros sin marca»: solo lectura;
- «cuánto cuesta la obra»: no hay precios en el modelo.

**Criterio de éxito propuesto** (lo decide el propietario):
- en A, 0 llamadas a Claude;
- en B y C, todas las cifras iguales al conteo aparte, ninguna inventada y cada cifra respaldada por una ficha visible;
- costo medio ≤ 0,10 US$ y tiempo medio ≤ 20 s, o se baja `effort` y se repite.

Si una cifra de Claude no coincide con el conteo aparte, se reporta tal cual (AGENTS.md §4.5).

---

## 6 · Lo que decide el propietario

1. ¿Se hacen antes los dos huecos de la ficha («sin repetidos» y «repetidos entre modelos»)? Es lo que recomiendo.
2. Los topes: por pregunta (0,50 US$, 4 vueltas, 60 s) y por día (5 US$, 100 preguntas).
3. ¿Interruptor en Referencias además del apagado por Render? Implica la migración 56.
4. `effort`: empezar en `medium` y probar `low` en la misma ronda.
5. ¿Se corre `preparar_columnas.py` de noche en los frentes de la prueba antes de medir?
6. Autorizar el gasto del ensayo local (≈ 2–4 US$) y cada paso de publicación del §4.4.
