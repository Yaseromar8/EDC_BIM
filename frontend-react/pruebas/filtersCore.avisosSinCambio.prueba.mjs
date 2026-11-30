// Filtros ante los avisos del visor y del inventario (29-nov-2026, docs/visor/78; Filters reabierto con autorización
// del dueño): un aviso que no cambia nada de lo que decide el resultado NO recalcula, pero sí vuelve a aplicar el
// resultado vigente al visor; uno que sí cambia algo (Rosetta, inventario, modelos listos) recalcula como siempre.
// Y las claves de las filas solo se usan para validar una propiedad filtrada que no está en el esquema.
//   node frontend-react/pruebas/filtersCore.avisosSinCambio.prueba.mjs
import assert from 'node:assert/strict';
import { calculateFilterResult } from '../src/lib/filtersCore.js';
import { mountFiltersRuntime } from '../src/lib/filterRuntimeBridge.js';
import { markInventoryRevision } from '../src/lib/inventoryIdentity.js';
import { makeRuntimeFixture, microtasks, tick } from './filtersRuntime/fixture.mjs';

let pass = 0, fail = 0;
async function test(name, fn) {
    try { await fn(); pass++; console.log(JSON.stringify({ name, status: 'PASS' })); }
    catch (e) { fail++; console.log(JSON.stringify({ name, status: 'FAIL', error: e.stack })); }
}
const calculados = f => f.events.filter(e => e.name === 'filter-progress' && e.detail?.phase === 'calculated').length;
const aislados = f => f.calls.filter(c => c.op === 'isolate').length;

function montar(seleccion = { 'G::Estado': ['Ejecutado'] }) {
    const f = makeRuntimeFixture({ sources: ['m1', 'm2'] });
    f.state = { ...f.state, filterSelections: seleccion };
    const runtime = mountFiltersRuntime({ host: f.host, viewer: f.viewer, getIntent: () => f.state,
        models: () => f.models, ready: () => true });
    return { f, runtime };
}
const asentar = async () => { await microtasks(); await tick(); await microtasks(); };

for (const aviso of ['viewer-geometry-loaded', 'viewer-model-loaded', 'rosetta-ready', 'inventory-ready']) {
    await test(`${aviso} sin cambios: no recalcula, vuelve a aplicar el resultado vigente`, async () => {
        const { f, runtime } = montar();
        await asentar();
        const vigente = f.host.__filterResult;
        assert.equal(vigente.status, 'ready');
        const [c0, a0] = [calculados(f), aislados(f)];
        f.host.dispatchEvent(new CustomEvent(aviso));
        await asentar();
        assert.equal(calculados(f), c0, 'no debía recalcular');
        assert.equal(f.host.__filterResult, vigente, 'el resultado publicado es el mismo');
        assert.ok(aislados(f) > a0, 'debía volver a aplicar el aislamiento al visor');
        runtime.dispose();
    });
}

await test('Rosetta que cambia (un modelo indexa más piezas): recalcula', async () => {
    const { f, runtime } = montar();
    await asentar();
    const c0 = calculados(f);
    f.host.rosettaToDbId = { ...f.host.rosettaToDbId, m2: { ...f.host.rosettaToDbId.m2, e9: 99 } };
    f.host.dispatchEvent(new CustomEvent('rosetta-ready'));
    await asentar();
    assert.equal(calculados(f), c0 + 1);
    runtime.dispose();
});

await test('inventario nuevo (otra revisión): recalcula y el resultado cambia', async () => {
    const { f, runtime } = montar();
    await asentar();
    const c0 = calculados(f), antes = f.host.__filterResult.matches.length;
    f.host.postgresInventory = f.host.postgresInventory.filter(r => r.source_urn === 'm1');
    markInventoryRevision();
    f.host.dispatchEvent(new CustomEvent('inventory-ready'));
    await asentar();
    assert.equal(calculados(f), c0 + 1);
    assert.ok(f.host.__filterResult.matches.length < antes);
    runtime.dispose();
});

await test('restaurando una vista v2: el aviso no toca nada (lo hace el restaurador)', async () => {
    const { f, runtime } = montar();
    await asentar();
    const [c0, a0] = [calculados(f), aislados(f)];
    f.host.__restaurandoVistaV2 = true;
    f.host.dispatchEvent(new CustomEvent('viewer-geometry-loaded'));
    await asentar();
    assert.deepEqual([calculados(f), aislados(f)], [c0, a0]);
    runtime.dispose();
});

await test('cambio de intención explícito (recalculate-filters con detalle): recalcula como siempre', async () => {
    const { f, runtime } = montar();
    await asentar();
    const c0 = calculados(f);
    f.host.dispatchEvent(new CustomEvent('recalculate-filters', { detail: { filterSelections: { 'G::Tipo': ['A'] } } }));
    await asentar();
    assert.equal(calculados(f), c0 + 1);
    runtime.dispose();
});

// Esperar al inventario que viene (docs/visor/78): con la marca puesta no se calcula; se publica PENDIENTE; al llegar
// el inventario (marca quitada + inventory-ready) se calcula UNA vez con todo lo pedido mientras tanto.
await test('inventario en camino: aplaza, publica pendiente, y calcula una vez al llegar con la intención acumulada', async () => {
    const { f, runtime } = montar();
    await asentar();
    const c0 = calculados(f);
    f.host.__inventarioEnCamino = Date.now();
    f.host.dispatchEvent(new CustomEvent('recalculate-filters', { detail: { filterSelections: { 'G::Tipo': ['A'] } } }));
    f.host.dispatchEvent(new CustomEvent('viewer-geometry-loaded'));
    f.host.dispatchEvent(new CustomEvent('recalculate-filters'));
    await asentar();
    assert.equal(calculados(f), c0, 'no debía calcular con el inventario viejo');
    assert.equal(f.host.__filterResult.status, 'pending');
    assert.equal(f.host.__filterResult.diagnostics[0].code, 'INVENTORY_PENDING');
    f.host.postgresInventory = f.host.postgresInventory.filter(r => r.source_urn === 'm1');
    markInventoryRevision();
    f.host.__inventarioEnCamino = 0;
    f.host.dispatchEvent(new CustomEvent('inventory-ready'));
    await asentar();
    assert.equal(calculados(f), c0 + 1, 'una sola vez al llegar');
    const r = f.host.__filterResult;
    assert.equal(r.status, 'ready');
    assert.deepEqual(runtime.controller.getState().filterSelections, { 'G::Tipo': ['A'] }, 'con lo pedido mientras esperaba');
    assert.ok(r.matches.every(m => m.modelUrn === 'm1'), 'con el inventario nuevo');
    runtime.dispose();
});

await test('marca vieja (más de 2 minutos): no se espera, se calcula', async () => {
    const { f, runtime } = montar();
    await asentar();
    const c0 = calculados(f);
    f.host.__inventarioEnCamino = Date.now() - 121000;
    f.host.dispatchEvent(new CustomEvent('recalculate-filters', { detail: { filterSelections: { 'G::Tipo': ['A'] } } }));
    await asentar();
    assert.equal(calculados(f), c0 + 1);
    assert.equal(f.host.__filterResult.status, 'ready');
    runtime.dispose();
});

await test('sin inventario nuevo (falló la recarga): al quitar la marca y pedir, se calcula con lo que hay', async () => {
    const { f, runtime } = montar();
    await asentar();
    f.host.__inventarioEnCamino = Date.now();
    f.host.dispatchEvent(new CustomEvent('recalculate-filters', { detail: { filterSelections: { 'G::Tipo': ['A'] } } }));
    await asentar();
    assert.equal(f.host.__filterResult.status, 'pending');
    f.host.__inventarioEnCamino = 0;
    f.host.dispatchEvent(new CustomEvent('recalculate-filters'));
    await asentar();
    assert.equal(f.host.__filterResult.status, 'ready');
    runtime.dispose();
});

// Validar propiedades: mismo veredicto que juntando siempre las claves de las filas.
await test('propiedad filtrada: en el esquema, solo en las filas, en ninguno, o sin valores', () => {
    const f = makeRuntimeFixture();
    f.host.postgresInventory.forEach(r => { r['Extra::Solo'] = 'x'; });
    const snap = f.snapshot();
    const calc = sel => calculateFilterResult({ ...f.state, filterSelections: sel }, snap, 1).status;
    assert.equal(calc({ 'G::Estado': ['Ejecutado'] }), 'ready', 'en el esquema');
    assert.equal(calc({ 'Extra::Solo': ['x'] }), 'ready', 'no está en el esquema pero sí en las filas');
    assert.equal(calc({ 'Nada::X': ['v'] }), 'invalid', 'en ninguno');
    assert.equal(calc({ 'Nada::X': [] }), 'ready', 'sin valores elegidos no se valida');
    assert.equal(calc({ 'Standard::Sources': ['m1'] }), 'ready', 'Sources siempre vale');
    assert.equal(calc({ 'G::Estado': ['Ejecutado'], 'Extra::Solo': ['x'], 'Nada::X': ['v'] }), 'invalid', 'mezcla');
});

console.log(JSON.stringify({ suite: 'filtersCore.avisosSinCambio', pass, fail }));
process.exit(fail ? 1 : 0);
