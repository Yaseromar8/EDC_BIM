// ¿ESTE ARCHIVO DE DOCS YA ESTÁ EN EL FRENTE? (29-nov-2026, docs/visor/76)
//
// Pedido del dueño al subir los ~15 NWC del hospital: en la lista de «Import Model › ALEPHIA Docs», lo ya subido «se
// podría poner gris u opaco», como en Tandem. Un modelo de Docs vinculado al frente lleva en `/api/config/project`
// su documento en `itemId` (`urn:alephia:docs.lineage:<id del documento>`, backend/modelos_de_docs.py) y su
// `versionNumber`. El documento es el MISMO entre versiones: así se reconoce aunque en Docs haya una versión nueva.

const PREFIJO_LINAJE = 'urn:alephia:docs.lineage:';

// POR EL PUENTE CON AUTODESK DOCS (visto en producción el 29-nov-2026 con los NWC del hospital). Una carpeta de Docs
// con «puente ACC» copia sus archivos a Autodesk Docs, y el modelo entra al frente por ahí: `source: 'DOCS'` pero
// `itemId` es el linaje de AUTODESK (`urn:adsk…:dm.lineage:…`), sin el documento de Docs. La lista de la carpeta no
// trae ese linaje, así que el archivo se reconoce por su NOMBRE dentro del frente (el modelo se llama exactamente
// como el archivo). Sus versiones nuevas llegan con «Buscar actualizaciones», no importándolo otra vez: por eso,
// emparejado por nombre, se marca «en el frente» sin comparar versiones (los números de Autodesk no son los de Docs).
const esPorAutodesk = m => m?.source === 'DOCS' && typeof m.itemId === 'string' && m.itemId.startsWith('urn:adsk');
const nombreNormal = n => String(n || '').trim().toLowerCase();

/**
 * Lo de Docs que hay en el frente:
 *   Map(id del documento en minúsculas -> versión vinculada), con `porNombre`: Set de nombres (en minúsculas) de los
 *   modelos que entraron por el puente con Autodesk Docs.
 */
export function docsEnFrente(modelos) {
    const mapa = new Map();
    mapa.porNombre = new Set();
    for (const m of Array.isArray(modelos) ? modelos : []) {
        if (esPorAutodesk(m)) {
            if (nombreNormal(m.name)) mapa.porNombre.add(nombreNormal(m.name));
            continue;
        }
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
    if (!enFrente.has(id)) {
        // Por el puente con Autodesk Docs: por nombre, sin versión (ver arriba).
        if (enFrente.porNombre?.has(nombreNormal(archivo.name))) return { tipo: 'en-frente', version: null, porAutodesk: true };
        return null;
    }
    const version = enFrente.get(id);
    const nueva = Number(archivo.version) || 1;
    // Versión desconocida en el frente (modelos antiguos sin versionNumber): se trata como ya presente.
    if (!version || version >= nueva) return { tipo: 'en-frente', version: version || null };
    return { tipo: 'anterior', version, nueva };
}
