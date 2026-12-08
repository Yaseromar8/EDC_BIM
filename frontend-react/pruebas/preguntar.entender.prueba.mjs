// Banco de Preguntar v2 (docs/visor/86 §8): las frases que fallaron en producción el 8-dic (CS_SECHURA) y las de la
// escalera de Tandem, contra el frente de prueba (preguntar.frente.mjs). Cada caso comprueba QUÉ entendió y, si da
// cifra, que la cifra es la del oráculo (la verdad `_v` de cada fila, sin pasar por el código que se prueba).
// El banco por combinaciones está en preguntar.responder.prueba.mjs.
// Uso: node frontend-react/pruebas/preguntar.entender.prueba.mjs
import { prepararFrente } from './preguntar.frente.mjs';
import { crearVocabulario, entender } from '../src/lib/preguntar/entender.js';
import { responder, responderSeleccion } from '../src/lib/preguntar/responder.js';
import { parecida, normalizar } from '../src/lib/preguntar/texto.js';
import { gruposDeNiveles } from '../src/lib/preguntar/niveles.js';

const { filas, ctx, vocab } = prepararFrente();
const caja = f => `c${f.dbId}`;
const cuantas = (p = {}) => filas.filter(f => (!p.cat || f._v.cat === p.cat) && (p.nivel === undefined || f._v.nivel === p.nivel)
    && (!p.modelo || f._v.modelo === p.modelo) && (!p.marcaVacia || f._v.marcaVacia)
    && (!p.diam || (f._v.diam !== null && Math.abs(f._v.diam - p.diam) <= p.diam * 0.05))).length;
const suma = (campo, p) => filas.filter(f => (!p.cat || f._v.cat === p.cat) && f._v[campo] !== null).reduce((s, f) => s + f._v[campo], 0);
const num = t => Number((/[\d,]+(?:\.\d+)?/.exec(t)?.[0] || 'NaN').replace(/,/g, ''));

// [frase, comprobación(intento, respuesta) → true o texto del fallo]
const casos = [
    // ── Las del 8-dic ──
    ['muros del nivel 2 con marca vacía', (i, r) => r.tipo === 'cifra' && i.accion === 'revisar' && r.claves.length === cuantas({ cat: 'Walls', nivel: 2, marcaVacia: true }) || `${r.claves?.length} ≠ ${cuantas({ cat: 'Walls', nivel: 2, marcaVacia: true })}`],
    ['CUANTAS COLUMAS HAY EN EL NIVLE 1', (i, r) => r.tipo === 'cifra' && r.claves.length === cuantas({ cat: 'Structural Columns', nivel: 1 }) || r.texto],
    ['CUANTAS COLUMAS HAY EN EL NIVLE 1', (i, r) => /«Primer Nivel»/.test(r.entendi) && /«NIVEL 01»/.test(r.entendi) || `no dice las variantes: ${r.entendi}`],
    ['¿cuántas tuberías de 4 pulgadas hay?', (i, r) => r.tipo === 'cifra' && r.claves.length === cuantas({ cat: 'Pipes', diam: 101.6 }) || r.texto],
    ['¿qué tuberías atraviesan vigas?', (i, r) => r.tipo === 'noPuedo' || `${r.tipo}: ${r.texto}`],
    ['aisla placas del segundo nivel', (i, r) => r.tipo === 'duda' && i.dudas.some(d => d.escrito === 'placas') || `${r.tipo}: ${r.texto} ${JSON.stringify(i.dudas)}`],
    ['¿cuántos elementos hay en cada nivel?', (i, r) => r.tipo === 'cifra' && i.grupos[0]?.tipo === 'nivel' && r.claves.length === filas.length || r.texto],
    ['elementos por nivel', (i, r) => r.tipo === 'cifra' && i.grupos[0]?.tipo === 'nivel' || r.texto],
    ['elementos por modelo', (i, r) => r.tipo === 'cifra' && i.grupos[0]?.tipo === 'modelo' && r.tabla.filas.length === 3 || r.texto],
    ['¿cuántos modelos hay cargados y cuántos elementos tiene cada uno?', (i, r) => r.tipo === 'cifra' && /^3 modelos/.test(r.texto) && /\.rvt$|-0001$/.test(r.tabla.filas[0].celdas[0]) || r.texto],
    // «por modelo» = por archivo; «por disciplina» = ST, AR… (CS_SECHURA: 21 modelos en 14 disciplinas)
    ['elementos por disciplina', (i, r) => r.tipo === 'cifra' && i.grupos[0]?.tipo === 'disciplina' && r.tabla.filas.some(x => x.celdas[0] === 'ST · Estructuras') || r.texto],
    ['volumen de las columnas por nivel', (i, r) => r.tipo === 'cifra' && Math.abs(num(r.texto) - suma('vol', { cat: 'Structural Columns' })) < 0.051 || r.texto],
    ['longitud de las tuberías por nivel', (i, r) => r.tipo === 'cifra' && Math.abs(num(r.texto) - suma('lon', { cat: 'Pipes' })) < 0.051 || r.texto],
    ['¿qué tengo seleccionado?', (i) => i.accion === 'seleccionado' || i.accion],
    // ── Escalera de Tandem (doc 84 §2) ──
    ['Aísla el Nivel 3', (i, r) => i.accion === 'aislar' && r.aislar && r.claves.length === cuantas({ nivel: 3 }) || r.texto],
    ['Muestra todo el modelo otra vez', (i) => i.accion === 'mostrarTodo' || i.accion],
    ['Muestra todo y pon la vista en planta', (i) => i.accion === 'mostrarTodo' && i.tambien.includes('planta') || JSON.stringify([i.accion, i.tambien])],
    ['Aísla solo los modelos de estructuras', (i, r) => r.aislar && r.claves.length === cuantas({ modelo: 'ST' }) || r.texto],
    ['¿Cuántas puertas, por nivel?', (i, r) => r.tipo === 'cifra' && i.grupos[0]?.tipo === 'nivel' && r.claves.length === cuantas({ cat: 'Doors' }) || r.texto],
    ['Elementos sin nivel por modelo y categoría', (i, r) => r.tipo === 'cifra' && r.claves.length === filas.filter(f => f._v.nivel === null).length || r.texto],
    // ── Como escribe el propietario ──
    ['MUESTRAME LAS VIGAS DE ESTRUCUTRAS', (i, r) => r.aislar && r.claves.length === cuantas({ cat: 'Structural Framing', modelo: 'ST' }) || r.texto],
    ['AISLA LOS MUROS DEL NIVEL 1 Y NIVEL 2', (i, r) => r.claves?.length === cuantas({ cat: 'Walls', nivel: 1 }) + cuantas({ cat: 'Walls', nivel: 2 }) || r.texto],
    ['LOSAS DEL TERCER PISO', (i, r) => r.claves?.length === cuantas({ cat: 'Floors', nivel: 3 }) || r.texto],
    ['QUE TENGO SELECIONADO', (i) => i.accion === 'seleccionado' || i.accion],
    ['NIVELES MAL ESCRITOS', (i, r) => i.revision?.tipo === 'nivelesMal' && r.tipo === 'cifra' || r.texto],
    ['ELEMENTOS DUPLICADOS', (i) => i.revision?.tipo === 'duplicados' || JSON.stringify(i.revision)],
    ['diametro 4', (i, r) => r.tipo === 'pide' && r.pide.tipo === 'unidad' || r.texto],
    ['tuberias de 110 mm', (i, r) => r.tipo === 'cifra' && r.claves.length === cuantas({ cat: 'Pipes', diam: 110 }) || r.texto],
    // ── Nada sobra: palabras sin usar → nunca cifra ──
    ['hola', (i, r) => r.tipo !== 'cifra' || r.texto],
    ['cuantas columnas rojas hay en el nivel 1', (i, r) => r.tipo === 'duda' && i.dudas.some(d => d.escrito === 'rojas') || r.texto],
    ['cuantas columnas del bloque b', (i, r) => r.tipo !== 'cifra' || r.texto],
    ['volumen de 7 vigas', (i, r) => r.tipo !== 'cifra' || r.texto],
    ['cuantos pisos tiene estructuras', (i, r) => r.tipo === 'cifra' && i.contarGrupos || r.texto],   // «pisos» = niveles, no «peso»
    ['¿cuánto cuestan las columnas?', (i, r) => r.tipo === 'noPuedo' || r.texto],
    ['cuenta las columnas', (i, r) => r.tipo === 'cifra' && r.claves.length === cuantas({ cat: 'Structural Columns' }) || r.texto],   // «cuenta» ≠ «cuesta»
    ['columnas que cumplen la norma', (i, r) => r.tipo === 'noPuedo' || r.texto],
    // Una palabra de «no lo calculo» que es una columna del frente es la columna: «Pendiente» de las tuberías.
    // …y de dos columnas «Pendiente» (Mecánica vacía, Restricciones con datos) se mira la que tiene datos en las tuberías.
    ['tuberias con pendiente vacía', (i, r) => r.tipo === 'cifra' && r.claves.length === filas.filter(f => f._v.pendienteVacia).length || `${r.claves?.length} · ${r.texto}`],
    ['distancia entre tuberias', (i, r) => r.tipo === 'noPuedo' || r.texto],
    // «Tubos» de Revit en castellano son Conduits: «tuberías» no los incluye (CS_SECHURA, 8-dic).
];

let ok = 0;
const fallos = [];
const probar = (nombre, cond, detalle) => { if (cond) ok++; else fallos.push(`${nombre} → ${detalle}`); };
for (const [frase, comprobar] of casos) {
    const i = entender(frase, vocab);
    const r = i.accion === 'seleccionado' ? { tipo: 'sel' } : responder(i, filas, ctx, { cajaDe: caja });
    let res;
    try { res = comprobar(i, r); } catch (e) { res = e.message; }
    probar(`«${frase}»`, res === true, res);
}

// Sinónimo del frente: con «placas» guardado como Walls, la misma frase da cifra. Y «Responder sin "placas"».
{
    const conPlacas = prepararFrente({ sinonimos: { placas: ['Walls'] } });
    const r = responder(entender('aisla placas del segundo nivel', conPlacas.vocab), conPlacas.filas, conPlacas.ctx, { cajaDe: caja });
    probar('sinónimo «placas»', r.tipo === 'cifra' && r.claves.length === cuantas({ cat: 'Walls', nivel: 2 }), `${r.tipo}: ${r.texto}`);
    const sin = responder(entender('aisla placas del segundo nivel', vocab, { ignorar: ['placas'] }), filas, ctx, { cajaDe: caja });
    probar('ignorar «placas»', sin.tipo === 'cifra' && sin.claves.length === cuantas({ nivel: 2 }), `${sin.tipo}: ${sin.texto}`);
}
// «¿Qué tengo seleccionado?»: uno → tabla de propiedades con Marca; varios → lista y cuenta por categoría.
{
    const uno = responderSeleccion([filas.find(f => !f._v.marcaVacia)], ctx);
    const props = uno.tabla?.filas.map(x => x.celdas[0]) || [];
    probar('seleccionado uno', ['Nombre', 'Categoría', 'Nivel', 'Modelo', 'Marca'].every(p => props.includes(p)), props.join(', '));
    const varios = responderSeleccion(filas.slice(0, 5), ctx);
    probar('seleccionado varios', varios.tabla?.filas.length === 5 && /^5 elementos seleccionados/.test(varios.texto), varios.texto);
}
// Niveles: «Nivle 2», «NIVEL 02» y «Nivel 2» son un grupo; «Nivel Sótano» y «Nivel 1» no se juntan.
{
    const g = gruposDeNiveles(['Nivel 2', 'NIVEL 02', 'Nivle 2', 'Nivel 1', 'Primer Nivel', 'Nivel Sótano', 'Sótano 1', 'Azotea']);
    const de = n => g.find(x => x.includes(n)) || [];
    probar('grupos de niveles', de('Nivle 2').length === 3 && de('Primer Nivel').includes('Nivel 1') && !de('Nivel Sótano').includes('Nivel 1') && de('Azotea').length <= 1, JSON.stringify(g));
}
// «Tubos» de Revit en castellano son Conduits: «tuberías» no los incluye (CS_SECHURA, 8-dic: 44.518 tubos eléctricos).
{
    const v = crearVocabulario({ categoria: { propId: 'c', valores: ['Pipes', 'Tubos', 'Tuberías flexibles'] } });
    const cats = f => entender(f, v).filtros.find(x => x.tipo === 'categoria')?.valores || [];
    probar('«tuberías» ≠ «Tubos»', cats('cuantas tuberias hay').join() === 'Pipes' && cats('cuantos tubos hay').join() === 'Tubos',
        JSON.stringify([cats('cuantas tuberias hay'), cats('cuantos tubos hay')]));
}
// Texto: tolerancia según el largo.
probar('texto', parecida('colunmas', 'columnas') !== null && parecida('pisos', 'peso') === null && normalizar('110MM') === '110 mm',
    JSON.stringify([parecida('colunmas', 'columnas'), parecida('pisos', 'peso'), normalizar('110MM')]));

for (const f of fallos) console.log('✗', f);
console.log(JSON.stringify({ suite: 'preguntar.frases', ok, total: ok + fallos.length }));
process.exitCode = fallos.length ? 1 : 0;
