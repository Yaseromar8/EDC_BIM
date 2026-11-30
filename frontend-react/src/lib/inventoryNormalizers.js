// UN SOLO NORMALIZADOR SEMANTICO.
//
// Habia dos algoritmos para el mismo payload. El de precarga limpiaba el
// prefijo de grupo con `startsWith` y tenia ademas una regla para
// `PROPERTY SETS`; el de refresco solo quitaba `Grupo - `. Con el mismo dato,
// una ruta producia `Height` y la otra `Group_Height`, y `PROPERTY SETS::Estado`
// existia en el esquema de una y no en el de la otra. El filtro que el usuario
// habia guardado dejaba de encontrar su propiedad segun por donde hubiera
// llegado el inventario.
//
// Aqui las dos rutas llaman a la misma funcion. Se conservan los dos nombres
// exportados porque `App.jsx` distingue precarga de refresco por otras razones
// --cache, esquema, avisos-- y esa distincion no es de normalizacion.
//
// Y las filas salen CUALIFICADAS: cada propiedad se escribe con su clave
// `Grupo::Propiedad` ademas del nombre suelto. Aplanar solo por el nombre hacia
// que dos grupos homonimos --`G1::Estado` y `G2::Estado`-- se pisaran en la
// misma columna y el segundo ganara; el nombre suelto se mantiene para los
// consumidores que todavia lo leen, pero la identidad de la propiedad es la
// clave cualificada.
//
// FILA A FILA (11-nov-2026, docs/rendimiento/04). El normalizador se puede alimentar
// con una fila cada vez (`crearNormalizador`), para que el inventario se convierta
// segun llega de la red y nunca exista la lista cruda entera. Dos ahorros, medidos en
// Chrome, que NO cambian lo que sale:
//   - el nombre limpio y la clave `Grupo::Propiedad` se calculan una vez por propiedad
//     y no una vez por celda (eran 16 millones de veces con 95.000 elementos);
//   - los valores repetidos («Construccion nueva», «NIVEL 03») comparten una sola
//     cadena en vez de una copia por elemento.
import { inventoryIdentity } from './inventoryIdentity.js';

const SEPARADOR_INICIAL = /^[\s\-_.]+/;
const COLA_TRAS_GUION = /^.*?\s*[-–—]\s*(.+)$/;
// A partir de aqui ya no se recuerdan mas valores distintos: los que quedan son casi todos unicos
// (marcas, longitudes) y recordarlos costaria mas de lo que ahorra.
const MAX_VALORES_RECORDADOS = 400000;

/** El nombre de la propiedad sin el prefijo redundante de su grupo. */
export function nombreDePropiedad(grupo, nombreCrudo) {
    let nombre = nombreCrudo;
    if (nombre.startsWith(grupo)) {
        const limpio = nombre.slice(grupo.length).replace(SEPARADOR_INICIAL, '');
        if (limpio.length > 0) return limpio;
        return nombre;
    }
    // Civil 3D publica los conjuntos de propiedades como `Pset - Nombre`.
    if (grupo.toUpperCase() === 'PROPERTY SETS') {
        const cola = nombre.match(COLA_TRAS_GUION);
        if (cola) return cola[1];
    }
    return nombre;
}

/** El valor de una propiedad como texto, sin perder `0` ni `false`. */
export function valorDePropiedad(bruto) {
    if (Array.isArray(bruto)) {
        return bruto.map(x => String(x ?? '').trim()).filter(Boolean).join(', ');
    }
    return String(bruto).trim();
}

/**
 * Un normalizador que recibe las filas del servidor de una en una.
 * `fila(node)` añade la fila normalizada; `fin()` devuelve `{ mappedData, schemaMap }`,
 * lo mismo que daba normalizar la lista entera.
 * `valores` (opcional): el mapa valor -> cadena única, para COMPARTIRLO entre varios normalizadores (uno por modelo,
 * lib/inventarioPorModelo.js): el mismo texto en dos modelos sigue siendo una sola cadena en memoria.
 */
export function crearNormalizador(normalizeRevitCategory, { valores = new Map() } = {}) {
    const schemaMap = {};
    const mappedData = [];
    const porGrupo = new Map();      // grupo -> Map(nombre crudo -> { nombre, clave })

    const propiedadDe = (grupo, nombreCrudo) => {
        let delGrupo = porGrupo.get(grupo);
        if (!delGrupo) { delGrupo = new Map(); porGrupo.set(grupo, delGrupo); }
        let propiedad = delGrupo.get(nombreCrudo);
        if (!propiedad) {
            const nombre = nombreDePropiedad(grupo, nombreCrudo);
            propiedad = { nombre, clave: grupo + '::' + nombre };
            delGrupo.set(nombreCrudo, propiedad);
        }
        return propiedad;
    };
    const unica = valor => {
        const ya = valores.get(valor);
        if (ya !== undefined) return ya;
        if (valores.size < MAX_VALORES_RECORDADOS) valores.set(valor, valor);
        return valor;
    };

    // FILAS DESDE PLANTILLAS (29-nov-2026, docs/rendimiento/18). Antes cada fila se construía clave a clave (con ~384
    // claves V8 la deja en modo DICCIONARIO: lenta y ~7 veces más pesada) y `withInventoryIdentity` la copiaba con
    // `{ ...row }`, que es lo que la dejaba compacta. Medido con 150.000 piezas: la mitad de la carga era construir
    // cada fila dos veces. Ahora la fila se arma primero como dos listas (claves en orden de inserción y valores),
    // se busca la PLANTILLA de esa forma (las piezas de un mismo tipo comparten claves), la fila nace como copia de
    // la plantilla (compacta, forma compartida) y se rellenan sus valores sin añadir claves. Sin generar código.
    // Resultado IDÉNTICO al de antes: mismas claves en el mismo orden (las numéricas primero, como en cualquier
    // objeto), mismos valores, mismo esquema, mismas reglas de homónimos y de identidad (banco
    // `pruebas/inventoryNormalizers.plantillas.prueba.mjs`, juez: el normalizador anterior).
    const claves = [], valoresFila = [], posicion = new Map();
    const poner = (k, v) => {
        if (k === '__proto__') return;   // en un objeto, asignar una cadena a __proto__ no crea ninguna clave
        const i = posicion.get(k);
        if (i === undefined) { posicion.set(k, claves.length); claves.push(k); valoresFila.push(v); }
        else valoresFila[i] = v;
    };
    const leer = k => { const i = posicion.get(k); return i === undefined ? undefined : valoresFila[i]; };

    // Plantillas por forma: cada clave tiene un número; la forma (lista de números) da una huella; en la huella
    // pueden coincidir formas distintas, así que se comprueba la lista entera antes de usar una plantilla.
    const idDeClave = new Map();
    const plantillas = new Map();   // huella -> [{ ids, plantilla }]
    const ids = [];
    const plantillaDeLaFila = () => {
        ids.length = 0;
        let h1 = 2166136261, h2 = 5381;
        for (const k of claves) {
            let id = idDeClave.get(k);
            if (id === undefined) { id = idDeClave.size; idDeClave.set(k, id); }
            ids.push(id);
            h1 = Math.imul(h1 ^ id, 16777619);
            h2 = (Math.imul(h2, 33) + id) | 0;
        }
        const huella = (h1 >>> 0) * 4294967296 + (h2 >>> 0) + ids.length;
        let candidatas = plantillas.get(huella);
        if (candidatas) {
            for (const c of candidatas) {
                if (c.ids.length !== ids.length) continue;
                let misma = true;
                for (let i = 0; i < ids.length; i++) if (c.ids[i] !== ids[i]) { misma = false; break; }
                if (misma) return c.plantilla;
            }
        } else {
            candidatas = [];
            plantillas.set(huella, candidatas);
        }
        const borrador = {};
        for (const k of claves) borrador[k] = undefined;
        const plantilla = { ...borrador };   // la copia es la compacta; las filas se copian de ella
        candidatas.push({ ids: Int32Array.from(ids), plantilla });
        return plantilla;
    };

    const fila = node => {
        claves.length = 0; valoresFila.length = 0; posicion.clear();
        poner('dbId', node.external_id);
        poner('model_urn', node.model_urn);
        poner('source_urn', node.source_urn || node.model_urn);
        poner('Name', node.name);
        poner('Material', node.material || '');
        poner('Status', node.installation_status || '');
        poner('Vaciado_Nro', node.vaciado_nro || '');
        if (node.properties && typeof node.properties === 'object') {
            for (const [grupo, contenido] of Object.entries(node.properties)) {
                if (typeof contenido !== 'object' || contenido === null) continue;
                for (const [nombreCrudo, bruto] of Object.entries(contenido)) {
                    const { nombre, clave } = propiedadDe(grupo, nombreCrudo);
                    const valor = unica(valorDePropiedad(bruto));
                    // La clave cualificada es la identidad de la propiedad: se
                    // escribe siempre, sin que otro grupo pueda pisarla.
                    poner(clave, valor);
                    // El nombre suelto se conserva para los consumidores que aun
                    // lo leen. Aqui si puede haber choque entre grupos, y por eso
                    // no es la identidad: se respeta la regla anterior de no
                    // sustituir un valor con uno vacio.
                    const anterior = posicion.get(nombre);
                    if (valor !== '' || anterior === undefined || valoresFila[anterior] === '') {
                        poner(nombre, valor);
                    }
                    if (!schemaMap[clave]) {
                        schemaMap[clave] = {
                            id: clave,
                            name: nombre,
                            category: grupo,
                            group: 'text',
                            path: grupo + ' ▸ ' + nombre,
                        };
                    }
                }
            }
        }
        const categoria = node.properties?.['__category__']?.['__category__']
            || leer('__category__')
            || '(Unassigned)';
        poner('Revit Category', normalizeRevitCategory(categoria));
        // La identidad, como `withInventoryIdentity` (lib/inventoryIdentity.js) y en su mismo orden: se aplica la
        // ÚLTIMA, para que una propiedad BIM llamada scope_id/external_id no sustituya a los metadatos.
        poner('dbId', node.external_id);
        poner('external_id', node.external_id);
        poner('scope_id', node.scope_id);
        poner('source_lineage', node.source_lineage);
        poner('source_urn', node.source_urn || node.model_urn);
        poner('model_urn', node.model_urn);
        poner('element_key', node.element_key);
        const identidad = inventoryIdentity({ scope_id: leer('scope_id'), source_lineage: leer('source_lineage'),
            external_id: leer('external_id'), element_key: leer('element_key') });
        if (identidad) poner('element_key', JSON.stringify(Object.values(identidad)));
        const row = { ...plantillaDeLaFila() };
        for (let i = 0; i < claves.length; i++) row[claves[i]] = valoresFila[i];
        mappedData.push(row);
    };

    return { fila, fin: () => resultadoDe(mappedData, schemaMap) };
}

// EL UNICO RETORNO del normalizador. Por aqui sale el inventario llegue la lista entera o fila a fila:
// el banco `filtersCore.interaccionesIntegradas` lo muta para demostrar que sigue siendo uno solo.
function resultadoDe(mappedData, schemaMap) {
    return { mappedData, schemaMap };
}

function normalizarInventario(dbData, normalizeRevitCategory) {
    const normalizador = crearNormalizador(normalizeRevitCategory);
    for (const node of (dbData || [])) normalizador.fila(node);
    return normalizador.fin();
}

export function normalizeInventoryPreload(dbData, normalizeRevitCategory) {
    return normalizarInventario(dbData, normalizeRevitCategory);
}

export function normalizeInventoryRefresh(dbData, normalizeRevitCategory) {
    return normalizarInventario(dbData, normalizeRevitCategory);
}
