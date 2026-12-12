// PREGUNTAR · LAS MANOS (11-dic-2026, docs/visor/93 §2). Todo lo que Preguntar hace en el visor está aquí: aislar, ocultar,
// seleccionar, acercar, pintar (varios grupos, con leyenda), corte por nivel, mostrar todo y volver a la vista anterior.
//
// DOS REGLAS
//   1 · Cada mano dice lo que PASÓ, leído del visor después de hacerla (cuántos hay aislados de verdad), no lo que se pidió.
//   2 · Solo toca la vista: los datos del modelo no se escriben nunca. Los planos de corte que ya tenga el visor (los de una
//       vista guardada, los de la herramienta de sección) no se tocan: el nuestro va en su propio juego, por nombre.
//
// Sin React: `crearManos(deps)` recibe el `window` (o uno de mentira, en los bancos) y cómo se mueve la cámara.

import { inventoryRowKey } from '../inventoryIdentity.js';
import { conVisibilidadProgramada, EVENTOS } from '../aislamientoTemporal.js';
import { irAConjunto, OCUPACION_CONJUNTO } from '../irAElemento.js';

export const JUEGO_DE_CORTE = 'PREGUNTAR';   // el nombre de nuestro juego de planos en el motor
export const ALTURA_DE_CORTE_M = 1.2;        // como una planta de arquitectura: sobre el piso del nivel
export const MAX_SELECCION = 20000;          // LMV dibuja otra vez cada pieza seleccionada: con más, el visor se atasca
const MAX_VISTAS = 10;
const urnSegura = u => String(u ?? '').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const n_ = n => n.toLocaleString('es-PE');
const plural = (n, uno, varios) => `${n_(n)} ${n === 1 ? uno : varios}`;

// El visor puede tener planos puestos en el infinito, que no cortan nada (CS_SECHURA: dos, a 1e20): no se cuentan.
const cortesQueCortan = v => (v.getCutPlanes?.() || []).filter(p => !(Math.abs(p.w) > 1e12)).length;

/** Lo que Preguntar hizo en el visor: vive fuera del panel (cerrarlo no lo borra). */
export const crearEstado = () => ({ hecho: {}, pintado: [], corte: null, vistas: [] });

/**
 * La cota del piso de un nivel: de muros y columnas, su base; de losas, su cara de arriba; la más repetida (± 5 cm).
 * `cajaDe(fila)` → 'x,y,z,X,Y,Z' en milímetros. → { metros, acuerdo: 0..1, mirados } o null.
 */
export function cotaDelNivel(filas, ctx, cajaDe, { max = 1500 } = {}) {
    const votos = new Map();   // centímetros → veces
    let mirados = 0;
    const sirven = [];
    for (const f of filas) {
        const c = String((ctx.claveCategoria ? ctx.valorDe(f, ctx.claveCategoria) : '') ?? '').toLowerCase();
        const base = /wall|muro|column|pilar/.test(c);
        if (base || /^(floors?|suelos?|losas?)$/.test(c)) sirven.push([f, base]);
    }
    // Repartidos por todo el nivel: los primeros son de uno o dos modelos, y cada edificio puede tener su cota.
    const paso = Math.max(1, sirven.length / max);
    for (let x = 0; x < sirven.length; x += paso) {
        const [f, base] = sirven[Math.floor(x)];
        const caja = cajaDe?.(f);
        if (!caja) continue;
        const v = caja.split(',').map(Number);
        const cm = Math.round((base ? v[2] : v[5]) / 10);
        votos.set(cm, (votos.get(cm) || 0) + 1);
        mirados++;
    }
    if (!mirados) return null;
    let mejor = null;
    for (const cm of votos.keys()) {
        let suma = 0, peso = 0;
        for (const [otro, v] of votos) if (Math.abs(otro - cm) <= 5) { suma += v; peso += otro * v; }
        if (!mejor || suma > mejor.suma) mejor = { suma, cm: peso / suma };
    }
    return { metros: mejor.cm / 100, acuerdo: mejor.suma / mirados, mirados };
}

/**
 * @param {object} p
 * @param {object[]} p.filas       el inventario del frente
 * @param {object} p.ctx           contextoDelFrente (para el corte: categorías y niveles)
 * @param {Function} p.crearCaja   () → (fila) => caja | null
 * @param {object} p.estado        crearEstado()
 */
export function crearManos({ filas, ctx = null, win = globalThis.window, irA = irAConjunto, crearCaja = null, estado = crearEstado() }) {
    const visor = () => win.__mainViewer || win.NOP_VIEWER || null;
    const modelos = () => visor()?.getAllModels?.() || [];
    const emitir = (nombre, detail) => win.dispatchEvent(new win.CustomEvent(nombre, detail === undefined ? undefined : { detail }));
    const filasDe = claves => { const s = new Set(claves); return filas.filter(f => s.has(inventoryRowKey(f))); };

    /** Filas → [{urn, dbIds}] del visor, por la Rosetta (la misma traducción que usa la Planilla). */
    function items(fs) {
        const porUrn = new Map(), dicc = win.rosettaToDbId || {};
        const porSegura = new Map(Object.keys(dicc).map(k => [urnSegura(k), dicc[k]]));
        for (const f of fs) {
            const urn = f.source_urn || f.model_urn;
            const id = (dicc[urn] || porSegura.get(urnSegura(urn)))?.[f.external_id ?? f.dbId];
            if (id == null) continue;
            if (!porUrn.has(urn)) porUrn.set(urn, []);
            porUrn.get(urn).push(Number(id));
        }
        return [...porUrn].map(([urn, dbIds]) => ({ urn, dbIds }));
    }
    const conModelo = its => {
        const m = new Map(modelos().map(x => [urnSegura(x.getData()?.urn), x]));
        return its.map(x => ({ model: m.get(urnSegura(x.urn)), dbIds: x.dbIds })).filter(x => x.model && x.dbIds.length);
    };
    const cuantos = its => its.reduce((s, x) => s + x.dbIds.length, 0);

    // ── Leer ──────────────────────────────────────────────────────────────────────────────────────────────────────
    let porPieza = null;   // «urn|id externo» → clave de la fila
    const claveDe = (urn, ext) => {
        porPieza ??= new Map(filas.map(f => [`${urnSegura(f.source_urn || f.model_urn)}|${f.external_id}`, inventoryRowKey(f)]));
        return porPieza.get(`${urnSegura(urn)}|${ext}`);
    };
    /** [{model, ids}] del visor → { claves, enVisor }. Un nodo padre (aislado desde el navegador) cuenta por sus hijos. */
    function aClaves(lista) {
        const claves = new Set();
        let enVisor = 0;
        for (const { model, ids } of lista) {
            const urn = model.getData()?.urn;
            const ext = win.rosettaToExtId?.[urn] || win.rosettaToExtId?.[urnSegura(urn)] || {};
            const arbol = model.getInstanceTree?.();
            const ver = (id, hondo) => {
                const k = ext[id] != null ? claveDe(urn, ext[id]) : undefined;
                if (k) { claves.add(k); return; }
                if (arbol?.enumNodeChildren && hondo < 8) arbol.enumNodeChildren(id, h => { if (h !== id) ver(h, hondo + 1); });
            };
            for (const id of ids) { if (id < 0) continue; enVisor++; ver(Number(id), 0); }   // [-1]: el modelo entero, escondido
        }
        return { claves: [...claves], enVisor };
    }
    /** Lo que hay AHORA en el visor, leído de él. null si no hay visor. */
    function leer() {
        const v = visor();
        if (!v) return null;
        const ms = modelos();
        const aislados = ms.map(m => ({ model: m, ids: v.getIsolatedNodes?.(m) || [] }));
        const aislado = aislados.some(x => x.ids.length) ? aClaves(aislados) : null;
        const ocultos = aClaves(ms.map(m => ({ model: m, ids: v.getHiddenNodes?.(m) || [] })));
        const seleccion = aClaves((v.getAggregateSelection?.() || []).map(s => ({ model: s.model, ids: s.selection })));
        // La frase que lo hizo solo vale si sigue siendo lo mismo: si se aisló otra cosa a mano, se calla.
        const sigue = (que, l) => (estado.hecho[que] && l && estado.hecho[que].n === l.claves.length ? estado.hecho[que].frase : '');
        return { modelos: ms.length, seleccion, aislado, oculto: ocultos.enVisor ? ocultos : null, pintado: estado.pintado, corte: estado.corte,
            cortesAjenos: Math.max(0, cortesQueCortan(v) - (estado.corte ? 1 : 0)), origen: { aislado: sigue('aislado', aislado), oculto: sigue('oculto', ocultos) } };
    }

    // ── La vista anterior ─────────────────────────────────────────────────────────────────────────────────────────
    function capturar() {
        const v = visor();
        if (!v) return null;
        let camara = null;
        try { camara = v.getState?.({ viewport: true }) ?? null; } catch { /* sin cámara: se vuelve a lo demás */ }
        return { camara, porModelo: modelos().map(m => ({ m, aislados: [...(v.getIsolatedNodes?.(m) || [])], ocultos: [...(v.getHiddenNodes?.(m) || [])] })),
            seleccion: (v.getAggregateSelection?.() || []).map(s => ({ model: s.model, ids: [...s.selection] })),
            pintado: estado.pintado, corte: estado.corte, hecho: { ...estado.hecho } };
    }
    /** Guarda la vista antes de una orden, para poder volver. Una vez por pregunta, no por mano. */
    function guardarVista() {
        const c = capturar();
        if (!c) return false;
        estado.vistas.push(c);
        if (estado.vistas.length > MAX_VISTAS) estado.vistas.shift();
        return true;
    }
    /** La última guardada se descarta si la orden no cambió nada. */
    const descartarVista = () => { estado.vistas.pop(); };
    async function volver() {
        const v = visor(), g = estado.vistas.pop();
        if (!v || !g) return { ok: false, texto: 'No hay una vista anterior: aún no he cambiado nada en el visor.' };
        emitir(EVENTOS.MOSTRAR_TODO);   // suelta el aislamiento temporal del visor, para que no vuelva a otra cosa después
        const cargados = new Set(modelos());
        conVisibilidadProgramada(() => {
            for (const { m, aislados, ocultos } of g.porModelo) {
                if (!cargados.has(m)) continue;
                v.isolate(aislados, m);
                if (ocultos.length) v.hide(ocultos, m);
            }
        }, { host: win });
        v.setAggregateSelection?.(modelos().map(m => ({ model: m, ids: g.seleccion.find(s => s.model === m)?.ids || [] })));
        if (estado.pintado !== g.pintado) { if (g.pintado.length) await pintar(g.pintado); else quitarColores(); }
        if (estado.corte !== g.corte) ponerCorte(g.corte);
        estado.hecho = g.hecho;
        if (g.camara) try { v.restoreState(g.camara, { viewport: true }, true); } catch { /* la cámara se queda donde está */ }
        v.impl?.invalidate?.(true, true, true);
        const l = leer();
        return { ok: true, texto: `Volví a la vista anterior: ${l.aislado ? plural(l.aislado.claves.length, 'elemento aislado', 'elementos aislados') : l.oculto ? plural(l.oculto.claves.length, 'elemento oculto', 'elementos ocultos') : 'el modelo entero'}.` };
    }

    // ── Elementos ─────────────────────────────────────────────────────────────────────────────────────────────────
    const sinPiezas = n => ({ ok: false, n: 0, texto: !n ? 'No hay elementos: no cambié la vista.' : `${n === 1 ? 'Ese elemento no tiene' : `Esos ${n_(n)} elementos no tienen`} geometría en el visor: no cambié la vista.` });
    const faltan = (pedidos, hay) => (hay < pedidos ? ` ${plural(pedidos - hay, 'no tiene', 'no tienen')} geometría en el visor.` : '');
    function aislar(claves, frase = '') {
        const its = items(filasDe(claves));
        if (!cuantos(its) || !visor()) return sinPiezas(claves.length);
        emitir('viewer-select', { items: its, encuadrar: true });
        const n = leer().aislado?.claves.length ?? 0;
        estado.hecho.aislado = { frase, n };
        return { ok: n > 0, n, texto: n ? `${plural(n, 'aislado', 'aislados')} en el visor.${faltan(claves.length, n)}` : 'El visor no aisló nada.' };
    }
    function ocultar(claves, frase = '') {
        const v = visor(), its = conModelo(items(filasDe(claves)));
        if (!v || !its.length) return sinPiezas(claves.length);
        for (const { model, dbIds } of its) v.hide(dbIds, model);
        const todos = leer().oculto?.claves || [], de = new Set(claves);
        const n = todos.filter(k => de.has(k)).length;
        estado.hecho.oculto = { frase, n: todos.length };
        return { ok: n > 0, n, texto: n ? `${plural(n, 'oculto', 'ocultos')} en el visor.${faltan(claves.length, n)}` : 'El visor no ocultó nada.' };
    }
    function seleccionar(claves) {
        const v = visor();
        if (claves.length > MAX_SELECCION) return { ok: false, n: 0, texto: `Son ${n_(claves.length)} elementos: seleccionar más de ${n_(MAX_SELECCION)} atasca el visor. Pide aislarlos o pintarlos.` };
        const its = conModelo(items(filasDe(claves)));
        if (!v || !its.length) return sinPiezas(claves.length);
        // Directo, sin `viewer-select`: ese evento desharía lo que esté aislado.
        const ids = new Map(its.map(x => [x.model, x.dbIds]));
        v.setAggregateSelection(modelos().map(m => ({ model: m, ids: ids.get(m) || [] })));
        const n = leer().seleccion.claves.length;
        return { ok: n > 0, n, texto: n ? `${plural(n, 'seleccionado', 'seleccionados')} en el visor.${faltan(claves.length, n)}` : 'El visor no seleccionó nada.' };
    }
    function acercar(claves) {
        const v = visor(), its = conModelo(items(filasDe(claves)));
        if (!v || !its.length) return sinPiezas(claves.length);
        const n = cuantos(its);
        irA(v, its, n > 1 ? { ocupacion: OCUPACION_CONJUNTO } : undefined);
        return { ok: true, n, texto: `Cámara acercada a ${plural(n, 'elemento', 'elementos')}.${faltan(claves.length, n)}` };
    }

    // ── Colores ───────────────────────────────────────────────────────────────────────────────────────────────────
    /** Pinta varios grupos a la vez: [{ hex, nombre?, etiqueta?, claves }]. Sustituye a lo pintado antes. El último manda. */
    async function pintar(grupos) {
        const v = visor(), THREE = win.THREE;
        if (!v || !THREE) return { ok: false, n: 0, texto: 'El visor no está listo: no pinté nada.' };
        emitir('filtros-soltar-colores');
        const color = new Map();
        for (const g of grupos) for (const k of g.claves) color.set(k, g.hex);
        const porColor = new Map();
        for (const f of filas) { const hex = color.get(inventoryRowKey(f)); if (hex) { if (!porColor.has(hex)) porColor.set(hex, []); porColor.get(hex).push(f); } }
        for (const m of modelos()) v.clearThemingColors(m);
        let hechos = 0;
        for (const [hex, fs] of porColor) {
            const rgb = parseInt(hex.slice(1), 16);
            const v4 = new THREE.Vector4(((rgb >> 16) & 255) / 255, ((rgb >> 8) & 255) / 255, (rgb & 255) / 255, 0.6);
            for (const { model, dbIds } of conModelo(items(fs))) for (const id of dbIds) {
                v.setThemingColor(id, v4, model, false);
                if (++hechos % 5000 === 0) await new Promise(r => setTimeout(r, 0));   // como Filters: rAF se para con la pestaña oculta
            }
        }
        v.impl?.invalidate?.(true, true, true);
        estado.pintado = hechos ? grupos.filter(g => g.claves.length) : [];
        const enDos = grupos.reduce((s, g) => s + new Set(g.claves).size, 0) - color.size;
        return { ok: hechos > 0, n: hechos, leyenda: estado.pintado.map(g => ({ hex: g.hex, etiqueta: g.etiqueta, n: g.claves.length })), texto: hechos
            ? `${plural(hechos, 'pintado', 'pintados')} en el visor.${faltan(color.size, hechos)}${enDos > 0 ? ` ${plural(enDos, 'está', 'están')} en más de un grupo: ${enDos === 1 ? 'lleva' : 'llevan'} el último color.` : ''}`
            : sinPiezas(color.size).texto };
    }
    function quitarColores() {
        emitir('filtros-soltar-colores');
        estado.pintado = [];
        for (const m of modelos()) visor().clearThemingColors(m);
        visor()?.impl?.invalidate?.(true, true, true);
        return { ok: true, texto: 'Colores quitados.' };
    }
    /** Filtros vuelve a encender sus colores: lo pintado aquí se quita antes, para que no queden tonos de los dos. */
    function soltarColores() {
        if (!estado.pintado.length) return;
        estado.pintado = [];
        for (const m of modelos()) visor().clearThemingColors(m);
    }

    // ── Corte por nivel ───────────────────────────────────────────────────────────────────────────────────────────
    function ponerCorte(c) {
        const v = visor();
        if (!v?.impl?.setCutPlaneSet) return false;
        // n·p + d > 0 se recorta: con n = +Z, lo que está por encima de la cota.
        v.impl.setCutPlaneSet(JUEGO_DE_CORTE, c ? [new win.THREE.Vector4(0, 0, 1, -c.z)] : undefined);
        v.impl.invalidate?.(true, true, true);
        estado.corte = c || null;
        return true;
    }
    /** Corte horizontal a ALTURA_DE_CORTE_M sobre el piso del nivel, visto desde arriba. `nombres`: cómo se escribe. */
    function corte(nombres) {
        const v = visor();
        if (!v) return { ok: false, texto: 'El visor no está listo: no hice el corte.' };
        if (!v.impl?.setCutPlaneSet) return { ok: false, texto: 'Esta versión del visor no deja poner un corte aparte, y no quiero borrar los que ya tiene. No hice el corte.' };
        const set = new Set(nombres), rotulo = nombres.join('» o «');
        const cota = cotaDelNivel(filas.filter(f => set.has(ctx.nivelDe(f))), ctx, crearCaja?.());
        if (!cota) return { ok: false, texto: `No pude saber a qué altura está «${rotulo}»: no encuentro muros, columnas ni losas de ese nivel con geometría en el visor. No hice el corte.` };
        const unidad = modelos()[0]?.getUnitScale?.() || 1;   // metros por unidad del visor
        const antes = (v.getCutPlanes?.() || []).length - (estado.corte ? 1 : 0);
        ponerCorte({ nivel: rotulo, metros: ALTURA_DE_CORTE_M, cota: cota.metros, z: (cota.metros + ALTURA_DE_CORTE_M) / unidad });
        if (v.getCutPlanes && v.getCutPlanes().length !== antes + 1) { ponerCorte(null); return { ok: false, texto: 'El visor no aceptó el corte. No cambié la vista.' }; }
        const cubo = v.getExtension?.('Autodesk.ViewCubeUi');
        try { cubo?.setViewCube ? cubo.setViewCube('top') : v.setViewCube?.('top'); } catch { /* sin cubo: la cámara se queda */ }
        const dudoso = cota.acuerdo < 0.5 ? ` Ojo: solo el ${Math.round(cota.acuerdo * 100)} % de los elementos de ese nivel coinciden en la altura; puede haber edificios a distinta cota.` : '';
        const otros = cortesQueCortan(v) - 1;
        const ajenos = otros > 0 ? ` El visor ya tenía ${plural(otros, 'plano de corte', 'planos de corte')}: no ${otros === 1 ? 'lo' : 'los'} toqué.` : '';
        return { ok: true, texto: `Corte horizontal a ${ALTURA_DE_CORTE_M.toLocaleString('es-PE')} m sobre el piso de «${rotulo}», visto desde arriba.${dudoso}${ajenos}`,
            detalle: `Piso del nivel a ${cota.metros.toLocaleString('es-PE', { maximumFractionDigits: 2 })} m en las coordenadas del visor: ahí coincide el ${Math.round(cota.acuerdo * 100)} % de ${plural(cota.mirados, 'elemento', 'elementos')} (base de muros y columnas, cara de arriba de losas).` };
    }
    function quitarCorte() {
        if (!estado.corte) return { ok: false, texto: 'No hay ningún corte puesto desde Preguntar.' };
        ponerCorte(null);
        return { ok: true, texto: 'Corte quitado.' };
    }
    function mostrarTodo() {
        visor()?.showAll?.();
        emitir(EVENTOS.MOSTRAR_TODO);
        emitir('inventory-isolation-sync', { elementKeys: [], isolatedExtIds: [] });
        estado.hecho = {};
        return { ok: true, texto: 'Todo el modelo a la vista.' };
    }

    return { leer, guardarVista, descartarVista, volver, aislar, ocultar, seleccionar, acercar, pintar, quitarColores, soltarColores, corte, quitarCorte, mostrarTodo, estado };
}

// ── De una ficha a sus acciones ───────────────────────────────────────────────────────────────────────────────────
/**
 * Qué hay que hacer en el visor con la respuesta de un intento: [{ que, claves?, grupos?, nombres?, frase? }], en el
 * orden: aislar u ocultar, seleccionar, acercar, pintar. `soloPedidas`: sin la acción por omisión de una cifra (aislar).
 */
export function accionesDe(intento, respuesta, { frase = '', soloPedidas = false } = {}) {
    const solas = { quitarColores: 'quitarColores', mostrarTodo: 'mostrarTodo', quitarCorte: 'quitarCorte', vistaAnterior: 'vistaAnterior' };
    if (solas[intento.accion]) return [{ que: solas[intento.accion] }];
    if (intento.accion === 'corte') return [{ que: 'corte', nombres: intento.filtros[0]?.valores || [] }];
    const claves = respuesta?.claves || [];
    if (!claves.length && !respuesta?.pintar?.length) return [];
    const pide = que => intento.accion === que || (intento.tambien || []).includes(que);
    const l = [];
    if (pide('ocultar')) l.push({ que: 'ocultar', claves, frase });
    // Seleccionar, acercar o pintar no cambian lo que se ve: no se aísla si no lo pide.
    else if (pide('aislar') || (!soloPedidas && respuesta.aislar && !pide('seleccionar') && !pide('acercar') && !pide('colorear'))) l.push({ que: 'aislar', claves, frase });
    if (pide('seleccionar')) l.push({ que: 'seleccionar', claves });
    if (pide('acercar')) l.push({ que: 'acercar', claves });
    if (respuesta.pintar?.length) l.push({ que: 'pintar', grupos: respuesta.pintar });
    return l;
}

/**
 * Hace en orden las acciones de una respuesta. Los colores van todos juntos al final: una sola leyenda. Antes guarda la
 * vista, para poder volver. → [{ que, ok, n, texto }]: lo que pasó de verdad.
 */
export async function aplicar(manos, acciones) {
    if (!acciones.length) return [];
    const hecho = [];
    const vuelve = acciones.some(a => a.que === 'vistaAnterior');
    if (!vuelve) manos.guardarVista();
    for (const a of acciones) {
        if (a.que === 'pintar') continue;
        const r = a.que === 'aislar' ? manos.aislar(a.claves, a.frase)
            : a.que === 'ocultar' ? manos.ocultar(a.claves, a.frase)
                : a.que === 'seleccionar' ? manos.seleccionar(a.claves)
                    : a.que === 'acercar' ? manos.acercar(a.claves)
                        : a.que === 'corte' ? manos.corte(a.nombres)
                            : a.que === 'vistaAnterior' ? await manos.volver() : manos[a.que]();
        hecho.push({ que: a.que, ...r });
    }
    const grupos = acciones.filter(a => a.que === 'pintar').flatMap(a => a.grupos);
    if (grupos.length) hecho.push({ que: 'pintar', ...(await manos.pintar(grupos)) });
    if (!vuelve && !hecho.some(h => h.ok)) manos.descartarVista();
    return hecho;
}
