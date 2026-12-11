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
import { catalogoDelModelo, clavesAPedir, lotesDeClavesCrudas, escribirColumnas, leerLineas, MAX_CLAVES_POR_PETICION } from './columnasADemanda.js';
import { markInventoryRevision, declararClavesEscritasEnSitio } from './inventoryIdentity.js';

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

export function urlDePieza(base, pieza, vista = null, claves = null) {
    // Paso 3 (docs/rendimiento/21): `vista=base|catalogo|columnas` es la MISMA pieza en otra forma, con su propia
    // dirección y por tanto su propia entrada en la caché (la huella va en todas: una versión nueva las renueva).
    const extra = vista ? `&vista=${enc(vista)}` + (claves ? `&claves=${enc(JSON.stringify(claves))}` : '') : '';
    return `${base}/api/inventory?model_urn=${enc(pieza.scope_id)}&linaje=${enc(pieza.linaje)}&huella=${enc(pieza.huella)}${extra}`;
}

// INVENTARIO ESTRECHO (2-dic-2026, docs/rendimiento/21, paso 3 · E2). Por inventario devuelto, lo necesario para pedir
// columnas después (lib/columnasADemanda.js): por modelo su pieza, su tramo de filas, su catálogo y lo ya cargado.
const ESTRECHOS = new WeakMap();   // mappedData -> { base, pedir, caja, bloques: [{ pieza, desde, hasta, catalogo, cargadas }] }
export const estrechoDelInventario = filas => (filas && ESTRECHOS.get(filas)) || null;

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
                                                  soloLinajes = null, previo = null, estrecho = false }) {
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

    const obtener = async (pieza, vista = estrecho ? 'base' : null) => {
        const url = urlDePieza(base, pieza, vista);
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
        let estrechez = null;
        if (estrecho) {
            const cat = await obtener(m, 'catalogo');
            const texto = await new Response(cat.respuesta.body.pipeThrough(new DecompressionStream('gzip'))).text();
            const catalogo = catalogoDelModelo(JSON.parse(texto));
            estrechez = { pieza: m, catalogo,
                          cargadas: new Set([...catalogo.values()].filter(c => c.base).map(c => c.clave)) };
        }
        bloques.push({ clave, linaje: m.linaje, filas: mappedData, schemaMap, estrechez });
        if (actual.desdeCache) desdeCache += 1;
        alAvanzar?.({ hecho: i + 1, total: modelos.length, nombre: m.nombre, desdeCache: actual.desdeCache });
    }
    await Promise.all(guardados);
    if (caja) await olvidarPiezasViejas(caja, lista.modelos);   // la lista ENTERA: lo no cargado también es vigente

    // Unir: filas en el orden de la lista; esquema por primera aparición (cada entrada copiada: quien la retoque no
    // toca la de otra carga).
    const mappedData = [], schemaMap = {}, tramos = [], recordados = new Map(), estrechos = [];
    for (const b of bloques) {
        const desde = mappedData.length;
        for (const f of b.filas) mappedData.push(f);
        if (b.filas.length) tramos.push({ clave: b.clave, linaje: b.linaje, desde, hasta: mappedData.length });
        for (const k in b.schemaMap) if (!schemaMap[k]) schemaMap[k] = { ...b.schemaMap[k] };
        recordados.set(b.clave, { filas: b.filas, schemaMap: b.schemaMap, estrechez: b.estrechez || null });
        if (b.estrechez) estrechos.push({ ...b.estrechez, desde, hasta: mappedData.length });
    }
    // Las columnas que no vinieron siguen en el esquema (las listas de Filtros, Planilla y Tablero las ofrecen): se
    // piden al elegirlas. Detrás de las de base, en el orden del catálogo.
    for (const e of estrechos) for (const c of e.catalogo.values()) {
        if (!schemaMap[c.clave]) schemaMap[c.clave] = { id: c.clave, name: c.nombre, category: c.grupo, group: 'text',
                                                       path: c.grupo + ' ▸ ' + c.nombre };
    }
    TRAMOS.set(mappedData, tramos);
    BLOQUES.set(mappedData, recordados);
    if (estrechos.length) ESTRECHOS.set(mappedData, { base, pedir, cajas, bloques: estrechos });
    return { mappedData, schemaMap, pendientes: Array.isArray(lista.pendientes) ? lista.pendientes : [],
             modelos: modelos.length, desdeCache };
}

// EL INTERRUPTOR (docs/rendimiento/21). ENCENDIDO POR DEFECTO desde el 2-dic-2026 («vamos» del dueño, tras medirlo en
// Sechura: primera vez 17,3 s frente a 26,8 s del completo; con caché ~7 s frente a 17–18 s). Para volver al inventario
// completo: `?estrecho=0` en una visita, o `localStorage['alephia.inventarioEstrecho'] = '"apagado"'` en un navegador
// (o la lista de frentes donde apagarlo: '{"apagado":["<frente>"]}'). `?estrecho=1` lo enciende aunque esté apagado.
export const CLAVE_INTERRUPTOR_ESTRECHO = 'alephia.inventarioEstrecho';
export function inventarioEstrechoActivo(obraId, almacen = globalThis.localStorage, busqueda = globalThis.location?.search) {
    try {
        const p = new URLSearchParams(busqueda || '');
        if (p.get('estrecho') === '1') return true;
        if (p.get('estrecho') === '0') return false;
    } catch { /* sin dirección */ }
    try {
        const v = JSON.parse(almacen?.getItem(CLAVE_INTERRUPTOR_ESTRECHO) || 'null');
        if (v === 'apagado') return false;
        if (v && Array.isArray(v.apagado) && v.apagado.includes(obraId)) return false;
    } catch { /* un valor roto no apaga nada */ }
    return true;
}

/**
 * Las columnas del catálogo que aún NO están en las filas, sumadas por modelos: Map(clave -> { clave, grupo, nombre, n,
 * numericos, ejemplos }). Vacío si el inventario no es estrecho. Para las listas de columnas (Planilla, Tablero).
 */
export function columnasSinBajar(filas) {
    const e = estrechoDelInventario(filas);
    const salida = new Map();
    if (!e) return salida;
    for (const b of e.bloques) for (const c of b.catalogo.values()) {
        if (b.cargadas.has(c.clave)) continue;
        const ya = salida.get(c.clave);
        if (ya) { ya.n += c.n; ya.numericos += c.numericos; for (const x of c.ejemplos) if (ya.ejemplos.length < 5 && !ya.ejemplos.includes(x)) ya.ejemplos.push(x); }
        else salida.set(c.clave, { clave: c.clave, grupo: c.grupo, nombre: c.nombre, n: c.n, numericos: c.numericos, ejemplos: [...c.ejemplos] });
    }
    // Una clave cargada en un modelo y no en otro: se ofrece igual (al elegirla se pide donde falte).
    return salida;
}

/**
 * Las columnas que usa una vista guardada v2 (filtros, colores, columnas, agrupación y totales de la Planilla), para
 * pedirlas ANTES de que el restaurador las compruebe (docs/rendimiento/21, E3).
 */
export function clavesDeVistaV2(estado) {
    const f = estado?.filters || {}, inv = estado?.inventory || {};
    const claves = [...(Array.isArray(f.properties) ? f.properties : []), ...Object.keys(f.selections || {}),
                    ...Object.keys(f.colors || {}), ...Object.keys(f.valueColors || {}),
                    // columnas: `{ mode: 'custom', keys }` (inventoryConfig) o, en documentos viejos, la lista
                    ...(Array.isArray(inv.columns) ? inv.columns : Array.isArray(inv.columns?.keys) ? inv.columns.keys : []),
                    ...(Array.isArray(inv.totals) ? inv.totals : []),
                    inv.groupBy];
    return [...new Set(claves.filter(k => typeof k === 'string' && k.includes('::')))];
}

/**
 * Un lector del inventario para el restaurador de vistas: mientras falten columnas que la vista usa, dice «todavía no»
 * (null), las pide una sola vez y, al llegar, `avisar()` (el restaurador espera `inventory-ready`). Con el inventario
 * completo, o con todo ya bajado, devuelve las filas como siempre.
 */
export function lectorConColumnas(leer, claves, avisar) {
    let pedido = null;
    return () => {
        const filas = leer();
        if (!Array.isArray(filas)) return filas ?? null;
        if (!columnasQueFaltan(filas, claves).length) return filas;
        if (!pedido) pedido = asegurarColumnas(filas, claves).catch(() => 0).finally(() => avisar?.());
        return null;
    };
}

/** Las claves pedidas que algún modelo tiene y aún no están en las filas (vacío: ya están, o no es estrecho). */
export function columnasQueFaltan(filas, claves) {
    const e = estrechoDelInventario(filas);
    if (!e || !Array.isArray(claves) || !claves.length) return [];
    const faltan = new Set();
    for (const b of e.bloques) for (const k of claves) if (b.catalogo.has(k) && !b.cargadas.has(k)) faltan.add(k);
    return [...faltan];
}

/**
 * Los modelos donde estas columnas existen y aún no están en las filas (los que faltan tras una lectura cortada):
 * [{ nombre, linaje }]. `soloFilas(fila)`: solo los modelos con alguna fila que cumple. Vacío si no es estrecho.
 */
export function modelosQueFaltan(filas, claves, soloFilas = null) {
    const e = estrechoDelInventario(filas);
    if (!e || !Array.isArray(claves) || !claves.length) return [];
    return e.bloques
        .filter(b => claves.some(k => b.catalogo.has(k) && !b.cargadas.has(k)))
        .filter(b => !soloFilas || filas.slice(b.desde, b.hasta).some(soloFilas))
        .map(b => ({ nombre: b.pieza?.nombre || b.pieza?.linaje || '(modelo sin nombre)', linaje: b.pieza?.linaje || null }));
}

/**
 * Que estas columnas (claves `Grupo::Nombre`) estén en las filas de un inventario ESTRECHO: pide al servidor solo las
 * que faltan, modelo a modelo, las escribe en las filas (lib/columnasADemanda.js) y sube la revisión del inventario.
 * Devuelve cuántas filas se tocaron (0 si ya estaban todas, si el inventario no es estrecho o si nadie las tiene).
 * Las peticiones de un mismo inventario van de una en una: dos pantallas que piden lo mismo no lo bajan dos veces.
 * Opciones (Preguntar, 8-dic-2026): `soloFilas(fila)` baja solo los modelos que tienen alguna fila que cumple (las
 * demás quedan sin bajar, como cualquier columna a demanda); `alAvanzar(hechos, total)` tras cada modelo.
 * `senal` (AbortSignal, 10-dic-2026): quien pide puede cortar la lectura (Preguntar, con su tope de tiempo). Corta la
 * petición en vuelo, no lanza más modelos y deja libre la cola; lo ya escrito queda escrito.
 */
export function asegurarColumnas(filas, claves, { soloFilas = null, alAvanzar = null, senal = null } = {}) {
    const e = estrechoDelInventario(filas);
    if (!e || !Array.isArray(claves) || !claves.length) return Promise.resolve(0);
    const trabajo = (e.cola || Promise.resolve()).catch(() => {}).then(() => pedirColumnas(e, filas, claves, { soloFilas, alAvanzar, senal }));
    e.cola = trabajo;
    return trabajo;
}

// VARIOS MODELOS A LA VEZ (2-dic-2026). Medido en producción con Sechura (26 RVT, CGM_Partida ya guardada en el
// servidor): uno detrás de otro eran 11,2 s, ~0,45 s cada uno, casi todo espera de ida y vuelta. Cada modelo escribe
// solo en su tramo de filas, así que el orden no importa. Si uno falla no se lanzan más, lo ya escrito se declara y
// después se avisa del error (como antes).
export const MODELOS_A_LA_VEZ = 6;

async function pedirColumnas(e, filas, claves, { soloFilas = null, alAvanzar = null, senal = null } = {}) {
    const caja = await abrirCaja(e.cajas);
    let tocadas = 0;
    const escritas = new Set();
    const trabajos = e.bloques.map(b => ({ b, pedir: clavesAPedir(b.catalogo, b.cargadas, claves) }))
        .filter(t => t.pedir.length && (!soloFilas || filas.slice(t.b.desde, t.b.hasta).some(soloFilas)));
    let siguiente = 0, hechos = 0, fallo = null;
    alAvanzar?.(0, trabajos.length);
    // Primero, todo el frente en UNA petición (docs/visor/90). `null`: el servidor aún no lo sabe hacer → por modelo.
    const delFrente = trabajos.length && e.sinColumnasDelFrente !== true ? await columnasDelFrente(e, filas, trabajos, senal) : null;
    if (delFrente) {
        tocadas += delFrente.tocadas;
        for (const k of delFrente.escritas) escritas.add(k);
        fallo = delFrente.fallo;
        alAvanzar?.(trabajos.length - delFrente.faltan, trabajos.length);
        siguiente = trabajos.length;              // no queda nada para el camino por modelo
    }
    const obrero = async () => {
        while (!fallo && siguiente < trabajos.length) {
            const t = trabajos[siguiente++];
            if (senal?.aborted) { fallo ??= senal.reason || new Error('Lectura cortada.'); break; }
            try { await columnasDeUnModelo(t); } catch (error) { fallo ??= error; }
            alAvanzar?.(++hechos, trabajos.length);
        }
    };
    const columnasDeUnModelo = async ({ b, pedir }) => {
        const respuestas = [];
        for (const lote of lotesDeClavesCrudas(b.catalogo, pedir)) {
            const url = urlDePieza(e.base, b.pieza, 'columnas', lote);
            let r = caja ? await caja.match(url, { ignoreVary: true }).catch(() => null) : null;
            if (!r) {
                r = await e.pedir(url, senal ? { cache: 'no-store', signal: senal } : { cache: 'no-store', timeoutMs: 600000 });
                if (r.status === 409) throw new PiezaCaducada(b.pieza.nombre || b.pieza.linaje);
                if (!r.ok) throw new Error(`No se pudo cargar una columna de ${b.pieza.nombre || b.pieza.linaje} (HTTP ${r.status}).`);
                if (caja) await caja.put(url, r.clone()).catch(() => { /* caché llena: se bajará la próxima vez */ });
            }
            respuestas.push(await leerLineas(r));
        }
        tocadas += escribirColumnas(filas.slice(b.desde, b.hasta), b.catalogo, pedir, respuestas, b.cargadas);
        for (const k of pedir) { const c = b.catalogo.get(k); escritas.add(c.clave); escritas.add(c.nombre); }
    };
    if (!delFrente) await Promise.all(Array.from({ length: Math.min(MODELOS_A_LA_VEZ, trabajos.length) }, obrero));
    if (escritas.size) {
        declararClavesEscritasEnSitio([...escritas]);   // el índice de Filtros las mira en las filas, no en su memoria
        markInventoryRevision();
        try { globalThis.dispatchEvent?.(new CustomEvent('inventario-columnas', { detail: { claves: [...escritas] } })); }
        catch { /* sin window (banco) */ }
    }
    if (fallo) throw fallo;
    return tocadas;
}

// COLUMNAS DEL FRENTE EN UNA PETICIÓN (10-dic-2026, docs/visor/90). Medido en el hospital: pedir una columna nueva
// modelo a modelo costaba 37,7 s en frío y 14 s aunque el servidor ya la tuviera (60 idas y vueltas, 6 a la vez).
// `GET /api/inventory?model_urn=&modelos=1&columnas=[…]` devuelve las de todos los modelos juntas: una cabecera
// {modelos:[{linaje, huella, lineas}], faltan:[{linaje, nombre, motivo}]} y, seguidas, las líneas de `vista=columnas`
// de cada modelo. Un servidor que no lo sabe hacer ignora `columnas` y responde la lista de modelos en JSON: se
// reconoce por el tipo (no por una cabecera propia: entre dominios el navegador no deja leerla) y se vuelve al camino
// por modelo. Lo que el servidor no pudo servir NO se escribe y vuelve como fallo con el nombre del modelo.
const LARGO_MAX_DE_URL = 6000;
async function columnasDelFrente(e, filas, trabajos, senal) {
    const crudasDe = new Map(trabajos.map(t => [t.b.pieza.linaje, new Set(lotesDeClavesCrudas(t.b.catalogo, t.pedir, Infinity).flat())]));
    const crudas = [...new Set([...crudasDe.values()].flatMap(c => [...c]))];
    const todos = trabajos.length === e.bloques.length;
    const respuestas = new Map(trabajos.map(t => [t.b.pieza.linaje, []]));
    const faltan = new Map();                     // linaje -> motivo
    for (let i = 0; i < crudas.length; i += MAX_CLAVES_POR_PETICION) {
        if (senal?.aborted) throw senal.reason || new Error('Lectura cortada.');
        const lote = crudas.slice(i, i + MAX_CLAVES_POR_PETICION);
        let url = `${e.base}/api/inventory?model_urn=${enc(trabajos[0].b.pieza.scope_id)}&modelos=1&columnas=${enc(JSON.stringify(lote))}`;
        const solo = `&linajes=${enc(JSON.stringify(trabajos.map(t => t.b.pieza.linaje)))}`;
        if (!todos && url.length + solo.length <= LARGO_MAX_DE_URL) url += solo;
        const r = await e.pedir(url, senal ? { cache: 'no-store', signal: senal } : { cache: 'no-store', timeoutMs: 120000 });
        if (!/gzip/i.test(r.headers?.get?.('Content-Type') || '')) {
            if (r.ok) e.sinColumnasDelFrente = true;   // servidor anterior: no volver a intentarlo en esta sesión
            return null;
        }
        if (!r.ok) throw new Error(`No se pudo cargar una columna del frente (HTTP ${r.status}).`);
        const lineas = await leerLineas(r);
        const cabecera = lineas[0] || {};
        let j = 1;
        const vinieron = new Set();
        for (const m of cabecera.modelos || []) {
            const propias = lineas.slice(j, j + m.lineas);
            j += m.lineas;
            const t = trabajos.find(x => x.b.pieza.linaje === m.linaje);
            if (!t) continue;                           // no se pidió este modelo (sin `linajes` vienen todos)
            if (m.huella !== t.b.pieza.huella) throw new PiezaCaducada(t.b.pieza.nombre || t.b.pieza.linaje);
            respuestas.get(m.linaje).push(propias);
            vinieron.add(m.linaje);
        }
        for (const f of cabecera.faltan || []) if (respuestas.has(f.linaje)) faltan.set(f.linaje, f.motivo || 'sin respuesta');
        // Un modelo que tiene alguna de estas columnas y no vino ni está en `faltan`: tampoco se da por leído.
        for (const [linaje, suyas] of crudasDe) {
            if (!vinieron.has(linaje) && !faltan.has(linaje) && lote.some(k => suyas.has(k))) faltan.set(linaje, 'no vino en la respuesta');
        }
    }
    let tocadas = 0;
    const escritas = new Set();
    for (const t of trabajos) {
        if (faltan.has(t.b.pieza.linaje)) continue;
        tocadas += escribirColumnas(filas.slice(t.b.desde, t.b.hasta), t.b.catalogo, t.pedir, respuestas.get(t.b.pieza.linaje), t.b.cargadas);
        for (const k of t.pedir) { const c = t.b.catalogo.get(k); escritas.add(c.clave); escritas.add(c.nombre); }
    }
    const lista = [...faltan].map(([l, motivo]) => `${trabajos.find(t => t.b.pieza.linaje === l).b.pieza.nombre || l} (${motivo})`);
    const fallo = lista.length ? new Error(`El servidor no terminó ${lista.length === 1 ? 'un modelo' : `${lista.length} modelos`}: ${lista.join(', ')}.`) : null;
    return { tocadas, escritas, fallo, faltan: faltan.size };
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
