// Un PDF cortado se detiene antes de subirlo, y el lector sabe decirlo (docs/archivos/37).
import assert from 'node:assert/strict';
import { defectoDelPdf, urlDePdfCortado, TEXTO_DEL_DEFECTO } from '../src/utils/pdfCompleto.js';

const cuerpo = '%PDF-1.7\n%\xde\xad\n' + 'x'.repeat(200000), entero = cuerpo + '\nstartxref\n1\n%%EOF\n';
const f = (texto, nombre = 'PLANO.pdf') => new File([texto], nombre);
let casos = 0; const caso = async (a, b, m) => { assert.equal(await a, b, m); casos++; };

await caso(defectoDelPdf(f(entero)), null, 'entero: sube');
await caso(defectoDelPdf(f(entero + '\0'.repeat(2000))), null, 'con relleno detras de la marca: sube');
await caso(defectoDelPdf(f(entero.slice(0, 100000))), 'cortado', 'a medias');
await caso(defectoDelPdf(f(entero, 'PLANO.PDF')), null, 'la extension en mayusculas'); await caso(defectoDelPdf(f(cuerpo, 'PLANO.PDF')), 'cortado');
await caso(defectoDelPdf(f('%PDF-1.7\n1 0 obj %%EOF\n' + 'y'.repeat(90000))), 'cortado', 'los «linealizados» llevan una marca al principio: no cuenta');
await caso(defectoDelPdf(f('')), 'vacio');
await caso(defectoDelPdf(f('', 'notas.txt')), null, 'solo se opina de los PDF'); await caso(defectoDelPdf(f('AC1032 dibujo', 'PLANO.dwg')), null);
await caso(defectoDelPdf(f('<html>no soy un PDF</html>')), null, 'no empieza como PDF: como hasta ahora');
await caso(defectoDelPdf({ name: 'A.pdf', size: 9, slice: () => ({ arrayBuffer: () => Promise.reject(new DOMException('x', 'NotReadableError')) }) }), 'ilegible', 'AutoCAD lo esta escribiendo');
await caso(defectoDelPdf(null), null);
// no se lee el archivo entero
let leido = 0; const grande = { name: 'A.pdf', size: 3e9, slice: (a, b) => { leido += b - a; return { arrayBuffer: async () => new TextEncoder().encode('%PDF').buffer }; } };
await caso(defectoDelPdf(grande), 'cortado'); assert.ok(leido < 10000, `3 GB y solo lee ${leido} bytes`);
for (const d of ['cortado', 'vacio', 'ilegible']) assert.match(TEXTO_DEL_DEFECTO[d], /vuelve a elegirlo/);

// el lector
const real = globalThis.fetch, bytes = (t) => Uint8Array.from(t, c => c.charCodeAt(0));
const almacen = (t, estado = 206) => { globalThis.fetch = async (u, { headers: { Range: r } }) => { const m = /bytes=(\d*)-(\d*)/.exec(r), b = bytes(t);
  return new Response(m[1] ? b.slice(+m[1], +m[2] + 1) : b.slice(-Number(m[2])), { status: estado }); }; };
almacen(cuerpo); await caso(urlDePdfCortado('u'), true); almacen(entero); await caso(urlDePdfCortado('u'), false, 'entero pero roto por dentro: el mensaje de siempre');
almacen('<html>caducado</html>'); await caso(urlDePdfCortado('u'), false); almacen(cuerpo, 200); await caso(urlDePdfCortado('u'), false, 'sin rangos no se opina');
globalThis.fetch = async () => { throw new TypeError('sin red'); }; await caso(urlDePdfCortado('u'), false, 'sin red no se culpa al archivo');
globalThis.fetch = real;
console.log(`pdfCompleto · ${casos} casos en verde`);
