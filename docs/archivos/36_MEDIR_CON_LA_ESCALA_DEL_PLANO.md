# 36 · Medir con la escala que ya trae el plano

29-dic-2026 · solo portal, sin migración ni servidor. Es la primera parte de la fase 1 del informe 34.

## 1 · Qué cambia para quien mide

1. Al elegir **Medir** (o Área), el lector lee la escala que AutoCAD y Civil 3D dejan en el PDF y dibuja un recuadro sobre cada
   dibujo de la lámina con la suya: 1:2,500 la planta, 1:50 las secciones. Ya no hay que fijarla con dos puntos.
2. Cada medida usa la escala del dibujo donde se empieza. Si se intenta terminar en otro con otra escala, avisa y no la guarda.
3. En los perfiles se indica cuántas veces están ampliadas las **alturas** (H 1:500 y V 1:50 = ×10).
4. **Cada medida guarda su escala.** Cambiar después la de la hoja ya no cambia lo medido, y el total suma cada una con la suya.
5. Si el plano no trae escala, o no convence, se fija a mano como siempre («Fijar a mano»). Si el servidor la rechaza, ahora lo
   dice y no se usa; antes parecía fijada.

La barra pide comprobarla con una cota: el PDF no dice si el dibujo está en metros o en milímetros, y eso se deduce.

## 2 · Lo que se midió

| Comprobación | Resultado |
|---|---|
| Hojas reales de AutoCAD con ventanas (Descargas, sin repetir) | 366; 203 con dos o más escalas |
| Con la escala escrita en la lámina (308) | coincide al menos una en 270 (88 %); la del dibujo mayor, en 241 (78 %) |
| Medir con el ratón en el lector: 000800 (tres escalas), una ampliada de A3 a A1, una girada 270° y un informe sin escala | 49 de 49; diferencia con el valor calculado, menos de 1,2 % (es el píxel del clic) |
| Contra una cota del plano 000800, sección 1/50 | la de 0,30 m sale 0,301 m |
| En la aplicación, con `…-GE-004129` | 1:200 al instante, igual que el rótulo; no se guardó nada |
| Lo demás | 49 bancos, 17 comprobaciones de marcas, texto y escala a mano, y la compilación, bien |

Donde no coincide lo escrito suele ser otro tamaño de papel, un rótulo sin actualizar o un «sin escala». Por eso se muestra y se
pide comprobar; no se da por buena en silencio.

## 3 · Tres cosas que no se ven en la norma

- **Manda el dibujo más pequeño, no el último.** La norma del PDF dice «la última ventana». En la 000800 la planta 1:2500 va la
  última y rodea a las secciones 1/50: siguiendo la norma, una sección se medía 50 veces más grande. Pasa en 15 de las 203 hojas
  con varias escalas.
- **Hojas ampliadas.** La primera ventana es el papel y dice cuánto se amplió al imprimir. Un plano A3 impreso en A1 dice 1:500 y
  en esa hoja son 1:244; se muestran las dos y se mide con la buena.
- **Modo desarrollo:** el navegador guarda `pdf.worker.mjs` un año. Tras tocar `vite-fotos-del-pdf.js` hay que recargar sin caché
  o no contesta y a los 8 s pide la escala a mano. En la versión publicada el nombre cambia y no ocurre.

## 4 · Dónde está

`src/utils/escalasDelPlano.js` (el cálculo) · `src/utils/ventanasDelPdf.js` y `vite-fotos-del-pdf.js` (leerla del PDF) ·
`src/hooks/useEscalasDelPlano.js` · `src/components/EscalaDelPlano.jsx` (recuadros y barra) · `PdfToolsOverlay.jsx`,
`PDFViewer.jsx` · `pruebas/escalasDelPlano.prueba.mjs`. La medida la guarda en `style.escala`; no hizo falta tocar la base.

## 5 · Lo que falta de la fase 1 (necesita servidor y una migración)

- La escala fijada **a mano** sigue siendo una por hoja, sin versión: al subir una versión nueva se hereda la de la anterior.
- La puede cambiar cualquiera de la obra y no queda quién ni cuándo. Propuesta: solo quien puede marcar en esa carpeta, con nombre
  y fecha. **Lo decide el propietario.**
- Las medidas hechas antes de esto no llevan escala propia: siguen con la de la hoja.
- Un dibujo en perspectiva (isométrico) trae escala, pero no se puede medir en él; el lector no lo distingue.
