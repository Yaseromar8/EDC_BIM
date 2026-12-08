// PREGUNTAR (8-dic-2026, docs/visor/86). Una caja para preguntar al modelo cargado, como el asistente de Tandem pero
// SIN IA: la frase se entiende por reglas (lib/preguntar/entender.js) y la cifra sale de las mismas filas que la
// Planilla (lib/preguntar/responder.js). v2 (§8): NADA SOBRA. Si queda una palabra sin usar no hay cifra: el problema
// va arriba, en grande, con botones (es una categoría → se guarda como sinónimo del frente; responder sin ella). Lo
// que no se calcula (interferencias, geometría, normas) se dice. Las columnas que faltan se bajan solo de los modelos
// que hacen falta, con avance, y la caja NUNCA se bloquea.

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { crearVocabulario, entender } from '../lib/preguntar/entender.js';
import { columnasQuePide, contextoDelFrente, filtroBase, responder, responderSeleccion, valoresDelFrente } from '../lib/preguntar/responder.js';
import { asegurarColumnas, columnasSinBajar } from '../lib/inventarioPorModelo.js';
import { inventoryRowKey } from '../lib/inventoryIdentity.js';
import { EVENTOS } from '../lib/aislamientoTemporal.js';

export const IconoPreguntar = () => (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M4 5.5A1.5 1.5 0 0 1 5.5 4h13A1.5 1.5 0 0 1 20 5.5v9a1.5 1.5 0 0 1-1.5 1.5H10l-4 3.5V16H5.5A1.5 1.5 0 0 1 4 14.5z" />
        <path d="M9.8 8.6a2.2 2.2 0 1 1 3 2.05c-.5.2-.8.6-.8 1.1v.25" /><path d="M12 14.1h.01" />
    </svg>
);

const SUGERENCIAS = ['¿Cuántas columnas hay por nivel?', 'Aísla los muros del nivel 1', 'Elementos sin nivel por modelo', 'Niveles mal escritos'];
const MAX_FILAS_TABLA = 60;
const UNIDADES = ['mm', 'cm', 'm', 'pulgadas'];
const urnSegura = u => String(u ?? '').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const nombreCorto = k => String(k).split('::').pop();

// Sinónimos del frente («placas» → Walls), en este navegador y por frente. Compartirlos entre usuarios pediría guardarlos
// en el servidor (migración): decisión del dueño (doc 86 §8).
const claveSinonimos = frente => `alephia.preguntar.sinonimos.${frente || 'general'}`;
function leerSinonimos(frente) {
    try { return JSON.parse(localStorage.getItem(claveSinonimos(frente)) || '{}') || {}; } catch { return {}; }
}

/** Todas las columnas del frente: las bajadas (claves de las filas) y las del catálogo que aún no se bajaron. */
function clavesDelFrente(filas) {
    const s = new Set();
    for (let i = 0; i < filas.length; i += Math.max(1, Math.floor(filas.length / 3000))) for (const k of Object.keys(filas[i])) s.add(k);
    for (const k of columnasSinBajar(filas).keys()) s.add(k);
    return [...s].filter(k => k.includes('::') && !k.startsWith('__node__'));
}

/** Filas → [{urn, dbIds}] del visor, por la Rosetta (la misma traducción que usa la Planilla). */
function itemsDelVisor(filas) {
    const porUrn = new Map();
    const dicc = window.rosettaToDbId || {};
    const porSegura = new Map(Object.keys(dicc).map(k => [urnSegura(k), dicc[k]]));
    for (const f of filas) {
        const urn = f.source_urn || f.model_urn;
        const mapa = dicc[urn] || porSegura.get(urnSegura(urn));
        const id = mapa?.[f.external_id ?? f.dbId];
        if (id == null) continue;
        if (!porUrn.has(urn)) porUrn.set(urn, []);
        porUrn.get(urn).push(Number(id));
    }
    return [...porUrn].map(([urn, dbIds]) => ({ urn, dbIds }));
}

/** La caja de un elemento en el visor, redondeada a 1 mm (para «duplicados»). */
function crearCajaDe() {
    const viewer = window.__mainViewer || window.NOP_VIEWER;
    if (!viewer) return null;
    const modelos = new Map(viewer.getAllModels().map(m => [urnSegura(m.getData()?.urn), m]));
    const dicc = window.rosettaToDbId || {};
    const porSegura = new Map(Object.keys(dicc).map(k => [urnSegura(k), dicc[k]]));
    const caja = new window.THREE.Box3(), parte = new window.THREE.Box3();
    return f => {
        const urn = urnSegura(f.source_urn || f.model_urn);
        const m = modelos.get(urn), id = porSegura.get(urn)?.[f.external_id ?? f.dbId];
        if (!m || id == null) return null;
        const arbol = m.getInstanceTree?.(), frags = m.getFragmentList?.();
        if (!arbol || !frags) return null;
        caja.makeEmpty();
        let alguna = false;
        arbol.enumNodeFragments(Number(id), fid => { frags.getWorldBounds(fid, parte); caja.union(parte); alguna = true; }, true);
        if (!alguna || caja.isEmpty()) return null;
        const s = (m.getUnitScale?.() || 1) * 1000;   // a milímetros
        return [caja.min.x, caja.min.y, caja.min.z, caja.max.x, caja.max.y, caja.max.z].map(v => Math.round(v * s)).join(',');
    };
}

/** Las filas que están seleccionadas en el visor. */
function filasSeleccionadas(filas) {
    const viewer = window.__mainViewer || window.NOP_VIEWER;
    const sel = new Set();
    for (const s of viewer?.getAggregateSelection?.() || []) {
        const urn = s.model.getData()?.urn;
        const ext = window.rosettaToExtId?.[urn] || window.rosettaToExtId?.[urnSegura(urn)] || {};
        for (const id of s.selection) if (ext[id] != null) sel.add(`${urnSegura(urn)}|${ext[id]}`);
    }
    return sel.size ? filas.filter(f => sel.has(`${urnSegura(f.source_urn || f.model_urn)}|${f.external_id}`)) : [];
}

const PreguntarPanel = ({ models = [], onClose = null }) => {
    const [texto, setTexto] = useState('');
    const [historial, setHistorial] = useState([]);   // [{id, pregunta, intento, respuesta, ms, avance, op}]
    const [revision, setRevision] = useState(0);
    const [preparando, setPreparando] = useState(null);   // avance mientras se leen categorías y niveles
    const lista = useRef(null);

    // Abierto a la derecha, el cubo de vistas del visor se corre a su izquierda para que no quede tapado.
    const lateral = !!onClose;
    useEffect(() => {
        if (!lateral) return undefined;
        document.body.classList.add('preguntar-abierto');
        return () => document.body.classList.remove('preguntar-abierto');
    }, [lateral]);

    // El inventario cambia (otro frente): se rehace todo. Una columna bajada a demanda no cambia el vocabulario.
    useEffect(() => {
        const otra = () => setRevision(r => r + 1);
        window.addEventListener('inventory-ready', otra);
        return () => window.removeEventListener('inventory-ready', otra);
    }, []);
    const filas = useMemo(() => window.postgresInventory || [], [revision]); // eslint-disable-line react-hooks/exhaustive-deps
    const frente = filas[0]?.scope_id || null;
    const claves = useMemo(() => clavesDelFrente(filas), [filas]);
    const ctx = useMemo(() => contextoDelFrente({ claves, modelos: models }), [claves, models]);
    const [sinonimos, setSinonimos] = useState(() => leerSinonimos(frente));
    useEffect(() => setSinonimos(leerSinonimos(frente)), [frente]);

    // Categoría y niveles hacen falta para entender «nivel 1»: se leen al abrir, con avance, sin bloquear la caja.
    const [valores, setValores] = useState(null);
    const listo = useRef(null);   // promesa de los valores del frente: una pregunta hecha antes espera a que estén
    useEffect(() => {
        let vivo = true;
        setValores(null);
        listo.current = (async () => {
            try {
                await asegurarColumnas(filas, ctx.columnasNecesarias, {
                    alAvanzar: (h, t) => vivo && t > 1 && setPreparando(h < t ? `Leyendo categorías y niveles: ${h} de ${t} modelos…` : null),
                });
            } catch { /* se entiende con lo que haya */ }
            const v = valoresDelFrente(filas, ctx);
            if (vivo) { setValores(v); setPreparando(null); }
            return v;
        })();
        return () => { vivo = false; };
    }, [filas, ctx]);
    const vocab = useMemo(() => (valores ? crearVocabulario({ ...valores, columnas: claves, sinonimos }) : null), [valores, claves, sinonimos]);
    const vocabRef = useRef(vocab);
    vocabRef.current = vocab;

    const aislar = useCallback((clavesFila) => {
        const set = new Set(clavesFila);
        const elegidas = filas.filter(f => set.has(inventoryRowKey(f)));
        window.dispatchEvent(new CustomEvent('viewer-select', { detail: { items: itemsDelVisor(elegidas), encuadrar: true } }));
    }, [filas]);
    const verEnPlanilla = useCallback((clavesFila) => {
        window.dispatchEvent(new CustomEvent('inventory-isolation-sync', { detail: { elementKeys: clavesFila, isolatedExtIds: clavesFila } }));
        window.dispatchEvent(new CustomEvent('preguntar-abrir-planilla'));
    }, []);
    const copiar = useCallback((tabla) => {
        const tsv = [tabla.columnas, ...tabla.filas.map(f => f.celdas)].map(r => r.join('\t')).join('\n');
        navigator.clipboard?.writeText(tsv);
    }, []);
    const bajar = useCallback(() => requestAnimationFrame(() => lista.current?.scrollTo({ top: lista.current.scrollHeight })), []);

    /**
     * Pregunta. `op.ignorar`: palabras que el usuario pidió no tener en cuenta; `op.ajustar(intento)`: lo que eligió en
     * un «pide» (columna); `op.vocab`: el vocabulario recién cambiado (un sinónimo nuevo).
     */
    const preguntar = useCallback(async (frase, op = {}) => {
        if (!frase.trim()) return;
        const id = Date.now() + Math.random();
        const t0 = performance.now();
        const poner = cambios => setHistorial(h => h.map(x => (x.id === id ? { ...x, ...cambios } : x)));
        setHistorial(h => [...h, { id, pregunta: frase, respuesta: null, avance: 'Preparando…', op }]);
        setTexto('');
        bajar();
        let intento = null, respuesta;
        try {
            if (!vocabRef.current && !op.vocab) await listo.current;
            const v = op.vocab || vocabRef.current || crearVocabulario({ ...valoresDelFrente(filas, ctx), columnas: claves, sinonimos });
            intento = entender(frase, v, { ignorar: op.ignorar || [] });
            op.ajustar?.(intento);
            const viewer = window.__mainViewer || window.NOP_VIEWER;
            const limpio = !intento.dudas.length && intento.accion !== 'noPuedo' && !intento.ausentes.length;

            // Las columnas que faltan, solo de los modelos con filas que interesan; el avance se ve, la caja sigue libre.
            const sel = intento.accion === 'seleccionado' ? filasSeleccionadas(filas) : null;
            const pedir = limpio ? columnasQuePide(intento, ctx) : [];
            if (pedir.length) {
                const deSel = sel && new Set(sel.map(inventoryRowKey));
                const soloFilas = deSel ? (f => deSel.has(inventoryRowKey(f))) : filtroBase(intento, ctx);
                const nombres = pedir.length <= 3 ? pedir.map(nombreCorto).join(', ') : `${pedir.length} columnas`;
                await asegurarColumnas(filas, pedir, {
                    soloFilas,
                    alAvanzar: (h, t) => t && poner({ avance: `Leyendo ${nombres}: ${h} de ${t} ${t === 1 ? 'modelo' : 'modelos'}…` }),
                });
            }

            if (limpio && intento.accion === 'mostrarTodo') {
                viewer?.showAll?.();
                window.dispatchEvent(new CustomEvent(EVENTOS.MOSTRAR_TODO));
                window.dispatchEvent(new CustomEvent('inventory-isolation-sync', { detail: { elementKeys: [], isolatedExtIds: [] } }));
                respuesta = { tipo: 'aviso', texto: 'Todo el modelo a la vista.' };
            } else if (limpio && intento.accion === 'planta') {
                respuesta = { tipo: 'aviso', texto: 'Vista en planta.' };
            } else if (limpio && intento.accion === 'seleccionado') {
                const enVisor = (viewer?.getAggregateSelection?.() || []).reduce((s, x) => s + x.selection.length, 0);
                respuesta = !sel.length && enVisor
                    ? { tipo: 'aviso', texto: `Hay ${enVisor.toLocaleString('es-PE')} ${enVisor === 1 ? 'elemento seleccionado' : 'elementos seleccionados'} en el visor, pero ninguno tiene fila en el inventario de este frente (suelen ser piezas internas o de otro frente).` }
                    : responderSeleccion(sel, ctx);
            } else if (limpio && intento.accion === 'colorear') {
                const g = intento.grupos[0];
                const prop = g?.tipo === 'campo' ? g.clave : g?.tipo === 'nivel' ? ctx.clavesNivel[0] : g?.tipo === 'categoria' ? ctx.claveCategoria : null;
                if (prop) {
                    window.dispatchEvent(new CustomEvent(EVENTOS.VER_EN_FILTERS, { detail: { propId: prop } }));
                    respuesta = { tipo: 'aviso', texto: `Coloreado por ${nombreCorto(prop)} en Filtros.` };
                } else respuesta = { tipo: 'pide', texto: 'Dime por qué colorear: por nivel, por categoría o por una columna.' };
            } else {
                respuesta = responder(intento, filas, ctx, { cajaDe: intento.revision?.tipo === 'duplicados' ? crearCajaDe() : null });
                if (respuesta.tipo === 'cifra' && respuesta.claves?.length) {
                    if (intento.accion === 'ocultar') {
                        const set = new Set(respuesta.claves);
                        for (const it of itemsDelVisor(filas.filter(f => set.has(inventoryRowKey(f))))) {
                            const m = viewer?.getAllModels().find(x => urnSegura(x.getData()?.urn) === urnSegura(it.urn));
                            if (m) viewer.hide(it.dbIds, m);
                        }
                    } else if (respuesta.aislar) aislar(respuesta.claves);
                }
            }
            if (limpio && (intento.accion === 'planta' || intento.tambien?.includes('planta'))) {
                const cubo = viewer?.getExtension?.('Autodesk.ViewCubeUi');
                try { cubo?.setViewCube ? cubo.setViewCube('top') : viewer?.setViewCube?.('top'); } catch { /* sin cubo */ }
            }
        } catch (err) {
            respuesta = { tipo: 'aviso', texto: `No pude responder: ${err?.message || err}` };
        }
        poner({ intento, respuesta, avance: null, ms: Math.round(performance.now() - t0) });
        bajar();
    }, [filas, ctx, claves, sinonimos, aislar, bajar]);

    // «placas» es la categoría X: se guarda como sinónimo del frente y se vuelve a preguntar.
    const guardarSinonimo = useCallback((h, palabra, categoria) => {
        const nuevos = { ...sinonimos, [palabra]: [...new Set([...(sinonimos[palabra] || []), categoria])] };
        try { localStorage.setItem(claveSinonimos(frente), JSON.stringify(nuevos)); } catch { /* sin almacén: vale para esta sesión */ }
        setSinonimos(nuevos);
        preguntar(h.pregunta, { ...h.op, vocab: crearVocabulario({ ...(valores || valoresDelFrente(filas, ctx)), columnas: claves, sinonimos: nuevos }) });
    }, [sinonimos, frente, preguntar, valores, filas, ctx, claves]);

    const columnasElegibles = useMemo(() => [...claves].sort((a, b) => nombreCorto(a).localeCompare(nombreCorto(b), 'es')), [claves]);
    const selectorDeColumna = alElegir => (
        <select className="preguntar-select" defaultValue="" onChange={e => e.target.value && alElegir(e.target.value)}>
            <option value="" disabled>Elegir columna…</option>
            {columnasElegibles.map(c => <option key={c} value={c}>{c.replace('::', ' › ')}</option>)}
        </select>
    );

    /** Los botones de un problema: qué es la palabra que no se entendió, en qué unidad, qué columna. */
    const opciones = (h) => {
        const r = h.respuesta;
        if (r.tipo === 'duda') {
            const dudas = r.dudas || [];
            if (!dudas.length) return <div className="preguntar-opciones">{SUGERENCIAS.map(s => <button key={s} className="preguntar-boton" onClick={() => preguntar(s)}>{s}</button>)}</div>;
            return (
                <div className="preguntar-opciones">
                    {dudas.filter(d => !d.numero).map(d => (
                        <label key={d.escrito} className="preguntar-opcion">
                            <span>«{d.escrito}» es la categoría…</span>
                            <select className="preguntar-select" defaultValue="" onChange={e => e.target.value && guardarSinonimo(h, d.escrito, e.target.value)}>
                                <option value="" disabled>Elegir categoría (se recuerda en este frente)</option>
                                {(vocab?.categorias || []).slice().sort((a, b) => a.localeCompare(b)).map(c => <option key={c} value={c}>{c}</option>)}
                            </select>
                        </label>
                    ))}
                    <button className="preguntar-boton" onClick={() => preguntar(h.pregunta, { ...h.op, ignorar: [...(h.op?.ignorar || []), ...dudas.map(d => d.escrito)] })}>
                        Responder sin {dudas.map(d => `«${d.escrito}»`).join(' ')}
                    </button>
                </div>
            );
        }
        if (r.tipo !== 'pide' || !r.pide) return null;
        const re = ajustar => preguntar(h.pregunta, { ...h.op, ajustar: i => { h.op?.ajustar?.(i); ajustar(i); } });
        if (r.pide.tipo === 'unidad') {
            return (
                <div className="preguntar-opciones preguntar-fila">
                    {UNIDADES.map(u => (
                        <button key={u} className="preguntar-boton" onClick={() => preguntar(h.intento.frase.replace(r.pide.escrito, `${r.pide.escrito} ${u}`), h.op)}>{r.pide.num} {u}</button>
                    ))}
                </div>
            );
        }
        if (r.pide.tipo === 'campo') return selectorDeColumna(c => re(i => { i.medida = { ...(i.medida || {}), tipo: 'campo', clave: c, elegida: true }; }));
        if (r.pide.tipo === 'parametro') return selectorDeColumna(c => re(i => { i.revision = { tipo: 'vacio', parametro: c, elegida: true }; }));
        if (r.pide.tipo === 'columnaDeMedida') return selectorDeColumna(c => re(i => { for (const f of i.filtros) if (f.tipo === 'medida') f.claveElegida = c; }));
        return null;
    };

    return (
        <div className="preguntar">
            <style>{CSS}</style>
            <div className="preguntar-cabeza">
                <span className="preguntar-titulo">PREGUNTAR</span>
                <span className="preguntar-cabeza-acciones">
                    {historial.length > 0 && <button className="preguntar-enlace" onClick={() => setHistorial([])}>Limpiar</button>}
                    {onClose && <button className="preguntar-cerrar" onClick={onClose} title="Cerrar" aria-label="Cerrar">×</button>}
                </span>
            </div>
            <div className="preguntar-lista" ref={lista}>
                {!historial.length && (
                    <div className="preguntar-vacio">
                        <p>Pregunta por lo que está cargado. Sin IA: cada cifra sale de las mismas filas que la Planilla. Si una palabra no se entiende, no hay cifra: se pregunta.</p>
                        {SUGERENCIAS.map(s => <button key={s} className="preguntar-sugerencia" onClick={() => preguntar(s)}>{s}</button>)}
                    </div>
                )}
                {historial.map(h => {
                    const r = h.respuesta;
                    const problema = r && ['duda', 'noPuedo', 'pide'].includes(r.tipo);
                    return (
                        <div key={h.id} className="preguntar-turno">
                            <div className="preguntar-pregunta">{h.pregunta}{h.op?.ignorar?.length ? <span className="preguntar-tenue"> (sin {h.op.ignorar.map(x => `«${x}»`).join(' ')})</span> : null}</div>
                            {!r && <div className="preguntar-avance">{h.avance}</div>}
                            {r && (
                                <div className={`preguntar-respuesta preguntar-${r.tipo}`}>
                                    {problema && <div className="preguntar-problema">{r.texto}</div>}
                                    {r.entendi && <div className="preguntar-entendi">Entendí: {r.entendi}</div>}
                                    {!problema && <div className={r.tipo === 'cifra' ? 'preguntar-cifra' : 'preguntar-aviso-texto'}>{r.texto}</div>}
                                    {opciones(h)}
                                    {r.tabla && (
                                        <table className="preguntar-tabla">
                                            <thead><tr>{r.tabla.columnas.map((c, i) => <th key={i}>{c}</th>)}</tr></thead>
                                            <tbody>{r.tabla.filas.slice(0, MAX_FILAS_TABLA).map((f, i) => (
                                                <tr key={i} title="Aislar estos elementos" onClick={() => f.claves?.length && aislar(f.claves)}>
                                                    {f.celdas.map((c, j) => <td key={j}>{c}</td>)}
                                                </tr>
                                            ))}</tbody>
                                        </table>
                                    )}
                                    {r.tabla?.filas.length > MAX_FILAS_TABLA && <div className="preguntar-tenue">Se muestran {MAX_FILAS_TABLA} de {r.tabla.filas.length} filas; «Copiar» las lleva todas.</div>}
                                    {r.tipo === 'cifra' && (
                                        <div className="preguntar-acciones">
                                            {r.claves?.length > 0 && <button onClick={() => aislar(r.claves)}>Aislar</button>}
                                            {r.claves?.length > 0 && <button onClick={() => verEnPlanilla(r.claves)}>Ver en la Planilla</button>}
                                            {r.tabla && <button onClick={() => copiar(r.tabla)}>Copiar tabla</button>}
                                            <span className="preguntar-ms">{h.ms?.toLocaleString('es-PE')} ms</span>
                                        </div>
                                    )}
                                </div>
                            )}
                        </div>
                    );
                })}
            </div>
            {preparando && <div className="preguntar-preparando">{preparando}</div>}
            <form className="preguntar-caja" onSubmit={e => { e.preventDefault(); preguntar(texto); }}>
                <input value={texto} onChange={e => setTexto(e.target.value)} placeholder="Pregunta por el modelo…" aria-label="Pregunta" />
                <button type="submit" disabled={!texto.trim()}>Preguntar</button>
            </form>
        </div>
    );
};

const CSS = `
.preguntar-lateral { position: fixed; top: 48px; right: 0; bottom: 0; width: 360px; z-index: 45; background: #ffffff;
  border-left: 1px solid #e8e6dc; box-shadow: -2px 0 8px rgba(20, 20, 19, 0.06); }
body.preguntar-abierto .viewcubeWrapper { right: 359px !important; }
.preguntar-cabeza-acciones { display: flex; align-items: center; gap: 8px; }
.preguntar-cerrar { background: none; border: none; color: #8a8880; font-size: 20px; line-height: 1; cursor: pointer; padding: 0 2px; }
.preguntar-cerrar:hover { color: #141413; }
.preguntar { display: flex; flex-direction: column; height: 100%; color: #30302e; font-size: 13px; }
.preguntar-cabeza { display: flex; align-items: center; justify-content: space-between; padding: 14px 16px 10px; }
.preguntar-titulo { font-weight: 600; font-size: 13px; letter-spacing: 0.6px; color: #141413; }
.preguntar-enlace { background: none; border: none; color: #8a8880; font-size: 12px; cursor: pointer; }
.preguntar-enlace:hover { color: #141413; }
.preguntar-lista { flex: 1; overflow-y: auto; padding: 0 16px 12px; }
.preguntar-vacio p { color: #72706b; margin: 4px 0 12px; line-height: 1.45; }
.preguntar-sugerencia { display: block; width: 100%; text-align: left; background: #ffffff; border: 1px solid #e8e6dc; border-radius: 4px;
  padding: 7px 10px; margin-bottom: 6px; color: #30302e; font-size: 13px; cursor: pointer; }
.preguntar-sugerencia:hover { border-color: #b0aea5; }
.preguntar-turno { margin-bottom: 16px; }
.preguntar-pregunta { color: #141413; font-weight: 600; margin-bottom: 4px; }
.preguntar-respuesta { line-height: 1.45; }
.preguntar-avance { color: #72706b; font-size: 12px; }
.preguntar-problema { font-size: 14px; font-weight: 600; color: #141413; line-height: 1.4; margin-bottom: 6px; padding-left: 8px; border-left: 3px solid #c6613f; }
.preguntar-pide .preguntar-problema { border-left-color: #507294; }
.preguntar-entendi { color: #72706b; font-size: 12px; margin-bottom: 2px; }
.preguntar-cifra { color: #141413; font-size: 14px; font-weight: 600; }
.preguntar-aviso-texto { color: #30302e; }
.preguntar-tenue { color: #8a8880; font-size: 12px; font-weight: 400; margin-top: 4px; }
.preguntar-opciones { display: flex; flex-direction: column; gap: 6px; margin-top: 6px; }
.preguntar-fila { flex-direction: row; flex-wrap: wrap; }
.preguntar-opcion { display: flex; flex-direction: column; gap: 4px; font-size: 12px; color: #30302e; }
.preguntar-boton { align-self: flex-start; background: #ffffff; border: 1px solid #cccac0; border-radius: 4px; padding: 5px 10px; color: #30302e; font-size: 13px; cursor: pointer; text-align: left; }
.preguntar-boton:hover { border-color: #8a8880; }
.preguntar-tabla { width: 100%; border-collapse: collapse; margin-top: 8px; font-size: 12px; font-variant-numeric: tabular-nums; }
.preguntar-tabla th { text-align: left; font-weight: 600; color: #72706b; border-bottom: 1px solid #e8e6dc; padding: 3px 6px 3px 0; }
.preguntar-tabla td { border-bottom: 1px solid #f1f0e8; padding: 3px 6px 3px 0; }
.preguntar-tabla tr:hover td { background: #f6f5f0; cursor: pointer; }
.preguntar-acciones { display: flex; align-items: center; gap: 4px; margin-top: 8px; flex-wrap: wrap; }
.preguntar-acciones button { background: none; border: 1px solid #e8e6dc; border-radius: 4px; padding: 3px 8px; color: #507294; font-size: 12px; cursor: pointer; }
.preguntar-acciones button:hover { border-color: #b0aea5; }
.preguntar-ms { margin-left: auto; color: #b0aea5; font-size: 11px; }
.preguntar-select { width: 100%; height: 28px; border: 1px solid #cccac0; border-radius: 2px; font: inherit; }
.preguntar-preparando { padding: 6px 16px; color: #72706b; font-size: 12px; border-top: 1px solid #f1f0e8; }
.preguntar-caja { display: flex; gap: 6px; padding: 10px 16px 14px; border-top: 1px solid #e8e6dc; }
.preguntar-caja input { flex: 1; min-width: 0; height: 30px; padding: 0 8px; border: 1px solid #cccac0; border-radius: 2px; font: inherit; color: #141413; }
.preguntar-caja input:focus-visible { outline: 2px solid #507294; outline-offset: 1px; }
.preguntar-caja button { height: 30px; padding: 0 12px; border: none; border-radius: 2px; background: #507294; color: #ffffff; font-size: 13px; cursor: pointer; }
.preguntar-caja button:disabled { background: #cccac0; cursor: default; }
`;

export default PreguntarPanel;
