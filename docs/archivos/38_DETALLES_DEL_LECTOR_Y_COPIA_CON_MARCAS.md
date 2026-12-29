# 38 · Tres detalles del lector y la copia con marcas (29-dic-2026)

Estado: hecho y probado el 29-dic-2026. Solo portal (`frontend-docs`): ni servidor, ni migración.

## 1 · Los tres detalles

| Antes | Ahora |
|---|---|
| Barras de desplazamiento puestas aunque el plano entero estuviera a la vista | Se ven solo cuando hay más hoja que ventana. Se vuelven transparentes, no se quitan: quitarlas cambiaría el ancho y reencuadraría la hoja. En la lectura seguida siguen siempre |
| El aviso de la escala, arriba, tapando el dibujo al medir | Abajo, a la derecha del mando de páginas. Si no cabe a su lado (menos de 1.240 px), una fila por encima |
| El correo de quien subió la versión | Su nombre, si está registrado como miembro de la obra. Si no, el correo. El correo sigue al pasar el ratón |

No se tocó lo que el propietario ya decidió: sin «% de zoom» y con los códigos «Tipo DR · Disciplina GE».

## 2 · La copia con marcas y pie

Defectos S1 y S2 del informe 34: imprimir y descargar daban el PDF sin las marcas y sin decir qué versión era.

Los botones de imprimir y de descargar preguntan ahora qué sale:

- **Con marcas y pie**: lo que se ve en la hoja (nubes, medidas, textos, sellos, fotos, pines y sus rótulos) y, abajo, código,
  versión, estado, fecha y autor de la versión, huella, y quién sacó la copia y cuándo. Si la versión ya no es la vigente, el pie
  empieza por «SUSTITUIDA POR V3: NO USAR».
- **Original**: el PDF tal cual, como siempre. Es el único que conserva la huella registrada.

Con un enlace compartido (invitado) no hay pregunta: sale el original, como antes.

**Cómo.** Todo en el navegador; al servidor no se le pide nada. La capa de marcas pinta cada hoja fuera de la vista
(`src/utils/copiaDelPlano.jsx`), `src/utils/svgAPdf.js` pasa ese dibujo a operadores de PDF y pdf.js lo **añade** al final del
fichero como un sello por hoja, sin rehacer el original. Es dibujo, no foto: nítido a cualquier tamaño y sin apenas peso. pdf.js solo
admite sellos con foto, así que `vite-fotos-del-pdf.js` pone un tercer enganche; si una versión nueva de pdf.js cambia ese trozo,
la compilación avisa, el banco falla y la copia dice que no se pudo hacer. **Nunca sale una copia sin marcas como si las llevara.**

## 3 · Medido

| Prueba | Resultado |
|---|---|
| Copia de un plano A1 | 0,2 s; de 4,30 a 4,32 MB |
| Copia de un informe de 828 hojas (76,8 MB) | 1,2 s; 78,1 MB |
| Pantalla frente a papel (motor PDF de Chrome, modo pantalla y modo impresión) | mismos píxeles cambiados en las 9 hojas miradas |
| Hoja girada 270°, PDF con anotaciones propias, informe con hojas verticales | bien |
| Barras y aviso a 1.536, 1.000 y 700 px | 8/8 |
| Bancos del portal | 51/51 (nuevo: `pruebas/copiaDelPlano.prueba.mjs`, 38 casos) |
| Lo de siempre en Chrome sin ventana | medir 49/49, y marcas, texto, escala, vista, cambio e informe sin fallos |
| Su 004127 en su Chrome (local) | la copia sale en 0,07 s |

Tres pruebas de Chrome (marcas, texto, informe) fallaron una vez con cinco navegadores a la vez; repetidas con menos carga pasan, y la
versión publicada da lo mismo que la nueva en las mismas condiciones.

## 4 · Lo que no hace

- No se ha impreso en papel: se comprobó con el motor PDF de Chrome en modo impresión.
- Salen las marcas que ve quien saca la copia, incluidos sus propios borradores sin publicar.
- Las zonas de sustento de metrados y el sello grande de «Sustituida» no se dibujan en la hoja; lo segundo va en el pie.
- La letra de la copia es Helvetica (la de fábrica de todo lector de PDF), ajustada al ancho de la de pantalla.
- **En `npm run dev`**, tras este cambio hay que recargar una vez sin caché (Ctrl+F5) o la copia falla y lo dice. Publicado no pasa.
