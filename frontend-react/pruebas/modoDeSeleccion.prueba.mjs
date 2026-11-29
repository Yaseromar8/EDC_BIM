/**
 * Modo de selección según el formato del frente (docs/rendimiento/11).
 *
 *     node frontend-react/pruebas/modoDeSeleccion.prueba.mjs
 *
 * Ejecuta las funciones REALES de lib/modoDeSeleccion.js con un visor de mentira que guarda su preferencia y su
 * selector como el de Autodesk. Lo que no puede pasar: que un frente solo de Revit cambie de modo (0, como siempre),
 * ni que quede el modo que el navegador tuviera guardado.
 */
const M = await import('../src/lib/modoDeSeleccion.js');

let fallos = 0, total = 0;
const ok = (n, c, d = '') => { total++; if (c) console.log(`  ok   ${n}`); else { fallos++; console.log(`  FALLA ${n}${d ? '  → ' + d : ''}`); } };

function visor(nombres, guardado = 0) {
    const v = { pref: guardado, selector: null, sets: 0 };
    v.getAllModels = () => nombres.map(n => ({ getDocumentNode: () => ({ getModelName: () => n }) }));
    v.prefs = { get: k => (k === 'selectionMode' ? v.pref : undefined), set: (k, x) => { if (k === 'selectionMode') { v.pref = x; v.sets++; } } };
    v.impl = { selector: { setSelectionMode: x => { v.selector = x; } } };
    return v;
}

console.log('\nFormato');
ok('.nwc y .NWD son Navisworks', M.esModeloDeNavisworks('PL-100010.nwc') && M.esModeloDeNavisworks('HOSPITAL.NWD'));
ok('.rvt, .ifc, .dwg y nombres raros no lo son',
    !['DRENAJE.rvt', 'm.ifc', 'p.dwg', '', null, 'archivo.nwc.rvt', 'nwc'].some(M.esModeloDeNavisworks));

console.log('\nFrentes');
{
    const v = visor(['DRENAJE_SECTOR1.rvt', 'CANAL.rvt']);
    ok('solo Revit → modo 0, el de siempre', M.ajustarModoDeSeleccion(v) === 0 && v.pref === 0 && v.selector === 0);
    ok('si ya estaba en 0, la preferencia no se reescribe', v.sets === 0);
}
{
    const v = visor(['100017-CNSG001-131-ZZ-MD-PL-100010.nwc']);
    ok('un NWC → modo 2 (el elemento, como Navisworks)', M.ajustarModoDeSeleccion(v) === 2 && v.pref === 2 && v.selector === 2);
}
{
    const v = visor(['ESTRUCTURAS.rvt', 'PL.nwc']);
    ok('Revit + NWC → modo 2', M.ajustarModoDeSeleccion(v) === 2);
}
{
    const v = visor(['DRENAJE.rvt'], 1);
    ok('un 1 guardado en el navegador (selecciona «Model» entero en Revit) se corrige a 0', M.ajustarModoDeSeleccion(v) === 0 && v.pref === 0);
}
{
    const v = visor([], 1);
    ok('sin modelos no se toca nada', M.ajustarModoDeSeleccion(v) === null && v.pref === 1 && v.selector === null);
}
ok('sin visor no revienta', M.ajustarModoDeSeleccion(null) === null && M.ajustarModoDeSeleccion(undefined) === null);
{
    const v = visor(['x.nwc']);
    v.getAllModels = () => [{ getDocumentNode: () => { throw new Error('sin nodo'); } }];
    ok('un modelo sin nodo de documento cuenta como no-Navisworks', M.ajustarModoDeSeleccion(v) === 0);
}

console.log('\nAl cargar un modelo');
{
    const oyentes = {};
    const win = { addEventListener: (n, f) => { oyentes[n] = f; }, removeEventListener: (n, f) => { if (oyentes[n] === f) delete oyentes[n]; } };
    const quitar = M.instalarModoDeSeleccion(win);
    win.NOP_VIEWER = visor(['DRENAJE.rvt'], 1);
    oyentes['viewer-model-loaded']();
    ok('«viewer-model-loaded» ajusta el visor activo (Revit → 0)', win.NOP_VIEWER.pref === 0);
    win.NOP_VIEWER = visor(['DRENAJE.rvt', 'PL.nwc']);
    oyentes['viewer-model-loaded']();
    ok('al llegar el NWC al frente → 2', win.NOP_VIEWER.pref === 2);
    quitar();
    ok('se puede desinstalar', !oyentes['viewer-model-loaded']);
}

console.log(`\n${total - fallos} de ${total} pasan.`);
process.exit(fallos ? 1 : 0);
