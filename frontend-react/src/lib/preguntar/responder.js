// PREGUNTAR · responder (8-dic-2026, docs/visor/86, F0 + F1). SIN IA y sin servidor nuevo: cuenta, suma y audita sobre
// las MISMAS filas que la Planilla (window.postgresInventory, con las columnas pedidas a demanda), así que las cifras
// son las de la Planilla. Sumar usa su mismo `calcular` (inventoryTabla.js): mismas unidades, mismo redondeo.
// Funciones puras: el panel (PreguntarPanel.jsx) hace lo que toca al visor (aislar, colorear, cámara).

import { calcular, textoDeResultado, formatearNumero } from '../inventoryTabla.js';
import { agruparModelos } from '../gruposDeModelos.js';
import { inventoryRowKey } from '../inventoryIdentity.js';
import { palabras, distancia } from './texto.js';

export const CLAVES_DE_CATEGORIA = ['Standard::Revit Category', '__category__::__category__', 'Revit Category', 'Category'];
// Dónde guarda Revit el nivel de cada elemento, según la categoría (muro: restricción de base; pilar: nivel base; viga:
// nivel de referencia; losa: nivel), en castellano y en inglés. El nivel de un elemento es el primero que tenga dato.
export const CLAVES_DE_NIVEL = [
    'Restricciones::Nivel', 'Restricciones::Nivel base', 'Restricciones::Restricción de base', 'Restricciones::Nivel de referencia',
    'Restricciones::Nivel de planificación', 'Restricciones::Nivel de planificacion',
    'Constraints::Level', 'Constraints::Base Level', 'Constraints::Base Constraint', 'Constraints::Reference Level', 'Constraints::Schedule Level',
];
const RE_PARTIDA = /(c[oó]digo|cod\b|code).*(partida|item)|(partida|item).*(c[oó]digo|cod\b|code)|^dsi::.*c[oó]digo/i;

const vacio = v => v === undefined || v === null || (Array.isArray(v) ? !v.some(x => String(x ?? '').trim()) : String(v).trim() === '');
const urnSegura = u => String(u ?? '').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const SIN = '(sin valor)';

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
    const nombreModelo = new Map();
    for (const g of agruparModelos(modelos)) for (const m of g.modelos) {
        disciplina.set(urnSegura(m.urn), g.rotulo);
        nombreModelo.set(urnSegura(m.urn), m.name || m.label || '');
    }
    const urnDe = f => urnSegura(f.source_urn || f.model_urn);
    const nivelDe = f => { for (const k of clavesNivel) if (!vacio(f[k])) return String(f[k]).trim(); return null; };
    const valorDe = (f, propId) => {
        if (propId === '@nivel') return nivelDe(f);
        if (propId === '@modelo') return disciplina.get(urnDe(f)) ?? 'Otros';
        const v = f[propId];
        return vacio(v) ? null : String(v).trim();
    };
    return { claveCategoria, clavesNivel, clavePartida, disciplina, nombreModelo, urnDe, nivelDe, valorDe,
        columnasNecesarias: [claveCategoria, ...clavesNivel, clavePartida].filter(Boolean) };
}

/** Las facetas que entiende la caja: categorías, niveles y disciplinas, con los valores que tiene el frente. */
export function facetasDelFrente(filas, ctx) {
    const valores = { cat: new Set(), niv: new Set(), mod: new Set() };
    for (const f of filas) {
        if (ctx.claveCategoria) { const v = ctx.valorDe(f, ctx.claveCategoria); if (v) valores.cat.add(v); }
        const n = ctx.nivelDe(f); if (n) valores.niv.add(n);
        valores.mod.add(ctx.valorDe(f, '@modelo'));
    }
    const facetas = [];
    if (ctx.claveCategoria) facetas.push({ propId: ctx.claveCategoria, tipo: 'categoria', valores: [...valores.cat] });
    if (valores.niv.size) facetas.push({ propId: '@nivel', tipo: 'nivel', valores: [...valores.niv] });
    facetas.push({ propId: '@modelo', tipo: 'modelo', valores: [...valores.mod] });
    return facetas;
}

export function filtrar(filas, condiciones, ctx) {
    if (!condiciones?.length) return filas;
    const conjuntos = condiciones.map(c => [c.propId, new Set(c.valores)]);
    return filas.filter(f => conjuntos.every(([p, s]) => s.has(ctx.valorDe(f, p))));
}

const NOMBRE_GRUPO = { nivel: 'Nivel', categoria: 'Categoría', modelo: 'Modelo' };
const propDeGrupo = (que, ctx) => (que === 'nivel' ? '@nivel' : que === 'modelo' ? '@modelo' : ctx.claveCategoria);

/** Tabla de recuento (y suma) por una o dos agrupaciones. */
function tablaPor(filas, grupos, ctx, campo) {
    const props = grupos.map(g => propDeGrupo(g, ctx)).filter(Boolean);
    const mapa = new Map();
    for (const f of filas) {
        const k = props.map(p => ctx.valorDe(f, p) ?? SIN);
        const clave = JSON.stringify(k);
        if (!mapa.has(clave)) mapa.set(clave, { valores: k, filas: [] });
        mapa.get(clave).filas.push(f);
    }
    const columnas = [...grupos.map(g => NOMBRE_GRUPO[g]), 'Elementos', ...(campo ? ['Suma'] : [])];
    const filasTabla = [...mapa.values()].sort((a, b) => b.filas.length - a.filas.length).map(g => ({
        celdas: [...g.valores, g.filas.length.toLocaleString('es-PE'), ...(campo ? [textoDeResultado(calcular(g.filas, campo, 'suma')).replace(/^Σ /, '') || '—'] : [])],
        claves: g.filas.map(inventoryRowKey),
    }));
    return { columnas, filas: filasTabla };
}

const plural = (n, uno, varios) => `${n.toLocaleString('es-PE')} ${n === 1 ? uno : varios}`;
const describir = (condiciones) => condiciones.map(c => c.valores.join(' o ')).join(' · ');

/**
 * La respuesta a una pregunta ya entendida, sobre las filas del frente. Pura: no toca el visor.
 * @returns {{texto:string, claves?:string[], tabla?:{columnas:string[], filas:{celdas:string[], claves:string[]}[]},
 *   pide?:{tipo:'parametro'|'campo', motivo:string}, aislar?:boolean, aviso?:string}}
 */
export function responder(intento, filas, ctx, { cajaDe = null } = {}) {
    if (intento.ausentes?.length) {
        return { texto: `En este frente no hay ${intento.ausentes.map(a => `«${a}»`).join(' ni ')}: ninguna categoría con ese nombre. 0 elementos.` };
    }
    // «cuántas zapatas» con una palabra que no se reconoce y nada más: contar el frente entero sería mentir.
    if (['contar', 'aislar', 'ocultar', 'sumar'].includes(intento.accion) && !intento.condiciones?.length && intento.noEntendido?.length) {
        return { texto: `No reconozco «${intento.noEntendido.join(' ')}» en este frente, así que no cuento nada. Prueba con el nombre de la categoría (como sale en Filtros), un nivel o una disciplina.` };
    }
    const de = intento.condiciones?.length ? filtrar(filas, intento.condiciones, ctx) : filas;
    const donde = intento.condiciones?.length ? ` (${describir(intento.condiciones)})` : '';
    const grupos = [intento.agruparPor, ...(intento.agruparTambien || [])].filter(Boolean);

    if (intento.accion === 'auditar') return auditar(intento, de, filas, ctx, donde, grupos, cajaDe);

    if (intento.accion === 'sumar') {
        const campo = intento.campo && !intento.campo.startsWith('@') ? intento.campo : null;
        if (!campo) return { texto: `No encontré una columna de ${intento.campo?.slice(1) || 'medida'} en este frente. Elige cuál sumar.`, pide: { tipo: 'campo', motivo: 'sumar' } };
        const r = calcular(de, campo, 'suma');
        const total = textoDeResultado(r).replace(/^Σ /, '') || 'sin dato numérico';
        const nota = r.sinDato ? ` · ${plural(r.sinDato, 'elemento', 'elementos')} sin dato` : '';
        return { texto: `${campo.split('::').pop()}${donde}: ${total} en ${plural(r.conDato, 'elemento', 'elementos')}${nota}.`,
            claves: de.map(inventoryRowKey), tabla: grupos.length ? tablaPor(de, grupos, ctx, campo) : null };
    }

    // contar / aislar / ocultar / colorear: el recuento siempre, y la tabla si se agrupa.
    const texto = intento.condiciones?.length
        ? `${plural(de.length, 'elemento', 'elementos')}${donde}.`
        : `${plural(de.length, 'elemento', 'elementos')} en el frente.`;
    return { texto, claves: de.map(inventoryRowKey), tabla: grupos.length ? tablaPor(de, grupos, ctx) : null,
        aislar: intento.accion !== 'contar' || !grupos.length };
}

function auditar(intento, de, todas, ctx, donde, grupos, cajaDe) {
    const porDefecto = grupos.length ? grupos : ['modelo', 'categoria'];
    const tipo = intento.auditoria?.tipo;
    const resultado = (malas, que, criterio) => ({
        texto: `${plural(malas.length, 'elemento', 'elementos')} ${que}${donde}, de ${de.length.toLocaleString('es-PE')}. ${criterio}`,
        claves: malas.map(inventoryRowKey), tabla: malas.length ? tablaPor(malas, porDefecto, ctx) : null, aislar: false,
    });
    if (tipo === 'vacio') {
        const p = intento.auditoria.parametro;
        if (!p) return { texto: '¿Qué parámetro reviso? Elígelo de la lista.', pide: { tipo: 'parametro', motivo: 'vacio' } };
        return resultado(de.filter(f => vacio(f[p])), `con «${p.split('::').pop()}» vacío`, `Se mira la columna ${p}.`);
    }
    if (tipo === 'sinNivel') {
        if (!ctx.clavesNivel.length) return { texto: 'Este frente no tiene ninguna columna de nivel (Nivel, Nivel base, Restricción de base, Nivel de referencia…).' };
        return resultado(de.filter(f => ctx.nivelDe(f) === null), 'sin nivel', `Se miran: ${ctx.clavesNivel.map(k => k.split('::').pop()).join(', ')}.`);
    }
    if (tipo === 'sinPartida') {
        const p = intento.auditoria.parametro || ctx.clavePartida;
        if (!p) return { texto: 'No encontré la columna del código de partida. Elígela de la lista.', pide: { tipo: 'parametro', motivo: 'sinPartida' } };
        return resultado(de.filter(f => vacio(f[p])), 'sin código de partida', `Se mira la columna ${p}.`);
    }
    if (tipo === 'nivelesMal') return nivelesMalEscritos(todas, ctx);
    if (tipo === 'duplicados') {
        if (!cajaDe) return { texto: 'Para buscar duplicados hace falta el modelo cargado en el visor.' };
        return duplicados(de, ctx, cajaDe, donde);
    }
    return { texto: 'No sé hacer esa revisión todavía.' };
}

const ORD = { primer: '1', primero: '1', primera: '1', segundo: '2', segunda: '2', tercer: '3', tercero: '3', tercera: '3',
    cuarto: '4', cuarta: '4', quinto: '5', quinta: '5' };
/** Forma canónica de un nombre de nivel: «NIVEL 01», «Nivel  1» y «Primer Nivel» dan «1 nivel». */
export const canonicoDeNivel = n => palabras(n).map(p => ORD[p] ?? p).sort().join(' ');
const numerosDe = s => s.split(' ').filter(p => /^\d+$/.test(p)).join(',');

/** Niveles con el mismo nombre escrito de varias formas, o tan parecidos que suenan a error (sin confundir 1 con 2). */
export function nivelesMalEscritos(filas, ctx) {
    const usos = new Map();   // nombre exacto → { n, modelos:Set, claves:[] }
    for (const f of filas) {
        const n = ctx.nivelDe(f);
        if (n === null) continue;
        if (!usos.has(n)) usos.set(n, { n: 0, modelos: new Set(), claves: [] });
        const u = usos.get(n); u.n++; u.modelos.add(ctx.valorDe(f, '@modelo')); u.claves.push(inventoryRowKey(f));
    }
    const nombres = [...usos.keys()];
    const canon = new Map(nombres.map(n => [n, canonicoDeNivel(n)]));
    // Unión de nombres: mismo canónico, o canónicos a 1–2 letras sin cambiar los números.
    const padre = new Map(nombres.map(n => [n, n]));
    const raiz = n => (padre.get(n) === n ? n : (padre.set(n, raiz(padre.get(n))), padre.get(n)));
    for (let i = 0; i < nombres.length; i++) for (let j = i + 1; j < nombres.length; j++) {
        const a = canon.get(nombres[i]), b = canon.get(nombres[j]);
        const mismo = a === b || (numerosDe(a) === numerosDe(b) && Math.max(a.length, b.length) >= 5 && distancia(a, b, 2) <= (a.length >= 9 ? 2 : 1));
        if (mismo) padre.set(raiz(nombres[i]), raiz(nombres[j]));
    }
    const grupos = new Map();
    for (const n of nombres) { const r = raiz(n); if (!grupos.has(r)) grupos.set(r, []); grupos.get(r).push(n); }
    const malos = [...grupos.values()].filter(g => g.length > 1);
    if (!malos.length) return { texto: `Ningún nivel escrito de dos formas: ${plural(nombres.length, 'nombre de nivel', 'nombres de nivel')}, todos distintos.` };
    const filasTabla = [];
    for (const g of malos) for (const n of g.sort((a, b) => usos.get(b).n - usos.get(a).n)) {
        const u = usos.get(n);
        filasTabla.push({ celdas: [g[0] === n ? '●' : '', `«${n}»`, u.n.toLocaleString('es-PE'), [...u.modelos].join(', ')], claves: u.claves });
    }
    return { texto: `${plural(malos.length, 'nivel escrito', 'niveles escritos')} de varias formas. El primero de cada grupo es el más usado.`,
        tabla: { columnas: ['', 'Nombre', 'Elementos', 'Modelos'], filas: filasTabla }, aislar: false };
}

/** Elementos del mismo modelo y categoría con la misma caja (redondeada a 1 mm): uno encima de otro. */
export function duplicados(filas, ctx, cajaDe, donde = '') {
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
    return { texto: `${plural(repetidos.length, 'sitio', 'sitios')} con elementos duplicados${donde}: ${plural(malas.length, 'elemento', 'elementos')}, ${sobran.toLocaleString('es-PE')} de más.${nota} Duplicado = mismo modelo, misma categoría y misma caja al milímetro.`,
        claves: malas.map(inventoryRowKey), tabla: malas.length ? tablaPor(malas, ['modelo', 'categoria'], ctx) : null, aislar: false };
}

export { formatearNumero };
