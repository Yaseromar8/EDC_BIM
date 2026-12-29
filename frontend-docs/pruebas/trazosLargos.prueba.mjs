// Los trazos enormes por tandas (docs/archivos/33): el mismo camino, y el enganche con la version de pdf.js instalada.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { caminoPorTandas, prepararTrazos, acelerarTrazos, DATOS_DE_TRAZO_LARGO } from '../src/utils/trazosLargos.js';

let casos = 0;
const caso = (nombre, f) => { f(); casos += 1; console.log('  ok ·', nombre); };
class Camino {
  constructor() { this.pasos = []; }
  moveTo(...a) { this.pasos.push(['M', ...a]); }
  lineTo(...a) { this.pasos.push(['L', ...a]); }
  bezierCurveTo(...a) { this.pasos.push(['C', ...a]); }
  quadraticCurveTo(...a) { this.pasos.push(['Q', ...a]); }
  closePath() { this.pasos.push(['Z']); }
  addPath(o) { this.pasos.push(...o.pasos); this.tandas = (this.tandas || 0) + 1; }
}
const figuras = (n) => { const a = []; for (let i = 0; i < n; i++) a.push(0, i, 1, 1, i, 2, 2, 1, 2, 3, 4, 5, 6, 3, 7, 8, 9, 10, 4); return new Float32Array(a); };

caso('mismas figuras, mismo orden, mismos puntos', () => {
  const datos = figuras(1000);
  const de = (porTanda) => caminoPorTandas(datos, { Camino, porTanda });
  assert.deepEqual(de(50).pasos, de(Infinity).pasos);
  assert.equal(de(Infinity).tandas, 1);
  assert.ok(de(50).tandas > 50);
  assert.equal(de(50).pasos.length, 5000);
});
caso('una figura no se parte nunca', () => {
  const datos = new Float32Array([0, 0, 0, ...Array.from({ length: 300 }, (_, i) => [1, i, i]).flat(), 4, 0, 5, 5, 1, 6, 6]);
  const tandas = [];
  class C extends Camino { addPath(o) { tandas.push(o.pasos[0][0]); super.addPath(o); } }
  caminoPorTandas(datos, { Camino: C, porTanda: 10 });
  assert.deepEqual(tandas, ['M', 'M']);
});
caso('una orden que no se conoce: se le deja a pdf.js', () => assert.equal(caminoPorTandas(new Float32Array([0, 1, 1, 9]), { Camino }), null));
globalThis.Path2D ??= Camino;
caso('solo se tocan los trazos largos', () => {
  const corto = figuras(2), largo = figuras(DATOS_DE_TRAZO_LARGO);
  const tanda = { length: 4, fnArray: [91, 91, 5, 91], argsArray: [[20, [corto], []], [20, [largo], []], [largo], [20, [null], null]] };
  prepararTrazos(tanda, 91, { Camino });
  assert.equal(tanda.argsArray[0][1][0], corto);
  const [leido] = tanda.argsArray[1][1];           // como lo lee pdf.js
  assert.ok(leido instanceof Camino);
  assert.equal(tanda.argsArray[1][1][0], leido);   // y no se vuelve a hacer
  assert.equal(tanda.argsArray[2][0], largo);
});
caso('se hacen al dibujarse, no al llegar; y si no se conoce la orden, pdf.js recibe sus numeros y pone el suyo', () => {
  let hechos = 0;
  class C extends Camino { constructor() { super(); hechos += 1; } }
  const raro = figuras(DATOS_DE_TRAZO_LARGO); raro[raro.length - 1] = 9;
  const tanda = { length: 2, fnArray: [91, 91], argsArray: [[20, [figuras(DATOS_DE_TRAZO_LARGO)], []], [20, [raro], []]] };
  prepararTrazos(tanda, 91, { Camino: C });
  assert.equal(hechos, 0);
  void tanda.argsArray[0][1][0];
  assert.ok(hechos > 0);
  const datos = tanda.argsArray[1][1];
  assert.equal(datos[0], raro);
  datos[0] = 'el de pdf.js';
  assert.equal(datos[0], 'el de pdf.js');
});
caso('se engancha una sola vez y siempre llama a pdf.js', () => {
  let llamadas = 0;
  class Pagina { _renderPageChunk() { llamadas += 1; } }
  assert.equal(acelerarTrazos(new Pagina(), 91), true);
  assert.equal(acelerarTrazos(new Pagina(), 91), false);
  new Pagina()._renderPageChunk({ length: 1, fnArray: [91], argsArray: [undefined] }, {});
  assert.equal(llamadas, 1);
  assert.equal(acelerarTrazos({}, 91), false);
});
caso('la version de pdf.js instalada sigue siendo la que se espera', () => {
  const texto = readFileSync(new URL('../node_modules/pdfjs-dist/build/pdf.mjs', import.meta.url), 'utf8');
  assert.match(texto, /_renderPageChunk\(operatorListChunk, intentState\)/);
  assert.match(texto, /const DrawOPS = \{\s+moveTo: 0,\s+lineTo: 1,\s+curveTo: 2,\s+quadraticCurveTo: 3,\s+closePath: 4\s+\}/);
  assert.match(texto, /if \(!\(path instanceof Path2D\)\) \{\s+path = data\[0\] = makePathFromDrawOPS\(path\);/);
});
console.log(`trazosLargos · ${casos} casos en verde`);
