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

/**
 * `foto(fuentes, preparar?)`: `fuentes` es la lista de objetos de los que depende la foto (la Rosetta y, si hace
 * falta, otros mapas del mismo tipo). Devuelve la lista de copias congeladas. `preparar(...copias)` se aplica a copias
 * nuevas ANTES de congelarlas (p. ej. añadir marcas que solo ve Filtros), y solo cuando hay foto nueva.
 */
export function crearFotoDeRosetta() {
    let ultima = null;   // { espejos: [...], copias: [...] }
    return function foto(fuentes, preparar) {
        if (ultima && ultima.espejos.length === fuentes.length
            && fuentes.every((f, i) => mismoContenido(f, ultima.espejos[i]))) {
            return ultima.copias;
        }
        const espejos = fuentes.map(espejoDe);   // lo que había al hacer la foto, para comparar después
        const copias = fuentes.map(copiar);
        preparar?.(...copias);
        for (const copia of copias) {
            for (const urn of Object.keys(copia)) {
                const mapa = copia[urn];
                if (!esObjeto(mapa)) continue;
                Object.freeze(mapa);
                huellas.set(mapa, 'r' + (++siguienteHuella));
            }
            Object.freeze(copia);
        }
        ultima = { espejos, copias };
        return copias;
    };
}
