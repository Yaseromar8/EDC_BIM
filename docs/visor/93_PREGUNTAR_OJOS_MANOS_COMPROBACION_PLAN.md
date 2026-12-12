# 93 · Preguntar: ojos, manos, comprobación y aprender

11-dic-2026. Parte de las 17 pruebas del dueño en producción (CS_SECHURA, `802787b9`). Plan aprobado por el
dueño el 11-dic («si, hazlo»). **Bloques 0–4 construidos y probados en local con CS_SECHURA, sin publicar (§ final).**
Mientras se construye no se llama a la API: gramática y respuestas simuladas de Claude.

**Migración: no hace falta.** Lo que ve Claude va en `preguntar_claude.contexto` (JSONB, migración 56). Las frases con varias
fichas van en las aprendidas (JSONB, migración 55): se guarda la lista `pasos` junto a la `ficha` que ya se valida.

**Sí cambia el backend** (bloques 1, 2 y 3). Los campos nuevos serán opcionales y las dos herramientas conservan su nombre,
así el visor publicado sigue funcionando con el backend nuevo. Orden de publicación: backend, luego visor.

## Qué se toca y cuánto demora

Horas de trabajo estimadas, con sus pruebas. Rutas: `lib` = `frontend-react/src/lib/preguntar`.

| # | Bloque | Archivos | Horas |
|---|---|---|---|
| 0 | Banco de las 17 | nuevos `pruebas/preguntar.diecisiete.prueba.mjs` y `.datos.json`; `package.json`; `.github/workflows/ci.yml` | 3 |
| 1 | Ojos y memoria | nuevo `lib/pantalla.js`; `lib/{entender,sinonimos,ficha,responder,herramienta,conClaude}.js`; `PreguntarPanel.jsx`; `backend/preguntar_claude.py` | 5 |
| 2 | Manos | nuevo `lib/manos.js`; `lib/{ficha,entender,sinonimos,herramienta,conClaude}.js`; `PreguntarPanel.jsx`; reglas en `preguntar_claude.py` | 8 |
| 3 | Comprobación | nuevos `lib/comprobar.js` y `lib/calcular.js`; `lib/{entender,responder,herramienta,conClaude}.js`; `PreguntarPanel.jsx`; reglas en `preguntar_claude.py` | 5 |
| 4 | Aprender | `lib/almacenDelFrente.js`; `PreguntarPanel.jsx`; `PreguntarReferencias.jsx`; `backend/preguntar_del_frente.py` (valida `pasos`) | 3 |
|   | Prueba en el visor local con el modelo real | — | 3 |

Total: unas 27 horas. Orden: 0, 3 (solo «Preguntar solo lee»), 1, 2, resto del 3, 4.

## Cómo queda cada bloque

**0 · Banco.** Dos partes, porque las cifras del dueño son de 284.089 elementos reales y esos datos no van al repositorio:
- en cada cambio (también en GitHub): las 17 frases con el frente de prueba y respuestas simuladas de Claude;
- en esta máquina: las mismas 17 con sus cifras reales, sobre una copia del inventario guardada fuera de git. Se lee una vez
  con la sesión del dueño, solo lectura.

Hoy GitHub solo construye el visor: ningún banco de Preguntar corre ahí.

**1 · Ojos y memoria.** El panel lleva la cuenta de lo aislado, oculto y pintado con su ficha y cantidad, y lo contrasta con
el visor (si el usuario lo cambió a mano, lo dice). A Claude le llegan eso, la selección con sus propiedades y las 3 últimas
preguntas con cifra y ficha. Va junto a la pregunta, no en la parte fija, para conservar la caché.
«Estos», «ellas», «lo seleccionado», «lo aislado» y «este mismo tipo» pasan a ser filtros de la ficha.

**2 · Manos.** `seleccionar`, `acercar`, `corte` por nivel, `pintar` con varios grupos y leyenda, `vistaAnterior`. Una
respuesta lleva una lista de acciones en orden; hoy solo se aplica la última. Se lee el estado del visor después de cada una
y el panel dice lo que de verdad pasó.
- Corte: plano horizontal a 1,20 m sobre el piso del nivel, visto desde arriba, en su propio juego de planos. Los 2 cortes
  que ya trae el visor no se tocan.
- La altura del nivel sale de los datos de niveles del modelo; si un modelo no los trae, de la geometría, y se avisa.
  **Es lo más incierto del plan**: hay que medirlo en los 61 modelos.

**3 · Comprobación.**
- Cada cifra del texto tiene que estar en un resultado, en una calculadora o en la pregunta. Cada «no hay», «ningún» o
  «todos» necesita una ficha que lo pruebe con el mismo alcance. Lo que no cuadra se devuelve a Claude una vez, dentro de los
  topes; si sigue sin cuadrar, se marca «sin respaldo».
- Calculadora: un paso más de `consultar_modelo` (diferencia, porcentaje, razón, suma) sobre pasos con nombre.
- «Nivel mal escrito»: reproducido en el frente de prueba. Con todo el frente salen 3 grupos; pidiéndolo disciplina por
  disciplina sale «ninguno» en las tres, porque solo compara los nombres dentro del filtro. Es la causa probable del error de
  Claude. Se arregla comparando siempre contra todos los niveles del frente.
- Borrar, eliminar, modificar, mover: «Preguntar solo lee», sin cifra y sin Claude. «Borra los colores» sigue funcionando.

**4 · Aprender.** Botón «Guardar para la próxima» en la respuesta de Claude, solo para el administrador. La próxima vez el
visor ejecuta las fichas y muestra sus cifras y tablas, sin la redacción de Claude. Vale para la misma frase (sin mirar
mayúsculas, tildes ni signos), no para otras parecidas. No se guarda una respuesta con algo «sin respaldo».

## Al terminar
Repetir las 17 con Claude, con OK del dueño y el costo dicho antes. Las de hoy costaron 0,57 US$; con más contexto, calculo
entre 0,60 y 0,90 US$. Se afina antes de pedir el OK.

Después, no ahora: formato del panel, mismo formato de números, los 13 s de la ficha de lo seleccionado.

# Lo construido (11-dic-2026, en local, sin publicar)

| Qué pidió | Cómo quedó |
|---|---|
| Ojos y memoria | `lib/pantalla.js`. Se lee del visor en cada pregunta: aislado, oculto, pintado (con su color y su ficha), corte y selección con propiedades. Si alguien lo aisló a mano, lo dice. Claude recibe eso y las 3 últimas preguntas con su cifra y sus fichas |
| «Estos», «ellas», «lo seleccionado», «este mismo tipo/nivel» | Filtros de la ficha: `@estos`, `@anterior`, `@seleccion`, `@aislado`, `@oculto`, `@pintado:rojo`, y `mismo` (tipo, nivel…) |
| Manos | `lib/manos.js`: seleccionar, acercar, corte por nivel, varios colores con leyenda, volver a la vista anterior. Varias acciones por respuesta, en orden. Lo que se dice («286 seleccionados en el visor») se lee del visor después de hacerlo |
| Comprobación | `lib/comprobar.js`: cada cifra y cada «no hay», «ningún», «todos» contra los resultados. Lo que no cuadra vuelve a Claude UNA vez (acción `corregir`, mismos topes); si sigue igual, «sin respaldo» en el texto y el motivo debajo |
| Calculadora | `lib/calcular.js`: diferencia, porcentaje, razón y suma sobre pasos con nombre o una celda de su tabla. Nunca sobre números sueltos. Se ve en «Cómo lo calculé» |
| «Preguntar solo lee» | Borrar, eliminar, mover, modificar…: sin cifra, sin Claude y sin tocar el visor. «Borra los colores» sigue siendo de la vista |
| Niveles mal escritos | Se compara siempre con todos los niveles del frente, aunque se pregunte por una disciplina |
| Aprender | Botón «Guardar para la próxima» en la respuesta de Claude (solo el administrador; no sale si algo quedó sin respaldo). Se guardan las fichas que sostienen la respuesta; el servidor rechaza una cifra o una lista de elementos |

**Cambio de significado:** «elementos repetidos» a secas es ahora «en dos modelos», como ya lo era en «sin repetidos». Para
los repetidos dentro del mismo modelo: «duplicados». La respuesta lo dice.

**Límites:**
- Seleccionar: hasta 20.000 elementos; con más pide aislar o pintar.
- Corte: la altura sale de la geometría (la cota que más se repite entre bases de muros y columnas y caras de arriba de
  losas) y se dice en qué porcentaje coincide.
- Una frase aprendida vale para la misma frase, no para otras parecidas, y sale sin la redacción de Claude.

## Pruebas (sin una sola llamada pagada)

`npm run bancos:preguntar` corre los 12 bancos, y GitHub lo hará en cada cambio (unos 3 min más): **12/12**. Nuevos:
- `preguntar.diecisiete`: las 17 del dueño, 45/45 con el frente de prueba. Con la copia del inventario, además, sus cifras
  reales (`PREGUNTAR_INVENTARIO`, por defecto `D:/preguntar-banco/CS_SECHURA.json.gz`, fuera de git).
- `preguntar.manos`: 60/60, leyendo el estado del visor después de cada orden.
- `preguntar.comprobar`: 53/53, calculadora, comprobación, corrección y aprender.
- `probar-preguntar.html`: el panel real con un visor de mentira y Claude simulado, recorrido entero en el navegador.

pytest de Preguntar: 100/100.

## Con CS_SECHURA (11-dic, sesión del dueño, solo lectura)

La copia del inventario se leyó una vez y está en `D:/preguntar-banco/CS_SECHURA.json.gz` (4,8 MB, 29 columnas). **Las 17 con
sus cifras reales: 119/119.** El panel nuevo se montó en la pestaña del dueño, sobre el visor publicado con los 61 modelos, con
el servidor simulado: nada se escribió y Claude no se llamó. Estado leído del visor:

| Orden | En el visor |
|---|---|
| aísla las columnas del cuarto nivel → selecciónalas → acércate a ellas | 286 aisladas, 286 seleccionadas, la cámara sobre ellas |
| haz un corte en el segundo nivel | un plano más, a 1,20 m sobre el piso (4,34 m); se ve la planta. Los que había siguen |
| pinta de rojo las columnas repetidas y de amarillo las vigas sin partida | 1.696 rojos y 1.613 amarillos |
| oculta los muros → ¿qué estoy viendo? | 53.148 ocultos; «quedan 230.941 en 61 modelos» |
| aísla los muros del segundo nivel → de lo aislado, ¿cuántos no tienen partida? | 13.332; 16 |
| clic en un muro → ¿cuántos de este mismo tipo hay? | 908, en 6 niveles |
| borra los muros que no tienen marca | «Preguntar solo lee»; nada cambió |

Salieron y se corrigieron tres cosas:
- «¿Qué tipos de puertas hay…?» no se entendía porque el frente tiene una columna «TIPO DE PUERTA»; en producción esa
  pregunta va a Claude y cuesta. Ahora la responde la gramática (83 tipos, 774 puertas).
- Los «2 planos de corte» del visor están en el infinito y no cortan nada: ya no se mencionan.
- La altura del nivel se calculaba con los primeros 1.500 elementos, de uno o dos modelos; ahora, repartidos por todos.

**Límite del corte:** los edificios de CS_SECHURA tienen pisos a distinta cota (segundo nivel: 2,3, 3,4 y 4,3 m). El corte va a
la más repetida y avisa del porcentaje que coincide.

## Las 17 con Claude de verdad (11-dic, en producción con `f6d6086c`)

**0,57 US$** en total (techo autorizado: 0,90; la primera ronda costó 0,57). Opus 5.5, effort medium. Las cifras de Claude se
volvieron a calcular con la copia del inventario, y las órdenes, leyendo el visor.

| N.º | Quién | Antes | Ahora | US$ · tiempo |
|---|---|---|---|---|
| 1 ¿Qué está mal en estructuras? | Claude | bien | bien: 2.735, 130, 1.689 y 7.293 | 0,12 · 30 s |
| 2 Primer contra segundo nivel | Claude | sin porcentaje | 5.870,5 y 1.440,6 m³, **307,5 % más**; solo contó los modelos ST, y lo dice (con todos, 5.893,2) | 0,08 · 24 s |
| 3 Tipos de puertas | visor | Claude, 0,03 | 83 tipos, 774 puertas | 0 · 1 s |
| 4 ¿4.233,6 m³ es confiable? | Claude | bien | bien: 2.945,2 sin repetidos, 43,7 % de más | 0,09 · 22 s |
| 5 Encofrados del segundo nivel | Claude | bien | 0 en el segundo; encontró 5 en el primero (cierto) | 0,06 · 25 s |
| 6 Aísla y pinta según el problema | Claude | no pintó | 62.883 aislados y 4 colores con leyenda | 0,10 · 29 s |
| 7 ¿Qué disciplina está peor? | Claude | «ningún nivel mal escrito»: falso | **falla otra vez**, corregido en local (abajo) | 0,08 · 23 s |
| 8–13 Aislar, seleccionar, acercar, ocultar, cortar, pintar | visor | 3 fallaban | las 6 bien | 0 · ≤ 1,3 s |
| 14 Lo seleccionado | visor | 12,9 s | bien | 0 · < 1 s |
| 15 Del mismo tipo, por nivel | visor | no lo veía | 672 en 5 niveles | 0 · < 1 s |
| 16 Columnas de acero | Claude | bien | 1.531 aisladas | 0,04 · 15 s |
| 17 ¿Qué estoy viendo? | visor | no lo veía | lo aislado, lo pintado y el corte | 0 · < 1 s |

**La 7.** El «ninguno» lo provocó la ficha, no Claude: los niveles mal escritos, pedidos en porcentaje, daban «0 %» porque esa
revisión no pasaba qué elementos son. La comprobación lo dio por bueno, porque una consulta decía cero. Corregido, y en el
banco con la ficha que pidió Claude:
- da 181 elementos (173 en TP, 8 en PL), y el «ninguno» vuelve a Claude;
- pocos ya no se escribe «0 %», sino «< 0.1 %»;
- `agrupar: "disciplina"`, sin lista, se acepta: rechazarlo le costó una vuelta.

## Lo aplazado (11-dic, hecho en local; solo visor)

- **Formato del panel** (`lib/preguntar/formato.js`): lo que escribe Claude se enseña con negrita, listas y tablas, sin `**`
  ni `|` ni emojis. Cada `[paso]` es un número pequeño, el mismo que en «Cómo lo calculé»; al pasar por encima, su cifra.
- **Mismo formato de números:** el de las fichas y la Planilla (1,234.5), también en costos y segundos. Un número sin
  separador no se toca (puede ser un año o un id de Revit), y si «1.234» no se sabe qué es, se deja.
- **Los 13 s de lo seleccionado:** ya no ocurren. En producción, la primera vez por modelo tarda 1,0–1,9 s (4 modelos de 8.897
  a 41.944 elementos, leídos del servidor) y después menos de 1 s. No hizo falta cambiar nada.

## Falta
1. Publicar esto y la corrección de la 7 en un solo despliegue del visor.
2. Repetir la 7 con Claude (hasta 0,10 US$).
