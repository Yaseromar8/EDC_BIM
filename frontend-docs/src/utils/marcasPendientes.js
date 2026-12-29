/**
 * LAS MARCAS QUE AÚN NO ESTÁN EN EL SERVIDOR (29-dic-2026, docs/archivos/39). Cada marca se apunta en este equipo ANTES de
 * enviarla y se tacha cuando el servidor la confirma: ni un corte de red ni cerrar la pestaña se la llevan.
 *
 * Cada una: { id: 'tmp_…', quien (nombre), cuenta, marca (como se pinta), cuerpo (lo que se envía), enviando (desde cuándo) | fallo | motivo }.
 *   fallo    no llegó o el servidor no pudo: se reintenta sola.
 *   motivo   el servidor dijo que no y por qué: solo si se pide.
 *   cancelada  se deshizo: no se ve, y si había llegado se borra.
 */
import { esMia, mismoValor } from './historialDeMarcas.js';

const CLAVE = 'alephia.marcas.sinGuardar.v1';
const TOPE = 300;
const EN_CAMINO = 60000;          // más de esto «enviando» es una pestaña que se cerró a medias
let memoria = null;               // solo si el navegador no deja guardar

const todas = () => {
  if (memoria) return memoria;
  try { const l = JSON.parse(localStorage.getItem(CLAVE) || '[]'); return Array.isArray(l) ? l : []; } catch { return []; }
};
const guardar = (lista) => {
  if (!memoria) { try { localStorage.setItem(CLAVE, JSON.stringify(lista)); return; } catch { /* lleno o prohibido */ } }
  memoria = lista;
};

let cuenta = 0;
export const idProvisional = () => `tmp_${Date.now()}_${cuenta += 1}`;
/** Las de esta persona: en un equipo compartido no se envían las de otra con su sesión. */
export const pendientesDe = (quien, cuenta) => todas().filter(p => p.quien === quien && String(p.cuenta ?? cuenta) === String(cuenta));
export const pendiente = (id) => todas().find(p => p.id === id) || null;
export const apuntarPendiente = (p) => guardar([...todas(), p].slice(-TOPE));
export const tacharPendiente = (id) => guardar(todas().filter(p => p.id !== id));
export const cambiarPendiente = (id, cambio) => guardar(todas().map(p => (p.id === id ? { ...p, ...cambio } : p)));
export const esClaveDePendientes = (clave) => clave === CLAVE || clave === null;

/** ¿Le toca reintentarse? Una rechazada, solo a mano; una que está viajando, no. */
export const leToca = (p, ahora, aMano = false) => (p.enviando && ahora - p.enviando < EN_CAMINO ? false : !p.motivo || aMano);

/** ¿Puede arreglarse solo? La red, la sesión caducada y los tropiezos del servidor, sí; un «no» razonado, no. */
export const seReintenta = (estado) => !estado || estado === 401 || estado === 408 || estado === 429 || estado >= 500;

/** La misma marca, si ya llegó aunque su respuesta se perdiera: reenviarla la duplicaría. */
export const yaEsta = (lista, p) => (lista || []).find(m => esMia(m, p.quien) && m.kind === p.cuerpo.kind && m.page === p.cuerpo.page
  && (m.text || null) === (p.cuerpo.text || null) && mismoValor(m.geometry, p.cuerpo.geometry)) || null;
