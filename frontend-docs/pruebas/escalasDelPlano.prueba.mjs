// La escala que trae el plano (docs/archivos/36). Los numeros son de PDF reales de AutoCAD; las cajas, simplificadas.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as E from '../src/utils/escalasDelPlano.js';
import { leerVentanas, ventanasDeLaHoja } from '../src/utils/ventanasDelPdf.js';
import { ponerPregunta } from '../vite-fotos-del-pdf.js';

const K = E.METROS_POR_PUNTO, A1 = [0, 0, 2384, 1684];
const papel = (c = K * 1000) => ({ caja: A1, c }), v = (razon, caja, k = 1) => ({ caja, c: Number((razon * K * k).toPrecision(5)) });
const planta = [100, 700, 1600, 1600], detalle = [100, 100, 700, 600], otro = [900, 100, 1500, 600];
const casos = [];
const caso = async (nombre, f) => { await f(); casos.push(nombre); };
const razones = (vs) => vs.map(x => x.razon);
const casi = (a, b, m) => assert.ok(Math.abs(a / b - 1) < 0.003, `${m || ''} ${a} != ${b}`);

await caso('cada dibujo con la suya, y el papel no es ningun dibujo', () => {
  const s = E.ventanasConEscala([papel(), v(500, planta), v(50, detalle), v(20, otro)], A1);
  assert.deepEqual(razones(s), [500, 50, 20]);
  casi(s[0].porPunto, 500 * K); assert.deepEqual(E.escalasDistintas(s), [500, 50, 20]);
});
await caso('impresa al doble (de A3 a A1): el rotulo dice 1:500 y se mide a 1:250', () => {
  const s = E.ventanasConEscala([papel(K * 487.67), { caja: planta, c: K * 243.81 }], A1);   // «A1 - SECTOR A»
  assert.deepEqual(razones(s), [500]); casi(s[0].porPunto, 243.8 * K);
  assert.equal(E.rotuloDeVentana(s[0]), '1:500 (en esta hoja, 1:244)');
  assert.equal(E.rotuloDeVentana({ razon: 500, porPunto: 500 * K }), '1:500');
});
await caso('dibujo en milimetros: 1:20 y 1:5, no 1:20.000', () => {
  const s = E.ventanasConEscala([papel(), v(20000, planta), v(5000, detalle)], A1);
  assert.deepEqual(razones(s), [20, 5]); casi(s[0].porPunto, 20 * K);
});
await caso('un plano de ubicacion 1:25.000 entre otros en metros no los pasa a milimetros', () => {
  assert.deepEqual(razones(E.ventanasConEscala([papel(), v(500, planta), v(100, detalle), v(25000, otro)], A1)), [500, 100, 25000]);
});
await caso('la hoja en papel, sola o repetida, no da escala', () => {
  assert.deepEqual(E.ventanasConEscala([papel()], A1), []);
  assert.deepEqual(razones(E.ventanasConEscala([papel(), papel(), v(50, detalle)], A1)), [50]);
});
await caso('un solo dibujo, impreso desde el modelo', () => {
  assert.deepEqual(razones(E.ventanasConEscala([v(200, [40, 40, 2300, 1640])], A1)), [200]);
  const s = E.ventanasConEscala([{ caja: planta, c: K * 762.75 }], A1);      // «ajustado al papel»
  assert.deepEqual(razones(s), [763]); casi(s[0].porPunto, 762.75 * K);
});
await caso('lo que no se sabe no se inventa, y lo roto no rompe', () => {
  assert.equal(E.ventanasConEscala([papel(), { caja: detalle, c: K * 0.3 }], A1)[0].razon, null);
  for (const mal of [null, [], [{}], [{ caja: [1, 2], c: 1 }], [{ caja: planta, c: NaN }], [{ caja: planta, c: -1 }], [{ caja: [5, 5, 6, 6], c: 1 }]]) assert.deepEqual(E.ventanasConEscala(mal, A1), []);
});
await caso('las cajas vienen con las esquinas en cualquier orden', () => {
  assert.deepEqual(E.ventanasConEscala([papel(), { caja: [1600, 1600, 100, 700], c: 0.17639 }], A1)[0].caja, planta);
});
await caso('un detalle puesto encima del plano manda, venga antes o despues', () => {
  const dentroDe = [200, 800, 400, 1000];
  for (const orden of [[v(500, planta), v(50, dentroDe)], [v(50, dentroDe), v(500, planta)]]) {
    const s = E.ventanasConEscala([papel(), ...orden], A1), grande = s.find(x => x.razon === 500);
    assert.equal(E.ventanaDe([300, 900], s).razon, 50); assert.equal(E.ventanaDe([900, 900], s).razon, 500); assert.equal(E.ventanaDe([5, 5], s), null);
    assert.ok(!E.cabeEn(grande, [300, 900], s), 'una medida del plano no termina dentro del detalle');
    const m = { style: { escala: E.escalaParaGuardar(grande) } }; assert.ok(!E.sigueEnSuDibujo(m, [[900, 900], [300, 900]], s)); assert.ok(E.sigueEnSuDibujo(m, [[900, 900], [950, 900]], s));
  }
});
await caso('la 000800 tal como viene en el PDF: la seccion 1/50 se mide a 1:50', () => {
  const s = E.ventanasConEscala([{ caja: A1, c: 0.35279 }, { caja: [116, 542, 584, 996], c: 0.08829 }, { caja: [1543, 908, 2045, 1203], c: 0.01766 },
    { caja: [1367, 543, 2045, 825], c: 0.01766 }, { caja: [29, 86, 2099, 1653], c: 0.88311 }], A1);
  assert.deepEqual(razones(s), [250, 50, 50, 2500]);
  assert.equal(E.ventanaDe([1800, 1000], s).razon, 50); assert.equal(E.ventanaDe([300, 700], s).razon, 250); assert.equal(E.ventanaDe([1000, 1000], s).razon, 2500);
});
await caso('una medida no cambia de dibujo si cambia la escala', () => {
  const s = E.ventanasConEscala([papel(), v(500, planta), v(50, detalle), v(50, otro)], A1), d = s[1];
  assert.ok(E.cabeEn(d, [200, 200], s)); assert.ok(!E.cabeEn(d, [900, 900], s)); assert.ok(!E.cabeEn(d, [5, 5], s)); assert.ok(E.cabeEn(d, [1000, 200], s));
  const m = { style: { escala: E.escalaParaGuardar(d) } };
  assert.ok(E.sigueEnSuDibujo(m, [[200, 200], [300, 300]])); assert.ok(!E.sigueEnSuDibujo(m, [[200, 200], [900, 900]]));
  assert.ok(E.sigueEnSuDibujo({ style: {} }, [[9999, 1]]), 'las de antes, como siempre');
});
await caso('medir: largo, area y perfil con la vertical ampliada', () => {
  const s = E.ventanasConEscala([papel(), v(100, planta)], A1)[0], lado = 1 / (100 * K);    // un metro, en puntos
  const plano = E.escalaParaGuardar(s);
  casi(E.largoReal([[0, 0], [3 * lado, 4 * lado]], plano), 5); casi(E.areaReal([[0, 0], [2 * lado, 0], [2 * lado, 3 * lado], [0, 3 * lado]], plano), 6);
  const perfil = E.escalaParaGuardar(s, 10, 'y');
  casi(E.largoReal([[0, 0], [0, 10 * lado]], perfil), 1, 'altura'); casi(E.largoReal([[0, 0], [10 * lado, 0]], perfil), 10, 'progresiva');
  casi(E.areaReal([[0, 0], [2 * lado, 0], [2 * lado, 30 * lado], [0, 30 * lado]], perfil), 6);
  const girado = E.escalaParaGuardar(s, 10, 'x'); casi(E.largoReal([[0, 0], [10 * lado, 0]], girado), 1, 'hoja girada');
});
await caso('la medida conserva su escala; las de antes usan la de la hoja; y no se mezclan unidades', () => {
  const hoja = { units_per_pdf: 2, display_unit: 'cm' }, propia = { units_per_pdf: 0.5, display_unit: 'm', origen: 'plano' };
  const linea = (escala) => ({ geometry: { points: [[0, 0], [10, 0]] }, style: escala ? { escala } : {} });
  assert.equal(E.escalaDeLaMarca(linea(propia), hoja), propia); assert.equal(E.escalaDeLaMarca(linea(), hoja), hoja); assert.equal(E.escalaDeLaMarca(linea(), null), null);
  assert.equal(E.escalaDeLaMarca({ style: { escala: { units_per_pdf: 0 } } }, hoja), hoja);
  assert.deepEqual(E.totales([linea(propia), linea(propia), linea()], hoja, E.largoReal), { m: 10, cm: 20 });
  assert.deepEqual(E.totales([linea()], null, E.largoReal), {});
});

const dic = (o) => ({ get: k => o[k], getArray: k => o[k] });
await caso('leer del PDF: solo las que traen caja y factor', () => {
  const buena = dic({ BBox: [1, 2, 30, 40], Measure: dic({ X: [dic({ C: 0.17639 })], D: [dic({ C: 1 })] }) });
  assert.deepEqual(leerVentanas(dic({ VP: [buena, dic({ BBox: [1, 2, 3, 4] }), dic({ Measure: dic({ X: [dic({ C: 1 })] }) }), null] })), [{ caja: [1, 2, 30, 40], c: 0.17639 }]);
  assert.deepEqual(leerVentanas(dic({})), []);
});
await caso('pedirlas nunca falla ni se queda esperando', async () => {
  const con = (sendWithPromise) => ({ _transport: { messageHandler: { sendWithPromise } } });
  let pedido; const bien = [{ caja: planta, c: 1 }];
  assert.equal(await ventanasDeLaHoja(con((q, d) => { pedido = [q, d]; return Promise.resolve(bien); }), 3), bien); assert.deepEqual(pedido, ['AlephiaVentanas', { pageIndex: 2 }]);
  assert.deepEqual(await ventanasDeLaHoja(con(() => Promise.reject(new Error('x'))), 1), []); assert.deepEqual(await ventanasDeLaHoja(con(() => new Promise(() => {})), 1, 20), []); assert.deepEqual(await ventanasDeLaHoja(null, 1), []);
});
await caso('el enganche entra en la version instalada de pdf.js, una vez', () => {
  const codigo = readFileSync(new URL('../node_modules/pdfjs-dist/build/pdf.worker.mjs', import.meta.url), 'utf8'), con = ponerPregunta(codigo);
  assert.ok(con, 'pdf.js ha cambiado: hay que volver a mirar DONDE_PREGUNTAR'); assert.equal(con.split('AlephiaVentanas').length, 2); assert.equal(ponerPregunta('otra cosa'), null);
});
await caso('la fijada a mano: quién, cuándo, cuál había y lo que hay que comprobar', () => {
  const de = (m) => E.rotuloAMano({ aMano: '≈ 1:100', por: 'Ana Ruiz', fecha: '29 dic 2026', ...m });
  assert.deepEqual(de({ antes: '≈ 1:50' }), { titulo: '≈ 1:100', detalle: 'a mano · Ana Ruiz, 29 dic 2026 · antes ≈ 1:50', aviso: '' });
  assert.equal(de({ por: null, fecha: '' }).detalle, 'a mano'); assert.equal(E.rotuloAMano({ aMano: '' }).titulo, 'fijada');
  assert.equal(de({ versionFijada: 1, otras: 3 }).aviso, 'Es de la V1: compruébala con una cota.');
  assert.match(de({ otras: 1 }).aviso, /^Una medida/); assert.match(de({ otras: 3 }).aviso, /^3 medidas/);
  assert.deepEqual(de({ solo: true, versionFijada: 1, antes: '≈ 1:50' }), { titulo: '≈ 1:100', detalle: 'solo para tus medidas', aviso: '' });
});
await caso('antes de fijarla se dice para quién vale y qué cifras cambian', () => {
  assert.match(E.avisoAlFijar({ puedeFijar: false, aMano: '≈ 1:50' }), /solo para tus medidas/); assert.equal(E.avisoAlFijar({ puedeFijar: true }), 'Vale para toda la obra.');
  assert.equal(E.avisoAlFijar({ puedeFijar: true, aMano: '≈ 1:50', por: 'Ana', dependen: 2 }), 'Vale para toda la obra. Ahora es ≈ 1:50, de Ana. 2 medidas antiguas cambiarán de valor.');
  assert.doesNotMatch(E.avisoAlFijar({ puedeFijar: true, aMano: '≈ 1:50', dependen: 0 }), /antigua|undefined/);
});
await caso('qué medidas llevan otra escala y cuáles dependen de la de la hoja', () => {
  const e = (units_per_pdf, display_unit, origen = 'mano') => ({ units_per_pdf, display_unit, origen }), m = (escala, kind = 'measure') => ({ kind, style: escala ? { escala } : null });
  assert.ok(E.mismaEscala(e(0.05, 'm'), e(5, 'cm')) && !E.mismaEscala(e(0.05, 'm'), e(0.1, 'm')) && !E.mismaEscala(null, e(1, 'm')));
  const marcas = [m(e(0.05, 'm')), m(e(5, 'cm')), m(e(0.1, 'm'), 'area'), m(e(0.1, 'm', 'plano')), m(null), m(null, 'arrow'), m(e(0.1, 'm'), 'arrow')];
  assert.equal(E.conOtraEscala(marcas, e(0.05, 'm')), 1); assert.equal(E.conOtraEscala(marcas, null), 0); assert.equal(E.dependenDeLaHoja(marcas), 1);
});
console.log(`escalasDelPlano · ${casos.length} casos en verde`);
