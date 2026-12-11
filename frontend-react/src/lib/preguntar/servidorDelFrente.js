// PREGUNTAR · lo del frente, COMPARTIDO con el equipo (10-dic-2026, docs/visor/91 §4, migración 55).
//
// El estándar, los sinónimos y las frases aprendidas se guardan en el servidor (con versiones) cuando la base tiene la
// migración 55; las frases no entendidas se anotan allí también. Si el servidor no puede (falta la 55, backend anterior
// sin la ruta, vista compartida sin sesión), Preguntar sigue en ESTE NAVEGADOR como antes (almacenDelFrente.js), y lo
// dice. Sin React ni red: `pedir(metodo, ruta, cuerpo)` → { ok, status, json } lo pone quien lo usa.

import { normalizar } from './texto.js';

export const RUTA = '/api/preguntar/frente';
export const RUTA_NO_ENTENDIDA = '/api/preguntar/no-entendida';
export const TIPOS_DEL_EQUIPO = ['estandar', 'sinonimos', 'aprendidas'];
const VACIO = { estandar: null, sinonimos: {}, aprendidas: {} };

export const AVISOS = {
    equipo: 'Se guarda para todo el equipo del frente, con versiones.',
    soloLectura: 'Se guarda para todo el equipo del frente; solo el administrador de la obra lo cambia.',
    sinMigracion: 'Se guarda solo en este navegador: el servidor aún no tiene la migración 55.',
    antiguo: 'Se guarda solo en este navegador: este servidor aún no guarda lo de Preguntar.',
    compartida: 'En una vista compartida, Preguntar guarda solo en este navegador.',
    sinRed: 'Se guarda solo en este navegador: no se pudo leer del servidor.',
};

function avisoSinServidor(r) {
    const code = r?.json?.code;
    if (code === 'MIGRATION_MISSING') return AVISOS.sinMigracion;
    if (code === 'NO_DISPONIBLE') return AVISOS.compartida;
    if (r?.status === 404) return AVISOS.antiguo;
    return null;
}

async function intentar(pedir, metodo, ruta, cuerpo) {
    try { return await pedir(metodo, ruta, cuerpo); } catch (e) { return { ok: false, status: 0, json: { error: e?.message || String(e) } }; }
}

/**
 * Lo del frente en el servidor.
 * { modo: 'equipo', datos: {estandar, sinonimos, aprendidas, noEntendidas}, puedeEditar, versiones, aviso }
 * o { modo: 'navegador', aviso } si el servidor no lo guarda (y entonces se usa lo de este navegador).
 */
export async function leerDelEquipo(pedir, frente) {
    if (!frente) return { modo: 'navegador', aviso: '' };
    const r = await intentar(pedir, 'GET', `${RUTA}?project=${encodeURIComponent(frente)}`);
    if (!r.ok) return { modo: 'navegador', aviso: avisoSinServidor(r) || AVISOS.sinRed, error: r.json?.error || '' };
    if (!r.json?.servidor) return { modo: 'navegador', aviso: AVISOS.sinMigracion };
    const datos = {};
    for (const t of TIPOS_DEL_EQUIPO) datos[t] = r.json.vigentes?.[t]?.contenido ?? VACIO[t];
    datos.noEntendidas = Array.isArray(r.json.no_entendidas) ? r.json.no_entendidas : [];
    const puedeEditar = !!r.json.puede_editar;
    return { modo: 'equipo', datos, puedeEditar, versiones: r.json.versiones || {}, aviso: puedeEditar ? AVISOS.equipo : AVISOS.soloLectura };
}

/** Guarda un tipo como versión nueva del frente. `valor` null = quitarlo. → { ok, version, sinCambios } o { ok: false, error, code }. */
export async function guardarEnEquipo(pedir, frente, tipo, valor) {
    if (!TIPOS_DEL_EQUIPO.includes(tipo)) throw new Error(`Tipo desconocido: ${tipo}`);
    const vacio = valor === null || valor === undefined || (tipo !== 'estandar' && !Object.keys(valor).length);
    const r = await intentar(pedir, 'POST', RUTA, { project: frente, accion: 'guardar', tipo, contenido: vacio ? null : valor });
    if (!r.ok) return { ok: false, error: r.json?.error || 'No se pudo guardar en el servidor.', code: r.json?.code };
    return { ok: true, version: r.json.version ?? null, sinCambios: !!r.json.sin_cambios };
}

export async function restaurarEnEquipo(pedir, frente, tipo, version) {
    const r = await intentar(pedir, 'POST', RUTA, { project: frente, accion: 'restaurar', tipo, version });
    if (!r.ok) return { ok: false, error: r.json?.error || 'No se pudo restaurar.', code: r.json?.code };
    return { ok: true, version: r.json.version ?? null };
}

export async function anotarEnEquipo(pedir, frente, frase, dudas = []) {
    const r = await intentar(pedir, 'POST', RUTA_NO_ENTENDIDA, { project: frente, accion: 'anotar', clave: normalizar(frase), frase: String(frase).trim(), dudas });
    return { ok: !!r.ok, error: r.ok ? '' : (r.json?.error || 'No se pudo anotar la frase.') };
}

export async function quitarDelEquipo(pedir, frente, frase) {
    const r = await intentar(pedir, 'POST', RUTA_NO_ENTENDIDA, { project: frente, accion: 'quitar', clave: normalizar(frase) });
    return { ok: !!r.ok, error: r.ok ? '' : (r.json?.error || 'No se pudo quitar la frase.') };
}

/** Las frases que estaban en `antes` y ya no están en `despues` (lo que hay que quitar del servidor). */
export function frasesQuitadas(antes, despues) {
    const quedan = new Set((despues || []).map(x => normalizar(x.frase)));
    return (antes || []).filter(x => !quedan.has(normalizar(x.frase))).map(x => x.frase);
}

/** Lo que hay en este navegador y el equipo aún no tiene: se ofrece subirlo la primera vez. */
export function pendientesDeSubir(local, equipo) {
    const lleno = (t, v) => (t === 'estandar' ? !!v?.reglas?.length : !!v && Object.keys(v).length > 0);
    return TIPOS_DEL_EQUIPO.filter(t => lleno(t, local?.[t]) && !lleno(t, equipo?.[t]));
}
