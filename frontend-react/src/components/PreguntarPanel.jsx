// PREGUNTAR (8-dic-2026, docs/visor/86, F0 + F1). Una caja para preguntar al modelo cargado, como el asistente de
// Tandem pero SIN IA: la frase se entiende por reglas (lib/preguntar/entender.js) y la cifra sale de las mismas filas
// que la Planilla (lib/preguntar/responder.js). Cada respuesta dice cómo se calculó y deja aislar, ver en la Planilla
// o copiar la tabla. Lo que no entiende, lo dice.

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { crearVocabulario, entender } from '../lib/preguntar/entender.js';
import { contextoDelFrente, facetasDelFrente, responder } from '../lib/preguntar/responder.js';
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
const urnSegura = u => String(u ?? '').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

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

const PreguntarPanel = ({ models = [], onClose = null }) => {
    const [texto, setTexto] = useState('');
    const [historial, setHistorial] = useState([]);   // [{id, pregunta, respuesta, intento, ms}]
    const [ocupado, setOcupado] = useState(false);
    const [revision, setRevision] = useState(0);
    const lista = useRef(null);

    // Abierto a la derecha, el cubo de vistas del visor se corre a su izquierda para que no quede tapado.
    const lateral = !!onClose;
    useEffect(() => {
        if (!lateral) return undefined;
        document.body.classList.add('preguntar-abierto');
        return () => document.body.classList.remove('preguntar-abierto');
    }, [lateral]);

    // El inventario cambia (otro frente, columnas nuevas): se rehace el vocabulario.
    useEffect(() => {
        const otra = () => setRevision(r => r + 1);
        window.addEventListener('inventory-ready', otra);
        return () => window.removeEventListener('inventory-ready', otra);
    }, []);
    const filas = useMemo(() => window.postgresInventory || [], [revision]); // eslint-disable-line react-hooks/exhaustive-deps
    const claves = useMemo(() => clavesDelFrente(filas), [filas]);
    const ctx = useMemo(() => contextoDelFrente({ claves, modelos: models }), [claves, models]);
    const [vocab, setVocab] = useState(null);
    useEffect(() => {
        let vivo = true;
        (async () => {
            // Categoría, niveles y código de partida, bajados si aún no lo estaban: sin ellos no se entiende «nivel 1».
            try { await asegurarColumnas(filas, ctx.columnasNecesarias); } catch { /* se entiende con lo que haya */ }
            if (vivo) setVocab(crearVocabulario({ facetas: facetasDelFrente(filas, ctx), columnas: claves }));
        })();
        return () => { vivo = false; };
    }, [filas, ctx, claves]);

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

    const preguntar = useCallback(async (frase, parametro = null) => {
        if (!frase.trim() || !vocab) return;
        setOcupado(true);
        const t0 = performance.now();
        const intento = entender(frase, vocab);
        if (parametro) {
            if (intento.accion === 'sumar') intento.campo = parametro;
            else intento.auditoria = { ...(intento.auditoria || { tipo: 'vacio' }), parametro };
        }
        let respuesta;
        try {
            const viewer = window.__mainViewer || window.NOP_VIEWER;
            const pedir = [intento.campo, intento.auditoria?.parametro].filter(k => k && !k.startsWith('@'));
            if (pedir.length) await asegurarColumnas(filas, pedir);
            if (intento.accion === 'nada') {
                respuesta = { texto: intento.noEntendido.length
                    ? `No reconozco «${intento.noEntendido.join(' ')}» en este frente. Prueba con una categoría, un nivel o una disciplina, por ejemplo «${SUGERENCIAS[1]}».`
                    : 'Escribe qué quieres ver, contar, sumar o revisar.' };
            } else if (intento.accion === 'mostrarTodo') {
                viewer?.showAll?.();
                window.dispatchEvent(new CustomEvent(EVENTOS.MOSTRAR_TODO));
                window.dispatchEvent(new CustomEvent('inventory-isolation-sync', { detail: { elementKeys: [], isolatedExtIds: [] } }));
                respuesta = { texto: 'Todo el modelo a la vista.' };
            } else if (intento.accion === 'planta') {
                respuesta = { texto: 'Vista en planta.' };
            } else if (intento.accion === 'seleccionado') {
                const sel = new Set();
                for (const s of viewer?.getAggregateSelection?.() || []) {
                    const ext = window.rosettaToExtId?.[s.model.getData()?.urn] || window.rosettaToExtId?.[urnSegura(s.model.getData()?.urn)] || {};
                    for (const id of s.selection) if (ext[id] != null) sel.add(`${urnSegura(s.model.getData()?.urn)}|${ext[id]}`);
                }
                const elegidas = filas.filter(f => sel.has(`${urnSegura(f.source_urn || f.model_urn)}|${f.external_id}`));
                respuesta = elegidas.length
                    ? { ...responder({ accion: 'contar', condiciones: [], agruparPor: 'categoria' }, elegidas, ctx), texto: `${elegidas.length.toLocaleString('es-PE')} seleccionados.` }
                    : { texto: 'No hay nada seleccionado en el modelo.' };
            } else if (intento.accion === 'colorear') {
                const prop = intento.campo && !intento.campo.startsWith('@') ? intento.campo
                    : intento.agruparPor === 'nivel' ? ctx.clavesNivel[0] : intento.agruparPor === 'categoria' ? ctx.claveCategoria : null;
                if (prop) {
                    window.dispatchEvent(new CustomEvent(EVENTOS.VER_EN_FILTERS, { detail: { propId: prop } }));
                    respuesta = { texto: `Coloreado por ${prop.split('::').pop()} en Filtros.` };
                } else respuesta = { texto: 'Dime por qué colorear: por nivel, por categoría o una columna.' };
            } else {
                respuesta = responder(intento, filas, ctx, { cajaDe: intento.auditoria?.tipo === 'duplicados' ? crearCajaDe() : null });
                if (respuesta.claves && intento.accion === 'ocultar') {
                    for (const it of itemsDelVisor(filas.filter(f => new Set(respuesta.claves).has(inventoryRowKey(f))))) {
                        const m = viewer?.getAllModels().find(x => urnSegura(x.getData()?.urn) === urnSegura(it.urn));
                        if (m) viewer.hide(it.dbIds, m);
                    }
                } else if (respuesta.claves && respuesta.aislar && respuesta.claves.length) aislar(respuesta.claves);
            }
            if (intento.accion === 'planta' || intento.tambien?.includes('planta')) {
                const cubo = viewer?.getExtension?.('Autodesk.ViewCubeUi');
                try { cubo?.setViewCube ? cubo.setViewCube('top') : viewer?.setViewCube?.('top'); } catch { /* sin cubo */ }
            }
            if (intento.noEntendido.length && intento.accion !== 'nada') respuesta.aviso = `No usé: «${intento.noEntendido.join(' ')}».`;
        } catch (err) {
            respuesta = { texto: `No pude responder: ${err?.message || err}` };
        }
        const ms = Math.round(performance.now() - t0);
        setHistorial(h => [...h, { id: Date.now(), pregunta: frase, respuesta, intento, ms }]);
        setTexto('');
        setOcupado(false);
        requestAnimationFrame(() => lista.current?.scrollTo({ top: lista.current.scrollHeight }));
    }, [vocab, filas, ctx, aislar]);

    const columnasElegibles = useMemo(() => [...claves].sort((a, b) => a.localeCompare(b)), [claves]);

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
                        <p>Pregunta por lo que está cargado. Sin IA: cada cifra sale de las mismas filas que la Planilla.</p>
                        {SUGERENCIAS.map(s => <button key={s} className="preguntar-sugerencia" disabled={!vocab} onClick={() => preguntar(s)}>{s}</button>)}
                    </div>
                )}
                {historial.map(h => (
                    <div key={h.id} className="preguntar-turno">
                        <div className="preguntar-pregunta">{h.pregunta}</div>
                        <div className="preguntar-respuesta">
                            <div>{h.respuesta.texto}</div>
                            {h.respuesta.aviso && <div className="preguntar-aviso">{h.respuesta.aviso}</div>}
                            {h.respuesta.pide && (
                                <select className="preguntar-select" defaultValue="" onChange={e => e.target.value && preguntar(h.pregunta, e.target.value)}>
                                    <option value="" disabled>Elegir columna…</option>
                                    {columnasElegibles.map(c => <option key={c} value={c}>{c.replace('::', ' › ')}</option>)}
                                </select>
                            )}
                            {h.respuesta.tabla && (
                                <table className="preguntar-tabla">
                                    <thead><tr>{h.respuesta.tabla.columnas.map((c, i) => <th key={i}>{c}</th>)}</tr></thead>
                                    <tbody>{h.respuesta.tabla.filas.slice(0, MAX_FILAS_TABLA).map((f, i) => (
                                        <tr key={i} title="Aislar estos elementos" onClick={() => f.claves?.length && aislar(f.claves)}>
                                            {f.celdas.map((c, j) => <td key={j}>{c}</td>)}
                                        </tr>
                                    ))}</tbody>
                                </table>
                            )}
                            {h.respuesta.tabla?.filas.length > MAX_FILAS_TABLA && <div className="preguntar-aviso">Se muestran {MAX_FILAS_TABLA} de {h.respuesta.tabla.filas.length} filas; «Copiar» las lleva todas.</div>}
                            {(h.respuesta.claves?.length > 0 || h.respuesta.tabla) && (
                                <div className="preguntar-acciones">
                                    {h.respuesta.claves?.length > 0 && <button onClick={() => aislar(h.respuesta.claves)}>Aislar</button>}
                                    {h.respuesta.claves?.length > 0 && <button onClick={() => verEnPlanilla(h.respuesta.claves)}>Ver en la Planilla</button>}
                                    {h.respuesta.tabla && <button onClick={() => copiar(h.respuesta.tabla)}>Copiar tabla</button>}
                                    <span className="preguntar-ms">{h.ms.toLocaleString('es-PE')} ms</span>
                                </div>
                            )}
                        </div>
                    </div>
                ))}
            </div>
            <form className="preguntar-caja" onSubmit={e => { e.preventDefault(); preguntar(texto); }}>
                <input value={texto} onChange={e => setTexto(e.target.value)} disabled={ocupado}
                    placeholder={vocab ? 'Pregunta por el modelo…' : 'Preparando el vocabulario del frente…'} aria-label="Pregunta" />
                <button type="submit" disabled={ocupado || !texto.trim() || !vocab}>Preguntar</button>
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
.preguntar-sugerencia:hover:not(:disabled) { border-color: #b0aea5; }
.preguntar-turno { margin-bottom: 14px; }
.preguntar-pregunta { color: #141413; font-weight: 600; margin-bottom: 4px; }
.preguntar-respuesta { line-height: 1.45; }
.preguntar-aviso { color: #8a8880; font-size: 12px; margin-top: 4px; }
.preguntar-tabla { width: 100%; border-collapse: collapse; margin-top: 8px; font-size: 12px; font-variant-numeric: tabular-nums; }
.preguntar-tabla th { text-align: left; font-weight: 600; color: #72706b; border-bottom: 1px solid #e8e6dc; padding: 3px 6px 3px 0; }
.preguntar-tabla td { border-bottom: 1px solid #f1f0e8; padding: 3px 6px 3px 0; }
.preguntar-tabla tr:hover td { background: #f6f5f0; cursor: pointer; }
.preguntar-acciones { display: flex; align-items: center; gap: 4px; margin-top: 8px; flex-wrap: wrap; }
.preguntar-acciones button { background: none; border: 1px solid #e8e6dc; border-radius: 4px; padding: 3px 8px; color: #507294; font-size: 12px; cursor: pointer; }
.preguntar-acciones button:hover { border-color: #b0aea5; }
.preguntar-ms { margin-left: auto; color: #b0aea5; font-size: 11px; }
.preguntar-select { margin-top: 6px; width: 100%; height: 28px; border: 1px solid #cccac0; border-radius: 2px; font: inherit; }
.preguntar-caja { display: flex; gap: 6px; padding: 10px 16px 14px; border-top: 1px solid #e8e6dc; }
.preguntar-caja input { flex: 1; min-width: 0; height: 30px; padding: 0 8px; border: 1px solid #cccac0; border-radius: 2px; font: inherit; color: #141413; }
.preguntar-caja input:focus-visible { outline: 2px solid #507294; outline-offset: 1px; }
.preguntar-caja button { height: 30px; padding: 0 12px; border: none; border-radius: 2px; background: #507294; color: #ffffff; font-size: 13px; cursor: pointer; }
.preguntar-caja button:disabled { background: #cccac0; cursor: default; }
`;

export default PreguntarPanel;
