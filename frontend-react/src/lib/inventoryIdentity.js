// Inventory boundary only. dbId remains the legacy externalId display field;
// never substitute an LMV session id for the canonical server identity.
export const INVENTORY_IDENTITY_FORMAT = 1;
export const INVENTORY_INTERNAL_KEYS = new Set([
    'dbId', 'name', 'model_urn', 'source_urn', '_nodeType', 'scope_id',
    'source_lineage', 'external_id', 'element_key', '_isSaving', '_saveError',
]);

const text = value => typeof value === 'string' && value.trim().length > 0;

// Dos linajes: el de APS (ACC) y el de ALEPHIA Docs, que es el id del documento (docs/archivos/29, F4).
// Es la misma regla que `lib/savedViewV2.js` RE_LINAJE y `backend/vistas_v2.py`. Hasta el 11-nov-2026 aquí
// solo se aceptaba el de ACC: las filas de un modelo de Docs salían «sin identidad verificable», no se
// podían editar y su clave no era la que usan Filters y el servidor.
const LINAJE = /^(?:urn:adsk\.[a-z0-9]+:dm\.lineage:[A-Za-z0-9_-]+|urn:alephia:docs\.lineage:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/;

export function inventoryIdentity(row) {
    if (!row || !['scope_id', 'source_lineage', 'external_id'].every(key => text(row[key]))) return null;
    if (!LINAJE.test(row.source_lineage)) return null;
    const identity = { scope_id: row.scope_id, source_lineage: row.source_lineage, external_id: row.external_id };
    const key = JSON.stringify(Object.values(identity));
    if (row.element_key !== undefined && row.element_key !== null && row.element_key !== key) return null;
    return identity;
}

function calcularClaveDeFila(row) {
    const identity = inventoryIdentity(row);
    if (!identity) return JSON.stringify(['legacy-readonly', row?.source_urn || row?.model_urn || '', row?.dbId || row?.external_id || '']);
    const key = JSON.stringify(Object.values(identity));
    // La fila ya la trae (withInventoryIdentity): se devuelve esa misma cadena, sin guardar una copia más.
    return row.element_key === key ? row.element_key : key;
}

// LA CLAVE DE CADA FILA, UNA VEZ (8-dic-2026, docs/rendimiento/24). Cada cambio de selección pedía la clave de las
// 284.089 filas del hospital seis o siete veces (expresión regular del linaje y dos JSON.stringify por fila): 3,9 s
// en los que el visor y la Planilla se quedaban congelados. Se recuerda por objeto fila junto con los siete campos de
// los que sale; si alguno cambia (una fila editada EN SITIO), se recalcula. Mismo resultado que antes, siempre.
const _claveDeFila = new WeakMap();
export function inventoryRowKey(row) {
    if (!row || typeof row !== 'object') return calcularClaveDeFila(row);
    const g = _claveDeFila.get(row);
    if (g && g.s === row.scope_id && g.l === row.source_lineage && g.e === row.external_id && g.k === row.element_key
        && g.u === row.source_urn && g.m === row.model_urn && g.d === row.dbId) return g.clave;
    const clave = calcularClaveDeFila(row);
    _claveDeFila.set(row, { s: row.scope_id, l: row.source_lineage, e: row.external_id, k: row.element_key,
        u: row.source_urn, m: row.model_urn, d: row.dbId, clave });
    return clave;
}

export function withInventoryIdentity(node, row) {
    // Apply last: a BIM property named scope_id/external_id cannot replace metadata.
    const result = { ...row, dbId: node.external_id, external_id: node.external_id,
        scope_id: node.scope_id, source_lineage: node.source_lineage,
        source_urn: node.source_urn || node.model_urn, model_urn: node.model_urn,
        element_key: node.element_key };
    const identity = inventoryIdentity(result);
    if (identity) result.element_key = JSON.stringify(Object.values(identity));
    return result;
}

export function requireInventoryIdentity(row) {
    const identity = inventoryIdentity(row);
    if (!identity) throw new Error('La fila no tiene identidad verificable. Recargue el inventario; no se guardó ningún cambio.');
    return identity;
}

export function inventoryEditPayload(row, fieldName, fieldValue) {
    requireEditableField(fieldName);
    return { identity: requireInventoryIdentity(row), fieldName, fieldValue };
}

function requireEditableField(fieldName) {
    if (!text(fieldName) || INVENTORY_INTERNAL_KEYS.has(fieldName) || ['properties', 'project_id', 'native_metadata', 'EXT ID'].includes(fieldName)) {
        throw new Error('Ese campo es metadato reservado y no puede editarse.');
    }
}

export function inventoryRowForViewer(rows, externalId, sourceUrn) {
    const normalized = urn => String(urn || '').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    const matches = rows.filter(row => row.dbId === externalId && normalized(row.source_urn || row.model_urn) === normalized(sourceUrn));
    return matches.length === 1 ? matches[0] : null;
}

export function resolveInventoryTargets(rows, selected, { legacyExternalIds = false } = {}) {
    const targets = [];
    for (const key of selected || []) {
        const matches = rows.filter(row => legacyExternalIds ? row.dbId === key : inventoryRowKey(row) === key);
        if (matches.length !== 1) {
            throw new Error('Selección ambigua o desactualizada. Marque las filas del inventario que desea editar; no se guardó ningún cambio.');
        }
        requireInventoryIdentity(matches[0]);
        targets.push(matches[0]);
    }
    if (!targets.length) throw new Error('No hay filas verificables seleccionadas.');
    return targets;
}

export function inventoryBulkPayload(rows, fieldName, fieldValue) {
    requireEditableField(fieldName);
    if (!rows.length || new Set(rows.map(inventoryRowKey)).size !== rows.length) throw new Error('La selección contiene identidades duplicadas o está vacía.');
    return { identities: rows.map(requireInventoryIdentity), fieldName, fieldValue };
}

export function updateInventoryRows(rows, targets, fieldName, fieldValue) {
    const keys = new Set(targets.map(row => JSON.stringify(Object.values(requireInventoryIdentity(row)))));
    return rows.map(row => keys.has(inventoryRowKey(row)) ? { ...row, [fieldName]: fieldValue } : row);
}

export async function requireInventoryResponse(response) {
    if (response.ok) return response;
    let detail = '';
    try { const body = await response.json(); detail = body.message || body.error || body.code || ''; } catch { /* HTTP status stays visible */ }
    throw new Error(`Inventario HTTP ${response.status}${detail ? ': ' + detail : ''}`);
}

// LA REVISION DEL DATASET.
//
// El inventario se edita EN SITIO: la rejilla escribe sobre las mismas filas al
// guardar, asi que el array sigue siendo el mismo objeto y cualquier cache que
// compare referencias se queda con el valor anterior para siempre. La revision
// es la declaracion explicita de "esto ya no es lo que era": la incrementa quien
// cambia el dataset, y la cache del motor de facetas depende de ella.
let _revision = 0;

/** Declara que el inventario cambio. La llama quien lo escribe o lo edita. */
export function markInventoryRevision() {
    _revision += 1;
    try { if (typeof window !== 'undefined') window.postgresInventoryRevision = _revision; } catch { /* sin window */ }
    return _revision;
}

/** La revision vigente del inventario en memoria. */
export function inventoryRevision() {
    return _revision;
}

// LAS CLAVES QUE SE ESCRIBEN EN SITIO (29-nov-2026, docs/visor/78). Las filas de un modelo se reutilizan entre cargas y
// quien calcula algo sobre ellas por modelo (el índice de Filtros) recuerda sus claves. Una fila solo cambia de claves
// de dos maneras: la rejilla crea una fila NUEVA al editar (se nota por la identidad de la fila), o alguien escribe
// claves en la MISMA fila (los campos derivados de la Planilla). Quien haga lo segundo lo declara aquí, y esas claves
// se miran siempre en las filas, nunca se recuerdan.
const _clavesEnSitio = new Set();
export function declararClavesEscritasEnSitio(claves) { for (const k of claves || []) _clavesEnSitio.add(String(k)); }
export const clavesEscritasEnSitio = () => _clavesEnSitio;
