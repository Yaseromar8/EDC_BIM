// Centro de giro como ACC (docs/visor/82): con ratón la rueda lo pone y presionar no lo mueve.
//   node --test frontend-react/src/utils/__tests__/pivotUnderPointer.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { installPivotUnderPointer } from '../pivotUnderPointer.js';

globalThis.Autodesk = { Viewing: { PROFILE_CHANGE_EVENT: 'perfil', GEOMETRY_LOADED_EVENT: 'geometria', MODEL_ADDED_EVENT: 'modelo' } };

function visor() {
  const escuchas = new Map(), delCanvas = new Map(), prefs = new Map([['wheelSetsPivot', false]]);
  const pivotes = [];
  const canvas = {
    addEventListener: (n, f) => delCanvas.set(n, f),
    removeEventListener: (n) => delCanvas.delete(n),
    getBoundingClientRect: () => ({ left: 0, top: 0 }),
  };
  const viewer = {
    canvas, model: { is2d: () => false },
    prefs: { get: k => prefs.get(k), set: (k, v) => prefs.set(k, v) },
    impl: { hitTest: () => ({ intersectPoint: { x: 1, y: 2, z: 3 } }) },
    navigation: { setPivotPoint: p => pivotes.push(p), setPivotSetFlag: () => {} },
    toolController: { getActiveToolName: () => 'orbit' },
    addEventListener: (n, f) => escuchas.set(n, f),
    removeEventListener: (n) => escuchas.delete(n),
  };
  return { viewer, escuchas, delCanvas, prefs, pivotes };
}

test('como ACC: la rueda pone el centro y presionar no lo mueve', () => {
  const v = visor();
  const quitar = installPivotUnderPointer(v.viewer, { ruedaPoneElCentro: true });
  assert.equal(v.prefs.get('wheelSetsPivot'), true);
  assert.equal(v.delCanvas.has('mousedown'), false, 'presionar ya no pone el centro');
  assert.equal(v.delCanvas.has('touchstart'), true, 'en táctil sigue igual');
  // El perfil de LMV al cargar otro modelo la apaga: se vuelve a encender.
  v.prefs.set('wheelSetsPivot', false);
  v.escuchas.get('perfil')();
  assert.equal(v.prefs.get('wheelSetsPivot'), true);
  v.prefs.set('wheelSetsPivot', false);
  v.escuchas.get('modelo')();
  assert.equal(v.prefs.get('wheelSetsPivot'), true);
  quitar();
  assert.equal(v.prefs.get('wheelSetsPivot'), false, 'la limpieza la deja como estaba');
  assert.equal(v.escuchas.size, 0);
});

test('sin la opción (visores 4D): como antes, presionar pone el centro', () => {
  const v = visor();
  installPivotUnderPointer(v.viewer);
  assert.equal(v.prefs.get('wheelSetsPivot'), false);
  assert.equal(v.delCanvas.has('mousedown'), true);
  v.delCanvas.get('mousedown')({ button: 0, clientX: 5, clientY: 5 });
  assert.equal(v.pivotes.length, 1);
});
