// EL INVENTARIO, MODELO A MODELO (29-nov-2026, docs/rendimiento/15).
//
// Medido para el hospital completo (doc 14, 300.000 piezas): el inventario del frente entero eran 95 MB que cada
// usuario volvía a bajar, y que el servidor volvía a armar (41 s de CPU), con CUALQUIER cambio de CUALQUIER modelo.
// Y la caché local de IndexedDB no servía: no guarda más de 50.000 filas y, al leerlas, el clonado las devuelve
// cuatro veces más pesadas (181 → 727 MB medidos con el PL, porque duplica cada texto que el normalizador compartía).
//
// Ahora el servidor da la LISTA de modelos del frente (`/api/inventory?modelos=1`), cada uno con una huella, y cada
// modelo como una PIEZA inmutable (`/api/inventory?linaje=…&huella=`): misma huella, mismos bytes, siempre. Es el
// patrón estándar de los recursos versionados. Aquí:
//   - cada pieza se guarda COMPRIMIDA en la Cache API del navegador (la caché estándar de respuestas HTTP), con la
//     huella en su dirección: abrir otra vez el frente no baja nada, y una versión nueva de un NWC baja solo ese NWC;
//   - las piezas se leen EN EL ORDEN DE LA LISTA con UN SOLO normalizador: el resultado es exactamente el de
//     `/api/inventory` (el servidor garantiza el mismo orden y las mismas filas; pruebas en los dos lados);
//   - mientras se lee una pieza, la siguiente ya se está pidiendo.
// Si algo de esto no está disponible (servidor anterior, enlace compartido, navegador sin DecompressionStream),
// devuelve null y quien llama usa la lectura del frente entero de siempre.
import { crearNormalizador } from './inventoryNormalizers.js';
import { leerInventarioPorFilas } from './inventarioPorFilas.js';

export const CACHE_DE_PIEZAS = 'alephia-inventario-piezas-v1';

// Qué filas son de cada modelo, por inventario devuelto: [{ clave: 'linaje|huella', linaje, desde, hasta }]. Lo usa
// la Planilla para recordar el perfil de cada modelo (docs/visor/78): misma pieza, mismas filas.
const TRAMOS = new WeakMap();
export const tramosDelInventario = filas => (filas && TRAMOS.get(filas)) || null;

// CARGAR O DESCARGAR UN MODELO SIN RELEER LOS DEMÁS (29-nov-2026, docs/visor/78). Cada modelo se normaliza por su
// cuenta y se recuerdan sus filas y su esquema junto al inventario devuelto. La siguiente carga (`previo` = ese
// inventario) reutiliza los modelos con la MISMA pieza (linaje + huella) y solo lee los demás: quitar un modelo no
// lee nada, añadir uno lee ese, y tras una extracción solo el que cambió. Mismo resultado que leerlos todos: las filas
// de un modelo dependen solo de su pieza, van en el orden de la lista, y el esquema se une en ese orden (primera
// aparición, como lo arma un único normalizador). Banco: pruebas/inventarioPorModelo.prueba.mjs (§ reutilizar).
const BLOQUES = new WeakMap();   // mappedData -> Map(clave -> { filas, schemaMap })

export class PiezaCaducada extends Error {
    constructor(nombre) {
        super(`El inventario de ${nombre} cambió mientras se cargaba.`);
        this.name = 'PiezaCaducada';
    }
}

const enc = encodeURIComponent;

// La lista y las piezas van por la MISMA ruta que el frente entero (`/api/inventory`), con parámetros: el servidor no
// abre rutas nuevas (mismas guardias, y el techo de rutas del perfil portal no se mueve).
export function urlDeLista(base, obraId) {
    const frente = obraId && obraId !== 'global' ? `model_urn=${enc(obraId)}&` : '';
    return `${base}/api/inventory?${frente}modelos=1`;
}

export function urlDePieza(base, pieza) {
    return `${base}/api/inventory?model_urn=${enc(pieza.scope_id)}&linaje=${enc(pieza.linaje)}&huella=${enc(pieza.huella)}`;
}

/** La lista del servidor, validada. null si no es una lista de modelos utilizable. */
export function listaValida(datos) {
    if (!datos || !Array.isArray(datos.modelos)) return null;
    const campos = ['scope_id', 'linaje', 'huella'];
    if (!datos.modelos.every(m => m && campos.every(c => typeof m[c] === 'string' && m[c]))) return null;
    return datos;
}

async function abrirCaja(cajas) {
    try { return cajas ? await cajas.open(CACHE_DE_PIEZAS) : null; } catch { return null; }   // sin caché, se baja
}

/**
 * Carga el inventario del frente por modelos. Devuelve `{ mappedData, schemaMap, pendientes, modelos, desdeCache }`,
 * o null si el servidor o el navegador no lo permiten (quien llama usa entonces la lectura del frente entero).
 *   pedir(url, opciones)      -> Response (apiFetch: lleva la sesión)
 *   cajas                     -> la Cache API (`window.caches`) o null
 *   alAvanzar({hecho,total,nombre,desdeCache}) -> opcional, tras cada modelo
 *   soloLinajes            -> opcional: Set de linajes; solo esos modelos (los CARGADOS en el visor, docs/visor/78)
 */
export async function cargarInventarioPorModelo({ base, obraId, pedir, cajas, normalizeRevitCategory, alAvanzar,
                                                  soloLinajes = null, previo = null }) {
    if (typeof DecompressionStream === 'undefined') return null;
    let respuesta;
    try {
        respuesta = await pedir(urlDeLista(base, obraId));
    } catch {
        return null;
    }
    if (!respuesta.ok) return null;          // servidor anterior (404) o frente sin ningún modelo listo (409): el de siempre
    const lista = listaValida(await respuesta.json().catch(() => null));
    if (!lista) return null;

    const caja = await abrirCaja(cajas);
    const valores = new Map();   // un normalizador por modelo, pero los textos repetidos siguen siendo una sola cadena
    const previos = (previo && BLOQUES.get(previo)) || null;
    const guardados = [];
    let desdeCache = 0;

    const obtener = async pieza => {
        const url = urlDePieza(base, pieza);
        if (caja) {
            const guardada = await caja.match(url, { ignoreVary: true }).catch(() => null);
            if (guardada) return { respuesta: guardada, desdeCache: true };
        }
        const r = await pedir(url, { cache: 'no-store', timeoutMs: 600000 });
        if (r.status === 409) throw new PiezaCaducada(pieza.nombre || pieza.linaje);
        if (!r.ok) throw new Error(`No se pudo cargar el inventario de ${pieza.nombre || pieza.linaje} (HTTP ${r.status}).`);
        if (caja) guardados.push(caja.put(url, r.clone()).catch(() => { /* caché llena: se bajará la próxima vez */ }));
        return { respuesta: r, desdeCache: false };
    };

    // Solo los modelos cargados en el visor (docs/visor/78): los demás no se bajan ni se normalizan. La caché de sus
    // piezas NO se toca: siguen valiendo para cuando se vuelvan a cargar.
    const modelos = soloLinajes instanceof Set ? lista.modelos.filter(m => soloLinajes.has(m.linaje)) : lista.modelos;
    const claveDe = m => `${m.linaje}|${m.huella}`;
    const porLeer = modelos.filter(m => !previos?.has(claveDe(m)));
    let siguiente = porLeer.length ? obtener(porLeer[0]) : null;
    let leido = 0;
    const bloques = [];
    for (let i = 0; i < modelos.length; i++) {
        const m = modelos[i], clave = claveDe(m);
        const ya = previos?.get(clave);
        if (ya) {                                  // la misma pieza ya está en memoria: sus filas, tal cual
            bloques.push({ clave, linaje: m.linaje, ...ya });
            desdeCache += 1;
            alAvanzar?.({ hecho: i + 1, total: modelos.length, nombre: m.nombre, desdeCache: true });
            continue;
        }
        const actual = await siguiente;
        leido += 1;
        siguiente = leido < porLeer.length ? obtener(porLeer[leido]) : null;   // la siguiente ya se pide
        siguiente?.catch(() => { /* se ve al esperarla */ });
        const normalizador = crearNormalizador(normalizeRevitCategory, { valores });
        const filas = new Response(actual.respuesta.body.pipeThrough(new DecompressionStream('gzip')));
        const { vacio } = await leerInventarioPorFilas(filas, normalizador.fila);
        if (vacio) throw new Error(`El inventario de ${m.nombre || m.linaje} llegó vacío.`);
        const { mappedData, schemaMap } = normalizador.fin();
        bloques.push({ clave, linaje: m.linaje, filas: mappedData, schemaMap });
        if (actual.desdeCache) desdeCache += 1;
        alAvanzar?.({ hecho: i + 1, total: modelos.length, nombre: m.nombre, desdeCache: actual.desdeCache });
    }
    await Promise.all(guardados);
    if (caja) await olvidarPiezasViejas(caja, lista.modelos);   // la lista ENTERA: lo no cargado también es vigente

    // Unir: filas en el orden de la lista; esquema por primera aparición (cada entrada copiada: quien la retoque no
    // toca la de otra carga).
    const mappedData = [], schemaMap = {}, tramos = [], recordados = new Map();
    for (const b of bloques) {
        const desde = mappedData.length;
        for (const f of b.filas) mappedData.push(f);
        if (b.filas.length) tramos.push({ clave: b.clave, linaje: b.linaje, desde, hasta: mappedData.length });
        for (const k in b.schemaMap) if (!schemaMap[k]) schemaMap[k] = { ...b.schemaMap[k] };
        recordados.set(b.clave, { filas: b.filas, schemaMap: b.schemaMap });
    }
    TRAMOS.set(mappedData, tramos);
    BLOQUES.set(mappedData, recordados);
    return { mappedData, schemaMap, pendientes: Array.isArray(lista.pendientes) ? lista.pendientes : [],
             modelos: modelos.length, desdeCache };
}

/** Al cerrar sesión: el inventario guardado en este navegador se borra (un PC compartido no debe conservarlo). */
export async function olvidarInventarioLocal(cajas = typeof caches !== 'undefined' ? caches : null) {
    try { if (cajas) await cajas.delete(CACHE_DE_PIEZAS); } catch { /* sin Cache API: no hay nada que borrar */ }
}

/** Borra de la caché las piezas de estos frentes que ya no están en su lista (versiones o ediciones anteriores). */
export async function olvidarPiezasViejas(caja, modelos) {
    try {
        // Por frente + linaje + huella, no por la dirección entera: la base puede ser relativa y la caché la guarda absoluta.
        const clave = (frente, linaje, huella) => JSON.stringify([frente, linaje, huella]);
        const vigentes = new Set(modelos.map(m => clave(m.scope_id, m.linaje, m.huella)));
        const frentes = new Set(modelos.map(m => m.scope_id));
        for (const peticion of await caja.keys()) {
            const url = new URL(peticion.url);
            const p = url.searchParams;
            if (!url.pathname.endsWith('/api/inventory') || !p.has('linaje')) continue;
            if (!frentes.has(p.get('model_urn'))) continue;   // otro frente: no es asunto de esta lista
            if (!vigentes.has(clave(p.get('model_urn'), p.get('linaje'), p.get('huella')))) await caja.delete(peticion);
        }
    } catch { /* limpiar es higiene, no corrección: la huella ya impide usar una pieza vieja */ }
}
