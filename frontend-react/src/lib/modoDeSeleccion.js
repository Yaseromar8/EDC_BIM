/**
 * MODO DE SELECCIÓN SEGÚN EL FORMATO DEL FRENTE (29-nov-2026, docs/rendimiento/11).
 *
 * En un modelo de Navisworks (NWC/NWD) cada elemento de Revit es un «objeto compuesto» con su pieza de geometría
 * debajo. Al hacer clic, el visor seleccionaba la PIEZA («Sólido», 12 propiedades) y no el ELEMENTO (Tuberías, ~200
 * propiedades). Navisworks resuelve la selección al objeto; el visor de Autodesk también sabe hacerlo con su modo de
 * selección.
 *
 * Medido por el dueño en producción, haciendo clic en la misma pieza con cada modo:
 *
 *                     NWC (PL de Sechura)                         Revit (tubería de un frente)
 *   0 LEAF_OBJECT     Sólido · 12 propiedades                     Tipos de tubería [2528040] · 140 propiedades
 *   2 LAST_OBJECT     Elemento · 207 propiedades · Tuberías       la MISMA pieza que con 0
 *   1 FIRST_OBJECT    Elemento                                    «Model» entero · 4.861 propiedades  ← descartado
 *
 * Por prudencia el modo 2 se activa SOLO en frentes con algún NWC/NWD. Un frente solo de Revit queda en 0, igual que
 * siempre. Y se fija en cada carga de modelo: el visor GUARDA el modo en el navegador (al dueño le quedó un 1 de una
 * prueba), así que no se puede dar por bueno el que haya.
 *
 * Sin React. La prueba es pruebas/modoDeSeleccion.prueba.mjs.
 */

export const MODO_PIEZA = 0;      // Autodesk.Viewing.SelectionMode.LEAF_OBJECT
export const MODO_ELEMENTO = 2;   // Autodesk.Viewing.SelectionMode.LAST_OBJECT

export function esModeloDeNavisworks(nombre) {
    return /\.(nwc|nwd)$/i.test(String(nombre || '').trim());
}

/** El nombre del archivo de un modelo cargado (el que da el visor: «…PL-100010.nwc»). */
export function nombreDeModelo(modelo) {
    try {
        const nodo = modelo?.getDocumentNode?.();
        const nombre = nodo?.getModelName?.() || nodo?.name?.() || '';
        if (nombre) return String(nombre);
    } catch { /* sin nodo de documento */ }
    return '';
}

export function modoParaModelos(nombres) {
    return (nombres || []).some(esModeloDeNavisworks) ? MODO_ELEMENTO : MODO_PIEZA;
}

/** Fija el modo del visor según los modelos que tiene cargados. Devuelve el modo puesto, o null si no hizo nada. */
export function ajustarModoDeSeleccion(viewer) {
    const modelos = viewer?.getAllModels?.() || [];
    if (!modelos.length) return null;
    const modo = modoParaModelos(modelos.map(nombreDeModelo));
    let actual;
    try { actual = viewer.prefs?.get?.('selectionMode'); } catch { actual = undefined; }
    if (actual !== modo) {
        try { viewer.prefs?.set?.('selectionMode', modo); } catch { /* preferencia no disponible */ }
    }
    // El selector se fija siempre: es barato y no depende de que la preferencia ya dijera lo mismo.
    try { viewer.impl?.selector?.setSelectionMode?.(modo); } catch { /* visor a medio montar */ }
    return modo;
}

/** Escucha «modelo cargado» (Viewer.jsx lo emite por cada modelo del frente) y ajusta el visor activo. */
export function instalarModoDeSeleccion(win = window) {
    if (!win?.addEventListener) return () => {};
    const ajustar = () => ajustarModoDeSeleccion(win.NOP_VIEWER);
    win.addEventListener('viewer-model-loaded', ajustar);
    return () => win.removeEventListener('viewer-model-loaded', ajustar);
}
