// Banco de lib/elementosDelInventario.js (docs/visor/81): una fila por elemento de Revit; las sumas de la tabla y el
// metrado por partida cuentan cada elemento UNA vez.
//   node frontend-react/pruebas/elementosDelInventario.prueba.mjs
import { porElemento, hayElementosConPiezas, piezasDe, filasQueTocan, clavesDePiezas, sinFilaEnLaSeleccion, CLAVE_ELEMENTO, PIEZAS } from '../src/lib/elementosDelInventario.js';
import * as Tabla from '../src/lib/inventoryTabla.js';
import * as Partidas from '../src/lib/planillaPartidas.js';
import { inventoryRowKey, markInventoryRevision, declararClavesEscritasEnSitio } from '../src/lib/inventoryIdentity.js';
import { refineInventorySelection } from '../src/lib/filtersCore.js';

let ok = 0, mal = 0;
const caso = (n, c, extra = '') => { if (c) ok++; else { mal++; console.error('FALLA:', n, extra); } };
const LIN = 'urn:adsk.wipprod:dm.lineage:AAAA';
const pieza = (ext, el, mas = {}) => ({ dbId: ext, external_id: ext, scope_id: 'F', source_lineage: LIN, source_urn: 'u1',
    element_key: JSON.stringify(['F', LIN, ext]), Name: 'Cartel SI-07', 'Datos::03_05_DSI_CodigoDePartida1': 'C.30.01',
    'Datos::03_06_DSI_Unidad1': 'und', 'Cotas::Longitud': '2 m', ...(el ? { [CLAVE_ELEMENTO]: el } : {}), ...mas });

// Un cartel en 2 piezas (materiales distintos), un tomacorriente en 3, un muro de una sola pieza y una fila sin el dato.
const filas = [
    pieza('7/0/0/0', '7/0', { 'Item::Material': 'NEGRO' }),
    pieza('7/0/0/1', '7/0', { 'Item::Material': 'BLANCO' }),
    pieza('7/1/0/0', '7/1', { 'Item::Material': 'Caucho', 'Datos::03_05_DSI_CodigoDePartida1': 'C.40.02', 'Cotas::Longitud': '0.1 m' }),
    pieza('7/1/0/1', '7/1', { 'Item::Material': 'Laminado', 'Datos::03_05_DSI_CodigoDePartida1': 'C.40.02', 'Cotas::Longitud': '0.1 m' }),
    pieza('7/1/0/2', '7/1', { 'Item::Material': '', 'Datos::03_05_DSI_CodigoDePartida1': 'C.40.02', 'Cotas::Longitud': '0.1 m' }),
    pieza('7/2/0/0', '7/2', { 'Item::Material': 'Concreto', 'Datos::03_05_DSI_CodigoDePartida1': 'C.20.01', 'Cotas::Longitud': '5 m' }),
    pieza('9/9', null, { 'Datos::03_05_DSI_CodigoDePartida1': 'C.20.01', 'Cotas::Longitud': '3 m' }),
];

const r = porElemento(filas);
caso('7 filas → 4 (2 elementos de varias piezas, 1 de una, 1 sin el dato)', r.filas.length === 4 && r.elementos === 2 && r.piezas === 5);
const [cartel, toma, muro, suelta] = r.filas;
caso('lo del elemento, una vez', cartel['Datos::03_05_DSI_CodigoDePartida1'] === 'C.30.01' && cartel['Cotas::Longitud'] === '2 m');
caso('lo de la pieza, listado', cartel['Item::Material'] === 'NEGRO · BLANCO' && toma['Item::Material'] === 'Caucho · Laminado');
caso('identidad propia del elemento', cartel.external_id === '7/0' && cartel.dbId === '7/0' && inventoryRowKey(cartel) === JSON.stringify(['F', LIN, '7/0']));
caso('identidad del elemento distinta de la de sus piezas', !filas.slice(0, 2).some(p => inventoryRowKey(p) === inventoryRowKey(cartel)));
caso('las piezas, ocultas (no son una columna)', Object.keys(cartel).every(k => k !== 'piezas') && piezasDe(cartel).length === 2 && cartel[PIEZAS].length === 2);
caso('una pieza sola o sin el dato: la misma fila', muro === filas[5] && suelta === filas[6] && piezasDe(muro)[0] === muro);
caso('hay elementos con piezas', hayElementosConPiezas(filas) && !hayElementosConPiezas([filas[5], filas[6]]));

// Las sumas de la tabla: la longitud del elemento se cuenta UNA vez.
const sumaPiezas = Tabla.calcular(filas, 'Cotas::Longitud', 'suma');
const sumaElementos = Tabla.calcular(r.filas, 'Cotas::Longitud', 'suma');
const total = x => Object.values(x.porUnidad || {}).reduce((a, b) => a + b, 0);
caso('Σ longitud por pieza (lo de antes): 2+2+0.1×3+5+3 = 12.3', Math.abs(total(sumaPiezas) - 12.3) < 1e-9, JSON.stringify(sumaPiezas));
caso('Σ longitud por elemento: 2+0.1+5+3 = 10.1', Math.abs(total(sumaElementos) - 10.1) < 1e-9, JSON.stringify(sumaElementos));
caso('recuento por elemento: 4', Tabla.calcular(r.filas, 'Name', 'recuento').porUnidad[''] === 4 && Tabla.calcular(filas, 'Name', 'recuento').porUnidad[''] === 7);

// El metrado por partida (el motor de siempre): «und» = 1 por elemento.
const dic = Partidas.diccionarioDSI(Object.keys(filas[0]));
const und = (fs) => Object.fromEntries(Partidas.partidasDe(fs, dic, inventoryRowKey).map(p => [p.codigo, p.elementos ?? p.n ?? p.cantidadElementos ?? p.filas?.length]));
const porPieza = Partidas.partidasDe(filas, dic, inventoryRowKey), porEl = Partidas.partidasDe(r.filas, dic, inventoryRowKey);
const cant = (ps, cod) => { const p = ps.find(x => x.codigo === cod); return p && (p.cantidad ?? p.total ?? p.valor); };
caso('metrado C.30.01 (cartel, und): 2 por pieza → 1 por elemento', cant(porPieza, 'C.30.01') === 2 && cant(porEl, 'C.30.01') === 1, JSON.stringify(und(filas)));
caso('metrado C.40.02 (tomacorriente, und): 3 → 1', cant(porPieza, 'C.40.02') === 3 && cant(porEl, 'C.40.02') === 1);
caso('metrado C.20.01 (muro + suelta): igual', cant(porPieza, 'C.20.01') === cant(porEl, 'C.20.01'));

// Selección en el 3D (sobre piezas) → filas de la vista: el elemento entra si alguna de sus piezas entra.
const seleccion = new Set([inventoryRowKey(filas[3])]);   // una pieza del tomacorriente
const tocan = filasQueTocan(r.filas, seleccion, filas, refineInventorySelection, inventoryRowKey);
caso('elegir una pieza en el 3D: sale su elemento', tocan.length === 1 && tocan[0] === toma);
// Elegir el elemento en el 3D manda su nodo y sus piezas: el nodo ES la fila del elemento, no «sin fila».
// (Medido en el hospital: el tarrajeo 1/11/0/9/46 mandaba 4 claves y la Planilla decía «1 sin fila».)
const clavesDe = f => [inventoryRowKey(f), String(f.dbId)];
const delTomacorriente = new Set([inventoryRowKey(toma), ...toma[PIEZAS].map(inventoryRowKey)]);
caso('nodo del elemento + sus 3 piezas: 0 sin fila', sinFilaEnLaSeleccion(delTomacorriente, [toma], clavesDe) === 0);
caso('una clave que no está en ninguna fila: 1 sin fila', sinFilaEnLaSeleccion(new Set([...delTomacorriente, 'otra']), [toma], clavesDe) === 1);
// Elegir la fila del lavamopas (medido): el 3D sube la selección a un Composite intermedio, «0/0/0/0/0/0/0», entre el
// elemento «0/0/0/0/0» y sus piezas. Es del elemento, no «sin fila».
caso('nodo intermedio del elemento: 0 sin fila', sinFilaEnLaSeleccion(new Set([...delTomacorriente, '7/1/0']), [toma], clavesDe) === 0);
caso('un nodo fuera del elemento sigue contando', sinFilaEnLaSeleccion(new Set([...delTomacorriente, '7/2/0']), [toma], clavesDe) === 1);
caso('sin selección: 0', sinFilaEnLaSeleccion(null, [toma], clavesDe) === 0);
// Filas de la vista → piezas: para editar o seleccionar lo que existe en el inventario.
const porClave = new Map(r.filas.map(f => [inventoryRowKey(f), f]));
const piezasClaves = clavesDePiezas([inventoryRowKey(toma), inventoryRowKey(muro)], porClave, inventoryRowKey);
caso('editar el elemento = editar sus piezas', piezasClaves.length === 4 && piezasClaves.includes(inventoryRowKey(filas[2])) && piezasClaves.includes(inventoryRowKey(filas[5])));

// Reutilizar la fila del elemento: filtrar o reabrir no la rehace; editar sí (nunca una fila vieja).
const r2 = porElemento(filas);
caso('mismas piezas: la misma fila del elemento', r2.filas[0] === cartel && r2.filas[1] === toma);
caso('otras piezas (una menos): otra fila', porElemento([filas[0], filas[1], filas[2], filas[3]]).filas[1] !== toma);
const editada = filas.map((f, i) => i === 1 ? { ...f, Status: 'Vaciado' } : f);   // como updateInventoryRows: fila nueva
const r3 = porElemento(editada);
caso('pieza editada (fila nueva): la fila del elemento se rehace', r3.filas[0] !== cartel && r3.filas[0].Status === 'Vaciado');
porElemento(filas); filas[0].Status = 'En sitio'; markInventoryRevision();   // la caché, con ESTAS piezas   // edición en sitio, con su revisión
caso('edición en sitio con revisión: se rehace', porElemento(filas).filas[0].Status === 'En sitio');
declararClavesEscritasEnSitio(['Derivado::Grupo']);
const r4 = porElemento(filas); filas[0]['Derivado::Grupo'] = 'G1'; filas[1]['Derivado::Grupo'] = 'G1';
const r5 = porElemento(filas);
caso('campo derivado escrito en sitio sin revisión: se lee de las piezas', r5.filas[0] === r4.filas[0] && r5.filas[0]['Derivado::Grupo'] === 'G1');
filas[1]['Derivado::Grupo'] = 'G2';
caso('… y si difiere entre piezas, se lista', porElemento(filas).filas[0]['Derivado::Grupo'] === 'G1 · G2');
delete filas[0].Status; delete filas[0]['Derivado::Grupo']; delete filas[1]['Derivado::Grupo']; markInventoryRevision();

// Rendimiento con el tamaño del hospital (151.000 piezas, 114.000 elementos).
const grande = [];
for (let i = 0; i < 151000; i++) { const el = Math.floor(i * 114000 / 151000); grande.push(pieza(`x/${i}`, `e/${el}`, { 'Item::Material': i % 2 ? 'A' : 'B' })); }
const t0 = performance.now(); const rg = porElemento(grande); const ms = performance.now() - t0;
console.log(`  151.000 piezas → ${rg.filas.length} filas en ${ms.toFixed(0)} ms`);
caso('151.000 piezas en < 1,5 s', ms < 1500);

console.log(`${ok}/${ok + mal} ${mal ? 'CON FALLAS' : 'OK'}`);
process.exit(mal ? 1 : 0);
