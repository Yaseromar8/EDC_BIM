/**
 * El trabajador de pdf.js, el suyo de siempre, con las fotos descomprimidas por Chrome (ver fotosDelPdf.js). Lo carga
 * utils/pdfjs.js. `alephiaFoto` la llama el enganche que pone `vite-fotos-del-pdf.js`; sin el, pdf.js trabaja como siempre.
 */
import { descompresorPara, fotoEnColores } from './fotosDelPdf';
import { leerVentanas } from './ventanasDelPdf';

if (globalThis.ImageDecoder) globalThis.ImageDecoder = descompresorPara(globalThis.ImageDecoder);
globalThis.alephiaFoto = fotoEnColores;
globalThis.alephiaVentanas = leerVentanas;          // las escalas de la hoja, al medir

export { WorkerMessageHandler } from 'pdfjs-dist/build/pdf.worker.mjs';
