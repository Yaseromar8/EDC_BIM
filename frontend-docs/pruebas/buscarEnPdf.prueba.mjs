// La busqueda dentro del PDF (docs/archivos/33).
import assert from 'node:assert/strict';
import { aguja, textoSeguido, aparicionesEn, ordenDeBusqueda, buscarEnPdf } from '../src/utils/buscarEnPdf.js';

let casos = 0;
const caso = async (nombre, f) => { await f(); casos += 1; console.log('  ok ·', nombre); };
const it = (str, hasEOL = false) => ({ str, hasEOL });
const busca = (items, q) => aparicionesEn(textoSeguido(items), aguja(q));

await caso('sin tildes ni mayusculas, y solo la palabra', () => {
  assert.deepEqual(busca([it('Cimentación del CANAL')], 'cimentacion'), [[{ item: 0, desde: 0, hasta: 11 }]]);
  assert.deepEqual(busca([it('Cimentación del CANAL')], 'canal'), [[{ item: 0, desde: 16, hasta: 21 }]]);
});
await caso('una palabra partida en dos fragmentos', () => {
  assert.deepEqual(busca([it('con'), it('creto f\'c 210')], 'concreto'), [[{ item: 0, desde: 0, hasta: 3 }, { item: 1, desde: 0, hasta: 5 }]]);
});
await caso('una frase con el espacio en su propio fragmento, o repetido', () => {
  assert.equal(busca([it('canal'), it(' '), it('pluvial')], 'canal pluvial').length, 1);
  assert.equal(busca([it('canal   pluvial')], 'canal  pluvial').length, 1);
});
await caso('el salto de linea separa; el guion de final de linea une', () => {
  assert.equal(busca([it('canal', true), it('pluvial')], 'canal pluvial').length, 1);
  assert.equal(busca([it('canal', true), it('pluvial')], 'canalpluvial').length, 0);
  assert.equal(busca([it('excava-', true), it('cion masiva')], 'excavacion').length, 1);
});
await caso('un codigo con guiones se encuentra entero aunque la linea acabe en numero y guion', () => {
  assert.equal(busca([it('500125-PQ-08')], '500125-pq-08').length, 1);
  assert.equal(busca([it('500125-', true), it('PQ')], '500125-').length, 1);
});
await caso('varias en la misma pagina, sin solaparse', () => {
  assert.equal(busca([it('aaaa')], 'aa').length, 2);
  assert.equal(busca([it('losa, losa y losa')], 'losa').length, 3);
});
await caso('el orden: desde la que se mira', () => assert.deepEqual(ordenDeBusqueda(3, 5), [3, 4, 5, 1, 2]));

const paginas = { 1: 'losa', 2: '', 3: 'muro', 4: 'losa losa', 5: 'losa' };
const seguidoDe = async (p) => { if (p === 2) throw new Error('ilegible'); return textoSeguido([it(paginas[p])]); };
await caso('avisa al primer hallazgo y termina con todo en orden de pagina', async () => {
  const avisos = [];
  await buscarEnPdf({ buscado: 'losa', actual: 3, total: 5, seguidoDe, alAvanzar: (a) => avisos.push(a), cadaMs: 1e9 });
  assert.deepEqual(avisos[0].hallados.map((h) => h.page), [4, 4]);
  assert.equal(avisos[0].fin, false);
  assert.deepEqual(avisos.at(-1).hallados.map((h) => h.page), [1, 4, 4, 5]);
  assert.equal(avisos.at(-1).fin, true);
  assert.equal(avisos.at(-1).leidas, 5);
});
await caso('cortada, no vuelve a avisar', async () => {
  const avisos = [];
  let vale = true;
  await buscarEnPdf({ buscado: 'losa', actual: 1, total: 5, seguidoDe: async (p) => { if (p === 4) vale = false; return seguidoDe(p); }, alAvanzar: (a) => avisos.push(a), vale: () => vale, cadaMs: 1e9 });
  assert.equal(avisos.length, 1);
});
console.log(`buscarEnPdf · ${casos} casos en verde`);
