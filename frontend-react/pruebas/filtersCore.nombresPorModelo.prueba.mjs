// Los nombres de propiedad del índice de Filtros, por modelo (docs/visor/78). Juez: `knownPropertyNames` sobre todas
// las filas (el cálculo de siempre). Se compara el CONTENIDO (nombre -> ids), que es lo único que se usa.
//   node frontend-react/pruebas/filtersCore.nombresPorModelo.prueba.mjs
import { _nombresDePropiedad, _tramosConClavesGuardadas } from '../src/aps/utils/model.js';
import { knownPropertyNames } from '../src/lib/filterPropertyIdentity.js';
import { aplicarDerivados, ID_ESTADO, ID_CAPITULO } from '../src/lib/camposDerivados.js';   // declara sus claves en sitio

let ok = 0, mal = 0;
const caso = (n, c, extra = '') => { if (c) ok++; else { mal++; console.error('FALLA:', n, extra); } };
const plano = owners => JSON.stringify([...owners].map(([n, ids]) => [n, [...ids].sort()]).sort((a, b) => (a[0] < b[0] ? -1 : 1)));
const igualQueTodo = (filas, tramos) => plano(_nombresDePropiedad(filas, tramos)) === plano(knownPropertyNames(filas));

const modelo = (linaje, n, extra) => Array.from({ length: n }, (_, i) => ({
    dbId: `${linaje}-${i}`, source_urn: linaje, 'Datos::Estado': i % 2 ? 'A' : 'B', Estado: i % 2 ? 'A' : 'B', ...extra(i) }));
let A = modelo('LA', 50, i => ({ 'Cotas::Longitud': i }));
let B = modelo('LB', 40, i => ({ 'Otro::Estado': 'x', ...(i === 7 ? { 'Raro::Solo7': 1 } : {}) }));
let C = modelo('LC', 30, () => ({ 'Datos::Capítulo': 'c' }));
const tramosDe = (...bloques) => { let d = 0; return bloques.map(([clave, b]) => { const t = { clave, desde: d, hasta: d + b.length }; d += b.length; return t; }); };

let filas = [...A, ...B, ...C];
let tramos = tramosDe(['LA|1', A], ['LB|1', B], ['LC|1', C]);
caso('primera vez: igual que recorrer todo', igualQueTodo(filas, tramos));
caso('segunda vez (lo recordado): igual', igualQueTodo(filas, tramos));

// Quitar un modelo y volver a ponerlo (mismas filas, otra lista).
caso('sin B: igual', igualQueTodo([...A, ...C], tramosDe(['LA|1', A], ['LC|1', C])));
caso('sin B: no se guardan sus filas (su memoria se puede liberar)', (_nombresDePropiedad([...A, ...C], tramosDe(['LA|1', A], ['LC|1', C])), JSON.stringify(_tramosConClavesGuardadas()) === '["LA|1","LC|1"]'));
caso('B otra vez, en su sitio: igual', igualQueTodo(filas, tramos));

// Edición de la rejilla: una fila de B pasa a ser OTRO objeto, con una clave nueva.
B = B.map((f, i) => (i === 3 ? { ...f, 'Nuevo::Campo': 'v' } : f));
filas = [...A, ...B, ...C];
caso('edición con clave nueva (fila nueva): la clave aparece', igualQueTodo(filas, tramos) && _nombresDePropiedad(filas, tramos).get('Campo')?.has('Nuevo::Campo'));
// Y si la edición quita la única fila que tenía una clave (la fila 7 de B pasa a no tener «Raro::Solo7»):
B = B.map((f, i) => { if (i !== 7) return f; const { ['Raro::Solo7']: _, ...resto } = f; return resto; });
filas = [...A, ...B, ...C];
caso('edición que quita una clave (fila nueva): desaparece', igualQueTodo(filas, tramos) && !_nombresDePropiedad(filas, tramos).has('Solo7'));

// Campos de la Planilla escritos EN SITIO (mismas filas): aparecen y desaparecen.
const indice = { porCodigo: new Map([['01', { descripcion: 'X' }]]), porDescripcion: new Map(), ubicar: () => ({ tipo: 'fuera' }) };
aplicarDerivados(filas, { indice, items: [] });
caso('campos derivados escritos en sitio: aparecen', filas.every(f => ID_ESTADO in f) && igualQueTodo(filas, tramos));
caso('«Estado» de la Planilla cuenta para el alias', _nombresDePropiedad(filas, tramos).get('Estado frente al itemizado')?.has(ID_ESTADO));
filas[5][ID_CAPITULO] = 'cap';   // un capítulo en una sola fila
caso('un capítulo en una sola fila (en sitio): aparece', igualQueTodo(filas, tramos) && _nombresDePropiedad(filas, tramos).get('Capítulo')?.has(ID_CAPITULO));
aplicarDerivados(filas, null);   // sin itemizado: se quitan en sitio
caso('campos derivados quitados en sitio: desaparecen', igualQueTodo(filas, tramos) && !_nombresDePropiedad(filas, tramos).has('Estado frente al itemizado'));

// Tramos que no cuadran: el cálculo de siempre.
for (const [nombre, t] of [['hueco', [tramos[0], tramos[2]]], ['no llegan al final', tramos.slice(0, 2)], ['vacío', []], ['null', null],
                           ['tramo sin filas', [{ clave: 'Z', desde: 0, hasta: 0 }, ...tramos]]]) {
    caso(`tramos inválidos (${nombre}): igual`, igualQueTodo(filas, t));
}

// Misma clave de tramo con filas distintas (otra versión con la misma clave por error): se vuelve a mirar.
const A2 = modelo('LA', 50, () => ({ 'Distinto::Campo': 1 }));
const filas2 = [...A2, ...B, ...C];
caso('misma clave de tramo, otras filas: se vuelve a mirar', igualQueTodo(filas2, tramos) && _nombresDePropiedad(filas2, tramos).has('Campo'));

console.log(`${ok}/${ok + mal} ${mal ? 'CON FALLAS' : 'OK'}`);
process.exit(mal ? 1 : 0);
