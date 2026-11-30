// El linaje de un URN de APS: el documento, que no cambia al versionar.
// Se reutiliza el derivador que ya existe en vez de escribir otro.
import { linajeDeUrn } from '../../lib/savedViewV2.js';
import { knownPropertyNames, legacyAliasAllowed } from '../../lib/filterPropertyIdentity.js';
import { inventoryRowKey, clavesEscritasEnSitio } from '../../lib/inventoryIdentity.js';
import { huellaDeMapaInmutable } from '../../lib/fotoDeRosetta.js';

/**
 * Encuentra todos los nodos hoja en el árbol del modelo.
 * @param {Autodesk.Viewing.Model} model El modelo del visor.
 * @returns {Promise<number[]>} Una promesa que se resuelve con un array de IDs de nodos hoja.
 */
export function findLeafNodes(model) {
    return new Promise((resolve, reject) => {
        model.getObjectTree((tree) => {
            const leaves = [];
            tree.enumNodeChildren(tree.getRootId(), (dbId) => {
                if (tree.getChildCount(dbId) === 0) {
                    leaves.push(dbId);
                }
            }, true /* recursive */);
            resolve(leaves);
        }, (code, msg) => {
            reject(new Error(msg));
        });
    });
}

/**
 * Obtiene propiedades para un conjunto de IDs de base de datos, con un filtro de propiedades.
 * @param {Autodesk.Viewing.Model} model El modelo del visor.
 * @param {number[]} dbIds Array de IDs de base de datos.
 * @param {string[]} propFilter Array de nombres de propiedades a obtener.
 * @returns {Promise<any[]>} Una promesa que se resuelve con un array de objetos de propiedades.
 */
export function getBulkProperties(model, dbIds, propFilter = []) {
    return new Promise((resolve, reject) => {
        const options = propFilter && propFilter.length ? { propFilter } : {};
        model.getBulkProperties(dbIds, options, resolve, reject);
    });
}

/**
 * Limita la ejecución de una función a una vez cada X milisegundos.
 * @param {Function} func La función a ejecutar.
 * @param {number} delay El tiempo de espera en milisegundos.
 * @returns {Function} La función "throttled".
 */
export function throttle(func, delay) {
    let inProgress = false;
    return (...args) => {
        if (inProgress) {
            return;
        }
        inProgress = true;
        setTimeout(() => {
            func(...args);
            inProgress = false;
        }, delay);
    };
}

/**
 * Retrasa la ejecución de una función hasta que hayan pasado X milisegundos sin que se llame.
 * @param {Function} func La función a ejecutar.
 * @param {number} delay El tiempo de espera en milisegundos.
 * @returns {Function} La función "debounced".
 */
export function debounce(func, delay) {
    let timeout = null;
    return (...args) => {
        clearTimeout(timeout);
        timeout = setTimeout(() => func(...args), delay);
    };
}

/**
 * Intenta obtener una propiedad de un objeto, probando varios alias y normalizando los nombres.
 * @param {object} record El objeto del que obtener la propiedad.
 * @param {...string} aliases Los posibles nombres (alias) de la propiedad.
 * @returns {any|null} El valor de la propiedad o null si no se encuentra.
 */
export function tryGetProperty(record, ...aliases) {
    for (const alias of aliases) {
        if (record.properties) {
            for (const prop of record.properties) {
                if (prop.displayName && alias && prop.displayName.toLowerCase().replace(/\s/g, '') === alias.toLowerCase().replace(/\s/g, '')) {
                    return prop.displayValue;
                }
            }
        }
    }
    return null;
}

/**
 * Calcula dinámicamente los Filter Buckets usando PropertyDatabase (Native APS C++ Worker)
 * Extrae y cruza los valores en memoria aislada, devolviendo un objeto serializado ligero.
 * @param {Autodesk.Viewing.Model} model 
 * @param {string[]} filterProperties - Propiedades activas a agrupar
 * @param {Object} filterSelections - Filtros activos
 * @returns {Promise<Object>}
 */
export function calculateDynamicFilterBucketsNative(model, filterProperties, filterSelections = {}) {
    return new Promise((resolve, reject) => {
        model.getPropertyDb().executeUserFunction(function(pdb, args) {
            const metas = args.filterProperties;
            const selections = args.filterSelections;
            const modelUrn = args.modelUrn;
            
            // 1. Pre-construir los mapas de selección para búsqueda O(1)
            const selMaps = {};
            let hasAnySelection = false;
            for(let propId in selections) {
                if (selections[propId] && selections[propId].length > 0) {
                    selMaps[propId] = {};
                    selections[propId].forEach(function(val) {
                        selMaps[propId][val] = true;
                    });
                    hasAnySelection = true;
                }
            }

            // 2. Preparar los buckets de salida
            const bucketMaps = {};
            metas.forEach(function(meta) { bucketMaps[meta] = {}; });
            
            let dbId = 1;
            const maxId = pdb.getObjectCount();
            
            // 2.5 Pre-cache attribute definitions safely
            const attrDefs = {};
            pdb.enumAttributes(function(attrId, attrDef) {
                attrDefs[attrId] = attrDef;
            });
            
            // 3. Iteración Unificada O(N) sobre toda la geometría
            const globalValidDbIds = []; // Matriz global de intersección
            
            for (; dbId < maxId; dbId++) {
                
                // Extraer propiedades de este elemento
                const elemProps = {};
                var hasAnyProp = false;
                pdb.enumObjectProperties(dbId, function(attrId, valId) {
                    hasAnyProp = true;
                    const attrDef = attrDefs[attrId];
                    if(!attrDef) return;
                    
                    var propName = attrDef.name || 'Unnamed';
                    var propCategory = attrDef.category || 'General';
                    // Civil 3D: strip redundant group prefix (hyphen, en-dash, em-dash)
                    if (propName.indexOf(propCategory) === 0) {
                        var cleaned = propName.substring(propCategory.length).replace(/^[\s\-\_\.]+/, '');
                        if (cleaned.length > 0) propName = cleaned;
                    } else if (propCategory.toUpperCase() === 'PROPERTY SETS' && propName.match(/^.*?\s*[\-\u2013\u2014]\s*(.+)$/)) {
                        propName = propName.match(/^.*?\s*[\-\u2013\u2014]\s*(.+)$/)[1];
                    }
                    var key = propCategory + '::' + propName;
                    
                    if(bucketMaps[key]) {
                        let val = pdb.getAttrValue(attrId, valId);
                        if(val !== null && val !== undefined) {
                            elemProps[key] = String(val).trim();
                        }
                    }
                });

                // --- (Unassigned): Para elementos reales con propiedades pero sin la propiedad tracked ---
                if (hasAnyProp) {
                    metas.forEach(function(propId) {
                        if (!elemProps[propId]) {
                            elemProps[propId] = '(Unassigned)';
                        }
                    });
                }

                // --- ¿Pasa este dbId la validación estricta AND de todas las categorías? ---
                let passesAllFilters = true;
                if (hasAnySelection) {
                    for(let selPropId in selMaps) {
                        const eVal = elemProps[selPropId];
                        if(!eVal || !selMaps[selPropId][eVal]) {
                            passesAllFilters = false;
                            break;
                        }
                    }
                }
                if (hasAnySelection && passesAllFilters) {
                    globalValidDbIds.push({ id: parseInt(dbId, 10), modelUrn: modelUrn });
                }
                // --- FIN ---

                // Inyectar a los buckets si el valor existe
                for(let propId in elemProps) {
                    const val = elemProps[propId];
                    if(!val) continue;

                    // Lógica de Facetas Cruzadas:
                    // Si el elemento es válido, suma a TODOS sus properties.
                    // PERO, para permitir seleccionar múltiples de la misma categoría (OR restrictivo), 
                    // la validación de facetas requiere ignorar la selección de su *misma* categoría.
                    
                    let passesFacet = true;
                    if (hasAnySelection) {
                        for(let selPropId in selMaps) {
                            if (selPropId === propId) continue; // Ignora filtro de la propia categoría
                            const eVal = elemProps[selPropId];
                            if(!eVal || !selMaps[selPropId][eVal]) {
                                passesFacet = false;
                                break;
                            }
                        }
                    }

                    if (passesFacet) {
                        if(!bucketMaps[propId][val]) {
                            bucketMaps[propId][val] = { count: 0, dbIds: [] };
                        }
                        bucketMaps[propId][val].count++;
                        // Anexamos el formato correcto compatible con el resto de la UI
                        bucketMaps[propId][val].dbIds.push({ id: dbId, modelUrn: modelUrn });
                    }
                }
            }
            
            // 4. Formatear salida estructurada para el componente de React TandemFilterPanel
            const result = {};
            metas.forEach(function(propId) {
                const map = bucketMaps[propId];
                const values = [];
                for(let val in map) {
                    values.push({
                         value: val,
                         count: map[val].count,
                         dbIds: map[val].dbIds
                    });
                }
                
                values.sort(function(a, b) {
                     var aIsUnassigned = (a.value === '(Unassigned)' || a.value === 'Unassigned' || a.value === 'Sin asignar');
                     var bIsUnassigned = (b.value === '(Unassigned)' || b.value === 'Unassigned' || b.value === 'Sin asignar');
                     if (aIsUnassigned && !bIsUnassigned) return 1;
                     if (!aIsUnassigned && bIsUnassigned) return -1;

                     if (b.count === a.count) return a.value.localeCompare(b.value);
                     return b.count - a.count;
                });
                
                let total = 0;
                values.forEach(function(entry) { total += entry.count; });
                
                // Fake Meta structure to satisfy frontend expected data
                const fakeMeta = {
                    id: propId,
                    name: propId.split('::')[1] || propId,
                    category: propId.split('::')[0] || 'General'
                };

                result[propId] = {
                    meta: fakeMeta,
                    total: total,
                    values: values
                };
            });
            return {
                buckets: result,
                globalValidDbIds: hasAnySelection ? globalValidDbIds : [] 
            };
            
        }, { 
            filterProperties, 
            filterSelections, 
            modelUrn: typeof model.getData === 'function' ? model.getData().urn : 'unknown'
        })
        .then(resolve)
        .catch(reject);
    });
}

/**
 * Extrae solo los valores de CodigoDePartida y NombreDePartida.
 */
export function extractPartidasNative(model) {
    if(!model.getPropertyDb()) return Promise.resolve([]);
    return new Promise((resolve) => {
        model.getPropertyDb().executeUserFunction(function(pdb) {
            const attrDefs = {};
            pdb.enumAttributes(function(attrId, attrDef) {
                attrDefs[attrId] = attrDef.name;
            });

            const partidaMap = {};
            let dbId = 1;
            const maxId = pdb.getObjectCount();
            
            for (; dbId < maxId; dbId++) {
                let code = '';
                let name = '';
                pdb.enumObjectProperties(dbId, function(propId, valId) {
                    const propName = attrDefs[propId];
                    if (propName === '03_05_DSI_CodigoDePartida') {
                        let val = pdb.getAttrValue(propId, valId);
                        if(val !== null && val !== undefined) {
                            code = String(val).trim();
                        }
                    }
                    if (propName === '03_04_DSI_NombreDePartida' || propName === 'Name' || propName === 'name') {
                        if(!name) { // take first available name if multiple exist
                            let val = pdb.getAttrValue(propId, valId);
                            if(val !== null && val !== undefined) {
                                name = String(val).trim();
                            }
                        }
                    }
                });

                if (code) {
                    if (!partidaMap[code]) {
                        partidaMap[code] = { code: code, name: name, count: 0 };
                    }
                    partidaMap[code].count++;
                    if (!partidaMap[code].name && name) {
                        partidaMap[code].name = name;
                    }
                }
            }
            
            const result = [];
            for (let c in partidaMap) {
                result.push(partidaMap[c]);
            }
            return result.sort(function(a,b){return a.code.localeCompare(b.code)});
        })
        .then(resolve)
        .catch(() => resolve([]));
    });
}

/**
 * Recopila todas las categorías y nombres de propiedades existentes.
 * Se utiliza para popular el FilterConfigurator asíncronamente.
 */
export function extractSchemaNative(model) {
    if(!model.getPropertyDb()) return Promise.resolve([]);
    return new Promise((resolve) => {
        model.getPropertyDb().executeUserFunction(function(pdb) {
            const schemaMap = {};
            pdb.enumAttributes(function(attrId, attrDef) {
                var category = attrDef.category || 'General';
                var name = attrDef.name || 'Unnamed';
                if(name.startsWith('__')) return; // ignore internal attributes
                // Civil 3D: strip redundant group prefix (hyphen, en-dash, em-dash)
                if (name.indexOf(category) === 0) {
                    var cleanedName = name.substring(category.length).replace(/^[\s\-\_\.]+/, '');
                    if (cleanedName.length > 0) name = cleanedName;
                } else if (category.toUpperCase() === 'PROPERTY SETS' && name.match(/^.*?\s*[\-\u2013\u2014]\s*(.+)$/)) {
                    name = name.match(/^.*?\s*[\-\u2013\u2014]\s*(.+)$/)[1];
                }
                var key = category + '::' + name;
                if(!schemaMap[key]) {
                    schemaMap[key] = {
                        id: key,
                        name: name,
                        category: category,
                        group: attrDef.dataTypeContext,
                        path: category + ' ▸ ' + name
                    };
                }
            });
            const result = [];
            for(let key in schemaMap) result.push(schemaMap[key]);
            
            // agrupar por categoría
            const grouped = {};
            result.forEach(prop => {
                const label = prop.category;
                if(!grouped[label]) grouped[label] = [];
                grouped[label].push(prop);
            });
            
            return result; // Flat list is what filter configurator uses essentially
        })
        .then(schemaList => {
             // App.jsx needs uniqueProps values. We just emit them.
             resolve(schemaList.sort((a,b) => a.category.localeCompare(b.category) || a.name.localeCompare(b.name)));
        })
        .catch(() => resolve([]));
    });
}

// ── FacetIndex: índice normalizado en memoria (fluidez tipo Tandem) ─────────
// El costo real del filtrado NO es la lógica facetada, es re-normalizar el
// inventario completo (String.replace de URNs, aplanar arrays, resolver rosetta)
// en CADA clic. Eso lo hacemos UNA sola vez y lo cacheamos: cada toggle solo
// recorre filas ya normalizadas y hace intersecciones. Misma semántica exacta.
// Exportados para que `lib/preflightFiltros.js` valide una Saved View con las
// MISMAS reglas con las que aqui se construyen los buckets. Duplicarlas alli
// habria sido garantizar que un dia divergen y la vista se valide contra una
// verdad distinta de la que luego se aplica. No cambia nada de este modulo.
export const _safeUrn = (u) => String(u ?? '').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
export const _normVal = (raw) => Array.isArray(raw)
    ? raw.map(x => String(x ?? '').trim()).filter(Boolean).join(', ')
    : String(raw ?? '').trim();

let _facetCache = { revision: null, allData: null, rosettaFp: '', prepared: null };

// Huella de la rosetta: window.rosettaToDbId se MUTA en el mismo objeto cuando
// cada modelo termina de indexar (el pesado llega al final). Comparar solo la
// referencia dejaba el índice SIN los elementos de los modelos tardíos
// (p. ej. ENCOFRADO: sin categoría y sin coloreo hasta refrescar la página).
const _rosettaFingerprint = (r) => {
    // Exact content, including full source and externalId. A length/hash of
    // names cannot distinguish {a:1} from {b:1}. Order differences may cause
    // a harmless rebuild, but distinct mappings must never reuse an index.
    // Un mapa de una FOTO de Filtros (lib/fotoDeRosetta.js) está congelado: su identidad es su contenido y sirve de
    // huella sin serializarlo (29-nov-2026, docs/rendimiento/17, F1.4: 155 ms de cada clic con 150.000 piezas).
    return JSON.stringify(Object.entries(r || {}).map(([urn, mapping]) => {
        const inmutable = huellaDeMapaInmutable(mapping);
        return inmutable ? [urn, inmutable] : [urn, Object.entries(mapping || {})];
    }));
};

// LOS NOMBRES DE PROPIEDAD, POR MODELO (29-nov-2026, docs/visor/78; Filters reabierto con autorización del dueño).
// `knownPropertyNames` recorría todas las claves de todas las filas en cada índice nuevo: 0,9–1,4 s con las 151.000
// piezas del hospital, una vez por cada modelo que se carga o descarga. Las claves de las filas de un modelo se
// recuerdan por su tramo (lib/inventarioPorModelo.js) mientras sus filas sean LAS MISMAS (se comprueba fila a fila por
// identidad: una edición de la rejilla crea filas nuevas y ese modelo se vuelve a mirar). Las claves que alguien
// escribe en sitio (inventoryIdentity.declararClavesEscritasEnSitio: los campos derivados de la Planilla) no se
// recuerdan: se buscan en las filas cada vez. Mismo resultado: el mismo conjunto de claves, y los nombres solo se usan
// por pertenencia (`legacyAliasAllowed`), no por orden.
// Solo se guardan los modelos de la lista actual: guardar las filas de un modelo descargado impediría liberar su
// memoria (y no serviría: al volver a cargarlo, sus filas son objetos nuevos).
const _clavesPorTramo = new Map();   // clave del tramo -> { filas: [referencias], claves: Set }
// Las filas preparadas de cada tramo (ver `_buildFacetIndex`). Mismas reglas que la de nombres: solo los modelos de la
// lista actual.
const _filasPorTramo = new Map();    // clave del tramo -> { filas, resultados, dependencias }
const SIN_RESOLVER = 1, PREPARADA = 3;
/** Para las pruebas: de qué tramos se guardan filas preparadas. */
export const _tramosConFilasPreparadas = () => [..._filasPorTramo.keys()];
/** Para las pruebas: de qué tramos se guardan claves (y con ellas, referencias a sus filas). */
export const _tramosConClavesGuardadas = () => [..._clavesPorTramo.keys()];

function _tramosValidos(allData, tramos) {
    if (!Array.isArray(tramos) || !tramos.length) return false;
    let esperado = 0;
    for (const t of tramos) {
        if (!t || typeof t.clave !== 'string' || t.desde !== esperado || !(t.hasta > t.desde)) return false;
        esperado = t.hasta;
    }
    return esperado === allData.length;
}

export function _nombresDePropiedad(allData, tramos) {
    if (!_tramosValidos(allData, tramos)) return knownPropertyNames(allData);
    const enSitio = clavesEscritasEnSitio();
    const claves = new Set();
    for (const t of tramos) {
        let b = _clavesPorTramo.get(t.clave);
        const n = t.hasta - t.desde;
        let mismas = !!b && b.filas.length === n;
        for (let i = 0; mismas && i < n; i++) if (b.filas[i] !== allData[t.desde + i]) mismas = false;
        if (!mismas) {
            const propias = new Set();
            for (let i = t.desde; i < t.hasta; i++) for (const k of Object.keys(allData[i] || {})) if (!enSitio.has(k)) propias.add(k);
            b = { filas: allData.slice(t.desde, t.hasta), claves: propias };
        }
        _clavesPorTramo.set(t.clave, b);
        for (const k of b.claves) claves.add(k);
    }
    const vigentes = new Set(tramos.map(t => t.clave));
    for (const clave of [..._clavesPorTramo.keys()]) if (!vigentes.has(clave)) _clavesPorTramo.delete(clave);
    for (const k of enSitio) {
        for (let i = 0; i < allData.length; i++) if (Object.hasOwn(allData[i] || {}, k)) { claves.add(k); break; }
    }
    return knownPropertyNames([], [...claves]);
}

function _buildFacetIndex(allData, rosettaToExtIdReversed, tramos = null) {
    // POR LINAJE, NO POR "EL PRIMERO QUE LO TENGA".
    //
    // Antes habia un fallback global externalId -> {dbId, urn} que se quedaba
    // con el PRIMER modelo cargado que tuviera ese externalId. Existia por un
    // motivo real --el source_urn guardado deja de coincidir en cuanto se sube
    // una revision, porque el URN de APS lleva la version pegada-- pero la cura
    // cruzaba Sources: un elemento de un documento acababa resuelto contra otro,
    // incluso contra uno que el usuario habia ocultado. Lo que no cambia al
    // versionar es el LINAJE, asi que el respaldo se hace por documento y, si el
    // documento no esta cargado, no se resuelve nada.
    const byLinaje = new Map();
    if (rosettaToExtIdReversed) {
        for (const loadedUrn in rosettaToExtIdReversed) {
            const linaje = linajeDeUrn(loadedUrn);
            if (!linaje) continue;
            // Dos versiones del mismo documento cargadas a la vez no se
            // distinguen por linaje: eso es ambiguedad, y no se elige ninguna.
            byLinaje.set(linaje, byLinaje.has(linaje) ? null
                : { mapping: rosettaToExtIdReversed[loadedUrn], urn: loadedUrn });
        }
    }

    // COLUMNAS BAJO DEMANDA (29-nov-2026, docs/rendimiento/12, F1.3). Antes se normalizaban AQUI todas las columnas de
    // todas las filas (un Map por fila) y se anotaba en que modelos existia cada una: con el PL de Sechura, 52.000 filas
    // × 384 claves = 20 millones de entradas, varios segundos con la pantalla congelada al abrir Filtros, para consultar
    // despues solo las 2-3 columnas del panel. Ahora la fila preparada guarda su fila y cada columna se prepara la
    // primera vez que se pide (`valor`, `urnsConValor`) y queda en cache hasta que el indice se reconstruye. Misma
    // semantica exacta que el Map de antes: claves propias, sin dbId/source_urn/model_urn, valor normalizado no vacio.
    const EXCLUIDAS = new Set(['dbId', 'source_urn', 'model_urn']);
    // preparedRows: solo filas que resuelven en rosetta (las que producían buckets).
    const rows = [];
    const unresolved = [];
    const vistos = new Set();

    // LAS FILAS PREPARADAS, POR MODELO (29-nov-2026, docs/visor/78). Resolver cada fila contra la Rosetta y calcular su
    // `rowKey` costaba ~0,5 s con 151.000 piezas en CADA índice nuevo, aunque solo hubiera cambiado un modelo. Por cada
    // tramo (las filas de un modelo, lib/inventarioPorModelo.js) se recuerda lo que salió de cada fila —no participa,
    // sin resolver o fila preparada— y se reutiliza si son LAS MISMAS filas (identidad, una a una)
    // y la Rosetta de la que dependió es la MISMA (el mapa de su URN y el del respaldo por linaje, por identidad: la
    // foto de Filtros reutiliza el mapa de un modelo que no cambió, lib/fotoDeRosetta.js). Después se recorren los
    // resultados EN ORDEN con un único `vistos`, como el bucle de siempre: un elemento repetido cuenta una vez.
    const resultadoDeFila = (row) => {
        const extId = row.dbId;
        const rawUrn = row.source_urn || row.model_urn;
        const safeUrn = _safeUrn(rawUrn);

        // Resolver dbId del viewer (rosetta directa o fallback global)
        //
        // LA COMPROBACION DE null NO ES DEFENSIVA POR SI ACASO: treinta lineas
        // mas arriba, al construir `globalExtIdLookup`, ESTA MISMA variable se
        // comprueba con `if (rosettaToExtIdReversed)`. O sea que ya se sabia
        // que podia venir vacia; aqui se olvido. Cuando pasaba, reventaba con
        // "Cannot read properties of null (reading '<urn>')" y la promesa se
        // quedaba sin capturar. Visto en la consola del enlace compartido, pero
        // no es exclusivo de el: le pasa a cualquiera que llegue aqui antes de
        // que la rosetta este lista.
        //
        // Sin rosetta no hay nada que mapear, asi que cada fila cae al fallback
        // global -- vacio en ese caso -- y se descarta con el `continue` de
        // abajo. Ninguna fila inventada.
        const urnDict = rosettaToExtIdReversed
            && (rosettaToExtIdReversed[rawUrn] || rosettaToExtIdReversed[safeUrn]);
        let viewerDbId;
        let effectiveModelUrn = safeUrn;
        if (urnDict && Object.hasOwn(urnDict, extId)) {
            viewerDbId = urnDict[extId];
        } else {
            const linaje = linajeDeUrn(rawUrn);
            const mismoDocumento = linaje ? byLinaje.get(linaje) : null;
            if (mismoDocumento && Object.hasOwn(mismoDocumento.mapping, extId)) {
                viewerDbId = mismoDocumento.mapping[extId];
                effectiveModelUrn = _safeUrn(mismoDocumento.urn);
            } else {
                const nodeType = row._nodeType || row['__node__::__node_type__'] || row.__node_type__;
                if ((urnDict || mismoDocumento) && (!nodeType || nodeType === 'instance'))
                    return { tipo: SIN_RESOLVER, urn: _safeUrn(mismoDocumento?.urn || rawUrn) };
                return null; // no existe en ningún modelo cargado → no participa
            }
        }
        if (!Number.isFinite(Number(viewerDbId))) return { tipo: SIN_RESOLVER, urn: effectiveModelUrn };

        // UN ELEMENTO CUENTA UNA VEZ. El inventario puede traer la misma fila
        // repetida --un refresco solapado, una reextraccion-- y contar por fila
        // inflaba los contadores y devolvia el mismo dbId dos veces en las
        // coincidencias. La identidad es (documento, externalId): dos Sources
        // distintas que compartan externalId siguen siendo dos elementos.
        return { tipo: PREPARADA, clave: safeUrn + '\u0000' + extId, preparada: {
            externalId: String(extId),
            rowKey: inventoryRowKey(row),
            row,
            viewerDbId,
            effectiveModelUrn,
            rawUrn,
            safeUrn,
            sourceVal: String(rawUrn).trim(),
        } };
    };
    // De qué partes de la Rosetta depende el resultado de una fila: el mapa de su URN y el respaldo de su linaje.
    const dependenciaDe = (row) => {
        const rawUrn = row.source_urn || row.model_urn;
        const urnDict = rosettaToExtIdReversed
            && (rosettaToExtIdReversed[rawUrn] || rosettaToExtIdReversed[_safeUrn(rawUrn)]);
        const linaje = linajeDeUrn(rawUrn);
        const respaldo = linaje ? byLinaje.get(linaje) : null;
        return { rawUrn, urnDict: urnDict || null, respaldoMapa: respaldo ? respaldo.mapping : respaldo ?? null,
                 respaldoUrn: respaldo ? respaldo.urn : null };
    };
    const mismaDependencia = (d) => {
        const ahora = dependenciaDe({ source_urn: d.rawUrn });
        return ahora.urnDict === d.urnDict && ahora.respaldoMapa === d.respaldoMapa && ahora.respaldoUrn === d.respaldoUrn;
    };
    const resultadosDeTramo = (desde, hasta) => {
        const resultados = [], dependencias = new Map();
        for (let i = desde; i < hasta; i++) {
            const row = allData[i];
            const rawUrn = row.source_urn || row.model_urn;
            if (!dependencias.has(rawUrn)) dependencias.set(rawUrn, dependenciaDe(row));
            resultados.push(resultadoDeFila(row));
        }
        return { filas: allData.slice(desde, hasta), resultados, dependencias: [...dependencias.values()] };
    };
    let partes;
    if (_tramosValidos(allData, tramos)) {
        partes = tramos.map(t => {
            const b = _filasPorTramo.get(t.clave);
            const n = t.hasta - t.desde;
            let vale = !!b && b.filas.length === n && b.dependencias.every(mismaDependencia);
            for (let i = 0; vale && i < n; i++) if (b.filas[i] !== allData[t.desde + i]) vale = false;
            const parte = vale ? b : resultadosDeTramo(t.desde, t.hasta);
            _filasPorTramo.set(t.clave, parte);
            return parte;
        });
        const vigentes = new Set(tramos.map(t => t.clave));
        for (const clave of [..._filasPorTramo.keys()]) if (!vigentes.has(clave)) _filasPorTramo.delete(clave);
    } else {
        partes = [{ resultados: allData.map(resultadoDeFila) }];
    }
    for (const { resultados } of partes) {
        for (const r of resultados) {
            if (!r) continue;
            if (r.tipo === SIN_RESOLVER) { unresolved.push(r.urn); continue; }
            if (vistos.has(r.clave)) continue;
            vistos.add(r.clave);
            rows.push(r.preparada);
        }
    }

    // `Map` y no un objeto para los VALORES: un elemento cuyo valor es `constructor`, `toString` o `__proto__` es un
    // elemento normal, y con un objeto plano esos nombres caen en Object.prototype. Aqui las claves son las columnas
    // (nombres de propiedad), y los valores se guardan en arrays por indice de fila preparada.
    const columnas = new Map();      // columna -> [valor normalizado o undefined, por fila preparada]
    const urnsPorColumna = new Map(); // columna -> Set(safeUrn) donde el parametro EXISTE en alguna fila (todas)
    const valor = (k, i) => {
        if (EXCLUIDAS.has(k)) return undefined;
        let col = columnas.get(k);
        if (!col) {
            col = new Array(rows.length);
            for (let j = 0; j < rows.length; j++) {
                const fila = rows[j].row;
                if (!Object.hasOwn(fila, k)) continue;
                const v = _normVal(fila[k]);
                if (v) col[j] = v;
            }
            columnas.set(k, col);
        }
        return col[i];
    };
    // colUrnsWithValue: por columna, en qué modelos (safeUrn) el parámetro EXISTE.
    // Sirve para distinguir '(Unassigned)' (vacío real) de '(No aplica)' (el modelo
    // ni usa el parámetro). Se computa sobre TODAS las filas (idéntico a antes).
    const urnsConValor = (k) => {
        let scope = urnsPorColumna.get(k);
        if (!scope) {
            scope = new Set();
            if (!EXCLUIDAS.has(k)) {
                for (let j = 0; j < allData.length; j++) {
                    const fila = allData[j];
                    if (!Object.hasOwn(fila, k)) continue;
                    if (_normVal(fila[k])) scope.add(_safeUrn(fila.source_urn || fila.model_urn));
                }
            }
            urnsPorColumna.set(k, scope);
        }
        return scope;
    };
    return { rows, valor, urnsConValor, unresolved, propertyNames: _nombresDePropiedad(allData, tramos) };
}

export function calculateBucketsFromPostgres(allData, filterProperties, filterSelections, rosettaToExtIdReversed, hiddenModelUrns = [], datasetRevision = null, schema = [], tramos = null) {
    // allData is array of objects: { dbId: 'UUID', model_urn: 'URN', <PropName>: 'Value', ... }
    // rosettaToExtIdReversed: URN -> ExternalId -> dbId
    // hiddenModelUrns: array of URNs que el usuario ocultó en Sources (formato React/raw)

    // Índice cacheado: se reconstruye si cambió el inventario o la rosetta.
    // Los toggles de Sources/valores NO lo invalidan.
    // LA REFERENCIA DEL ARRAY NO ES UNA REVISION. El inventario se edita EN
    // SITIO --la rejilla escribe sobre las mismas filas al guardar-- asi que el
    // array seguia siendo el mismo objeto y el indice cacheado devolvia el valor
    // anterior indefinidamente. Ahora la cache exige una revision explicita que
    // el llamador incrementa cuando el dataset cambia; sin revision no se
    // cachea, que es lo correcto para un llamador que no sabe declararla.
    // LA ROSETTA SE COMPARA SOLO POR CONTENIDO. Comparar tambien la referencia
    // no anadia garantia --la huella es el contenido exacto, urn por urn, y el
    // indice depende unicamente de `allData` y de ese contenido-- y en cambio
    // condenaba la cache: el puente entrega un `structuredClone` NUEVO en cada
    // llamada, asi que la referencia nunca coincidia y el indice se reconstruia
    // en CADA clic. Medido en produccion: 1539 ms -> 893 ms.
    const rosettaFp = _rosettaFingerprint(rosettaToExtIdReversed);
    const cacheUtilizable = datasetRevision !== null && datasetRevision !== undefined;
    if (!cacheUtilizable || _facetCache.revision !== datasetRevision
        || _facetCache.allData !== allData
        || _facetCache.rosettaFp !== rosettaFp || !_facetCache.prepared) {
        _facetCache = {
            revision: cacheUtilizable ? datasetRevision : null,
            allData,
            rosettaFp,
            prepared: _buildFacetIndex(allData, rosettaToExtIdReversed, tramos),
        };
    }
    const { rows: preparedRows, valor, urnsConValor } = _facetCache.prepared;

    // Pre-compute safe versions of hidden URNs for fast lookup
    const hiddenSet = new Set();
    (hiddenModelUrns || []).forEach(u => {
        hiddenSet.add(u);
        hiddenSet.add(_safeUrn(u));
    });

    // Preparar buckets vacíos para las propiedades solicitadas (filterProperties)
    // Map, no objeto: la clave es un VALOR del modelo y puede llamarse
    // `constructor` o `__proto__` sin dejar de ser un dato corriente.
    const bucketMaps = new Map();
    const totalMaps = new Map(); // val -> count IGNORANDO selecciones (el "(total)" de Tandem)
    filterProperties.forEach(propId => {
        bucketMaps.set(propId, new Map()); // val -> { count, dbIds: [{id, modelUrn}] }
        totalMaps.set(propId, new Map());
    });

    const hasAnySelection = Object.keys(filterSelections).some(k => filterSelections[k] && filterSelections[k].length > 0);
    const globalValidDbIds = [];
    const matches = [];

    // Valor efectivo de una fila para una propiedad (AUDITORÍA COMPLETA):
    //   valor real (incluye typos)  → su propio bucket
    //   '(Unassigned)'              → vacío real, en modelos que SÍ usan el parámetro
    //   '(No aplica)'               → el modelo vinculado no trae ese parámetro
    // LA CLAVE ES `Grupo::Propiedad`, NO SOLO EL NOMBRE. Dos grupos pueden
    // traer una propiedad homonima --`G1::Estado` y `G2::Estado`-- y buscar por
    // el nombre suelto las fundia en una: la fila solo conservaba un valor y el
    // filtro del otro grupo respondia con el ajeno. Se lee primero la clave
    // cualificada; el nombre suelto queda como compatibilidad para datasets que
    // todavia vengan aplanados, y solo cuando NO hay homonimia entre las
    // propiedades pedidas: si la hay, un valor sin grupo no se atribuye a
    // ninguna, porque no se sabe de cual es.
    const propertyNames = knownPropertyNames([], [...schema, ...filterProperties, ...Object.keys(filterSelections)]);
    for (const [name, ids] of _facetCache.prepared.propertyNames) {
        if (!propertyNames.has(name)) propertyNames.set(name, new Set());
        for (const id of ids) propertyNames.get(name).add(id);
    }
    const getRowValue = (i, r, propId) => {
        if (propId === 'Standard::Sources') return r.sourceVal;
        const cualificado = valor(propId, i);
        if (cualificado) return cualificado;
        const pn = propId.split('::')[1] || propId;
        if (!Object.hasOwn(r.row, propId) && legacyAliasAllowed(propId, propertyNames)) {
            const suelto = valor(pn, i);
            if (suelto) return suelto;
            if (urnsConValor(pn).has(r.safeUrn)) return '(Unassigned)';
        }
        return urnsConValor(propId).has(r.safeUrn) ? '(Unassigned)' : '(No aplica)';
    };

    // Nivel 1: recorrer filas YA normalizadas (sin re-parsear en cada clic)
    for (let i = 0; i < preparedRows.length; i++) {
        const r = preparedRows[i];

        // Excluir elementos de modelos ocultos por Sources
        if (hiddenSet.has(r.rawUrn) || hiddenSet.has(r.safeUrn) || hiddenSet.has(r.effectiveModelUrn)) continue;

        const viewerDbId = r.viewerDbId;
        const effectiveModelUrn = r.effectiveModelUrn;

        // Validar si pasa TODOS los filtros activos
        let passesAllFilters = true;
        if (hasAnySelection) {
            for (let selPropId in filterSelections) {
                const sVals = filterSelections[selPropId];
                if (!sVals || sVals.length === 0) continue;
                if (!sVals.includes(getRowValue(i, r, selPropId))) {
                    passesAllFilters = false;
                    break;
                }
            }
        }

        if (hasAnySelection && passesAllFilters) {
            globalValidDbIds.push({ id: parseInt(viewerDbId, 10), modelUrn: effectiveModelUrn });
        }
        if (passesAllFilters) matches.push({ dbId: Number(viewerDbId),
            externalId: r.externalId, modelUrn: effectiveModelUrn, rowKey: r.rowKey });

        // Construir buckets (Nivel Facetado - OR para sí mismo)
        for (let propId of filterProperties) {
            const val = getRowValue(i, r, propId);
            if (!val) continue;

            // "(total)": universo del valor entre los Sources visibles, sin importar
            // las selecciones activas (el segundo número de Tandem: 445 (2891)).
            const totMap = totalMaps.get(propId);
            totMap.set(val, (totMap.get(val) || 0) + 1);

            let passesFacet = true;
            if (hasAnySelection) {
                for (let selPropId in filterSelections) {
                    if (selPropId === propId) continue; // Faceted OR
                    const sVals = filterSelections[selPropId];
                    if (!sVals || sVals.length === 0) continue;
                    if (!sVals.includes(getRowValue(i, r, selPropId))) {
                        passesFacet = false;
                        break;
                    }
                }
            }

            if (passesFacet) {
                const map = bucketMaps.get(propId);
                let bucket = map.get(val);
                if (!bucket) { bucket = { count: 0, dbIds: [] }; map.set(val, bucket); }
                bucket.count++;
                bucket.dbIds.push({ id: viewerDbId, modelUrn: effectiveModelUrn });
            }
        }
    }

    const result = {};
    filterProperties.forEach(propId => {
        const map = bucketMaps.get(propId) || new Map();
        const totMap = totalMaps.get(propId) || new Map();
        const values = [];
        for (const [val, bucket] of map) {
            values.push({
                 value: val,
                 count: bucket.count,
                 totalCount: totMap.get(val) || bucket.count,
                 dbIds: bucket.dbIds
            });
        }
        
        values.sort(function(a, b) {
             // Orden: valores reales (por conteo) → '(Unassigned)' → '(No aplica)'
             const rank = (v) => (v === '(No aplica)') ? 2
                 : (v === '(Unassigned)' || v === 'Unassigned' || v === 'Sin asignar') ? 1 : 0;
             const ra = rank(a.value);
             const rb = rank(b.value);
             if (ra !== rb) return ra - rb;

             if (b.count === a.count) return a.value.localeCompare(b.value);
             return b.count - a.count;
        });
        
        let total = 0;
        values.forEach(function(entry) { total += entry.count; });
        
        // Fake Meta structure to satisfy frontend expected data
        const fakeMeta = {
            id: propId,
            name: propId.split('::')[1] || propId,
            category: propId.split('::')[0] || 'General'
        };

        result[propId] = {
            meta: fakeMeta,
            total: total,
            values: values
        };
    });

    return { buckets: result, globalValidDbIds, matches,
        coverage: { unresolvedRows: _facetCache.prepared.unresolved.filter(urn => !hiddenSet.has(urn)).length } };
}
