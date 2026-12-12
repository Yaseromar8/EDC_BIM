// PREGUNTAR · COMPROBACIÓN (11-dic-2026, docs/visor/93 §3). Antes de enseñar lo que escribió Claude, cada CIFRA y cada
// «no hay», «ninguno» o «todos» se busca en los resultados de las fichas. Lo que no cuadra vuelve a Claude una vez; si
// sigue igual, se enseña marcado «sin respaldo».
//
// QUÉ SE COMPRUEBA
//   cifras   el número está en un resultado, una calculadora, la pregunta o lo que hay en pantalla, con el redondeo que
//            lleve escrito («5.893 m³» vale por 5,893.2; «5.900», no). Se leen los dos formatos: 1,234.5 y 1.234,5.
//   «no hay» la frase cita [un paso] que dio cero, o dice que no existe algo que de verdad no está en el frente. Y el
//            ALCANCE: si la ficha solo miró las estructuras, la frase tiene que decirlo (la prueba del 11-dic: «ningún
//            nivel mal escrito», mirado disciplina por disciplina, cuando en el frente había dos).
//   «todos»  la frase cita [un paso] que lo cuenta.
//
// QUÉ NO: números dentro de un nombre (ST-101010, «Nivel 2», F'C=280), numeración de listas y números de pasos.
// Es una comprobación de respaldo, no de sentido: dice que el número salió de una ficha, no que sea la ficha correcta.

import { entender } from './entender.js';
import { buscarColumnas } from './herramienta.js';
import { normalizar } from './texto.js';

// Delante de un número que es parte de un nombre, no una cantidad.
const ANTES_DE_NOMBRE = /(?:nivel(?:es)?|piso|pisos|s[oó]tano|eje|tipo|modelo|paso|vuelta|sector|bloque|tramo|paquete|etapa|fase|zona|opci[oó]n|punto|p[aá]gina|norma|art[ií]culo|f'?c|fy|grado|ø|#|n\.?º|nro\.?)\s*[=:]?\s*(?:\d+\s*(?:,|y|o|e|al?)\s*)*$/i;
const NUMERO = /\d{1,3}(?:[.,\u00a0\u202f ]\d{3})+(?:[.,]\d+)?|\d+(?:[.,]\d+)?/g;

/** Las lecturas posibles de un número escrito: «1.234» es 1234 o 1,234. → [{ valor, decimales }] */
export function lecturasDe(escrito) {
    const s = escrito.replace(/[\u00a0\u202f ]/g, '');
    const l = [];
    const poner = (t, dec) => { const v = Number(t); if (Number.isFinite(v) && !l.some(x => x.valor === v)) l.push({ valor: v, decimales: dec }); };
    const ultimo = Math.max(s.lastIndexOf('.'), s.lastIndexOf(','));
    if (ultimo < 0) { poner(s, 0); return l; }
    const entero = s.slice(0, ultimo).replace(/[.,]/g, ''), cola = s.slice(ultimo + 1);
    const varios = (s.match(/[.,]/g) || []).length > 1, mezclados = s.includes('.') && s.includes(',');
    if (cola.length === 3 && !mezclados) poner(entero + cola, 0);         // miles
    if (!varios || mezclados) poner(`${entero}.${cola}`, cola.length);     // decimales
    return l;
}

/** Todos los números de los resultados: cifras, notas, tablas enteras, calculadora, pregunta y pantalla. */
function numerosConocidos(fuentes) {
    const s = new Set();
    for (const t of fuentes) {
        if (typeof t === 'number') { s.add(t); continue; }
        for (const m of String(t ?? '').matchAll(NUMERO)) for (const { valor } of lecturasDe(m[0])) s.add(valor);
    }
    return [...s];
}
const casa = (leido, conocidos) => {
    const media = 0.5 * 10 ** -leido.decimales + 1e-9;
    return conocidos.some(c => c === leido.valor || Math.abs(Math.abs(c) - leido.valor) <= (Number.isInteger(c) && leido.decimales === 0 ? 1e-9 : media));
};

/** Los números del texto que son cantidades: [{ escrito, inicio, fin }]. */
export function cantidadesDe(texto) {
    const l = [];
    for (const m of texto.matchAll(NUMERO)) {
        const inicio = m.index, fin = inicio + m[0].length;
        const antes = texto.slice(Math.max(0, inicio - 60), inicio), despues = texto.slice(fin, fin + 12);
        if (/[\p{L}_]$/u.test(antes) || /[\p{L}\d][-/·×x]$/u.test(antes) || /^[\p{L}_]/u.test(despues.replace(/^(m|m2|m3|kg|cm|mm|t|km)\b/, '')) || /^-[\p{L}\d]/u.test(despues)) continue;   // ST-101010, C1, 15x30
        if (/^\.?[ºª°]/.test(despues) || ANTES_DE_NOMBRE.test(antes)) continue;                                                        // 2.º, Nivel 2
        if (/(^|\n)\s*$/.test(antes) && /^\s?[.)]\s/.test(despues)) continue;                                                        // «1. », «2) »
        const abre = texto.lastIndexOf('[', inicio), cierra = texto.lastIndexOf(']', inicio);
        if (abre > cierra && /^[^[\n]*\]/.test(texto.slice(fin))) continue;                                                          // [paso_2]
        const c = texto.lastIndexOf('«', inicio), d = texto.lastIndexOf('»', inicio);
        if (c > d && texto.indexOf('»', fin) > 0 && !texto.slice(c, inicio).includes('\n')) continue;                               // «Nivel 1», un nombre
        l.push({ escrito: m[0], inicio, fin });
    }
    return l;
}

// ── «No hay», «ninguno», «todos» ──────────────────────────────────────────────────────────────────────────────────
const NIEGA = /\b(no hay|no existen?|no exist[ií]a[n]?|no encontr[eé]|no aparecen?|ning[uú]n[oa]?s?|cero)\b/i;
const TODOS = /\btod[oa]s? (?:(?:los|las|ellos|ellas)\b)?[^.;\n]{0,60}?\b(tienen?|est[aá]n?|son|llevan?|cumplen?|coinciden?)\b|\b(tienen?|est[aá]n?|son|llevan?|cumplen?)\b[^.;\n]{0,40}\btod[oa]s\b/i;
// No hablan del modelo: de lo que se puede hacer, o un giro.
const NO_ES_AFIRMACION = /\bno hay (?:forma|manera|modo|c[oó]mo|que|problema|ficha|consulta|herramienta|dato para|con qu[eé])\b|\bsin ning[uú]n problema\b|\bde ning[uú]n modo\b/i;

/** El texto en frases, con su sitio: [{ texto, inicio }]. Un punto dentro de un número no corta. */
function frasesDe(texto) {
    const l = [];
    let a = 0;
    for (const m of texto.matchAll(/[.;!?](?=\s|$)|\n+/g)) { const b = m.index + m[0].length; if (texto.slice(a, b).trim()) l.push({ texto: texto.slice(a, b), inicio: a }); a = b; }
    if (texto.slice(a).trim()) l.push({ texto: texto.slice(a), inicio: a });
    // «… mal escrito. [st_niveles]»: la cita suelta es de la frase anterior.
    return l.reduce((r, f) => { if (r.length && /^\s*(\[[a-z0-9_, ]+\]\s*)+[.;]?\s*$/.test(f.texto)) r[r.length - 1].texto += f.texto; else r.push(f); return r; }, []);
}
const citasDe = t => [...t.matchAll(/\[([a-z0-9_]+(?:\s*,\s*[a-z0-9_]+)*)\]/g)].flatMap(m => m[1].split(/\s*,\s*/));

/** ¿Dice el texto el recorte de la ficha? De cada filtro del paso, la frase (o la pregunta) tiene que nombrar algo. */
function alcanceQueFalta(paso, textos, vocab) {
    const pedidos = (paso.filtros || []).filter(f => ['nivel', 'modelo', 'categoria'].includes(f.tipo) && f.valores?.length);
    if (!pedidos.length || !vocab) return [];
    const dichos = textos.flatMap(t => entender(t, vocab).filtros || []);
    const junto = ` ${normalizar(textos.join(' '))} `;
    return pedidos.filter(f => !dichos.some(d => d.tipo === f.tipo && d.valores?.some(v => f.valores.includes(v)))
        && !f.valores.some(v => junto.includes(` ${normalizar(v)} `))).map(f => f.valores.slice(0, 3).join(', ') + (f.valores.length > 3 ? '…' : ''));
}

/** «No existe la categoría «encofrados»»: ¿de verdad no está en el frente? null: la frase no nombra nada comprobable. */
function existeEnElFrente(frase, { vocab, ctx }) {
    const nombres = [...frase.matchAll(/[«"“]([^»"”]{2,60})[»"”]/g)].map(m => m[1]);
    if (!/\bno existen?\b|\bno hay (?:ning[uú]n[oa]? |una? |la |el |esa )?(?:categor|columna|par[aá]metro|nivel|disciplina|familia|tipo)|\bning[uú]na? (?:categor|columna|par[aá]metro|disciplina)/i.test(frase)) return null;
    const m = /\b(?:categor[ií]as?|columnas?|par[aá]metros?|disciplinas?)\s+(?:de\s+|llamad[oa]s?\s+)?([\p{L}][\p{L} ]{2,40})/iu.exec(frase);
    if (!nombres.length && m) nombres.push(m[1].split(/\s+(?:en|ni|y|o|con|para|del?|entre)\s+/i)[0]);
    if (!nombres.length || !vocab) return null;
    const esta = n => {
        const q = normalizar(n);
        if ([...vocab.categorias, ...vocab.disciplinas, ...(vocab.niveles?.nombres || []).map(x => x.nombre)].some(x => normalizar(x) === q)) return true;
        return buscarColumnas(n, ctx?.claves || []).total > 0;
    };
    return nombres.some(esta);
}

/** Los números que tienen respaldo: los de los pasos que fueron bien, la pregunta y `otros`. */
export const valoresConocidos = ({ pasos = [], otros = [], pregunta = '' }) => numerosConocidos([
    ...pasos.filter(p => p.ok).flatMap(p => [p.cifra, p.entendi, ...(p.notas || []), p.elementos, p.valor, ...(p.tablaEntera || p.tabla?.filas || []).flat(), p.tabla?.filasTotales]),
    pregunta, ...otros,
].filter(x => x !== undefined && x !== null));

/**
 * Comprueba un texto. `p`:
 *   pasos       los resultados de ejecutarPasos de todas las vueltas: [{ nombre, ok, cifra, notas, elementos, valor, filtros, tablaEntera? }]
 *   otros       más textos con cifras que valen: la pregunta, lo que hay en pantalla, el resumen del frente
 *   pregunta, vocab, ctx, lectura
 * → { ok, marcas: [{ inicio, fin, escrito, tipo: 'cifra'|'negacion'|'todos', motivo }] }
 */
export function comprobar(texto, { pasos = [], otros = [], pregunta = '', vocab = null, ctx = null, lectura = null } = {}) {
    const bien = pasos.filter(p => p.ok);
    const conocidos = valoresConocidos({ pasos, otros, pregunta });
    const marcas = [];
    for (const c of cantidadesDe(texto)) {
        if (!lecturasDe(c.escrito).some(x => casa(x, conocidos))) marcas.push({ ...c, tipo: 'cifra', motivo: `«${c.escrito}» no sale de ninguna consulta.` });
    }
    const porNombre = new Map();
    for (const p of pasos) { if (!porNombre.has(p.nombre)) porNombre.set(p.nombre, []); porNombre.get(p.nombre).push(p); }
    for (const f of frasesDe(texto)) {
        const niega = NIEGA.exec(f.texto), todos = !niega && TODOS.exec(f.texto);
        if ((!niega && !todos) || NO_ES_AFIRMACION.test(f.texto)) continue;
        const m = niega || todos;
        const marcar = motivo => marcas.push({ inicio: f.inicio + m.index, fin: f.inicio + m.index + m[0].length, escrito: m[0], tipo: niega ? 'negacion' : 'todos', motivo });
        // Lo que hay en pantalla se comprueba con el visor.
        if (niega && lectura && /\b(seleccionad|aislad|ocult|pintad|corte)/i.test(f.texto)) {
            const hay = (/seleccionad/i.test(f.texto) && lectura.seleccion?.claves.length) || (/aislad/i.test(f.texto) && lectura.aislado) || (/ocult/i.test(f.texto) && lectura.oculto)
                || (/pintad/i.test(f.texto) && lectura.pintado?.length) || (/corte/i.test(f.texto) && (lectura.corte || lectura.cortesAjenos));
            if (hay) marcar(`«${f.texto.trim()}»: en el visor sí hay.`);
            continue;
        }
        const citados = citasDe(f.texto).flatMap(n => porNombre.get(n) || []);
        const textos = [f.texto, pregunta];
        if (niega) {
            const ceros = (citados.length ? citados : bien).filter(p => (p.ok && p.valor === 0) || (!p.ok && citados.includes(p) && /no hay|no est[aá]|no existe/i.test((p.motivos || []).join(' '))));
            const conAlcance = ceros.map(p => ({ p, falta: alcanceQueFalta(p, textos, vocab) }));
            if (conAlcance.some(x => !x.falta.length)) continue;
            const existe = citados.some(p => p.ok && p.valor) ? null : existeEnElFrente(f.texto, { vocab, ctx });
            if (existe === false) continue;
            if (conAlcance.length) marcar(`«${m[0]}»: solo se miró en ${conAlcance[0].falta.join(' y ')} [${conAlcance[0].p.nombre}], no en todo el frente.`);
            else if (citados.length) marcar(`«${m[0]}»: ${citados.map(p => `[${p.nombre}] dio ${p.cifra ?? 'un error'}`).slice(0, 2).join('; ')}.`);
            else marcar(`«${m[0]}» no sale de ninguna consulta que dé cero.`);
        } else if (!citados.some(p => p.ok)) marcar(`«${m[0]}» no cita ninguna consulta.`);
    }
    marcas.sort((a, b) => a.inicio - b.inicio);
    return { ok: !marcas.length, marcas };
}

/** El texto partido para enseñarlo: [{ texto, marca? }]. */
export function textoConMarcas(texto, marcas = []) {
    const l = [];
    let a = 0;
    for (const m of marcas) {
        if (m.inicio < a) continue;
        if (m.inicio > a) l.push({ texto: texto.slice(a, m.inicio) });
        l.push({ texto: texto.slice(m.inicio, m.fin), marca: m });
        a = m.fin;
    }
    if (a < texto.length) l.push({ texto: texto.slice(a) });
    return l;
}
