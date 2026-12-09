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

import { calcular, textoDeResultado, formatearNumero } from '../inventoryTabla.js';
import { agruparModelos } from '../gruposDeModelos.js';
import { inventoryRowKey } from '../inventoryIdentity.js';
import { UNIDADES_DE_LONGITUD } from './sinonimos.js';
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
const nombreCorto = clave => String(clave).split('::').pop();
const plural = (n, uno, varios) => `${n.toLocaleString('es-PE')} ${n === 1 ? uno : varios}`;
const lista = (xs, y = 'y') => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} ${y} ${xs[xs.length - 1]}`);
const comillas = xs => xs.map(x => `«${x}»`);

/**
 * Lo que hace falta saber del frente para preguntar: qué columna es la categoría, cuáles el nivel, la del código de
 * partida, la disciplina de cada modelo, y cómo leer un valor de una fila (también los virtuales `@nivel` y `@modelo`).
 * @param {{claves: string[], modelos: {urn:string, name?:string, label?:string}[]}} p  claves = bajadas + catálogo
 */
export function contextoDelFrente({ claves = [], modelos = [] } = {}) {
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
        const v = f[propId];
        return vacio(v) ? null : String(v).trim();
    };
    const columnasDeDiametro = claves.filter(k => RE_DIAMETRO.test(nombreCorto(k)))
        .sort((a, b) => Number(RE_DIAMETRO_SECUNDARIO.test(nombreCorto(a))) - Number(RE_DIAMETRO_SECUNDARIO.test(nombreCorto(b))) || nombreCorto(a).length - nombreCorto(b).length);
    const principales = PRINCIPALES.map(([nombre, ks]) => [nombre, ks.find(k => hay.has(k))]).filter(([, k]) => k);
    return { claves, claveCategoria, clavesNivel, clavePartida, disciplina, urnDe, nivelDe, valorDe, columnasDeDiametro, principales,
        columnasNecesarias: [claveCategoria, ...clavesNivel, clavePartida].filter(Boolean) };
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
function laQueTieneDatos(clave, filas, ctx) {
    const hs = hermanas(clave, ctx);
    if (!hs.length) return clave;
    let mejor = clave, n = filas.filter(f => !vacio(f[clave])).length;
    for (const h of hs) { const m = filas.filter(f => !vacio(f[h])).length; if (m > n) { mejor = h; n = m; } }
    return mejor;
}

/** Las columnas que hay que bajar para responder (además de categoría, nivel y partida, que se bajan al abrir). */
export function columnasQuePide(intento, ctx) {
    const k = new Set();
    if (intento.medida?.clave) k.add(intento.medida.clave);
    if (intento.revision?.parametro) k.add(intento.revision.parametro);
    for (const g of intento.grupos || []) if (g.tipo === 'campo') k.add(g.clave);
    for (const f of intento.filtros || []) if (f.tipo === 'valor') k.add(f.clave);
    for (const c of [...k]) for (const h of hermanas(c, ctx)) k.add(h);   // las del mismo nombre: se elige después
    // «de 4 pulgadas»: solo las columnas que se llaman Diámetro/Tamaño/Size, no las 171 que contienen la palabra
    // (CS_SECHURA: «Tamaño de conducto», «Diámetro de barra»…); columnaDeDiametro elige entre las que tienen datos.
    if ((intento.filtros || []).some(f => f.tipo === 'medida')) {
        for (const c of (intento.filtros.find(f => f.claveElegida)?.claveElegida ? [intento.filtros.find(f => f.claveElegida).claveElegida]
            : ctx.columnasDeDiametro.filter(c => RE_DIAMETRO_EXACTO.test(nombreCorto(c))))) k.add(c);
    }
    if (intento.accion === 'seleccionado') for (const [, c] of ctx.principales) k.add(c);
    return [...k].filter(c => c && !c.startsWith('@'));
}

/** Filtro por lo que ya está bajado (categoría, nivel, modelo): para bajar columnas solo de los modelos que hacen falta. */
export function filtroBase(intento, ctx) {
    const fs = (intento.filtros || []).filter(f => ['categoria', 'nivel', 'modelo'].includes(f.tipo) && f.valores?.length);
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
function filtrar(filas, filtros, ctx) {
    const simples = filtros.filter(f => ['categoria', 'nivel', 'modelo'].includes(f.tipo)).map(f => [propDeFiltro(f, ctx), new Set(f.valores)]);
    const deValor = filtros.filter(f => f.tipo === 'valor' || f.tipo === 'medida');
    return filas.filter(fila => simples.every(([p, s]) => s.has(ctx.valorDe(fila, p))) && deValor.every(f => cumpleValor(fila, f, f.clave) === true));
}

const NOMBRE_GRUPO = { nivel: 'Nivel', categoria: 'Categoría', modelo: 'Modelo', disciplina: 'Disciplina' };
const PROP_DE_GRUPO = { nivel: '@nivel', modelo: '@archivo', disciplina: '@modelo' };
const propDeGrupo = (g, ctx) => PROP_DE_GRUPO[g.tipo] || (g.tipo === 'categoria' ? ctx.claveCategoria : g.clave);
const nombreDeGrupo = g => NOMBRE_GRUPO[g.tipo] || nombreCorto(g.clave);

/** Tabla de recuento (y suma) por una o varias agrupaciones. Cada fila lleva sus elementos, para aislarlos. */
function tablaPor(filas, grupos, ctx, campo = null) {
    const props = grupos.map(g => propDeGrupo(g, ctx)).filter(Boolean);
    const mapa = new Map();
    for (const f of filas) {
        const k = props.map(p => ctx.valorDe(f, p) ?? SIN);
        const clave = JSON.stringify(k);
        if (!mapa.has(clave)) mapa.set(clave, { valores: k, filas: [] });
        mapa.get(clave).filas.push(f);
    }
    const columnas = [...grupos.map(nombreDeGrupo), 'Elementos', ...(campo ? [nombreCorto(campo)] : [])];
    const filasTabla = [...mapa.values()].sort((a, b) => b.filas.length - a.filas.length).map(g => ({
        celdas: [...g.valores, g.filas.length.toLocaleString('es-PE'), ...(campo ? [textoDeResultado(calcular(g.filas, campo, 'suma')).replace(/^Σ /, '') || '—'] : [])],
        claves: g.filas.map(inventoryRowKey),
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
const VERBO = { contar: 'Contar', sumar: 'Sumar', aislar: 'Aislar', ocultar: 'Ocultar', revisar: 'Revisar', colorear: 'Colorear' };
const REVISION = { vacio: p => `${p ? nombreCorto(p) : 'parámetro'} vacío`, sinNivel: () => 'sin nivel', sinPartida: () => 'sin código de partida',
    duplicados: () => 'duplicados', nivelesMal: () => 'niveles mal escritos' };
function entendido(intento, { campo = null, diametro = null } = {}) {
    const partes = [VERBO[intento.accion] || intento.accion];
    if (intento.accion === 'sumar' && campo) partes[0] += ` ${nombreCorto(campo)}`;
    if (intento.revision) partes.push(REVISION[intento.revision.tipo](intento.revision.parametro));
    for (const f of intento.filtros) {
        if (f.tipo === 'categoria') partes.push(`${lista(f.valores, 'o')}${f.delFrente ? ` («${f.escrito.join('», «')}», sinónimo del frente)` : ''}`);
        if (f.tipo === 'modelo') partes.push(`modelos ${lista(f.valores, 'o')}`);
        if (f.tipo === 'nivel') partes.push(f.valores.length > 1 ? `nivel ${lista(comillas(f.valores), 'o')}` : `nivel «${f.valores[0]}»`);
        if (f.tipo === 'valor') partes.push(`${nombreCorto(f.clave)} = ${f.texto ?? (f.unidad ? textoDeMedida(f.num, f.unidad) : f.num)}`
            + (f.unidad ? ` (${formatearNumero(enMm(f.num, f.unidad))} mm ± 5 %)` : ''));
        if (f.tipo === 'medida') partes.push(`${diametro} = ${textoDeMedida(f.num, f.unidad)} (${formatearNumero(enMm(f.num, f.unidad))} mm ± 5 %)`);
    }
    if (intento.grupos.length) partes.push(`por ${lista(intento.grupos.map(g => nombreDeGrupo(g).toLowerCase()))}`);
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
export function responder(intento, filas, ctx, { cajaDe = null } = {}) {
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
    if (intento.revision?.parametro && !intento.revision.elegida) intento.revision.parametro = laQueTieneDatos(intento.revision.parametro, base, ctx);
    if (intento.medida?.clave && !intento.medida.elegida) intento.medida.clave = laQueTieneDatos(intento.medida.clave, base, ctx);
    for (const f of intento.filtros) if (f.tipo === 'valor') f.clave = laQueTieneDatos(f.clave, base, ctx);
    for (const g of intento.grupos) if (g.tipo === 'campo') g.clave = laQueTieneDatos(g.clave, base, ctx);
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
    const de = filtrar(base, intento.filtros.filter(f => f.tipo === 'valor' || f.tipo === 'medida'), ctx);

    if (intento.accion === 'revisar') return revisar(intento, de, ctx, cajaDe);

    if (intento.accion === 'sumar') {
        const campo = intento.medida?.clave;
        if (!campo) return { tipo: 'pide', texto: `No encontré una columna de ${intento.medida?.alias || 'medida'} en este frente. ¿Cuál sumo?`, pide: { tipo: 'campo' } };
        const r = calcular(de, campo, 'suma');
        const total = textoDeResultado(r).replace(/^Σ /, '') || 'sin dato numérico';
        const nota = r.sinDato ? ` ${plural(r.sinDato, 'elemento no tiene', 'elementos no tienen')} dato.` : '';
        return conCabeza({ tipo: 'cifra', entendi: entendido(intento, { campo, diametro }),
            claves: de.map(inventoryRowKey), tabla: intento.grupos.length ? tablaPor(de, intento.grupos, ctx, campo) : null,
            aislar: intento.tambien.includes('aislar') }, `${total} en ${plural(r.conDato, 'elemento', 'elementos')}.`, nota, notaDeMedida(intento, de, base));
    }

    // contar / aislar / ocultar / colorear: el recuento siempre, y la tabla si se agrupa.
    if (intento.contarGrupos && intento.grupos.length) {
        const t = tablaPor(de, intento.grupos, ctx);
        const nombre = nombreDeGrupo(intento.grupos[0]).toLowerCase();
        return conCabeza({ tipo: 'cifra', entendi: entendido(intento), claves: de.map(inventoryRowKey), tabla: t, aislar: false },
            `${plural(t.filas.length, nombre, nombre === 'nivel' ? 'niveles' : `${nombre}s`)}, con ${plural(de.length, 'elemento', 'elementos')} en total.`);
    }
    // 0 con un filtro de medida: se dice qué medidas hay, para que el cero se pueda comprobar.
    return conCabeza({ tipo: 'cifra', entendi: entendido(intento, { diametro }),
        claves: de.map(inventoryRowKey), tabla: intento.grupos.length ? tablaPor(de, intento.grupos, ctx) : null,
        aislar: ['aislar', 'ocultar'].includes(intento.accion) || intento.tambien.includes('aislar') },
        `${plural(de.length, 'elemento', 'elementos')}.`, notaDeMedida(intento, de, base));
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

function revisar(intento, de, ctx, cajaDe) {
    const grupos = intento.grupos.length ? intento.grupos : [{ tipo: 'disciplina' }, { tipo: 'categoria' }];
    const tipo = intento.revision.tipo;
    const resultado = (malas, criterio) => conCabeza({
        tipo: 'cifra', entendi: entendido(intento),
        claves: malas.map(inventoryRowKey), tabla: malas.length ? tablaPor(malas, grupos, ctx) : null, aislar: intento.tambien.includes('aislar'),
    }, `${plural(malas.length, 'elemento', 'elementos')} de ${de.length.toLocaleString('es-PE')}.`, criterio);
    if (tipo === 'vacio') {
        const p = intento.revision.parametro;
        if (!p) return { tipo: 'pide', texto: '¿Qué parámetro reviso?', pide: { tipo: 'parametro' } };
        return resultado(de.filter(f => vacio(f[p])), `Se mira la columna ${p}.`);
    }
    if (tipo === 'sinNivel') {
        if (!ctx.clavesNivel.length) return { tipo: 'aviso', texto: 'Este frente no tiene ninguna columna de nivel (Nivel, Nivel base, Restricción de base, Nivel de referencia…).' };
        return resultado(de.filter(f => ctx.nivelDe(f) === null), `Se miran: ${ctx.clavesNivel.map(nombreCorto).join(', ')}.`);
    }
    if (tipo === 'sinPartida') {
        if (!ctx.clavePartida) return { tipo: 'pide', texto: 'No encontré la columna del código de partida. ¿Cuál es?', pide: { tipo: 'parametro' } };
        return resultado(de.filter(f => vacio(f[ctx.clavePartida])), `Se mira la columna ${ctx.clavePartida}.`);
    }
    if (tipo === 'nivelesMal') return nivelesMalEscritos(de, ctx, intento);
    if (tipo === 'duplicados') {
        if (!cajaDe) return { tipo: 'aviso', texto: 'Para buscar duplicados hace falta el modelo cargado en el visor.' };
        return duplicados(de, ctx, cajaDe, intento);
    }
    return { tipo: 'aviso', texto: 'No sé hacer esa revisión todavía.' };
}

/** Niveles con el mismo nombre escrito de varias formas (la misma regla que al filtrar por nivel: niveles.js). */
export function nivelesMalEscritos(filas, ctx, intento = { accion: 'revisar', revision: { tipo: 'nivelesMal' }, filtros: [], grupos: [], tambien: [] }) {
    const usos = new Map();   // nombre exacto → { n, modelos:Set, claves:[] }
    for (const f of filas) {
        const n = ctx.nivelDe(f);
        if (n === null) continue;
        if (!usos.has(n)) usos.set(n, { n: 0, modelos: new Set(), claves: [] });
        const u = usos.get(n); u.n++; u.modelos.add(ctx.valorDe(f, '@modelo')); u.claves.push(inventoryRowKey(f));
    }
    const malos = gruposDeNiveles([...usos.keys()]).filter(g => g.length > 1);
    if (!malos.length) return { tipo: 'cifra', entendi: entendido(intento), texto: `Ningún nivel escrito de dos formas: ${plural(usos.size, 'nombre de nivel', 'nombres de nivel')}, todos distintos.` };
    const filasTabla = [];
    for (const g of malos) for (const [i, n] of g.sort((a, b) => usos.get(b).n - usos.get(a).n).entries()) {
        const u = usos.get(n);
        filasTabla.push({ celdas: [i === 0 ? '●' : '', `«${n}»`, u.n.toLocaleString('es-PE'), [...u.modelos].join(', ')], claves: u.claves });
    }
    return conCabeza({ tipo: 'cifra', entendi: entendido(intento), tabla: { columnas: ['', 'Nombre', 'Elementos', 'Modelos'], filas: filasTabla }, aislar: false },
        `${plural(malos.length, 'nivel escrito', 'niveles escritos')} de varias formas.`, 'El primero de cada grupo es el más usado.');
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
        claves: malas.map(inventoryRowKey), tabla: malas.length ? tablaPor(malas, [{ tipo: 'disciplina' }, { tipo: 'categoria' }], ctx) : null, aislar: false },
        `${plural(repetidos.length, 'sitio', 'sitios')} con elementos duplicados: ${plural(malas.length, 'elemento', 'elementos')}, ${sobran.toLocaleString('es-PE')} de más.`,
        nota, 'Duplicado = mismo modelo, misma categoría y misma caja al milímetro.');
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
            .map(([n, x]) => ({ celdas: [n, String(x)], claves }));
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
