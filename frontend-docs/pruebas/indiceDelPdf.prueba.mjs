// Donde se esta en el indice del PDF.
import assert from 'node:assert/strict';
import { actualesDelIndice } from '../src/utils/indiceDelPdf.js';

const indice = [{ pagina: 1 }, { pagina: null }, { pagina: 4 }, { pagina: 4 }, { pagina: 9 }, { pagina: 7 }];
assert.deepEqual(actualesDelIndice(indice, 4), [2, 3], 'todas las que empiezan en esta pagina');
assert.deepEqual(actualesDelIndice(indice, 6), [3], 'dentro de un apartado, el ultimo que empezo');
assert.deepEqual(actualesDelIndice(indice, 8), [5], 'un indice desordenado: manda la pagina, no el sitio');
assert.deepEqual(actualesDelIndice([{ pagina: 3 }], 2), [], 'antes del primero, ninguno');
assert.deepEqual(actualesDelIndice([], 1), []);
console.log('indiceDelPdf · 5 casos en verde');
