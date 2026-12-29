/**
 * UN ENGANCHE EN pdf.js (24-dic-2026, docs/archivos/33): antes de descomprimir una foto en JavaScript, preguntar a
 * `globalThis.alephiaFoto` (src/utils/fotosDelPdf.js). pdf.js no ofrece otra forma de hacerlo. Se pone al compilar, sin tocar
 * node_modules. Si una version nueva cambia ese trozo, no se pone, se avisa y el lector sigue, solo que mas lento con esas
 * fotos; el banco `pruebas/fotosDelPdf.prueba.mjs` falla para que se vea.
 */
const DONDE = '  async getTransferableImage() {\n    if (!(await JpegStream.canUseImageDecoder)) {';
const ENGANCHE = `  async getImageData(length, opciones) {
    if (globalThis.alephiaFoto && !this.eof && !this.forceRGBA && !this.forceRGB && (await JpegStream.canUseImageDecoder)) {
      const bytes = (this.canAsyncDecodeImageFromBuffer && (await this.stream.asyncGetBytes())) || this.bytes;
      const colores = await globalThis.alephiaFoto(this.#skipUselessBytes(bytes), this.drawWidth, this.drawHeight, this.jpegOptions.colorTransform);
      if (!colores) return this.decodeImage(bytes);
      this.buffer = colores;
      this.bufferLength = colores.length;
      this.eof = true;
    }
    return super.getImageData(length, opciones);
  }
`;

// OTRA PREGUNTA QUE SABE RESPONDER el trabajador (29-dic-2026, docs/archivos/36): las ventanas con escala de una hoja.
// `ensure` baja del PDF lo que falte y lo repite. Sin este trozo no contesta, y la escala se fija a mano.
const DONDE_PREGUNTAR = '    handler.on("GetPageIndex", function (data) {';
const PREGUNTA = `    handler.on("AlephiaVentanas", function (data) {
      return pdfManager.getPage(data.pageIndex).then(page => pdfManager.ensure({ leer: () => globalThis.alephiaVentanas(page.pageDict) }, "leer"));
    });
`;

const antesDe = (c, donde, trozo) => {
  const i = c.indexOf(donde);
  return i < 0 || c.indexOf(donde, i + 1) >= 0 ? null : c.slice(0, i) + trozo + c.slice(i);
};

export const ponerEnganche = (codigo) => antesDe(codigo.replace(/\r\n/g, '\n'), DONDE, ENGANCHE);
export const ponerPregunta = (codigo) => antesDe(codigo.replace(/\r\n/g, '\n'), DONDE_PREGUNTAR, PREGUNTA);

export default function fotosDelPdf() {
  return {
    name: 'alephia-fotos-del-pdf',
    transform(codigo, id) {
      if (!/pdfjs-dist[\\/]build[\\/]pdf\.worker\.mjs/.test(id)) return null;
      const conFotos = ponerEnganche(codigo);
      if (!conFotos) this.warn('pdf.js ha cambiado: las fotos con transparencia se descomprimen a su manera, mas lento');
      const conVentanas = ponerPregunta(conFotos || codigo);
      if (!conVentanas) this.warn('pdf.js ha cambiado: al medir no se lee la escala que trae el plano');
      const code = conVentanas || conFotos;
      return code && { code, map: null };
    },
  };
}
