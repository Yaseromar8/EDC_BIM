# 84 · Panel de Modelos agrupado por especialidad (2-dic-2026)

**Pedido del dueño:** el hospital de Sechura son 68 RVT propios en 16 especialidades; en una lista plana el panel de
Modelos «se llenaría». Aprobado con «ve lo de agrupar por especialidad» (ya hay 3 especialidades en ALEPHIA Docs).

## Qué hace

- **Un grupo por especialidad**, leída del nombre ISO 19650 de la obra (`100017-CNSG001-131-ZZ-MD-ST-100010` → ST,
  sexto campo de 2–3 letras). Lo que no sigue esa forma (DWG, otra nomenclatura) va a «Otros». Nunca se adivina por
  palabras sueltas.
- **Rótulo**: «ST · Estructuras» con los nombres de las carpetas de ACC (TP, AR, LS, ST, ME, EE, VT); el resto, solo
  el código, sin inventarle nombre. Orden: el de las carpetas de la obra, luego alfabético, «Otros» al final.
- **Cada grupo** muestra cuántos modelos tiene (o «3/10» si no todos están cargados) y avisos: extrayendo, extracción
  fallida, versiones nuevas. Plegado por defecto; lo que cada persona abre se recuerda por frente en su equipo.
- **Casilla del grupo**: carga o descarga sus modelos de una vez (una sola recarga del inventario; nunca deja el visor
  sin modelos). **Ojo del grupo**: oculta o muestra los cargados.
- **Buscador** (a partir de 6 modelos): por nombre, sin tildes ni mayúsculas; abre los grupos con coincidencias.
- **Desde dos modelos** (pedido del dueño, 2-dic: «a partir de dos»), también si todos son de una especialidad: los
  10 RVT de estructuras de Sechura son un grupo «ST · Estructuras (10)». Con un solo modelo, o si todos caen en
  «Otros», la lista de siempre.
- Dentro de un grupo, cada modelo es la fila de siempre (menú ⋯, ojo, versión, láminas).

## Código

`frontend-react/src/lib/gruposDeModelos.js` (puro), `components/SourceFilesPanel.jsx` (+ `.css`),
`lib/conjuntosDeModelos.js · alternarVarios` y `lib/useConjuntosDeModelos.js · alternarGrupo`.

## Pruebas

- `pruebas/gruposDeModelos.prueba.mjs`: 29/29 (nombres reales de Sechura y Talara, orden, búsqueda, cargar/descargar un
  grupo, nunca visor vacío, grupos abiertos por frente).
- Visor local, frente Drenaje (4 modelos; mínimo bajado a 2 solo para la prueba y devuelto a 6): grupos «ST ·
  Estructuras» (1), «HD» (2, «2 nuevas»), «Otros» (1); la casilla de HD pasó de «4 de 4» a «2 de 4 cargados» y el
  grupo a «0/2», y volvió.

## Estilo Tandem (2-dic-2026)

Pedido del dueño con 3 y luego 10 RVT en producción: «muy feo… con 3 modelos ya ocupa un espacio de filas grande»; la
referencia es el panel Source Files de Tandem.

- **Una línea por modelo** (32 px): casilla de cargado, nombre, versión y ★ 👁 ⋯ siempre a la vista.
- **Nombre recortado por el medio**: el final que distingue (`ST-100010`, la especialidad y el número) se ve siempre; el
  comienzo común se acorta con «…» o desaparece si no cabe; entero al pasar el ratón.
- **Nada de texto debajo de cada fila**: mientras extrae, el porcentaje a la derecha y una línea fina de 2 px debajo (el
  texto de Autodesk al pasar el ratón); al terminar, el resultado va al detalle (desplegar); un **fallo** deja un ⚠ junto
  al nombre, porque un modelo sin inventario bloquea el frente.
- **Cabecera**: «MODELOS 10», con un indicador pequeño mientras extrae; «3 de 3 cargados» solo cuando no están todos.
