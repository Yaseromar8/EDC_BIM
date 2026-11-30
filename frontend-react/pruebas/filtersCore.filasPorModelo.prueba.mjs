// Las filas preparadas del índice de Filtros, por modelo (docs/visor/78). Juez: el mismo cálculo SIN tramos (todas las
// filas de una vez, como siempre). Se compara el resultado entero: recuentos, coincidencias, cobertura y hojas sin
// geometría. `datasetRevision` null: el índice se rehace en cada llamada y así se ejerce lo recordado por modelo.
//   node frontend-react/pruebas/filtersCore.filasPorModelo.prueba.mjs
import * as motor from '../src/aps/utils/model.js';
// Las hojas sin geometría (NON_RENDERABLE_LEAF) son de otro trabajo que puede no estar en el árbol: si no está, el
// caso se ejerce sin ellas.
const { calculateBucketsFromPostgres, _tramosConFilasPreparadas } = motor;
const NON_RENDERABLE_LEAF = motor.NON_RENDERABLE_LEAF;
import { crearFotoDeRosetta } from '../src/lib/fotoDeRosetta.js';

let ok = 0, mal = 0;
const caso = (n, c, extra = '') => { if (c) ok++; else { mal++; console.error('FALLA:', n, extra); } };
const props = ['Datos::Estado', 'Datos::Tipo'];
const calc = (filas, rosetta, tramos, sel = {}) => {
    const r = calculateBucketsFromPostgres(filas, props, sel, rosetta, [], null, props, tramos);
    return JSON.stringify(r, (k, v) => (v instanceof Set ? [...v].sort() : v instanceof Map ? [...v] : v));
};
const igual = (filas, rosetta, tramos, sel) => calc(filas, rosetta, tramos, sel) === calc(filas, rosetta, null, sel);

const L = l => `urn:adsk.wipprod:dm.lineage:${l}`;
const V = (l, v) => `urn:adsk.wipprod:fs.file:vf.${l}?version=${v}`;
const modelo = (urn, n, extra = () => ({})) => Array.from({ length: n }, (_, i) => ({
    dbId: `e${i}`, source_urn: urn, source_lineage: urn, scope_id: 'F', external_id: `e${i}`,
    'Datos::Estado': i % 3 ? 'Ejecutado' : 'Pendiente', 'Datos::Tipo': i % 2 ? 'A' : 'B', ...extra(i) }));
const dict = (n, salto = -1) => Object.fromEntries(Array.from({ length: n }, (_, i) => [`e${i}`, i === salto && NON_RENDERABLE_LEAF ? NON_RENDERABLE_LEAF : i + 1]));

const uA = V('AAA', 1), uB = V('BBB', 1), uC = V('CCC', 1);
let A = modelo(uA, 60), B = modelo(uB, 50), C = modelo(uC, 40, i => (i === 5 ? { _nodeType: 'instance' } : {}));
const tramosDe = (...bloques) => { let d = 0; return bloques.map(([clave, b]) => { const t = { clave, desde: d, hasta: d + b.length }; d += b.length; return t; }); };
const foto = crearFotoDeRosetta();
const fuente = { [uA]: dict(60), [uB]: dict(45, 3), [uC]: dict(30) };   // B: 5 sin resolver y una hoja sin geometría; C: 10 sin resolver
let [rosetta] = foto([fuente]);
let filas = [...A, ...B, ...C];
let tramos = tramosDe(['A|1', A], ['B|1', B], ['C|1', C]);

caso('primera vez: igual que sin tramos', igual(filas, rosetta, tramos));
caso('segunda vez (recordado): igual', igual(filas, rosetta, tramos));
caso('con un filtro activo: igual', igual(filas, rosetta, tramos, { 'Datos::Estado': ['Ejecutado'] }));

// Quitar un modelo (B): misma foto para A y C.
delete fuente[uB];
[rosetta] = foto([fuente]);
caso('quitar B: igual', igual([...A, ...C], rosetta, tramosDe(['A|1', A], ['C|1', C])));
caso('quitar B: no se guardan sus filas', JSON.stringify(_tramosConFilasPreparadas()) === '["A|1","C|1"]');

// El visor termina de indexar C (su mapa cambia): C se rehace, A no.
fuente[uB] = dict(45, 3);
fuente[uC] = dict(40);
[rosetta] = foto([fuente]);
caso('C termina de indexar: igual (los que estaban sin resolver ya resuelven)', igual(filas, rosetta, tramos));

// Edición de la rejilla: una fila de A es OTRO objeto con otro valor.
A = A.map((f, i) => (i === 2 ? { ...f, 'Datos::Estado': 'Nuevo' } : f));
filas = [...A, ...B, ...C];
caso('edición en la rejilla: igual (y el valor nuevo cuenta)', igual(filas, rosetta, tramos) && calc(filas, rosetta, tramos).includes('Nuevo'));

// Filas repetidas ENTRE modelos (misma URN en dos tramos): cuentan una vez, como siempre.
const repetidas = A.slice(0, 10);
const conRepetidas = [...A, ...B, ...repetidas];
caso('filas repetidas entre tramos: igual', igual(conRepetidas, rosetta, tramosDe(['A|1', A], ['B|1', B], ['R|1', repetidas])));
const coincidencias = (fs, t) => calculateBucketsFromPostgres(fs, props, {}, rosetta, [], null, props, t).matches.length;
caso('filas repetidas entre tramos: no añaden coincidencias (cuentan una vez)',
    coincidencias(conRepetidas, tramosDe(['A|1', A], ['B|1', B], ['R|1', repetidas])) === coincidencias([...A, ...B], tramosDe(['A|1', A], ['B|1', B]))
    && coincidencias(conRepetidas, null) === coincidencias([...A, ...B], null));

// Respaldo por linaje: el inventario es de la versión 1 y el visor tiene cargada la versión 2 del mismo documento.
const uA2 = V('AAA', 2);
const fuente2 = { [uA2]: dict(60), [uB]: dict(45, 3), [uC]: dict(40) };
const [rosetta2] = crearFotoDeRosetta()([fuente2]);
caso('respaldo por linaje (otra versión cargada): igual', igual(filas, rosetta2, tramos));
// Dos versiones del mismo documento a la vez: ambigüedad, nadie resuelve por linaje.
const [rosetta3] = crearFotoDeRosetta()([{ ...fuente2, [V('AAA', 3)]: dict(60) }]);
caso('dos versiones a la vez (ambiguo): igual', igual(filas, rosetta3, tramos));
// Y volver a la de antes: lo recordado no se confunde.
caso('otra vez con la Rosetta normal: igual', igual(filas, rosetta, tramos));

// Mapas que NO vienen de una foto (copias nuevas cada vez) y Rosetta vacía o nula.
caso('Rosetta sin foto: igual', igual(filas, structuredClone(fuente), tramos));
caso('Rosetta vacía: igual', igual(filas, {}, tramos));
caso('Rosetta nula: igual', igual(filas, null, tramos));

// Tramos que no cuadran: el cálculo de siempre.
caso('tramos inválidos: igual', igual(filas, rosetta, tramos.slice(0, 2)));

console.log(`${ok}/${ok + mal} ${mal ? 'CON FALLAS' : 'OK'}`);
process.exit(mal ? 1 : 0);
