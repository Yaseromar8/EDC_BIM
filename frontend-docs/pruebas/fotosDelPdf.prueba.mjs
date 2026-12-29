// Las fotos de un PDF, descomprimidas por Chrome (docs/archivos/33).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fotoLimpia, medidaDeFoto, fotoEnColores, soloColores, descompresorPara } from '../src/utils/fotosDelPdf.js';
import { ponerEnganche } from '../vite-fotos-del-pdf.js';

const trozo = (marca, datos) => [0xff, marca, (datos.length + 2) >> 8, (datos.length + 2) & 255, ...datos];
const texto = (t) => [...t].map(c => c.charCodeAt(0));
const icc = trozo(0xe2, [...texto('ICC_PROFILE'), 0, 1, 1, 9, 9, 9]), exif = trozo(0xe1, [...texto('Exif'), 0, 0, 8, 8]);
const jfif = trozo(0xe0, texto('JFIF\0')), mpf = trozo(0xe2, texto('MPF\0'));
const marco = (alto, ancho, n, { bits = 8, ids = [1, 2, 3], marca = 0xc0 } = {}) => trozo(marca, [bits, alto >> 8, alto & 255, ancho >> 8, ancho & 255, n, ...ids.slice(0, n).flatMap(id => [id, 0x11, 0])]);
const imagen = [...trozo(0xda, [1, 2, 3]), 7, 7, 0xff, 0xe2, ...texto('ICC_PROFILE'), 0, 0xff, 0xd9];
const foto = (...t) => new Uint8Array([0xff, 0xd8, ...t.flat(), ...imagen]);

// 1 · limpiar
const limpia = foto(jfif, mpf);
assert.equal(fotoLimpia(limpia), limpia, 'sin perfil: los mismos bytes, sin copiar');
const con = foto(jfif, icc, icc, exif, mpf), antes = con.slice(), sale = fotoLimpia(con);
assert.deepEqual(con, antes, 'el original no se toca');
const cambian = [...sale.keys()].filter(i => sale[i] !== con[i]);
assert.equal(cambian.length, 6 + 6 + 4, 'solo las firmas de los dos perfiles y la de la camara');
assert.ok(cambian.every(i => i < con.length - imagen.length), 'lo que va dentro de la imagen no se toca');
assert.equal(fotoLimpia(new Uint8Array([1, 2, 3])).length, 3, 'lo que no es una foto, igual');
assert.doesNotThrow(() => fotoLimpia(new Uint8Array([0xff, 0xd8, 0xff, 0xe2, 0, 40, 73])), 'cortada a medias');

// 2 · medir
assert.deepEqual(medidaDeFoto(foto(jfif, icc, marco(760, 43522, 3))), { alto: 760, ancho: 43522, colores: 3 });
assert.deepEqual(medidaDeFoto(foto(marco(10, 20, 1, { marca: 0xc2 }))), { alto: 10, ancho: 20, colores: 1 });
assert.equal(medidaDeFoto(foto(marco(10, 20, 4, { ids: [1, 2, 3, 4] }))), null, 'cuatro tintas: pdf.js');
assert.equal(medidaDeFoto(foto(marco(10, 20, 3, { bits: 12 }))), null, '12 bits: pdf.js');
assert.equal(medidaDeFoto(foto(marco(10, 20, 3, { ids: [0x52, 0x47, 0x42] }))), null, 'guardada en RGB: pdf.js');
assert.equal(medidaDeFoto(foto(jfif)), null);

// 3 · descomprimir: con tope de memoria, y `null` ante la duda
let abiertas = 0, tope = 0, caminos = [];
const abre = async (c) => { caminos.push(c); abiertas++; tope = Math.max(tope, abiertas); await new Promise(r => setTimeout(r, 5)); };
globalThis.ImageDecoder = class { async decode() { await abre('deco'); return { image: { async copyTo(d) { for (let i = 0; i < d.length; i++) d[i] = [10, 20, 30, 255][i % 4]; }, close() { abiertas--; } } }; } close() {} };
globalThis.createImageBitmap = async () => { await abre('mapa'); return { close() { abiertas--; } }; };
globalThis.OffscreenCanvas = class { constructor(w, h) { Object.assign(this, { w, h }); } getContext() { return { drawImage() {}, getImageData: (x, y, w, h) => ({ data: new Uint8ClampedArray(w * h * 4).map((_, i) => [10, 20, 30, 255][i % 4]) }) }; } };
const grande = foto(marco(600, 1000, 3)), gris = foto(marco(600, 1000, 1));
const [a, b, c] = await Promise.all([fotoEnColores(grande, 1000, 600), fotoEnColores(gris, 1000, 600), fotoEnColores(grande, 1000, 600)]);
assert.equal(tope, 3, 'las pequeñas, varias a la vez');
tope = 0; await Promise.all(Array.from({ length: 9 }, () => fotoEnColores(grande, 1000, 600))); assert.equal(tope, 4, 'pero nunca mas de cuatro');
tope = 0; const franja = foto(marco(400, 40000, 3)); await Promise.all([1, 2, 3].map(() => fotoEnColores(franja, 40000, 400))); assert.equal(tope, 1, 'y las enormes, de una en una');
assert.ok(caminos.slice(-3).every(c => c === 'mapa') && caminos[0] === 'deco', 'cada una por el camino que la admite');
assert.equal(a.length, 1000 * 600 * 3); assert.deepEqual([...a.slice(0, 6)], [10, 20, 30, 10, 20, 30]);
assert.equal(b.length, 1000 * 600); assert.equal(b[5], 10); assert.equal(c.length, a.length);
assert.equal(await fotoEnColores(grande, 500, 300), null, 'otra medida que la del PDF: pdf.js');
assert.equal(await fotoEnColores(grande, 1000, 600, 0), null, 'el PDF dice que ya esta en RGB: pdf.js');
assert.equal(await fotoEnColores(foto(marco(100, 100, 3)), 100, 100), null, 'pequeña: pdf.js');
const DecoBueno = globalThis.ImageDecoder; globalThis.ImageDecoder = class { async decode() { throw new Error('rota'); } close() {} };
assert.equal(await fotoEnColores(grande, 1000, 600), null, 'Chrome no puede: pdf.js');
globalThis.ImageDecoder = DecoBueno;
assert.ok(await fotoEnColores(grande, 1000, 600), 'un fallo no atasca a la siguiente');

for (const n of [1, 2, 3, 4, 5, 7, 8, 1001]) {                    // cualquier numero de puntos, tambien los que no son de cuatro en cuatro
  const p = new Uint8Array(n * 4).map((_, i) => (i * 37 + 11) & 255), quiero = [...p].filter((_, i) => i % 4 !== 3);
  assert.deepEqual([...soloColores(p, 3)], quiero, `tres colores, ${n} puntos`);
  assert.deepEqual([...soloColores(p, 1)], [...p].filter((_, i) => i % 4 === 0), `gris, ${n} puntos`);
}

// 4 · el ImageDecoder de pdf.js
const De = descompresorPara(class { constructor(o) { this.o = o; } });
const bmp = (w, h) => { const d = new Uint8Array(60), v = new DataView(d.buffer); v.setInt32(18, w, true); v.setInt32(22, -h, true); return d; };
assert.equal(new De({ type: 'image/bmp', data: bmp(100, 100) }).o.type, 'image/bmp');
assert.ok((await new De({ type: 'image/bmp', data: bmp(43522, 760) }).decode()).image, 'demasiado ancha para el: por el otro camino');
assert.notEqual(new De({ type: 'image/jpeg', data: con }).o.data, con, 'las fotos van limpias');

// 5 · el enganche entra en el pdf.js instalado, una sola vez
const codigo = readFileSync(new URL('../node_modules/pdfjs-dist/build/pdf.worker.mjs', import.meta.url), 'utf8');
const puesto = ponerEnganche(codigo);
assert.ok(puesto && puesto.split('globalThis.alephiaFoto(').length === 2, 'pdf.js ha cambiado: revisar vite-fotos-del-pdf.js');
assert.equal(ponerEnganche('otra cosa'), null);
assert.match(codigo, /new ImageDecoder\(\{\s+data,\s+type: "image\/jpeg"/);
assert.match(codigo, /this\.pos = end;\s+return this\.buffer\.subarray\(pos, end\);/);
console.log('fotosDelPdf · en verde');
