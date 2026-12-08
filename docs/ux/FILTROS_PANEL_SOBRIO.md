# Panel Filtros: por qué se ve tosco y cómo dejarlo sobrio (8-dic-2026)

El dueño: «lo nuestro lo veo tosco, el de Tandem se ve profesional». Medido en su Chrome, lado a lado:
- nuestro panel en producción (CS_SECHURA);
- el de Tandem (HOSPITAL).

Imagen: [FILTROS_ANTES_PROPUESTA_TANDEM.png](FILTROS_ANTES_PROPUESTA_TANDEM.png). Muestra hoy, la propuesta aplicada solo en memoria en su pestaña, y Tandem.

## 1 · Lo medido

| | Nuestro (hoy) | Tandem |
|---|---|---|
| Alto de fila | 28–29 px | 28 px |
| Casilla marcada | **cuadro relleno gris oscuro** (`#72706b`) con visto blanco, en todas las filas | **solo contorno fino** (1,3 px gris) con visto; relleno de color solo donde hay una elección activa (Sources) |
| Tamaños de letra en una fila | 4 distintos: nombre 14 px/500, título de grupo 14/600, recuento de grupo 13, cifras 12 | 2: nombre 12–14, cifras 12; título de grupo 12 negrita |
| Cifras | sin alinear (`font-variant-numeric` normal); el «1», «7/8» flota entre nombre y cifra | columna derecha limpia |
| Separación de grupos | raya + fondo al pasar por la cabecera | aire (unos 20 px) y una raya fina bajo la cabecera |
| Iconos de la cabecera de grupo | siempre al 80 % | siempre visibles, finos |
| «Mostrar más» | a la izquierda, «Mostrar más (5 de 65)» | a la derecha, «more ⌄» discreto |
| Sangría de las filas | 36 px | alineadas con la casilla de la cabecera |

**Lo que hace «tosco» al nuestro, por orden de peso:**
1. La columna de cuadros oscuros rellenos: con 15–20 filas marcadas, el ojo ve una barra gris.
2. Demasiados tamaños y pesos de letra.
3. Cifras sin alinear.

La estructura (filas, iconos, alto) ya es la de Tandem. **No hay que cambiar la estructura ni las funciones.**

## 2 · Propuesta (solo aspecto; misma estructura, textos y funciones)

Todo en el bloque `<style>` de `frontend-react/src/components/TandemFilterPanel.jsx`. Ningún cambio de lógica. Paleta D-24.

1. **Casilla marcada «normal»** (`.checked` sin `.active`): fondo blanco, borde 1,25 px `#b0aea5`, visto `#52524d`, 16 px.
   - La elección activa (`.checked.active`, azul `#507294`) se queda como está: así el azul vuelve a significar «aquí hay un filtro puesto».
2. **Letra:** nombre 13 px/400; título de grupo 13 px/600; recuentos 12 px `#72706b`. Es la escala 14/13/12 de `docs/ux/ESCALA_DE_LETRA.md`.
3. **Cifras** con `font-variant-numeric: tabular-nums`, alineadas a la derecha.
4. **Grupos separados por aire** (10 px), sin raya ni fondo al pasar por la cabecera.
5. **Iconos de la cabecera** al 55 %, enteros al pasar.
6. **Filas a 26 px y sangría 12 px**; círculo de color 12 px con contorno.
7. **«Mostrar más»** a la derecha, 12 px gris.

Probado en memoria en su pestaña de producción (se quita al recargar).

**v2 (el dueño: «lo veo igual que el de hoy»).** La v1 era demasiado tímida. La v2 añade:
- raya fina bajo cada cabecera de grupo y 14 px de aire entre grupos;
- casilla de 15 px, contorno fino;
- texto `#30302e` a 13 px;
- cifras en columna fija de 52 px, gris claro;
- se quita el «▸» de las especialidades (la fila entera ya despliega);
- iconos de línea fina en la cabecera (gota de color, chevron) en lugar del triángulo relleno y la paleta borrosa;
- círculo de color en contorno.

Es la imagen del centro.

## 3 · Lo que queda fuera (decide el dueño)

- **Separador de miles:** Sources usa `35,205` y las propiedades `12060`. Unificar es un cambio de código pequeño (`toLocaleString`), no de estilo.
- **El «▸» de cada especialidad en Sources** y el recuento «7/8» pegado al nombre: se pueden aligerar más, pero tocan el JSX.
- **El tema oscuro de Tandem no se copia:** la identidad aprobada (D-24) es clara.

## 4 · Cuidado al aplicarlo

`TandemFilterPanel.jsx` ya tiene cambios locales sin commitear: los colores del tema claro, en el mismo bloque `<style>` (AI_WORKSTATE).
- El cambio va en ese bloque y se commitea junto o con índice temporal, según decida el dueño.
- Nada se publica sin su visto bueno.
