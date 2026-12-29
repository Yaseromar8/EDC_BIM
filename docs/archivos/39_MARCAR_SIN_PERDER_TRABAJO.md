# 39 · Marcar sin perder trabajo (29-dic-2026)

Lote pedido por el propietario («Si» a «¿Empiezo con los cinco fallos en tu laptop?»). Son los defectos M9, S3, S4, S7, S8 y S9 del
[informe 34](34_INVESTIGACION_LECTOR_PDF_PROFESIONAL.md). **Solo portal.** El servidor no cambia y no hay migración.

## Qué cambia

| Antes | Ahora |
|---|---|
| Una marca soltada encima de su propio menú no se guardaba y seguía pegada al ratón | Se guarda donde se suelte. El menú se esconde mientras se arrastra |
| Un texto a medio escribir se borraba al pulsar fuera de la hoja, y dentro se cambiaba de sitio | Pulsar en otro sitio lo guarda, como Intro. Escape lo deja. Cambiar de ventana no lo cierra |
| Una marca que no llegaba al servidor se perdía al recargar, y no se podía elegir | Queda apuntada en el equipo, se ve más tenue y un aviso ámbar lo dice. Se envía sola y sobrevive a recargar |
| No había deshacer | Ctrl+Z deshace y Ctrl+Y (o Ctrl+Mayús+Z) rehace: dibujar, mover, cambiar color, grosor o texto, y suprimir |
| En una nube o medida a medias, un clic malo obligaba a empezar | Retroceso o Ctrl+Z quitan el último punto |
| Una flecha, una distancia o un trazo solo se elegía acertando en la línea | Se elige a 7 px a cada lado, a cualquier zoom |

## Reglas que conviene saber

- **Suprimir.** El servidor borra de verdad, y al deshacer nace otra marca igual. Por eso solo se puede deshacer si la marca no tenía nada
  más. Si está publicada o tiene comentarios, referencias o fotos, Supr ahora pregunta antes. Un sello de otro día también, porque al
  volver diría la fecha de hoy.
- **Sin conexión.** Se reintenta a los 5, 15, 30 y luego cada 60 segundos mientras haya un plano abierto, y al volver la red. Antes de reenviar
  se mira si ya había llegado, para no duplicarla. Lo pendiente es de cada persona: en un equipo compartido no se envía con otra sesión.
- **Rechazada.** Si el servidor dice que no (por ejemplo, sin permiso), se ve el motivo y no se insiste sola.
- **Deshacer** vale para la sesión y el documento abierto. No deshace incidencias, comentarios, publicaciones ni la escala fijada a mano.

## Límites

- Lo pendiente vive en el navegador de ese equipo: si se borran sus datos, se pierde.
- Mover o cambiar una marca ya guardada, sin conexión, no queda en espera: vuelve a como estaba y se avisa. Como antes.
- Con el mismo plano abierto en dos pestañas, una marca pendiente enviada por una deja de verse en la otra hasta reabrir el plano.

## Dónde está

`src/utils/marcasPendientes.js` y `src/hooks/useMarcasSinGuardar.js` (lo pendiente), `src/utils/historialDeMarcas.js` (deshacer),
`src/components/MarcasSinGuardar.jsx` (aviso y menú), `src/components/PdfToolsOverlay.jsx` (todo conectado).

## Comprobado

- Banco `pruebas/marcasSinPerder.prueba.mjs`: 49/49. Los 53 bancos del portal pasan. El portal compila.
- En Chrome sin ventana, con ratón y teclado y un servidor simulado con memoria: 38/38. Red caída, 503, respuesta perdida, 403, recarga,
  Ctrl+Z mientras la marca viaja, y borrado rechazado.
- Lo anterior sigue igual: medir 49/49, barras 8/8, marcas 6, escala 5, texto 6, vista 2, cambio 4, copia con marcas 7.
- **Fallo encontrado y corregido durante las pruebas:** rehacer un movimiento no funcionaba.
- **No comprobado:** con el servidor real ni con su sesión. No se probó en su Chrome a propósito: el servidor de desarrollo escribe en
  PRODUCCIÓN y una marca de prueba pendiente se habría enviado después a un plano real.
