// QUÉ MODELOS DEL FRENTE ESTÁN CARGADOS (29-nov-2026, docs/visor/78).
//
// Medido con el hospital (docs/visor/77): con los 13 NWC cargados la imagen tarda 0,2–3,8 s en completarse tras cada
// movimiento; con 4, ~0,08 s y estable. Como en ACC y Tandem, «cargado» y «visible» son estados distintos: lo NO
// cargado no ocupa memoria ni se dibuja, y no entra en el inventario, Filtros ni la Planilla. El equipo guarda
// CONJUNTOS por disciplina en el servidor (migración 54) y el administrador marca uno «por defecto» del frente.
//
// Aquí, lo puro. La selección es `null` (todos cargados, como siempre) o un Set de `model.id` (model_config).

export const TODOS = 'todos';
const PREFIJO_LOCAL = 'alephia.modelosCargados.';

const idDe = m => String(m?.id ?? '');

/** Los modelos cargados, en el orden del frente. `null` = todos. */
export function modelosCargados(modelos, cargados) {
    const lista = Array.isArray(modelos) ? modelos : [];
    if (!(cargados instanceof Set)) return lista;
    return lista.filter(m => cargados.has(idDe(m)));
}

/** Solo los ids que siguen existiendo en el frente. Si no queda ninguno, `null` (todos): nunca un visor vacío. */
export function seleccionValida(modelos, ids) {
    if (!Array.isArray(ids) && !(ids instanceof Set)) return null;
    const existen = new Set((modelos || []).map(idDe));
    const quedan = [...ids].map(String).filter(id => existen.has(id));
    if (!quedan.length) return null;
    if (quedan.length === existen.size) return null;   // todos: no hace falta lista
    return new Set(quedan);
}

/**
 * La selección con la que abre el frente: la última que eligió esta persona en este equipo; si no hay, el conjunto
 * por defecto del frente; si no hay, todos (lo de siempre).
 */
export function seleccionInicial({ modelos, conjuntos, guardada }) {
    if (guardada === TODOS) return null;
    const propia = seleccionValida(modelos, guardada);
    if (propia) return propia;
    const porDefecto = (conjuntos || []).find(c => c?.porDefecto);
    return porDefecto ? seleccionValida(modelos, porDefecto.modelos) : null;
}

/** El conjunto guardado que coincide EXACTAMENTE con la selección (sobre los modelos que existen), `TODOS`, o null. */
export function conjuntoQueCoincide(conjuntos, modelos, cargados) {
    if (!(cargados instanceof Set)) return TODOS;
    const clave = s => [...s].sort().join('|');
    const actual = clave(cargados);
    for (const c of conjuntos || []) {
        const sel = seleccionValida(modelos, c.modelos);
        if (sel && clave(sel) === actual) return c.id;
    }
    return null;
}

/** Cargar o descargar un modelo. Nunca deja cero modelos: descargar el último no hace nada. */
export function alternarModelo(modelos, cargados, id) {
    const todos = (modelos || []).map(idDe);
    const actual = cargados instanceof Set ? new Set(cargados) : new Set(todos);
    id = String(id);
    if (actual.has(id)) {
        if (actual.size === 1) return cargados;
        actual.delete(id);
    } else {
        actual.add(id);
    }
    return seleccionValida(modelos, actual);
}

/**
 * Cargar o descargar VARIOS a la vez (un grupo del panel, docs/visor/84). Descargar nunca deja cero modelos: si
 * quitarlos vaciaría el visor, no se hace nada.
 */
export function alternarVarios(modelos, cargados, ids, cargar) {
    const todos = (modelos || []).map(idDe);
    const actual = cargados instanceof Set ? new Set(cargados) : new Set(todos);
    for (const id of (ids || []).map(String)) {
        if (cargar) actual.add(id); else actual.delete(id);
    }
    if (!actual.size) return cargados;
    return seleccionValida(modelos, actual);
}

/** El linaje (documento) de un modelo: el del inventario. `itemId`, o el que se deduce de su URN. */
export function linajeDeModelo(modelo, linajeDeUrn) {
    if (typeof modelo?.itemId === 'string' && modelo.itemId) return modelo.itemId;
    try { return linajeDeUrn ? (linajeDeUrn(modelo?.urn) || null) : null; } catch { return null; }
}

export function leerSeleccion(frente, almacen = globalThis.localStorage) {
    try {
        const crudo = almacen?.getItem(PREFIJO_LOCAL + frente);
        if (!crudo) return undefined;
        const v = JSON.parse(crudo);
        return v === TODOS || Array.isArray(v) ? v : undefined;
    } catch { return undefined; }
}

export function guardarSeleccion(frente, cargados, almacen = globalThis.localStorage) {
    try { almacen?.setItem(PREFIJO_LOCAL + frente, JSON.stringify(cargados instanceof Set ? [...cargados] : TODOS)); }
    catch { /* sin almacenamiento: se elige otra vez la próxima */ }
}
