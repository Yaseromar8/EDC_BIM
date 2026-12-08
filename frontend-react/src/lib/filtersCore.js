import { calculateBucketsFromPostgres, _safeUrn } from '../aps/utils/model.js';
import { inventoryRowKey } from './inventoryIdentity.js';
import { huellaDeMapaInmutable } from './fotoDeRosetta.js';

export const activePredicates = selections => Object.values(selections || {}).some(v => Array.isArray(v) && v.length > 0);
export const viewerElementKey = (urn, id) => JSON.stringify([_safeUrn(urn), String(id)]);
const freezeResult = result => {
    for (const match of result.matches || []) Object.freeze(match);
    for (const group of result.matchesByModel || []) { Object.freeze(group.matches); Object.freeze(group); }
    if (result.matches) Object.freeze(result.matches);
    if (result.matchesByModel) Object.freeze(result.matchesByModel);
    return Object.freeze(result);
};

// La Rosetta en la firma de una petición: un mapa de una foto congelada (lib/fotoDeRosetta.js) entra por su identidad,
// que es su contenido; cualquier otro, entero como siempre (29-nov-2026, docs/rendimiento/17, F1.4: serializar la
// Rosetta de 150.000 piezas en cada petición).
const firmaDeRosetta = r => (r && typeof r === 'object'
    ? Object.entries(r).map(([urn, mapa]) => [urn, huellaDeMapaInmutable(mapa) ?? mapa]) : r);

// LAS CLAVES «Grupo::Propiedad» DE LAS FILAS, UNA VEZ POR INVENTARIO (29-nov-2026, docs/rendimiento/17, F1.4).
// Recorrer todas las claves de todas las filas costaba 382 ms de CADA clic con 150.000 piezas, y solo cambian cuando
// cambia el inventario. Se recuerdan por la lista de filas Y su revisión: el puente hace una lista nueva cuando la
// revisión cambia (también con las ediciones en sitio, que la incrementan). Sin revisión, se calculan siempre.
// Cada clave distinta se mira una vez (F1.3): mismo conjunto resultante.
const _clavesPorFilas = new WeakMap();
function clavesCualificadasDe(rows, revision) {
    const guardadas = _clavesPorFilas.get(rows);
    if (guardadas && revision != null && guardadas.revision === revision) return guardadas.claves;
    const claves = [];
    const vistas = new Set();
    for (const row of rows) {
        for (const k of Object.keys(row)) {
            if (vistas.has(k)) continue;
            vistas.add(k);
            if (k.includes('::')) claves.push(k);
        }
    }
    if (revision != null) _clavesPorFilas.set(rows, { revision, claves });
    return claves;
}

// One calculation, same snapshot, qualified members for both consumers.
// Existing faceting engine remains the sole predicate evaluator.
export function calculateFilterResult(state, snapshot, revision) {
    const result = { revision, scopeId: state.scopeId, status: 'pending',
        hasActivePredicates: activePredicates(state.filterSelections),
        matches: null, matchesByModel: null, facets: {}, coverage: {},
        diagnostics: [], datasetRevision: snapshot?.datasetRevision };
    const finish = (status, code) => freezeResult({ ...result, status,
        diagnostics: code ? [{ code }] : result.diagnostics });
    if (!state.scopeId) return finish('pending', 'SCOPE_PENDING');
    if (!snapshot || snapshot.scopeId !== state.scopeId || !Array.isArray(snapshot.rows))
        return finish('pending', 'INVENTORY_PENDING');
    if (!Array.isArray(state.schema)) return finish('pending', 'SCHEMA_PENDING');
    const hidden = new Set((state.hiddenModelUrns || []).map(_safeUrn));
    const required = snapshot.models || [];
    const visible = required.filter(m => !hidden.has(_safeUrn(m.modelUrn)));
    result.coverage = { rows: snapshot.rows.length, requiredModels: visible.length,
        readyModels: visible.filter(m => m.ready).length };
    if (visible.some(m => !m.ready)) return finish('pending', 'MODEL_COVERAGE_PENDING');
    // Las claves de las filas solo deciden algo si una propiedad filtrada NO está en el esquema: solo entonces se juntan
    // (29-nov-2026, docs/visor/78). Recorrerlas costaba 1,2 s con 151.000 piezas en cada inventario nuevo (al cargar o
    // descargar un modelo) aunque no hubiera ningún filtro. Mismo veredicto que juntarlas siempre.
    let known = null, conClavesDeFilas = false;
    for (const [prop, values] of Object.entries(state.filterSelections || {})) {
        if (!values?.length || prop === 'Standard::Sources') continue;
        known ??= new Set(state.schema.map(p => typeof p === 'string' ? p : p.id));
        if (!known.has(prop) && !conClavesDeFilas) {
            for (const k of clavesCualificadasDe(snapshot.rows, snapshot.datasetRevision)) known.add(k);
            conClavesDeFilas = true;
        }
        if (!known.has(prop)) return finish('invalid', 'PROPERTY_UNAVAILABLE');
    }
    const rosetta = Object.fromEntries(required.map(m => [m.modelUrn, snapshot.rosetta?.[m.modelUrn] ||
        snapshot.rosetta?.[_safeUrn(m.modelUrn)] || {}]));
    const computed = calculateBucketsFromPostgres(snapshot.rows, state.filterProperties || [],
        state.filterSelections || {}, rosetta, state.hiddenModelUrns || [],
        snapshot.datasetRevision, state.schema, snapshot.tramos || null);
    result.facets = computed.buckets;
    Object.assign(result.coverage, computed.coverage);
    if (computed.coverage.unresolvedRows) {
        result.facets = {};
        return finish('pending', 'UNRESOLVED_ELEMENTS');
    }
    result.matches = computed.matches;
    // REPARTIR LAS COINCIDENCIAS POR MODELO EN UNA SOLA PASADA (8-dic-2026, docs/rendimiento/23 §9). Antes se recorría
    // la lista entera una vez por modelo visible, con dos `_safeUrn` por pieza: 61 modelos × 244.000 piezas eran
    // ~15 millones de vueltas y 3,5–5,7 s de CADA clic en Filtros (el cálculo de las facetas, 0,2 s). Mismo resultado:
    // cada modelo recibe sus coincidencias en el mismo orden; dos modelos con la misma URN reciben listas distintas
    // con el mismo contenido, como antes.
    const urnSegura = new Map();
    const seguraDe = u => { let s = urnSegura.get(u); if (s === undefined) { s = _safeUrn(u); urnSegura.set(u, s); } return s; };
    const porModelo = new Map();
    for (const x of computed.matches) {
        const clave = seguraDe(x.modelUrn);
        let lista = porModelo.get(clave);
        if (!lista) porModelo.set(clave, lista = []);
        lista.push(x);
    }
    const entregadas = new Set();
    result.matchesByModel = visible.map(m => {
        const clave = seguraDe(m.modelUrn);
        const lista = porModelo.get(clave) || [];
        const matches = entregadas.has(clave) ? lista.slice() : lista;
        entregadas.add(clave);
        return { modelUrn: clave, matches };
    });
    result.coverage.matches = result.matches.length;
    return finish('ready');
}

export function filterInventoryRows(rows, result, scopeId) {
    if (!result || result.status !== 'ready' || result.scopeId !== scopeId) return [];
    const identities = new Set(result.matches.map(m => m.rowKey));
    return rows.filter(row => identities.has(inventoryRowKey(row)));
}

// SIN REHACER CLAVES DEL VISOR POR FILA (8-dic-2026, docs/rendimiento/24). Antes, por cada una de las 284.089 filas
// del hospital, se construía su clave del visor (tres expresiones regulares y un JSON.stringify) y se recontaba el
// universo entero, en cada cambio de selección y varias veces por cambio. Ahora se lee la selección (pocas claves) y a
// cada fila solo se le pregunta por su modelo y su id. Misma condición, mismas filas y en el mismo orden:
//   - una clave del visor de la selección es exactamente `JSON.stringify([urnSegura, id])`, así que se descompone
//     (solo si al volver a escribirla sale la misma cadena) y se compara por partes;
//   - el recuento de ids del universo solo hace falta si alguna fila trae su id suelto en la selección.
const _urnSegura = new Map();
const urnSeguraDe = u => {
    let s = _urnSegura.get(u);
    if (s === undefined) { s = _safeUrn(u); if (_urnSegura.size > 5000) _urnSegura.clear(); _urnSegura.set(u, s); }
    return s;
};
export function refineInventorySelection(rows, selected, universe = rows) {
    if (!selected) return rows;
    const delVisor = new Map();
    for (const s of selected) {
        if (typeof s !== 'string' || s[0] !== '[') continue;
        let v;
        try { v = JSON.parse(s); } catch { continue; }
        if (!Array.isArray(v) || v.length !== 2 || typeof v[0] !== 'string' || typeof v[1] !== 'string' || JSON.stringify(v) !== s) continue;
        let ids = delVisor.get(v[0]);
        if (!ids) delVisor.set(v[0], ids = new Set());
        ids.add(v[1]);
    }
    let counts = null;
    const unaSolaVez = id => {
        if (!counts) {
            counts = new Map();
            for (const row of universe) counts.set(String(row.dbId), (counts.get(String(row.dbId)) || 0) + 1);
        }
        return counts.get(String(id)) === 1;
    };
    return rows.filter(row => selected.has(inventoryRowKey(row))
        || (delVisor.size > 0 && delVisor.get(urnSeguraDe(row.source_urn || row.model_urn))?.has(String(row.dbId)) === true)
        || (selected.has(row.dbId) && unaSolaVez(row.dbId)));
}

// Monotonic revisions survive a viewer remount. No timestamp/cardinality keys.
let nextRevision = 0;
export function createFilterController({ snapshot, publish, apply, progress = () => {},
    compute = calculateFilterResult, schedule = callback => queueMicrotask(callback) }) {
    let state = {}, revision = 0, current = null, disposed = false, queued = false;
    let signature = null, lastSnapshot = null, cancelled = false;
    const metrics = { requested: 0, computed: 0, published: 0, applied: 0, superseded: 0 };
    const isCurrent = r => !disposed && r === revision;
    const run = async () => {
        queued = false;
        if (disposed || cancelled) return;
        const r = revision, intent = state, data = lastSnapshot;
        const started = performance.now();
        try {
            metrics.computed++;
            const result = await compute(intent, data, r);
            if (!isCurrent(r)) { metrics.superseded++; return; }
            current = result;
            metrics.published++;
            publish(result);
            if (!isCurrent(r)) return;
            progress({ revision:r, phase:'calculated', status:result.status, computeMs:performance.now()-started });
            if (result.status !== 'ready' || !isCurrent(r)) return;
            const applied = await apply(result, intent, () => isCurrent(r));
            if (!isCurrent(r)) { metrics.superseded++; return; }
            if (applied?.paused) progress({ revision:r, phase:'paused', ...applied });
            else { metrics.applied++; progress({ revision:r, phase:'visually-applied', ...applied }); }
        } catch (error) {
            if (!isCurrent(r)) return;
            current = freezeResult({ revision:r, scopeId:intent.scopeId, status:'error',
                hasActivePredicates:activePredicates(intent.filterSelections), matches:null,
                matchesByModel:null, facets:{}, coverage:{}, diagnostics:[{code:'FILTER_ERROR', message:String(error.message || error)}] });
            publish(current);
            if (!isCurrent(r)) return;
            progress({revision:r, phase:'error', message:String(error.message || error)});
        }
    };
    return {
        request(patch = {}, { force = false } = {}) {
            if (disposed) return revision;
            state = structuredClone({ ...state, ...patch });
            try {
                lastSnapshot = snapshot(state);
            } catch (error) {
                // La foto del inventario falló (29-nov-2026: «DataCloneError … out of memory» con 83.501 piezas). Antes
                // el error escapaba de aquí sin publicar nada y Filtros se quedaba en «Actualizando filtros…» para
                // siempre. Ahora se publica como error, con su motivo, como cualquier fallo del cálculo.
                revision = ++nextRevision; signature = null;
                current = freezeResult({ revision, scopeId:state.scopeId, status:'error',
                    hasActivePredicates:activePredicates(state.filterSelections), matches:null,
                    matchesByModel:null, facets:{}, coverage:{},
                    diagnostics:[{ code:'FILTER_SNAPSHOT_ERROR', message:String(error?.message || error) }] });
                publish(current);
                progress({ revision, phase:'error', message:String(error?.message || error) });
                return revision;
            }
            const nextSignature = JSON.stringify([state, lastSnapshot?.datasetRevision,
                lastSnapshot?.scopeId, lastSnapshot?.models, firmaDeRosetta(lastSnapshot?.rosetta)]);
            if (!force && signature === nextSignature && current?.status === 'ready') return revision;
            signature = nextSignature;
            revision = ++nextRevision;
            cancelled = false;
            const requestedRevision = revision;
            metrics.requested++;
            current = freezeResult({revision,scopeId:state.scopeId,status:'pending',
                hasActivePredicates:activePredicates(state.filterSelections),matches:null,
                matchesByModel:null,facets:{},coverage:{},diagnostics:[]});
            publish(current);
            if (!isCurrent(requestedRevision)) return requestedRevision;
            progress({revision,phase:'requested'});
            if (!queued) { queued = true; schedule(run); }
            return revision;
        },
        // ESPERAR AL INVENTARIO QUE YA VIENE (29-nov-2026, docs/visor/78). Al cargar o descargar un modelo, el
        // inventario nuevo llega segundos después; calcular antes mezclaba el inventario viejo con la lista nueva de
        // modelos y ese resultado se tiraba al llegar el nuevo (2,4 s de cálculo perdido, medido en el hospital).
        // Aplazar guarda la intención y publica PENDIENTE («Actualizando filtros…»), sin calcular: el próximo pedido
        // (el del inventario nuevo) calcula una sola vez, porque la firma queda anulada.
        aplazar(patch = {}) {
            if (disposed) return revision;
            state = structuredClone({ ...state, ...patch });
            signature = null;
            revision = ++nextRevision;
            cancelled = false;
            current = freezeResult({ revision, scopeId:state.scopeId, status:'pending',
                hasActivePredicates:activePredicates(state.filterSelections), matches:null, matchesByModel:null,
                facets:{}, coverage:{}, diagnostics:[{ code:'INVENTORY_PENDING' }] });
            publish(current);
            progress({ revision, phase:'requested' });
            return revision;
        },
        getResult: () => current,
        getState: () => state,
        isCurrent,
        metrics,
        cancel(patch = {}) { state = structuredClone({ ...state, ...patch }); revision = ++nextRevision; signature = null; cancelled = true; },
        dispose() { disposed = true; revision = ++nextRevision; current = null; },
    };
}
