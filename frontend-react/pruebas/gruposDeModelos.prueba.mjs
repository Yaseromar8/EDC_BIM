// Banco de lib/gruposDeModelos.js y de alternarVarios (docs/visor/84).
//   node frontend-react/pruebas/gruposDeModelos.prueba.mjs
import { especialidadDe, rotuloDe, agruparModelos, debeAgrupar, filtrarModelos, leerAbiertos, guardarAbiertos, OTROS, partesDelNombre }
    from '../src/lib/gruposDeModelos.js';
import { alternarVarios } from '../src/lib/conjuntosDeModelos.js';

let ok = 0, mal = 0;
const caso = (n, c) => { if (c) ok++; else { mal++; console.error('FALLA:', n); } };
const ids = s => (s instanceof Set ? [...s].sort().join(',') : String(s));

// Nombres reales de las obras (hospital de Sechura, drenaje de Talara) y los que no siguen la nomenclatura.
caso('RVT del hospital: ST', especialidadDe('100017-CNSG001-131-ZZ-MD-ST-100010.rvt') === 'ST');
caso('NWC y NWD: su código', especialidadDe('100017-CNSG001-131-ZZ-MD-PL-100010.nwc') === 'PL'
    && especialidadDe('100017-CNSG001-131-ZZ-MD-BM-100001.nwd') === 'BM');
caso('drenaje con @ y sufijo: HD', especialidadDe('500125-CSSP001-780-XX-DR-HD-011264@011268-ENCOFRADOS.rvt') === 'HD');
caso('otra nomenclatura (sexto campo numérico): Otros', especialidadDe('500125-SYP-ING -BIM-MOD-0112-0002.rvt') === OTROS);
caso('DWG sin campos: Otros', especialidadDe('PASTEADO_GENERAL.shared.dwg') === OTROS);
caso('vacío o nulo: Otros', especialidadDe('') === OTROS && especialidadDe(null) === OTROS);
caso('minúsculas se leen igual', especialidadDe('100017-cnsg001-131-zz-md-ar-100010.rvt') === 'AR');
caso('código de 4 letras no es especialidad', especialidadDe('1-2-3-4-5-ABCD-7.rvt') === OTROS);

caso('rótulo conocido', rotuloDe('ST') === 'ST · Estructuras');
caso('rótulo sin nombre inventado', rotuloDe('PL') === 'PL');
caso('rótulo de Otros', rotuloDe(OTROS) === 'Otros');

const m = (id, name) => ({ id, name, label: name.replace(/\.[a-z]+$/, ''), urn: 'u' + id });
const modelos = [
    m(1, '100017-CNSG001-131-ZZ-MD-PL-100010.nwc'),
    m(2, '100017-CNSG001-131-ZZ-MD-ST-100010.rvt'),
    m(3, 'PASTEADO_GENERAL.shared.dwg'),
    m(4, '100017-CNSG001-131-ZZ-MD-AR-100010.rvt'),
    m(5, '100017-CNSG001-131-ZZ-MD-ST-100020.rvt'),
    m(6, '100017-CNSG001-131-ZZ-MD-ZZ-100010.rvt'),
    m(7, '100017-CNSG001-131-ZZ-MD-ST-101010.rvt'),
];
const g = agruparModelos(modelos);
caso('orden de la obra; luego alfabético; Otros al final', g.map(x => x.codigo).join() === 'AR,ST,PL,ZZ,' + OTROS);
caso('dentro del grupo, el orden del frente', g.find(x => x.codigo === 'ST').modelos.map(x => x.id).join() === '2,5,7');
caso('ningún modelo se pierde ni se repite', g.reduce((n, x) => n + x.modelos.length, 0) === modelos.length);
caso('sin modelos: sin grupos', agruparModelos([]).length === 0 && agruparModelos(null).length === 0);

caso('un solo modelo: lista de siempre', !debeAgrupar(agruparModelos(modelos.slice(0, 1)), 1));
caso('dos modelos de dos especialidades: agrupa', debeAgrupar(agruparModelos(modelos.slice(0, 2)), 2));
caso('muchos y varias especialidades: agrupa', debeAgrupar(g, modelos.length));
caso('diez de una sola especialidad: un grupo (ST · Estructuras)', debeAgrupar(agruparModelos([1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(i => m(i, `100017-CNSG001-131-ZZ-MD-ST-1000${i}0.rvt`))), 10));
caso('todos sin la nomenclatura de la obra: lista de siempre', !debeAgrupar(agruparModelos([m(1, 'A.dwg'), m(2, 'B.dwg'), m(3, 'C.nwc')]), 3));

caso('buscar sin tildes ni mayúsculas', filtrarModelos([{ label: 'Topografía General' }], 'TOPOGRAFIA').length === 1);
caso('buscar por parte del código', filtrarModelos(modelos, 'st-1000').map(x => x.id).join() === '2,5');
caso('buscar vacío: todos', filtrarModelos(modelos, '  ').length === modelos.length);

// Cargar o descargar un grupo entero (una sola recarga) y nunca dejar el visor vacío.
const todos = modelos.map(x => ({ id: String(x.id) }));
caso('descargar un grupo desde «todos»', ids(alternarVarios(todos, null, ['2', '5', '7'], false)) === '1,3,4,6');
caso('cargar un grupo completa la selección', alternarVarios(todos, new Set(['1', '3', '4', '6']), ['2', '5', '7'], true) === null);
caso('cargar parte de un grupo', ids(alternarVarios(todos, new Set(['1']), ['2', '5'], true)) === '1,2,5');
const solo = new Set(['2', '5']);
caso('descargar el único grupo cargado: no hace nada', alternarVarios(todos, solo, ['2', '5'], false) === solo);
caso('ids numéricos valen igual', ids(alternarVarios(todos, null, [2, 5, 7], false)) === '1,3,4,6');

// Grupos abiertos por frente.
const almacen = new Map();
const mem = { getItem: k => (almacen.has(k) ? almacen.get(k) : null), setItem: (k, v) => almacen.set(k, v) };
caso('sin nada guardado: todos cerrados', leerAbiertos('F1', mem).size === 0);
guardarAbiertos('F1', new Set(['ST', 'AR']), mem);
caso('se recuerdan por frente', ids(leerAbiertos('F1', mem)) === 'AR,ST' && leerAbiertos('F2', mem).size === 0);
caso('almacén roto: cerrados, sin romper', leerAbiertos('F1', { getItem: () => '{roto' }).size === 0);

// Nombre recortado por el medio: lo que distingue un modelo de otro se ve siempre.
{
    const p = partesDelNombre('100017-CNSG001-131-ZZ-MD-ST-100010.rvt');
    caso('nomenclatura de la obra: el final es especialidad-número', p.inicio === '100017-CNSG001-131-ZZ-MD-' && p.final === 'ST-100010');
    caso('con sufijo y @ también', partesDelNombre('500125-CSSP001-780-XX-DR-HD-011264@011268-ENCOFRADOS').final === 'HD-011264@011268-ENCOFRADOS');
    caso('nombre corto: entero en el final', partesDelNombre('SOLIDO.dwg').inicio === '' && partesDelNombre('SOLIDO.dwg').final === 'SOLIDO');
    const largo = partesDelNombre('PASTEADO_GENERAL_DEL_CANAL.shared.dwg');
    caso('otro nombre largo: los últimos 12 siempre', largo.final === 'L_DEL_CANAL'.padStart(12, 'A').slice(-12) || largo.final.length === 12);
    caso('inicio + final = el nombre sin extensión', ['100017-CNSG001-131-ZZ-MD-ST-100010.rvt', 'PASTEADO_GENERAL_DEL_CANAL.dwg']
        .every(n => { const q = partesDelNombre(n); return q.inicio + q.final === n.replace(/\.[a-z0-9]+$/i, ''); }));
}

console.log(`${ok}/${ok + mal}`);
process.exit(mal ? 1 : 0);
