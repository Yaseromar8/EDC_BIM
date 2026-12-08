// Banco de Preguntar F0 (docs/visor/86 §6): frases de la escalera de Tandem (doc 84) y frases escritas como las
// escribe el propietario (mayúsculas, sin tildes, letras cambiadas, una de menos). Sin visor ni red.
// Uso: node frontend-react/pruebas/preguntar.entender.prueba.mjs
import { crearVocabulario, entender } from '../src/lib/preguntar/entender.js';
import { distancia, parecida, normalizar } from '../src/lib/preguntar/texto.js';

const vocab = crearVocabulario({
    facetas: [
        { propId: 'Standard::Revit Category', tipo: 'categoria', valores: ['Doors', 'Walls', 'Floors', 'Columns', 'Structural Columns',
            'Structural Framing', 'Pipes', 'Pipe Fittings', 'Ducts', 'Lighting Fixtures', 'Generic Models', 'Windows', 'Ceilings'] },
        { propId: 'Restricciones::Nivel', tipo: 'nivel', valores: ['Nivel 1', 'Nivel 2', 'Nivel 3', 'Nivel Techo', 'Sótano 1', 'Tuberia'] },   // «Tuberia»: nivel real de PQT8
        { propId: '@modelo', tipo: 'modelo', valores: ['ST · Estructuras', 'AR · Arquitectura', 'EE · Eléctricas', 'ME · Mecánicas'] },
    ],
    columnas: ['Cotas::Perímetro', 'Datos de identidad::Marca', 'Restricciones::Nivel', 'Cotas::Longitud', 'Cotas::Área', 'Cotas::Volumen',
        'DSI::Codigo de partida', 'Datos de identidad::Comentarios'],
});

const CAT = 'Standard::Revit Category', NIV = 'Restricciones::Nivel', MOD = '@modelo';
const casos = [
    // Escalera de Tandem (doc 84 §2)
    ['Aísla el Nivel 3', { accion: 'aislar', cond: { [NIV]: ['Nivel 3'] } }],
    ['Muestra todo el modelo otra vez', { accion: 'mostrarTodo' }],
    ['Aísla solo los modelos de estructuras', { accion: 'aislar', cond: { [MOD]: ['ST · Estructuras'] } }],
    ['Muestra todo y pon la vista en planta', { accion: 'mostrarTodo', tambien: 'planta' }],
    ['¿Cuántas columnas hay?', { accion: 'contar', cond: { [CAT]: ['Columns', 'Structural Columns'] } }],
    ['¿Cuántas puertas, por nivel?', { accion: 'contar', cond: { [CAT]: ['Doors'] }, agruparPor: 'nivel' }],
    ['Aísla las columnas del Nivel 1', { accion: 'aislar', cond: { [CAT]: ['Columns', 'Structural Columns'], [NIV]: ['Nivel 1'] } }],
    ['¿Qué tengo seleccionado?', { accion: 'seleccionado' }],
    ['Suma la longitud de las tuberías', { accion: 'sumar', campo: 'Cotas::Longitud', cond: { [CAT]: ['Pipes'] } }],
    ['Volumen total de las columnas por nivel', { accion: 'sumar', campo: 'Cotas::Volumen', agruparPor: 'nivel' }],
    ['Columnas con Marca vacía', { accion: 'auditar', auditoria: 'vacio', parametro: 'Datos de identidad::Marca', cond: { [CAT]: ['Columns', 'Structural Columns'] } }],
    ['Elementos sin nivel por modelo y categoría', { accion: 'auditar', auditoria: 'sinNivel' }],
    // Como escribe el propietario
    ['CUANTAS COLUNMAS AY EN EL PISO 2', { accion: 'contar', cond: { [CAT]: ['Columns', 'Structural Columns'], [NIV]: ['Nivel 2'] } }],
    ['AISLA LOS MUROS DEL NIVEL 1 Y NIVEL 2', { accion: 'aislar', cond: { [CAT]: ['Walls'], [NIV]: ['Nivel 1', 'Nivel 2'] } }],
    ['MUESTRAME LAS VIGAS DE ESTRUCUTRAS', { accion: 'aislar', cond: { [CAT]: ['Structural Framing'], [MOD]: ['ST · Estructuras'] } }],
    ['QUE TENGO SELECIONADO', { accion: 'seleccionado' }],
    ['ELEMENTOS SIN NIVEL POR MODELO', { accion: 'auditar', auditoria: 'sinNivel', agruparPor: 'modelo' }],
    ['MARCA VACIA EN LAS COLUMANS', { accion: 'auditar', auditoria: 'vacio', parametro: 'Datos de identidad::Marca', cond: { [CAT]: ['Columns', 'Structural Columns'] } }],
    ['SIN CODIGO DE PARTIDA', { accion: 'auditar', auditoria: 'sinPartida' }],
    ['NIVELES MAL ESCRITOS', { accion: 'auditar', auditoria: 'nivelesMal' }],
    ['niveles repetidos', { accion: 'auditar', auditoria: 'nivelesMal' }],
    ['ELEMENTOS DUPLICADOS', { accion: 'auditar', auditoria: 'duplicados' }],
    ['PINTA POR NIVEL', { accion: 'colorear', agruparPor: 'nivel' }],
    ['LOSAS DEL TERCER PISO', { accion: 'aislar', cond: { [CAT]: ['Floors'], [NIV]: ['Nivel 3'] } }],
    ['cuantos ductos ahy en mecanicas', { accion: 'contar', cond: { [CAT]: ['Ducts'], [MOD]: ['ME · Mecánicas'] } }],
    ['PUERTAS', { accion: 'aislar', cond: { [CAT]: ['Doors'] } }],
    ['puertas y ventanas del n1', { accion: 'aislar', cond: { [CAT]: ['Doors', 'Windows'], [NIV]: ['Nivel 1'] } }],
    ['SUMAME EL AREA DE LOS PISOS DEL NIVEL 2', { accion: 'sumar', campo: 'Cotas::Área', cond: { [CAT]: ['Floors'], [NIV]: ['Nivel 2'] } }],
    ['QUITA LOS FILTROS', { accion: 'mostrarTodo' }],
    ['comentarios vacios', { accion: 'auditar', auditoria: 'vacio', parametro: 'Datos de identidad::Comentarios' }],
    // Lo que no entiende, lo dice
    ['hola', { accion: 'nada', noEntendido: ['hola'] }],
    // Fallos vistos en PQT8 local (8-dic): un nivel llamado «Tuberia», y «parámetro» leído como «Perímetro»
    ['cuantas tuberias ay', { accion: 'contar', cond: { [CAT]: ['Pipes'] } }],
    ['parametro vacio', { accion: 'auditar', auditoria: 'vacio', parametro: null }],
    ['PERIMETRO VACIO', { accion: 'auditar', auditoria: 'vacio', parametro: 'Cotas::Perímetro' }],
    ['aisla el nivel tuberia', { accion: 'aislar', cond: { [NIV]: ['Tuberia'] } }],
    ['cuantas tuberias de 4 pulgadas', { accion: 'contar', cond: { [CAT]: ['Pipes'] }, noEntendido: ['pulg'] }],
];

let ok = 0;
const fallos = [];
for (const [frase, esp] of casos) {
    const r = entender(frase, vocab);
    const problemas = [];
    if (r.accion !== esp.accion) problemas.push(`accion ${r.accion} ≠ ${esp.accion}`);
    const cond = Object.fromEntries(r.condiciones.map(c => [c.propId, [...c.valores].sort()]));
    for (const [p, vs] of Object.entries(esp.cond || {})) {
        if (JSON.stringify(cond[p] || []) !== JSON.stringify([...vs].sort())) problemas.push(`${p}: ${JSON.stringify(cond[p] || [])} ≠ ${JSON.stringify(vs)}`);
    }
    if (esp.cond) for (const p of Object.keys(cond)) if (!(p in esp.cond)) problemas.push(`sobra ${p}: ${JSON.stringify(cond[p])}`);
    if (!esp.cond && r.condiciones.length && !['auditar', 'sumar', 'colorear'].includes(esp.accion)) problemas.push(`sobran condiciones ${JSON.stringify(cond)}`);
    if ('agruparPor' in esp && r.agruparPor !== esp.agruparPor) problemas.push(`agruparPor ${r.agruparPor} ≠ ${esp.agruparPor}`);
    if ('campo' in esp && r.campo !== esp.campo) problemas.push(`campo ${r.campo} ≠ ${esp.campo}`);
    if (esp.auditoria && r.auditoria?.tipo !== esp.auditoria) problemas.push(`auditoria ${r.auditoria?.tipo} ≠ ${esp.auditoria}`);
    if ('parametro' in esp && (r.auditoria?.parametro ?? null) !== esp.parametro) problemas.push(`parametro ${r.auditoria?.parametro} ≠ ${esp.parametro}`);
    if (esp.tambien && !(r.tambien || []).includes(esp.tambien)) problemas.push(`falta también ${esp.tambien}`);
    if (esp.noEntendido && JSON.stringify(r.noEntendido) !== JSON.stringify(esp.noEntendido)) problemas.push(`noEntendido ${JSON.stringify(r.noEntendido)} ≠ ${JSON.stringify(esp.noEntendido)}`);
    if (!esp.noEntendido && r.noEntendido.length) problemas.push(`no entendió ${JSON.stringify(r.noEntendido)}`);
    if (problemas.length) fallos.push({ frase, problemas }); else ok++;
}
// Piezas sueltas
const sueltas = [
    distancia('estrucutras', 'estructuras') === 1, parecida('colunmas', 'columnas') === 1, parecida('COLUMNAS'.toLowerCase(), 'columna') === 0,
    parecida('ay', 'hay') === null, normalizar('¿Cuántas TUBERÍAS de 4"?') === 'cuantas tuberias de 4 pulg',
];
const okSueltas = sueltas.filter(Boolean).length;
for (const f of fallos) console.log('FALLA', JSON.stringify(f));
console.log(JSON.stringify({ suite: 'preguntar.entender', frases: `${ok}/${casos.length}`, piezas: `${okSueltas}/${sueltas.length}` }));
if (fallos.length || okSueltas !== sueltas.length) process.exit(1);
