// Banco de lib/columnasADemanda.js (docs/rendimiento/21, paso 3 · E2).
//   node frontend-react/pruebas/columnasADemanda.prueba.mjs [fixture.json …]
//
// JUEZ: el normalizador de siempre con las filas COMPLETAS. Las mismas filas ESTRECHAS + todas las columnas pedidas
// después tienen que dar las MISMAS claves con los MISMOS valores, fila a fila (también los nombres sueltos).
// Sin argumentos usa un caso sintético con las trampas conocidas; con fixtures (generados con
// backend/inventario_columnas.py desde una base real: completas, estrechas, catálogo y respuestas) usa datos reales.
import { readFileSync } from 'node:fs';
import { crearNormalizador } from '../src/lib/inventoryNormalizers.js';
import { catalogoDelModelo, clavesAPedir, lotesDeClavesCrudas, escribirColumnas, ordenJsonb }
    from '../src/lib/columnasADemanda.js';

let ok = 0, mal = 0;
const caso = (n, c) => { if (c) ok++; else { mal++; console.error('FALLA:', n); } };
const cat = x => x;

function normalizar(filas) {
    const n = crearNormalizador(cat);
    for (const f of filas) n.fila(f);
    return n.fin().mappedData;
}

function comparar(nombre, { completas, estrechas, catalogo, respuestas }) {
    const juez = normalizar(completas);
    const filas = normalizar(estrechas);
    const catal = catalogoDelModelo(catalogo);
    const cargadas = new Set([...catal.values()].filter(c => c.base).map(c => c.clave));
    const todas = [...catal.keys()];
    const pedir = clavesAPedir(catal, cargadas, todas);
    escribirColumnas(filas, catal, pedir, respuestas, cargadas);
    let distintas = 0, ejemplo = null;
    for (let i = 0; i < juez.length; i++) {
        const a = juez[i], b = filas[i];
        const ka = Object.keys(a).sort(), kb = Object.keys(b).sort();
        const igual = ka.length === kb.length && ka.every((k, j) => k === kb[j] && a[k] === b[k]);
        if (!igual) {
            distintas += 1;
            if (!ejemplo) {
                const dif = [...new Set([...ka, ...kb])].filter(k => a[k] !== b[k]).slice(0, 5)
                    .map(k => `${k}: ${JSON.stringify(a[k])} ≠ ${JSON.stringify(b[k])}`);
                ejemplo = `${a.external_id}: ${dif.join(' | ')}`;
            }
        }
    }
    caso(`${nombre}: ${juez.length} filas idénticas (${distintas} distintas${ejemplo ? '; p. ej. ' + ejemplo : ''})`,
         juez.length === filas.length && distintas === 0);
    return { filas: juez.length, columnas: todas.length };
}

// ── Caso sintético con las trampas ──────────────────────────────────────────────────────────────────────────────
const fila = (ext, props) => ({ scope_id: 'F', source_lineage: 'urn:alephia:docs.lineage:x', source_urn: 'u',
    model_urn: 'u', external_id: ext, name: ext, properties: props });
// Grupos en orden jsonb (cortos primero), como los da el servidor.
const completas = [
    fila('e1', { 'Otros': { 'Volumen': '', 'Nota': 'a' }, 'Cotas': { 'Volumen': '3 m³', 'Anchura': '0.2' },
                 'Datos': { '03_05_DSI_CodigoDePartida1': '01.02', 'Datos Marca': 'M1', 'Marca': 'M2' },
                 'PROPERTY SETS': { 'Pset - Estado': 'OK', 'Pset - Color': 'rojo' }, 'Construcción': { 'Función': ['Ext', ' Int '] } }),
    fila('e2', { 'Otros': { 'Nota': '' }, 'Cotas': { 'Anchura': '' }, 'Construcción': { 'Función': 'Int' } }),
    fila('e3', { 'Datos': { '03_05_DSI_CodigoDePartida1': '01.03' } }),
];
for (const f of completas) {
    const orden = Object.keys(f.properties).sort(ordenJsonb);
    f.properties = Object.fromEntries(orden.map(g => [g, Object.fromEntries(Object.keys(f.properties[g]).sort(ordenJsonb)
        .map(k => [k, f.properties[g][k]]))]));
}
const esBase = (g, n) => /DSI_CodigoDePartida|^Volumen$|estado/i.test(n);
const estrechas = completas.map(f => ({ ...f, properties: Object.fromEntries(Object.entries(f.properties)
    .map(([g, d]) => [g, Object.fromEntries(Object.entries(d).filter(([n]) => esBase(g, n)))])
    .filter(([, d]) => Object.keys(d).length)) }));
const columnas = new Map();
for (const f of completas) for (const [g, d] of Object.entries(f.properties)) for (const n of Object.keys(d)) {
    const k = g + '::' + n;
    const e = columnas.get(k) || { grupo: g, nombre: n, n: 0, numericos: 0, ejemplos: [], base: esBase(g, n) };
    e.n += 1; columnas.set(k, e);
}
const catalogo = { version: 1, columnas: [...columnas.values()] };
const noBase = [...columnas.entries()].filter(([, c]) => !c.base).map(([k]) => k);
const respuestas = [[{ claves: noBase }, ...completas.map(f => {
    const presentes = {};
    noBase.forEach((k, j) => { const [g, n] = k.split('::'); if (f.properties[g] && n in f.properties[g]) presentes[j] = f.properties[g][n]; });
    return [f.external_id, presentes];
}).filter(l => Object.keys(l[1]).length)]];

comparar('sintético', { completas, estrechas, catalogo, respuestas });

const c = catalogoDelModelo(catalogo);
caso('dos crudos que se limpian igual son una sola columna', c.get('Datos::Marca').crudos.join() === 'Marca,Datos Marca');
caso('PROPERTY SETS se limpia como el normalizador', c.has('PROPERTY SETS::Color'));
caso('pedir una columna trae las del mismo nombre suelto', (() => {
    const p = clavesAPedir(c, new Set(), ['Otros::Nota']); return p.length === 1 && p[0] === 'Otros::Nota'; })());
caso('lo ya cargado no se pide', clavesAPedir(c, new Set(['Construcción::Función']), ['Construcción::Función']).length === 0);
caso('lo que el modelo no tiene no se pide', clavesAPedir(c, new Set(), ['Nada::X']).length === 0);
caso('lotes de 40 nombres crudos', lotesDeClavesCrudas(c, [...c.keys()], 2).every(l => l.length <= 2));
caso('orden jsonb: corto primero, luego bytes', ['Otros', 'Datos', 'Cotas', 'ÁB'].sort(ordenJsonb).join() === 'ÁB,Cotas,Datos,Otros');

// ── Fixtures reales ────────────────────────────────────────────────────────────────────────────────────────────
for (const ruta of process.argv.slice(2)) {
    const r = comparar(ruta.split(/[\\/]/).pop(), JSON.parse(readFileSync(ruta, 'utf8')));
    console.log(`  ${ruta.split(/[\\/]/).pop()}: ${r.filas} filas, ${r.columnas} columnas`);
}

console.log(`${ok}/${ok + mal}`);
process.exit(mal ? 1 : 0);
