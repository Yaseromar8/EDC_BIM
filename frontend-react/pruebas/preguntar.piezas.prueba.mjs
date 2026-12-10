// Banco de las PIEZAS NUEVAS de Preguntar (10-dic-2026, docs/visor/89), POR COMBINACIONES: seguir la pregunta
// anterior, ordenar y limitar, porcentaje, comparar con unidad, negar, agrupar por tipo y buscar texto, catálogo, dos
// órdenes en una frase, pintar, falta o contiene información. Cada frase se comprueba contra un oráculo que cuenta
// sobre la verdad de cada fila (`_v`), sin pasar por el código que se prueba. Y LA FICHA: toda frase con cifra se
// traduce a ficha, se valida y tiene que dar los mismos elementos; más fichas escritas a mano (válidas, inválidas con
// su motivo, y encadenadas: el resultado de una entra en la siguiente).
// Uso: node frontend-react/pruebas/preguntar.piezas.prueba.mjs
import { prepararFrente, MODELOS } from './preguntar.frente.mjs';
import { entender, continuar } from '../src/lib/preguntar/entender.js';
import { responder } from '../src/lib/preguntar/responder.js';
import { fichaDeIntento, validarFicha, filtroDeResultado } from '../src/lib/preguntar/ficha.js';
import { agruparModelos } from '../src/lib/gruposDeModelos.js';
import { inventoryRowKey } from '../src/lib/inventoryIdentity.js';

const { filas, ctx, vocab } = prepararFrente();
const frente = { ctx, vocab };
const clave = inventoryRowKey;
const rotulo = new Map(agruparModelos(MODELOS).flatMap(g => g.modelos.map(m => [m.urn, g.rotulo])));
const archivo = new Map(MODELOS.map(m => [m.urn, m.name.replace(/\.rvt$/, '')]));

// ── Formas de escribir ────────────────────────────────────────────────────────────────────────────────────────────
const CATS = { 'Structural Columns': ['columnas', 'COLUMNAS', 'pilares'], 'Structural Framing': ['vigas', 'VIGAS'], Walls: ['muros', 'paredes'],
    Doors: ['puertas'], Pipes: ['tuberias', 'tuberías'], Floors: ['losas'] };
const SINGULAR = { 'Structural Columns': 'columna', 'Structural Framing': 'viga', Walls: 'muro', Doors: 'puerta', Pipes: 'tuberia', Floors: 'losa' };
const NIVELES = { 1: ['nivel 1', 'primer nivel', 'piso 1'], 2: ['nivel 2', 'segundo nivel', 'NIVEL 02'], 3: ['nivel 3', 'tercer piso'], S: ['sotano'], A: ['azotea'] };
const MODELO = { ST: ['estructuras', 'ESTRUCTURAS'], AR: ['arquitectura'], PL: ['sanitarias'] };
const MEDIDA = { vol: ['volumen', 'm3', 'Cotas::Volumen'], lon: ['longitud', 'm', 'Cotas::Longitud'], area: ['area', 'm2', 'Cotas::Área'] };
const CON_MEDIDA = { vol: ['Structural Columns', 'Structural Framing', 'Walls', 'Floors'], lon: ['Structural Framing', 'Pipes', 'Walls'], area: ['Floors', 'Walls'] };
const nivelNum = k => (/^\d$/.test(k) ? Number(k) : k);

// ── Oráculo ───────────────────────────────────────────────────────────────────────────────────────────────────────
const donde = ({ cat, nivel, modelo, noNivel, noModelo, coment }) => filas.filter(f => (!cat || f._v.cat === cat)
    && (nivel === undefined || f._v.nivel === nivel) && (!modelo || f._v.modelo === modelo)
    && (noNivel === undefined || f._v.nivel !== noNivel) && (!noModelo || f._v.modelo !== noModelo) && (!coment || coment(f._v.coment)));
const set = fs => new Set(fs.map(clave));
const mismas = (a, b) => a.size === b.size && [...a].every(x => b.has(x));
const etiqueta = { nivel: f => f._v.nivel ?? '∅', disciplina: f => rotulo.get(f.source_urn), modelo: f => archivo.get(f.source_urn), categoria: f => f._v.cat, tipo: f => f._v.tipo };
const contarPor = (fs, g, valor = () => 1) => { const m = new Map(); for (const f of fs) { const k = etiqueta[g](f); m.set(k, (m.get(k) || 0) + valor(f)); } return m; };
const numero = t => Number(String(t).replace(/,/g, ''));

// ── Preguntar como el panel: con la pregunta anterior ─────────────────────────────────────────────────────────────
function preguntar(frase, previo = null) {
    let i = entender(frase, vocab);
    if (i.seguimiento && previo) i = continuar(previo, i);
    else if (i.seguimiento === 'fuerte') return { i, r: { tipo: 'pide', texto: 'Sin pregunta anterior' } };
    return { i, r: responder(i, filas, ctx) };
}

const casos = [];   // { frase, previo?, comprobar(r, i) → error|null }
const fallos = [];
let bien = 0;
const porPieza = {};
const caso = (pieza, frase, comprobar, previo = null) => casos.push({ pieza, frase, comprobar, previo });
const igualClaves = (fs, aislar = null) => (r) => {
    if (r.tipo !== 'cifra') return `tipo ${r.tipo}: ${r.texto}`;
    if (!mismas(new Set(r.claves), set(fs))) return `elementos ${r.claves.length} ≠ ${fs.length}`;
    if (aislar !== null && !!r.aislar !== aislar) return `aislar ${r.aislar}`;
    return null;
};

// 1 · SEGUIR: «¿y en el segundo nivel?», «aíslalas», «solo los de arquitectura»; sin anterior, se pregunta.
for (const [cat, formas] of Object.entries(CATS)) for (const form of formas) for (const [a, fa] of Object.entries(NIVELES)) for (const [b, fb] of Object.entries(NIVELES)) {
    if (a === b) continue;
    const primero = `cuantas ${form} hay en el ${fa[0]}`;
    const segunda = [`¿y en el ${fb[casos.length % fb.length]}?`, `y del ${fb[0]}`, `y el ${fb[fb.length - 1]}`][casos.length % 3];
    const enB = donde({ cat, nivel: nivelNum(b) });
    caso('seguir', segunda, igualClaves(enB, false), primero);
    caso('seguir', ['aislalas', 'aíslalos', 'muestramelas', 'ocultalas'][casos.length % 4], (r, i) => {
        const e = igualClaves(enB)(r); if (e) return e;
        return i.accion === 'ocultar' || r.aislar ? null : 'no aísla ni oculta';
    }, [primero, segunda]);
    for (const [m, fm] of Object.entries(MODELO)) caso('seguir', `solo los de ${fm[0]}`, igualClaves(donde({ cat, nivel: nivelNum(b), modelo: m })), [primero, segunda]);
}
// Un ordinal solo, tras la pregunta anterior, es un nivel: «¿y en el tercero?», «y del primero».
for (const [cat, formas] of Object.entries(CATS)) for (const [n, ord] of [[1, 'primero'], [2, 'segundo'], [3, 'tercero']]) {
    caso('seguir', `¿y en el ${ord}?`, igualClaves(donde({ cat, nivel: n })), `cuantas ${formas[0]} hay en el ${n === 1 ? 'nivel 2' : 'primer nivel'}`);
    caso('seguir', `y las del ${ord}`, igualClaves(donde({ cat, nivel: n })), `${formas[0]} del sotano`);
}
for (const f of ['y en el nivel 2', 'aislalas', 'pintalos de rojo', '¿y las vigas?']) caso('seguir', f, r => (r.tipo === 'pide' ? null : `sin anterior dio ${r.tipo}`));

// 2 · ORDENAR grupos: «qué nivel tiene más tuberías», «los 2 niveles con menos muros», «qué nivel tiene mayor volumen de columnas».
const FORMAS_GRUPO = { nivel: ['nivel', 'niveles', 'piso'], disciplina: ['disciplina', 'disciplinas', 'especialidad'], modelo: ['modelo', 'modelos', 'archivo'] };
for (const [cat, formas] of Object.entries(CATS)) for (const [g, [uno, varios, otro]] of Object.entries(FORMAS_GRUPO)) for (const [w, dir] of [['mas', 'desc'], ['menos', 'asc']]) {
    const form = formas[casos.length % formas.length];
    const fs = donde({ cat });
    const conteo = contarPor(fs, g);
    const valores = [...conteo.values()].sort((x, y) => (dir === 'desc' ? y - x : x - y));
    const top = limite => (r) => {
        if (r.tipo !== 'cifra') return `tipo ${r.tipo}: ${r.texto}`;
        const grupos = contarPor(filas.filter(f => new Set(r.claves).has(clave(f))), g);
        const obtenidos = [...grupos.values()].sort((x, y) => (dir === 'desc' ? y - x : x - y));
        const esperado = valores.slice(0, limite);
        return obtenidos.length === esperado.length && obtenidos.every((x, k) => x === esperado[k]) ? null : `top ${obtenidos} ≠ ${esperado}`;
    };
    for (const frase of [`que ${uno} tiene ${w} ${form}`, `en que ${otro} hay ${w} ${form}`, `cual es el ${uno} con ${w} ${form}`]) caso('ordenar', frase, top(1));
    caso('ordenar', `los 2 ${varios} con ${w} ${form}`, top(2));
}
for (const [m, [nombre]] of Object.entries(MEDIDA)) for (const cat of CON_MEDIDA[m]) for (const [w, dir] of [['mayor', 'desc'], ['menor', 'asc']]) {
    const fs = donde({ cat });
    const suma = contarPor(fs, 'nivel', f => f._v[m] ?? 0);
    const mejor = [...suma.values()].sort((x, y) => (dir === 'desc' ? y - x : x - y))[0];
    caso('ordenar', `que nivel tiene ${w} ${nombre} de ${CATS[cat][0]}`, r => {
        if (r.tipo !== 'cifra') return `tipo ${r.tipo}: ${r.texto}`;
        const s = filas.filter(f => new Set(r.claves).has(clave(f))).reduce((a, f) => a + (f._v[m] ?? 0), 0);
        return Math.abs(s - mejor) < 0.01 ? null : `suma ${s} ≠ ${mejor}`;
    });
}
// Ordenar elementos: «las 10 columnas de mayor volumen», «la viga más larga», «los 5 muros con menor área».
for (const [m, [nombre]] of Object.entries(MEDIDA)) for (const cat of CON_MEDIDA[m]) for (const n of [1, 3, 10]) for (const [w, dir] of [['mayor', 'desc'], ['menor', 'asc']]) {
    const vals = donde({ cat }).map(f => f._v[m]).filter(x => x !== null).sort((x, y) => (dir === 'desc' ? y - x : x - y)).slice(0, n);
    const frase = n === 1 ? `${['la', 'el'][cat === 'Walls' ? 1 : 0]} ${SINGULAR[cat]} de ${w} ${nombre}` : `${[`las ${n}`, `los ${n}`][cat === 'Walls' ? 1 : 0]} ${CATS[cat][0]} de ${w} ${nombre}`;
    caso('ordenar', frase, r => {
        if (r.tipo !== 'cifra') return `tipo ${r.tipo}: ${r.texto}`;
        const got = filas.filter(f => new Set(r.claves).has(clave(f))).map(f => f._v[m]).sort((x, y) => (dir === 'desc' ? y - x : x - y));
        return got.length === vals.length && got.every((x, k) => Math.abs(x - vals[k]) < 1e-9) ? null : `valores ${got.slice(0, 3)} ≠ ${vals.slice(0, 3)}`;
    });
}
for (const [cat, adj, m, dir] of [['Structural Framing', 'mas larga', 'lon', 'desc'], ['Pipes', 'mas corta', 'lon', 'asc'], ['Walls', 'mas largo', 'lon', 'desc']]) {
    const v = donde({ cat }).map(f => f._v[m]).filter(x => x !== null).sort((x, y) => (dir === 'desc' ? y - x : x - y))[0];
    caso('ordenar', `${cat === 'Walls' ? 'el' : 'la'} ${SINGULAR[cat]} ${adj}`, r => (r.tipo === 'cifra' && r.claves.length === 1 && filas.find(f => clave(f) === r.claves[0])._v[m] === v ? null : `${r.tipo} ${r.texto}`));
}
// «la categoría con más elementos sin código de partida»
{
    const malas = filas.filter(f => f._v.partidaVacia);
    const max = Math.max(...contarPor(malas, 'categoria').values());
    caso('ordenar', 'cual es la categoria con mas elementos sin codigo de partida', r => (r.tipo === 'cifra' && r.claves.length === max ? null : `${r.claves?.length} ≠ ${max}`));
}

// 3 · PORCENTAJE: la parte entre el total que se escribió antes de «que/no/son/están…».
const pct = (a, b) => (r) => {
    if (r.tipo !== 'cifra') return `tipo ${r.tipo}: ${r.texto}`;
    const m = /([\d,]+) de ([\d,]+)/.exec(r.cabeza || r.texto);
    return m && numero(m[1]) === a && numero(m[2]) === b ? null : `«${r.cabeza}» ≠ ${a} de ${b}`;
};
caso('porcentaje', '¿qué porcentaje de los elementos no tiene nivel?', pct(donde({ nivel: null }).length, filas.length));
caso('porcentaje', 'porcentaje de elementos sin nivel', pct(donde({ nivel: null }).length, filas.length));
for (const [m, fm] of Object.entries(MODELO)) caso('porcentaje', `que porcentaje de los elementos de ${fm[0]} no tienen nivel`, pct(donde({ modelo: m, nivel: null }).length, donde({ modelo: m }).length));
for (const [cat, formas] of Object.entries(CATS)) {
    for (const [m, fm] of Object.entries(MODELO)) caso('porcentaje', `que porcentaje de las ${formas[0]} son de ${fm[0]}`, pct(donde({ cat, modelo: m }).length, donde({ cat }).length));
    for (const [n, fn] of Object.entries(NIVELES)) caso('porcentaje', `que porcentaje de las ${formas[0]} esta en el ${fn[0]}`, pct(donde({ cat, nivel: nivelNum(n) }).length, donde({ cat }).length));
    caso('porcentaje', `que porcentaje de las ${formas[0]} tiene la marca vacia`, pct(donde({ cat }).filter(f => f._v.marcaVacia).length, donde({ cat }).length));
}
// Seguir un porcentaje: el filtro nuevo cambia el total.
for (const [m, fm] of Object.entries(MODELO)) caso('porcentaje', `y en ${fm[0]}`, pct(donde({ modelo: m, nivel: null }).length, donde({ modelo: m }).length), 'que porcentaje de los elementos no tiene nivel');

// 4 · COMPARAR con unidad: «columnas con volumen mayor a 2 m3», «entre 1 y 2 m3», «más de 300 cm».
const OPS = [['mayor a', (x, a) => x > a], ['menor que', (x, a) => x < a], ['mas de', (x, a) => x > a], ['menos de', (x, a) => x < a], ['mayor o igual a', (x, a) => x >= a], ['al menos', (x, a) => x >= a]];
for (const [m, [nombre, unidad]] of Object.entries(MEDIDA)) for (const cat of CON_MEDIDA[m]) for (const a of [1, 2.5, 3]) {
    for (const [op, fn] of OPS) {
        const fs = donde({ cat }).filter(f => f._v[m] !== null && fn(f._v[m], a));
        caso('comparar', `${CATS[cat][0]} con ${nombre} ${op} ${a} ${unidad}`, igualClaves(fs));
        caso('comparar', `cuantas ${CATS[cat][0]} tienen ${nombre} ${op} ${String(a).replace('.', ',')}`, igualClaves(fs));   // sin unidad: la de la columna
    }
    const entre = donde({ cat }).filter(f => f._v[m] !== null && f._v[m] >= a && f._v[m] <= a + 1);
    caso('comparar', `${CATS[cat][0]} con ${nombre} entre ${a} y ${a + 1} ${unidad}`, igualClaves(entre));
    caso('comparar', `${CATS[cat][0]} ${['mayores a', 'de mas de'][a === 1 ? 0 : 1]} ${a} ${unidad}`, igualClaves(donde({ cat }).filter(f => f._v[m] !== null && f._v[m] > a)));
}
for (const cm of [150, 300, 800]) caso('comparar', `vigas de longitud mayor a ${cm} cm`, igualClaves(donde({ cat: 'Structural Framing' }).filter(f => f._v.lon > cm / 100)));
for (const mm of [60, 105, 150]) caso('comparar', `tuberias de mas de ${mm} mm`, igualClaves(donde({ cat: 'Pipes' }).filter(f => f._v.diam > mm)));
caso('comparar', 'tuberias de diametro menor a 4 pulgadas', igualClaves(donde({ cat: 'Pipes' }).filter(f => f._v.diam < 101.6)));

// 5 · NEGAR: «que no son de estructuras», «excepto los del nivel 1», «salvo las de sanitarias».
for (const [cat, formas] of Object.entries(CATS)) for (const [n, fn] of Object.entries(NIVELES)) {
    caso('negar', `${formas[0]} que no son del ${fn[0]}`, igualClaves(donde({ cat, noNivel: nivelNum(n) })));
    caso('negar', `${formas[formas.length - 1]} excepto los del ${fn[fn.length - 1]}`, igualClaves(donde({ cat, noNivel: nivelNum(n) })));
}
for (const [n, fn] of Object.entries(NIVELES)) for (const [m, fm] of Object.entries(MODELO)) {
    caso('negar', `elementos del ${fn[0]} que no son de ${fm[0]}`, igualClaves(donde({ nivel: nivelNum(n), noModelo: m })));
    caso('negar', `cuenta todo el ${fn[1] || fn[0]} salvo lo de ${fm[fm.length - 1]}`, igualClaves(donde({ nivel: nivelNum(n), noModelo: m })));
}
for (const [cat, formas] of Object.entries(CATS)) caso('negar', `elementos de estructuras excepto ${formas[0]}`, igualClaves(filas.filter(f => f._v.modelo === 'ST' && f._v.cat !== cat)));

// 6 · AGRUPAR por tipo y BUSCAR texto: «qué tipos de muro hay y cuántos de cada uno», «columnas de 65x65».
const porTipo = cat => (r) => {
    if (r.tipo !== 'cifra' || !r.tabla) return `tipo ${r.tipo}: ${r.texto}`;
    const esperado = contarPor(donde({ cat }), 'tipo');
    const real = new Map(r.tabla.filas.map(x => [x.celdas[0], numero(x.celdas[1])]));
    return real.size === esperado.size && [...esperado].every(([k, n]) => real.get(k) === n) ? null : 'tabla por tipo distinta';
};
for (const [cat, formas] of Object.entries(CATS)) for (const form of formas) {
    for (const frase of [`${form} por tipo`, `que tipos de ${form} hay`, `¿qué tipos de ${form} hay y cuántos de cada uno?`, `${form} agrupados por tipo`]) caso('agrupar', frase, porTipo(cat));
    caso('agrupar', `cuantos tipos de ${form} hay`, r => (r.tipo === 'cifra' && r.tabla?.filas.length === new Set(donde({ cat }).map(f => f._v.tipo)).size && /^\d+ tipos?/.test(r.cabeza) ? null : `${r.texto}`));
}
for (const [cat, texto] of [['Structural Columns', '65x65'], ['Structural Columns', '40x40'], ['Structural Framing', '30x60'], ['Doors', '0.90x2.10']]) {
    const fs = donde({ cat }).filter(f => f._v.tipo.toLowerCase().includes(texto));
    caso('texto', `${CATS[cat][0]} de ${texto}`, igualClaves(fs));
    if (!texto.includes('.')) caso('texto', `${CATS[cat][0]} de ${texto.replace('x', ' x ')}`, igualClaves(fs));
}
// La sección en metros encuentra la escrita en centímetros, y al revés: «0.65x0.65» ↔ «C-65x65».
caso('texto', 'columnas de 0.65x0.65', igualClaves(donde({ cat: 'Structural Columns' }).filter(f => f._v.tipo.toLowerCase().includes('65x65'))));
caso('texto', 'puertas de 90x210', igualClaves(donde({ cat: 'Doors' }).filter(f => f._v.tipo.toLowerCase().includes('0.90x2.10'))));
caso('texto', 'elementos llamados PCF-04', igualClaves(filas.filter(f => f._v.tipo === 'PCF-04')));
caso('texto', 'puertas "pcf-04"', igualClaves(filas.filter(f => f._v.tipo === 'PCF-04')));
for (const [n, fn] of Object.entries(NIVELES)) caso('agrupar', `¿dónde están las ${CATS.Doors[0]} del ${fn[0]}?`, igualClaves(donde({ cat: 'Doors', nivel: nivelNum(n) }), true));

// 7 · CATÁLOGO: «qué parámetros tienen las columnas», «qué valores toma la marca».
for (const [cat, formas] of Object.entries(CATS)) {
    const fs = donde({ cat });
    const conDato = new Set(); for (const f of fs) for (const [k, x] of Object.entries(f)) if (k.includes('::') && x !== '' && x != null) conDato.add(k);
    caso('catalogo', `¿qué parámetros tienen las ${formas[0]}?`, r => (r.tipo === 'cifra' && r.tabla?.filas.length === conDato.size ? null : `${r.tabla?.filas.length} ≠ ${conDato.size}`));
    caso('catalogo', `que valores toma la marca en las ${formas[0]}`, r => (r.tipo === 'cifra' && r.tabla?.filas.length === new Set(fs.map(f => f['Datos de identidad::Marca'] || '(sin valor)')).size ? null : r.texto));
}

// 8 · DOS ÓRDENES: la segunda sobre el resultado de la primera.
const COLORES = [['rojo', '#EF4444'], ['azul', '#2563EB'], ['verde', '#10B981']];
for (const [cat, formas] of Object.entries(CATS)) for (const [n, fn] of Object.entries(NIVELES)) {
    const fs = donde({ cat, nivel: nivelNum(n) });
    const [nombre, hex] = COLORES[casos.length % COLORES.length];
    caso('dosOrdenes', `aisla ${formas[0]} del ${fn[0]} y pintalos de ${nombre}`, r => igualClaves(fs, true)(r) || (r.pintar?.[0]?.hex === hex && mismas(new Set(r.pintar[0].claves), set(fs)) ? null : 'sin pintar'));
    caso('dosOrdenes', `cuenta las ${formas[0]} del ${fn[0]} y aíslalas`, igualClaves(fs, true));
    caso('dosOrdenes', `muestra las ${formas[0]} del ${fn[0]} y pinta por disciplina`, r => igualClaves(fs, true)(r) || (r.pintar?.length === contarPor(fs, 'disciplina').size ? null : 'colores por disciplina'));
}

// 9 · PINTAR: un color, uno por grupo (leyenda = tabla), quitar.
for (const [g, frases] of Object.entries({ nivel: ['pinta por un color distinto por piso', 'colorea por nivel', 'pinta cada nivel de un color'], disciplina: ['pinta por disciplina'], categoria: ['pinta por categoria'] })) {
    const esperado = contarPor(filas, g);
    if (g === 'nivel') { esperado.clear(); for (const f of filas) { const k = ctx.nivelDe(f) ?? '∅'; esperado.set(k, (esperado.get(k) || 0) + 1); } }
    for (const frase of frases) caso('pintar', frase, r => (r.tipo === 'cifra' && r.pintar?.length === esperado.size && r.tabla?.colores?.length === esperado.size
        && r.pintar.reduce((s, p) => s + p.claves.length, 0) === filas.length ? null : `${r.tipo} ${r.pintar?.length} ≠ ${esperado.size}`));
}
for (const [cat, formas] of Object.entries(CATS)) {
    caso('pintar', `pinta las ${formas[0]} por tipo`, r => (r.tipo === 'cifra' && r.pintar?.length === new Set(donde({ cat }).map(f => f._v.tipo)).size ? null : r.texto));
    caso('pintar', `pinta de azul las ${formas[0]}`, r => (r.pintar?.[0]?.hex === '#2563EB' && mismas(new Set(r.pintar[0].claves), set(donde({ cat }))) ? null : r.texto));
}
caso('pintar', 'quita los colores', r => (r.quitarColores ? null : r.texto));
caso('pintar', 'pinta las columnas', r => (r.tipo === 'pide' ? null : `sin color ni grupo dio ${r.tipo}`));

// 10 · FALTA o CONTIENE información en una columna nombrada.
const vacioC = x => !x, conTexto = t => x => !!x && x.toLowerCase().includes(t);
caso('falta', 'aislame aquellos elementos que no tengan informacion en comentarios', igualClaves(donde({ coment: vacioC }), true));
for (const [cat, formas] of Object.entries(CATS)) {
    caso('falta', `${formas[0]} sin comentarios`, igualClaves(donde({ cat, coment: vacioC })));
    caso('falta', `${formas[0]} que no tengan comentarios`, igualClaves(donde({ cat, coment: vacioC })));
    caso('falta', `${formas[0]} con los comentarios vacios`, igualClaves(donde({ cat, coment: vacioC })));
    caso('falta', `${formas[0]} que tengan comentarios`, igualClaves(donde({ cat, coment: x => !!x })));
    caso('falta', `${formas[0]} que tengan informacion en comentarios`, igualClaves(donde({ cat, coment: x => !!x })));
    caso('falta', `${formas[0]} que tengan observado en comentarios`, igualClaves(donde({ cat, coment: conTexto('observado') })));
    caso('falta', `${formas[0]} cuyos comentarios digan observado`, igualClaves(donde({ cat, coment: conTexto('observado') })));
    caso('falta', `${formas[0]} que no tengan observado en comentarios`, igualClaves(donde({ cat, coment: x => !conTexto('observado')(x) })));
    caso('falta', `${formas[0]} con "observado en obra" en comentarios`, igualClaves(donde({ cat, coment: conTexto('observado en obra') })));
}

// 11 · Lo que NO se entiende sigue sin cifra (definiciones, preguntas abiertas, palabras que sobran).
for (const f of ['¿qué elementos no tienen parámetros completos?', '¿qué está mal en el modelo de estructuras?', 'columnas rojas', 'muros grandes',
    'que nivel tiene mas de 1000 tuberias', 'columnas mayores', 'aisla las vigas nuevas', 'cuantas columnas no', 'pinta las columnas bonitas de rojo'])
    caso('sinCifra', f, r => (r.tipo === 'cifra' ? `dio cifra: ${r.texto}` : null));

// ── Correr las frases (y su ficha) ────────────────────────────────────────────────────────────────────────────────
let fichasBien = 0, fichasMal = 0;
const fallosFicha = [];
for (const c of casos) {
    let previo = null;
    for (const p of [].concat(c.previo || [])) { const x = preguntar(p, previo); if (x.r.tipo === 'cifra') previo = x.i; }
    const { i, r } = preguntar(c.frase, previo);
    const error = c.comprobar(r, i);
    porPieza[c.pieza] ??= { bien: 0, mal: 0 };
    if (error) { porPieza[c.pieza].mal++; fallos.push({ pieza: c.pieza, frase: c.frase, previo: c.previo, error, entendi: r.entendi, uso: i.uso?.filter(([, u]) => !u).map(([p]) => p) }); continue; }
    porPieza[c.pieza].bien++; bien++;
    // La ficha: la frase traducida, validada, da lo mismo.
    if (r.tipo !== 'cifra' || i.accion === 'quitarColores') continue;
    const ficha = fichaDeIntento(i);
    const v = validarFicha(JSON.parse(JSON.stringify(ficha)), frente);
    if (!v.ok) { fichasMal++; fallosFicha.push({ frase: c.frase, motivos: v.motivos, ficha }); continue; }
    const r2 = responder(v.intento, filas, ctx);
    if (r2.tipo !== 'cifra' || !mismas(new Set(r2.claves), new Set(r.claves)) || (!!r.pintar !== !!r2.pintar)) { fichasMal++; fallosFicha.push({ frase: c.frase, r: r.cabeza, r2: r2.cabeza || r2.texto, ficha }); continue; }
    fichasBien++;
}

// ── Palabras que sobran en las frases nuevas: nunca cifra ─────────────────────────────────────────────────────────
const SOBRAN = ['placas', 'grandes', 'del bloque b', 'nuevas', 'bonitas', '7'];
let sobraBien = 0;
const sobraFallos = [];
const conCifra = casos.filter(c => !c.previo && c.pieza !== 'sinCifra' && c.pieza !== 'seguir').filter((_, k) => k % 5 === 0);
conCifra.forEach((c, k) => {
    const ps = c.frase.replace(/[¿?]/g, '').split(' ');
    // Nunca entre comillas: lo que va entre comillas es el texto buscado, literal (ahí una palabra más SÍ es la pregunta).
    const abiertas = i => ps.slice(0, i).join(' ').split('"').length % 2 === 0;
    let pos = 1 + (k % Math.max(1, ps.length - 1));
    while (pos < ps.length && abiertas(pos)) pos++;
    const frase = [...ps.slice(0, pos), SOBRAN[k % SOBRAN.length], ...ps.slice(pos)].join(' ');
    const { r } = preguntar(frase);
    if (r.tipo === 'cifra') sobraFallos.push({ frase, texto: r.texto }); else sobraBien++;
});

// ── Fichas escritas a mano ────────────────────────────────────────────────────────────────────────────────────────
const fichaCasos = [];
const ficha = (nombre, f, comprobar) => fichaCasos.push({ nombre, f, comprobar });
const rechaza = (...palabras) => v => (v.ok ? 'la aceptó' : palabras.every(p => v.motivos.join(' ').includes(p)) ? null : `motivos: ${v.motivos.join(' | ')}`);
ficha('contar columnas del nivel 1 por tipo', { accion: 'contar', filtros: [{ tipo: 'categoria', valores: ['Structural Columns'] }, { tipo: 'nivel', valores: ['nivel 1'] }], agrupar: [{ columna: 'tipo' }] },
    v => { if (!v.ok) return v.motivos.join(' | '); const r = responder(v.intento, filas, ctx); return igualClaves(donde({ cat: 'Structural Columns', nivel: 1 }))(r) || (r.tabla.filas.length === new Set(donde({ cat: 'Structural Columns', nivel: 1 }).map(f => f._v.tipo)).size ? null : 'tabla'); });
ficha('volumen > 2 m3 negado y pintado', { accion: 'contar', ver: 'aislar', pintar: { color: 'rojo' }, filtros: [{ tipo: 'categoria', valores: ['Walls'] }, { tipo: 'comparar', medida: 'volumen', op: '>', valor: 2, unidad: 'm3', negado: true }] },
    v => { if (!v.ok) return v.motivos.join(' | '); const r = responder(v.intento, filas, ctx); return igualClaves(donde({ cat: 'Walls' }).filter(f => !(f._v.vol > 2)), true)(r) || (r.pintar?.[0]?.hex === '#EF4444' ? null : 'color'); });
ficha('porcentaje con enTotal', { accion: 'contar', porcentaje: true, filtros: [{ tipo: 'categoria', valores: ['Doors'], enTotal: true }, { tipo: 'disciplina', valores: [[...vocab.disciplinas].find(d => d.startsWith('AR'))] }] },
    v => (v.ok ? pct(donde({ cat: 'Doors', modelo: 'AR' }).length, donde({ cat: 'Doors' }).length)(responder(v.intento, filas, ctx)) : v.motivos.join(' | ')));
ficha('ordenar elementos', { accion: 'sumar', medida: { medida: 'longitud' }, filtros: [{ tipo: 'categoria', valores: ['Pipes'] }], ordenar: { dir: 'desc', objetivo: 'elementos', limite: 5 } },
    v => { if (!v.ok) return v.motivos.join(' | '); const r = responder(v.intento, filas, ctx); const top = donde({ cat: 'Pipes' }).map(f => f._v.lon).sort((a, b) => b - a).slice(0, 5); const got = filas.filter(f => r.claves.includes(clave(f))).map(f => f._v.lon).sort((a, b) => b - a); return got.join() === top.join() ? null : `${got} ≠ ${top}`; });
ficha('revisión vacío por nombre común', { accion: 'revisar', revision: { tipo: 'vacio', columna: 'comentarios' }, filtros: [{ tipo: 'categoria', valores: ['Floors'] }] },
    v => (v.ok ? igualClaves(donde({ cat: 'Floors', coment: vacioC }))(responder(v.intento, filas, ctx)) : v.motivos.join(' | ')));
// Encadenar: el resultado de una ficha entra en la siguiente.
ficha('encadenar: columnas del nivel 2 → las de volumen < 1 m3 → por tipo', null, () => {
    const a = validarFicha({ accion: 'contar', filtros: [{ tipo: 'categoria', valores: ['Structural Columns'] }, { tipo: 'nivel', valores: ['nivel 2'] }] }, frente);
    const ra = responder(a.intento, filas, ctx);
    const b = validarFicha({ accion: 'contar', filtros: [filtroDeResultado(ra, 'columnas del nivel 2'), { tipo: 'comparar', columna: 'Cotas::Volumen', op: '<', valor: 1 }] }, frente);
    if (!b.ok) return b.motivos.join(' | ');
    const rb = responder(b.intento, filas, ctx);
    const c = validarFicha({ accion: 'contar', filtros: [filtroDeResultado(rb)], agrupar: [{ columna: 'tipo' }], ver: 'aislar' }, frente);
    if (!c.ok) return c.motivos.join(' | ');
    const rc = responder(c.intento, filas, ctx);
    const esperado = donde({ cat: 'Structural Columns', nivel: 2 }).filter(f => f._v.vol < 1);
    return igualClaves(esperado, true)(rc) || (rc.tabla.filas.reduce((s, f) => s + numero(f.celdas[1]), 0) === esperado.length ? null : 'tabla');
});
ficha('encadenar con negado: todo el nivel 1 menos el resultado anterior', null, () => {
    const ra = responder(validarFicha({ accion: 'contar', filtros: [{ tipo: 'categoria', valores: ['Walls'] }] }, frente).intento, filas, ctx);
    const v = validarFicha({ accion: 'contar', filtros: [{ tipo: 'nivel', valores: ['nivel 1'] }, { ...filtroDeResultado(ra), negado: true }] }, frente);
    return v.ok ? igualClaves(donde({ nivel: 1 }).filter(f => f._v.cat !== 'Walls'))(responder(v.intento, filas, ctx)) : v.motivos.join(' | ');
});
// Inválidas: se rechazan con el motivo.
ficha('sin acción', { filtros: [] }, rechaza('accion'));
ficha('acción desconocida', { accion: 'borrar' }, rechaza('accion'));
ficha('campo desconocido', { accion: 'contar', where: {} }, rechaza('where'));
ficha('categoría que no existe', { accion: 'contar', filtros: [{ tipo: 'categoria', valores: ['Placas'] }] }, rechaza('Placas', 'Hay:'));
ficha('nivel que no existe', { accion: 'contar', filtros: [{ tipo: 'nivel', valores: ['nivel 9'] }] }, rechaza('nivel 9'));
ficha('columna que no existe', { accion: 'contar', filtros: [{ tipo: 'conDato', columna: 'Datos::Inventada' }] }, rechaza('Inventada'));
ficha('comparar sin número', { accion: 'contar', filtros: [{ tipo: 'comparar', medida: 'volumen', op: '>', valor: 'dos' }] }, rechaza('número'));
ficha('entre sin valor2', { accion: 'contar', filtros: [{ tipo: 'comparar', medida: 'volumen', op: 'entre', valor: 2 }] }, rechaza('valor2'));
ficha('entre al revés', { accion: 'contar', filtros: [{ tipo: 'comparar', medida: 'volumen', op: 'entre', valor: 3, valor2: 1 }] }, rechaza('valor2'));
ficha('unidad inventada', { accion: 'contar', filtros: [{ tipo: 'comparar', medida: 'volumen', op: '>', valor: 2, unidad: 'barriles' }] }, rechaza('barriles'));
ficha('sumar sin medida', { accion: 'sumar' }, rechaza('medida'));
ficha('revisar sin revisión', { accion: 'revisar' }, rechaza('revision'));
ficha('vacío sin columna', { accion: 'revisar', revision: { tipo: 'vacio' } }, rechaza('columna'));
ficha('ordenar grupos sin agrupar', { accion: 'contar', ordenar: { dir: 'desc', objetivo: 'grupos' } }, rechaza('agrupar'));
ficha('ordenar elementos sin medida', { accion: 'contar', ordenar: { dir: 'desc', objetivo: 'elementos', limite: 3 } }, rechaza('medida'));
ficha('límite no entero', { accion: 'contar', agrupar: ['nivel'], ordenar: { dir: 'desc', objetivo: 'grupos', limite: 1.5 } }, rechaza('limite'));
ficha('pintar por grupo sin agrupar', { accion: 'contar', pintar: { porGrupo: true } }, rechaza('agrupar'));
ficha('color inventado', { accion: 'contar', pintar: { color: 'turquesa fosforito' } }, rechaza('color'));
ficha('enTotal sin porcentaje', { accion: 'contar', filtros: [{ tipo: 'categoria', valores: ['Doors'], enTotal: true }] }, rechaza('enTotal'));
ficha('elementos sin lista', { accion: 'contar', filtros: [{ tipo: 'elementos', claves: 'todas' }] }, rechaza('claves'));
ficha('versión futura', { version: 2, accion: 'contar' }, rechaza('Versión'));
ficha('no es objeto', 'cuenta las columnas', rechaza('objeto'));
let fichaManoBien = 0;
const fichaManoFallos = [];
for (const c of fichaCasos) {
    const e = c.f === null ? c.comprobar() : c.comprobar(validarFicha(c.f, frente));
    if (e) fichaManoFallos.push({ ficha: c.nombre, error: e }); else fichaManoBien++;
}

for (const f of fallos.slice(0, 25)) console.log('✗', JSON.stringify(f));
for (const f of fallosFicha.slice(0, 10)) console.log('✗ FICHA', JSON.stringify(f).slice(0, 600));
for (const f of sobraFallos.slice(0, 10)) console.log('✗ SOBRA', JSON.stringify(f));
for (const f of fichaManoFallos) console.log('✗ FICHA A MANO', JSON.stringify(f));
console.log(JSON.stringify({ suite: 'preguntar.piezas', frases: casos.length, correctas: bien, equivocadas: fallos.length, porPieza,
    fichasDeFrases: `${fichasBien}/${fichasBien + fichasMal} iguales`, fichasAMano: `${fichaManoBien}/${fichaCasos.length}`,
    conPalabraQueSobra: `${sobraBien}/${conCifra.length} sin cifra` }));
process.exitCode = fallos.length || fichasMal || sobraFallos.length || fichaManoFallos.length ? 1 : 0;
