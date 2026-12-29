# Lector de PDF: fluidez con planos y documentos pesados (24-dic-2026)

Encargo del propietario: «primero para pc. y me interesa más la fluidez de lectura de los pdf, planos, documentos pesados,
o sea mejorar todas las funcionalidades que tenemos y buscar sus huecos y arreglar».

**Estado: en local, sin commit.** Solo portal (`frontend-docs`): sin migración, sin backend y sin dependencias nuevas.

## 1 · Qué cambia para quien lo usa

| Antes | Ahora |
|---|---|
| En un informe, una página cada vez | Páginas seguidas: la rueda baja; con Ctrl, zoom. Hay un botón en el mando para quitarlo |
| Volver a una página la dibujaba otra vez | Sale en el acto |
| La página siguiente empezaba a prepararse al pedirla | Se prepara sola mientras se mira la actual |
| Buscar no enseñaba nada hasta leer todo el PDF | El primer resultado sale enseguida y siguen llegando; marca solo la palabra, no el renglón |
| No se podía copiar texto ni usar los enlaces del PDF | Se selecciona y se copia (documentos); los enlaces funcionan (documentos y planos) |
| Un plano de 162 MB congelaba la pantalla y no terminaba | Termina, sin congelarla |
| Pasar a una lámina pesada: hoja en blanco sin aviso | Una línea fina arriba dice que se está dibujando |
| El índice solo marcaba la página exacta y no la seguía | Marca el apartado en el que se está y se desplaza con la lectura |
| Al medir con zoom, el cuadro de la distancia salía en la esquina de la hoja, fuera de la vista, y movía el plano | Sale en el marco del lector; el plano no se mueve |
| En una hoja pequeña, el aviso de la escala la tapaba y se tragaba los clics | Va en el marco |
| El menú de una marca se quedaba en pantalla al pasar a otra página | Solo aparece en su página |
| Hojas de distinto tamaño: la segunda desbordaba la pantalla | Cada una se ajusta |

**En los planos la rueda sigue siendo zoom**, como hasta ahora. El botón «Lectura seguida» también funciona en ellos, y se
recuerda lo elegido por tipo de documento.

## 2 · Medidas

PDF reales de la obra, servidos desde la propia laptop: **sin la espera de internet**. Lector publicado contra el nuevo, de
uno en uno. Tres veces cada dato, salvo donde se indica.

| Qué | Antes | Ahora |
|---|---|---|
| Informe escaneado, 338 MB: abrir | 4,4–4,8 s | 1,1–1,2 s |
| Informe escaneado: pasar 10 páginas seguidas | 8,4–9,0 s (una de tres no llegó) | en el acto |
| Juego de láminas, 288 MB: abrir | 2,0–2,3 s | 1,9–2,5 s (igual) |
| Juego de láminas: 6 láminas sin parar | 27–28 s | 15–18 s |
| Plano del canal: volver a la página anterior | 0,05–0,5 s | en el acto |
| Plano del canal: nitidez al acercar, con calma | 0,46–0,53 s (2 veces) | 0,25–0,30 s (2 páginas) |
| Buscar en 828 páginas: primer resultado | 10,9 s (1 vez) | 0,2 s |
| Buscar en 828 páginas: todos | 10,9 s (1 vez) | 4,9–5,7 s |
| Plano de 162 MB | no termina en 220 s; congela 25 s | 24–37 s; peor parón, 0,4 s |
| Ortofoto de 210 MB, hoja entera (1 vez) | 104 s | 68 s |
| Hoja con 81 fotos con máscara | 2,5 s | 1,2 s |
| Hoja con fotos con perfil de color | 2,3–2,9 s | 0,7–0,9 s |

Bajar por un informe con la rueda (unos 1.600 px por segundo): sin huecos en blanco, y sin ningún fotograma de más de 50 ms en
los dos informes de texto. En el escaneado, 12 de 1.382.

**Donde no se gana.** Pasar páginas del plano del canal todo lo rápido que se puede, y acercar justo después, tarda parecido:
con la laptop libre, 4,5–5,6 s las seis páginas contra 6,3–8,4 s; con ella cargada, 9,4–11,2 s contra 10,0–10,3 s. Se gana cuando
se mira cada página un momento, porque la siguiente se prepara mientras tanto.

## 3 · Causas encontradas

1. **Trazos enormes.** Un plano de CAD junta miles de figuras de sombreado en un trazo. En Chrome cada `closePath` recorre el
   camino entero, así que el coste crece con el cuadrado: 32.000 figuras, 14,6 s. En el plano de 162 MB eran 83 de los 95 s.
   Ahora se arma por tandas (`utils/trazosLargos.js`), y cada trazo se arma cuando le toca dibujarse.
2. **El vigilante de la primera tinta** leía el lienzo en cada fotograma y no paraba si no encontraba nada. En una lámina densa
   el dibujado pasaba de 9,8 a 25,9 s.
3. **Fotos descomprimidas en JavaScript.** Ahora las descomprime Chrome (versión 140 o posterior). pdf.js ya sabe pedírselo,
   salvo cuando la foto lleva máscara de transparencia o perfil de color. Son 7.060 fotos en 117 de los 651 PDF grandes de la
   carpeta de pruebas, y entre ellas las ortofotos de AutoCAD. Para esas hace falta un enganche dentro de pdf.js.
4. **Todo competía a la vez**: miniaturas, vecinas, búsqueda y la hoja que se mira. Ahora hay un taller por documento
   (`utils/tallerDeHojas.js`) que hace una cosa cada vez y cede el paso a lo que se está mirando.
5. **El zoom redibujaba la hoja entera antes del detalle.** Ahora primero lo que se ve, en las hojas densas.

## 4 · Fidelidad del dibujo

La velocidad no puede cambiar un plano. Dos defectos míos salieron al comparar, y están corregidos:

- **Lienzo por tarjeta gráfica.** Al quitar la lectura continua, Chrome pasó a dibujar con la gráfica: se perdían los guiones
  de una línea sobre otra y los números pequeños salían empastados (1,6 % de los píxeles del canal). Se fija el dibujado por
  procesador, como el visor oficial de pdf.js (`pincel` en `tallerDeHojas.js`).
- **Fotos con perfil de color propio** (cámaras, iPhone). Chrome lo aplica y un PDF no debe: cambiaban los colores. Se le
  entrega la foto sin él (`utils/fotosDelPdf.js`).

Comprobado, lector publicado contra el nuevo:

- Página 1 del canal: 0,002 % de píxeles con diferencia visible, lo mismo que varía el publicado consigo mismo.
- Fotos RGB, con perfil AdobeRGB, en gris y CMYK: iguales (diferencia máxima, 3 de 255). Hojas reales con máscara o con perfil:
  como mucho, 0,016 % de píxeles con más de 8 de diferencia y ninguno con más de 32.
- Trazos largos del plano de 162 MB: 47 de 47 idénticos, píxel a píxel. Son una muestra de los 1.175 y recortados a 14.000
  números, porque pdf.js solo no termina con ellos enteros. Por eso **no hay imagen de «antes» de ese plano**.
- Lámina 3 del sustento: 1,1 % distinta. pdf.js sin nada nuestro la dibuja como el lector nuevo (0,007 %), y contra MuPDF el
  error medio baja de 12,25 a 11,89. La que se apartaba era la publicada.

## 5 · Dónde está cada cosa

| Fichero | Qué hace |
|---|---|
| `utils/tallerDeHojas.js` | Cola de trabajo por documento, hojas guardadas (48 MP) y contenidos (700 MB) |
| `utils/trazosLargos.js` | Trazos enormes por tandas |
| `utils/trabajadorPdf.js`, `fotosDelPdf.js` | El trabajador de pdf.js, con las fotos descomprimidas por Chrome. Pesa 1,2 MB y no 2,2 |
| `vite-fotos-del-pdf.js` (raíz del portal) | Pone el enganche en pdf.js al compilar, sin tocar `node_modules` |
| `utils/buscarEnPdf.js` | Búsqueda progresiva, desde la página que se mira |
| `utils/lecturaSeguida.js`, `hooks/useLecturaSeguida.js` | Páginas seguidas |
| `components/HojasDelDocumento.jsx`, `CapaDeVecina.jsx` | Páginas de alrededor, con sus marcas y lo encontrado |
| `components/CapaDeTexto.jsx` | Texto seleccionable y enlaces |
| `utils/indiceDelPdf.js` | Dónde se está en el índice |

**Marcar en lectura seguida.** La página bajo el ratón pasa a ser la actual sin mover la vista, así que se marca a la primera.
Con un dibujo, una medida o un comentario a medias, la rueda no cambia de página actual y no se pierde.

**Se apoya en partes internas de pdf.js 5.6.** Si una versión nueva las cambia, el lector trabaja sin esas mejoras, más lento
pero igual. `pruebas/trazosLargos.prueba.mjs` y `fotosDelPdf.prueba.mjs` fallan en ese caso, para enterarse al actualizar.

**El sitio de lectura no se pierde.** Al cambiar la ventana, o al aparecer la barra lateral, se sigue en el mismo renglón. Antes de
corregirlo, en un equipo cargado la vista volvía sola arriba si se empezaba a bajar nada más abrir. Tampoco cambia el zoom al
pasar por una hoja más ancha.

## 6 · Lo que queda

- **Pasar láminas muy deprisa** en un juego de planos pesado: si se pasa antes de que esté lista la siguiente, hay que
  esperarla. Interpretar cada lámina cuesta varios segundos y es de pdf.js; solo se evita con mosaicos por página en el servidor.
- **Plano de 162 MB** (medio minuto) y **ortofoto de 210 MB** (más de un minuto) hasta el dibujo completo. En producción, mientras
  tanto se ve su vista previa. En la ortofoto, lo que queda es sobre todo descomprimir su máscara de transparencia.
- **Con internet de por medio** no se ha medido: hace falta una sesión con los archivos en el servidor.
- **Imán al medir**, que ACC tiene en láminas vectoriales.
- **Tableta y celular**: para después, por decisión del propietario.

Corrección a `LECTOR_PDF_LO_QUE_FALTA_FRENTE_A_ACC_24-dic-2026.md`: su punto 6 (recorrido de varios tramos) **sí existe**. «Medir»
acepta varios puntos y termina con doble clic.
