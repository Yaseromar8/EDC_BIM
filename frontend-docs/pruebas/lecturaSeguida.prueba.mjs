// Las cuentas de la lectura seguida (docs/archivos/33).
import assert from 'node:assert/strict';
import { disponer, anchoDelTramo, arribaDe, abajoDe, paginaEn, tramoALaVista, paginaQueSeMira, scrollPara, escalaMaxima, lecturaInicial, MARGEN, HUECO } from '../src/utils/lecturaSeguida.js';
import { HOLGURA_DE_ENCUADRE } from '../src/utils/navegacionLector.js';

let casos = 0;
const caso = (nombre, f) => { f(); casos += 1; console.log('  ok ·', nombre); };
const A4 = { width: 600, height: 800 }, A3 = { width: 1200, height: 800 };
const d = disponer(10, (p) => (p === 3 ? A3 : A4));

caso('cada pagina cae debajo de la anterior, con su hueco, a cualquier escala', () => {
  for (const e of [0.1, 1, 3.7]) {
    assert.equal(arribaDe(d, 1, e), MARGEN);
    for (let p = 1; p < 10; p++) assert.ok(Math.abs(arribaDe(d, p + 1, e) - abajoDe(d, p, e) - HUECO) < 1e-6);
  }
  assert.equal(d.alto, 8000);
});
caso('de ancho, solo lo que ocupan las que se ven', () => {
  const m = (p) => (p === 3 ? A3 : A4);
  assert.equal(anchoDelTramo([1, 2], 10, m), 600);
  assert.equal(anchoDelTramo([2, 3], 10, m), 1200);
  assert.equal(anchoDelTramo([10, 12], 10, m), 600);
});
caso('que pagina hay a una altura', () => {
  assert.equal(paginaEn(d, -500, 1), 1);
  assert.equal(paginaEn(d, 1e9, 1), 10);
  for (let p = 1; p <= 10; p++) {
    assert.equal(paginaEn(d, arribaDe(d, p, 1.3) + 1, 1.3), p);
    assert.equal(paginaEn(d, abajoDe(d, p, 1.3) - 1, 1.3), p);
  }
});
caso('las que se ven, con media vista de adelanto', () => {
  assert.deepEqual(tramoALaVista(d, arribaDe(d, 5, 1), 800, 1), [4, 6]);
  assert.deepEqual(tramoALaVista(d, 0, 800, 1), [1, 2]);
});
caso('la que se mira es la del centro; la actual no cambia mientras se vea entera', () => {
  const y5 = arribaDe(d, 5, 1);
  assert.equal(paginaQueSeMira(d, 5, y5 + 300, 800, 1), 5);
  assert.equal(paginaQueSeMira(d, 5, y5 + 500, 800, 1), 6);
  // Alejado, tres paginas a la vista: ir a la 4 no salta a la 5.
  const y = scrollPara(d, 4, 2600, 1);
  assert.equal(paginaQueSeMira(d, 4, y, 2600, 1), 4);
});
caso('ir a una pagina: centrada si cabe; si no, por su principio; o donde se estaba', () => {
  assert.equal(scrollPara(d, 1, 800 + HOLGURA_DE_ENCUADRE, 1), 0, 'la primera, ajustada a la vista, no se mueve');
  assert.equal(scrollPara(d, 5, 864, 1), arribaDe(d, 5, 1) - 32);
  assert.equal(scrollPara(d, 5, 700, 1), arribaDe(d, 5, 1) - HUECO);
  assert.equal(scrollPara(d, 5, 700, 2, 100), arribaDe(d, 5, 2) + 200);
});
caso('si solo cambia el tamaño de la ventana, se sigue por donde se iba, aunque la pagina quepa', () => {
  assert.equal(scrollPara(d, 1, 1200, 1, 68, true), arribaDe(d, 1, 1) + 68);
  assert.equal(scrollPara(d, 5, 1200, 0.5, -20, true), arribaDe(d, 5, 0.5) - 10);
  assert.equal(scrollPara(d, 1, 1200, 1, -500, true), 0, 'sin pasarse por arriba');
  assert.equal(scrollPara(d, 5, 864, 1, null, true), scrollPara(d, 5, 864, 1), 'sin sitio que guardar, como siempre');
});
caso('el zoom no pasa de lo que admite el navegador', () => {
  const largo = disponer(828, () => ({ width: 595, height: 842 }));
  const e = escalaMaxima(largo, 64);
  assert.ok(e < 64 && abajoDe(largo, 828, e) <= 30_000_000);
  assert.equal(escalaMaxima(d, 64), 64);
});
caso('documentos seguidos, planos como siempre, y manda lo que elija el usuario', () => {
  assert.equal(lecturaInicial('documento', null), true);
  assert.equal(lecturaInicial('plano', null), false);
  assert.equal(lecturaInicial('plano', '1'), true);
  assert.equal(lecturaInicial('documento', '0'), false);
});
console.log(`lecturaSeguida · ${casos} casos en verde`);
