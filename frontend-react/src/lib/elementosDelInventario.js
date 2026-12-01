// UNA FILA POR ELEMENTO DE REVIT (30-nov-2026, docs/visor/81).
//
// En un NWC cada elemento de Revit llega partido en piezas, una por material, y el inventario guarda cada pieza como
// una fila con las propiedades del elemento copiadas: contar filas contaba un elemento 2 o 3 veces (hospital, 4
// modelos: 101.014 filas con código de partida para 77.252 elementos). El extractor apunta en cada pieza a qué
// elemento pertenece (`__node__::__elemento__`, backend/elemento_de_pieza.py, regla del árbol: el nodo más cercano con
// su propio ElementId, sin cruzar a otro RVT vinculado). Aquí la Planilla junta las piezas de cada elemento en UNA fila:
//   - un valor igual en todas sus piezas (todo lo del elemento: partida, longitud, área, volumen…) se toma UNA vez;
//   - uno que cambia entre piezas (lo de la pieza: su nombre, su material) lista sus valores, «A · B», como texto:
//     ni se suma ni se inventa;
//   - la fila del elemento tiene su propia identidad (obra, linaje, externalId del elemento) y sabe cuáles son sus
//     piezas (oculto: no es una columna) para seleccionar en el 3D y para editar.
// Un elemento de una sola pieza, o una fila sin `__elemento__` (modelos aún sin reextraer, RVT, DWG, IFC), queda tal cual.
// Sin React ni visor: pruebas/elementosDelInventario.prueba.mjs.

import { inventoryRevision, clavesEscritasEnSitio } from './inventoryIdentity.js';

export const CLAVE_ELEMENTO = '__node__::__elemento__';
/** Las piezas de una fila de elemento: con símbolo, para que ningún recorrido de claves la vea como columna. */
export const PIEZAS = Symbol('piezas');
const IDENTIDAD = new Set(['dbId', 'external_id', 'element_key']);
const SEPARADOR = ' · ';

const conDato = v => v !== undefined && v !== null && String(v).trim() !== '';

function claveDeGrupo(f) {
    const el = f[CLAVE_ELEMENTO];
    if (typeof el !== 'string' || !el) return null;
    return `${f.source_lineage || f.source_urn || f.model_urn || ''}\u0000${el}`;
}

/** Una columna de la fila del elemento: igual en todas sus piezas, ese valor; si cambia, sus valores listados. */
function unaColumna(fila, piezas, k) {
    if (IDENTIDAD.has(k)) return;
    const v0 = piezas[0][k];
    let igual = true;
    for (let i = 1; i < piezas.length && igual; i++) if (piezas[i][k] !== v0) igual = false;
    if (igual) { if (v0 === undefined) delete fila[k]; else fila[k] = v0; return; }
    fila[k] = [...new Set(piezas.map(p => p[k]).filter(conDato).map(String))].join(SEPARADOR);
}

/** La fila de un elemento a partir de sus piezas (2 o más). */
function filaDeElemento(piezas) {
    const primera = piezas[0];
    const externo = primera[CLAVE_ELEMENTO];
    // Medido (30-nov, ~600 columnas por fila): recorrer la unión de columnas es más rápido que copiar la primera pieza
    // y buscar las que difieren (540 ms frente a 770 ms por 3.000 elementos).
    const fila = {};
    const claves = [];
    const vistas = new Set();
    for (const p of piezas) for (const k in p) if (!vistas.has(k)) { vistas.add(k); claves.push(k); }
    for (const k of claves) unaColumna(fila, piezas, k);
    // Su propia identidad: la del nodo del elemento en el árbol del modelo.
    fila.dbId = externo;
    fila.external_id = externo;
    if (primera.scope_id && primera.source_lineage) fila.element_key = JSON.stringify([primera.scope_id, primera.source_lineage, externo]);
    Object.defineProperty(fila, PIEZAS, { value: piezas, enumerable: false });
    return fila;
}

// La fila de un elemento se rehace solo si cambian sus piezas. Filtrar, aislar o volver a abrir la Planilla rehace la
// lista entera; sin esto, juntar los 29.500 elementos de varias piezas del hospital costaba ~5 s cada vez. Se reutiliza
// si son los mismos objetos, en el mismo orden, y el inventario no se editó en sitio (inventoryRevision). Las claves que
// se escriben en sitio sin revisión (campos derivados, clavesEscritasEnSitio) se vuelven a leer de las piezas siempre.
const _hechas = new WeakMap();
function filaReutilizada(piezas) {
    const previa = _hechas.get(piezas[0]);
    if (previa && previa.revision === inventoryRevision()) {
        const antes = previa.fila[PIEZAS];
        if (antes.length === piezas.length && antes.every((p, i) => p === piezas[i])) {
            for (const k of clavesEscritasEnSitio()) unaColumna(previa.fila, piezas, k);
            return previa.fila;
        }
    }
    const fila = filaDeElemento(piezas);
    _hechas.set(piezas[0], { fila, revision: inventoryRevision() });
    return fila;
}

/**
 * Las filas, una por elemento. Devuelve { filas, elementos, piezas } (`piezas`: cuántas filas se juntaron en
 * elementos de varias piezas). Mantiene el orden de la primera pieza de cada elemento.
 */
export function porElemento(filas) {
    const grupos = new Map();
    const orden = [];
    for (const f of filas || []) {
        const k = claveDeGrupo(f);
        if (k === null) { orden.push(f); continue; }
        let g = grupos.get(k);
        if (!g) { g = []; grupos.set(k, g); orden.push(g); }
        g.push(f);
    }
    let elementos = 0, piezas = 0;
    const salida = orden.map(x => {
        if (!Array.isArray(x)) return x;
        if (x.length === 1) return x[0];
        elementos++; piezas += x.length;
        return filaReutilizada(x);
    });
    return { filas: salida, elementos, piezas };
}

/** ¿Hay elementos de varias piezas que juntar? (sin el dato del extractor, no). */
export function hayElementosConPiezas(filas) {
    const vistos = new Set();
    for (const f of filas || []) {
        const k = claveDeGrupo(f);
        if (k === null) continue;
        if (vistos.has(k)) return true;
        vistos.add(k);
    }
    return false;
}

/** Las piezas de una fila (ella misma si no es un elemento de varias piezas). */
export const piezasDe = fila => (fila && fila[PIEZAS]) || [fila];

/**
 * Las filas (de la vista) que tocan una selección hecha sobre PIEZAS: un elemento entra si alguna de sus piezas entra.
 * `refinar(filas, seleccion, universo)` es el de siempre (filtersCore.refineInventorySelection).
 */
export function filasQueTocan(filas, seleccion, universo, refinar, claveDeFila) {
    if (!seleccion) return filas;
    const piezasElegidas = new Set(refinar(universo, seleccion, universo).map(claveDeFila));
    return filas.filter(f => piezasDe(f).some(p => piezasElegidas.has(claveDeFila(p))));
}

/** Los externalId estrictamente entre `elemento` y `pieza` cuando ambos son rutas («7/1» y «7/1/0/2» → «7/1/0»). */
function nodosEntre(elemento, pieza) {
    const e = String(elemento ?? ''), p = String(pieza ?? '');
    if (!e || !p.startsWith(e + '/')) return [];
    const partes = p.slice(e.length + 1).split('/');
    const out = [];
    for (let i = 1; i < partes.length; i++) out.push(`${e}/${partes.slice(0, i).join('/')}`);
    return out;
}

/**
 * Cuántas claves de una selección hecha en el 3D NO tienen fila en la tabla. Una clave tiene fila si es la de una
 * fila elegida, la de su elemento o la de una de sus piezas (`clavesDe(fila)` da todas las formas de clave de una fila:
 * la del inventario, la del visor…). Elegir un elemento en el 3D manda su nodo Y sus piezas: el nodo es la fila del
 * elemento, no algo que falte en el inventario.
 */
export function sinFilaEnLaSeleccion(seleccion, filasElegidas, clavesDe) {
    if (!seleccion || !seleccion.size) return 0;
    const cubiertas = new Set();
    for (const f of filasElegidas || []) {
        for (const k of clavesDe(f)) cubiertas.add(k);
        if (!f || !f[PIEZAS]) continue;
        for (const p of f[PIEZAS]) {
            for (const k of clavesDe(p)) cubiertas.add(k);
            // Los nodos entre el elemento y la pieza (Insert Group, Composite… del NWC) también son del elemento: el
            // 3D los manda cuando sube la selección a uno de ellos. Sólo con externalId en forma de ruta («7/1/0/2»).
            for (const ext of nodosEntre(f.external_id, p.external_id)) {
                for (const k of clavesDe({ ...p, dbId: ext, external_id: ext, element_key: undefined })) cubiertas.add(k);
            }
        }
    }
    let n = 0;
    for (const k of seleccion) if (!cubiertas.has(k)) n++;
    return n;
}

/** Claves de fila (de la vista) → claves de sus piezas: para editar o seleccionar lo que sí existe en el inventario. */
export function clavesDePiezas(claves, filaPorClave, claveDeFila) {
    const out = [];
    for (const k of claves || []) {
        const f = filaPorClave.get(k);
        if (!f) { out.push(k); continue; }
        for (const p of piezasDe(f)) out.push(claveDeFila(p));
    }
    return out;
}
