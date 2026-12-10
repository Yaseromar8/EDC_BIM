// Frente de prueba para los bancos de Preguntar (docs/visor/86 §8). Cada fila lleva su VERDAD aparte (`_v`: categoría,
// número o nombre de nivel, disciplina, valores numéricos), para que el oráculo cuente y sume SIN pasar por el código
// que se prueba. Los nombres de nivel vienen escritos de varias formas, como en las obras reales.
import { contextoDelFrente, valoresDelFrente } from '../src/lib/preguntar/responder.js';
import { crearVocabulario } from '../src/lib/preguntar/entender.js';

export const MODELOS = [
    { urn: 'urn-st', name: 'PQT8-TAL-SEC1-XX-M3-ST-0001.rvt', codigo: 'ST' },
    { urn: 'urn-ar', name: 'PQT8-TAL-SEC1-XX-M3-AR-0001.rvt', codigo: 'AR' },
    { urn: 'urn-pl', name: 'PQT8-TAL-SEC1-XX-M3-PL-0001.rvt', codigo: 'PL' },
];
export const C = {
    cat: 'Standard::Revit Category', marca: 'Datos de identidad::Marca', vol: 'Cotas::Volumen', lon: 'Cotas::Longitud',
    area: 'Cotas::Área', diam: 'Mecánica::Diámetro', tam: 'Cotas::Tamaño', partida: 'Datos::03_05_DSI_CodigoDePartida',
    nivel: 'Restricciones::Nivel', nivelBase: 'Restricciones::Nivel base', base: 'Restricciones::Restricción de base',
    ref: 'Restricciones::Nivel de referencia', tipo: 'Datos de identidad::Nombre de tipo', coment: 'Datos de identidad::Comentarios',
};
// Tipos por categoría (el nombre de tipo de Revit); la verdad va en `_v.tipo`. Comentarios: «revisar», «N°(08)» o vacío.
const TIPOS = {
    'Structural Columns': ['C-65x65', 'C-40x40', 'C-30x60'], 'Structural Framing': ['V-25x50', 'V-30x60'], Floors: ['Losa 20 cm', 'Losa 25 cm'],
    Walls: ['Muro 15 cm', 'Muro 25 cm', 'Tabique 10 cm'], Doors: ['P-0.90x2.10', 'PCF-04'], Windows: ['V-1.20x1.50'],
    Pipes: ['PVC SAP', 'HDPE'], 'Pipe Fittings': ['Codo 90'], 'Plumbing Fixtures': ['Inodoro', 'Lavatorio'],
};
const COMENTARIOS = ['observado', 'N°(08)', '', '', 'Observado en obra'];
// Cómo escribe cada modelo el mismo nivel.
const ESCRITURA = {
    ST: { 1: 'Primer Nivel', 2: 'NIVEL 02', 3: 'Nivel 3', S: 'Nivel Sótano', A: 'Azotea' },
    AR: { 1: 'Nivel 1', 2: 'Nivel 2', 3: 'Nivel 3', S: 'Nivel Sotano', A: 'Azotea' },
    PL: { 1: 'NIVEL 01', 2: 'Nivle 2', 3: 'Nivel 3', S: 'Nivel Sótano', A: 'Azotea' },
};
const CATS = {
    ST: [['Structural Columns', C.nivelBase], ['Structural Framing', C.ref], ['Floors', C.nivel], ['Walls', C.base]],
    AR: [['Walls', C.base], ['Doors', C.nivel], ['Floors', C.nivel], ['Windows', C.nivel]],
    PL: [['Pipes', C.ref], ['Pipe Fittings', C.ref], ['Plumbing Fixtures', C.nivel]],
};
const NIVELES = [1, 2, 3, 'S', 'A', null];   // null: sin nivel
const DIAMETROS = [50, 101.6, 110, 160];

/** Generador pseudoaleatorio fijo: el mismo frente en cada ejecución. */
function azar(semilla) { let s = semilla; return () => ((s = (s * 1103515245 + 12345) % 2147483648) / 2147483648); }

export function crearFrente(n = 1800) {
    const a = azar(42);
    const filas = [];
    for (let i = 0; i < n; i++) {
        const m = MODELOS[Math.floor(a() * MODELOS.length)];
        const [cat, claveNivel] = CATS[m.codigo][Math.floor(a() * CATS[m.codigo].length)];
        const nivel = NIVELES[Math.floor(a() * NIVELES.length)];
        const marcaVacia = a() < 0.3, partidaVacia = a() < 0.2;
        const v = { cat, nivel, modelo: m.codigo, marcaVacia, partidaVacia, vol: null, lon: null, area: null, diam: null };
        const f = { source_urn: m.urn, dbId: i + 1, external_id: `e${i + 1}`, Name: `${cat} ${i + 1}`, [C.cat]: cat,
            [C.marca]: marcaVacia ? '' : `M-${i % 17}`, [C.partida]: partidaVacia ? '' : `06.02.0${i % 9}` };
        if (nivel !== null) f[claveNivel] = ESCRITURA[m.codigo][nivel];
        if (['Structural Columns', 'Structural Framing', 'Floors', 'Walls'].includes(cat)) { v.vol = Math.round(a() * 400) / 100; f[C.vol] = `${v.vol.toFixed(3)} m³`; }
        if (['Structural Framing', 'Pipes', 'Walls'].includes(cat)) { v.lon = Math.round(a() * 1200) / 100; f[C.lon] = `${v.lon.toFixed(3)} m`; }
        if (['Floors', 'Walls'].includes(cat)) { v.area = Math.round(a() * 3000) / 100; f[C.area] = `${v.area.toFixed(3)} m²`; }
        if (cat === 'Pipes') { v.diam = DIAMETROS[Math.floor(a() * DIAMETROS.length)]; f[C.diam] = `${v.diam.toFixed(3)} mm`; f[C.tam] = `${Math.round(v.diam)}ø`; }
        // «Pendiente» está en dos grupos: la de Restricciones tiene datos (3 de cada 4 tuberías); la de Mecánica, ninguno.
        if (cat === 'Pipes') { v.pendienteVacia = i % 4 === 0; if (!v.pendienteVacia) f['Restricciones::Pendiente'] = '1.00%'; }
        // Sin tocar el azar (los demás bancos cuentan con las mismas filas): tipo y comentario salen del índice.
        v.tipo = TIPOS[cat][i % TIPOS[cat].length]; f[C.tipo] = v.tipo;
        v.coment = COMENTARIOS[i % COMENTARIOS.length]; if (v.coment) f[C.coment] = v.coment;
        f._v = v;
        filas.push(f);
    }
    return filas;
}

export const COLUMNAS = Object.values(C).concat(['Cotas::Perímetro', 'Mecánica::Sistema', 'Mecánica::Pendiente', 'Restricciones::Pendiente']);

export function prepararFrente({ n, sinonimos = {} } = {}) {
    const filas = crearFrente(n);
    const ctx = contextoDelFrente({ claves: COLUMNAS, modelos: MODELOS });
    const vocab = crearVocabulario({ ...valoresDelFrente(filas, ctx), columnas: COLUMNAS, sinonimos });
    return { filas, ctx, vocab };
}
