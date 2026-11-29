// ¿ESTE ARCHIVO DE DOCS YA ESTÁ EN EL FRENTE? (29-nov-2026, docs/visor/76)
//
// Pedido del dueño al subir los ~15 NWC del hospital: en la lista de «Import Model › ALEPHIA Docs», lo ya subido «se
// podría poner gris u opaco», como en Tandem. Un modelo de Docs vinculado al frente lleva en `/api/config/project`
// su documento en `itemId` (`urn:alephia:docs.lineage:<id del documento>`, backend/modelos_de_docs.py) y su
// `versionNumber`. El documento es el MISMO entre versiones: así se reconoce aunque en Docs haya una versión nueva.

const PREFIJO_LINAJE = 'urn:alephia:docs.lineage:';

/** Los documentos de Docs que hay en el frente: Map(id del documento en minúsculas -> versión vinculada). */
export function docsEnFrente(modelos) {
    const mapa = new Map();
    for (const m of Array.isArray(modelos) ? modelos : []) {
        const item = typeof m?.itemId === 'string' ? m.itemId : '';
        if (!item.startsWith(PREFIJO_LINAJE)) continue;
        const id = item.slice(PREFIJO_LINAJE.length).toLowerCase();
        if (!id) continue;
        const version = Number(m.versionNumber) || 0;
        // Si el mismo documento aparece dos veces (no debería), manda la versión más nueva.
        if (!mapa.has(id) || version > mapa.get(id)) mapa.set(id, version);
    }
    return mapa;
}

/**
 * El estado de un archivo de la lista de Docs respecto del frente:
 *   null                              -> no está en el frente (se elige como siempre)
 *   { tipo: 'en-frente', version }    -> ya está, con esa versión o una más nueva: no se vuelve a elegir
 *   { tipo: 'anterior', version, nueva } -> está con una versión ANTERIOR: se puede elegir para actualizarlo
 */
export function estadoEnFrente(enFrente, archivo) {
    if (!enFrente || !archivo?.id) return null;
    const id = String(archivo.id).toLowerCase();
    if (!enFrente.has(id)) return null;
    const version = enFrente.get(id);
    const nueva = Number(archivo.version) || 1;
    // Versión desconocida en el frente (modelos antiguos sin versionNumber): se trata como ya presente.
    if (!version || version >= nueva) return { tipo: 'en-frente', version: version || null };
    return { tipo: 'anterior', version, nueva };
}
