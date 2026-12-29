/**
 * LA COPIA CON MARCAS (docs/archivos/38): lo que no necesita navegador. De SVG a operadores de PDF, el texto en la letra de
 * fábrica, el pie, y que el enganche siga entrando en la versión de pdf.js instalada.
 *   node pruebas/copiaDelPlano.prueba.mjs
 */
import fs from 'node:fs';
import { arcoACurvas, trazoAPdf, figuraComoTrazo, leerColor, textoAPdf, inversa } from '../src/utils/svgAPdf.js';
import { cajetinDelDocumento, pieDeLaCopia } from '../src/utils/lectorDePlanos.js';
import { ponerDibujo } from '../vite-fotos-del-pdf.js';

let bien = 0, mal = 0;
const ok = (n, c, d = '') => { if (c) bien += 1; else { mal += 1; console.log('  MAL ', n, d); } };
const igual = (n, a, b) => ok(n, JSON.stringify(a) === JSON.stringify(b), `${JSON.stringify(a)} ≠ ${JSON.stringify(b)}`);

// ── Arcos: todos los puntos de la curva caen en la circunferencia, y acaba donde debe ──
for (const [grande, sentido] of [[false, false], [false, true], [true, false], [true, true]]) {
  const cs = arcoACurvas(0, 0, 10, 10, 0, grande, sentido, 10, 10);
  const centro = grande === sentido ? [10, 0] : [0, 10];   // (0,0)→(10,10) corto y horario: de −90° a 0° en torno a (0,10)
  let x = 0, y = 0, peor = 0, largo = 0;
  for (const [a, b, c, d, e, f] of cs) {
    let [px, py] = [x, y];
    for (let t = 0.05; t <= 1.0001; t += 0.05) {
      const u = 1 - t;
      const qx = u ** 3 * x + 3 * u * u * t * a + 3 * u * t * t * c + t ** 3 * e, qy = u ** 3 * y + 3 * u * u * t * b + 3 * u * t * t * d + t ** 3 * f;
      peor = Math.max(peor, Math.abs(Math.hypot(qx - centro[0], qy - centro[1]) - 10));
      largo += Math.hypot(qx - px, qy - py); [px, py] = [qx, qy];
    }
    [x, y] = [e, f];
  }
  ok(`arco ${grande} ${sentido}: en su circunferencia`, peor < 0.01, peor);
  ok(`arco ${grande} ${sentido}: por el lado que toca`, Math.abs(largo - (grande ? 1.5 : 0.5) * Math.PI * 10) < 0.2, largo);
  igual(`arco ${grande} ${sentido}: termina en su punto`, [x, y], [10, 10]);
}
igual('un radio corto se agranda hasta llegar', arcoACurvas(0, 0, 1, 1, 0, false, true, 10, 0).at(-1).slice(4), [10, 0]);

// ── Trazos ──
igual('recta', trazoAPdf('M 1 2 L 3 4'), '1 2 m\n3 4 l');
igual('relativas y seguidas', trazoAPdf('m1 1 2 0h3v-1z'), '1 1 m\n3 1 l\n6 1 l\n6 0 l\nh');
igual('números pegados', trazoAPdf('M.5-1L1.5.5'), '0.5 -1 m\n1.5 0.5 l');
igual('con su matriz', trazoAPdf('M1 1L2 1', [2, 0, 0, 2, 10, 20]), '12 22 m\n14 22 l');
igual('cuadrática', trazoAPdf('M0 0Q3 3 6 0'), '0 0 m\n2 2 4 2 6 0 c');
igual('suave: el tirador se refleja', trazoAPdf('M0 0C0 1 1 2 2 2S4 3 4 4'), '0 0 m\n0 1 1 2 2 2 c\n3 2 4 3 4 4 c');
const at = { x: '0', y: '0', width: '10', height: '4', cx: '5', cy: '5', r: '2', points: '0,0 4,0 4,4', x1: '1', y1: '1', x2: '2', y2: '2' };
igual('rectángulo', trazoAPdf(figuraComoTrazo('rect', a => at[a])), '0 0 m\n10 0 l\n10 4 l\n0 4 l\nh');
igual('polígono cerrado', trazoAPdf(figuraComoTrazo('polygon', a => at[a])), '0 0 m\n4 0 l\n4 4 l\nh');
ok('círculo en curvas', (trazoAPdf(figuraComoTrazo('circle', a => at[a])).match(/ c/g) || []).length >= 4);
ok('un redondeo mayor que la caja no se cruza', !trazoAPdf(figuraComoTrazo('rect', a => ({ ...at, rx: '8' })[a])).includes('NaN'));
igual('lo que no es figura', figuraComoTrazo('image', () => ''), null);

// ── Colores, texto y matriz ──
igual('color', leerColor('rgb(255, 0, 51)'), [1, 0, 0.2, 1]);
igual('color con transparencia', leerColor('rgba(0, 0, 0, 0.133)'), [0, 0, 0, 0.133]);
igual('color(srgb …)', leerColor('color(srgb 0.5 0.25 1 / 0.5)'), [0.5, 0.25, 1, 0.5]);
igual('sin pintar', [leerColor('none'), leerColor('rgba(0, 0, 0, 0)'), leerColor('')], [null, null, null]);
igual('tildes, ñ y m²', textoAPdf('ñÁ m²'), '<f1c1206db2>');
igual('puntos suspensivos y rayas', textoAPdf('…–'), '<8596>');
igual('lo que no tiene', textoAPdf('≈漢'), '<7e3f>');
igual('paréntesis y barras no rompen nada', textoAPdf('(\\)'), '<285c29>');
{
  const m = [0, 0.5, 0.5, 0, 3, 7], i = inversa(m), p = [11, 13];
  const q = [m[0] * p[0] + m[2] * p[1] + m[4], m[1] * p[0] + m[3] * p[1] + m[5]];
  igual('la inversa deshace la matriz de una hoja girada', [i[0] * q[0] + i[2] * q[1] + i[4], i[1] * q[0] + i[3] * q[1] + i[5]], p);
}

// ── El pie ──
const cuando = new Date(2026, 11, 29, 9, 5);
const pie = (vv, historial, file = { name: 'A-1.pdf', status: 'WIP', version: historial[0].version_number }) =>
  pieDeLaCopia(cajetinDelDocumento({ vv, file, historial, etiquetaDeEstado: e => ({ WIP: 'Borrador' })[e] || '' }), { quien: 'Yaser', cuando });
const v1 = { version_number: 1, updated: '2026-10-30T15:00:00Z', updated_by: 'Ana Ruiz' }, v2 = { ...v1, version_number: 2 };
const vigente = pie(v1, [v1]);
ok('la vigente: código, versión, estado, fecha y quién', /^A-1 · V1 · Borrador · 30-oct-2026 · Ana Ruiz · .*copia de ALEPHIA sacada por Yaser el 29-dic-2026 09:05$/.test(vigente.texto), vigente.texto);
igual('la vigente no lleva aviso', vigente.aviso, '');
igual('la sustituida lo dice delante', pie(v1, [v2, v1]).aviso, 'SUSTITUIDA POR V2: NO USAR');
ok('sin los «—» del cajetín', !/—/.test(pie(v1, [v2, v1]).texto + vigente.texto), pie(v1, [v2, v1]).texto);

// ── El enganche entra en el pdf.js instalado ──
const obrero = fs.readFileSync(new URL('../node_modules/pdfjs-dist/build/pdf.worker.mjs', import.meta.url), 'utf8');
ok('el enganche del dibujo entra una vez', (ponerDibujo(obrero)?.match(/annotation\.alephia/g) || []).length === 2);

console.log(`copiaDelPlano: ${bien} bien, ${mal} mal`);
process.exit(mal ? 1 : 0);
