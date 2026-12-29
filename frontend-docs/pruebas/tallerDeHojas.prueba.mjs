// El taller de hojas del lector (docs/archivos/33): que se adelanta, en que orden, cuando espera y que se suelta.
// pdf.js y los lienzos son de mentira: aqui se prueba la cola y la memoria, no el dibujo.
import assert from 'node:assert/strict';
import { crearTaller, hojasQueAdelantar, registroVigente, soloLoQueCae, pesoDelContenido } from '../src/utils/tallerDeHojas.js';

const duerme = (ms) => new Promise((r) => setTimeout(r, ms));
// Hasta que se cumpla (o 3 s): el orden y el resultado no pueden depender de lo rapido que vaya la maquina.
const hasta = async (f) => { const t = Date.now(); while (!f() && Date.now() - t < 3000) await duerme(5); };
let casos = 0;
const caso = async (nombre, f) => { await f(); casos += 1; console.log('  ok ·', nombre); };

const vivos = new Set();
const crearLienzo = () => {
  const l = { width: 0, height: 0, getContext: () => ({ fillRect() {}, drawImage() {} }) };
  vivos.add(l);
  return l;
};
// Una hoja de mentira: `render` tarda `ms`, se puede cancelar y pregunta por `onContinue` a cada tramo, como pdf.js.
function pdfFalso({ paginas = 20, ms = 10, contenido = 0, trazos = 5000 } = {}) {
  const hechos = [], limpias = [], paginasHechas = new Map();
  const pagina = (n) => {
    if (paginasHechas.has(n)) return paginasHechas.get(n);
    const p = {
      n, rotate: 0, recordedBBoxes: null, objs: [], _intentStates: new Map(),
      getViewport: ({ scale, rotation = 0 }) => ({ width: 800 * scale, height: 600 * scale, scale, rotation }),
      render(op) {
        let rechazar, cancelado = false;
        const t = { onContinue: null, cancel() { if (!cancelado) { cancelado = true; if (op.recordOperations) p.recordedBBoxes = { aMedias: true }; const e = new Error('x'); e.name = 'RenderingCancelledException'; rechazar(e); } } };
        t.promise = new Promise((ok, no) => {
          rechazar = no;
          let tramos = 3;
          const tramo = () => {
            if (cancelado) return;
            if (tramos-- > 0) { const seguir = () => setTimeout(tramo, ms / 3); t.onContinue ? t.onContinue(seguir) : seguir(); return; }
            p._intentStates.set('d', { operatorList: { fnArray: { length: trazos } } });
            if (contenido) p.objs = [['img', { width: contenido, height: 1 }]];
            if (op.recordOperations) p.recordedBBoxes = { entero: true };
            hechos.push(n);
            ok();
          };
          setTimeout(tramo, 0);
        });
        return t;
      },
      cleanup() { limpias.push(n); p.objs = []; p._intentStates.clear(); return true; },
    };
    paginasHechas.set(n, p);
    return p;
  };
  return { numPages: paginas, getPage: async (n) => pagina(n), hechos, limpias, pagina };
}
const medida = () => ({ base: { width: 800, height: 600 }, escala: 1, giro: 0 });

await caso('que hojas se adelantan: hacia donde se va, la otra y la segunda', () => {
  assert.deepEqual(hojasQueAdelantar(5, 20, 1), [6, 4, 7]);
  assert.deepEqual(hojasQueAdelantar(5, 20, -1), [4, 6, 3]);
  assert.deepEqual(hojasQueAdelantar(1, 20, 1), [2, 3]);
  assert.deepEqual(hojasQueAdelantar(1, 1, 1), []);
});

await caso('la siguiente va antes que las miniaturas, y estas antes que la anterior', async () => {
  const pdf = pdfFalso(), t = crearTaller(pdf, { crearLienzo });
  t.irA(5);
  t.adelantar([6, 4, 7], 0, medida);
  t.pedirMini(12, () => {});
  await hasta(() => t.hoja(7));
  assert.deepEqual(pdf.hechos, [6, 12, 4, 7]);
  assert.ok(t.hoja(6) && t.hoja(4) && t.hoja(7));
});

await caso('espera mientras el lector esta ocupado, y sigue despues', async () => {
  const pdf = pdfFalso(), t = crearTaller(pdf, { crearLienzo });
  let ocupado = true;
  t.ocupado = () => ocupado;
  t.adelantar([2], 0, medida);
  await duerme(150);
  assert.equal(pdf.hechos.length, 0);
  ocupado = false;
  await hasta(() => t.hoja(2));
  assert.deepEqual(pdf.hechos, [2]);
});

await caso('si el gesto llega a medio dibujado, el dibujado espera entre tramos', async () => {
  const pdf = pdfFalso({ ms: 90 }), t = crearTaller(pdf, { crearLienzo });
  let ocupado = false;
  t.ocupado = () => ocupado;
  t.adelantar([2], 0, medida);
  await duerme(45);
  ocupado = true;
  await duerme(200);
  assert.equal(pdf.hechos.length, 0);
  ocupado = false;
  await hasta(() => t.hoja(2));
  assert.deepEqual(pdf.hechos, [2]);
});

await caso('ir a otra hoja corta lo que se adelantaba y olvida lo pendiente', async () => {
  const pdf = pdfFalso({ ms: 60 }), t = crearTaller(pdf, { crearLienzo });
  t.adelantar([2, 3], 0, medida);
  await duerme(30);
  t.irA(9);
  await duerme(250);
  assert.deepEqual(pdf.hechos, []);
  assert.equal(t.hoja(2), null);
});

await caso('una miniatura cortada por el camino se repite despues', async () => {
  const pdf = pdfFalso({ ms: 60 }), t = crearTaller(pdf, { crearLienzo });
  let llego = 0;
  t.pedirMini(3, () => { llego += 1; });
  await duerme(30);
  t.irA(9);
  await hasta(() => llego);
  assert.equal(llego, 1);
});

await caso('la miniatura que sale de la vista deja de pedirse; la de una hoja dibujada es gratis', async () => {
  const pdf = pdfFalso(), t = crearTaller(pdf, { crearLienzo });
  let ocupado = true, llego = 0;
  t.ocupado = () => ocupado;
  t.pedirMini(3, () => { llego += 1; });
  t.pedirMini(4, () => { llego += 1; });
  t.olvidarMini(3);
  t.guardarHoja(4, 0, { width: 800, height: 600 }, { width: 800, height: 600 });
  assert.equal(llego, 1);
  ocupado = false;
  await duerme(150);
  assert.deepEqual(pdf.hechos, []);
});

await caso('un registro de trazos a medias no se usa nunca', async () => {
  const pdf = pdfFalso({ ms: 60 }), t = crearTaller(pdf, { crearLienzo });
  t.adelantar([2], 0, medida);
  await duerme(30);
  t.irA(9);
  await duerme(80);
  assert.equal(registroVigente(pdf.pagina(2), 0), null);
  assert.equal(pdf.pagina(2).recordedBBoxes, null);
  t.irA(1);
  t.adelantar([2], 0, medida);
  await hasta(() => t.hoja(2));
  assert.ok(registroVigente(pdf.pagina(2), 0));
  assert.equal(registroVigente(pdf.pagina(2), 90), null, 'no vale para otro giro');
});

await caso('solo se registran las hojas densas', async () => {
  const pdf = pdfFalso({ trazos: 100 }), t = crearTaller(pdf, { crearLienzo });
  pdf.pagina(1)._intentStates.set('d', { operatorList: { fnArray: { length: 100 } } });
  t.registrar(1, medida);
  await duerme(120);
  assert.deepEqual(pdf.hechos, []);
});

await caso('se conserva el contenido de unas pocas hojas; al pasar del tope se suelta el de las mas lejanas', () => {
  const pdf = pdfFalso(), t = crearTaller(pdf, { crearLienzo });
  t.irA(12);
  for (let n = 1; n <= 12; n++) t.anotarContenido(n, pdf.pagina(n));
  const { abiertas } = t.estado();
  assert.ok(abiertas.includes(12) && abiertas.length === 8, String(abiertas));
  assert.ok(!abiertas.includes(1) && abiertas.includes(11));
});

await caso('llegar por la imagen guardada a una hoja ya soltada la vuelve a leer, para poder acercar', async () => {
  const pdf = pdfFalso(), t = crearTaller(pdf, { crearLienzo });
  t.registrar(3, medida);
  await hasta(() => pdf.hechos.length);
  assert.deepEqual(pdf.hechos, [3]);
  pdf.pagina(3).cleanup();
  t.registrar(3, medida);
  await hasta(() => pdf.hechos.length > 1);
  assert.deepEqual(pdf.hechos, [3, 3]);
  t.registrar(3, medida);                 // ya leida y anotada: nada que hacer
  await duerme(120);
  assert.deepEqual(pdf.hechos, [3, 3]);
});

await caso('si las de al lado pesan demasiado, tambien se sueltan', async () => {
  const pdf = pdfFalso(), t = crearTaller(pdf, { crearLienzo, contenidoAMano: 1000 });
  for (const n of [5, 6]) pdf.pagina(n).objs = [['i', { width: 1000, height: 1 }]];
  assert.equal(pesoDelContenido(pdf.pagina(5)), 4000);
  t.irA(5);
  t.anotarContenido(6, pdf.pagina(6));
  t.anotarContenido(5, pdf.pagina(5));
  assert.deepEqual(t.estado().abiertas, [5]);
});

await caso('el almacen tiene tope: sale la que hace mas que no se mira', () => {
  const t = crearTaller(pdfFalso(), { crearLienzo, pixelesDelAlmacen: 1000 });
  const hoja = { width: 20, height: 20 }, base = { width: 20, height: 20 };
  t.guardarHoja(1, 0, hoja, base);
  t.guardarHoja(2, 0, hoja, base);
  t.hoja(1);
  t.guardarHoja(3, 0, hoja, base);
  assert.ok(t.hoja(1) && t.hoja(3));
  assert.equal(t.hoja(2), null);
});

await caso('bajando: si la nueva ya esta dibujada, la vecina que iba a medias sigue', async () => {
  const pdf = pdfFalso({ ms: 60 }), t = crearTaller(pdf, { crearLienzo });
  t.guardarHoja(2, 0, { width: 800, height: 600 }, { width: 800, height: 600 });
  t.adelantar([3], 0, medida);
  await duerme(30);
  t.irA(2, 0);
  await hasta(() => t.hoja(3));
  assert.deepEqual(pdf.hechos, [3]);
});

await caso('las que se ven no se sueltan aunque el almacen se llene, y se avisa de cada hoja nueva', () => {
  const t = crearTaller(pdfFalso(), { crearLienzo, pixelesDelAlmacen: 1000 }), avisos = [];
  const dejar = t.alHaberHoja((p) => avisos.push(p));
  const hoja = { width: 20, height: 20 };
  t.mirando = new Set([1]);
  for (const p of [1, 2, 3, 4]) t.guardarHoja(p, 0, hoja, hoja);
  assert.ok(t.hoja(1) && t.hoja(4) && !t.hoja(2));
  assert.deepEqual(avisos, [1, 2, 3, 4]);
  dejar();
  t.guardarHoja(5, 0, hoja, hoja);
  assert.equal(avisos.length, 4);
});

await caso('si se acerco despues, la vecina se repite a la resolucion que toca; si ya vale, no', async () => {
  const pdf = pdfFalso(), t = crearTaller(pdf, { crearLienzo });
  t.adelantar([2], 0, medida);
  await hasta(() => t.hoja(2));
  t.adelantar([2], 0, medida);
  await duerme(80);
  assert.deepEqual(pdf.hechos, [2]);
  t.adelantar([2], 0, () => ({ base: { width: 800, height: 600 }, escala: 2, giro: 0 }));
  await hasta(() => pdf.hechos.length > 1);
  await hasta(() => t.hoja(2).densidad === 2);
  assert.equal(t.hoja(2).densidad, 2);
});

await caso('al cerrar no queda ningun lienzo ocupando memoria', async () => {
  vivos.clear();
  const pdf = pdfFalso(), t = crearTaller(pdf, { crearLienzo });
  t.adelantar([2, 3, 4], 0, medida);
  await duerme(60);
  t.cerrar();
  await duerme(120);
  assert.equal([...vivos].filter((l) => l.width * l.height > 0).length, 0);
});

await caso('el filtro de zona deja pasar lo que toca la zona y nada mas', () => {
  const cajas = [[0, 0, 0.1, 0.1], [0.4, 0.4, 0.6, 0.6], [0.05, 0.05, 0.95, 0.95], null];
  const registro = { isEmpty: (i) => !cajas[i], minX: (i) => cajas[i][0], minY: (i) => cajas[i][1], maxX: (i) => cajas[i][2], maxY: (i) => cajas[i][3] };
  const pasa = soloLoQueCae(registro, { x0: 0.5, x1: 0.7, y0: 0.5, y1: 0.7 });
  assert.deepEqual([0, 1, 2, 3].map(pasa), [false, true, true, false]);
});

console.log(`tallerDeHojas · ${casos} casos en verde`);
