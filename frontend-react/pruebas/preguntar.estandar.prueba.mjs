// Banco del ESTÁNDAR de parámetros del frente (docs/visor/91). Lee un Excel de reglas como lo daría SheetJS, lo
// cruza con el frente de prueba y compara cada cifra con un ORÁCULO que cuenta sobre la verdad de cada fila (`_v` y
// el índice), sin pasar por estandar.js. También: las frases que lo piden, la ficha, y los avisos de lo que no se revisa.
//   node frontend-react/pruebas/preguntar.estandar.prueba.mjs
import { prepararFrente, C } from './preguntar.frente.mjs';
import { entender, crearVocabulario } from '../src/lib/preguntar/entender.js';
import { responder, columnasQuePide, valoresDelFrente } from '../src/lib/preguntar/responder.js';
import { fichaDeIntento, validarFicha } from '../src/lib/preguntar/ficha.js';
import { leerHojaDeEstandar, leerHojaDeSinonimos, leerLibroDeEstandar, plantillaDeEstandar, categoriasDeRegla, clavesDeParametro }
    from '../src/lib/preguntar/estandar.js';
import { inventoryRowKey } from '../src/lib/inventoryIdentity.js';

let ok = 0, mal = 0;
const caso = (nombre, cond, detalle = '') => { if (cond) ok++; else { mal++; console.error('FALLA:', nombre, detalle); } };

const HOJA = [
    ['Estándar BIM del hospital'],
    [],
    ['Frente', 'Categoría', 'Parámetro', 'Obligatorio', 'Valores admitidos o patrón'],
    ['', 'Columnas estructurales', '03_05_DSI_CodigoDePartida', 'Sí', ''],
    ['', 'Muros', 'Comentarios', 'sí', ''],
    ['', 'Tuberías', 'Diámetro', 'Sí', '110 mm; 160 mm'],
    ['', 'Todas', 'Marca', 'No', '^M-[0-9]$'],
    ['OTRO FRENTE', 'Muros', 'Marca', 'Sí', ''],
    ['', 'Zapatas', 'Marca', 'Sí', ''],
    ['', 'Puertas', 'Resistencia al fuego', 'Sí', ''],
    ['', 'Columnas', 'Marca', 'x', ''],
    ['', 'Ventanas', 'Marca', 'Sí', '/[(/'],
    ['', '', '', '', ''],
];
const leida = leerHojaDeEstandar(HOJA, { frente: ['F_HOSPITAL', 'Hospital'] });
caso('se leen las reglas: 7 de 10 filas (sin la de otro frente ni la del patrón roto)', leida.ok && leida.reglas.length === 7, leida.reglas.length);
caso('...dice qué columna tomó', leida.rotulos.categoria === 'B · Categoría' && leida.rotulos.admitidos === 'E · Valores admitidos o patrón');
caso('...avisa la fila de otro frente', leida.avisos.some(a => /1 fila es de otro frente/.test(a)));
caso('...avisa el patrón que no vale, con su fila', leida.avisos.some(a => /Fila 12: el patrón/.test(a)));
caso('...«No» no es obligatorio; «x» sí', leida.reglas.find(r => r.parametro === 'Marca' && r.categoria === 'Todas').obligatorio === false
    && leida.reglas.find(r => r.categoria === 'Columnas').obligatorio === true);
caso('...valores con «;» y patrón', leida.reglas.find(r => r.categoria === 'Tuberías').admitidos.join('|') === '110 mm|160 mm'
    && leida.reglas.find(r => r.categoria === 'Todas').patron === '^M-[0-9]$');
caso('una hoja sin encabezados no da reglas, y lo dice', !leerHojaDeEstandar([['a', 'b'], ['c', 'd']]).ok
    && /Categoría/.test(leerHojaDeEstandar([['a', 'b']]).motivo));
const libro = leerLibroDeEstandar({ Portada: [['nada']], 'Sinónimos': [['Palabra', 'Categoría'], ['zapatas', 'Losas'], ['ZAPATAS', 'Floors']], 'Requisitos BIM': HOJA },
    { frente: ['F_HOSPITAL'] });
caso('libro: toma la hoja «Requisitos» y la de «Sinónimos»', libro.hojaDeEstandar === 'Requisitos BIM' && libro.estandar.reglas.length === 7
    && libro.hojaDeSinonimos === 'Sinónimos' && libro.sinonimos.sinonimos.zapatas.join('|') === 'Losas|Floors');
const plantilla = plantillaDeEstandar();
caso('la plantilla se lee a sí misma', leerHojaDeEstandar(plantilla['Estándar']).reglas.length === 4 && leerHojaDeSinonimos(plantilla['Sinónimos']).ok);

// ── El frente de prueba ───────────────────────────────────────────────────────────────────────────────────────────
const base = prepararFrente();
const estandar = { version: 1, reglas: leida.reglas, archivo: 'estandar.xlsx' };
const ctx = { ...base.ctx, estandar, sinonimos: {} };
const { filas } = base;
caso('categorías: «Columnas estructurales» y «Columnas» → Structural Columns; «Todas» → todas; «Zapatas» → ninguna',
    categoriasDeRegla('Columnas estructurales', ['Structural Columns', 'Walls']).join() === 'Structural Columns'
    && categoriasDeRegla('columnas', ['Structural Columns', 'Walls']).join() === 'Structural Columns'
    && categoriasDeRegla('Todas', ['A', 'B']).length === 2 && categoriasDeRegla('Zapatas', ['Floors']).length === 0
    && categoriasDeRegla('Zapatas', ['Floors'], { zapatas: ['Floors'] }).join() === 'Floors');
caso('parámetro por su nombre en cualquier grupo, o la clave exacta', clavesDeParametro('Comentarios', base.ctx.claves).join() === C.coment
    && clavesDeParametro(C.partida, base.ctx.claves).join() === C.partida && clavesDeParametro('Resistencia al fuego', base.ctx.claves).length === 0);

// ORÁCULO: por fila, qué reglas incumple. Lee los campos crudos y la verdad `_v`; no llama a estandar.js.
const idx = f => Number(f.external_id.slice(1)) - 1;
const marcaPatronMal = f => !f._v.marcaVacia && (idx(f) % 17) >= 10;          // «M-10»…«M-16» no son ^M-[0-9]$
function fallos(f, sinonimoZapatas = false) {
    const v = f._v, m = [];
    if (marcaPatronMal(f)) m.push('Marca patrón');
    if (v.cat === 'Structural Columns' && v.partidaVacia) m.push('Partida');
    if (v.cat === 'Structural Columns' && v.marcaVacia) m.push('Marca col');
    if (v.cat === 'Walls' && !v.coment) m.push('Comentarios');
    if (v.cat === 'Pipes' && ![110, 160].includes(v.diam)) m.push('Diámetro');
    if (v.cat === 'Doors') m.push('Resistencia');
    if (sinonimoZapatas && v.cat === 'Floors' && v.marcaVacia) m.push('Marca zapata');
    return m;
}
const claves = xs => xs.map(inventoryRowKey).sort().join();
const preguntar = (frase, c = ctx, vocab = base.vocab) => {
    const i = entender(frase, vocab);
    return { i, r: responder(i, filas, c, {}) };
};

{
    const { i, r } = preguntar('elementos sin los parámetros completos');
    const esperado = filas.filter(f => fallos(f).length);
    caso('«sin los parámetros completos» es la revisión del estándar', i.accion === 'revisar' && i.revision?.tipo === 'estandar' && !i.dudas.length);
    caso('...la cifra es la del oráculo', r.tipo === 'cifra' && claves(r.claves.map(k => filas.find(f => inventoryRowKey(f) === k))) === claves(esperado),
        `${r.claves?.length} vs ${esperado.length}`);
    caso('...y lo dice en la cabeza', r.cabeza.startsWith(`${esperado.length.toLocaleString('es-PE')} elementos no cumplen el estándar, de 1,800 revisados`), r.cabeza);
    const fila = (cat, par) => r.tabla.filas.find(x => x.celdas[0].startsWith(cat) && x.celdas[1].startsWith(par));
    const de = cat => filas.filter(f => f._v.cat === cat);
    const tuber = fila('Tuberías', 'Diámetro');
    caso('...tabla: tuberías, diámetro fuera de lo admitido', tuber && tuber.celdas[0] === 'Tuberías (Pipes)'
        && tuber.celdas[2] === de('Pipes').length.toLocaleString('es-PE') && tuber.celdas[3] === '0'
        && tuber.celdas[4] === de('Pipes').filter(f => ![110, 160].includes(f._v.diam)).length.toLocaleString('es-PE'), tuber?.celdas.join(' | '));
    const muros = fila('Muros', 'Comentarios');
    caso('...tabla: muros sin comentarios, y la fila aísla esos', muros && muros.celdas[3] === de('Walls').filter(f => !f._v.coment).length.toLocaleString('es-PE')
        && claves(muros.claves.map(k => filas.find(f => inventoryRowKey(f) === k))) === claves(de('Walls').filter(f => !f._v.coment)));
    const puertas = fila('Puertas', 'Resistencia');
    caso('...puertas: la columna no existe, a todas les falta, y se dice', puertas && puertas.celdas[3] === de('Doors').length.toLocaleString('es-PE')
        && r.notas.some(n => /no tiene ninguna columna «Resistencia al fuego»/.test(n)));
    caso('...la marca es opcional: «(opcional)», sin dato no falla', fila('Todas', 'Marca (opcional)')?.celdas[3] === '0');
    caso('...% que cumple', muros.celdas[5] === `${(100 * de('Walls').filter(f => f._v.coment).length / de('Walls').length).toLocaleString('es-PE', { maximumFractionDigits: 1 })} %`);
    caso('...«Zapatas» no está en el frente: se dice', r.notas.some(n => /categorías que este frente no tiene: «Zapatas»/.test(n)));
    caso('...dice qué estándar y cuántas reglas', r.notas.some(n => /reglas revisadas de 7 \(estandar\.xlsx\)/.test(n)));
}
{
    const { i, r } = preguntar('qué le falta a las columnas');
    const esperado = filas.filter(f => f._v.cat === 'Structural Columns' && fallos(f).length);
    caso('«qué le falta a las columnas»: estándar + categoría', i.revision?.tipo === 'estandar' && i.filtros.some(f => f.tipo === 'categoria' && f.valores.includes('Structural Columns')) && !i.dudas.length);
    caso('...solo las reglas de columnas (y «Todas»)', r.tabla.filas.every(x => /Columnas|Todas/.test(x.celdas[0])) && r.tabla.filas.length === 3, r.tabla?.filas.map(x => x.celdas[0]).join());
    caso('...cifra del oráculo', r.claves.length === esperado.length, `${r.claves.length} vs ${esperado.length}`);
}
for (const frase of ['QUE LE FALTA A LAS COLUMNAS', 'segun el estandar', 'revisa el modelo contra los requisitos', 'elementos que no cumplen el estándar',
    'cuántos muros no cumplen el estandar', 'aísla los que no cumplen el estándar', 'tuberías del nivel 2 sin los parámetros completos', 'parametros incompletos por nivel',
    'elementos fuera del estándar', 'qué les falta a las tuberías']) {
    const i = entender(frase, base.vocab);
    caso(`«${frase}» → estándar, sin dudas`, i.revision?.tipo === 'estandar' && !i.dudas.length && !i.noPuedo.length, JSON.stringify(i.dudas));
}
caso('«cumplen la norma» sigue siendo lo que no se calcula', entender('cuántas columnas cumplen la norma', base.vocab).noPuedo.length > 0);
{
    const { i, r } = preguntar('muros con los parámetros completos');
    const muros = filas.filter(f => f._v.cat === 'Walls');
    caso('«con los parámetros completos»: los que cumplen', i.revision?.cumplen === true && r.claves.length === muros.filter(f => !fallos(f).length).length
        && /cumplen el estándar, de/.test(r.cabeza), r.cabeza);
}
{
    const { r } = preguntar('cuántas tuberías del nivel 2 no cumplen el estándar');
    const n2 = new Set(['NIVEL 02', 'Nivel 2', 'Nivle 2']);
    const esperado = filas.filter(f => f._v.cat === 'Pipes' && f._v.nivel === 2 && fallos(f).length);
    caso('con nivel: el oráculo', r.claves?.length === esperado.length && esperado.every(f => n2.has(f[C.ref])), `${r.claves?.length} vs ${esperado.length}`);
}
{
    const { r } = preguntar('qué porcentaje de tuberías no cumple el estándar');
    const t = filas.filter(f => f._v.cat === 'Pipes');
    const n = t.filter(f => fallos(f).length).length;
    caso('porcentaje sobre las tuberías', r.tipo === 'cifra'
        && r.cabeza === `${(100 * n / t.length).toLocaleString('es-PE', { maximumFractionDigits: 1 })} %: ${n} de ${t.length} elementos.`, r.cabeza);
}
{
    const { r } = preguntar('qué le falta a las ventanas');
    const esperado = filas.filter(f => f._v.cat === 'Windows' && fallos(f).length);
    caso('ventanas: solo la regla «Todas» (la suya tenía el patrón roto)', r.tabla.filas.length === 1 && r.claves.length === esperado.length);
}
{
    const sinonimos = { zapatas: ['Floors'] };
    const vocab = crearVocabulario({ ...valoresDelFrente(filas, base.ctx), columnas: base.ctx.claves, sinonimos });
    const { r } = preguntar('elementos sin los parámetros completos', { ...ctx, sinonimos }, vocab);
    caso('sinónimo del frente: «Zapatas» = Floors entra en la revisión', r.claves.length === filas.filter(f => fallos(f, true).length).length
        && !r.notas.some(n => /no tiene: «Zapatas»/.test(n)), r.claves.length);
    caso('...y en la frase: «qué le falta a las zapatas»', entender('qué le falta a las zapatas', vocab).filtros.some(f => f.valores?.includes('Floors')));
}
{
    const { r } = preguntar('elementos sin los parámetros completos', { ...base.ctx, estandar: null });
    caso('sin estándar: aviso, nunca cifra', r.tipo === 'aviso' && /Referencias/.test(r.texto));
    const i = entender('elementos sin los parámetros completos', base.vocab);
    const pide = columnasQuePide(i, ctx);
    caso('columnas a bajar: las del estándar', [C.partida, C.coment, C.diam, C.marca].every(k => pide.includes(k)), pide.join());
}
{
    const i = entender('aísla los muros que no cumplen el estándar', base.vocab);
    const ficha = fichaDeIntento(i);
    caso('ficha: revision estandar, ver aislar', ficha.revision?.tipo === 'estandar' && ficha.ver === 'aislar' && ficha.accion === 'revisar', JSON.stringify(ficha));
    const v = validarFicha(ficha, { ctx, vocab: base.vocab });
    const r1 = responder(i, filas, ctx, {}), r2 = v.ok ? responder(v.intento, filas, ctx, {}) : null;
    caso('...misma respuesta por frase y por ficha', v.ok && r2.cabeza === r1.cabeza && r2.claves.join() === r1.claves.join() && r2.aislar === true);
    const f2 = validarFicha({ accion: 'revisar', revision: { tipo: 'estandar', cumplen: true }, filtros: [{ tipo: 'categoria', valores: ['Walls'] }] }, { ctx, vocab: base.vocab });
    caso('...ficha con «cumplen»', f2.ok && responder(f2.intento, filas, ctx, {}).claves.length === filas.filter(f => f._v.cat === 'Walls' && !fallos(f).length).length);
    caso('...«cumplen» que no es booleano: se rechaza', !validarFicha({ accion: 'revisar', revision: { tipo: 'estandar', cumplen: 'si' } }, { ctx, vocab: base.vocab }).ok);
}

console.log(`${ok}/${ok + mal}`);
process.exit(mal ? 1 : 0);
