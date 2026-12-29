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

export function ponerEnganche(codigo) {
  const c = codigo.replace(/\r\n/g, '\n'), i = c.indexOf(DONDE);
  return i < 0 || c.indexOf(DONDE, i + 1) >= 0 ? null : c.slice(0, i) + ENGANCHE + c.slice(i);
}

export default function fotosDelPdf() {
  return {
    name: 'alephia-fotos-del-pdf',
    transform(codigo, id) {
      if (!/pdfjs-dist[\\/]build[\\/]pdf\.worker\.mjs/.test(id)) return null;
      const code = ponerEnganche(codigo);
      if (!code) this.warn('pdf.js ha cambiado: las fotos con transparencia se descomprimen a su manera, mas lento');
      return code && { code, map: null };
    },
  };
}
