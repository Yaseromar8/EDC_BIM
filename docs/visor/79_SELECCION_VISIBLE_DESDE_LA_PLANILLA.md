# 79 · Lo elegido en la Planilla se ve aunque esté tapado

30-nov-2026 · en local, sin commit · pedido del propietario: «cuando selecciono una fila, en el modelo no se selecciona
o muestra. Sí me lleva al lugar pero no sé cuál es».

## 1 · Lo medido (producción, hospital, Chrome del propietario)

Al elegir una fila de la Planilla el visor **sí** selecciona la pieza (`getAggregateSelection`: 1 elemento) y lleva la
cámara a ella (queda en el centro de la pantalla, a 3 m). Pero la pieza estaba **tapada**: una válvula de
19 × 9 × 10 cm detrás de «MAT//CONCRETO 280 KG/CM2» (`hitTest` en su centro devuelve la losa, no la válvula). El azul
de la selección del visor no atraviesa lo que tiene delante.

Dos detalles más, medidos en local:
- la fila es una **parte** de una familia (el «Brass» de un lavamopas, `dbId 19`) y el visor, con su modo de selección,
  marca la **familia entera** (`dbId 17`);
- con SVF2, la geometría —y hasta la lista de fragmentos de la pieza— llega cuando la cámara se acerca: al elegir la
  fila se conocían 2 fragmentos; al llegar la cámara, 17.

## 2 · Lo hecho

`lib/seleccionVisible.js`: como en Navisworks y Tandem, lo seleccionado se dibuja además en una **capa superpuesta del
visor sin prueba de profundidad** (azul translúcido, el color de selección del visor): se ve a través de muros y losas.
- Se dibuja lo que el visor tiene seleccionado (la familia), no la parte que pidió la fila.
- Durante 8 s se rehace cada vez que aparecen fragmentos nuevos con geometría.
- Se quita al cambiar o vaciar la selección (otra fila, clic en el 3D) o al descargar el modelo.
- No cambia el modelo, la selección, el aislamiento ni los colores de Filtros.

`Viewer.jsx` (hunk propio; el fichero lleva WIP ajeno): en los dos caminos de `viewer-select` que seleccionan (una fila;
varias con Ctrl/Mayús) se llama a `mostrarSeleccion()`. El camino de una partida (aislar) no la usa: ya se aísla.

## 3 · Pruebas

| Prueba | Resultado |
|---|---|
| `pruebas/seleccionVisible.prueba.mjs` (visor de prueba): una malla por fragmento de lo seleccionado, sin profundidad, material registrado, cada malla en su sitio; fragmentos que llegan después; se quita al cambiar, vaciar o descargar; no se redibuja quitada; dispose limpio | 13/13 |
| En el banco 5181 con el hospital: fila «APS_LAVAMOPAS (B-67)» tapada por «Cemento semipulido» | se ve en azul a través del piso (17 mallas); vaciar la selección → 0 mallas; otra fila → se vuelve a dibujar |

## 4 · Encontrado de paso (no tocado, por decidir)

- **Abrir la Planilla con 151.259 piezas deja la pestaña ocupada ~40 s** (el banco no respondía a capturas).
- **Escribir en «Buscar o pegar un valor…» colgó la pestaña más de 3 minutos** al teclear «VLV-S_VALVULA ESFERICA»
  (parece una búsqueda completa por cada letra). Hubo que recargar.
