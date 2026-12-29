/**
 * DESHACER Y REHACER en el lector (29-dic-2026, docs/archivos/39). Lleva los actos de esta sesión sobre un documento, no las
 * marcas: { que: 'crear' | 'borrar', id, marca } o { que: 'cambiar', id, antes, despues }, donde antes y despues son lo que se le
 * pide al servidor. Puro: quien lo usa hace el acto contrario.
 */
export function crearHistorial(tope = 50) {
  let hechos = [], deshechos = [];
  const enLasDos = (f) => { hechos = f(hechos); deshechos = f(deshechos); };
  return {
    apuntar(acto) { hechos = [...hechos, acto].slice(-tope); deshechos = []; },
    deshacer() { const a = hechos.pop() || null; if (a) deshechos.push(a); return a; },
    rehacer() { const a = deshechos.pop() || null; if (a) hechos.push(a); return a; },
    /** La marca ya tiene su número del servidor. */
    renombrar(viejo, nuevo) { enLasDos(l => l.map(a => (a.id === viejo ? { ...a, id: nuevo } : a))); },
    /** La marca ya no existe, ni puede volver. */
    olvidar(id) { enLasDos(l => l.filter(a => a.id !== id)); },
    /** El acto no llegó a hacerse, o se deshizo por otro camino. */
    quitar(acto) { enLasDos(l => l.filter(a => a !== acto)); },
    vaciar() { hechos = []; deshechos = []; },
    ultimo: () => hechos[hechos.length - 1] || null,
  };
}

// Lo que vale una propiedad que la marca no lleva escrita.
const DE_FABRICA = { grosor: 'medio', festones: 'medianos', relleno: 'ninguno', triangulo: '' };
// El servidor devuelve las claves de la figura en otro orden.
const enOrden = (v) => (Array.isArray(v) ? v.map(enOrden)
  : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map(k => [k, enOrden(v[k])])) : v);
export const mismoValor = (a, b) => JSON.stringify(enOrden(a)) === JSON.stringify(enOrden(b));

/** Qué cambió de una marca a la otra (figura, color, estilo, texto), en los dos sentidos. null = nada de eso. */
export function cambioEntre(a, b) {
  const antes = {}, despues = {};
  if (!mismoValor(a.geometry, b.geometry)) { antes.geometria = a.geometry; despues.geometria = b.geometry; }
  const x = a.style || {}, y = b.style || {};
  if (x.color && y.color && x.color !== y.color) { antes.color = x.color; despues.color = y.color; }
  for (const k of Object.keys(DE_FABRICA)) {
    const u = x[k] || DE_FABRICA[k], v = y[k] || DE_FABRICA[k];
    if (u !== v) { antes.estilo = { ...antes.estilo, [k]: u }; despues.estilo = { ...despues.estilo, [k]: v }; }
  }
  if ((a.text || '') !== (b.text || '')) { antes.texto = a.text || ''; despues.texto = b.text || ''; }
  return Object.keys(antes).length ? { antes, despues } : null;
}

/** La marca con ese cambio puesto, para verlo ya en la hoja. */
export const conCambio = (m, c) => ({ ...m,
  ...(c.geometria ? { geometry: c.geometria } : {}), ...('texto' in c ? { text: c.texto } : {}),
  style: { ...(m.style || {}), ...(c.color ? { color: c.color } : {}), ...(c.estilo || {}),
    ...(c.estilo?.relleno === 'ninguno' ? { relleno: undefined } : {}) } });

/** ¿Es mía? Lo dice el servidor, por la cuenta (docs/archivos/40). Si aún no lo dice, el nombre, como antes. */
export const esMia = (m, quien) => (m ? m.mia ?? (!!quien && m.created_by === quien) : false);

/**
 * ¿Se puede suprimir y hacer que vuelva IGUAL? El servidor la borra de verdad y al volver nace otra: sin comentarios,
 * referencias, fotos, encargo ni publicación, y un sello diría la fecha de hoy. Con algo de eso, no: se pregunta antes.
 */
export function vuelveIgual(m, quien, ahora = new Date()) {
  const s = m.style || {};
  if (!esMia(m, quien) || m.publicado || m.observacion || m.nube) return false;
  if ([s.comentarios, m.citas, s.citas, m.fotos, s.fotos].some(l => l?.length)) return false;
  return m.kind !== 'sello' || new Date(m.created_at).toDateString() === ahora.toDateString();
}
