// PREGUNTAR · responder (v2, 8-dic-2026, docs/visor/86 §8). SIN IA y sin servidor nuevo: cuenta, suma y revisa sobre
// las MISMAS filas que la Planilla (window.postgresInventory, con las columnas pedidas a demanda), así que las cifras
// son las de la Planilla. Sumar usa su mismo `calcular` (inventoryTabla.js): mismas unidades, mismo redondeo.
//
// Una respuesta es de UN tipo:
//   cifra    el número, con lo que se entendió («Entendí: …») y cómo se calculó. Solo si no sobró ninguna palabra.
//   duda     quedaron palabras sin usar: se dice cuáles y el panel ofrece opciones. Sin cifra.
//   noPuedo  interferencias, geometría, normas, costos: «eso no lo calculo». Sin cifra.
//   aviso    lo pedido no existe en el frente («no hay columnas», «no hay nivel 7»). Sin cifra.
//   pide     falta un dato para responder (qué columna, qué unidad). Sin cifra.
// Funciones puras: el panel (PreguntarPanel.jsx) hace lo que toca al visor (aislar, colorear, cámara).

import { calcular, textoDeResultado, formatearNumero, leerValor } from '../inventoryTabla.js';
import { agruparModelos } from '../gruposDeModelos.js';
import { inventoryRowKey } from '../inventoryIdentity.js';
import { UNIDADES_DE_LONGITUD, PALETA_DE_FILTROS, NOMBRE_DE_REFERENCIA } from './sinonimos.js';
import { clavesDelEstandar, revisarEstandar } from './estandar.js';
import { normalizar } from './texto.js';
import { gruposDeNiveles } from './niveles.js';

export const CLAVES_DE_CATEGORIA = ['Standard::Revit Category', '__category__::__category__', 'Revit Category', 'Category'];
// Dónde guarda Revit el nivel de cada elemento, según la categoría (muro: restricción de base; pilar: nivel base; viga:
// nivel de referencia; losa: nivel), en castellano y en inglés. El nivel de un elemento es el primero que tenga dato.
export const CLAVES_DE_NIVEL = [
    'Restricciones::Nivel', 'Restricciones::Nivel base', 'Restricciones::Restricción de base', 'Restricciones::Nivel de referencia',
    'Restricciones::Nivel de planificación', 'Restricciones::Nivel de planificacion',
    'Constraints::Level', 'Constraints::Base Level', 'Constraints::Base Constraint', 'Constraints::Reference Level', 'Constraints::Schedule Level',
];
const RE_PARTIDA = /(c[oó]digo|cod\b|code).*(partida|item)|(partida|item).*(c[oó]digo|cod\b|code)|^dsi::.*c[oó]digo/i;
// Columnas donde puede estar el diámetro de una tubería, de la más a la menos probable.
const RE_DIAMETRO = /di[aá]metro|diameter|tama[nñ]o|\bsize\b/i;
const RE_DIAMETRO_EXACTO = /^(di[aá]metro|diameter|tama[nñ]o|size|di[aá]metro nominal|nominal diameter)$/i;
const RE_DIAMETRO_SECUNDARIO = /interno|inside|exterior|outside|aislamiento|insulation|barra|bar\b|curvatura|bend|vac[ií]o|total/i;
// Lo que se enseña de un elemento seleccionado, si el frente lo tiene.
const PRINCIPALES = [
    ['Marca', ['Datos de identidad::Marca', 'Identity Data::Mark']],
    ['Tipo', ['Datos de identidad::Nombre de tipo', 'Identity Data::Type Name', 'Otros::Tipo', 'Other::Type']],
    ['Familia', ['Otros::Familia', 'Other::Family', 'Datos de identidad::Familia']],
    ['Material', ['Materiales y acabados::Material estructural', 'Materials and Finishes::Structural Material']],
    ['Longitud', ['Cotas::Longitud', 'Dimensions::Length']],
    ['Área', ['Cotas::Área', 'Dimensions::Area']],
    ['Volumen', ['Cotas::Volumen', 'Dimensions::Volume']],
    ['Comentarios', ['Datos de identidad::Comentarios', 'Identity Data::Comments']],
];

const vacio = v => v === undefined || v === null || (Array.isArray(v) ? !v.some(x => String(x ?? '').trim()) : String(v).trim() === '');
const urnSegura = u => String(u ?? '').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const SIN = '(sin valor)';
const GRIS_DE_OTROS = '#9CA3AF';   // fuera de la paleta de Filtros: «los demás» al pintar por grupos
const nombreCorto = clave => String(clave).split('::').pop();
const plural = (n, uno, varios) => `${n.toLocaleString('es-PE')} ${n === 1 ? uno : varios}`;
const lista = (xs, y = 'y') => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} ${y} ${xs[xs.length - 1]}`);
const comillas = xs => xs.map(x => `«${x}»`);

/**
 * Lo que hace falta saber del frente para preguntar: qué columna es la categoría, cuáles el nivel, la del código de
 * partida, la disciplina de cada modelo, y cómo leer un valor de una fila (también los virtuales `@nivel` y `@modelo`).
 * @param {{claves: string[], modelos: {urn:string, name?:string, label?:string}[]}} p  claves = bajadas + catálogo
 */
export function contextoDelFrente({ claves = [], modelos = [], estandar = null, sinonimos = {} } = {}) {
    const hay = new Set(claves);
    const claveCategoria = CLAVES_DE_CATEGORIA.find(k => hay.has(k)) || null;
    const clavesNivel = CLAVES_DE_NIVEL.filter(k => hay.has(k));
    const clavePartida = claves.find(k => RE_PARTIDA.test(k)) || null;
    const disciplina = new Map();
    for (const g of agruparModelos(modelos)) for (const m of g.modelos) disciplina.set(urnSegura(m.urn), g.rotulo);
    const archivo = new Map((modelos || []).map(m => [urnSegura(m.urn), String(m.name || m.label || m.urn).replace(/\.(rvt|nwc|nwd|dwg|ifc)$/i, '')]));
    const urnDe = f => urnSegura(f.source_urn || f.model_urn);
    const nivelDe = f => { for (const k of clavesNivel) if (!vacio(f[k])) return String(f[k]).trim(); return null; };
    const valorDe = (f, propId) => {
        if (propId === '@nivel') return nivelDe(f);
        if (propId === '@modelo') return disciplina.get(urnDe(f)) ?? 'Otros';
        if (propId === '@archivo') return archivo.get(urnDe(f)) ?? 'Otros';
        if (propId === '@nombre') return vacio(f.Name) ? null : String(f.Name).trim();
        if (propId === '@familia') return vacio(f.Name) ? null : String(f.Name).replace(/\s*\[\d+\]\s*$/, '').trim() || null;
        const v = f[propId];
        return vacio(v) ? null : String(v).trim();
    };
    const columnasDeDiametro = claves.filter(k => RE_DIAMETRO.test(nombreCorto(k)))
        .sort((a, b) => Number(RE_DIAMETRO_SECUNDARIO.test(nombreCorto(a))) - Number(RE_DIAMETRO_SECUNDARIO.test(nombreCorto(b))) || nombreCorto(a).length - nombreCorto(b).length);
    const principales = PRINCIPALES.map(([nombre, ks]) => [nombre, ks.find(k => hay.has(k))]).filter(([, k]) => k);
    return { claves, claveCategoria, clavesNivel, clavePartida, disciplina, urnDe, nivelDe, valorDe, columnasDeDiametro, principales,
        estandar, sinonimos, columnasNecesarias: [claveCategoria, ...clavesNivel, clavePartida].filter(Boolean) };
}

/** Lo que el vocabulario necesita del frente: los valores de categoría, los nombres de nivel y las disciplinas. */
export function valoresDelFrente(filas, ctx) {
    const cat = new Set(), niv = new Set(), mod = new Set();
    for (const f of filas) {
        if (ctx.claveCategoria) { const v = ctx.valorDe(f, ctx.claveCategoria); if (v) cat.add(v); }
        const n = ctx.nivelDe(f); if (n) niv.add(n);
        mod.add(ctx.valorDe(f, '@modelo'));
    }
    return { categoria: ctx.claveCategoria ? { propId: ctx.claveCategoria, valores: [...cat] } : null,
        nivel: { propId: '@nivel', valores: [...niv] }, modelo: { propId: '@modelo', valores: [...mod] } };
}

/** Columnas con el mismo nombre en otro grupo («Cotas::Pendiente» y «Restricciones::Pendiente»). */
const hermanas = (clave, ctx) => (clave && clave.includes('::') ? (ctx.claves || []).filter(k => k !== clave && k.includes('::') && nombreCorto(k) === nombreCorto(clave)) : []);
/** De varias columnas con el mismo nombre, la que tiene datos en ESTOS elementos (la que se nombró, si empatan). */
function laQueTieneDatos(clave, filas, ctx, candidatas = null) {
    const hs = [...new Set([...(candidatas || []), ...hermanas(clave, ctx)])].filter(h => h !== clave);
    if (!hs.length || String(clave).startsWith('@')) return clave;
    const conDatos = k => (k.startsWith('@') ? filas.filter(f => ctx.valorDe(f, k) !== null).length : filas.filter(f => !vacio(f[k])).length);
    let mejor = clave, n = conDatos(clave);
    for (const h of hs) { const m = conDatos(h); if (m > n) { mejor = h; n = m; } }
    return mejor;
}

/** Las columnas que hay que bajar para responder (además de categoría, nivel y partida, que se bajan al abrir). */
export function columnasQuePide(intento, ctx) {
    const k = new Set();
    if (intento.medida?.clave) k.add(intento.medida.clave);
    if (intento.revision?.parametro) k.add(intento.revision.parametro);
    for (const c of intento.revision?.candidatas || []) k.add(c);
    for (const g of intento.grupos || []) if (g.tipo === 'campo') { k.add(g.clave); for (const c of g.candidatas || []) k.add(c); }
    for (const f of intento.filtros || []) {
        if (['valor', 'comparar', 'contiene', 'conDato', 'mismo'].includes(f.tipo) && f.clave) k.add(f.clave);
        for (const c of f.candidatas || []) k.add(c);
        if (f.tipo === 'texto') for (const c of f.claves || []) k.add(c);
        if (f.tipo === 'comparar' && ['diametro', 'lineal'].includes(f.alias) && !f.clave) for (const c of ctx.columnasDeDiametro.filter(c => RE_DIAMETRO_EXACTO.test(nombreCorto(c)))) k.add(c);
    }
    for (const c of [...k]) for (const h of hermanas(c, ctx)) k.add(h);   // las del mismo nombre: se elige después
    // «de 4 pulgadas»: solo las columnas que se llaman Diámetro/Tamaño/Size, no las 171 que contienen la palabra
    // (CS_SECHURA: «Tamaño de conducto», «Diámetro de barra»…); columnaDeDiametro elige entre las que tienen datos.
    if ((intento.filtros || []).some(f => f.tipo === 'medida')) {
        for (const c of (intento.filtros.find(f => f.claveElegida)?.claveElegida ? [intento.filtros.find(f => f.claveElegida).claveElegida]
            : ctx.columnasDeDiametro.filter(c => RE_DIAMETRO_EXACTO.test(nombreCorto(c))))) k.add(c);
    }
    if (intento.accion === 'seleccionado') for (const [, c] of ctx.principales) k.add(c);
    if (intento.revision?.tipo === 'estandar') for (const c of clavesDelEstandar(ctx.estandar, ctx.claves || [])) k.add(c);
    return [...k].filter(c => c && !c.startsWith('@'));
}

/** Filtro por lo que ya está bajado (categoría, nivel, modelo): para bajar columnas solo de los modelos que hacen falta. */
export function filtroBase(intento, ctx) {
    const fs = (intento.filtros || []).filter(f => ['categoria', 'nivel', 'modelo'].includes(f.tipo) && f.valores?.length && !f.negado);
    if (!fs.length) return null;
    const sets = fs.map(f => [f.tipo === 'categoria' ? ctx.claveCategoria : f.tipo === 'nivel' ? '@nivel' : '@modelo', new Set(f.valores)]);
    return fila => sets.every(([p, s]) => s.has(ctx.valorDe(fila, p)));
}

// ── Medidas de longitud (diámetros) ───────────────────────────────────────────────────────────────────────────────
const MM = { mm: 1, cm: 10, m: 1000, in: 25.4, '"': 25.4, pulg: 25.4, ft: 304.8, 'fractional-in': 25.4 };
/** «375.000 mm» → {num:375, mm:375}; «0.5 fractional-in» → {num:0.5, mm:12.7}; «375ø» → {num:375, mm:null}. */
export function longitudDe(raw) {
    if (raw === null || raw === undefined) return null;
    if (typeof raw === 'number') return Number.isFinite(raw) ? { num: raw, mm: null } : null;
    const t = String(raw).trim().toLowerCase().replace(/ø/g, '').replace(/,(?=\d{3}\b)/g, '').replace(',', '.');
    const m = /^(-?\d+(?:\.\d+)?)\s*(mm|cm|m|in|"|pulg|ft|fractional-in)?$/.exec(t.trim());
    if (!m) return null;
    const num = Number(m[1]);
    return { num, mm: m[2] ? num * MM[m[2]] : null };
}
const TOLERANCIA = 0.05;   // un diámetro nominal: 4 pulgadas = 101,6 mm, se aceptan 96,5–106,7 mm
const enMm = (num, unidad) => num * UNIDADES_DE_LONGITUD[unidad];
const textoDeMedida = (num, unidad) => `${formatearNumero(num)} ${unidad === 'pulg' ? (num === 1 ? 'pulgada' : 'pulgadas') : unidad}`;

/** ¿Cumple la fila el filtro de valor? `null` si la fila no tiene un valor que se pueda comparar. */
function cumpleValor(fila, f, clave) {
    const raw = fila[clave];
    if (vacio(raw)) return null;
    if (f.texto !== undefined) return String(raw).trim().toLowerCase() === f.texto.toLowerCase();
    const v = longitudDe(raw);
    if (!v) return null;
    if (f.unidad) {
        if (v.mm === null) return null;
        const q = enMm(f.num, f.unidad);
        return Math.abs(v.mm - q) <= q * TOLERANCIA;
    }
    return Math.abs(v.num - f.num) <= Math.abs(f.num) * 0.005;
}

/** La columna de diámetro que mejor sirve a estas filas: la primera (por preferencia) con longitudes en ≥ la mitad. */
export function columnaDeDiametro(filas, ctx) {
    for (const c of ctx.columnasDeDiametro) {
        let con = 0;
        for (const f of filas) if (longitudDe(f[c])?.mm != null) con++;
        if (filas.length && con >= filas.length / 2) return c;
    }
    return null;
}

// ── Filtrar y agrupar ─────────────────────────────────────────────────────────────────────────────────────────────
const propDeFiltro = (f, ctx) => (f.tipo === 'categoria' ? ctx.claveCategoria : f.tipo === 'nivel' ? '@nivel' : '@modelo');
const SIMPLES = ['categoria', 'nivel', 'modelo'];
/**
 * Una sección «65x65» se escribe en centímetros o en metros según el modelador: «C-65x65» o «COL_0.65X0.65». Se busca
 * de las dos formas (y «0.80x0.80» también como «80x80»). Cualquier otro texto, tal cual.
 */
export function variantesDeTexto(texto) {
    const t = plano(texto);
    const m = /^(\d+(?:\.\d+)?)x(\d+(?:\.\d+)?)$/.exec(t.replace(/,/g, '.'));
    if (!m) return [t];
    const [a, b] = [Number(m[1]), Number(m[2])];
    const fmt = n => String(Math.round(n * 1000) / 1000);
    const dos = n => (Number.isInteger(n * 100) ? (n * 100 % 10 === 0 && n < 10 ? n.toFixed(2) : String(n)) : String(n));
    const vs = new Set([t]);
    if (a >= 10 && b >= 10 && Number.isInteger(a) && Number.isInteger(b)) vs.add(`${dos(a / 100)}x${dos(b / 100)}`).add(`${fmt(a / 100)}x${fmt(b / 100)}`);
    if (a < 10 && b < 10) vs.add(`${fmt(a * 100)}x${fmt(b * 100)}`);
    return [...vs];
}
const DE_VALOR = ['valor', 'medida', 'comparar', 'contiene', 'conDato', 'texto', 'claves', 'mismo'];
/** «el mismo tipo»: el tipo de dos familias puede llamarse igual, así que van juntos categoría, familia y tipo. */
const huellaDeMismo = (fila, f, ctx) => {
    const x = ctx.valorDe(fila, f.clave);
    if (x === null) return null;
    return f.nombre === 'tipo' ? JSON.stringify([ctx.claveCategoria ? ctx.valorDe(fila, ctx.claveCategoria) : null, /\[\d+\]\s*$/.test(fila.Name ?? '') ? ctx.valorDe(fila, '@familia') : null, x]) : x;
};
// Factor de cada unidad de las filas a la base (m, m², m³, kg). Una unidad que no está aquí no se compara.
const A_BASE = { 'm³': 1, m3: 1, 'cm³': 1e-6, 'mm³': 1e-9, 'ft³': 0.0283168, 'm²': 1, m2: 1, 'cm²': 1e-4, 'mm²': 1e-6, 'ft²': 0.092903,
    m: 1, cm: 0.01, mm: 0.001, ft: 0.3048, in: 0.0254, '"': 0.0254, kg: 1, t: 1000, ton: 1000 };
const plano = s => normalizar(s).replace(/×/g, 'x').replace(/\s+/g, '');
/** El número de una celda en la unidad base, o null. `crudo`: tal cual, en la unidad de la columna. */
function numeroDeCelda(raw, crudo = false) {
    const v = leerValor(raw);
    if (v.tipo !== 'numero') return null;
    if (crudo) return v.num;
    const fac = A_BASE[v.unidad] ?? (v.unidad === '' ? 1 : null);
    return fac === null ? null : v.num * fac;
}
function cumpleComparar(fila, f) {
    let x;
    if (['diametro', 'lineal'].includes(f.alias)) { const v = longitudDe(fila[f.clave]); x = v?.mm != null ? v.mm / 1000 : null; }
    else x = numeroDeCelda(fila[f.clave], f.factor == null);
    if (x === null) return false;
    const q = f.num * (f.factor ?? 1), q2 = f.num2 == null ? null : f.num2 * (f.factor ?? 1);
    const eps = Math.abs(q) * 1e-9 + 1e-12;
    if (f.op === '>') return x > q + eps;
    if (f.op === '<') return x < q - eps;
    if (f.op === '>=') return x >= q - eps;
    if (f.op === '<=') return x <= q + eps;
    return x >= q - eps && x <= q2 + eps;
}
function cumpleUno(fila, f, ctx) {
    if (f.tipo === 'comparar') return cumpleComparar(fila, f);
    if (f.tipo === 'conDato') return ctx.valorDe(fila, f.clave) !== null;
    if (f.tipo === 'contiene') { const x = ctx.valorDe(fila, f.clave); return x !== null && plano(x).includes(plano(f.texto)); }
    if (f.tipo === 'texto') { const vs = variantesDeTexto(f.texto); return f.claves.some(k => { const x = ctx.valorDe(fila, k); if (x === null) return false; const p = plano(x); return vs.some(t => p.includes(t)); }); }
    if (f.tipo === 'claves') return f.set.has(inventoryRowKey(fila));
    if (f.tipo === 'mismo') return (f.huellas || []).includes(huellaDeMismo(fila, f, ctx) ?? false);
    return cumpleValor(fila, f, f.clave) === true;
}
function filtrar(filas, filtros, ctx) {
    const simples = filtros.filter(f => SIMPLES.includes(f.tipo)).map(f => [propDeFiltro(f, ctx), new Set(f.valores), !!f.negado]);
    const deValor = filtros.filter(f => DE_VALOR.includes(f.tipo));
    for (const f of deValor) if (f.tipo === 'claves' && !f.set) Object.defineProperty(f, 'set', { value: new Set(f.claves), enumerable: false });
    return filas.filter(fila => simples.every(([p, s, no]) => s.has(ctx.valorDe(fila, p)) !== no)
        && deValor.every(f => cumpleUno(fila, f, ctx) !== !!f.negado));
}

const NOMBRE_GRUPO = { nivel: 'Nivel', categoria: 'Categoría', modelo: 'Modelo', disciplina: 'Disciplina' };
const PROP_DE_GRUPO = { nivel: '@nivel', modelo: '@archivo', disciplina: '@modelo' };
const propDeGrupo = (g, ctx) => PROP_DE_GRUPO[g.tipo] || (g.tipo === 'categoria' ? ctx.claveCategoria : g.clave);
const mayuscula = s => s.charAt(0).toUpperCase() + s.slice(1);
const nombreDeGrupo = g => NOMBRE_GRUPO[g.tipo] || (g.nombre ? mayuscula(g.nombre) : nombreCorto(g.clave));
const pluralDeGrupo = g => ({ nivel: 'niveles', categoria: 'categorías', modelo: 'modelos', disciplina: 'disciplinas' }[g.tipo] || g.plural || `${nombreDeGrupo(g).toLowerCase()}s`);
/** La suma de una columna en la unidad base (para ordenar). */
const sumaBase = (filas, campo) => filas.reduce((s, f) => s + (numeroDeCelda(f[campo]) ?? 0), 0);

/** Tabla de recuento (y suma) por una o varias agrupaciones. Cada fila lleva sus elementos, para aislarlos. */
function tablaPor(filas, grupos, ctx, campo = null, orden = null) {
    const props = grupos.map(g => propDeGrupo(g, ctx)).filter(Boolean);
    // Al ordenar, un mismo nivel escrito de varias formas («NIVEL 02», «Nivel 2») cuenta junto: si no, gana el que
    // está escrito de una sola forma. La etiqueta lleva todas las escrituras.
    let unir = null;
    if (orden && props.includes('@nivel')) {
        unir = new Map();
        const nombres = [...new Set(filas.map(ctx.nivelDe).filter(Boolean))];
        for (const g of gruposDeNiveles(nombres)) { const etiqueta = g.sort((a, b) => a.localeCompare(b, 'es', { numeric: true })).join(' / '); for (const n of g) unir.set(n, etiqueta); }
    }
    const mapa = new Map();
    for (const f of filas) {
        const k = props.map(p => { const x = ctx.valorDe(f, p) ?? SIN; return unir && p === '@nivel' ? (unir.get(x) ?? x) : x; });
        const clave = JSON.stringify(k);
        if (!mapa.has(clave)) mapa.set(clave, { valores: k, filas: [] });
        mapa.get(clave).filas.push(f);
    }
    const columnas = [...grupos.map(nombreDeGrupo), 'Elementos', ...(campo ? [nombreCorto(campo)] : [])];
    const valorOrden = g => (campo && orden ? sumaBase(g.filas, campo) : g.filas.length);
    const signo = orden?.dir === 'asc' ? -1 : 1;
    const filasTabla = [...mapa.values()].map(g => ({ ...g, v: valorOrden(g) })).sort((a, b) => signo * (b.v - a.v)).map(g => ({
        celdas: [...g.valores, g.filas.length.toLocaleString('es-PE'), ...(campo ? [textoDeResultado(calcular(g.filas, campo, 'suma')).replace(/^Σ /, '') || '—'] : [])],
        claves: g.filas.map(inventoryRowKey), v: g.v,
    }));
    const total = mapa.size > 1 ? [...grupos.map((g, i) => (i === 0 ? 'Total' : '')), filas.length.toLocaleString('es-PE'),
        ...(campo ? [textoDeResultado(calcular(filas, campo, 'suma')).replace(/^Σ /, '') || '—'] : [])] : null;
    return { columnas, filas: filasTabla, total };
}

// ── Presentación (docs/visor/87): la cifra y las notas por separado; `texto` sigue siendo las dos juntas ─────────────
// El panel pone en negrita solo la cifra y deja las notas en gris aparte. Lo que va entre «» se muestra como pastilla.
function conCabeza(r, cabeza, ...notas) {
    const n = notas.map(x => String(x || '').trim()).filter(Boolean);
    return { ...r, cabeza, notas: n, texto: [cabeza, ...n].join(' ') };
}

// ── Lo que se entendió, en palabras ───────────────────────────────────────────────────────────────────────────────
const VERBO = { contar: 'Contar', sumar: 'Sumar', aislar: 'Aislar', ocultar: 'Ocultar', seleccionar: 'Seleccionar', acercar: 'Acercarse a', corte: 'Corte',
    quitarCorte: 'Quitar el corte', vistaAnterior: 'Vista anterior', mostrarTodo: 'Mostrar todo', quitarColores: 'Quitar los colores', revisar: 'Revisar', colorear: 'Pintar', catalogo: 'Parámetros de' };
const REVISION = { vacio: p => `${p ? nombreCorto(p) : 'parámetro'} vacío`, sinNivel: () => 'sin nivel', sinPartida: () => 'sin código de partida',
    duplicados: () => 'duplicados', repetidosEntreModelos: () => 'repetidos entre modelos', nivelesMal: () => 'niveles mal escritos',
    estandar: () => 'según el estándar del frente' };
/** Lo entendido, en palabras («Contar · Walls · nivel «Nivel 1»»): lo que dice una frase aprendida. */
export function descripcionDelIntento(intento) { return entendido(intento); }
function entendido(intento, { campo = null, diametro = null } = {}) {
    const partes = [intento.orden?.objetivo === 'elementos' ? 'Ordenar' : (VERBO[intento.accion] || intento.accion)];
    if (intento.accion === 'sumar' && campo && !intento.orden) partes[0] += ` ${nombreCorto(campo)}`;
    if (intento.revision) partes.push(REVISION[intento.revision.tipo](intento.revision.parametro));
    for (const f of intento.filtros) {
        const no = f.negado ? 'no ' : '';
        if (f.tipo === 'categoria') partes.push(`${no}${lista(f.valores, 'o')}${f.delFrente ? ` («${f.escrito.join('», «')}», sinónimo del frente)` : ''}`);
        if (f.tipo === 'modelo') partes.push(`${no}modelos ${lista(f.valores, 'o')}`);
        if (f.tipo === 'nivel') partes.push(no + (f.valores.length > 1 ? `nivel ${lista(comillas(f.valores), 'o')}` : `nivel «${f.valores[0]}»`));
        if (f.tipo === 'valor') partes.push(`${nombreCorto(f.clave)} = ${f.texto ?? (f.unidad ? textoDeMedida(f.num, f.unidad) : f.num)}`
            + (f.unidad ? ` (${formatearNumero(enMm(f.num, f.unidad))} mm ± 5 %)` : ''));
        if (f.tipo === 'medida') partes.push(`${diametro} = ${textoDeMedida(f.num, f.unidad)} (${formatearNumero(enMm(f.num, f.unidad))} mm ± 5 %)`);
    }
    for (const f of intento.filtros) {
        const no = f.negado ? 'no ' : '';
        if (f.tipo === 'comparar') partes.push(`${no}${f.clave ? nombreCorto(f.clave) : f.alias} ${f.op === 'entre' ? `entre ${formatearNumero(f.num)} y ${formatearNumero(f.num2)}` : `${f.op} ${formatearNumero(f.num)}`}${f.unidad ? ` ${f.unidad}` : ' (en la unidad de la columna)'}`);
        if (f.tipo === 'contiene') partes.push(`${f.negado ? 'sin' : 'con'} «${f.texto}» en ${nombreCorto(f.clave)}`);
        if (f.tipo === 'conDato') partes.push(`${f.negado ? 'sin' : 'con'} dato en ${nombreCorto(f.clave)}`);
        if (f.tipo === 'texto') partes.push(`${no}con «${f.texto}» en el nombre o el tipo`);
        if (f.tipo === 'mismo') partes.push(`${no}del mismo ${f.nombre} que ${f.origen || NOMBRE_DE_REFERENCIA[f.de] || 'lo seleccionado'}${f.valores?.length ? ` (${lista(comillas(f.valores.slice(0, 3)), 'o')}${f.valores.length > 3 ? '…' : ''})` : ''}`);
        else if (f.tipo === 'claves' && f.de) partes.push(`${no}de ${f.origen}${f.claves.length ? ` (${f.claves.length.toLocaleString('es-PE')})` : ''}`);
        else if (f.tipo === 'claves') partes.push(`${no}entre los ${f.claves.length.toLocaleString('es-PE')} elementos ${f.origen ? `de «${f.origen}»` : 'dados'}`);
    }
    if (intento.grupos.length) partes.push(`por ${lista(intento.grupos.map(g => nombreDeGrupo(g).toLowerCase()))}`);
    if (intento.orden) partes.push(`ordenado de ${intento.orden.dir === 'desc' ? 'más a menos' : 'menos a más'}${intento.orden.limite === 1 ? ', el primero' : intento.orden.limite ? `, los ${intento.orden.limite} primeros` : ''}`);
    if (intento.sinRepetidos) partes.push('sin repetidos entre modelos');
    if (intento.color) partes.push(`pintar de ${intento.color.nombre}`);
    if (intento.sigue) partes.push(`sobre la pregunta anterior («${intento.sigue}»)`);
    if (intento.ignoradas?.length) partes.push(`sin tener en cuenta ${lista(comillas(intento.ignoradas))}`);
    return partes.join(' · ');
}

const TEMA = { interferencias: 'interferencias entre elementos', 'geometría': 'relaciones de geometría entre elementos',
    normas: 'el cumplimiento de normas', costos: 'costos (eso está en BIM 5D)' };

/**
 * La respuesta a una pregunta ya entendida, sobre las filas del frente. Pura: no toca el visor.
 * @returns {{tipo:'cifra'|'duda'|'noPuedo'|'aviso'|'pide', texto:string, entendi?:string, claves?:string[],
 *   tabla?:{columnas:string[], filas:{celdas:string[], claves:string[]}[]}, aislar?:boolean, dudas?:object[], pide?:object}}
 */
export function responder(intento, filas, ctx, op = {}) {
    if (intento.porcentaje && !['noPuedo', 'nada'].includes(intento.accion) && !intento.dudas?.length) {
        const r = porcentaje(intento, filas, ctx, op);
        return r.tipo === 'cifra' ? rematar(intento, r, filas, ctx, { repetidas: false }) : r;
    }
    let r = responderBase(intento, filas, ctx, op);
    if (r.tipo !== 'cifra') return r;
    if (intento.orden?.objetivo === 'grupos' && r.tabla?.filas?.length) ordenarGrupos(intento, r);
    if (intento.accion === 'colorear' || intento.tambien?.includes('colorear')) r = pintar(intento, r);
    // La revisión de repetidos entre modelos ya los dice: sin la nota de «dos veces».
    return r.tipo === 'cifra' ? rematar(intento, r, filas, ctx, { repetidas: intento.revision?.tipo !== 'repetidosEntreModelos' }) : r;
}

// ── Lo que lleva TODA cifra (10-dic-2026, docs/visor/89 §7) ─────────────────────────────────────────────────────────
// Las órdenes que se hicieron en el visor, los elementos que están dos veces (en dos modelos) y los parámetros que se
// revisaron. Va aquí, al final, para que ninguna forma de respuesta (ordenar, pintar, porcentaje) se lo salte.
function rematar(intento, r, filas, ctx, { repetidas = true } = {}) {
    const hay = (r.claves?.length || 0) > 0;
    const ocultos = hay && (intento.accion === 'ocultar' || intento.tambien?.includes('ocultar'));
    const aislados = hay && !ocultos && r.aislar && !(intento.color && r.pintar);   // con color, ya lo dice la cifra
    const hecho = [ocultos ? 'Ocultos en el visor.' : '', aislados ? 'Aislados en el visor.' : '',
        intento.tambien?.includes('planta') ? 'Vista en planta.' : ''];
    return conCabeza(r, r.cabeza ?? r.texto, ...hecho, ...(r.notas || []),
        repetidas ? notaDeRepetidas(r.claves, filas, ctx, intento.accion === 'sumar' && intento.orden?.objetivo !== 'elementos') : '', notaDeParametros(intento, ctx));
}

/** El número con el mismo formato que el resto (miles con coma, decimales según tamaño, m³ y no m^3). */
export function textoDeValor(raw) {
    const v = leerValor(raw);
    return v.tipo === 'numero' ? `${formatearNumero(v.num)}${v.unidad ? ` ${v.unidad}` : ''}` : String(raw ?? '').trim();
}

// El mismo elemento de Revit (mismo UniqueId) en dos modelos del frente: en el hospital, 2.739 (pilares de ST-400010
// que también están en ST-101010). La cifra los cuenta dos veces, como la Planilla; se dice cuántos y cuánto sería sin
// repetir. Se calcula una vez por inventario.
const repetidasDe = new WeakMap();
function repetidasEntreModelos(filas, ctx) {
    if (repetidasDe.has(filas)) return repetidasDe.get(filas);
    const idDe = f => f.external_id ?? f.externalId ?? null;
    const modelos = new Map();
    for (const f of filas) {
        const id = idDe(f); if (!id) continue;
        const m = ctx.urnDe(f); const s = modelos.get(id);
        if (!s) modelos.set(id, m); else if (s !== m) modelos.set(id, s instanceof Set ? s.add(m) : new Set([s, m]));
    }
    const rep = new Map();
    for (const f of filas) {
        const id = idDe(f); const s = id ? modelos.get(id) : null;
        if (s instanceof Set) rep.set(inventoryRowKey(f), { id, nombre: f.Name, archivo: ctx.valorDe(f, '@archivo') });
    }
    repetidasDe.set(filas, rep);
    return rep;
}
function notaDeRepetidas(claves, filas, ctx, esSuma) {
    if (!claves?.length || !Array.isArray(filas)) return '';
    const rep = repetidasEntreModelos(filas, ctx);
    if (!rep.size) return '';
    const porId = new Map();
    for (const k of claves) { const x = rep.get(k); if (!x) continue; if (!porId.has(x.id)) porId.set(x.id, []); porId.get(x.id).push(x); }
    const dobles = [...porId.values()].filter(g => g.length > 1);
    const sobran = dobles.reduce((s, g) => s + g.length - 1, 0);
    if (!sobran) return '';
    const ej = dobles[0];
    return `${plural(sobran, 'elemento está', 'elementos están')} dos veces: el mismo elemento de Revit en dos modelos `
        + `(por ejemplo ${ej[0].nombre ?? ej[0].id}, en ${lista([...new Set(ej.map(x => x.archivo))])}). `
        + `${esSuma ? 'La suma los cuenta dos veces, como la Planilla; sin repetir serían' : 'Sin repetir serían'} ${plural(claves.length - sobran, 'elemento', 'elementos')}.`;
}

/**
 * «sin repetidos»: de `de`, cada elemento de Revit una sola vez. Se queda la primera copia en el orden de las filas
 * del frente (el mismo orden siempre); las demás copias se quitan. → { filas, quitadas }.
 */
export function quitarRepetidas(de, filas, ctx) {
    const rep = repetidasEntreModelos(filas, ctx);
    if (!rep.size) return { filas: de, quitadas: 0 };
    const vistos = new Set();
    const quedan = [];
    for (const f of de) {
        const x = rep.get(inventoryRowKey(f));
        if (x) { if (vistos.has(x.id)) continue; vistos.add(x.id); }
        quedan.push(f);
    }
    return { filas: quedan, quitadas: de.length - quedan.length };
}
function notaDeSinRepetidos(intento, sinRep, conRepetidos) {
    if (!sinRep.quitadas) return 'Sin repetidos: ninguno de estos elementos está en dos modelos; la cifra es la misma.';
    const quite = `Sin repetidos: quité ${plural(sinRep.quitadas, 'copia', 'copias')} (el mismo elemento de Revit en dos modelos).`;
    const campo = intento.accion === 'sumar' ? intento.medida?.clave : null;
    if (campo) {
        const con = textoDeResultado(calcular(conRepetidos, campo, 'suma')).replace(/^Σ /, '') || 'sin dato numérico';
        return `${quite} Con ellas serían ${con} en ${plural(conRepetidos.length, 'elemento', 'elementos')}.`;
    }
    return `${quite} Con ellas serían ${plural(conRepetidos.length, 'elemento', 'elementos')}.`;
}

/**
 * Revisión «repetidos entre modelos»: los elementos de Revit (mismo UniqueId) que están en dos o más modelos, entre
 * los de `de`. Tabla por par de modelos y categoría; cada fila aísla todas las copias. «De más» = copias − elementos.
 */
function revisarRepetidosEntreModelos(intento, de, ctx) {
    const idDe = f => f.external_id ?? f.externalId ?? null;
    const porId = new Map();
    for (const f of de) { const id = idDe(f); if (!id) continue; if (!porId.has(id)) porId.set(id, []); porId.get(id).push(f); }
    const grupos = [...porId.values()].filter(g => new Set(g.map(ctx.urnDe)).size > 1);
    const malas = grupos.flat();
    const sobran = malas.length - grupos.length;
    const criterio = 'Repetido = el mismo elemento de Revit (mismo UniqueId) en dos o más modelos del frente. Las cifras de Preguntar y de la Planilla los cuentan una vez por modelo; para contarlos una sola vez, pide «sin repetidos».';
    if (!grupos.length) return conCabeza({ tipo: 'cifra', entendi: entendido(intento), claves: [], tabla: null, aislar: false },
        `Ningún elemento está en dos modelos, de ${plural(de.length, 'elemento revisado', 'elementos revisados')}.`, criterio);
    let tabla;
    if (intento.grupos.length) tabla = tablaPor(malas, intento.grupos, ctx, null, intento.orden);
    else {
        const cat = f => (ctx.claveCategoria ? ctx.valorDe(f, ctx.claveCategoria) : null) ?? SIN;
        const mapa = new Map();
        for (const g of grupos) {
            const modelos = [...new Set(g.map(f => ctx.valorDe(f, '@archivo')))].sort((a, b) => a.localeCompare(b, 'es', { numeric: true })).join(' + ');
            const k = JSON.stringify([modelos, cat(g[0])]);
            if (!mapa.has(k)) mapa.set(k, { modelos, categoria: cat(g[0]), elementos: 0, copias: [] });
            const x = mapa.get(k); x.elementos++; x.copias.push(...g);
        }
        const filasT = [...mapa.values()].sort((a, b) => (b.copias.length - b.elementos) - (a.copias.length - a.elementos) || a.modelos.localeCompare(b.modelos, 'es'));
        tabla = { columnas: ['Modelos', 'Categoría', 'Elementos', 'Copias', 'De más'],
            filas: filasT.map(x => ({ celdas: [x.modelos, x.categoria, x.elementos.toLocaleString('es-PE'), x.copias.length.toLocaleString('es-PE'),
                (x.copias.length - x.elementos).toLocaleString('es-PE')], claves: x.copias.map(inventoryRowKey) })),
            total: filasT.length > 1 ? ['Total', '', grupos.length.toLocaleString('es-PE'), malas.length.toLocaleString('es-PE'), sobran.toLocaleString('es-PE')] : null };
    }
    return conCabeza({ tipo: 'cifra', entendi: entendido(intento), claves: malas.map(inventoryRowKey), tabla,
        aislar: intento.tambien.includes('aislar') || intento.accion === 'aislar' },
    `${plural(grupos.length, 'elemento de Revit está', 'elementos de Revit están')} en más de un modelo: ${plural(malas.length, 'copia', 'copias')}, ${sobran.toLocaleString('es-PE')} de más.`,
    'Cada fila de la tabla aísla todas sus copias.', criterio, 'Los que están uno encima de otro en el mismo modelo son otra revisión: «duplicados».');
}
/** En la revisión de duplicados (misma caja), se avisa de los repetidos ENTRE modelos, que son otra revisión. */
function notaDeOtrosRepetidos(filas, ctx) {
    const rep = repetidasEntreModelos(filas, ctx);
    if (!rep.size) return '';
    const ids = new Set([...rep.values()].map(x => x.id));
    return `Aparte, ${plural(rep.size - ids.size, 'copia está', 'copias están')} repetida${rep.size - ids.size === 1 ? '' : 's'} entre modelos (el mismo elemento de Revit en dos modelos): pregunta «repetidos entre modelos».`;
}

/** «Parámetros revisados: …»: las columnas que decidieron la cifra, escritas enteras, y cómo se leen nivel, categoría y disciplina. */
function notaDeParametros(intento, ctx) {
    const cols = [];
    const poner = k => { if (k && !cols.includes(k)) cols.push(k); };
    if (intento.revision?.tipo === 'vacio') poner(intento.revision.parametro);
    if (intento.revision?.tipo === 'sinPartida') poner(ctx.clavePartida);
    for (const f of intento.filtros || []) if (['valor', 'medida', 'comparar', 'contiene', 'conDato'].includes(f.tipo)) poner(f.clave);
    for (const f of intento.filtros || []) if (f.tipo === 'mismo') poner(f.clave);
    if (['sumar'].includes(intento.accion) || intento.orden?.objetivo === 'elementos') poner(intento.medida?.clave);
    for (const g of intento.grupos || []) if (g.tipo === 'campo') poner(g.clave);
    const usa = tipo => (intento.filtros || []).some(f => f.tipo === tipo) || (intento.grupos || []).some(g => g.tipo === tipo);
    const partes = cols.map(k => `«${k}»`);
    if (usa('nivel') || intento.revision?.tipo === 'sinNivel') partes.push(`nivel = el primer dato de ${lista(ctx.clavesNivel.map(nombreCorto), 'o')}`);
    if (intento.revision?.tipo === 'estandar') partes.push('los de cada regla del estándar (tabla)');
    if ((usa('categoria') || intento.revision?.tipo === 'estandar') && ctx.claveCategoria) partes.push(ctx.claveCategoria.startsWith('__') ? 'categoría de Revit' : `categoría = «${ctx.claveCategoria}»`);
    if (usa('modelo') || usa('disciplina')) partes.push('disciplina = el código del nombre del archivo (-AR-, -ST-…)');
    if (usa('texto')) partes.push('texto buscado en el nombre y el tipo');
    return partes.length ? `Parámetros revisados: ${partes.join('; ')}.` : '';
}

function responderBase(intento, filas, ctx, { cajaDe = null, catalogoDe = null } = {}) {
    if (intento.accion === 'quitarColores' && !intento.dudas?.length) return { tipo: 'aviso', texto: 'Colores quitados.', quitarColores: true };
    if (intento.accion === 'noPuedo') {
        const temas = [...new Set(intento.noPuedo.map(x => TEMA[x.tema] || x.tema))];
        return { tipo: 'noPuedo', texto: `Eso no lo calculo: ${lista(temas)} (${lista(comillas(intento.noPuedo.map(x => x.escrito)))}). `
            + 'Preguntar cuenta, suma y revisa los datos de los elementos; no mide la geometría entre ellos ni comprueba normas.' };
    }
    if (intento.dudas?.length) {
        return { tipo: 'duda', texto: `No entendí ${lista(comillas(intento.dudas.map(d => d.escrito)))}.`, dudas: intento.dudas };
    }
    if (intento.accion === 'nada') return { tipo: 'duda', texto: 'Escribe qué quieres ver, contar, sumar o revisar.', dudas: [] };
    if (intento.ausentes?.length) {
        return { tipo: 'aviso', texto: `En este frente no hay ${lista(comillas(intento.ausentes), 'ni')}: ninguna categoría con ese nombre.` };
    }
    const nivel = intento.filtros.find(f => f.tipo === 'nivel');
    if (nivel?.noEncontrado?.length) {
        const hay = [...new Set(filas.map(ctx.nivelDe).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'es', { numeric: true }));
        return { tipo: 'aviso', texto: `En este frente no hay ${lista(comillas(nivel.noEncontrado), 'ni')}. Niveles que hay: ${hay.slice(0, 15).join(', ')}${hay.length > 15 ? '…' : ''}.` };
    }

    // Filtros de valor: el diámetro de «4 pulgadas» se busca en su columna; un número sin unidad en una columna con unidad, se pregunta.
    const base = filtrar(filas, intento.filtros.filter(f => ['categoria', 'nivel', 'modelo'].includes(f.tipo)), ctx);
    // Una columna escrita por su nombre puede estar en dos grupos: se usa la que tiene datos en estos elementos.
    if (intento.revision?.parametro && !intento.revision.elegida) intento.revision.parametro = laQueTieneDatos(intento.revision.parametro, base, ctx, intento.revision.candidatas);
    if (intento.medida?.clave && !intento.medida.elegida) intento.medida.clave = laQueTieneDatos(intento.medida.clave, base, ctx);
    // «del mismo tipo que lo seleccionado»: el valor que tienen esos elementos, en la columna que tiene su dato.
    for (const f of intento.filtros) {
        if (f.tipo !== 'mismo') continue;
        const set = new Set(f.claves || []);
        const esos = filas.filter(x => set.has(inventoryRowKey(x)));
        if (!esos.length) return { tipo: 'pide', texto: `¿Del mismo ${f.nombre} que cuál? Selecciona un elemento en el modelo y vuelve a preguntar.`, pide: { tipo: 'seleccion' } };
        f.clave = laQueTieneDatos(f.clave, esos, ctx, f.candidatas);
        f.huellas = [...new Set(esos.map(x => huellaDeMismo(x, f, ctx)).filter(x => x !== null))];
        f.valores = [...new Set(esos.map(x => ctx.valorDe(x, f.clave)).filter(x => x !== null))];
        if (!f.huellas.length) return { tipo: 'aviso', texto: `${esos.length === 1 ? 'Lo seleccionado no tiene' : 'Esos elementos no tienen'} dato de «${f.nombre}»: no hay con qué comparar.` };
    }
    for (const f of intento.filtros) if (['valor', 'comparar', 'contiene', 'conDato'].includes(f.tipo) && f.clave && !f.elegida) f.clave = laQueTieneDatos(f.clave, base, ctx, f.candidatas);
    for (const g of intento.grupos) if (g.tipo === 'campo') g.clave = laQueTieneDatos(g.clave, base, ctx, g.candidatas);
    for (const f of intento.filtros) {
        if (f.tipo !== 'comparar' || f.clave) continue;
        if (['diametro', 'lineal'].includes(f.alias)) f.clave = columnaDeDiametro(base, ctx);
        if (!f.clave) return { tipo: 'pide', texto: `¿En qué columna comparo «${f.escrito}»?`, pide: { tipo: 'columnaDeComparar', escrito: f.escrito } };
    }
    for (const f of intento.filtros) {   // sin unidad escrita: la de la columna, si es una sola
        if (f.tipo !== 'comparar' || f.factor != null || ['diametro', 'lineal'].includes(f.alias)) continue;
        const unidades = new Set(base.map(x => leerValor(x[f.clave])).filter(x => x.tipo === 'numero').map(x => x.unidad));
        if (unidades.size > 1) return { tipo: 'pide', texto: `«${nombreCorto(f.clave)}» tiene valores en ${lista([...unidades].map(u => u || 'sin unidad'))}. ¿${formatearNumero(f.num)} en qué unidad?`, pide: { tipo: 'unidad', num: f.num, escrito: `${formatearNumero(f.num)}` } };
    }
    let diametro = null;
    for (const f of intento.filtros) {
        if (f.tipo === 'medida') {
            diametro = f.claveElegida || columnaDeDiametro(base, ctx);   // `claveElegida`: la que eligió el usuario («pide»)
            if (!diametro) return { tipo: 'pide', texto: `No encontré una columna de diámetro con medidas en estos elementos para «${f.escrito}». ¿En qué columna lo busco?`, pide: { tipo: 'columnaDeMedida' } };
            f.clave = diametro;
        }
        if (f.tipo === 'valor' && f.texto === undefined && !f.unidad) {
            const conUnidad = base.some(fila => longitudDe(fila[f.clave])?.mm != null);
            if (conUnidad) return { tipo: 'pide', texto: `«${nombreCorto(f.clave)}» lleva unidades. ¿${f.num} en qué unidad?`, pide: { tipo: 'unidad', num: f.num, escrito: f.escrito } };
        }
    }
    const deValor = intento.filtros.filter(f => DE_VALOR.includes(f.tipo));
    const conRepetidos = filtrar(base, deValor, ctx);
    // La condición la cumplen todos («muros sin comentarios» cuando ningún muro tiene comentario): la cifra es el total y se dice.
    const todos = deValor.some(f => f.tipo !== 'claves') && conRepetidos.length && conRepetidos.length === base.length
        ? `Todos los ${plural(conRepetidos.length, 'elemento', 'elementos')} cumplen la condición: no quitó ninguno.` : '';
    // «sin repetidos»: cada elemento de Revit una vez, aunque esté en dos modelos. Lo que se quitó, y la cifra con ellos, se dice.
    const sinRep = intento.sinRepetidos ? quitarRepetidas(conRepetidos, filas, ctx) : null;
    const de = sinRep ? sinRep.filas : conRepetidos;
    const notaSinRep = sinRep ? notaDeSinRepetidos(intento, sinRep, conRepetidos) : '';
    const conTodos = r => (r.tipo === 'cifra' && (todos || notaSinRep) ? conCabeza(r, r.cabeza ?? r.texto, ...(r.notas || []), todos, notaSinRep) : r);

    if (intento.accion === 'catalogo') return catalogo(intento, de, ctx, catalogoDe);
    if (intento.orden?.objetivo === 'elementos') return conTodos(ordenarElementos(intento, de, ctx));
    if (intento.accion === 'revisar') return conTodos(revisar(intento, de, ctx, cajaDe, filas));

    if (intento.accion === 'sumar') {
        const campo = intento.medida?.clave;
        if (!campo) return { tipo: 'pide', texto: `No encontré una columna de ${intento.medida?.alias || 'medida'} en este frente. ¿Cuál sumo?`, pide: { tipo: 'campo' } };
        const r = calcular(de, campo, 'suma');
        const total = textoDeResultado(r).replace(/^Σ /, '') || 'sin dato numérico';
        const nota = r.sinDato ? ` ${plural(r.sinDato, 'elemento no tiene', 'elementos no tienen')} dato.` : '';
        const unidades = Object.entries(r.porUnidad);
        return conCabeza({ tipo: 'cifra', entendi: entendido(intento, { campo, diametro }), ...(unidades.length === 1 ? { valor: unidades[0][1], unidad: unidades[0][0] } : {}),
            claves: de.map(inventoryRowKey), tabla: intento.grupos.length ? tablaPor(de, intento.grupos, ctx, campo, intento.orden) : null,
            aislar: intento.tambien.includes('aislar') }, `${total} en ${plural(r.conDato, 'elemento', 'elementos')}${sinRep ? ' sin repetir' : ''}.`, nota, notaDeMedida(intento, de, base), todos, notaSinRep);
    }

    // contar / aislar / ocultar / colorear: el recuento siempre, y la tabla si se agrupa.
    if (intento.contarGrupos && intento.grupos.length) {
        const t = tablaPor(de, intento.grupos, ctx, null, intento.orden);
        const g = intento.grupos[0];
        return conCabeza({ tipo: 'cifra', entendi: entendido(intento), valor: t.filas.length, unidad: '', claves: de.map(inventoryRowKey), tabla: t, aislar: false },
            `${plural(t.filas.length, nombreDeGrupo(g).toLowerCase(), pluralDeGrupo(g))}, con ${plural(de.length, 'elemento', 'elementos')} en total.`, todos, notaSinRep);
    }
    // 0 con un filtro de medida: se dice qué medidas hay, para que el cero se pueda comprobar.
    return conCabeza({ tipo: 'cifra', entendi: entendido(intento, { diametro }),
        claves: de.map(inventoryRowKey), tabla: intento.grupos.length ? tablaPor(de, intento.grupos, ctx, null, intento.orden) : null,
        aislar: ['aislar', 'ocultar'].includes(intento.accion) || intento.tambien.includes('aislar') },
        `${plural(de.length, 'elemento', 'elementos')}${sinRep ? ' sin repetir' : ''}.`, notaDeMedida(intento, de, base), todos, notaSinRep);
}

/**
 * Un filtro de medida dice con qué columna y qué valores escritos entraron («Cotas::Tamaño: «Ø4"» 2.785, «4"ø» 50»),
 * para que la cifra se pueda comprobar; con 0, qué medidas hay.
 */
function notaDeMedida(intento, de, base) {
    const f = intento.filtros.find(x => (x.tipo === 'medida' || (x.tipo === 'valor' && x.unidad)) && x.clave);
    if (!f) return '';
    if (!de.length) {
        const hay = [...new Set(base.map(fila => longitudDe(fila[f.clave])?.mm).filter(x => x != null).map(x => Math.round(x * 10) / 10))].sort((a, b) => a - b);
        return hay.length ? ` En «${f.clave}» hay: ${hay.slice(0, 12).map(x => `${formatearNumero(x)} mm`).join(', ')}${hay.length > 12 ? '…' : ''}.` : '';
    }
    const cuenta = new Map();
    for (const fila of de) { const v = String(fila[f.clave]).trim(); cuenta.set(v, (cuenta.get(v) || 0) + 1); }
    const vals = [...cuenta].sort((a, b) => b[1] - a[1]);
    const lista = vals.slice(0, 8).map(([v, n]) => `«${v}» ${n.toLocaleString('es-PE')}`).join(', ');
    return ` Columna «${f.clave}»; valores que entran (${formatearNumero(enMm(f.num, f.unidad))} mm ± 5 %): ${lista}${vals.length > 8 ? '…' : ''}.`;
}

function revisar(intento, de, ctx, cajaDe, filas = de) {
    const grupos = intento.grupos.length ? intento.grupos : [{ tipo: 'disciplina' }, { tipo: 'categoria' }];
    const tipo = intento.revision.tipo;
    const resultado = (malas, criterio = '') => conCabeza({
        tipo: 'cifra', entendi: entendido(intento),
        claves: malas.map(inventoryRowKey), tabla: malas.length ? tablaPor(malas, grupos, ctx, null, intento.orden) : null, aislar: intento.tambien.includes('aislar'),
    }, `${plural(malas.length, 'elemento', 'elementos')} de ${de.length.toLocaleString('es-PE')}.`, criterio,
        malas.length && malas.length === de.length ? `Ninguno de los ${plural(de.length, 'elemento', 'elementos')} tiene ese dato: son todos.` : '');
    if (tipo === 'vacio') {
        const p = intento.revision.parametro;
        if (!p) return { tipo: 'pide', texto: '¿Qué parámetro reviso?', pide: { tipo: 'parametro' } };
        return resultado(de.filter(f => vacio(f[p])));
    }
    if (tipo === 'sinNivel') {
        if (!ctx.clavesNivel.length) return { tipo: 'aviso', texto: 'Este frente no tiene ninguna columna de nivel (Nivel, Nivel base, Restricción de base, Nivel de referencia…).' };
        return resultado(de.filter(f => ctx.nivelDe(f) === null));
    }
    if (tipo === 'sinPartida') {
        if (!ctx.clavePartida) return { tipo: 'pide', texto: 'No encontré la columna del código de partida. ¿Cuál es?', pide: { tipo: 'parametro' } };
        return resultado(de.filter(f => vacio(f[ctx.clavePartida])));
    }
    if (tipo === 'nivelesMal') return nivelesMalEscritos(de, ctx, intento, filas);
    if (tipo === 'repetidosEntreModelos') return revisarRepetidosEntreModelos(intento, de, ctx);
    if (tipo === 'estandar') return segunElEstandar(intento, de, filas, ctx, grupos);
    if (tipo === 'duplicados') {
        if (!cajaDe) return { tipo: 'aviso', texto: 'Para buscar duplicados hace falta el modelo cargado en el visor.' };
        return duplicados(de, ctx, cajaDe, intento);
    }
    return { tipo: 'aviso', texto: 'No sé hacer esa revisión todavía.' };
}

// ── El estándar del frente (docs/visor/91) ──────────────────────────────────────────────────────────────────────
// Una fila por regla: categoría y parámetro, cuántos se revisaron, cuántos no tienen dato, cuántos tienen un valor
// que el estándar no admite y el % que cumple. La fila aísla los que fallan. Lo que no se pudo revisar se dice.
const pct = (a, b) => (b ? `${(100 * a / b).toLocaleString('es-PE', { maximumFractionDigits: 1 })} %` : '—');
function segunElEstandar(intento, de, filas, ctx, grupos) {
    const est = ctx.estandar;
    if (!est?.reglas?.length) return { tipo: 'aviso', texto: 'Este frente aún no tiene estándar de parámetros. Súbelo en la pestaña «Referencias» '
        + '(un Excel con Categoría · Parámetro · Obligatorio · Valores admitidos; hay una plantilla para bajar).' };
    if (!ctx.claveCategoria) return { tipo: 'aviso', texto: 'Este frente no tiene columna de categoría: el estándar va por categoría.' };
    const r = revisarEstandar(de, filas, est, ctx, { sinonimos: ctx.sinonimos });
    const aplicadas = r.reglas.filter(x => x.revisados > 0);
    if (!aplicadas.length) {
        const cats = [...new Set(de.map(f => ctx.valorDe(f, ctx.claveCategoria)).filter(Boolean))];
        return { tipo: 'aviso', texto: `El estándar no tiene reglas para estos elementos${cats.length ? ` (${lista(comillas(cats.slice(0, 8)))}${cats.length > 8 ? '…' : ''})` : ''}.` };
    }
    const cumplen = intento.revision.cumplen === true;
    const malas = new Set(r.fallan);
    const revisados = de.filter(f => aplicadas.some(x => x.categorias.includes(ctx.valorDe(f, ctx.claveCategoria))));
    const resultado = cumplen ? revisados.filter(f => !malas.has(f)) : r.fallan;
    const conValores = aplicadas.some(x => x.regla.admitidos || x.regla.patron);
    const celdaCat = x => (x.categorias.length === 1 && x.categorias[0] === x.regla.categoria ? x.regla.categoria : `${x.regla.categoria} (${x.categorias.join(', ')})`);
    const tabla = grupos.length && intento.grupos.length ? tablaPor(resultado, grupos, ctx, null, intento.orden) : {
        columnas: ['Categoría', 'Parámetro', 'Revisados', 'Sin dato', ...(conValores ? ['No admitido'] : []), 'Cumplen'],
        filas: aplicadas.map(x => ({
            celdas: [celdaCat(x), x.regla.parametro + (x.regla.obligatorio ? '' : ' (opcional)'), x.revisados.toLocaleString('es-PE'),
                x.sinDato.length.toLocaleString('es-PE'), ...(conValores ? [x.regla.admitidos || x.regla.patron ? x.noAdmitido.length.toLocaleString('es-PE') : '—'] : []),
                pct(x.revisados - x.sinDato.length - x.noAdmitido.length, x.revisados)],
            claves: [...x.sinDato, ...x.noAdmitido].map(inventoryRowKey),
        })),
    };
    const notas = [
        `${plural(aplicadas.length, 'regla revisada', 'reglas revisadas')} de ${est.reglas.length}${est.archivo ? ` (${est.archivo})` : ''}; cada fila de la tabla aísla los que fallan.`,
        r.sinCategoria.length ? `${plural(r.sinCategoria.length, 'regla es', 'reglas son')} de categorías que este frente no tiene: ${lista(comillas([...new Set(r.sinCategoria.map(x => x.categoria))]))}.` : '',
        ...r.sinColumna.filter(x => aplicadas.some(a => a.regla === x)).slice(0, 3).map(x => `El frente no tiene ninguna columna «${x.parametro}» (la pide «${x.categoria}»): a todos esos elementos les falta.`),
        aplicadas.some(x => x.regla.itemizado) ? 'Las reglas «del itemizado» solo revisan que haya dato.' : '',
    ];
    const cabeza = cumplen
        ? `${plural(resultado.length, 'elemento cumple', 'elementos cumplen')} el estándar, de ${revisados.length.toLocaleString('es-PE')} revisados (${malas.size.toLocaleString('es-PE')} no).`
        : malas.size ? `${plural(malas.size, 'elemento no cumple', 'elementos no cumplen')} el estándar, de ${revisados.length.toLocaleString('es-PE')} revisados.`
            : `Los ${plural(revisados.length, 'elemento revisado cumple', 'elementos revisados cumplen')} el estándar.`;
    return conCabeza({ tipo: 'cifra', entendi: entendido(intento), claves: resultado.map(inventoryRowKey), tabla, aislar: intento.tambien.includes('aislar') },
        cabeza, ...notas);
}

/** Niveles con el mismo nombre escrito de varias formas (la misma regla que al filtrar por nivel: niveles.js). */
export function nivelesMalEscritos(de, ctx, intento = { accion: 'revisar', revision: { tipo: 'nivelesMal' }, filtros: [], grupos: [], tambien: [] }, filas = de) {
    // Los nombres se comparan SIEMPRE con los de todo el frente (11-dic-2026): disciplina por disciplina, «Nivel 1» (TP) y
    // «Primer Nivel» (los demás) no se encontraban, y la revisión decía «ninguno».
    const parcial = filas !== de && filas.length !== de.length;
    const contar = xs => {
        const usos = new Map();   // nombre exacto → { n, modelos:Set, claves:[] }
        for (const f of xs) {
            const n = ctx.nivelDe(f);
            if (n === null) continue;
            if (!usos.has(n)) usos.set(n, { n: 0, modelos: new Set(), claves: [] });
            const u = usos.get(n); u.n++; u.modelos.add(ctx.valorDe(f, '@modelo')); u.claves.push(inventoryRowKey(f));
        }
        return usos;
    };
    const usos = contar(de), todos = parcial ? contar(filas) : usos;
    const malos = gruposDeNiveles([...todos.keys()]).filter(g => g.length > 1 && g.some(n => usos.has(n)));
    const donde = parcial ? ' en estos elementos (comparados con todos los del frente)' : '';
    if (!malos.length) return { tipo: 'cifra', entendi: entendido(intento), claves: [], valor: 0, unidad: '',
        texto: `Ningún nivel escrito de dos formas${donde}: ${plural(usos.size, 'nombre de nivel', 'nombres de nivel')}, todos distintos.` };
    // Los que habría que corregir: los que no llevan la forma más usada. Sin ellos, «en porcentaje» daba 0 % habiendo dos
    // grupos, y Claude decía «no hay ninguno» (las 17, 11-dic-2026).
    const filasTabla = [], claves = [];
    for (const g of malos) for (const [i, n] of g.sort((a, b) => todos.get(b).n - todos.get(a).n).entries()) {
        const u = usos.get(n), t = todos.get(n);
        if (i > 0 && u) claves.push(...u.claves);
        filasTabla.push({ celdas: [i === 0 ? '●' : '', `«${n}»`, (u?.n ?? 0).toLocaleString('es-PE'), ...(parcial ? [t.n.toLocaleString('es-PE')] : []), [...t.modelos].join(', ')], claves: (u ?? t).claves });
    }
    return conCabeza({ tipo: 'cifra', entendi: entendido(intento), valor: malos.length, unidad: '', claves, aislar: false,
        tabla: { columnas: ['', 'Nombre', 'Elementos', ...(parcial ? ['En el frente'] : []), 'Modelos'], filas: filasTabla } },
        `${plural(malos.length, 'nivel escrito', 'niveles escritos')} de varias formas${donde}.`, 'El primero de cada grupo es el más usado.');
}

/** Elementos del mismo modelo y categoría con la misma caja (redondeada a 1 mm): uno encima de otro. */
export function duplicados(filas, ctx, cajaDe, intento = { accion: 'revisar', revision: { tipo: 'duplicados' }, filtros: [], grupos: [], tambien: [] }) {
    const mapa = new Map();
    let sinCaja = 0;
    for (const f of filas) {
        const caja = cajaDe(f);
        if (!caja) { sinCaja++; continue; }
        const k = `${ctx.urnDe(f)}|${ctx.claveCategoria ? ctx.valorDe(f, ctx.claveCategoria) : ''}|${caja}`;
        if (!mapa.has(k)) mapa.set(k, []);
        mapa.get(k).push(f);
    }
    const repetidos = [...mapa.values()].filter(g => g.length > 1);
    const sobran = repetidos.reduce((s, g) => s + g.length - 1, 0);
    const malas = repetidos.flat();
    const nota = sinCaja ? ` ${plural(sinCaja, 'elemento', 'elementos')} sin geometría en el visor no se pudieron mirar.` : '';
    return conCabeza({ tipo: 'cifra', entendi: entendido(intento),
        // «por modelo», «por nivel»: la tabla va como se pidió (antes, siempre por disciplina y categoría).
        claves: malas.map(inventoryRowKey), tabla: malas.length ? tablaPor(malas, intento.grupos?.length ? intento.grupos : [{ tipo: 'disciplina' }, { tipo: 'categoria' }], ctx, null, intento.orden) : null,
        aislar: intento.tambien?.includes('aislar') ?? false },
        `${plural(repetidos.length, 'sitio', 'sitios')} con elementos duplicados: ${plural(malas.length, 'elemento', 'elementos')}, ${sobran.toLocaleString('es-PE')} de más.`,
        nota, 'Duplicado = mismo modelo, misma categoría y misma caja al milímetro.', notaDeOtrosRepetidos(filas, ctx));
}

/** «¿Qué tengo seleccionado?»: las propiedades principales de uno, o una lista si son varios. */
export function responderSeleccion(sel, ctx) {
    if (!sel.length) return { tipo: 'aviso', texto: 'No hay nada seleccionado en el modelo.' };
    const cat = f => (ctx.claveCategoria ? ctx.valorDe(f, ctx.claveCategoria) : null) ?? '—';
    const claves = sel.map(inventoryRowKey);
    if (sel.length === 1) {
        const f = sel[0];
        const filasTabla = [['Nombre', f.Name ?? '—'], ['Categoría', cat(f)], ['Nivel', ctx.nivelDe(f) ?? '—'], ['Modelo', ctx.valorDe(f, '@archivo')], ['Disciplina', ctx.valorDe(f, '@modelo')],
            ...(ctx.clavePartida ? [['Código de partida', ctx.valorDe(f, ctx.clavePartida) ?? '—']] : []),
            ...ctx.principales.map(([n, k]) => [n, ctx.valorDe(f, k)]).filter(([, x]) => x !== null)]
            .map(([n, x]) => ({ celdas: [n, textoDeValor(x)], claves }));
        return { tipo: 'cifra', entendi: 'Lo seleccionado', texto: `1 elemento seleccionado: ${f.Name ?? cat(f)}.`, claves,
            tabla: { columnas: ['Propiedad', 'Valor'], filas: filasTabla }, aislar: false };
    }
    const marca = ctx.principales.find(([n]) => n === 'Marca')?.[1];
    const porCat = new Map();
    for (const f of sel) porCat.set(cat(f), (porCat.get(cat(f)) || 0) + 1);
    return { tipo: 'cifra', entendi: 'Lo seleccionado',
        texto: `${plural(sel.length, 'elemento seleccionado', 'elementos seleccionados')}: ${[...porCat].map(([c, n]) => `${n.toLocaleString('es-PE')} ${c}`).join(', ')}.`,
        claves, aislar: false,
        tabla: { columnas: ['Nombre', 'Categoría', 'Nivel', ...(marca ? ['Marca'] : [])],
            filas: sel.map(f => ({ celdas: [f.Name ?? '—', cat(f), ctx.nivelDe(f) ?? '—', ...(marca ? [ctx.valorDe(f, marca) ?? '—'] : [])], claves: [inventoryRowKey(f)] })) } };
}

// ── Ordenar, porcentaje, pintar, catálogo (10-dic-2026) ─────────────────────────────────────────────────────────────

/** «qué nivel tiene más tuberías»: la tabla ya viene ordenada; se dice cuál gana y se aíslan solo esos. */
function ordenarGrupos(intento, r) {
    const { dir, limite } = intento.orden;
    const g = intento.grupos[0];
    const filas = r.tabla.filas;
    const top = limite ? filas.slice(0, limite) : filas;
    const campo = intento.accion === 'sumar' ? intento.medida?.clave : null;
    const cifra = f => (campo ? f.celdas[f.celdas.length - 1] : plural(f.v, 'elemento', 'elementos'));
    const que = campo ? `${dir === 'desc' ? 'mayor' : 'menor'} ${nombreCorto(campo)}` : `${dir === 'desc' ? 'más' : 'menos'} elementos`;
    const etiqueta = f => f.celdas.slice(0, intento.grupos.length).filter(Boolean).join(' · ');
    let cabeza;
    if (limite === 1) cabeza = `«${etiqueta(top[0])}»: ${cifra(top[0])}.`;
    else if (limite) cabeza = `${mayuscula(lista(top.map(f => `«${etiqueta(f)}» ${cifra(f)}`)))}.`;
    else cabeza = `${plural(filas.length, nombreDeGrupo(g).toLowerCase(), pluralDeGrupo(g))}, de ${dir === 'desc' ? 'más a menos' : 'menos a más'}.`;
    const empates = limite && filas.length > limite && filas[limite].v === filas[limite - 1].v;
    Object.assign(r, conCabeza(r, cabeza, `${limite === 1 ? `${nombreDeGrupo(g)} con` : `${mayuscula(pluralDeGrupo(g))} con`} ${que}${limite ? '' : ''}.`,
        empates ? 'Hay empate con el siguiente de la tabla.' : '', ...(r.notas || [])));
    r.claves = top.flatMap(f => f.claves);
    r.tabla.resaltadas = top.length;
}

/** «las 10 columnas de mayor volumen»: los elementos ordenados por una medida. */
function ordenarElementos(intento, de, ctx) {
    const campo = intento.medida?.clave;
    if (!campo) return { tipo: 'pide', texto: `¿Ordenar por qué? Escribe la medida («de mayor volumen», «más largas»).`, pide: { tipo: 'campo' } };
    const { dir, limite } = intento.orden;
    const con = de.map(f => [f, numeroDeCelda(f[campo])]).filter(([, x]) => x !== null).sort((a, b) => (dir === 'asc' ? a[1] - b[1] : b[1] - a[1]));
    if (!con.length) return { tipo: 'aviso', texto: `Ninguno de estos ${plural(de.length, 'elemento', 'elementos')} tiene dato en «${campo}».` };
    const top = limite ? con.slice(0, limite) : con;
    const cat = f => (ctx.claveCategoria ? ctx.valorDe(f, ctx.claveCategoria) : null) ?? '—';
    const nombre = nombreCorto(campo);
    const valorTexto = f => textoDeValor(f[campo]);
    const cabeza = top.length === 1
        ? `${valorTexto(top[0][0])}: ${top[0][0].Name ?? cat(top[0][0])}.`
        : `${plural(top.length, 'elemento', 'elementos')}, de ${valorTexto(top[0][0])} a ${valorTexto(top[top.length - 1][0])}.`;
    const sinDato = de.length - con.length;
    return conCabeza({ tipo: 'cifra', entendi: entendido(intento, { campo }), claves: top.map(([f]) => inventoryRowKey(f)),
        aislar: ['aislar', 'ocultar'].includes(intento.accion) || intento.tambien.includes('aislar'),
        tabla: { columnas: ['Nombre', 'Categoría', 'Nivel', 'Modelo', nombre], filas: top.map(([f]) => ({ celdas: [f.Name ?? '—', cat(f), ctx.nivelDe(f) ?? '—', ctx.valorDe(f, '@archivo') ?? '—', valorTexto(f)], claves: [inventoryRowKey(f)] })) } },
    cabeza, `Ordenados por ${nombre}, de ${dir === 'desc' ? 'mayor a menor' : 'menor a mayor'}.`, sinDato ? `${plural(sinDato, 'elemento no tiene', 'elementos no tienen')} dato y no entran.` : '');
}

/** «qué porcentaje de los elementos no tiene nivel»: la parte es la pregunta entera; el total, lo escrito antes de la frontera. */
function porcentaje(intento, filas, ctx, op) {
    const parte = responderBase({ ...intento, porcentaje: null, orden: null }, filas, ctx, op);
    // Una cifra que no dice qué elementos son no tiene porcentaje: se da la cifra, nunca un 0 % inventado.
    if (parte.tipo !== 'cifra' || (!parte.claves?.length && parte.valor)) return parte;
    const delTotal = f => !!f.enTotal;
    const intentoTotal = { ...intento, porcentaje: null, orden: null, revision: null, medida: null, accion: 'contar', tambien: [], grupos: [], contarGrupos: false,
        sigue: null, ignoradas: [], color: null,
        filtros: intento.filtros.filter(delTotal) };
    const totalConRepetidos = filtrar(filtrar(filas, intentoTotal.filtros.filter(f => SIMPLES.includes(f.tipo)), ctx), intentoTotal.filtros.filter(f => DE_VALOR.includes(f.tipo)), ctx);
    const total = intento.sinRepetidos ? quitarRepetidas(totalConRepetidos, filas, ctx).filas : totalConRepetidos;
    const enParte = new Set(parte.claves || []);
    // Pocos no es ninguno: 8 de 34.407 se escribe «< 0.1 %», no «0 %».
    const pct = (a, b) => (!b ? '—' : a && a / b < 0.0005 ? '< 0.1 %' : `${(100 * a / b).toLocaleString('es-PE', { maximumFractionDigits: 1 })} %`);
    const descTotal = intentoTotal.filtros.length ? entendido({ ...intentoTotal, accion: 'contar' }).replace(/^Contar · /, '') : 'todos los elementos del frente';
    let tabla = null;
    if (intento.grupos.length) {
        const t = tablaPor(total, intento.grupos, ctx);
        tabla = { columnas: [...t.columnas.slice(0, intento.grupos.length), 'Cumplen', 'Total', '%'],
            filas: t.filas.map(f => { const n = f.claves.filter(k => enParte.has(k)).length; const m = f.claves.length;
                return { celdas: [...f.celdas.slice(0, intento.grupos.length), n.toLocaleString('es-PE'), m.toLocaleString('es-PE'), pct(n, m)], claves: f.claves.filter(k => enParte.has(k)) }; }),
            total: null };
    }
    return conCabeza({ tipo: 'cifra', entendi: `${entendido({ ...intento, porcentaje: null })} · porcentaje sobre: ${descTotal}`, claves: [...enParte], tabla,
        aislar: intento.tambien?.includes('aislar') || ['aislar', 'ocultar'].includes(intento.accion) },
    `${pct(enParte.size, total.length)}: ${enParte.size.toLocaleString('es-PE')} de ${plural(total.length, 'elemento', 'elementos')}.`, `El total es: ${descTotal}.`);
}

/** Pintar: un color fijo para el resultado, o uno por grupo con la paleta de Filtros (la leyenda es la tabla). */
function pintar(intento, r) {
    if (intento.color) {
        const n = r.claves?.length || 0;
        const hecho = r.aislar && n ? (n === 1 ? 'aislado y pintado' : 'aislados y pintados') : (n === 1 ? 'pintado' : 'pintados');
        return { ...conCabeza(r, `${plural(n, 'elemento', 'elementos')} ${hecho} de ${intento.color.nombre}.`, ...(r.notas || [])),
            pintar: [{ hex: intento.color.hex, nombre: intento.color.nombre, etiqueta: entendido({ ...intento, accion: 'contar', color: null, tambien: [] }).replace(/^Contar · /, ''), claves: r.claves || [] }] };
    }
    if (!r.tabla?.filas?.length || !intento.grupos.length) {
        return { tipo: 'pide', texto: '¿De qué color, o por qué? Por ejemplo: «de rojo», «por nivel», «por disciplina», «por tipo».', pide: { tipo: 'color' } };
    }
    // Más grupos que colores (218 tipos de columna, 14 colores): los primeros de la tabla llevan color propio y el resto
    // va en un solo gris. Repetir colores dejaba la leyenda sin sentido (10-dic-2026).
    const filasT = r.tabla.filas;
    const sobran = filasT.length > PALETA_DE_FILTROS.length;
    const propios = sobran ? PALETA_DE_FILTROS.length - 1 : filasT.length;
    const colores = filasT.map((_, i) => (i < propios ? PALETA_DE_FILTROS[i] : GRIS_DE_OTROS));
    const g = intento.grupos[0];
    const enGris = filasT.slice(propios);
    const nGris = enGris.reduce((s, f) => s + f.claves.length, 0);
    const nota = sobran ? `Hay ${plural(filasT.length, nombreDeGrupo(g).toLowerCase(), pluralDeGrupo(g))} y ${PALETA_DE_FILTROS.length} colores: `
        + `los ${propios} primeros de la tabla llevan color propio y los otros ${plural(enGris.length, nombreDeGrupo(g).toLowerCase(), pluralDeGrupo(g))} (${plural(nGris, 'elemento', 'elementos')}) van en gris.` : '';
    const total = filasT.reduce((s, f) => s + f.claves.length, 0);
    return { ...conCabeza(r, `Pintado por ${nombreDeGrupo(g).toLowerCase()}: ${plural(sobran ? propios + 1 : filasT.length, 'color', 'colores')}, ${plural(total, 'elemento', 'elementos')}.`,
        `La tabla es la leyenda; los colores son los de Filtros.`, nota, ...(r.notas || [])),
    tabla: { ...r.tabla, colores },
    pintar: [...filasT.slice(0, propios).map((f, i) => ({ hex: colores[i], etiqueta: f.celdas.slice(0, intento.grupos.length).join(' · '), claves: f.claves })), ...(nGris ? [{ hex: GRIS_DE_OTROS, nombre: 'gris', etiqueta: 'los demás', claves: enGris.flatMap(f => f.claves) }] : [])] };
}

/**
 * «qué parámetros tienen las columnas»: las columnas con dato en estos elementos. `catalogoDe(filas)` (del panel) da
 * [{clave, n, exacto}] cuando el inventario es estrecho (columnas sin bajar); sin él, se cuenta en las filas.
 */
function catalogo(intento, de, ctx, catalogoDe) {
    if (!de.length) return { tipo: 'aviso', texto: 'No hay elementos con esos filtros.' };
    let cols = catalogoDe ? catalogoDe(de) : null;
    if (!cols) {
        const n = new Map();
        for (const f of de) for (const k of Object.keys(f)) if (k.includes('::') && !k.startsWith('__') && !vacio(f[k])) n.set(k, (n.get(k) || 0) + 1);
        cols = [...n].map(([clave, m]) => ({ clave, n: m, exacto: true }));
    }
    cols = cols.filter(c => c.n > 0).sort((a, b) => b.n - a.n || a.clave.localeCompare(b.clave, 'es'));
    const inexactos = cols.filter(c => !c.exacto).length;
    return conCabeza({ tipo: 'cifra', entendi: entendido(intento), claves: de.map(inventoryRowKey), aislar: false,
        tabla: { columnas: ['Parámetro', 'Grupo', 'Elementos con dato'], filas: cols.map(c => ({ celdas: [nombreCorto(c.clave), c.clave.split('::')[0],
            c.exacto ? `${c.n.toLocaleString('es-PE')} de ${de.length.toLocaleString('es-PE')}` : `en el modelo: ${c.n.toLocaleString('es-PE')}`], claves: [] })) } },
    `${plural(cols.length, 'parámetro', 'parámetros')} con dato en ${plural(de.length, 'elemento', 'elementos')}.`,
    inexactos ? `${plural(inexactos, 'parámetro aún no está bajado', 'parámetros aún no están bajados')}: su cifra es la del modelo entero; pregunta por uno para contarlo en estos elementos.` : '');
}
