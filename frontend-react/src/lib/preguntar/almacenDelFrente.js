// PREGUNTAR · lo que se guarda POR FRENTE (10-dic-2026, docs/visor/91): el estándar de parámetros, los sinónimos de
// obra, las frases que acabaron en «no entendí» y las aprendidas («frase → ficha»).
//
// Hoy vive en ESTE NAVEGADOR (localStorage), como los sinónimos desde el 8-dic. Compartirlo con el equipo pide guardarlo
// en el servidor (migración aditiva, doc 91 §4): decisión del dueño. Todo pasa por aquí para que ese cambio toque un
// solo fichero. Las claves de los sinónimos son las de siempre: lo guardado antes sigue valiendo.

import { normalizar } from './texto.js';

const TIPOS = ['sinonimos', 'estandar', 'noEntendidas', 'aprendidas'];
const MAX_NO_ENTENDIDAS = 200;
const VACIO = { sinonimos: () => ({}), estandar: () => null, noEntendidas: () => [], aprendidas: () => ({}) };

export const claveDelAlmacen = (tipo, frente) => `alephia.preguntar.${tipo}.${frente || 'general'}`;
const almacenPorDefecto = () => (typeof localStorage === 'undefined' ? null : localStorage);

/** Lo guardado de un tipo para un frente (o su vacío). `almacen`: un localStorage (las pruebas pasan uno de mentira). */
export function leer(tipo, frente, almacen = almacenPorDefecto()) {
    if (!TIPOS.includes(tipo)) throw new Error(`Tipo desconocido: ${tipo}`);
    try {
        const t = almacen?.getItem(claveDelAlmacen(tipo, frente));
        return t ? JSON.parse(t) ?? VACIO[tipo]() : VACIO[tipo]();
    } catch { return VACIO[tipo](); }
}
/** Guarda; `false` si el navegador no deja (sin espacio, modo privado): entonces vale solo para esta sesión. */
export function guardar(tipo, frente, valor, almacen = almacenPorDefecto()) {
    if (!TIPOS.includes(tipo)) throw new Error(`Tipo desconocido: ${tipo}`);
    try {
        if (valor === null || valor === undefined) almacen?.removeItem(claveDelAlmacen(tipo, frente));
        else almacen?.setItem(claveDelAlmacen(tipo, frente), JSON.stringify(valor));
        return !!almacen;
    } catch { return false; }
}

// ── Frases no entendidas (Parte 3) ────────────────────────────────────────────────────────────────────────────────
/** Anota una frase que acabó en «no entendí»: una vez por frase (sin mayúsculas ni tildes), con cuántas veces y cuándo. */
export function anotarNoEntendida(lista, frase, dudas = [], ahora = new Date()) {
    const k = normalizar(frase);
    if (!k) return lista;
    const previa = lista.find(x => normalizar(x.frase) === k);
    const nueva = { frase: previa?.frase ?? frase.trim(), veces: (previa?.veces ?? 0) + 1, ultima: ahora.toISOString(),
        dudas: [...new Set([...(previa?.dudas || []), ...dudas])].slice(0, 10) };
    return [nueva, ...lista.filter(x => normalizar(x.frase) !== k)].slice(0, MAX_NO_ENTENDIDAS);
}
export const quitarNoEntendida = (lista, frase) => lista.filter(x => normalizar(x.frase) !== normalizar(frase));

// ── Frases aprendidas: «frase → ficha» (Parte 3) ──────────────────────────────────────────────────────────────────
/** La aprendida para una frase, o null. Se compara sin mayúsculas, tildes ni signos («¿Qué…?» = «que…»). */
export function aprendidaDe(aprendidas, frase) {
    return aprendidas?.[normalizar(frase)] ?? null;
}
/**
 * Enseña: la frase responde con esta ficha. `como`: la frase equivalente que se usó para enseñarla, si la hubo. `pasos`:
 * las fichas de una respuesta de Claude que el administrador aprobó (docs/visor/93 §4). Nunca la cifra: se calcula de nuevo.
 */
export function aprender(aprendidas, frase, ficha, { entendi = '', como = null, pasos = null } = {}, ahora = new Date()) {
    const k = normalizar(frase);
    if (!k || !ficha?.accion) return aprendidas;
    return { ...aprendidas, [k]: { frase: frase.trim(), ficha, entendi, ...(como ? { como } : {}), ...(pasos?.length ? { pasos } : {}), fecha: ahora.toISOString() } };
}
export function olvidar(aprendidas, frase) {
    const { [normalizar(frase)]: _fuera, ...resto } = aprendidas || {};
    return resto;
}
/** Cambia la frase que dispara una aprendida (la ficha se queda). */
export function cambiarFrase(aprendidas, frase, nueva) {
    const a = aprendidaDe(aprendidas, frase);
    if (!a || !normalizar(nueva)) return aprendidas;
    return { ...olvidar(aprendidas, frase), [normalizar(nueva)]: { ...a, frase: nueva.trim() } };
}
