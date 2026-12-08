/**
 * Filtros · resaltar las piezas de un valor al pasar el ratón (8-dic-2026, como Tandem;
 * docs/ux/TANDEM_REVISION_VISOR_08-dic-2026.md §2.1).
 *
 * Contrato: el puente usa la bandera de resaltado del visor (`highlightObjectNode` modo
 * simple) sobre las piezas del valor, espera un instante antes de pintar, no toca las
 * piezas seleccionadas, quita exactamente lo que puso, y no cambia ni la visibilidad,
 * ni la selección, ni los colores, ni la cámara.
 */
import assert from 'node:assert/strict';
import { mountFiltersRuntime } from '../src/lib/filterRuntimeBridge.js';
import { makeRuntimeFixture, microtasks, tick } from './filtersRuntime/fixture.mjs';

const esperar = ms => new Promise(r => setTimeout(r, ms));
const asentar = async () => { await microtasks(); await tick(); await microtasks(); };

function montar() {
    const f = makeRuntimeFixture({ count: 6, sources: ['m1', 'm2'] });
    const resaltadas = new Map(); // modelo -> Set(dbId)
    const llamadas = [];
    f.viewer.impl.highlightObjectNode = (model, id, on, simple) => {
        llamadas.push({ urn: model.getData().urn, id, on, simple });
        if (!resaltadas.has(model)) resaltadas.set(model, new Set());
        if (on) resaltadas.get(model).add(id); else resaltadas.get(model).delete(id);
    };
    const runtime = mountFiltersRuntime({ host: f.host, viewer: f.viewer, getIntent: () => f.state,
        models: () => f.models, ready: () => true });
    const pasar = detail => f.host.dispatchEvent(new CustomEvent('filtros-resaltar-valor', { detail }));
    const vivas = () => [...resaltadas].flatMap(([m, s]) => [...s].map(id => m.getData().urn + ':' + id)).sort();
    return { f, runtime, pasar, vivas, llamadas };
}

let casos = 0;
const caso = async (nombre, fn) => { await fn(); casos++; console.log('ok ·', nombre); };

await caso('resalta las piezas del valor en cada modelo, en modo simple, tras la espera', async () => {
    const { f, runtime, pasar, vivas, llamadas } = montar();
    await asentar();
    assert.equal(f.host.__filterResult.status, 'ready');
    const antes = f.calls.length;
    pasar({ propId: 'G::Estado', value: 'Ejecutado' });
    assert.deepEqual(vivas(), [], 'no pinta antes de la espera');
    await esperar(160);
    // Ejecutado = filas pares e0,e2,e4 -> dbIds 1,3,5, en los dos modelos
    assert.deepEqual(vivas(), ['m1:1', 'm1:3', 'm1:5', 'm2:1', 'm2:3', 'm2:5']);
    assert.ok(llamadas.every(l => l.simple === true), 'siempre modo simple');
    assert.equal(f.calls.length, antes, 'ni aisla, ni oculta, ni colorea, ni selecciona');
    pasar(null);
    assert.deepEqual(vivas(), [], 'al salir quita todo lo que puso');
    runtime.dispose();
});

await caso('cruzar filas deprisa no pinta nada', async () => {
    const { runtime, pasar, vivas, llamadas } = montar();
    await asentar();
    pasar({ propId: 'G::Estado', value: 'Ejecutado' });
    await esperar(30);
    pasar(null);
    pasar({ propId: 'G::Tipo', value: 'A' });
    await esperar(30);
    pasar(null);
    await esperar(200);
    assert.deepEqual(vivas(), []);
    assert.equal(llamadas.length, 0);
    runtime.dispose();
});

await caso('pasar de un valor a otro deja solo el segundo', async () => {
    const { runtime, pasar, vivas } = montar();
    await asentar();
    pasar({ propId: 'G::Estado', value: 'Ejecutado' });
    await esperar(160);
    pasar({ propId: 'G::Estado', value: 'Pendiente' });
    assert.deepEqual(vivas(), [], 'el primero se quita en el acto');
    await esperar(160);
    assert.deepEqual(vivas(), ['m1:2', 'm1:4', 'm1:6', 'm2:2', 'm2:4', 'm2:6']);
    runtime.dispose();
    assert.deepEqual(vivas(), [], 'desmontar Filtros no deja nada resaltado');
});

await caso('las piezas seleccionadas no se tocan', async () => {
    const { f, runtime, pasar, vivas, llamadas } = montar();
    await asentar();
    f.models[0].seleccion = [3];
    pasar({ propId: 'G::Estado', value: 'Ejecutado' });
    await esperar(160);
    assert.ok(!llamadas.some(l => l.urn === 'm1' && l.id === 3), 'ni se resalta ni se quita la seleccionada');
    assert.deepEqual(vivas(), ['m1:1', 'm1:5', 'm2:1', 'm2:3', 'm2:5']);
    pasar(null);
    assert.ok(!llamadas.some(l => l.urn === 'm1' && l.id === 3));
    assert.deepEqual(f.models[0].seleccion, [3], 'la selección sigue igual');
    runtime.dispose();
});

await caso('un valor desconocido o sin resultado no hace nada ni falla', async () => {
    const { runtime, pasar, vivas } = montar();
    await asentar();
    pasar({ propId: 'G::Estado', value: 'no-existe' });
    pasar({ propId: 'G::NoEsta', value: 'x' });
    await esperar(160);
    assert.deepEqual(vivas(), []);
    runtime.dispose();
});

await caso('un modelo que falla al resaltar no impide los demás ni la limpieza', async () => {
    const { f, runtime, pasar, vivas } = montar();
    await asentar();
    const original = f.viewer.impl.highlightObjectNode;
    f.viewer.impl.highlightObjectNode = (model, ...r) => {
        if (model.getData().urn === 'm1') throw new Error('modelo descargado');
        return original(model, ...r);
    };
    pasar({ propId: 'G::Estado', value: 'Ejecutado' });
    await esperar(160);
    assert.deepEqual(vivas(), ['m2:1', 'm2:3', 'm2:5']);
    pasar(null);
    assert.deepEqual(vivas(), []);
    runtime.dispose();
});

console.log(`\n${casos}/6 casos en verde`);
