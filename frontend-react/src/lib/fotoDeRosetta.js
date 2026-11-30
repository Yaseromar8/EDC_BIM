// LA FOTO DE LA ROSETTA, UNA VEZ POR CAMBIO Y NO UNA VEZ POR CLIC (29-nov-2026, docs/rendimiento/17, F1.4).
//
// La Rosetta (`window.rosettaToDbId`: modelo -> externalId -> dbId) la escribe el visor EN SITIO cuando cada modelo
// termina de indexar. Por eso Filtros trabaja sobre una copia: el puente la clonaba (`structuredClone`) en cada clic,
// y `model.js` le sacaba una huella con `JSON.stringify` de todas sus entradas, también en cada clic, para saber si su
// índice seguía valiendo. Medido con 150.000 piezas: 488 + 155 ms de cada clic, para algo que solo cambia al cargar o
// quitar un modelo.
//
// Ahora:
//   - `crearFotoDeRosetta()` devuelve una función que da la COPIA CONGELADA de la Rosetta. Si el original no cambió
//     desde la última foto (comparado entrada a entrada, exacto), devuelve la MISMA foto; si cambió, hace otra.
//     Comparar es mucho más barato que clonar, y nunca se reutiliza una foto con un contenido distinto;
//   - cada mapa de una foto queda congelado y registrado: `huellaDeMapaInmutable(mapa)` da su identidad. Un mapa
//     congelado no puede cambiar, así que su identidad ES su contenido: `model.js` la usa como huella en vez de
//     serializarlo. Dos fotos con el mismo contenido tienen huellas distintas: solo cuesta reconstruir el índice, que
//     es la regla escrita en `model.js` («order differences may cause a harmless rebuild, but distinct mappings must
//     never reuse an index»).
// Los mapas que NO vienen de una foto (otros llamadores de model.js) siguen con la huella de siempre.

const huellas = new WeakMap();
let siguienteHuella = 0;

/** La identidad de un mapa de una foto (congelado y registrado), o null si no lo es. */
export function huellaDeMapaInmutable(mapa) {
    return mapa && typeof mapa === 'object' ? (huellas.get(mapa) ?? null) : null;
}

const esObjeto = v => v !== null && typeof v === 'object';

/** Copia de dos niveles (modelo -> {clave: valor primitivo}): lo que hacía `structuredClone` con esta forma (los
 *  valores de la Rosetta son dbIds y marcas, primitivos; un valor objeto se compartiría, y no los hay). */
function copiar(fuente) {
    const copia = {};
    for (const urn of Object.keys(fuente || {})) {
        const mapa = fuente[urn];
        copia[urn] = esObjeto(mapa) ? { ...mapa } : mapa;
    }
    return copia;
}

/** El espejo de una fuente: su copia y cuántas claves tiene cada mapa (contadas una vez, al hacer la foto). */
function espejoDe(fuente) {
    const mapas = copiar(fuente);
    const cuentas = new Map();
    for (const urn of Object.keys(mapas)) if (esObjeto(mapas[urn])) cuentas.set(urn, Object.keys(mapas[urn]).length);
    return { mapas, cuentas, modelos: Object.keys(mapas).length };
}

/** ¿El original tiene exactamente el contenido del espejo? Mismos modelos, mismas claves, mismos valores. */
function mismoContenido(fuente, espejo) {
    const urns = Object.keys(fuente || {});
    if (urns.length !== espejo.modelos) return false;
    for (const urn of urns) {
        if (!Object.hasOwn(espejo.mapas, urn)) return false;
        const a = fuente[urn], b = espejo.mapas[urn];
        if (!esObjeto(a) || !esObjeto(b)) { if (a !== b) return false; continue; }
        // Una búsqueda por clave: si los valores coinciden y no son `undefined`, la clave existe en los dos.
        let n = 0;
        for (const clave in a) {
            if (!Object.hasOwn(a, clave)) continue;
            const valor = a[clave];
            if (valor !== b[clave] || (valor === undefined && !Object.hasOwn(b, clave))) return false;
            n++;
        }
        if (n !== espejo.cuentas.get(urn)) return false;
    }
    return true;
}

/** ¿El mapa de UN modelo tiene exactamente el contenido de su espejo? (lo mismo que `mismoContenido`, por modelo) */
function mismoMapa(fuente, espejo, urn) {
    const enFuente = Object.hasOwn(fuente || {}, urn), enEspejo = Object.hasOwn(espejo.mapas, urn);
    if (enFuente !== enEspejo) return false;
    if (!enFuente) return true;
    const a = fuente[urn], b = espejo.mapas[urn];
    if (!esObjeto(a) || !esObjeto(b)) return a === b;
    let n = 0;
    for (const clave in a) {
        if (!Object.hasOwn(a, clave)) continue;
        const valor = a[clave];
        if (valor !== b[clave] || (valor === undefined && !Object.hasOwn(b, clave))) return false;
        n++;
    }
    return n === espejo.cuentas.get(urn);
}

/**
 * `foto(fuentes, preparar?)`: `fuentes` es la lista de objetos de los que depende la foto (la Rosetta y, si hace
 * falta, otros mapas del mismo tipo). Devuelve la lista de copias congeladas. `preparar(...copias)` se aplica a copias
 * nuevas ANTES de congelarlas (p. ej. añadir marcas que solo ve Filtros), y solo cuando hay foto nueva.
 *
 * POR MODELO (29-nov-2026, docs/visor/78): cuando cambia un modelo (se carga, se descarga, termina de indexar), los
 * mapas de los demás modelos se REUTILIZAN de la foto anterior —la misma copia congelada, con su misma huella— si
 * su contenido en TODAS las fuentes es el mismo. Así quien recuerda algo por modelo (el índice de Filtros) sabe por
 * la identidad del mapa que ese modelo no cambió. Contrato de `preparar`: lo que haga en el mapa de un modelo solo
 * puede depender de los mapas de ESE modelo en las fuentes, y no debe tocar los mapas que lleguen ya congelados
 * (son los reutilizados: ya se prepararon con el mismo contenido).
 */
export function crearFotoDeRosetta() {
    let ultima = null;   // { espejos: [...], copias: [...] }
    return function foto(fuentes, preparar) {
        if (ultima && ultima.espejos.length === fuentes.length
            && fuentes.every((f, i) => mismoContenido(f, ultima.espejos[i]))) {
            return ultima.copias;
        }
        // Qué modelos siguen igual en todas las fuentes: sus copias (y sus espejos) se reutilizan.
        const iguales = new Set();
        if (ultima && ultima.espejos.length === fuentes.length) {
            const urns = new Set(fuentes.flatMap(f => Object.keys(f || {})));
            for (const urn of urns) {
                if (fuentes.every((f, i) => mismoMapa(f, ultima.espejos[i], urn))) iguales.add(urn);
            }
        }
        const espejos = fuentes.map((f, i) => {
            if (!iguales.size) return espejoDe(f);
            const anterior = ultima.espejos[i];
            const mapas = {}, cuentas = new Map();
            for (const urn of Object.keys(f || {})) {
                const m = f[urn];
                if (iguales.has(urn)) {
                    mapas[urn] = anterior.mapas[urn];
                    if (anterior.cuentas.has(urn)) cuentas.set(urn, anterior.cuentas.get(urn));
                } else {
                    mapas[urn] = esObjeto(m) ? { ...m } : m;
                    if (esObjeto(m)) cuentas.set(urn, Object.keys(mapas[urn]).length);
                }
            }
            return { mapas, cuentas, modelos: Object.keys(mapas).length };
        });
        const copias = fuentes.map((f, i) => {
            const copia = {};
            for (const urn of Object.keys(f || {})) {
                const m = f[urn];
                copia[urn] = iguales.has(urn) ? ultima.copias[i][urn] : (esObjeto(m) ? { ...m } : m);
            }
            return copia;
        });
        preparar?.(...copias);
        for (const copia of copias) {
            for (const urn of Object.keys(copia)) {
                const mapa = copia[urn];
                if (!esObjeto(mapa) || Object.isFrozen(mapa)) continue;   // los reutilizados ya están congelados
                Object.freeze(mapa);
                huellas.set(mapa, 'r' + (++siguienteHuella));
            }
            Object.freeze(copia);
        }
        ultima = { espejos, copias };
        return copias;
    };
}
