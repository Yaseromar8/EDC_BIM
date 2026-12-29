# Abrir un PDF más rápido: medido con internet y con archivos reales (29-dic-2026)

Pedido del propietario: «me gustaría mejorar más la fluidez y rapidez de abrir un pdf. ¿Cómo es que lo hace ACC?».

**Estado: en local, sin commit.** Solo portal: sin migración y sin backend. Va encima del lector del informe 33.

## 1 · Cómo lo hace ACC

Prepara cada página al subirla: una copia vectorial y un mosaico de imágenes. Al abrir baja primero el mosaico. Medido en los
informes 05, 09 y 14. Nosotros hacemos lo mismo desde el 21-sep (informe 15), **solo con la primera página** y con PDF de hasta
120 MB.

## 2 · Lo medido hoy

Chrome del propietario, su internet, obra PQT8_TALARA, carpeta de paisajismo (láminas A1). Lector local contra los datos de
producción. **Una vez cada caso**, salvo «pasar a la siguiente», que después del cambio son tres.

| Qué | Antes de hoy | Ahora |
|---|---|---|
| 004120 (72 MB) desde la carpeta: se ve entera | 2,0 s | sin cambio |
| 004120: dibujo completo del PDF | 7,6 s | sin cambio |
| 004123 desde la carpeta: se ve entera | no se midió | 1,4 s |
| Pasar a la lámina siguiente: se ve entera | 1,0 s | 0,7 · 0,4 · 0,1 s |
| Volver a la lámina anterior | 0,05 s | sin cambio |
| 004120 desde el **buscador** | ventana negra a los 3 s; dibujado antes de los 30 s | 1,1 s |

- Los 7,6 s pueden ser optimistas: el PDF se había abierto antes con el visor de Chrome y pudo estar en su caché.
- ACC, con esa misma lámina, el 17-sep: 6,7 s hasta poder leerla la primera vez y 2,1 s al reabrirla.

## 3 · Lo que se corrigió

1. **El buscador no usaba nuestro lector.** Abría el PDF con el visor de Chrome, que no enseña nada hasta tener el archivo. Ahora
   usa la vista rápida de Revisiones y Conjuntos (`DocQuickView`).
2. **La vista rápida no decía qué versión abría.** En Revisiones, Conjuntos y adjuntos de incidencias, al abrir una versión
   anterior, la imagen de espera y el mosaico se pedían sin versión, y el servidor da entonces **los de la vigente**. Hasta que
   el PDF se dibujaba se podía ver el plano equivocado bajo la etiqueta correcta. Ahora la versión viaja con el fichero. Se
   encontró leyendo el código; no se reprodujo con un documento real de dos versiones.
3. **El historial de versiones** no enseñaba nada mientras bajaba el PDF. Ahora enseña la imagen de esa versión.
4. **Las dos láminas pegadas se adelantan** en cuanto se ve la actual (`utils/almacenDeMosaicos.js`): manifiesto y hoja entera,
   unos 230 KB cada una. Antes se esperaba a dibujar el PDF actual, 6–7 s.

## 4 · Lo que se decidió no hacer

**Adelantar al pasar el ratón por la lista de la carpeta.** Quitaría casi toda la espera de la primera apertura, pero pedir el
mosaico deja una línea en el registro de accesos (`registro_de_descargas.py`), y se llenaría de planos que nadie abrió.

El registro ya anota de más: el lector firma de antemano hasta ocho láminas vecinas y cada firma cuenta como acceso entregado.
Es anterior a este trabajo. Se arregla en el servidor, separando «adelantado» de «abierto», y entonces sí se podría adelantar
desde la lista.

## 5 · Lo que queda, por orden

1. **Separar «adelantado» de «abierto» en el registro** y adelantar desde la carpeta. Toca backend.
2. **Preparar todas las páginas**, no solo la primera, y los PDF de más de 120 MB. Render (2 GB) no puede con la tanda: la de
   octubre se hizo en la laptop del propietario. Falta saber cuántos PDF de la obra tienen varias láminas: en la carpeta medida
   cada lámina es un PDF, y ahí esto no aporta nada.
3. **Publicar** lo del informe 33 y esto.

## 6 · Las miniaturas de la cinta y de la cuadrícula no salían (servidor)

Aviso del propietario, 29-dic: 45 láminas de hidráulica y ninguna miniatura. Las miniaturas existen; el servidor no las
encontraba. `POST /api/docs/miniaturas/urls` mira en el almacén los objetos que empiezan por el nombre del plano, con un tope de
20. Desde los mosaicos, cada lámina preparada tiene ~148 teselas y van antes por orden alfabético (`__mosaico` < `__thumb`): el
tope se agotaba ahí. Además, en cada visita se volvía a encolar su preparación.

Arreglo: la consulta agrupa las teselas (`delimiter='/'`). Sigue siendo una por documento. Un caso nuevo en
`tests/test_apertura_sin_trabajo_repetido.py`, que falla sin el arreglo. **Desplegado y verificado el 29-dic** (`7d35cbd9`): 45 de
45 miniaturas en la cinta de la carpeta de hidráulica.

## 7 · Comprobado

48 de 48 bancos del portal (nuevo: `pruebas/almacenDeMosaicos.prueba.mjs`; dos casos más en `vistaPrevia`), compilación de
producción bien, eslint con los mismos 4 avisos que ya estaban en `origin/main`.

**Versiones anteriores**, con `…DR-TP-000800` (4 versiones), en su Chrome con datos reales: la V1 pide y enseña los mosaicos y
la vista previa de la V1 desde el lector, desde el historial de la carpeta y desde Revisiones. En Revisiones, ninguna revisión de
la obra tiene hoy un documento que se pueda abrir; se probó la pantalla real cambiando en el navegador la lista de documentos.

**Copia limpia** (`origin/main` más el lector): compila, 45 de 45 bancos, y el lector construido pasa 70 comprobaciones en Chrome
sin ventana con PDF reales, sin errores en la consola. Los PDF dañados, vacíos o con clave enseñan su aviso.

**Visto y no tocado** (ya estaba publicado): la ventana rápida (Revisiones, buscador, conjuntos) no separa las marcas por
versión. Enseña las de todas, y una marca puesta ahí sobre una versión anterior se guarda en la vigente.

Ficheros: `utils/{almacenDeMosaicos,mosaicoRemoto,fuenteDeMosaico,vistaPrevia}.js`, `components/{PDFViewer,DocQuickView,
BusquedaGlobalModule,IssueModule}.jsx`, `components/panels/VersionPanel.jsx`.
