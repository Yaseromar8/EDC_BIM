// Perspectiva como ACC (docs/visor/82).
//   node --test frontend-react/src/utils/__tests__/perspectivaComoACC.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { installPerspectivaComoACC, tocaPerspectiva, LENTE_ACC } from '../perspectivaComoACC.js';

globalThis.Autodesk = { Viewing: { CAMERA_CHANGE_EVENT: 'camara', GEOMETRY_LOADED_EVENT: 'geometria', MODEL_ADDED_EVENT: 'modelo' } };

function visor({ perspectiva = false, viewType = 0, conModelo = true } = {}) {
  const escuchas = new Map(), llamadas = [], prefs = new Map([['viewType', viewType]]);
  const camara = { isPerspective: perspectiva };
  let pendiente = null;
  const reloj = { esperar: fn => (pendiente = fn), cancelar: () => (pendiente = null) };
  const viewer = {
    model: conModelo ? {} : null,
    prefs: { get: k => prefs.get(k), set: (k, v) => prefs.set(k, v) },
    navigation: {
      getCamera: () => camara,
      toPerspective: () => { camara.isPerspective = true; llamadas.push('perspectiva'); },
      setVerticalFov: (fov, ajustar) => llamadas.push(`lente ${fov} ${ajustar}`),
    },
    addEventListener: (n, f) => escuchas.set(n, f),
    removeEventListener: n => escuchas.delete(n),
  };
  // Dispara un evento y deja que la cámara «se quede quieta».
  const emitir = n => { escuchas.get(n)(); const fn = pendiente; pendiente = null; fn?.(); };
  return { viewer, escuchas, llamadas, camara, prefs, reloj, emitir };
}

test('«Predeterminada» pasa a «Perspectiva» y un NWC ortográfico abre en perspectiva con la lente de ACC', () => {
  const v = visor();
  installPerspectivaComoACC(v.viewer, v.reloj);
  assert.equal(v.prefs.get('viewType'), 2);
  v.emitir('modelo');
  assert.deepEqual(v.llamadas, ['perspectiva', `lente ${LENTE_ACC} true`]);
});

test('el botón de inicio devuelve la cámara ortográfica del modelo: vuelve a perspectiva', () => {
  const v = visor();
  installPerspectivaComoACC(v.viewer, v.reloj);
  v.emitir('modelo');
  v.camara.isPerspective = false;   // la casita restaura la cámara del NWC
  v.emitir('camara');
  assert.equal(v.llamadas.filter(x => x === 'perspectiva').length, 2);
});

test('solo cuando la cámara se queda quieta: durante el vuelo no se toca', () => {
  const v = visor();
  installPerspectivaComoACC(v.viewer, v.reloj);
  v.escuchas.get('camara')(); v.escuchas.get('camara')();   // en movimiento: nada todavía
  assert.deepEqual(v.llamadas, []);
});

test('si el usuario eligió «Ortográfica», o ya es perspectiva, no se toca', () => {
  for (const op of [{ viewType: 1 }, { perspectiva: true }]) {
    const v = visor(op);
    installPerspectivaComoACC(v.viewer, v.reloj);
    v.emitir('modelo'); v.emitir('camara');
    assert.deepEqual(v.llamadas, [], JSON.stringify(op));
    if (op.viewType === 1) assert.equal(v.prefs.get('viewType'), 1);
  }
  assert.equal(tocaPerspectiva(null, 0), false);
});

test('sin modelo todavía no cuenta', () => {
  const v = visor({ conModelo: false });
  installPerspectivaComoACC(v.viewer, v.reloj);
  v.emitir('camara');
  assert.deepEqual(v.llamadas, []);
});

test('la limpieza quita las escuchas', () => {
  const v = visor();
  const quitar = installPerspectivaComoACC(v.viewer, v.reloj);
  quitar();
  assert.equal(v.escuchas.size, 0);
});
