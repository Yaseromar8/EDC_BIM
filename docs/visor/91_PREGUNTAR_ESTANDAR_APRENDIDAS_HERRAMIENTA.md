# 91 · Preguntar: estándar del frente, frases aprendidas, herramienta para Claude y escalera en frío (Partes 2–5)

10-dic-2026 · **EN LOCAL, sin push y sin deploy.** Ninguna IA conectada y ninguna API llamada. La base de producción no
se ha tocado: la migración 55 está escrita y ensayada en un PostgreSQL 18 desechable, **no aplicada**. Sigue al doc 90
(Parte 1, servidor rápido).

| Parte | Estado | Prueba |
|---|---|---|
| 2 · Estándar de parámetros + sinónimos de obra | Hecho | Banco 47/47 · hospital: 6 reglas, cifra igual al conteo aparte |
| 3 · Frases no entendidas y aprendidas | Hecho | Banco 16/16 · hospital: enseñada = directa (13.332) |
| 2 y 3 compartidos con el equipo (§4) | Hecho en local: migración 55 + 2 rutas + visor. **55 sin aplicar.** | pytest 21/21 · PG 18 desechable 7/7 · banco 24/24 |
| 4 · Herramienta para Claude | Preparada. **No conectada.** Resumen del frente medido (§3) | Banco 26/26 |
| 5 · Escalera de Tandem + sus frases, en frío | Medida en el hospital | 21 preguntas · 19 cifras iguales al conteo aparte · 20 de 21 en ≤ 2,5 s |

---

## 1 · Parte 2 · El estándar de parámetros del frente

### 1.1 · El Excel

Una fila por regla. Se usan las cuatro partes de una regla IDS (doc 88 §3.1), así que más adelante se podrá importar un
IDS sin rehacer nada.

| Frente (opcional) | Categoría | Parámetro | Obligatorio | Valores admitidos o patrón |
|---|---|---|---|---|
| | Columnas estructurales | 03_05_DSI_CodigoDePartida1 | Sí | |
| | Muros | Comentarios | Sí | |
| | Tuberías | Diámetro | Sí | 110 mm; 160 mm; 200 mm |
| | Todas | Marca | No | `^[A-Z]{1,3}-\d+$` |

Cómo se lee cada columna:

- **Encabezados.** Se reconocen por la palabra que llevan, sin tildes ni mayúsculas: «Categoría», «Category», «Nombre
  del parámetro», «Valores admitidos o patrón», «Requerido»… Se buscan en las 10 primeras filas, así que el Excel puede
  llevar un título encima. Al subirlo se dice qué columna se tomó para cada cosa, por ejemplo «B · Categoría».
- **Categoría.** Se acepta el nombre del modelo («Walls»), el castellano («Muros», «Columnas estructurales») o un
  sinónimo del frente. «Todas» (o la celda vacía) vale para todas las categorías. Si el frente no tiene la categoría,
  se dice y esa regla no se revisa.
- **Parámetro.** Se busca por su nombre en cualquier grupo, o por la clave exacta «Grupo::Nombre». Si el frente no
  tiene esa columna, **a todos esos elementos les falta**, y se dice.
- **Obligatorio.** Sí, x, 1 o vacío cuentan como sí; No, 0 u «opcional» como no. Una regla opcional solo comprueba
  los valores cuando hay dato.
- **Valores admitidos.** Una lista separada por «;» o por «,». Los números se comparan con su unidad, con un margen
  de ±0,5 %, así que «110 mm» admite «110.000 mm».
- **Patrón.** Un texto que empieza por `^`, acaba en `$` o va entre `/…/`. Un patrón mal escrito se avisa con su
  número de fila y esa regla no se usa.
- **«del itemizado».** Se acepta, pero de momento solo comprueba que haya dato, y se avisa.
- **Columna «Frente» (opcional).** Las filas de otro frente se saltan y se cuentan. Así un mismo Excel sirve para
  toda la obra.
- **Hoja «Sinónimos» (opcional).** Columnas Palabra · Categoría. Cada palabra se lleva a la categoría del frente y se
  avisa de las que no se encuentran.

### 1.2 · Qué se pregunta y qué responde

Frases que lo piden:

- «elementos sin los parámetros completos», «según el estándar», «elementos que no cumplen el estándar»;
- «qué le falta a las columnas», «qué les falta a las tuberías»;
- «revisa el modelo contra los requisitos», «qué porcentaje de muros no cumple el estándar»;
- «aísla las puertas que no cumplen el estándar», «tuberías del nivel 2 sin los parámetros completos»;
- y al revés, «muros con los parámetros completos» o «cumplen el estándar», que da los que **sí** cumplen.

«No cumplen el estándar» se reconoce antes que «lo que no se calcula», así que no se confunde con una norma. «Cumplen
la norma» sigue diciendo que eso no se calcula.

La respuesta:

- **Cifra:** «62.730 elementos no cumplen el estándar, de 93.213 revisados.»
- **Tabla** con una fila por regla: Categoría (y cómo se resolvió) · Parámetro · Revisados · Sin dato · No admitido ·
  Cumplen (%). **Un clic en una fila aísla los que fallan esa regla**, y «Aislar» aísla todos los que fallan.
- **Notas:** cuántas reglas se revisaron y de qué fichero; las categorías que el frente no tiene; las columnas que no
  existen; los elementos repetidos entre modelos.
- **Sin estándar** no hay cifra: se responde «Este frente aún no tiene estándar… súbelo en Referencias».

### 1.3 · Editarlo sin programar

En la pestaña **Referencias** de Preguntar:

- **Subir Excel.** Lee el libro, muestra qué tomó y los avisos, y lo guarda.
- **Bajar plantilla:** las dos hojas con un ejemplo.
- **Bajar este estándar:** el vigente, para editarlo en Excel y volver a subirlo.
- **Quitar** una regla con «×», o **añadirla** con la categoría y el parámetro sugeridos a partir de los del frente.
- **Sinónimos de obra:** la lista, con «×» para quitar y «Añadir sinónimo». Los que ya había creado en la conversación
  siguen ahí, porque la clave de guardado es la misma de antes.
- **Revisar ahora:** lanza la pregunta.

### 1.4 · Medido en el hospital

Usé un Excel **de prueba mío**, no el suyo, con 6 reglas y un sinónimo. Lo borré de su navegador al terminar.

| Regla | Revisados | Sin dato | Contado aparte |
|---|---|---|---|
| Columnas estructurales · Marca | 8.878 | 8.878 | 8.878 / 8.878 |
| Columnas estructurales · Material estructural | 8.878 | 0 | 8.878 / 0 |
| Muros · Comentarios | 53.148 | 53.148 | 53.148 / 53.148 |
| Puertas · Marca | 774 | 8 | 774 / 8 |
| Tuberías · Diámetro | 29.717 | 0 | 29.717 / 0 |
| Zapatas → Structural Foundations · Marca | 696 | 696 | 696 / 696 |
| **Total que no cumple** | **93.213** | **62.730** | **93.213 / 62.730** |

Tiempos:

- **33,1 s la primera vez.** Bajó Marca, Material, Comentarios y Diámetro de los 61 modelos por el camino lento de hoy,
  que es justo lo que arregla la Parte 1, todavía sin publicar.
- **0,6–1,1 s después:** «qué le falta a las columnas», el porcentaje de muros y «aísla las puertas…».

**Hallazgo del hospital.** «Tuberías» se lleva solo a **Pipes** (29.717), pero el hospital también tiene una categoría
**«Tubos»** (44.518) escrita en castellano por otro modelo. Pasa lo mismo al preguntar «cuántas tuberías». Se arregla
sin programar con un sinónimo del frente: «tuberías → Tubos».

---

## 2 · Parte 3 · Frases no entendidas y frases aprendidas

- **Toda pregunta que acaba en «No entendí…» se anota** por frente. Se guarda una vez por frase (sin mayúsculas, tildes
  ni signos), con cuántas veces, cuándo y qué palabra no se entendió. Como mucho 200.
- En **Referencias → Frases no entendidas**, cada una tiene tres botones:
  - **Enseñar:** se escribe cómo se diría con palabras que Preguntar entiende. Esa frase tiene que entenderse entera
    y dar una ficha válida, o se dice por qué no. La ficha queda aprendida para la frase original, que sale de la lista.
  - **Preguntar de nuevo.**
  - **Borrar.**
- **Recordar esta frase:** aparece en una respuesta que necesitó ayuda (elegir una columna, «responder sin…», un
  sinónimo nuevo). Con él, la próxima vez esa frase se responde sin preguntar.
- En **Referencias → Frases aprendidas** se ve «frase = lo que hace» (por ejemplo «Contar · nivel «Segundo Nivel» ·
  Walls»), con cuatro botones: **Probar**, **Cambiar la frase**, **Enseñar otra vez** y **Olvidar (×)**.
- **Una frase aprendida se valida contra el frente de hoy cada vez.** Si su ficha ya no vale (por ejemplo, la categoría
  desapareció del modelo), se dice por qué y la frase se vuelve a entender normal: nunca da una cifra vieja.
- Sobre el **registro de la ficha**: lo que se guarda es la ficha, no la frase equivalente. Es el mismo contrato del
  doc 89 que usará la herramienta de la Parte 4.

**Hospital.** «cuántos encofrados hay en el segundo nivel» acabó en «No entendí encofrados» y quedó anotada. La enseñé
como «cuántos muros hay en el segundo nivel». Al preguntar «¿Cuántos ENCOFRADOS hay en el segundo nivel?» dio
**13.332 elementos**, con la nota «Frase aprendida en este frente…»; la frase directa también da 13.332. Lo borré de
su navegador al terminar.

---

## 3 · Parte 4 · La herramienta para Claude (preparada, no conectada)

Fichero `frontend-react/src/lib/preguntar/herramienta.js`. Tiene cuatro piezas.

**`ejecutarPasos(pasos)`**

- Recibe una ficha o hasta **6 encadenadas**. Cada paso tiene un nombre, y un paso usa el resultado de otro con
  `{ "tipo": "elementos", "de": "muros_n2" }`.
- Devuelve **un resumen** por paso: cifra, notas, cuántos elementos y la tabla recortada a 25 filas, diciendo cuántas
  había. **Nunca devuelve la lista de elementos**, que en el hospital serían cientos de miles de claves.
- Las claves se quedan en el visor, por nombre de paso, para aislar.
- Un paso que no vale no da cifra y dice por qué. El que dependía de él tampoco da cifra. Usar un paso posterior o un
  nombre repetido se rechaza.

**`resumenDelVocabulario()`**

- Contiene las categorías (con cuántos elementos), los niveles, las disciplinas, los **grupos** de columnas (con
  cuántas tiene cada uno) y si hay estándar.
- Va en **orden fijo y con su huella**, para que el texto sea idéntico entre preguntas: así entra en la caché del
  prompt y solo cambia si cambia el frente. El banco comprueba que no depende del orden de las filas.
- **Medido en el hospital:** el frente tiene **4.236 columnas**. Listarlas una a una daba **≈ 122.000 caracteres**
  (120.689 solo las columnas), demasiado para cada pregunta aun con caché. Por eso el resumen lleva los 53 grupos con
  su cuenta (1.318 caracteres) y las columnas se piden con `buscarColumnas`. Resumen entero: **≈ 3.500 caracteres**
  (categorías 1.615 + grupos 1.318 + niveles y disciplinas).

**`buscarColumnas(texto)`**

- Devuelve las claves «Grupo::Nombre» que tienen todas las palabras del texto, sin tildes ni mayúsculas: primero la
  que se llama exactamente así, en orden fijo, hasta 30, y cuántas casan en total.
- En el hospital, «marca» da 12 columnas, empezando por «Datos de identidad::Marca».

**`HERRAMIENTAS`**

- Son las dos definiciones que se le darían al modelo: `consultar_modelo` (la ficha v1 y su esquema) y
  `buscar_columnas`.
- Son estables y no dependen del frente. El banco comprueba que nombran todas las acciones, filtros y revisiones del
  contrato.

**Recomendación: las fichas se ejecutan en el navegador; el servidor solo guarda la clave y aplica los topes.**

```
navegador ──pregunta──▶ backend (clave en Render, topes) ──▶ Claude
          ◀──fichas a ejecutar── backend ◀──tool_use───────── Claude
navegador ejecuta las fichas (este código) ──resumen──▶ backend ──tool_result──▶ Claude ──texto──▶ navegador
```

Por qué así:

- **Una sola implementación de cada cifra.** Es la misma de la caja de Preguntar y de la Planilla, ya probada con
  6.012 + 2.159 + 47 + 20 casos. Ejecutarlas también en el servidor sería reescribir responder.js en Python. Si un día
  hiciera falta, las cifras idénticas solo se garantizan pasando **el mismo corpus de casos por las dos**, y no lo
  recomiendo.
- **Los datos ya están en el navegador,** con los permisos del usuario. El servidor no tiene que leer 284.089 filas
  por pregunta.
- **La clave nunca llega al navegador.** Usted la pone en Render, como `ANTHROPIC_API_KEY`, y en el repositorio solo va
  el nombre.

Planificado, sin construir. Es la etapa de conectar la IA y necesita su autorización:

- **Solo lectura.** La ficha no puede escribir datos. «ver» y «pintar» se aplican en el visor del usuario.
- **Topes:**
  - por pregunta: 4 vueltas de herramienta como máximo, `max_tokens` acotado y corte por tiempo;
  - por usuario y día: N preguntas, más un gasto estimado con las cifras de `usage`.
  - Lo controla el backend antes de llamar, en una tabla aditiva propia.
- **Modelo:** Claude Opus 5.5 (`claude-opus-5-5`), como usted pidió.
- **Caché del prompt:** la definición de la herramienta, las reglas y el resumen del frente (estable por su huella).

---

## 4 · Compartir el estándar y lo aprendido con el equipo (hecho en local; la migración 55, sin aplicar)

Hasta aquí, las Partes 2 y 3 vivían **en el navegador de cada uno**, pero el estándar de una obra tiene que ser **uno
para todo el equipo**. Ya está escrito, en local.

**Migración `backend/sql/55_preguntar_del_frente.sql`** (+ `_rollback`):

- Es aditiva, repetible y se aplica a mano como `ecd_migrator`. Crea dos tablas nuevas y no toca ninguna otra.
- **`preguntar_del_frente`:** una fila por versión de lo guardado de un frente y un tipo (`estandar`, `sinonimos`,
  `aprendidas`), en JSONB, con su huella, quién y cuándo.
  - **Una sola vigente** por frente y tipo, con un índice único parcial, como `planilla_criterios_medida` (41).
  - Cambiar es guardar una versión nueva, y quitar es guardar una versión vacía.
  - Lo mismo otra vez no crea versión.
  - Restaurar copia una versión anterior como versión nueva: el historial no se reescribe.
- **`preguntar_no_entendidas`:** una fila por frase normalizada y frente, con cuántas veces, las palabras dudosas, la
  última fecha y quién. Guarda como mucho 200 por frente; las más viejas salen.
- **Permisos de `ecd_app`:**
  - en las versiones, `SELECT`, `INSERT` y `UPDATE`, **sin `DELETE`**;
  - en las frases no entendidas, también `DELETE`.
- El rollback **se niega si hay datos**.
- Como la 54 (conjuntos de modelos), las tablas no están en el bootstrap: solo las crea la migración.

**Backend:** `backend/preguntar_del_frente.py` (la lógica) y `backend/routes/preguntar.py`. Se registra solo en el
perfil del visor, y la política de sesión va en `politica.py`.

| Ruta | Quién |
|---|---|
| `GET /api/preguntar/frente?project=<frente>`: lo vigente, las versiones (10 por tipo), las no entendidas y `puede_editar` | cualquiera con acceso a la obra |
| `POST /api/preguntar/frente` `{accion: guardar, tipo, contenido}` / `{accion: restaurar, tipo, version}` | **solo el administrador de la obra** |
| `POST /api/preguntar/no-entendida` `{accion: anotar, clave, frase, dudas}` | cualquiera con acceso a la obra (pasa al preguntar) |
| `POST /api/preguntar/no-entendida` `{accion: quitar, clave}` | solo el administrador de la obra |

- El frente es el `scope_id` del inventario (`b.proj_cs_sechura_46896_CS_SECHURA` en el hospital), con
  `guardia_de_obra` en todas las rutas, como los conjuntos de modelos.
- Se valida la **forma**: el estándar tiene reglas con categoría y parámetro, los sinónimos son listas y cada frase
  aprendida tiene su ficha. También los **topes**: 2 MB, 5.000 reglas y 2.000 entradas.
- La ficha **no** se interpreta en el servidor: el visor la valida contra el frente de hoy cada vez que la usa.
- **Sin la 55:** GET dice `servidor: false` y escribir responde 503 `MIGRATION_MISSING`.

**Elegí «administrador de la obra» para cambiar**, igual que los criterios de medida de la Planilla, porque cambia lo
que ve todo el equipo. Si prefiere que también pueda el Rol «Editar», es una línea en `routes/preguntar.py`.

**Visor:** el nuevo módulo `lib/preguntar/servidorDelFrente.js` y los cambios en `PreguntarPanel.jsx` y
`PreguntarReferencias.jsx`.

- Al abrir un frente se usa al instante lo del navegador y se pide lo del servidor.
  - **Si el servidor lo guarda**, manda lo del servidor, y Referencias lo dice: «Se guarda para todo el equipo del
    frente, con versiones».
  - **Si no** (falta la 55, backend anterior, vista compartida o sin red), sigue en el navegador y dice por qué.
- **Quien no es administrador** ve todo pero sin botones de cambiar, ni «Recordar esta frase». Sus «no entendí» sí se
  anotan para el equipo.
- **La primera vez**, si en el navegador hay un estándar, sinónimos o frases que el equipo no tiene, se ofrece
  «Compartirlo con el equipo».
- **«Versiones anteriores del estándar»**: cada versión con su número, reglas, fecha y autor, y «Restaurar».
- **Comprobado en el banco con el backend publicado,** que aún no tiene la ruta: Referencias dice «Se guarda solo en
  este navegador: este servidor aún no guarda lo de Preguntar.» y todo sigue funcionando como antes.

**Pruebas:**

| Prueba | Resultado |
|---|---|
| `python -m pytest -q backend/tests/test_preguntar_del_frente.py`: forma, topes, quién puede, 503 sin la 55, cuerpo demasiado grande | **21/21** |
| `python -I backend/herramientas/ensayo_preguntar_del_frente.py --pg-bin "C:/Program Files/PostgreSQL/18/bin" --confirm-disposable-only` (PG 18 real y desechable) | **7/7 PASS** |
| `node frontend-react/pruebas/preguntar.equipo.prueba.mjs` (servidor de mentira con la forma de las rutas) | **24/24** |

Lo que cubre el ensayo en PG 18:

1. Sin la 55: leer y escribir responden como deben.
2. La 55 se aplica dos veces y `ecd_app` no puede aplicarla.
3. Versiones: lo mismo no crea versión, y la vieja queda en el historial.
4. Restaurar y quitar; otro frente no se toca.
5. Índice único: dos vigentes, imposible; `ecd_app` no borra versiones.
6. Frases no entendidas: una por frase, veces, dudas juntas, tope 200 por frente.
7. El rollback se niega con datos, y vacío quita las tablas.

| Riesgo | Cómo se cubre |
|---|---|
| Migración en producción | Aditiva, repetible (`IF NOT EXISTS`), con su rollback que se niega con datos; se aplica antes del backend. |
| Que alguien borre el estándar de todos | Versiones: la anterior queda y se restaura; `ecd_app` no puede borrar versiones. |
| Frases de un frente en otro | Clave por frente (`scope_id`) y `guardia_de_obra` en cada ruta. |
| Que el visor se rompa si la tabla o la ruta no están | 503 / 404 → sigue en el navegador, y lo dice (comprobado en el banco). |

**Orden para publicarlo, cuando usted lo decida:**

1. Aplicar la 55 como `ecd_migrator`.
2. Publicar el backend.
3. Publicar el visor.

Publicar el visor antes que el backend no rompe nada: sigue en el navegador.

---

## 5 · Parte 5 · Escalera de Tandem (doc 84 §2) + sus frases, en el hospital, EN FRÍO

Cómo se midió:

- 284.089 elementos y 61 modelos.
- Antes de empezar borré de la caché del navegador las 280 columnas bajadas y recargué. El inventario base volvió a
  los 9 s.
- Cada tiempo va desde el Intro hasta la respuesta pintada.
- **Cada cifra se contó aparte**, con un guion en la página que lee las filas sin pasar por Preguntar.
- **El backend es el publicado,** sin la Parte 1.

| Tipo (Tandem) | Pregunta | Tiempo | Respuesta | Contado aparte |
|---|---|---|---|---|
| Órdenes | aísla el segundo nivel | 2,5 s | 47.549, aislados | 47.549 ✔ |
| Órdenes | muestra todo | 0,3 s | Todo a la vista | — |
| Órdenes | aísla los modelos de estructuras | 0,6 s | 62.883, aislados | 62.883 ✔ |
| Órdenes | vista en planta | 0,2 s | Vista en planta | — |
| Lectura | cuántos elementos hay por nivel | 0,5 s | 284.089 + tabla | 284.089 ✔ |
| Lectura | cuántos elementos hay por especialidad | 1,0 s | 284.089 + tabla | 284.089 ✔ |
| Un filtro | cuántas columnas hay | 0,1 s | 8.878 | 8.878 ✔ |
| Un filtro | cuántas puertas hay | 0,3 s | 774 | 774 ✔ (a Tandem le falló dos veces) |
| Un filtro | tuberías de 4 pulgadas | 1,7 s | 2.835 (Cotas::Tamaño: Ø4" 2.785 + 4"ø 50) | 2.835 en Mecánica::Diámetro ✔ |
| Dos condiciones | columnas del primer nivel | 0,2 s | 4.811 | 4.811 ✔ |
| Suma | volumen de las columnas | 0,4 s | 4.233,6 m³ en 8.878 | 4.233,62 ✔ (Tandem ±1 %, 104–133 s) |
| Suma | longitud de las tuberías | 0,2 s | 29.692,4 m en 29.717 | 29.692,43 ✔ (Tandem no pudo) |
| Auditoría | elementos con la marca vacía | **23,7 s** | 248.913 de 284.089 | 248.913 ✔ (Tandem 224 s) |
| Auditoría | elementos sin nivel por modelo | 0,2 s | 46.035 de 284.089 | 46.035 ✔ (Tandem >5 min) |
| No se calcula | qué tuberías atraviesan las vigas | 0,2 s | «Eso no lo calculo: interferencias» | correcto |
| Sus frases | columnas del piso 4 | 0,2 s | 286 (143 dos veces) | 286 ✔ |
| Sus frases | cuenta las puertas del segundo nivel y aíslalas | 0,3 s | 146, aislados | 146 ✔ |
| Sus frases | las 10 columnas de mayor volumen | 0,2 s | de 22,9 a 19,34 m³ | 8 × 22,901 y 2 × 19,338 ✔ |
| Sus frases | qué porcentaje de los muros está en el primer nivel | 0,3 s | 46,9 %: 24.948 de 53.148 | 46,94 % ✔ |
| Sus frases | pinta las columnas del primer nivel por tipo | 1,5 s | 4.811, 14 colores | 4.811 ✔ |
| Sus frases | los 3 niveles con más muros | 0,2 s | Primer 24.948 · Segundo 13.332 · Tercer 5.210 | iguales ✔ |

**Resultado.**

- **19 de 19 cifras iguales al conteo aparte.** Además, dos órdenes sin cifra y un «no se calcula» correctos.
- **20 de 21 preguntas en 2,5 s o menos.**
- **La única lenta es la marca vacía: 23,7 s.** Tuvo que bajar Marca de los 61 modelos, uno por uno. Es exactamente lo
  que resuelve la Parte 1 (doc 90), y **la cifra de 1–2 s para eso no la doy hasta medirla con el backend publicado.**
- El volumen y la longitud fueron rápidos aun en frío porque esas columnas vienen en la vista base que se baja al abrir.

**Lo que no se probó aquí:** el estándar con **su** Excel (no lo tengo) y la herramienta con un modelo de lenguaje (no
se conecta en esta etapa).

---

## 5 bis · Medido EN PRODUCCIÓN tras publicar (11-dic-2026, 00:15–00:35)

Publicado: migración 55 (aplicada y verificada el 10-dic), backend `a778bc3d` (= `1c3df22d` + `--no-control-socket`) y
el visor. **El paso 3 (`preparar_columnas.py`) NO se corrió**: el servidor preparó las columnas a demanda.

**Incidente previo, ajeno al código.** De ~23:05 a ~00:10 el bucket `yaser-pqt08-talara` respondió **403
«billing account … disabled in state delinquent»** a todo (lectura y escritura; también Docs: una subida RVT del dueño
falló igual). El cobro automático del 1-dic a la tarjeta principal fue rechazado y la cuenta quedó en mora aunque se
pagó a mano el 8-dic. El dueño cambió la tarjeta principal; desde ~00:10 el bucket responde. Mientras duró, la
preparación de columnas construía cada modelo y no podía guardarlo, así que volvía a empezar (40 modelos «sin
terminar» tres veces seguidas). **Arreglado y desplegado (11-dic, `a10b4b1e`, verificado en /api/health):** `backend/inventory_http.py` pausa
el almacén 300 s (`INVENTORY_PAUSA_ALMACEN_S`) al primer fallo de lectura o escritura; durante la pausa no se llama a GCS
y las columnas se sirven por modelo, como sin GCS. 3 pruebas nuevas en `tests/test_columnas_preparadas.py`; inventario
125/125; suite entera 3.311 bien y 1 falla, la de siempre (`test_reconstruccion_desde_cero`).

**Las 21 frases, navegador en frío (recargado), servidor recién preparando** (00:20):

- Todas las cifras iguales a las de §5: 47.549 · 62.883 · 284.089 · 8.878 · 774 · 2.835 · 4.811 · 4.233,6 m³ ·
  29.692,4 m · 248.913 · 46.035 · 286 · 146 · 22,9→19,34 m³ · 46,9 % · 14 colores/4.811 · 24.948/13.332/5.210.
  Contado aparte en esta sesión sólo por categoría (774 puertas, 8.878 columnas, 53.148 muros: iguales); el resto se
  compara con el conteo aparte de §5, sobre los mismos datos.
- 18 de 21 en 1,7 s o menos. Lentas, porque el servidor aún fabricaba columnas de modelos sin preparar:
  «aísla el segundo nivel» **17,8 s**, «tuberías de 4 pulgadas» **15,9 s**, «elementos con la marca vacía» **23,4 s**.

**Las tres lentas otra vez, navegador en frío (recargado), servidor ya preparado** (00:33):

| Pregunta | §5 (backend viejo) | Servidor preparando | **Servidor preparado** |
|---|---|---|---|
| aísla el segundo nivel | 2,5 s | 17,8 s | **3,3 s** |
| tuberías de 4 pulgadas | 1,7 s | 15,9 s | **2,2 s** |
| elementos con la marca vacía | 23,7 s | 23,4 s | **1,6 s** |

**Conclusión.** Con las columnas preparadas en el servidor, la marca vacía baja de **23,7 s a 1,6 s** (lo que prometía
la Parte 1). La primera vez que se pregunta por un modelo sin preparar cuesta lo mismo o más que antes; por eso el
paso 3 (prepararlas de noche, antes de que pregunte nadie) sigue siendo lo recomendado para el resto de frentes.

## 6 · Pruebas ejecutadas (todas en local)

| Banco | Resultado |
|---|---|
| `node frontend-react/pruebas/preguntar.estandar.prueba.mjs` | **47/47** |
| `node frontend-react/pruebas/preguntar.aprendidas.prueba.mjs` | **16/16** |
| `node frontend-react/pruebas/preguntar.herramienta.prueba.mjs` | **26/26** |
| `node frontend-react/pruebas/preguntar.equipo.prueba.mjs` | **24/24** |
| `python -m pytest -q backend/tests/test_preguntar_del_frente.py` · ensayo PG 18 de la 55 | **21/21** · **7/7** |
| `python -m pytest -q` (backend entero) | 3.308 bien, 1 falla: `test_reconstruccion_desde_cero`, la de antes (8 tablas ajenas al bootstrap; ninguna de la 55) |
| Todos los bancos del visor (`pruebas/*.prueba.mjs`, menos `restaurarVistaV2`, que no termina en 120 s también sin mis cambios) | 85 bien; fallan 6, los mismos que sin mis cambios (5 `filtersCore` y `inventoryIdentity`) |
| `preguntar.entender` / `preguntar.responder` / `preguntar.piezas` (los de antes) | 45/45 · 6.012/6.012 · 2.159/2.159, sin cambios |
| `npx eslint src/lib/preguntar src/components/PreguntarPanel.jsx src/components/PreguntarReferencias.jsx` | limpio |
| `vite build --config vite.banco.config.js` | bien (31,5 s) |

Dos esperas que estaban mal escritas y corregí **porque el error era mío, no del código**:

- La hoja de prueba tiene 10 filas de datos. Una es de otro frente, otra tiene el patrón roto y otra está vacía, así
  que quedan **7** reglas, no las 8 que puse.
- Al principio el porcentaje aceptaba dos denominadores; ahora exige el correcto (98 de 179 tuberías).
- En `preguntar.herramienta` cambié una espera porque **cambió el requisito**: el resumen ya no lista las columnas una a
  una, sino los grupos (§3). También quité un caso de `preguntar.equipo` que se daba por bueno siempre (`|| true`) y
  ahora comprueba de verdad el error.

## 7 · Ficheros

- **Visor, nuevos:**
  - `src/lib/preguntar/estandar.js`, `almacenDelFrente.js`, `servidorDelFrente.js` y `herramienta.js`;
  - `src/components/PreguntarReferencias.jsx`;
  - los bancos `pruebas/preguntar.{estandar,aprendidas,herramienta,equipo}.prueba.mjs`.
- **Visor, modificados:**
  - `src/lib/preguntar/entender.js`, `sinonimos.js`, `responder.js` y `ficha.js`;
  - `src/components/PreguntarPanel.jsx`.
- **Backend, nuevos:**
  - `preguntar_del_frente.py`, `routes/preguntar.py` y `tests/test_preguntar_del_frente.py`;
  - `herramientas/ensayo_preguntar_del_frente.py`;
  - `sql/55_preguntar_del_frente.sql` y `sql/55_preguntar_del_frente_rollback.sql`.
- **Backend, una línea mía en ficheros que ya traían cambios ajenos sin commitear** (solo se commitea mi línea):
  - `server.py`: registra el blueprint;
  - `politica.py`: la política de sesión;
  - `tests/test_perfil_portal.py`: `/api/preguntar` entra en lo que el portal no sirve.

## 8 · Lo que decide usted

1. Si publica la Parte 1 (doc 90 §5): el backend primero y luego el visor. Es lo que baja los 23,7 s y los 33 s de una
   columna nueva.
2. Su **Excel del estándar** real, para probarlo con él.
3. Si publica lo compartido (§4): aplicar la **migración 55** como `ecd_migrator`, luego el backend y luego el visor.
   Hasta entonces, cada uno lo tiene en su navegador.
4. Quién cambia el estándar y las frases aprendidas: lo dejé en el **administrador de la obra**, como la Planilla. Si
   quiere sumar el Rol «Editar», es una línea.
5. Cuándo pasar a conectar Claude (la etapa siguiente), con los topes de §3.
