// ─────────────────────────────────────────────────────────────────────────
// UN SOLO SITIO DONDE SE CONFIGURA pdf.js.
//
// POR QUE EXISTE. La biblioteca trae sus propios recursos --descompresores
// en WebAssembly, tablas de codificacion, tipografias estandar-- pero hay que
// DECIRLE DONDE ESTAN. Nunca se hizo, asi que llevaba desde siempre cayendo
// a sus caminos de reserva. En la consola del dueño se veia:
//
//   JBig2Image#instantiateWasm: Ensure that the `wasmUrl` API parameter is
//   provided.
//   CCITTFaxStream: Falling back to JS CCITTFax decoder.
//
// Eso NO es un aviso cosmetico: significa descomprimir las imagenes del plano
// en JavaScript en vez de en WebAssembly, y ocurre DENTRO del dibujado, que es
// justo donde se van los segundos (se ve en la pila: decodeImage ->
// buildPaintImageXObject, durante el render).
//
// POR QUE EN UN FICHERO APARTE. Se abren PDF desde tres sitios distintos
// (el lector, su precarga y la vista de comparacion) y los tres pasaban sus
// propias opciones. Repartir la configuracion es como se termina con tres
// comportamientos distintos sin que nadie lo note; hoy mismo un ayudante
// duplicado en dos ficheros costo una tarde. Aqui hay UNA fuente.
//
// SI LA RUTA FALLA, pdf.js vuelve solo a su camino de reserva: se comporta
// como hasta ahora, no se rompe nada.
// ─────────────────────────────────────────────────────────────────────────
import * as pdfjsLib from 'pdfjs-dist';
import { acelerarTrazos } from './trazosLargos';
import direccionDelTrabajador from './trabajadorPdf.js?worker&url';

// El suyo, con las fotos sin su perfil de color al descomprimirlas (ver trabajadorPdf.js).
pdfjsLib.GlobalWorkerOptions.workerSrc = direccionDelTrabajador;

// Los recursos se copian al empaquetar (ver vite.config.js). Se descargan solo
// cuando un documento los necesita: no pesan en el arranque.
const BASE = '/pdfjs/';

export const RECURSOS_PDF = {
  // Descompresores JBIG2 / JPEG2000 y perfiles de color, en WebAssembly.
  wasmUrl: `${BASE}wasm/`,
  // Tablas de codificacion: sin esto, el texto de planos con fuentes
  // orientales o codificaciones raras no se extrae ni se puede buscar.
  cMapUrl: `${BASE}cmaps/`,
  cMapPacked: true,
  // Las 14 tipografias estandar del formato. Sin esto se sustituyen por
  // aproximaciones y el membrete puede no medir lo mismo.
  standardFontDataUrl: `${BASE}standard_fonts/`,
};

// LAS FOTOS JPG LAS DESCOMPRIME CHROME, NO JAVASCRIPT (24-dic-2026, docs/archivos/33).
//
// Las laminas con ortofoto o con muchas imagenes gastaban ahi casi todo su tiempo: en el PDF de sustento, la mitad de
// lo que tardaba en salir la hoja (8,1 -> 4,2 s; 3,3 -> 1,6 s), con la misma imagen (menos de un 0,03 % de pixeles
// cambia algo). pdf.js 5 lo trae apagado en Chrome por dos fallos de versiones viejas del navegador (374807001 y
// 378869810); pdf.js 6 ya lo enciende para todos. Aqui, solo en versiones recientes; en las demas decide pdf.js.
const VERSION_DE_CHROME = typeof navigator === 'undefined' ? 0
  : Number((/Chrom(?:e|ium)\/(\d+)/.exec(navigator.userAgent) || [])[1]) || 0;
if (VERSION_DE_CHROME >= 140) {
  RECURSOS_PDF.isImageDecoderSupported = true;
  // Y CUANTO CABE EN UN LIENZO SE LE DICE, no se averigua. Sin esta cifra pdf.js lo prueba creando un lienzo gigante por
  // cada imagen mayor que la anterior y leyendolo de vuelta: 0,1 a 0,45 s por lamina. Es el tope de Chrome (2^28 px),
  // el mismo que encontraba probando: ninguna imagen pierde resolucion.
  RECURSOS_PDF.canvasMaxAreaInBytes = 2 ** 30;
}

/** Abre un PDF con la biblioteca bien configurada. */
export function abrirPdf(opciones) {
  const tarea = pdfjsLib.getDocument({ ...RECURSOS_PDF, ...opciones });
  // Los trazos enormes, por tandas (utils/trazosLargos.js). Se engancha con la primera pagina, antes de dibujar nada.
  tarea.promise.then((pdf) => pdf.getPage(1)).then((p) => acelerarTrazos(p, pdfjsLib.OPS.constructPath)).catch(() => {});
  return tarea;
}

export { pdfjsLib };
