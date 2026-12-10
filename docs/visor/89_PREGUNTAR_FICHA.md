# 89 · Preguntar: piezas generales de gramática y la ficha (consulta estructurada)

10-dic-2026 · §1–§6 en `9bd79a47` (empujado). §7 commiteado encima, **SIN EMPUJAR**. «Nada se publica sin mi autorización.»

## 1 · Qué se pidió

Diez piezas generales, probadas por combinaciones y no frase a frase:

1. seguir la pregunta anterior;
2. ordenar y limitar;
3. porcentaje;
4. comparar con unidad;
5. negar;
6. agrupar por cualquier parámetro y buscar texto;
7. catálogo;
8. dos órdenes en una frase;
9. pintar;
10. falta o contiene información en una columna nombrada.

Y, encima de todo, **la ficha**: toda pieza se puede pedir como consulta estructurada sin pasar por texto. La frase se
traduce a ficha, y la ficha es el contrato. Una ficha incompleta o sin sentido se rechaza con el motivo. El resultado de
una ficha entra en la siguiente.

Sigue sin haber IA: la gramática está en `entender.js`, que marca el papel de cada palabra. Una palabra que no se
entiende da duda, y con dudas no hay cifra.

## 2 · Las piezas, con lo que responde el hospital (CS_SECHURA, 284.089 elementos, banco :5181)

Cada cifra marcada con ✓ la conté **aparte** con un guion directo sobre `window.postgresInventory`, sin el código de
Preguntar.

| Pieza | Frase | Respuesta en el hospital |
|---|---|---|
| Seguir | «puertas del segundo nivel» → «y en el tercero» | 146 → 162 ✓ |
| Seguir | «puertas y ventanas del tercer nivel» → «¿y en el segundo nivel?» → «aíslalas» | 186 → 197 → 197 aisladas |
| Seguir sin anterior | «aíslalas» en una conversación nueva | pregunta «¿Sobre qué? No hay una pregunta anterior…» |
| Ordenar grupos | «¿qué nivel tiene más tuberías?» | Primer Nivel: 11.940 (tabla de los 7 niveles) |
| Ordenar elementos | «las 10 columnas de mayor volumen» | de 22,901 a 19,338 m³, tabla Nombre/Categoría/Nivel/Volumen |
| Ordenar + revisión | «la categoría con más elementos sin código de partida» | Uniones de tubo: 26.650 |
| Porcentaje | «¿qué porcentaje de los elementos no tiene nivel?» | 16,2 %: 46.035 de 284.089 |
| Porcentaje | «qué porcentaje de las puertas son de arquitectura» | 100 %: 774 de 774 |
| Comparar | «columnas con volumen mayor a 2 m3» | 934 ✓ |
| Negar | «elementos del primer nivel que no son de estructuras» | 76.930 |
| Buscar texto | «columnas de 80x80» y «columnas de 0.80x0.80» | 772 las dos ✓ |
| Buscar texto | «columnas de 65x65» | 0: el hospital no tiene esa sección (comprobado: ningún tipo contiene 65x65 ni 0.65x0.65) |
| Dónde | «¿dónde están los ascensores?» | 5, por nivel (Primer Nivel 3, sin nivel 2), aislados |
| Agrupar | «¿qué tipos de muro hay y cuántos de cada uno?» | 53.148 muros, 60 tipos en la tabla |
| Catálogo | «qué parámetros tienen las columnas» | 501 parámetros con dato en 8.878 columnas |
| Dos órdenes | «aisla columnas del piso 4 y pintalos de rojo» | 286 pintadas de rojo y aisladas |
| Dos órdenes | «cuenta las puertas del nivel 2 y aíslalas» | 146 aisladas |
| Pintar | «pinta por un color distinto por piso» | 11 colores, 284.089 elementos, la tabla es la leyenda (1,3 s, la página no se congela) |
| Quitar | «quita los colores» | «Colores quitados.» |
| Falta | «aislame aquellos elementos que no tengan informacion en comentarios» | 270.359 = 284.089 − 13.730 con comentario ✓ |

**Catálogo en el inventario estrecho:** las columnas ya bajadas se cuentan en las filas pedidas. Las que no se han
bajado muestran la cifra del modelo entero, rotulada «en el modelo: N», y no se mezclan con las otras.

**Pintar** usa la paleta de Filtros (copiada, porque `filterVisualDriver` está CLOSED). También copia su forma de
pintar:

- opacidad 0,6;
- `setThemingColor(…, false)`;
- trozos de 5.000 elementos, cediendo con `setTimeout(0)`.

Con `requestAnimationFrame` la página se colgaba más de 45 s, porque con la pestaña oculta los fotogramas se paran.

## 3 · La ficha (contrato v1)

Está documentada en la cabecera de `frontend-react/src/lib/preguntar/ficha.js`. Exporta:

- `fichaDeIntento(intento)`: traduce la frase a ficha.
- `validarFicha(ficha, { ctx, vocab })`: devuelve `{ ok: true, intento }` o `{ ok: false, motivos: [...] }`.
- `filtroDeResultado(respuesta, origen)`: convierte un resultado en el filtro `{ tipo: 'elementos', claves }` de la
  ficha siguiente.

Campos:

- `accion`
- `ver` (aislar/ocultar)
- `pintar` (color o porGrupo)
- `filtros`, de los tipos categoria, nivel, disciplina, valor, diametro, comparar, contiene, conDato, texto y
  elementos; cada uno admite `negado` y `enTotal`
- `medida`
- `agrupar`
- `contarGrupos`
- `ordenar`
- `revision`
- `porcentaje`

Lo que se rechaza, siempre con el motivo:

- un campo desconocido, o una acción desconocida;
- una categoría o un nivel que no existe en el frente (dice lo que hay);
- una columna inexistente (sugiere parecidas);
- comparar sin número, o «entre» sin `valor2` o al revés;
- una unidad inventada;
- sumar sin medida, o revisar sin revisión;
- ordenar grupos sin agrupar, u ordenar elementos sin medida;
- un límite que no es entero;
- pintar por grupo sin agrupar, o un color inventado;
- `enTotal` sin porcentaje;
- `elementos` sin lista;
- una versión futura, o algo que no es un objeto.

En el panel, cada frase pasa por la secuencia frase → intento → ficha → `validarFicha` → respuesta. «Cómo lo calculé»
muestra la ficha y un botón para copiarla.

Ejemplo encadenado, probado en el banco: columnas del nivel 2 → `filtroDeResultado` + volumen < 1 → por tipo y aislar.

## 4 · Bancos (comandos y resultados reales)

```
node frontend-react/pruebas/preguntar.piezas.prueba.mjs      (NUEVO)
  frases 2159 · correctas 2159 · equivocadas 0
  seguir 1140 · ordenar 220 · porcentaje 62 · comparar 385 · negar 96 · agrupar 60 · texto 11 · catálogo 12
  dos órdenes 90 · pintar 19 · falta/contiene 55 · sin cifra 9
  fichas de frases 2144/2144 dan los mismos elementos · fichas a mano 29/29 · con palabra que sobra 202/202 sin cifra
node frontend-react/pruebas/preguntar.responder.prueba.mjs   6012/6012, ficha distinta 0, 859/859 sin cifra
node frontend-react/pruebas/preguntar.entender.prueba.mjs    45/45
node frontend-react/pruebas/inventarioEstrecho.prueba.mjs    41/41
npx eslint src/lib/preguntar src/components/PreguntarPanel.jsx   sin errores
```

Cada frase del banco nuevo se comprueba contra un **oráculo** que cuenta sobre la verdad de cada fila sintética
(`_v`), sin pasar por el código probado. Las fichas a mano (válidas, inválidas con su motivo y encadenadas) son 29.

Arreglos que salieron del banco o del hospital, ninguno para «hacer pasar» un caso:

- «2,5» es 2.5 (coma decimal).
- `"PCF-04"` entre comillas ya no se lee como pulgadas.
- «qué nivel tiene más de 1000 tuberías» ya no compara la columna Nivel: ahora no da cifra.
- «menor que 2.5 7 m» (dos números) no adivina.
- «tiene la marca vacía» es una revisión de vacío, no un texto contenido.
- «salvo lo de…» es negación.
- **«y en el tercero» daba 0 en el hospital** (leía «tercero» como la categoría Topography): ahora, tras una pregunta,
  un ordinal en letra solo es un nivel.
- Una sección se busca en cm y en m: 80x80 ↔ 0.80x0.80.

Un caso del banco se corrigió **en el banco** y no en el producto: la prueba de la palabra que sobra la metía dentro de
unas comillas, y lo que va entre comillas es el texto buscado, literal. Ahora no inserta entre comillas.

## 5 · Antes de publicar: los cuatro puntos del dueño (10-dic-2026)

### 5.1 · Carga incompleta

**Qué respondía antes.** Preguntar esperaba a que terminara la lectura de la columna. Cada petición tenía un tope de
**10 minutos**. Si un modelo no contestaba, la caja se quedaba en «Leyendo Comentarios: 34 de 35 modelos…» hasta ese
tope. Después decía «No pude responder: …» con el error técnico, sin cifra y sin botón para reintentar. Las columnas de
categoría y nivel que se leen al abrir sí fallaban **en silencio** («se entiende con lo que haya»): las filas de ese
modelo quedaban sin categoría y la cifra podía salir incompleta sin avisar.

**Ahora.**

- **Tope de 45 s sin avance.** Si en 45 s no termina ningún modelo, la lectura se corta, incluida la petición en vuelo.
  `asegurarColumnas` acepta una señal de cancelación (`senal`); al cortarla, la cola de columnas queda libre.
- **Aviso con los modelos que faltaron.** Ejemplo: «No terminé de leer Descripción en un modelo:
  100017-…-AR-103010.rvt (sin respuesta en 45 s). Sin ese modelo la cifra estaría incompleta, así que no la doy.» Y un
  botón **Reintentar**, que responde en el mismo turno.
- **Categoría y nivel también se exigen en cada pregunta.** Si siguen faltando en algún modelo, mismo aviso y sin
  cifra.

**Comprobado en el hospital.** Simulé en la página un modelo cuyas peticiones de columnas no contestan:

1. «puertas sin descripcion» quedó en «5 de 6 modelos».
2. A los 45 s sin avance salió el aviso con el modelo que faltó y el botón.
3. Quité la simulación y pulsé «Reintentar»: 57 de 774 en 1,6 s. El conteo aparte da 57.

Banco `inventarioEstrecho`: 45/45. Tiene 4 casos nuevos:

- la lectura cortada falla con el motivo y dice qué modelo faltó;
- lo ya leído queda escrito;
- con la cola libre, reintentar lee el modelo que faltaba;
- solo cuentan los modelos con filas que interesan.

El atasco real del 10-dic («34 de 35» con Comentarios) no se volvió a reproducir. Ahora, si pasa, termina en el aviso.

### 5.2 · Antes de que cargue el frente

**Antes:** respondía «no hay …», que es falso.

**Ahora:** si el inventario aún no está (`null`, o recién pedido según `__inventarioEnCamino`, el mismo plazo que usa
Filtros), el turno dice «Cargando el modelo… respondo cuando termine.». Responde solo al llegar el inventario y su
vocabulario.

Hubo un segundo defecto, que salió al probarlo: al llegar las filas nuevas, el vocabulario todavía era el del
inventario vacío y la respuesta era «En este frente no hay puertas». Ahora el vocabulario va atado a las filas de las
que salió.

**Comprobado:**

- Pregunta real a los 0,8 s de abrir el frente, con el inventario en `null`: «Cargando el modelo…».
- Llegada simulada con el mismo evento de App (`inventory-ready`): el turno espera y responde al llegar.

### 5.3 · Pintar y Filtros

**Antes:**

- Al pintar desde la caja, Filtros soltaba su color y pasaba a «Control visual: external-tool», pero **su tema seguía
  marcado** sin verse.
- Si después se encendía un tema de Filtros, los colores de la caja seguían en las piezas que el tema no pinta.
- «Quita los colores» borraba también los de Filtros y dejaba el tema marcado.

**Ahora** (tres piezas pequeñas):

- **Puente de Filtros** (`filterRuntimeBridge.js`, Filters CORE CLOSED, reabierto por este requisito del dueño):
  - El evento nuevo `filtros-soltar-colores` apaga el tema de verdad: intención sin colores y aviso
    `filter-intent-colors`. Sin tema activo no hace nada, ni siquiera recalcular.
  - Al encender un tema emite `filtros-toman-colores` **antes** de reclamar el color.
- **App.jsx:** un oyente de `filter-intent-colors` que quita la marca, igual que ya hacía con `filter-intent-selection`.
- **Preguntar:** al pintar o quitar colores emite `filtros-soltar-colores`. Al oír `filtros-toman-colores` quita solo
  lo que pintó él. El oyente vive en el módulo, así que vale con el panel cerrado.

**Comprobado en el hospital, contando los colores que tiene puestos el visor:**

| Paso | Visor | Panel de Filtros |
|---|---|---|
| Tema «Revit Category» encendido | 284.089 piezas con colores del tema | gota marcada, muestras de color |
| «pinta de rojo las columnas» | 8.878 piezas, todas #EF4444 | gota desmarcada, muestras vacías |
| «quita los colores» | 0 | sin tema |
| «pinta de azul las puertas» | 774 azules | — |
| Encender el tema de Filtros | 284.089 del tema, **0 azules** | gota marcada |
| «quita los colores» con el tema encendido | 0 | gota desmarcada, muestras vacías |

Bancos de Filtros: 27/32 en verde. Los 5 que fallan no son de este cambio:

- **Tres necesitan entorno**, ya conocidos: payload del backend, `--expose-gc` y playwright.
- **Dos (interacciones e interaccionesIntegradas)** fallan por `SOURCE_DRIFT` en `InventoryDataGrid.jsx`: la prueba
  busca un texto en ese fichero y ya no lo encuentra. Ese fichero no es de este trabajo y no lo toqué.

### 5.4 · Cifras contadas aparte en el hospital

El conteo aparte es un guion sobre `window.postgresInventory` con la regla escrita de nuevo:

- **Nivel:** el primer dato no vacío de Nivel, Nivel base, Restricción de base, Nivel de referencia y Nivel de
  planificación.
- **Disciplina:** el código del nombre del archivo, `-ST-` para estructuras.

| Frase | Preguntar | Contado aparte |
|---|---|---|
| «elementos del primer nivel que no son de estructuras» | 76.930 | 76.930 ✓ |
| «columnas del piso 4» | 286 | 286 ✓ |
| «¿qué nivel tiene más tuberías?» | Primer Nivel 11.940 | Primer Nivel 11.940 ✓ (luego 5.999, 4.771, 4.485) |
| «las 10 columnas de mayor volumen» | de 22,901 a 19,338 m³ | las mismas 10 filas ✓ (8 × 22,901 y 2 × 19,338) |

Nota de datos: en ese top 10 cada pilar sale dos veces, por ejemplo «Pilares estructurales-Forma C2 [574910]». Es el
mismo elemento en dos archivos de estructuras, ST-400010 y ST-101010. Es un duplicado del modelo, no de la cuenta.

### 5.5 · Sigue igual

- La nota de datos anterior: «Tercer Nivel» tiene 52.412 m² con 5.210 muros, frente a 22.893 m² con 13.332 en el
  segundo.
- La línea de estado de Filtros dice «external-tool» (texto interno en inglés). Es anterior a este trabajo y no se
  tocó.

## 6 · Ficheros

- `frontend-react/src/lib/preguntar/sinonimos.js`
- `frontend-react/src/lib/preguntar/entender.js`
- `frontend-react/src/lib/preguntar/responder.js`
- `frontend-react/src/lib/preguntar/texto.js`
- `frontend-react/src/lib/preguntar/ficha.js` (nuevo)
- `frontend-react/src/components/PreguntarPanel.jsx`
- `frontend-react/pruebas/preguntar.frente.mjs`
- `frontend-react/pruebas/preguntar.responder.prueba.mjs`
- `frontend-react/pruebas/preguntar.piezas.prueba.mjs` (nuevo)
- `docs/visor/89_PREGUNTAR_FICHA.md`

Añadidos por los cuatro puntos del §5:

- `frontend-react/src/lib/inventarioPorModelo.js`: señal de corte y `modelosQueFaltan`.
- `frontend-react/pruebas/inventarioEstrecho.prueba.mjs`: 4 casos.
- `frontend-react/src/lib/filterRuntimeBridge.js`: solo `soltarColores` y el aviso `filtros-toman-colores`. El resto de
  su WIP en disco no entra.
- `frontend-react/src/App.jsx`: solo el oyente `filter-intent-colors`. El WIP ajeno no entra.

`dist-banco/` y `vite.banco.config.js` no se commitean.

## 7 · Parte 0: lo que faltaba (10-dic-2026, segundo commit)

Todo va en `responder.js`, en una función final (`rematar`) por la que pasa toda cifra. Así ninguna forma de respuesta
(ordenar, pintar, porcentaje) se lo salta. Antes, «los 3 niveles con más muros sin comentarios» perdía la nota del
parámetro al ordenar.

| Punto | Antes | Ahora |
|---|---|---|
| Repetidos entre modelos | No se decía. El top 10 de volumen salía con los pilares dos veces. | «N elementos están dos veces: el mismo elemento de Revit en dos modelos (por ejemplo …, en ST-400010 y ST-101010). Sin repetir serían M.» La cifra sigue contando filas, igual que la Planilla. La tabla de «los N de mayor …» trae la columna Modelo. |
| Parámetro revisado | Solo en algunas revisiones («Se mira la columna …»). | Siempre: «Parámetros revisados: «Cotas::Área»; nivel = el primer dato de Nivel, Nivel base…; categoría de Revit.» |
| Condición que cumplen todos | 53.148 «muros sin comentarios» sin decir que son todos los muros. | «Ninguno de los 53,148 elementos tiene ese dato: son todos.» Para filtros de valor: «Todos los N elementos cumplen la condición: no quitó ninguno.» |
| Más grupos que colores | 218 tipos con 14 colores repetidos: la leyenda no servía. | Los 13 primeros de la tabla con color propio y el resto en un solo gris (#9CA3AF, fuera de la paleta), con la nota que lo dice. |
| Dos órdenes | «267 elementos pintados de azul.» (no decía que también aisló) | «267 elementos aislados y pintados de azul.» Con contar/sumar: «Aislados en el visor.», «Ocultos en el visor.», «Vista en planta.» |
| Formato de números | La tabla de «las 10 de mayor …» mostraba el valor crudo, «22.901 m^3». | Todo pasa por el mismo formato de la Planilla (`formatearNumero`): miles con coma; 3 decimales bajo 1, 2 hasta 1.000 y 1 por encima; m³ y m², nunca ^. Porcentajes con un decimal. |

**Comprobado en el hospital** (banco :5181, contando aparte):

- «columnas del piso 4»: 286, y la nota «143 elementos están dos veces». Contado aparte: 286 filas, **143 UniqueId
  distintos**, 143 en ST-400010 y 143 en ST-101010. Las columnas del cuarto nivel están enteras en los dos modelos de
  estructuras. **Es un dato a revisar en los modelos.**
- «pinta las columnas del primer nivel por tipo»: 218 tipos, 14 colores. El visor tiene **1.907 piezas en gris y 2.904
  de color = 4.811**, que es el total de la respuesta.
- «las 10 columnas de mayor volumen»: «de 22.9 m³ a 19.34 m³», 4 repetidos, «sin repetir serían 6».
- «aísla los muros del tercer piso con área entre 10 y 20 m2 y píntalos de azul»: «267 elementos aislados y pintados
  de azul.»
- «cuenta las puertas del segundo nivel y aíslalas»: «146 elementos. Aislados en el visor.»

Bancos: preguntar.entender 45/45, preguntar.responder 6012/6012 (ficha distinta 0), preguntar.piezas 2159/2159,
eslint limpio. Ningún banco dependía de los textos cambiados.

Ficheros de este commit: `frontend-react/src/lib/preguntar/responder.js` y este documento.
