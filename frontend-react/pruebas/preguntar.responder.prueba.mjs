// Banco de Preguntar F1 (docs/visor/86 §6): las cifras de responder.js sobre un frente pequeño hecho a mano, con
// los números contados a ojo. Frase → entender → responder, como en el panel. Sin visor ni red.
// Uso: node frontend-react/pruebas/preguntar.responder.prueba.mjs
import { crearVocabulario, entender } from '../src/lib/preguntar/entender.js';
import { contextoDelFrente, facetasDelFrente, responder, canonicoDeNivel } from '../src/lib/preguntar/responder.js';

const ST = { urn: 'urn-st', name: 'PQT8-TAL-SEC1-XX-M3-ST-0001.rvt' };
const AR = { urn: 'urn-ar', name: 'PQT8-TAL-SEC1-XX-M3-AR-0001.rvt' };
const CAT = 'Standard::Revit Category', NIV = 'Restricciones::Nivel', NB = 'Restricciones::Nivel base',
    MARCA = 'Datos de identidad::Marca', PART = 'DSI::Codigo de partida', VOL = 'Cotas::Volumen';
let id = 0;
const fila = (m, props) => ({ source_urn: m.urn, dbId: ++id, external_id: `e${id}`, ...props });
const filas = [
    // ST: 4 columnas (nivel base), 1 sin nivel, 1 sin marca, 1 sin partida; 2 vigas, una duplicada encima de otra
    fila(ST, { [CAT]: 'Structural Columns', [NB]: 'Nivel 1', [MARCA]: 'C-1', [PART]: '01.01', [VOL]: '1.5 m³' }),
    fila(ST, { [CAT]: 'Structural Columns', [NB]: 'Nivel 1', [MARCA]: '', [PART]: '01.01', [VOL]: '1.5 m³' }),
    fila(ST, { [CAT]: 'Structural Columns', [NB]: 'NIVEL 2', [MARCA]: 'C-2', [PART]: '01.01', [VOL]: '2 m³' }),
    fila(ST, { [CAT]: 'Structural Columns', [MARCA]: 'C-3', [PART]: '', [VOL]: '2 m³' }),
    fila(ST, { [CAT]: 'Structural Framing', [NIV]: 'Nivel 2', [MARCA]: 'V-1', [PART]: '01.02', [VOL]: '0.75 m³' }),
    fila(ST, { [CAT]: 'Structural Framing', [NIV]: 'Nivel 2', [MARCA]: 'V-1', [PART]: '01.02', [VOL]: '0.75 m³' }),
    // AR: 3 muros (uno en «Nivle 1», mal escrito), 1 puerta
    fila(AR, { [CAT]: 'Walls', [NIV]: 'Nivel 1', [MARCA]: 'M1', [PART]: '02.01' }),
    fila(AR, { [CAT]: 'Walls', [NIV]: 'Nivle 1', [MARCA]: 'M2', [PART]: '02.01' }),
    fila(AR, { [CAT]: 'Walls', [NIV]: 'Nivel 2', [MARCA]: '', [PART]: '02.01' }),
    fila(AR, { [CAT]: 'Doors', [NIV]: 'Nivel 1', [MARCA]: 'P1', [PART]: '' }),
];
const claves = [CAT, NIV, NB, MARCA, PART, VOL];
const ctx = contextoDelFrente({ claves, modelos: [ST, AR] });
const vocab = crearVocabulario({ facetas: facetasDelFrente(filas, ctx), columnas: claves });
// Caja: las dos vigas (ids 5 y 6) en el mismo sitio; el resto, cada una en el suyo.
const cajaDe = f => (f.dbId === 5 || f.dbId === 6 ? '0,0,0,1000,200,300' : `caja${f.dbId}`);

const preguntar = (frase, parametro) => {
    const i = entender(frase, vocab);
    if (parametro) i.auditoria = { ...(i.auditoria || { tipo: 'vacio' }), parametro };
    return { i, r: responder(i, filas, ctx, { cajaDe }) };
};
const n = r => r.claves?.length ?? null;
const celdas = r => (r.tabla?.filas || []).map(f => f.celdas.join(' | '));

const casos = [
    ['¿Cuántas columnas hay?', ({ r }) => n(r) === 4],
    ['CUANTAS COLUNMAS AY EN EL NIVEL 1', ({ r }) => n(r) === 2],
    ['cuantos muros por nivel', ({ r }) => celdas(r).join(';') === 'Nivel 1 | 1;Nivle 1 | 1;Nivel 2 | 1'],
    // los tres muros: «Nivle 1» es el nivel 1 mal escrito y entra con él
    ['AISLA LOS MUROS DEL NIVEL 1 Y NIVEL 2', ({ r }) => n(r) === 3 && r.aislar === true],
    ['vigas de estrucutras', ({ r }) => n(r) === 2],
    ['suma el volumen de las columnas', ({ r }) => /^Volumen \(.*\): 7 m³ en 4 elementos\.$/.test(r.texto)],
    ['Volumen total por nivel', ({ r }) => celdas(r).includes('Nivel 1 | 4 | 3 m³') && celdas(r).includes('(sin valor) | 1 | 2 m³')],
    ['Columnas con Marca vacía', ({ r }) => n(r) === 1],
    ['MARCA VACIA', ({ r }) => n(r) === 2],
    ['parametro vacio', ({ r }) => !!r.pide && r.pide.tipo === 'parametro'],
    ['parametro vacio::Marca elegida', () => n(preguntar('parametro vacio', MARCA).r) === 2],
    ['Elementos sin nivel por modelo y categoría', ({ r }) => n(r) === 1 && celdas(r)[0] === 'ST · Estructuras | Structural Columns | 1'],
    ['SIN CODIGO DE PARTIDA', ({ r }) => n(r) === 2],
    // «Nivle 1» frente a «Nivel 1», y «NIVEL 2» frente a «Nivel 2»
    ['niveles mal escritos', ({ r }) => /^2 niveles escritos/.test(r.texto) && celdas(r).length === 4],
    // Fallo visto en PQT8 local (8-dic): una categoría que el frente no tiene, o una palabra desconocida, NO cuenta el frente
    ['cuantas tuberias ay', ({ r }) => n(r) === null && /no hay «tuberias»/.test(r.texto)],
    ['CUANTAS ZAPATAS', ({ r }) => n(r) === null && /no hay «zapatas»/.test(r.texto)],
    ['CUANTOS PERNOS', ({ r }) => n(r) === null && /No reconozco «pernos»/.test(r.texto)],
    ['cuantos elementos hay', ({ r }) => n(r) === 10],
    ['duplicados', ({ r }) => n(r) === 2 && /1 sitio con elementos duplicados: 2 elementos, 1 de más\./.test(r.texto)],
];

let ok = 0;
for (const [frase, comprobar] of casos) {
    const real = frase.split('::')[0];
    const res = preguntar(real);
    const bien = (() => { try { return comprobar(res); } catch { return false; } })();
    if (bien) ok++;
    else console.log(`✗ «${frase}»\n   intento: ${JSON.stringify({ a: res.i.accion, c: res.i.condiciones.map(c => [c.propId, c.valores]), g: res.i.agruparPor, campo: res.i.campo, au: res.i.auditoria })}\n   respuesta: ${res.r.texto}\n   tabla: ${JSON.stringify(celdas(res.r))}`);
}
console.log(`responder: ${ok}/${casos.length}`);

// Piezas
const piezas = [
    ['nivel: «NIVEL 01» = «Nivel 1» = «Primer Nivel»', canonicoDeNivel('NIVEL 01') === canonicoDeNivel('Nivel 1') && canonicoDeNivel('Primer Nivel') === canonicoDeNivel('Nivel 1')],
    ['nivel: «Nivel 1» ≠ «Nivel 2»', canonicoDeNivel('Nivel 1') !== canonicoDeNivel('Nivel 2')],
    ['contexto: dos columnas de nivel', ctx.clavesNivel.join(',') === `${NIV},${NB}`],
    ['contexto: partida', ctx.clavePartida === PART],
    ['contexto: disciplina', ctx.valorDe(filas[0], '@modelo') === 'ST · Estructuras' && ctx.valorDe(filas[6], '@modelo') === 'AR · Arquitectura'],
];
let pk = 0;
for (const [que, bien] of piezas) { if (bien) pk++; else console.log(`✗ ${que}`); }
console.log(`piezas: ${pk}/${piezas.length}`);
process.exitCode = ok === casos.length && pk === piezas.length ? 0 : 1;
