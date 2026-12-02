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
- **Buscador**: por nombre, sin tildes ni mayúsculas; abre los grupos con coincidencias.
- **Frentes pequeños sin cambios**: con menos de 6 modelos, o todos de una especialidad, la lista de siempre.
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
