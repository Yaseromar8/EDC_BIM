// ── Caché local del inventario CDE (IndexedDB) ──────────────────────────────
// Patrón estándar de los software grandes (Tandem/ACC/Notion): el cliente
// guarda el dataset una vez; en cada apertura compara una HUELLA de versión
// (~100 bytes) con el servidor y solo re-descarga si algo cambió.
// localStorage no sirve aquí (límite ~5MB); IndexedDB maneja cientos de MB.

const DB_NAME = 'edc_cde';
const STORE = 'inventory';

function openDb() {
    return new Promise((resolve, reject) => {
        const req = indexedDB.open(DB_NAME, 1);
        req.onupgradeneeded = () => {
            if (!req.result.objectStoreNames.contains(STORE)) {
                req.result.createObjectStore(STORE);
            }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
    });
}

export async function getCachedInventory(key) {
    try {
        const db = await openDb();
        return await new Promise((resolve, reject) => {
            const req = db.transaction(STORE, 'readonly').objectStore(STORE).get(key);
            req.onsuccess = () => resolve(req.result || null);
            req.onerror = () => reject(req.error);
        });
    } catch {
        return null; // sin caché no se rompe nada: se descarga normal
    }
}

// TOPE DE LA CACHÉ (29-nov-2026, docs/rendimiento/10, F0). Guardar un inventario obliga al navegador a CLONARLO
// entero: con el PL de Sechura (83.501 piezas con todas sus propiedades) eso daba «DataCloneError … out of memory» y
// se gastaba la memoria que el visor necesitaba. Por encima del tope no se guarda: se vuelve a descargar al abrir. La
// caché de los inventarios grandes llegará con el índice compacto (F1), que sí cabe.
export const MAX_FILAS_EN_CACHE = 50000;

export async function setCachedInventory(key, value) {
    const filas = Array.isArray(value?.mappedData) ? value.mappedData.length : 0;
    if (filas > MAX_FILAS_EN_CACHE) {
        console.info(`[CDE cache] Inventario de ${filas} piezas: no se guarda en local (tope ${MAX_FILAS_EN_CACHE}).`);
        return;
    }
    try {
        const db = await openDb();
        await new Promise((resolve, reject) => {
            const tx = db.transaction(STORE, 'readwrite');
            tx.objectStore(STORE).put(value, key);
            tx.oncomplete = resolve;
            tx.onerror = () => reject(tx.error);
        });
    } catch (e) {
        console.warn('[CDE cache] No se pudo guardar el inventario local:', e);
    }
}
