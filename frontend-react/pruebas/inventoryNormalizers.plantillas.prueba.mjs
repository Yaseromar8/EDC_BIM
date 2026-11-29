// Banco del normalizador con PLANTILLAS (lib/inventoryNormalizers.js, docs/rendimiento/18).
//   node frontend-react/pruebas/inventoryNormalizers.plantillas.prueba.mjs
// Juez: el normalizador ANTERIOR (origin/main hasta el 29-nov-2026), copiado abajo literal. Tiene que salir lo mismo:
// mismas filas, mismas claves EN EL MISMO ORDEN, mismos valores y mismo esquema. Y las filas tienen que ser COMPACTAS
// (lo que se olvidó medir en la Fase A descartada, doc 12): se pregunta al propio V8.
import v8 from 'node:v8';
import { crearNormalizador, nombreDePropiedad, valorDePropiedad } from '../src/lib/inventoryNormalizers.js';
import { withInventoryIdentity } from '../src/lib/inventoryIdentity.js';

v8.setFlagsFromString('--allow-natives-syntax');
const esCompacta = new Function('o', 'return %HasFastProperties(o)');

let ok = 0, mal = 0;
const caso = (nombre, cond) => { if (cond) ok++; else { mal++; console.error('FALLA:', nombre); } };

// ── El normalizador anterior, literal ───────────────────────────────────────────────────────────────────────────────
function normalizadorAnterior(normalizeRevitCategory) {
    const schemaMap = {};
    const mappedData = [];
    const porGrupo = new Map();
    const valores = new Map();
    const propiedadDe = (grupo, nombreCrudo) => {
        let delGrupo = porGrupo.get(grupo);
        if (!delGrupo) { delGrupo = new Map(); porGrupo.set(grupo, delGrupo); }
        let propiedad = delGrupo.get(nombreCrudo);
        if (!propiedad) {
            const nombre = nombreDePropiedad(grupo, nombreCrudo);
            propiedad = { nombre, clave: grupo + '::' + nombre };
            delGrupo.set(nombreCrudo, propiedad);
        }
        return propiedad;
    };
    const unica = valor => {
        const ya = valores.get(valor);
        if (ya !== undefined) return ya;
        if (valores.size < 400000) valores.set(valor, valor);
        return valor;
    };
    const fila = node => {
        const row = {
            dbId: node.external_id, model_urn: node.model_urn, source_urn: node.source_urn || node.model_urn,
            Name: node.name, Material: node.material || '', Status: node.installation_status || '',
            Vaciado_Nro: node.vaciado_nro || '',
        };
        if (node.properties && typeof node.properties === 'object') {
            for (const [grupo, contenido] of Object.entries(node.properties)) {
                if (typeof contenido !== 'object' || contenido === null) continue;
                for (const [nombreCrudo, bruto] of Object.entries(contenido)) {
                    const { nombre, clave } = propiedadDe(grupo, nombreCrudo);
                    const valor = unica(valorDePropiedad(bruto));
                    row[clave] = valor;
                    if (valor !== '' || !Object.hasOwn(row, nombre) || row[nombre] === '') row[nombre] = valor;
                    if (!schemaMap[clave]) schemaMap[clave] = { id: clave, name: nombre, category: grupo, group: 'text', path: grupo + ' ▸ ' + nombre };
                }
            }
        }
        const categoria = node.properties?.['__category__']?.['__category__'] || row['__category__'] || '(Unassigned)';
        row['Revit Category'] = normalizeRevitCategory(categoria);
        mappedData.push(withInventoryIdentity(node, row));
    };
    return { fila, fin: () => ({ mappedData, schemaMap }) };
}

// ── Datos: muchas formas, formas repetidas y todas las trampas conocidas ────────────────────────────────────────────
const LIN = 'urn:adsk.wipprod:dm.lineage:AAAA';
const nodo = (i, properties, extra = {}) => ({ scope_id: 'F', source_lineage: LIN, source_urn: 'V1', model_urn: 'V1',
    external_id: 'e' + i, name: 'N' + i, material: i % 4 ? 'Acero' : '', installation_status: i % 5 ? '' : 'Ejecutado',
    properties, ...extra });
const nodos = [];
for (let i = 0; i < 3000; i++) {
    const forma = i % 6;
    const p = { Elemento: { Categoría: ['Muros', 'Tuberías', 'Puertas'][forma % 3], Nivel: 'N' + (i % 4) } };
    if (forma >= 2) p.Tubería = { Diámetro: `${i % 9}"`, Estado: i % 3 ? '' : 'Nuevo' };         // homónimo «Estado»
    if (forma >= 3) p.Otro = { Estado: i % 2 ? 'Lleno' : '' };
    if (forma === 4) p['PROPERTY SETS'] = { 'Pset - Área': String(i), 'Pset - Volumen': [1, 2, null] };
    if (forma === 5) p.__category__ = { __category__: 'Walls' };
    if (i % 97 === 0) p.Raro = { '2024': 'año', '10': 'diez', 'constructor': 'c', 'toString': 't' };   // claves numéricas
    nodos.push(nodo(i, p));
}
nodos.push(nodo(9001, { G: { dbId: 'MAL', scope_id: 'MAL', external_id: 'MAL', element_key: 'MAL', model_urn: 'MAL', '__proto__': 'x' } }));
nodos.push(nodo(9002, { H: { Estado: '' }, I: { Estado: 'Lleno' }, J: { Estado: '' } }));
nodos.push(nodo(9003, null, { name: '', element_key: 'clave-vieja' }));
nodos.push(nodo(9004, { K: 'no-es-objeto', L: null, M: { x: 0, y: false, z: undefined } }));
nodos.push({ scope_id: 'F', source_lineage: 'no-es-linaje', source_urn: 'V2', external_id: 'e9005', properties: {} });
nodos.push(nodo(9006, { Elemento: { Categoría: 'Muros' } }, { element_key: JSON.stringify(['F', LIN, 'e9006']) }));

const nrc = c => String(c).toUpperCase();
const correr = crear => { const n = crear(nrc); for (const x of nodos) n.fila(structuredClone(x)); return n.fin(); };
const antes = correr(normalizadorAnterior);
const ahora = correr(crearNormalizador);
const forma = filas => filas.map(f => JSON.stringify([Object.keys(f), Object.values(f)]));

caso('mismo número de filas', ahora.mappedData.length === antes.mappedData.length);
const a = forma(antes.mappedData), b = forma(ahora.mappedData);
const primeraDistinta = a.findIndex((x, i) => x !== b[i]);
caso(`mismas claves en el mismo orden y mismos valores en todas las filas${primeraDistinta >= 0 ? ' (primera distinta: ' + primeraDistinta + ')' : ''}`, primeraDistinta === -1);
if (primeraDistinta >= 0) { console.error('  antes:', a[primeraDistinta].slice(0, 400)); console.error('  ahora:', b[primeraDistinta].slice(0, 400)); }
caso('mismo esquema (y en el mismo orden)', JSON.stringify(ahora.schemaMap) === JSON.stringify(antes.schemaMap));
caso('una propiedad llamada scope_id/external_id no sustituye la identidad', ahora.mappedData[3000].scope_id === 'F' && ahora.mappedData[3000].external_id === 'e9001');
caso('la clave numérica va primero, como en cualquier objeto', Object.keys(ahora.mappedData[0]).slice(0, 2).join() === Object.keys(antes.mappedData[0]).slice(0, 2).join()
    && Object.keys(ahora.mappedData[97])[0] === '10');
caso('__proto__ no crea clave ni cambia el prototipo', !Object.hasOwn(ahora.mappedData[3000], '__proto__') && Object.getPrototypeOf(ahora.mappedData[3000]) === Object.prototype);

const compactas = ahora.mappedData.filter(esCompacta).length;
const compactasAntes = antes.mappedData.filter(esCompacta).length;
caso(`todas las filas son compactas (${compactas} de ${ahora.mappedData.length}; antes ${compactasAntes})`, compactas === ahora.mappedData.length);
// Control del instrumento: una fila construida clave a clave (como sin la copia) NO es compacta.
const diccionario = {}; for (let k = 0; k < 400; k++) diccionario['k' + k] = k;
caso('control: %HasFastProperties distingue una fila en modo diccionario', !esCompacta(diccionario));

// Filas de la misma forma comparten plantilla (misma forma interna = memoria compartida)
const formasPorFirma = new Set(ahora.mappedData.slice(0, 3000).map(f => Object.keys(f).join('|')));
caso(`formas distintas en las 3.000 piezas: ${formasPorFirma.size} (pocas: las piezas se repiten)`, formasPorFirma.size < 50);

// Una fila no comparte valores con otra al modificarla (la plantilla se copia, no se reutiliza)
{
    const n = crearNormalizador(nrc);
    n.fila(nodo(1, { A: { x: '1' } })); n.fila(nodo(2, { A: { x: '2' } }));
    const [f1, f2] = n.fin().mappedData;
    f1['A::x'] = 'cambiado';
    caso('cada fila es un objeto propio', f1 !== f2 && f2['A::x'] === '2');
}

console.log(`${ok}/${ok + mal} ${mal ? 'CON FALLAS' : 'OK'}`);
process.exit(mal ? 1 : 0);
