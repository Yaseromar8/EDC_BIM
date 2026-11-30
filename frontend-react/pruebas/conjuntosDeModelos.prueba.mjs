// Banco de lib/conjuntosDeModelos.js (docs/visor/78).
//   node frontend-react/pruebas/conjuntosDeModelos.prueba.mjs
import { TODOS, modelosCargados, seleccionValida, seleccionInicial, conjuntoQueCoincide, alternarModelo, linajeDeModelo,
         leerSeleccion, guardarSeleccion } from '../src/lib/conjuntosDeModelos.js';

let ok = 0, mal = 0;
const caso = (n, c) => { if (c) ok++; else { mal++; console.error('FALLA:', n); } };
const ids = s => (s instanceof Set ? [...s].sort().join(',') : String(s));

const modelos = ['1', '2', '3', '4'].map(id => ({ id, name: 'M' + id, urn: 'u' + id }));
modelos.push({ id: 5, name: 'M5', urn: 'u5', itemId: 'urn:adsk.wipprod:dm.lineage:CINCO' });
const conjuntos = [
    { id: 10, nombre: 'Arquitectura', modelos: ['1', '2'], porDefecto: false },
    { id: 11, nombre: 'MEP', modelos: ['3', '4', '99'], porDefecto: true },   // 99 ya no existe
];

caso('null = todos, en su orden', modelosCargados(modelos, null).length === 5);
caso('un Set filtra y respeta el orden del frente', modelosCargados(modelos, new Set(['3', '1'])).map(m => m.id).join() === '1,3');
caso('ids numéricos y de texto valen igual', modelosCargados(modelos, new Set(['5'])).length === 1);

caso('selección válida: descarta lo que ya no existe', ids(seleccionValida(modelos, ['3', '99'])) === '3');
caso('selección sin nada que exista: todos (nunca visor vacío)', seleccionValida(modelos, ['98', '99']) === null);
caso('selección con todos: null', seleccionValida(modelos, ['1', '2', '3', '4', '5']) === null);
caso('no es lista: null', seleccionValida(modelos, 'x') === null);

caso('inicial: la propia guardada manda', ids(seleccionInicial({ modelos, conjuntos, guardada: ['1'] })) === '1');
caso('inicial: «todos» guardado manda sobre el por defecto', seleccionInicial({ modelos, conjuntos, guardada: TODOS }) === null);
caso('inicial: sin guardada, el por defecto del frente (sin lo que ya no existe)', ids(seleccionInicial({ modelos, conjuntos, guardada: undefined })) === '3,4');
caso('inicial: guardada que ya no existe -> por defecto', ids(seleccionInicial({ modelos, conjuntos, guardada: ['99'] })) === '3,4');
caso('inicial: sin nada, todos', seleccionInicial({ modelos, conjuntos: [], guardada: undefined }) === null);

caso('coincide: null -> TODOS', conjuntoQueCoincide(conjuntos, modelos, null) === TODOS);
caso('coincide: el conjunto exacto', conjuntoQueCoincide(conjuntos, modelos, new Set(['2', '1'])) === 10);
caso('coincide: ignora los modelos del conjunto que ya no existen', conjuntoQueCoincide(conjuntos, modelos, new Set(['3', '4'])) === 11);
caso('coincide: personalizado -> null', conjuntoQueCoincide(conjuntos, modelos, new Set(['1', '3'])) === null);

const a = alternarModelo(modelos, null, '2');
caso('descargar uno desde «todos»', ids(a) === '1,3,4,5');
caso('volver a cargarlo: todos otra vez (null)', alternarModelo(modelos, a, '2') === null);
const solo = new Set(['4']);
caso('descargar el último no hace nada', alternarModelo(modelos, solo, '4') === solo);

caso('linaje: itemId', linajeDeModelo(modelos[4]) === 'urn:adsk.wipprod:dm.lineage:CINCO');
caso('linaje: de la URN si no hay itemId', linajeDeModelo(modelos[0], u => 'L-' + u) === 'L-u1');
caso('linaje: sin forma de saberlo, null', linajeDeModelo(modelos[0]) === null && linajeDeModelo(modelos[0], () => { throw new Error(); }) === null);

const almacen = new Map(); const ls = { getItem: k => almacen.get(k) ?? null, setItem: (k, v) => almacen.set(k, v) };
caso('leer sin nada: undefined', leerSeleccion('F', ls) === undefined);
guardarSeleccion('F', new Set(['1', '3']), ls);
caso('guardar y leer una selección', JSON.stringify(leerSeleccion('F', ls).sort()) === '["1","3"]');
guardarSeleccion('F', null, ls);
caso('guardar «todos»', leerSeleccion('F', ls) === TODOS);
caso('otro frente no se mezcla', leerSeleccion('G', ls) === undefined);
almacen.set('alephia.modelosCargados.F', '{roto');
caso('dato roto: undefined', leerSeleccion('F', ls) === undefined);
caso('sin almacenamiento no falla', leerSeleccion('F', null) === undefined && (guardarSeleccion('F', null, null), true));

console.log(`${ok}/${ok + mal} ${mal ? 'CON FALLAS' : 'OK'}`);
process.exit(mal ? 1 : 0);
