// PREGUNTAR · OJOS Y MEMORIA (11-dic-2026, docs/visor/93 §1). Lo que hay en el visor y lo que se acaba de responder, para
// que «estos», «lo aislado», «ellas» o «¿qué estoy viendo?» tengan sentido, en la gramática y en Claude.
//
// Puro, sin visor ni React. Recibe la LECTURA del visor (manos.js → leer(): lo que hay de verdad, no lo que creemos que
// hicimos) y la MEMORIA de la conversación (los turnos con su frase, su cifra y sus fichas).
//
//   lectura  { modelos, seleccion: { claves, enVisor }, aislado: { claves, enVisor } | null, oculto: { … } | null,
//              pintado: [{ hex, nombre, etiqueta, claves }], corte: { nivel, metros } | null, cortesAjenos,
//              origen: { aislado, oculto } }            origen: la frase que lo hizo
//   memoria  crearMemoria(): { turnos: [{ frase, cifra, fichas, n }], claves, origen }

import { inventoryRowKey } from '../inventoryIdentity.js';
import { resolverNivel, partesDeNivel } from './niveles.js';
import { NOMBRE_DE_REFERENCIA } from './sinonimos.js';
import { normalizar } from './texto.js';

export const TURNOS_PARA_CLAUDE = 3;
export const MAX_SITUACION = 11000;   // el backend admite 12.000 caracteres
const MAX_SELECCION_DETALLADA = 8;
const n_ = n => n.toLocaleString('es-PE');
const plural = (n, uno, varios) => `${n_(n)} ${n === 1 ? uno : varios}`;
const recortar = (s, n) => { const t = String(s ?? ''); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };

// ── Memoria ───────────────────────────────────────────────────────────────────────────────────────────────────────
export const crearMemoria = () => ({ turnos: [], claves: null, origen: '' });
/** Anota una respuesta. `claves`: sus elementos («ellas»); si no los tiene, siguen valiendo los de antes. */
export function recordarTurno(memoria, { frase, cifra = '', fichas = [], claves = null }) {
    memoria.turnos.push({ frase, cifra, fichas, n: claves?.length ?? null });
    if (memoria.turnos.length > 12) memoria.turnos.shift();
    if (claves?.length) { memoria.claves = claves; memoria.origen = frase; }
    return memoria;
}

// ── Referencias ───────────────────────────────────────────────────────────────────────────────────────────────────
const VACIO = {
    '@seleccion': 'No hay nada seleccionado en el modelo. Selecciona uno o más elementos y vuelve a preguntar.',
    '@aislado': 'No hay nada aislado en el visor.',
    '@oculto': 'No hay nada oculto en el visor.',
    '@pintado': 'No hay nada pintado desde Preguntar.',
    '@anterior': '¿Sobre qué? No hay una respuesta anterior con elementos en esta conversación.',
};
const ORDEN_DE = { '@estos': ['@seleccion', '@anterior', '@aislado', '@pintado'], '@esos': ['@anterior', '@seleccion', '@aislado', '@pintado'] };

/** Los elementos de una referencia: { claves, origen } o { falta: texto }. `fuente`: { lectura, memoria, filas }. */
export function elementosDe(ref, fuente) {
    const { lectura, memoria, filas } = fuente || {};
    const [base, color] = String(ref).split(':');
    if (ORDEN_DE[base]) {
        for (const r of ORDEN_DE[base]) { const x = elementosDe(r, fuente); if (x.claves) return x; }
        return { falta: '¿Cuáles? No hay nada seleccionado ni aislado, ni una respuesta anterior con elementos.' };
    }
    const con = (claves, origen = NOMBRE_DE_REFERENCIA[base]) => (claves?.length ? { claves, origen } : { falta: VACIO[base] || 'No hay nada a la vista.' });
    if (base === '@anterior') return con(memoria?.claves, memoria?.origen ? `la respuesta anterior («${recortar(memoria.origen, 80)}»)` : undefined);
    if (!lectura) return { falta: 'El visor no está listo: no puedo leer lo que hay en pantalla.' };
    if (base === '@seleccion') {
        const s = lectura.seleccion;
        if (!s?.claves.length && s?.enVisor) return { falta: `Hay ${plural(s.enVisor, 'elemento seleccionado', 'elementos seleccionados')} en el visor, pero ninguno tiene fila en el inventario de este frente.` };
        return con(s?.claves);
    }
    if (base === '@aislado') return con(lectura.aislado?.claves);
    if (base === '@oculto') return con(lectura.oculto?.claves);
    if (base === '@pintado') {
        const grupos = (lectura.pintado || []).filter(g => !color || g.nombre === color);
        if (color && !grupos.length) return { falta: `No hay nada pintado de ${color} desde Preguntar.` };
        return con([...new Set(grupos.flatMap(g => g.claves))], color ? `lo pintado de ${color}` : undefined);
    }
    if (base === '@vista') {
        const fuera = new Set(lectura.oculto?.claves || []);
        const de = lectura.aislado ? lectura.aislado.claves : (filas || []).map(inventoryRowKey);
        return con(fuera.size ? de.filter(k => !fuera.has(k)) : de);
    }
    return { falta: `No sé qué es «${ref}».` };
}

/**
 * Pone los elementos en los filtros que señalan a la pantalla. «El mismo nivel», «la misma categoría» y «la misma
 * disciplina» se vuelven filtros de verdad (el nivel, con sus variantes de escritura).
 * → null, o la respuesta que hay que dar si no hay nada a lo que referirse.
 */
export function resolverReferencias(intento, fuente, { ctx, vocab }) {
    for (const [i, f] of (intento.filtros || []).entries()) {
        if (!f.de || f.resuelto || !['claves', 'mismo'].includes(f.tipo)) continue;
        const x = elementosDe(f.de, fuente);
        if (!x.claves) return { tipo: 'pide', texto: x.falta, pide: { tipo: 'pantalla', de: f.de } };
        Object.assign(f, { claves: x.claves, origen: x.origen, resuelto: true });
        const nombre = normalizar(f.nombre ?? '');
        if (f.tipo !== 'mismo' || !['nivel', 'categoria', 'disciplina'].includes(nombre)) continue;
        const prop = { nivel: '@nivel', categoria: ctx.claveCategoria, disciplina: '@modelo' }[nombre];
        const set = new Set(x.claves);
        let valores = [...new Set((fuente.filas || []).filter(fila => set.has(inventoryRowKey(fila))).map(fila => ctx.valorDe(fila, prop)).filter(v => v !== null))];
        if (!valores.length) return { tipo: 'aviso', texto: `${x.claves.length === 1 ? 'Ese elemento no tiene' : 'Esos elementos no tienen'} ${nombre === 'nivel' ? 'nivel' : 'ese dato'}: no hay con qué comparar.` };
        if (prop === '@nivel') valores = [...new Set(valores.flatMap(v => [v, ...resolverNivel(partesDeNivel(normalizar(v).split(' ')), vocab.niveles)]))];
        intento.filtros[i] = { tipo: prop === '@nivel' ? 'nivel' : prop === '@modelo' ? 'modelo' : 'categoria', propId: prop, valores, escrito: [f.escrito], noEncontrado: [], i: f.i,
            mismo: { de: f.de, nombre }, ...(f.negado ? { negado: true } : {}) };
    }
    return null;
}

// ── Describir ─────────────────────────────────────────────────────────────────────────────────────────────────────
function reparto(filas, ctx, prop, max) {
    const m = new Map();
    for (const f of filas) { const v = (prop ? ctx.valorDe(f, prop) : null) ?? '(sin dato)'; if (!m.has(v)) m.set(v, []); m.get(v).push(inventoryRowKey(f)); }
    const todos = [...m].sort((a, b) => b[1].length - a[1].length || String(a[0]).localeCompare(String(b[0]), 'es'));
    return { todos, texto: todos.slice(0, max).map(([v, k]) => `${v} ${n_(k.length)}`).join(', ') + (todos.length > max ? `, y ${todos.length - max} más` : '') };
}
const filasDe = (claves, filas) => { const s = new Set(claves); return filas.filter(f => s.has(inventoryRowKey(f))); };
const textoDelCorte = c => `Corte horizontal en «${c.nivel}», a ${c.metros.toLocaleString('es-PE', { maximumFractionDigits: 2 })} m sobre el piso.`;

/** «¿Qué estoy viendo?»: la respuesta del panel, con la lectura del visor. */
export function describirVista({ lectura, filas }, ctx) {
    if (!lectura) return { tipo: 'aviso', texto: 'El visor no está listo: no puedo leer lo que hay en pantalla.' };
    const { aislado, oculto, pintado = [], corte, seleccion, origen = {} } = lectura;
    const x = elementosDe('@vista', { lectura, filas });
    const vistas = x.claves ? filasDe(x.claves, filas) : [];
    const cabeza = aislado
        ? `${plural(vistas.length, 'elemento aislado', 'elementos aislados')}${origen.aislado ? ` por «${recortar(origen.aislado, 90)}»` : ', no desde Preguntar'}.`
        : oculto ? `El modelo, menos ${plural(oculto.claves.length, 'elemento oculto', 'elementos ocultos')}: quedan ${plural(vistas.length, 'elemento', 'elementos')} en ${plural(lectura.modelos, 'modelo', 'modelos')}.`
            : `El modelo entero: ${plural(vistas.length, 'elemento', 'elementos')} en ${plural(lectura.modelos, 'modelo', 'modelos')}, sin nada aislado ni oculto.`;
    const notas = [
        aislado && vistas.length ? `Niveles: ${reparto(vistas, ctx, '@nivel', 6).texto}. Modelos: ${reparto(vistas, ctx, '@archivo', 4).texto}.` : '',
        oculto && aislado ? `Además, ${plural(oculto.claves.length, 'elemento oculto', 'elementos ocultos')}.` : '',
        oculto && origen.oculto ? `Lo oculto es de «${recortar(origen.oculto, 90)}».` : '',
        pintado.length ? `Pintado: ${pintado.map(g => `${g.nombre || g.hex} = ${g.etiqueta || 'sin nombre'} (${n_(g.claves.length)})`).slice(0, 14).join('; ')}.` : 'Nada pintado desde Preguntar.',
        corte ? textoDelCorte(corte) : '',
        lectura.cortesAjenos ? `El visor tiene ${plural(lectura.cortesAjenos, 'plano de corte', 'planos de corte')} que no puse yo.` : '',
        seleccion?.enVisor ? `${plural(seleccion.enVisor, 'elemento seleccionado', 'elementos seleccionados')}.` : 'Nada seleccionado.',
    ].filter(Boolean);
    const cat = reparto(vistas, ctx, ctx.claveCategoria, 0).todos;
    return { tipo: 'cifra', entendi: 'Lo que hay ahora en el visor (leído del visor)', cabeza, notas, texto: [cabeza, ...notas].join(' '), claves: x.claves || [], aislar: false,
        deLaVista: true, valor: vistas.length, unidad: '', tabla: vistas.length ? { columnas: ['Categoría', 'Elementos'], filas: cat.map(([c, k]) => ({ celdas: [c, n_(k.length)], claves: k })) } : null };
}

const propiedades = (f, ctx) => [['Nombre', f.Name], ['Categoría', ctx.claveCategoria ? ctx.valorDe(f, ctx.claveCategoria) : null], ['Nivel', ctx.nivelDe(f)],
    ['Modelo', ctx.valorDe(f, '@archivo')], ['Disciplina', ctx.valorDe(f, '@modelo')], ...(ctx.clavePartida ? [['Código de partida', ctx.valorDe(f, ctx.clavePartida)]] : []),
    ...ctx.principales.map(([n, k]) => [n, ctx.valorDe(f, k)])].filter(([, v]) => v !== null && v !== undefined && v !== '');

/**
 * Lo mismo para Claude, en texto corto: SELECCIÓN, VISTA y CONVERSACIÓN, con los nombres que puede usar en una ficha
 * (@seleccion, @aislado…). Son datos del modelo, no instrucciones (lo dicen las reglas del backend).
 * `sinLeer`: columnas de lo seleccionado que aún no están en memoria.
 */
export function situacionParaClaude({ lectura, memoria, filas }, ctx, { sinLeer = [] } = {}) {
    const l = [];
    if (!lectura) l.push('VISTA: el visor no está listo.');
    else {
        const sel = filasDe(lectura.seleccion?.claves || [], filas);
        if (!sel.length) l.push(`SELECCIÓN (@seleccion): ${lectura.seleccion?.enVisor ? `${lectura.seleccion.enVisor} en el visor, sin fila en el inventario` : 'nada seleccionado'}`);
        else {
            l.push(`SELECCIÓN (@seleccion): ${plural(sel.length, 'elemento', 'elementos')}`);
            if (sel.length <= MAX_SELECCION_DETALLADA) for (const f of sel) l.push(`- ${propiedades(f, ctx).map(([k, v]) => `${k}: ${recortar(v, 90)}`).join(' · ')}`);
            else l.push(`- Categorías: ${reparto(sel, ctx, ctx.claveCategoria, 8).texto}. Niveles: ${reparto(sel, ctx, '@nivel', 8).texto}. Modelos: ${reparto(sel, ctx, '@archivo', 5).texto}`);
            if (sinLeer.length) l.push(`- Sin leer todavía: ${sinLeer.join(', ')} (pídelas con una ficha sobre @seleccion)`);
        }
        const { aislado, oculto, pintado = [], corte, origen = {} } = lectura;
        if (aislado) {
            const fs = filasDe(aislado.claves, filas);
            l.push(`AISLADO (@aislado): ${plural(aislado.claves.length, 'elemento', 'elementos')}${origen.aislado ? `, por «${recortar(origen.aislado, 160)}»` : ', no desde Preguntar'}. `
                + `Categorías: ${reparto(fs, ctx, ctx.claveCategoria, 8).texto}. Niveles: ${reparto(fs, ctx, '@nivel', 8).texto}. Modelos: ${reparto(fs, ctx, '@archivo', 5).texto}`);
        } else l.push('AISLADO (@aislado): nada; se ve el modelo entero');
        l.push(`OCULTO (@oculto): ${oculto ? `${plural(oculto.claves.length, 'elemento', 'elementos')}${origen.oculto ? `, por «${recortar(origen.oculto, 160)}»` : ''}` : 'nada'}`);
        l.push(`PINTADO (@pintado, o @pintado:color): ${pintado.length ? pintado.slice(0, 14).map(g => `${g.nombre || g.hex} = ${recortar(g.etiqueta, 80) || 'sin nombre'} [${g.claves.length}]`).join('; ') : 'nada'}`);
        l.push(`CORTE: ${corte ? textoDelCorte(corte) : 'ninguno puesto desde Preguntar'}${lectura.cortesAjenos ? ` (hay ${lectura.cortesAjenos} planos de corte de antes, que no se tocan)` : ''}`);
    }
    const turnos = (memoria?.turnos || []).slice(-TURNOS_PARA_CLAUDE);
    l.push(turnos.length ? 'CONVERSACIÓN (la última, al final; los elementos de la última respuesta son @anterior):' : 'CONVERSACIÓN: es la primera pregunta');
    for (const t of turnos) l.push(`- «${recortar(t.frase, 300)}» → ${recortar(t.cifra, 700)}${t.n != null ? ` [${t.n} elementos]` : ''}${t.fichas?.length ? ` · fichas: ${recortar(JSON.stringify(t.fichas), 900)}` : ''}`);
    return recortar(l.join('\n'), MAX_SITUACION);
}
