// Banco de lib/seleccionVisible.js (docs/visor/79): lo elegido se dibuja por encima de todo, con lo que el visor tiene
// seleccionado; se rehace cuando llegan fragmentos nuevos; se quita al cambiar la selección o descargar el modelo.
//   node frontend-react/pruebas/seleccionVisible.prueba.mjs
let ok = 0, mal = 0;
const caso = (n, c, extra = '') => { if (c) ok++; else { mal++; console.error('FALLA:', n, extra); } };
const esperar = ms => new Promise(r => setTimeout(r, ms));

// Dobles mínimos del visor (lo que el módulo usa y nada más).
const EV = { AGGREGATE_SELECTION_CHANGED_EVENT: 'sel', MODEL_REMOVED_EVENT: 'quitado' };
globalThis.window = globalThis;
window.Autodesk = { Viewing: EV };
window.THREE = {
    MeshBasicMaterial: class { constructor(o) { Object.assign(this, o); } },
    Mesh: class { constructor(g, m) { this.geometry = g; this.material = m; this.matrix = { copy: (x) => { this.matrixDe = x; return this.matrix; } }; } },
};
function crearModelo(fragmentosPorDbId) {
    const geometria = new Map();
    return {
        fragmentosPorDbId, geometria,
        getInstanceTree: () => ({ enumNodeFragments: (dbId, cb) => (fragmentosPorDbId[dbId] || []).forEach(cb) }),
    };
}
function crearVisor() {
    const v = { escenas: new Map(), oyentes: new Map(), seleccion: [], materiales: [], invalidaciones: 0 };
    v.impl = {
        createOverlayScene: (n, m) => v.escenas.set(n, { material: m, mallas: [] }),
        removeOverlayScene: (n) => v.escenas.delete(n),
        addOverlay: (n, malla) => v.escenas.get(n).mallas.push(malla),
        clearOverlay: (n) => { v.escenas.get(n).mallas = []; },
        invalidate: () => { v.invalidaciones++; },
        getRenderProxy: (modelo, f) => ({ geometry: modelo.geometria.get(f) || null, matrixWorld: `M${f}` }),
        matman: () => ({ addMaterial: (n, m) => v.materiales.push(n) }),
    };
    v.getAggregateSelection = () => v.seleccion;
    v.addEventListener = (n, f) => v.oyentes.set(n, [...(v.oyentes.get(n) || []), f]);
    v.removeEventListener = (n, f) => v.oyentes.set(n, (v.oyentes.get(n) || []).filter(x => x !== f));
    v.emitir = (n, e = {}) => (v.oyentes.get(n) || []).forEach(f => f(e));
    v.seleccionar = (grupos) => { v.seleccion = grupos.map(([model, selection]) => ({ model, selection })); v.emitir(EV.AGGREGATE_SELECTION_CHANGED_EVENT); };
    return v;
}
const { crearSeleccionVisible } = await import('../src/lib/seleccionVisible.js');
const mallas = v => v.escenas.get('alephia-seleccion-visible')?.mallas || [];

// 1 · Se dibuja lo que el visor tiene seleccionado (la familia), no la parte que pidió la fila.
{
    const v = crearVisor();
    const m = crearModelo({ 17: [1, 2, 3], 19: [2] });   // 19 es una parte de la familia 17
    [1, 2, 3].forEach(f => m.geometria.set(f, `g${f}`));
    const sv = crearSeleccionVisible(v);
    v.seleccionar([[m, [17]]]);     // la fila pidió 19; el visor seleccionó la familia 17
    sv.mostrarSeleccion();
    caso('una malla por fragmento de lo seleccionado (la familia entera)', mallas(v).length === 3);
    const mat = v.escenas.get('alephia-seleccion-visible').material;
    caso('por encima de todo: sin prueba de profundidad y translúcida', mat.depthTest === false && mat.depthWrite === false && mat.transparent && mat.opacity < 1);
    caso('el material se registra en el visor', v.materiales.length === 1);
    caso('cada malla en su sitio (la matriz de su fragmento)', mallas(v).map(x => x.matrixDe).join() === 'M1,M2,M3');
    caso('la misma selección otra vez (otro aviso del visor): se queda', (v.emitir(EV.AGGREGATE_SELECTION_CHANGED_EVENT), mallas(v).length === 3));
    sv.dispose();
}

// 2 · SVF2: los fragmentos (y su geometría) llegan después; la capa se completa sola.
{
    const v = crearVisor();
    const m = crearModelo({ 17: [1, 2] });
    m.geometria.set(1, 'g1');
    const sv = crearSeleccionVisible(v);
    v.seleccionar([[m, [17]]]);
    sv.mostrarSeleccion();
    caso('al principio, solo lo que ya tiene geometría', mallas(v).length === 1);
    m.geometria.set(2, 'g2');
    m.fragmentosPorDbId[17].push(3);   // aparece un fragmento más
    m.geometria.set(3, 'g3');
    await esperar(700);
    caso('al llegar la cámara: la pieza entera', mallas(v).length === 3);
    sv.dispose();
}

// 2b · Con WebGPU no se dibuja la capa (2-dic-2026): la geometría del modelo en una capa congelaba el 3D.
{
    const v = crearVisor();
    v.impl._useWebGPU = true;
    const m = crearModelo({ 17: [1, 2] });
    [1, 2].forEach(f => m.geometria.set(f, `g${f}`));
    const sv = crearSeleccionVisible(v);
    v.seleccionar([[m, [17]]]);
    sv.mostrarSeleccion();
    await esperar(300);
    caso('con WebGPU: ni escena ni mallas superpuestas', !v.escenas.has('alephia-seleccion-visible') && mallas(v).length === 0);
    caso('...y la selección del visor sigue intacta', v.getAggregateSelection()[0]?.selection.join() === '17');
    sv.dispose();
}

// 3 · Se quita al cambiar la selección, al vaciarla o al descargar el modelo.
{
    const v = crearVisor();
    const m = crearModelo({ 17: [1], 30: [5] });
    m.geometria.set(1, 'g1'); m.geometria.set(5, 'g5');
    const sv = crearSeleccionVisible(v);
    v.seleccionar([[m, [17]]]); sv.mostrarSeleccion();
    v.seleccionar([[m, [30]]]);       // un clic en el 3D sobre otra pieza
    caso('otra selección: la capa se quita', mallas(v).length === 0);
    v.seleccionar([[m, [17]]]); sv.mostrarSeleccion();
    v.seleccionar([]);
    caso('selección vacía: la capa se quita', mallas(v).length === 0);
    v.seleccionar([[m, [17]]]); sv.mostrarSeleccion();
    v.emitir(EV.MODEL_REMOVED_EVENT, { model: m });
    caso('se descarga su modelo: la capa se quita', mallas(v).length === 0);
    // Y lo que estaba programado para completar la capa ya no la vuelve a dibujar.
    m.fragmentosPorDbId[17].push(9); m.geometria.set(9, 'g9');
    await esperar(700);
    caso('quitada, no se redibuja sola', mallas(v).length === 0);
    sv.dispose();
}

// 4 · Sin nada seleccionado no se dibuja nada; dispose deja el visor como estaba.
{
    const v = crearVisor();
    const sv = crearSeleccionVisible(v);
    sv.mostrarSeleccion();
    caso('sin selección: nada', mallas(v).length === 0);
    const m = crearModelo({ 17: [1] }); m.geometria.set(1, 'g1');
    v.seleccionar([[m, [17]]]); sv.mostrarSeleccion();
    sv.dispose();
    caso('dispose: escena quitada y sin oyentes', !v.escenas.has('alephia-seleccion-visible')
        && [...v.oyentes.values()].every(l => l.length === 0));
}

console.log(`${ok}/${ok + mal} ${mal ? 'CON FALLAS' : 'OK'}`);
process.exit(mal ? 1 : 0);
