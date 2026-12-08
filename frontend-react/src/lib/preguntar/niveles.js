// PREGUNTAR · niveles (v2, 8-dic-2026, docs/visor/86 §8). Una sola regla para reconocer un nivel, usada al filtrar
// («nivel 1») y al revisar («niveles mal escritos»): así lo que se nombra incluye siempre sus variantes mal escritas.
//
// Un nombre de nivel se parte en NÚMEROS y PALABRAS PROPIAS. Las palabras genéricas («nivel», «piso», «planta»,
// «level», «n», y sus errores como «nivle») se quitan; los ordinales pasan a número («primer» → 1, «3er» → 3).
//   «Nivel 1», «NIVEL 01», «Primer Nivel», «Nivle 1», «N1»  →  números [1], palabras []
//   «Nivel Sótano», «Nivel Sotano»                          →  números [],  palabras [sotano]
//   «Sótano 1»                                              →  números [1], palabras [sotano]   (no es «nivel 1»)
// Dos nombres son EL MISMO NIVEL escrito de otra forma si tienen los mismos números y sus palabras son iguales o
// están a una letra (dos si son largas). Nunca se junta el 1 con el 2.

import { palabras, parecida, distancia } from './texto.js';
import { GENERICOS_DE_NIVEL, ORDINALES } from './sinonimos.js';

const CORTOS = new Set(['n', 'nv', 'lvl', 'lv']);
/** ¿Es una palabra genérica de nivel, aunque esté mal escrita («nivle»)? Las cortas, solo exactas. */
export const esGenericoDeNivel = p => CORTOS.has(p) || GENERICOS_DE_NIVEL.some(g => !CORTOS.has(g) && parecida(p, g) !== null);
/** Número de un token: «3», «3er», «1ro», «tercer», «primero». null si no lo es. */
export function numeroDe(p) {
    if (/^\d+$/.test(p)) return Number(p);
    const m = /^(\d+)(?:er|ro|ra|do|da|to|ta|vo|va|no|na|mo|ma)$/.exec(p);
    if (m) return Number(m[1]);
    return ORDINALES[p] ?? null;
}
/** «n2», «nv3», «nivel3», «l1» → ['n', '2']. */
const separar = p => { const m = /^(n|nv|lvl|lv|nivel|piso|level)(\d+)$/.exec(p); return m ? [m[1], m[2]] : [p]; };

/** Las partes de un nombre (o de lo que se escribió): { numeros: number[], palabras: string[], generico: boolean }. */
export function partesDeNivel(texto) {
    const ps = (Array.isArray(texto) ? texto : palabras(texto)).flatMap(separar);
    const numeros = [], propias = [];
    let generico = false;
    for (const p of ps) {
        const n = numeroDe(p);
        if (n !== null) { numeros.push(n); continue; }
        if (esGenericoDeNivel(p)) { generico = true; continue; }
        propias.push(p);
    }
    return { numeros: numeros.sort((a, b) => a - b), palabras: propias.sort(), generico };
}
const claveDeNumeros = x => x.numeros.join(',');
const textoDePalabras = x => x.palabras.join(' ');

/** ¿Son las mismas palabras propias (con un error de tipeo, o dos si son largas)? */
function mismasPalabras(a, b) {
    const ta = textoDePalabras(a), tb = textoDePalabras(b);
    if (ta === tb) return true;
    if (a.palabras.length === b.palabras.length && a.palabras.every((p, i) => parecida(p, b.palabras[i]) !== null)) return true;
    const largo = Math.max(ta.length, tb.length);
    return largo >= 4 && distancia(ta, tb, 2) <= (largo >= 8 ? 2 : 1);
}

/** Los nombres de nivel agrupados: cada grupo es un mismo nivel escrito de una o varias formas. [[nombre, …], …] */
export function gruposDeNiveles(nombres) {
    const lista = [...new Set(nombres)];
    const partes = new Map(lista.map(n => [n, partesDeNivel(n)]));
    const padre = new Map(lista.map(n => [n, n]));
    const raiz = n => (padre.get(n) === n ? n : (padre.set(n, raiz(padre.get(n))), padre.get(n)));
    for (let i = 0; i < lista.length; i++) for (let j = i + 1; j < lista.length; j++) {
        const a = partes.get(lista[i]), b = partes.get(lista[j]);
        if (claveDeNumeros(a) !== claveDeNumeros(b)) continue;
        if (!a.numeros.length && !a.palabras.length) continue;
        if (mismasPalabras(a, b)) padre.set(raiz(lista[i]), raiz(lista[j]));
    }
    const grupos = new Map();
    for (const n of lista) { const r = raiz(n); if (!grupos.has(r)) grupos.set(r, []); grupos.get(r).push(n); }
    return [...grupos.values()];
}

/** Índice para resolver lo que se escribe: cada nombre con sus partes y su grupo. */
export function indiceDeNiveles(nombres) {
    const grupos = gruposDeNiveles(nombres);
    const grupoDe = new Map();
    for (const g of grupos) for (const n of g) grupoDe.set(n, g);
    return { nombres: [...grupoDe.keys()].map(n => ({ nombre: n, partes: partesDeNivel(n) })), grupoDe };
}

/**
 * Los nombres de nivel que corresponden a lo escrito (partes de `partesDeNivel`), con TODAS sus variantes: «nivel 1»
 * da «Nivel 1», «Primer Nivel» y «Nivle 1» si existen. [] si ninguno.
 */
export function resolverNivel(escrito, indice) {
    if (!escrito.numeros.length && !escrito.palabras.length) return [];
    const semillas = indice.nombres.filter(({ partes }) => claveDeNumeros(partes) === claveDeNumeros(escrito)
        && (escrito.palabras.length ? mismasPalabras(partes, escrito) : !partes.palabras.length));
    const valores = new Set();
    for (const s of semillas) for (const n of indice.grupoDe.get(s.nombre)) valores.add(n);
    return [...valores];
}
