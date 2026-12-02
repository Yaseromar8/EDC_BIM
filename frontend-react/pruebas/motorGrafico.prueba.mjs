// Banco del MOTOR GRÁFICO (docs/rendimiento/22 §1.5, 2-dic-2026):
//   node frontend-react/pruebas/motorGrafico.prueba.mjs
//
//   · por defecto, el de siempre (WebGL) y sin tocar las opciones del motor;
//   · `?graficos=webgpu` lo enciende y se recuerda en ese navegador; `?graficos=webgl` lo borra;
//   · un valor raro o un almacenamiento roto no encienden nada;
//   · el visor lo elige ANTES de arrancar el motor y anota el motor que de verdad quedó.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CLAVE, POR_DEFECTO, motorGraficoPedido, elegirMotorGrafico } from '../src/lib/motorGrafico.js';

let pass = 0, fail = 0;
async function test(name, fn) {
  try { await fn(); pass++; console.log(JSON.stringify({ name, status: 'PASS' })); }
  catch (e) { fail++; console.log(JSON.stringify({ name, status: 'FAIL', error: e.stack })); }
}
const aqui = dirname(fileURLToPath(import.meta.url));
const almacen = (inicial = {}) => {
  const d = { ...inicial };
  return { getItem: k => (k in d ? d[k] : null), setItem: (k, v) => { d[k] = String(v); }, removeItem: k => { delete d[k]; }, d };
};

await test('por defecto: WebGL y las opciones del motor intactas', () => {
  assert.equal(POR_DEFECTO, 'webgl');
  const opciones = { env: 'AutodeskProduction2' };
  assert.equal(elegirMotorGrafico(opciones, '', almacen()), 'webgl');
  assert.deepEqual(opciones, { env: 'AutodeskProduction2' });
});

await test('?graficos=webgpu lo enciende, pide renderer webgpu y se recuerda', () => {
  const a = almacen();
  const opciones = {};
  assert.equal(elegirMotorGrafico(opciones, '?graficos=webgpu', a), 'webgpu');
  assert.equal(opciones.renderer, 'webgpu');
  assert.equal(a.d[CLAVE], 'webgpu');
  assert.equal(motorGraficoPedido('', a), 'webgpu', 'la siguiente visita sin parámetro sigue en WebGPU');
});

await test('?graficos=webgl vuelve al de siempre y borra lo recordado', () => {
  const a = almacen({ [CLAVE]: 'webgpu' });
  const opciones = {};
  assert.equal(elegirMotorGrafico(opciones, '?graficos=webgl', a), 'webgl');
  assert.equal(opciones.renderer, undefined);
  assert.equal(CLAVE in a.d, false);
});

await test('un valor raro en la dirección o en lo recordado no enciende nada', () => {
  assert.equal(motorGraficoPedido('?graficos=vulkan', almacen({ [CLAVE]: 'webgpu' })), 'webgl');
  assert.equal(motorGraficoPedido('', almacen({ [CLAVE]: 'WEBGPU' })), 'webgl');
});

await test('sin almacenamiento o con uno que falla: vale la dirección para esa carga', () => {
  const roto = { getItem() { throw new Error('x'); }, setItem() { throw new Error('x'); }, removeItem() { throw new Error('x'); } };
  assert.equal(motorGraficoPedido('?graficos=webgpu', roto), 'webgpu');
  assert.equal(motorGraficoPedido('', roto), 'webgl');
  assert.equal(motorGraficoPedido('?graficos=webgpu', null), 'webgpu');
});

await test('el visor elige el motor ANTES de arrancarlo y anota el que de verdad quedó', () => {
  const visor = readFileSync(join(aqui, '..', 'src/components/Viewer.jsx'), 'utf8');
  const elegir = visor.indexOf('elegirMotorGrafico(options');
  const arrancar = visor.indexOf('Autodesk.Viewing.Initializer(options');
  assert.ok(elegir > 0 && arrancar > elegir, 'elegirMotorGrafico va antes de Initializer');
  assert.match(visor, /window\.__motorGrafico = \{ pedido: motorGrafico, enUso: viewer\.impl\?\._useWebGPU/);
});

console.log(JSON.stringify({ resumen: `${pass}/${pass + fail}` }));
process.exit(fail ? 1 : 0);
