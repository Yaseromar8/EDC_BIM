// PREGUNTAR (8-dic-2026, docs/visor/86). Una caja para preguntar al modelo cargado, como el asistente de Tandem pero
// SIN IA: la frase se entiende por reglas (lib/preguntar/entender.js) y la cifra sale de las mismas filas que la
// Planilla (lib/preguntar/responder.js). v2 (§8): NADA SOBRA. Si queda una palabra sin usar no hay cifra: el problema
// va arriba, en grande, con botones (es una categoría → se guarda como sinónimo del frente; responder sin ella). Lo
// que no se calcula (interferencias, geometría, normas) se dice. Las columnas que faltan se bajan solo de los modelos
// que hacen falta, con avance, y la caja NUNCA se bloquea.
// CLAUDE (11-dic-2026, docs/visor/92): si la gramática no entiende la frase, o la frase es abierta («qué está mal»), y
// el administrador de la obra lo tiene encendido, la pregunta va a Claude (lib/preguntar/conClaude.js). Claude no
// calcula: pide fichas que se ejecutan aquí. La respuesta dice que es de Claude, cuánto costó y cuánto tardó.

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { crearVocabulario, entender, continuar } from '../lib/preguntar/entender.js';
import { fichaDeIntento, validarFicha } from '../lib/preguntar/ficha.js';
import { GRAMATICA, RELLENO } from '../lib/preguntar/sinonimos.js';
import { columnasQuePide, contextoDelFrente, descripcionDelIntento, filtroBase, responder, responderSeleccion, valoresDelFrente } from '../lib/preguntar/responder.js';
import { leer, guardar, anotarNoEntendida, quitarNoEntendida, aprendidaDe, aprender, olvidar, cambiarFrase } from '../lib/preguntar/almacenDelFrente.js';
import { leerDelEquipo, guardarEnEquipo, restaurarEnEquipo, anotarEnEquipo, quitarDelEquipo, frasesQuitadas, pendientesDeSubir } from '../lib/preguntar/servidorDelFrente.js';
import { preguntarAClaude, leerEstadoDeClaude, guardarAjustesDeClaude, esAbierta, etiquetaDeClaude } from '../lib/preguntar/conClaude.js';
import { pedirPlanilla } from '../utils/planillaServidor';
import PreguntarReferencias from './PreguntarReferencias.jsx';
import { asegurarColumnas, columnasSinBajar, estrechoDelInventario, modelosQueFaltan } from '../lib/inventarioPorModelo.js';
import { inventoryRowKey } from '../lib/inventoryIdentity.js';
import { EVENTOS } from '../lib/aislamientoTemporal.js';
import LogoTrazo from './LogoTrazo.jsx';

// La A de ALEPHIA: quieta; con el ratón sobre el botón que la contiene, se dibuja de un trazo
export const IconoPreguntar = () => <LogoTrazo alto={15} grosor={30} modo="alPasar" velocidad={1.4} />;

const SUGERENCIAS = ['¿Cuántas columnas hay por nivel?', 'Aísla los muros del nivel 1', 'Elementos sin nivel por modelo', 'Niveles mal escritos'];
const MAX_FILAS_TABLA = 60;
const UNIDADES = ['mm', 'cm', 'm', 'pulgadas'];
// ── Presentación (docs/visor/87) ─────────────────────────────────────────────────────────────────────────────
// Lo que va entre «» (columnas, niveles, valores) sale como pastilla; un nombre largo se recorta por el principio,
// porque lo que distingue es el final («…ST-000001»). En la cabeza, en negrita solo la cifra y la palabra que la sigue.
const recortar = s => (s.length > 34 ? `…${s.slice(-32)}` : s);
const conPastillas = s => String(s ?? '').split(/«([^»]*)»/).map((x, i) => (i % 2
    ? <code key={i} className="preguntar-pastilla" title={x}>{recortar(x)}</code>
    : x));
const conCifra = s => {
    const m = /^(\d[\d.,]*(?:\s[^\s.,:;]+)?)([\s\S]*)$/.exec(String(s ?? ''));
    return m ? <><strong>{m[1]}</strong>{conPastillas(m[2])}</> : conPastillas(s);
};
const NUMERICA = /^-?[\d.,]+(\s?\S{1,3})?$/;
const tiempo = ms => (ms == null ? '' : ms < 1000 ? `${ms.toLocaleString('es-PE')} ms`
    : `${(ms / 1000).toLocaleString('es-PE', { maximumFractionDigits: 1 })} s`);
const IconoCopiar = () => (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <rect x="8" y="8" width="12" height="12" rx="1.5" /><path d="M16 8V5.5A1.5 1.5 0 0 0 14.5 4h-9A1.5 1.5 0 0 0 4 5.5v9A1.5 1.5 0 0 0 5.5 16H8" />
    </svg>
);
const IconoEnviar = () => (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M12 19V5" /><path d="m6 11 6-6 6 6" />
    </svg>
);

const urnSegura = u => String(u ?? '').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const nombreCorto = k => String(k).split('::').pop();

// Sinónimos, estándar, frases no entendidas y aprendidas: por frente, en este navegador (lib/preguntar/almacenDelFrente.js).
// Compartirlos entre usuarios pide guardarlos en el servidor (migración): decisión del dueño (doc 91 §4).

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

/**
 * CARGA INCOMPLETA (10-dic-2026, docs/visor/89 §5). Leer columnas con un tope: si en TOPE_SIN_AVANCE ningún modelo
 * termina, se corta (la petición en vuelo también) y se dice qué modelos faltaron. Sin ellos no hay cifra: estaría
 * incompleta. Devuelve { faltan: [{ nombre }], motivo } — faltan vacío: todo leído.
 */
const TOPE_SIN_AVANCE = 45000;
async function leerColumnasConTope(filas, claves, { soloFilas = null, alAvanzar = null } = {}) {
    if (!claves.length) return { faltan: [], motivo: null };
    const corte = new AbortController();
    let reloj = null;
    const rearmar = () => {
        clearTimeout(reloj);
        reloj = setTimeout(() => corte.abort(new DOMException(`sin respuesta en ${TOPE_SIN_AVANCE / 1000} s`, 'TimeoutError')), TOPE_SIN_AVANCE);
    };
    let motivo = null;
    rearmar();
    try {
        await asegurarColumnas(filas, claves, { soloFilas, senal: corte.signal, alAvanzar: (h, t) => { rearmar(); alAvanzar?.(h, t); } });
    } catch (err) {
        motivo = corte.signal.aborted ? String(corte.signal.reason?.message || 'tiempo agotado') : String(err?.message || err);
    } finally { clearTimeout(reloj); }
    const faltan = modelosQueFaltan(filas, claves, soloFilas);
    return { faltan, motivo: faltan.length ? (motivo || 'no llegaron') : null };
}
const avisoDeFaltan = (claves, { faltan, motivo }) => {
    const que = claves.length <= 3 ? claves.map(nombreCorto).join(', ') : `${claves.length} columnas`;
    const lista = faltan.slice(0, 4).map(m => m.nombre).join(', ') + (faltan.length > 4 ? ` y ${faltan.length - 4} más` : '');
    return { tipo: 'aviso', reintentar: true,
        texto: `No terminé de leer ${que} en ${faltan.length === 1 ? 'un modelo' : `${faltan.length} modelos`}: ${lista} (${motivo}). `
            + `Sin ${faltan.length === 1 ? 'ese modelo' : 'esos modelos'} la cifra estaría incompleta, así que no la doy.` };
};

/** ¿El inventario del frente está cargando? `null` mientras carga; una lista (aunque vacía) cuando llegó (App.tagInventory). */
const PLAZO_INVENTARIO_EN_CAMINO = 120000;   // el mismo que Filtros (filterRuntimeBridge)
const inventarioCargando = () => !Array.isArray(window.postgresInventory)
    || (typeof window.__inventarioEnCamino === 'number' && window.__inventarioEnCamino > 0 && Date.now() - window.__inventarioEnCamino < PLAZO_INVENTARIO_EN_CAMINO);

/** ¿Puede ser una categoría la palabra que no se entendió? «placas» sí; «porcentaje», «más», «7» no. */
const puedeSerCategoria = d => !d.numero && /^[a-zñ ]+$/.test(d.escrito) && d.escrito.split(' ').every(p => p.length >= 4 && !GRAMATICA.has(p) && !RELLENO.has(p));

/**
 * Los parámetros con dato en unas filas, para «qué parámetros tienen las columnas». En el inventario estrecho, las
 * columnas bajadas se cuentan en esas filas; las que no se han bajado, con la cifra del modelo entero (exacto: false).
 */
function catalogoDeFilas(todas) {
    const e = estrechoDelInventario(todas);
    if (!e) return null;
    let indice = null;
    return de => {
        indice ??= new Map(todas.map((f, i) => [f, i]));
        const salida = new Map();
        const pos = de.map(f => indice.get(f)).filter(i => i !== undefined);
        for (const b of e.bloques) {
            const mias = pos.filter(i => i >= b.desde && i < b.hasta);
            if (!mias.length) continue;
            for (const c of b.catalogo.values()) {
                const ya = salida.get(c.clave);
                if (b.cargadas.has(c.clave)) {
                    let n = 0;
                    for (const i of mias) { const x = todas[i][c.clave]; if (x !== undefined && x !== null && String(x).trim() !== '') n++; }
                    salida.set(c.clave, { clave: c.clave, n: (ya?.exacto !== false ? (ya?.n || 0) : 0) + n, exacto: ya ? ya.exacto : true });
                } else salida.set(c.clave, { clave: c.clave, n: (ya?.n || 0) + c.n, exacto: false });
            }
        }
        return [...salida.values()];
    };
}

/**
 * PINTAR Y FILTROS (10-dic-2026, docs/visor/89 §5). El visor tiene un solo juego de colores. Al pintar o quitar colores
 * desde aquí, el tema de Filtros se apaga de verdad (`filtros-soltar-colores`: se desmarca, no se queda marcado sin
 * verse). Y cuando Filtros vuelve a encender un tema (`filtros-toman-colores`), lo pintado desde aquí se quita antes,
 * para que no queden tonos de los dos. El oyente vive en el módulo: vale aunque el panel esté cerrado.
 */
let pintadoDesdeAqui = false;
function quitarMisColores() {
    if (!pintadoDesdeAqui) return;
    pintadoDesdeAqui = false;
    const viewer = window.__mainViewer || window.NOP_VIEWER;
    for (const m of viewer?.getAllModels?.() || []) viewer.clearThemingColors(m);
}
if (typeof window !== 'undefined') window.addEventListener('filtros-toman-colores', quitarMisColores);

/** Pinta elementos (filas) por color en el visor, a trozos para no congelar la página (como Filtros). */
async function pintarEnVisor(filas, grupos) {
    const viewer = window.__mainViewer || window.NOP_VIEWER;
    const THREE = window.THREE;
    if (!viewer || !THREE) return;
    window.dispatchEvent(new CustomEvent('filtros-soltar-colores'));
    pintadoDesdeAqui = true;
    const color = new Map();
    for (const g of grupos) for (const k of g.claves) color.set(k, g.hex);
    const porColor = new Map();
    for (const f of filas) { const hex = color.get(inventoryRowKey(f)); if (hex) { if (!porColor.has(hex)) porColor.set(hex, []); porColor.get(hex).push(f); } }
    const modelos = new Map(viewer.getAllModels().map(m => [urnSegura(m.getData()?.urn), m]));
    for (const m of modelos.values()) viewer.clearThemingColors(m);
    let hechos = 0;
    for (const [hex, fs] of porColor) {
        const rgb = parseInt(hex.slice(1), 16);
        const v4 = new THREE.Vector4(((rgb >> 16) & 255) / 255, ((rgb >> 8) & 255) / 255, (rgb & 255) / 255, 0.6);
        for (const it of itemsDelVisor(fs)) {
            const m = modelos.get(urnSegura(it.urn));
            if (!m) continue;
            for (const id of it.dbIds) {
                viewer.setThemingColor(id, v4, m, false);
                if (++hechos % 5000 === 0) await new Promise(r => setTimeout(r, 0));   // como Filters: rAF se para con la pestaña oculta
            }
        }
    }
    viewer.impl?.invalidate?.(true, true, true);
}
function quitarColoresDelVisor() {
    window.dispatchEvent(new CustomEvent('filtros-soltar-colores'));
    pintadoDesdeAqui = false;
    const viewer = window.__mainViewer || window.NOP_VIEWER;
    for (const m of viewer?.getAllModels?.() || []) viewer.clearThemingColors(m);
    viewer?.impl?.invalidate?.(true, true, true);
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

/** Oculta en el visor los elementos de estas claves. */
function ocultarEnVisor(filas, claves) {
    const viewer = window.__mainViewer || window.NOP_VIEWER;
    const set = new Set(claves);
    for (const it of itemsDelVisor(filas.filter(f => set.has(inventoryRowKey(f))))) {
        const m = viewer?.getAllModels().find(x => urnSegura(x.getData()?.urn) === urnSegura(it.urn));
        if (m) viewer.hide(it.dbIds, m);
    }
}

const PreguntarPanel = ({ models = [], onClose = null }) => {
    const [texto, setTexto] = useState('');
    const [historial, setHistorial] = useState([]);   // [{id, pregunta, intento, respuesta, ms, avance, op}]
    const [revision, setRevision] = useState(0);
    const [preparando, setPreparando] = useState(null);   // avance mientras se leen categorías y niveles
    const [pestana, setPestana] = useState('conversacion');   // 'conversacion' | 'referencias' (docs/visor/88)
    const lista = useRef(null);
    const esperando = useRef(new Map());   // turnos preguntados mientras cargaba el modelo: id -> { frase, op }
    const ultimo = useRef(null);   // el intento de la última respuesta con cifra: para «¿y en el segundo nivel?», «aíslalas»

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
    const [sinonimos, setSinonimos] = useState(() => leer('sinonimos', frente));
    const [estandar, setEstandar] = useState(() => leer('estandar', frente));
    const [noEntendidas, setNoEntendidas] = useState(() => leer('noEntendidas', frente));
    const [aprendidas, setAprendidas] = useState(() => leer('aprendidas', frente));
    // Lo del frente, compartido con el equipo (migración 55, docs/visor/91 §4). Mientras el servidor responde, y si no
    // lo guarda, se usa lo de este navegador. `equipo.modo`: 'navegador' | 'equipo'.
    const [equipo, setEquipo] = useState({ modo: 'navegador', aviso: '', puedeEditar: true, versiones: {}, error: '', pendientes: [] });
    const equipoRef = useRef(equipo);
    equipoRef.current = equipo;
    const recargarDelEquipo = useCallback(async () => {
        const f = frente;
        const r = await leerDelEquipo(pedirPlanilla, f);
        if (f !== frenteRef.current) return;   // ya es otro frente
        if (r.modo !== 'equipo') {
            setEquipo({ modo: 'navegador', aviso: r.aviso, puedeEditar: true, versiones: {}, error: '', pendientes: [] });
            return;
        }
        const local = { estandar: leer('estandar', f), sinonimos: leer('sinonimos', f), aprendidas: leer('aprendidas', f) };
        setSinonimos(r.datos.sinonimos); setEstandar(r.datos.estandar);
        setNoEntendidas(r.datos.noEntendidas); setAprendidas(r.datos.aprendidas);
        setEquipo({ modo: 'equipo', aviso: r.aviso, puedeEditar: r.puedeEditar, versiones: r.versiones, error: '',
            pendientes: r.puedeEditar ? pendientesDeSubir(local, r.datos) : [] });
    }, [frente]);
    const frenteRef = useRef(frente);
    frenteRef.current = frente;
    useEffect(() => {
        setSinonimos(leer('sinonimos', frente)); setEstandar(leer('estandar', frente));
        setNoEntendidas(leer('noEntendidas', frente)); setAprendidas(leer('aprendidas', frente));
        setEquipo({ modo: 'navegador', aviso: '', puedeEditar: true, versiones: {}, error: '', pendientes: [] });
        if (frente) recargarDelEquipo();
    }, [frente, recargarDelEquipo]);
    // Claude (docs/visor/92): ¿puede este usuario preguntarle en este frente? Solo el administrador, con Claude encendido.
    const [claude, setClaude] = useState({ disponible: false, motivo: '', admin: false });
    const claudeRef = useRef(claude);
    claudeRef.current = claude;
    const recargarClaude = useCallback(async () => {
        const f = frente;
        const e = await leerEstadoDeClaude(pedirPlanilla, f);
        if (f === frenteRef.current) setClaude(e);
    }, [frente]);
    useEffect(() => { setClaude({ disponible: false, motivo: '', admin: false }); if (frente) recargarClaude(); }, [frente, recargarClaude]);
    const cambiarClaude = useCallback(async ajustes => {
        const r = await guardarAjustesDeClaude(pedirPlanilla, frente, ajustes);
        if (r.ok) setClaude(r); else setClaude(c => ({ ...c, error: r.error }));
    }, [frente]);
    /** Guarda un tipo: en el servidor si el frente es del equipo (y si falla, se dice y se vuelve a leer); si no, aquí. */
    const persistir = useCallback(async (tipo, valor) => {
        if (equipoRef.current.modo !== 'equipo') { guardar(tipo, frente, valor); return; }
        const r = await guardarEnEquipo(pedirPlanilla, frente, tipo, valor);
        if (!r.ok) { setEquipo(e => ({ ...e, error: r.error })); recargarDelEquipo(); return; }
        setEquipo(e => ({ ...e, error: '', pendientes: e.pendientes.filter(t => t !== tipo) }));
        if (!r.sinCambios) recargarDelEquipo();
    }, [frente, recargarDelEquipo]);
    const noEntendidasRef = useRef(noEntendidas);
    noEntendidasRef.current = noEntendidas;
    // El estándar y los sinónimos van en el contexto, pero cambiarlos no vuelve a leer categorías y niveles (`ctxBase`).
    const ctxBase = useMemo(() => contextoDelFrente({ claves, modelos: models }), [claves, models]);
    const ctx = useMemo(() => ({ ...ctxBase, estandar, sinonimos }), [ctxBase, estandar, sinonimos]);
    const aprendidasRef = useRef(aprendidas);
    aprendidasRef.current = aprendidas;

    // Categoría y niveles hacen falta para entender «nivel 1»: se leen al abrir, con avance, sin bloquear la caja.
    const [valores, setValores] = useState(null);
    const listo = useRef(null);   // promesa de los valores del frente: una pregunta hecha antes espera a que estén
    useEffect(() => {
        let vivo = true;
        setValores(null);
        listo.current = (async () => {
            // Si no terminan, se entiende con lo que haya: cada pregunta las vuelve a pedir y, si siguen faltando, no da cifra.
            await leerColumnasConTope(filas, ctxBase.columnasNecesarias, {
                alAvanzar: (h, t) => vivo && t > 1 && setPreparando(h < t ? `Leyendo categorías y niveles: ${h} de ${t} modelos…` : null),
            });
            const v = valoresDelFrente(filas, ctxBase);
            if (vivo) { setValores({ de: filas, v }); setPreparando(null); }
            return v;
        })();
        return () => { vivo = false; };
    }, [filas, ctxBase]);
    // El vocabulario es de ESTAS filas: con un inventario nuevo, el anterior no vale (decía «no hay puertas» al llegar).
    const vocab = useMemo(() => (valores?.de === filas ? crearVocabulario({ ...valores.v, columnas: claves, sinonimos }) : null), [valores, filas, claves, sinonimos]);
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
        const tsv = [tabla.columnas, ...tabla.filas.map(f => f.celdas), ...(tabla.total ? [tabla.total] : [])].map(r => r.join('\t')).join('\n');
        navigator.clipboard?.writeText(tsv);
    }, []);
    const bajar = useCallback(() => requestAnimationFrame(() => lista.current?.scrollTo({ top: lista.current.scrollHeight })), []);

    /**
     * Pregunta. `op.ignorar`: palabras que el usuario pidió no tener en cuenta; `op.ajustar(intento)`: lo que eligió en
     * un «pide» (columna); `op.vocab`: el vocabulario recién cambiado (un sinónimo nuevo).
     */
    const preguntar = useCallback(async (frase, op = {}) => {
        if (!frase.trim()) return;
        const id = op.turno ?? (Date.now() + Math.random());   // `turno`: se responde en un turno que ya está (reintentar, esperar)
        const opTurno = { ...op, turno: undefined };
        const t0 = performance.now();
        const poner = cambios => setHistorial(h => h.map(x => (x.id === id ? { ...x, ...cambios } : x)));
        if (op.turno) poner({ respuesta: null, avance: 'Preparando…', op: opTurno });
        else setHistorial(h => [...h, { id, pregunta: frase, respuesta: null, avance: 'Preparando…', op: opTurno }]);
        setTexto('');
        bajar();
        // ANTES DE QUE CARGUE EL FRENTE no hay nada que contar: se espera y se responde al llegar (no «no hay …»).
        if (inventarioCargando() || filas !== window.postgresInventory) {
            poner({ avance: 'Cargando el modelo… respondo cuando termine.' });
            esperando.current.set(id, { frase, op: opTurno });
            return;
        }
        let intento = null, respuesta, deAprendida = null, aprendidaQueNoVale = null;
        // CLAUDE: lo que la gramática no entiende, o una frase abierta (esta va DIRECTA, sin que la gramática aísle ni
        // pinte nada antes). Lo que el usuario ya corrigió (sin una palabra, con una columna elegida, con un sinónimo
        // nuevo) se queda en la gramática; «Responder sin Claude» también.
        const corregida = op.ignorar?.length || op.ajustar || op.vocab || op.sinClaude;
        const directaAClaude = claudeRef.current.disponible && !corregida && esAbierta(frase);
        if (!directaAClaude) try {
            if (!vocabRef.current && !op.vocab) await listo.current;
            const v = op.vocab || vocabRef.current || crearVocabulario({ ...valoresDelFrente(filas, ctx), columnas: claves, sinonimos });
            // Una frase aprendida en este frente (Parte 3, doc 91) responde con su ficha, validada contra el frente de hoy.
            const aprendida = !op.ignorar?.length && !op.ajustar ? aprendidaDe(aprendidasRef.current, frase) : null;
            if (aprendida) {
                const va = validarFicha(aprendida.ficha, { ctx, vocab: v });
                if (va.ok) { intento = { ...va.intento, frase }; deAprendida = aprendida; } else aprendidaQueNoVale = va.motivos;
            }
            if (!intento) intento = entender(frase, v, { ignorar: op.ignorar || [] });
            // Seguir la pregunta anterior: «¿y en el segundo nivel?», «aíslalas», «solo los de arquitectura».
            const sinAnterior = intento.seguimiento === 'fuerte' && !ultimo.current && !intento.dudas.length;
            if (intento.seguimiento && ultimo.current) intento = continuar(ultimo.current, intento);
            op.ajustar?.(intento);
            const viewer = window.__mainViewer || window.NOP_VIEWER;
            const limpio = !intento.dudas.length && intento.accion !== 'noPuedo' && !intento.ausentes.length && !sinAnterior;
            // La ficha (docs/visor/89): toda frase se traduce a la consulta estructurada y se valida; es el contrato.
            const ficha = limpio && !['seleccionado', 'planta'].includes(intento.accion) ? fichaDeIntento(intento) : null;
            const validada = ficha ? validarFicha(ficha, { ctx, vocab: v }) : null;

            // Las columnas que faltan, solo de los modelos con filas que interesan; el avance se ve, la caja sigue libre.
            const sel = intento.accion === 'seleccionado' ? filasSeleccionadas(filas) : null;
            const pedir = limpio ? columnasQuePide(intento, ctx) : [];
            let incompleta = null;
            if (limpio) {   // categoría y niveles en TODOS los modelos (sin ellos no se sabe qué filas cumplen)
                const lectura = await leerColumnasConTope(filas, ctx.columnasNecesarias, {
                    alAvanzar: (h, t) => t && poner({ avance: `Leyendo categorías y niveles: ${h} de ${t} ${t === 1 ? 'modelo' : 'modelos'}…` }),
                });
                if (lectura.faltan.length) incompleta = avisoDeFaltan(ctx.columnasNecesarias, lectura);
            }
            if (pedir.length && !incompleta) {
                const deSel = sel && new Set(sel.map(inventoryRowKey));
                const soloFilas = deSel ? (f => deSel.has(inventoryRowKey(f))) : filtroBase(intento, ctx);
                const nombres = pedir.length <= 3 ? pedir.map(nombreCorto).join(', ') : `${pedir.length} columnas`;
                const lectura = await leerColumnasConTope(filas, pedir, {
                    soloFilas,
                    alAvanzar: (h, t) => t && poner({ avance: `Leyendo ${nombres}: ${h} de ${t} ${t === 1 ? 'modelo' : 'modelos'}…` }),
                });
                if (lectura.faltan.length) incompleta = avisoDeFaltan(pedir, lectura);
            }

            if (incompleta) {
                respuesta = incompleta;
            } else if (sinAnterior) {
                respuesta = { tipo: 'pide', texto: '¿Sobre qué? No hay una pregunta anterior en esta conversación: escribe la pregunta entera («las puertas del segundo nivel»).' };
            } else if (validada && !validada.ok) {
                respuesta = { tipo: 'aviso', texto: `No pude armar la consulta: ${validada.motivos.join(' ')}` };
            } else if (limpio && intento.accion === 'quitarColores') {
                quitarColoresDelVisor();
                respuesta = { tipo: 'aviso', texto: 'Colores quitados.' };
            } else if (limpio && intento.accion === 'mostrarTodo') {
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
            } else {
                respuesta = responder(intento, filas, ctx, { cajaDe: intento.revision?.tipo === 'duplicados' ? crearCajaDe() : null,
                    catalogoDe: intento.accion === 'catalogo' ? catalogoDeFilas(filas) : null });
                if (respuesta.tipo === 'cifra') { respuesta.ficha = ficha; ultimo.current = intento; }
                if (respuesta.tipo === 'cifra' && respuesta.pintar) await pintarEnVisor(filas, respuesta.pintar);
                if (respuesta.tipo === 'cifra' && respuesta.claves?.length) {
                    if (intento.accion === 'ocultar' || intento.tambien?.includes('ocultar')) ocultarEnVisor(filas, respuesta.claves);
                    else if (respuesta.aislar) aislar(respuesta.claves);
                }
            }
            if (limpio && (intento.accion === 'planta' || intento.tambien?.includes('planta'))) {
                const cubo = viewer?.getExtension?.('Autodesk.ViewCubeUi');
                try { cubo?.setViewCube ? cubo.setViewCube('top') : viewer?.setViewCube?.('top'); } catch { /* sin cubo */ }
            }
        } catch (err) {
            respuesta = { tipo: 'aviso', texto: `No pude responder: ${err?.message || err}` };
        }
        if (directaAClaude || (claudeRef.current.disponible && !corregida && !deAprendida && respuesta?.tipo === 'duda')) {
            const gramatica = respuesta || null;
            try {
                if (!vocabRef.current) await listo.current;
                let caja;
                const hayVisor = !!(window.__mainViewer || window.NOP_VIEWER);
                const frenteClaude = {
                    filas, ctx, vocab: vocabRef.current || crearVocabulario({ ...valoresDelFrente(filas, ctx), columnas: claves, sinonimos }),
                    op: { cajaDe: hayVisor ? (f => (caja === undefined ? (caja = crearCajaDe()) : caja)?.(f) ?? null) : null, catalogoDe: catalogoDeFilas(filas) },
                    leerColumnas: (columnas, soloFilas) => leerColumnasConTope(filas, columnas, {
                        soloFilas, alAvanzar: (h, t) => t && poner({ avance: `Leyendo ${columnas.length <= 3 ? columnas.map(nombreCorto).join(', ') : `${columnas.length} columnas`}: ${h} de ${t} ${t === 1 ? 'modelo' : 'modelos'}…` }),
                    }),
                };
                const c = await preguntarAClaude({ pedir: pedirPlanilla, scope: frente, frase, frente: frenteClaude, alAvanzar: a => poner({ avance: a }) });
                if (c.tipo === 'claude') {
                    respuesta = { ...c, gramatica };
                    const vis = c.visible;
                    if (vis?.pintar) await pintarEnVisor(filas, vis.pintar);
                    if (vis?.claves?.length) { if (vis.ver === 'ocultar') ocultarEnVisor(filas, vis.claves); else if (vis.ver === 'aislar') aislar(vis.claves); }
                } else respuesta = { tipo: 'aviso', texto: `Claude: ${c.texto}`, gramatica };
            } catch (err) {
                respuesta = { tipo: 'aviso', texto: `No pude preguntar a Claude: ${err?.message || err}`, gramatica };
            }
            recargarClaude();   // el gasto de hoy
        }
        const notaAprendida = deAprendida ? `Frase aprendida en este frente${deAprendida.como ? `, enseñada como «${deAprendida.como}»` : ''}.`
            : aprendidaQueNoVale ? `La frase aprendida ya no vale en este frente (${aprendidaQueNoVale.join(' ')}); se entendió de nuevo.` : '';
        if (notaAprendida && respuesta?.cabeza) respuesta = { ...respuesta, notas: [notaAprendida, ...(respuesta.notas || [])], texto: `${respuesta.texto} ${notaAprendida}` };
        // «No entendí»: se anota por frente para enseñarla luego (Referencias).
        const deGramatica = respuesta?.gramatica || respuesta;   // si respondió Claude, la frase sigue sin entenderse aquí
        if (deGramatica?.tipo === 'duda' && deGramatica.dudas?.length) {
            const dudas = deGramatica.dudas.map(d => d.escrito);
            if (equipoRef.current.modo === 'equipo') { setNoEntendidas(l => anotarNoEntendida(l, frase, dudas)); anotarEnEquipo(pedirPlanilla, frente, frase, dudas); }
            else setNoEntendidas(l => { const n = anotarNoEntendida(l, frase, dudas); guardar('noEntendidas', frente, n); return n; });
        }
        poner({ intento, respuesta, avance: null, ms: Math.round(performance.now() - t0), aprendida: !!deAprendida });
        bajar();
    }, [filas, ctx, claves, sinonimos, aislar, bajar, frente, recargarClaude]);

    // Lo que se edita en «Referencias» (y «Recordar» en una respuesta): se guarda por frente.
    const quitarNoEntendidas = useCallback(nueva => {
        const antes = noEntendidasRef.current;
        setNoEntendidas(nueva);
        if (equipoRef.current.modo !== 'equipo') { guardar('noEntendidas', frente, nueva); return; }
        for (const f of frasesQuitadas(antes, nueva)) {
            quitarDelEquipo(pedirPlanilla, frente, f).then(r => { if (!r.ok) { setEquipo(e => ({ ...e, error: r.error })); recargarDelEquipo(); } });
        }
    }, [frente, recargarDelEquipo]);
    const alCambiar = useCallback((tipo, valor) => {
        if (tipo === 'estandar') { setEstandar(valor); persistir('estandar', valor); }
        else if (tipo === 'sinonimos') { setSinonimos(valor); persistir('sinonimos', valor); }
        else if (tipo === 'noEntendidas') quitarNoEntendidas(valor);
        else if (tipo === 'restaurar') {
            restaurarEnEquipo(pedirPlanilla, frente, valor.tipo, valor.version).then(r => { setEquipo(e => ({ ...e, error: r.ok ? '' : r.error })); recargarDelEquipo(); });
        } else if (tipo === 'subirLocal') {
            // Lo de este navegador pasa al equipo (la primera vez que el frente se guarda en el servidor).
            for (const t of equipoRef.current.pendientes) persistir(t, leer(t, frente));
        } else {
            const n = tipo === 'olvidar' ? olvidar(aprendidasRef.current, valor) : tipo === 'cambiarFrase' ? cambiarFrase(aprendidasRef.current, valor.frase, valor.nueva) : valor;
            setAprendidas(n); persistir('aprendidas', n);
        }
    }, [frente, persistir, quitarNoEntendidas, recargarDelEquipo]);
    const recordar = useCallback((frase, ficha, { entendi = '', como = null } = {}) => {
        const n = aprender(aprendidasRef.current, frase, ficha, { entendi, como });
        setAprendidas(n); persistir('aprendidas', n);
        quitarNoEntendidas(quitarNoEntendida(noEntendidasRef.current, frase));
    }, [persistir, quitarNoEntendidas]);
    /** Enseñar una frase: «cómo se dice» tiene que entenderse entera y dar una ficha válida; esa ficha queda aprendida. */
    const ensenar = useCallback((frase, como) => {
        const v = vocabRef.current;
        if (!v) return { ok: false, motivo: 'El frente aún se está leyendo; prueba en un momento.' };
        const i = entender(como, v);
        if (i.dudas.length) return { ok: false, motivo: `Tampoco entiendo ${i.dudas.map(d => `«${d.escrito}»`).join(' ')}. Escríbelo de otra forma.` };
        if (i.accion === 'noPuedo' || i.ausentes.length) return { ok: false, motivo: 'Eso no da una cifra en este frente.' };
        if (i.seguimiento === 'fuerte') return { ok: false, motivo: 'Escribe la pregunta entera, sin «esos» ni «y en…».' };
        if (['seleccionado', 'planta', 'nada'].includes(i.accion)) return { ok: false, motivo: 'Eso no se puede guardar como consulta.' };
        const ficha = fichaDeIntento(i);
        const va = validarFicha(ficha, { ctx, vocab: v });
        if (!va.ok) return { ok: false, motivo: va.motivos.join(' ') };
        recordar(frase, ficha, { entendi: descripcionDelIntento(va.intento), como });
        return { ok: true };
    }, [ctx, recordar]);

    // El modelo terminó de cargar (filas nuevas y su vocabulario): se responden los turnos que esperaban.
    useEffect(() => {
        if (!vocab || inventarioCargando() || filas !== window.postgresInventory || !esperando.current.size) return;
        const pendientes = [...esperando.current];
        esperando.current.clear();
        for (const [turno, { frase, op }] of pendientes) preguntar(frase, { ...op, turno });
    }, [vocab, filas, preguntar, revision]);   // `revision`: también si vuelve la misma lista (inventory-ready)

    // «placas» es la categoría X: se guarda como sinónimo del frente y se vuelve a preguntar.
    const guardarSinonimo = useCallback((h, palabra, categoria) => {
        const nuevos = { ...sinonimos, [palabra]: [...new Set([...(sinonimos[palabra] || []), categoria])] };
        persistir('sinonimos', nuevos);   // sin almacén ni servidor: vale para esta sesión
        setSinonimos(nuevos);
        preguntar(h.pregunta, { ...h.op, vocab: crearVocabulario({ ...(valores?.de === filas ? valores.v : valoresDelFrente(filas, ctx)), columnas: claves, sinonimos: nuevos }) });
    }, [sinonimos, persistir, preguntar, valores, filas, ctx, claves]);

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
            if (!dudas.length) return <div className="preguntar-opciones">{SUGERENCIAS.map(s => <button key={s} className="preguntar-sugerencia" onClick={() => preguntar(s)}><span aria-hidden="true">↪</span>{s}</button>)}</div>;
            return (
                <div className="preguntar-opciones">
                    {dudas.filter(puedeSerCategoria).map(d => (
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
                <span className="preguntar-titulo"><IconoPreguntar />Preguntar</span>
                <span className="preguntar-cabeza-acciones">
                    {historial.length > 0 && pestana === 'conversacion' && <button className="preguntar-nueva" onClick={() => { setHistorial([]); ultimo.current = null; }} title="Nueva conversación" aria-label="Nueva conversación">+</button>}
                    {onClose && <button className="preguntar-cerrar" onClick={onClose} title="Cerrar" aria-label="Cerrar">×</button>}
                </span>
            </div>
            <div className="preguntar-pestanas" role="tablist">
                <button role="tab" aria-selected={pestana === 'conversacion'} className={pestana === 'conversacion' ? 'activa' : ''} onClick={() => setPestana('conversacion')}>Conversación</button>
                <button role="tab" aria-selected={pestana === 'referencias'} className={pestana === 'referencias' ? 'activa' : ''} onClick={() => setPestana('referencias')}>Referencias</button>
            </div>
            {pestana === 'referencias' && (
                <PreguntarReferencias frente={frente} categorias={vocab?.categorias || []} columnas={claves} estandar={estandar} sinonimos={sinonimos}
                    noEntendidas={noEntendidas} aprendidas={aprendidas} alCambiar={alCambiar} ensenar={ensenar} equipo={equipo}
                    claude={claude} cambiarClaude={cambiarClaude}
                    preguntar={f => { setPestana('conversacion'); preguntar(f); }} />
            )}
            {pestana === 'conversacion' && <>
            <div className="preguntar-lista" ref={lista}>
                {!historial.length && (
                    <div className="preguntar-vacio">
                        <p>{claude.disponible
                            ? 'Pregunta por lo que está cargado. Cada cifra sale de las mismas filas que la Planilla. Lo que no entiendo, o una pregunta abierta («qué está mal»), se lo pregunto a Claude, y te digo cuánto costó.'
                            : 'Pregunta por lo que está cargado. Sin IA: cada cifra sale de las mismas filas que la Planilla. Si una palabra no se entiende, no hay cifra: se pregunta.'}</p>
                        {SUGERENCIAS.map(s => <button key={s} className="preguntar-sugerencia" onClick={() => preguntar(s)}><span aria-hidden="true">↪</span>{s}</button>)}
                    </div>
                )}
                {historial.map(h => {
                    const r = h.respuesta;
                    const problema = r && ['duda', 'noPuedo', 'pide'].includes(r.tipo);
                    return (
                        <div key={h.id} className="preguntar-turno">
                            <div className="preguntar-pregunta">{h.pregunta}{h.op?.ignorar?.length ? <span className="preguntar-tenue"> (sin {h.op.ignorar.map(x => `«${x}»`).join(' ')})</span> : null}</div>
                            {!r && <div className="preguntar-avance"><LogoTrazo className="preguntar-trazo" alto={14} grosor={34} modo="bucle" velocidad={1.1} />{h.avance}</div>}
                            {r?.tipo === 'claude' && <RespuestaDeClaude r={r} aislar={aislar} verEnPlanilla={verEnPlanilla}
                                sinClaude={() => preguntar(h.pregunta, { sinClaude: true })} />}
                            {r && r.tipo !== 'claude' && (
                                <div className={`preguntar-respuesta preguntar-${r.tipo}`}>
                                    {problema && <div className="preguntar-problema">{conPastillas(r.texto)}</div>}
                                    {!problema && r.cabeza && <div className="preguntar-cifra">{conCifra(r.cabeza)}</div>}
                                    {!problema && r.cabeza && r.notas?.map((n, i) => <p key={i} className="preguntar-nota">{conPastillas(n)}</p>)}
                                    {!problema && !r.cabeza && <div className={r.tipo === 'cifra' ? 'preguntar-cifra' : 'preguntar-aviso-texto'}>{r.tipo === 'cifra' ? conCifra(r.texto) : conPastillas(r.texto)}</div>}
                                    {opciones(h)}
                                    {r.reintentar && <button className="preguntar-boton" onClick={() => preguntar(h.pregunta, { ...h.op, turno: h.id })}>Reintentar</button>}
                                    {r.tabla && (() => {
                                        const numericas = r.tabla.columnas.map((_, j) => r.tabla.filas.length > 0 && r.tabla.filas.every(f => f.celdas[j] === '—' || NUMERICA.test(String(f.celdas[j]))));
                                        const celda = (c, j, i = -1) => <td key={j} className={numericas[j] ? 'preguntar-num' : undefined}>
                                            {j === 0 && i >= 0 && r.tabla.colores?.[i] && <span className="preguntar-muestra" style={{ background: r.tabla.colores[i] }} aria-hidden="true" />}{c}</td>;
                                        return (
                                            <div className="preguntar-tabla-caja">
                                                <div className="preguntar-tabla-barra">
                                                    <span>{r.tabla.filas.length.toLocaleString('es-PE')} {r.tabla.filas.length === 1 ? 'fila' : 'filas'}</span>
                                                    <button onClick={() => copiar(r.tabla)} title="Copiar la tabla (para Excel)" aria-label="Copiar la tabla"><IconoCopiar /></button>
                                                </div>
                                                <table className="preguntar-tabla">
                                                    <thead><tr>{r.tabla.columnas.map((c, i) => <th key={i} className={numericas[i] ? 'preguntar-num' : undefined}>{c}</th>)}</tr></thead>
                                                    <tbody>{r.tabla.filas.slice(0, MAX_FILAS_TABLA).map((f, i) => (
                                                        <tr key={i} title="Aislar estos elementos" onClick={() => f.claves?.length && aislar(f.claves)}>
                                                            {f.celdas.map((c, j) => celda(c, j, i))}
                                                        </tr>
                                                    ))}</tbody>
                                                    {r.tabla.total && <tfoot><tr>{r.tabla.total.map((c, j) => celda(c, j))}</tr></tfoot>}
                                                </table>
                                                {r.tabla.filas.length > MAX_FILAS_TABLA && <div className="preguntar-tenue preguntar-tabla-pie">Se muestran {MAX_FILAS_TABLA} de {r.tabla.filas.length} filas; copiar las lleva todas.</div>}
                                            </div>
                                        );
                                    })()}
                                    {r.tipo === 'cifra' && r.claves?.length > 0 && (
                                        <div className="preguntar-acciones">
                                            <button onClick={() => aislar(r.claves)}>Aislar</button>
                                            <button onClick={() => verEnPlanilla(r.claves)}>Ver en la Planilla</button>
                                            {r.ficha && equipo.puedeEditar && !h.aprendida && (h.op?.ignorar?.length || h.op?.ajustar || h.op?.vocab) && !aprendidaDe(aprendidas, h.pregunta) && (
                                                <button title="La próxima vez, esta frase responde así sin preguntar" onClick={() => recordar(h.pregunta, r.ficha, { entendi: r.entendi })}>Recordar esta frase</button>
                                            )}
                                        </div>
                                    )}
                                    {r.entendi && (
                                        <details className="preguntar-como">
                                            <summary>Cómo lo calculé{h.ms != null ? ` · ${tiempo(h.ms)}` : ''}</summary>
                                            <div>Entendí: {conPastillas(r.entendi)}</div>
                                            <div>Sale de las mismas filas que la Planilla.</div>
                                            {r.ficha && <div className="preguntar-ficha">
                                                <span>Consulta (ficha)</span>
                                                <button onClick={() => navigator.clipboard?.writeText(JSON.stringify(r.ficha, null, 2))} title="Copiar la ficha" aria-label="Copiar la ficha"><IconoCopiar /></button>
                                                <pre>{JSON.stringify(r.ficha, null, 1)}</pre>
                                            </div>}
                                        </details>
                                    )}
                                </div>
                            )}
                        </div>
                    );
                })}
            </div>
            {preparando && <div className="preguntar-preparando">{preparando}</div>}
            <form className="preguntar-caja" onSubmit={e => { e.preventDefault(); preguntar(texto); }}>
                <textarea value={texto} rows={2} onChange={e => setTexto(e.target.value)} placeholder="Pregunta por el modelo…" aria-label="Pregunta"
                    onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); preguntar(texto); } }} />
                <button type="submit" disabled={!texto.trim()} title="Preguntar (Intro)" aria-label="Preguntar"><IconoEnviar /></button>
            </form>
            </>}
        </div>
    );
};

/** Una respuesta de Claude: su texto, quién respondió y cuánto costó, y las fichas que usó (cada una se puede copiar y
 *  repetir sin Claude). Si Claude se negó o se cortó, se dice arriba, como un problema. */
function RespuestaDeClaude({ r, aislar, verEnPlanilla, sinClaude }) {
    const problema = r.estado !== 'respondida';
    const fichas = r.pasos.filter(p => p.herramienta === 'consultar_modelo');
    return (
        <div className={`preguntar-respuesta preguntar-claude${problema ? ' preguntar-duda' : ''}`}>
            {problema
                ? <div className="preguntar-problema preguntar-claude-texto">{r.texto}</div>
                : <div className="preguntar-cifra preguntar-claude-texto">{r.texto}</div>}
            <p className="preguntar-tenue">{etiquetaDeClaude(r)}</p>
            <div className="preguntar-acciones">
                {r.visible?.claves?.length > 0 && <button onClick={() => aislar(r.visible.claves)}>Aislar</button>}
                {r.visible?.claves?.length > 0 && <button onClick={() => verEnPlanilla(r.visible.claves)}>Ver en la Planilla</button>}
                <button title="Lo que entiende la gramática, sin gastar" onClick={sinClaude}>Responder sin Claude</button>
            </div>
            {r.pasos.length > 0 && (
                <details className="preguntar-como">
                    <summary>Cómo lo calculé · {fichas.length === 1 ? '1 consulta' : `${fichas.length} consultas`}</summary>
                    <div>Claude no calcula: cada cifra sale de una ficha, ejecutada aquí con las mismas filas que la Planilla.</div>
                    {r.pasos.map((p, i) => (
                        <div key={i} className="preguntar-ficha">
                            <span>Vuelta {p.vuelta} · {p.herramienta === 'buscar_columnas' ? `buscar columnas «${p.entrada?.texto ?? ''}»: ${p.resumen ?? p.error}` : 'consulta (fichas)'}</span>
                            {p.herramienta === 'consultar_modelo' && <button onClick={() => navigator.clipboard?.writeText(JSON.stringify(p.entrada?.pasos, null, 2))} title="Copiar las fichas" aria-label="Copiar las fichas"><IconoCopiar /></button>}
                            {p.error && p.herramienta === 'consultar_modelo' && <pre>{p.error}</pre>}
                            {(p.pasos || []).map(x => <pre key={x.nombre}>{`[${x.nombre}] ${x.ok ? x.cifra : `sin cifra: ${(x.motivos || []).join(' ')}`}`}</pre>)}
                            {p.herramienta === 'consultar_modelo' && <pre>{JSON.stringify(p.entrada?.pasos, null, 1)}</pre>}
                        </div>
                    ))}
                    <div>Tokens: {r.tokens.entrada ?? 0} de entrada, {r.tokens.cache_leida ?? 0} de caché leída, {r.tokens.cache_escrita ?? 0} de caché escrita, {r.tokens.salida ?? 0} de salida · {r.vueltas} {r.vueltas === 1 ? 'llamada' : 'llamadas'} · total {tiempo(r.msTotal)}.</div>
                </details>
            )}
        </div>
    );
}

const CSS = `
.preguntar-lateral { position: fixed; top: 48px; right: 0; bottom: 0; width: 360px; z-index: 45; background: #ffffff;
  border-left: 1px solid #e8e6dc; box-shadow: -2px 0 8px rgba(20, 20, 19, 0.06); }
body.preguntar-abierto .viewcubeWrapper { right: 359px !important; }
.preguntar-cabeza-acciones { display: flex; align-items: center; gap: 8px; }
.preguntar-cerrar { background: none; border: none; color: #8a8880; font-size: 20px; line-height: 1; cursor: pointer; padding: 0 2px; }
.preguntar-cerrar:hover { color: #141413; }
.preguntar { display: flex; flex-direction: column; height: 100%; color: #30302e; font-size: 13px; }
.preguntar-cabeza { display: flex; align-items: center; justify-content: space-between; padding: 14px 16px 10px; }
.preguntar-titulo { display: inline-flex; align-items: center; gap: 6px; font-weight: 600; font-size: 14px; color: #141413; }
.preguntar-titulo svg { color: #507294; }
.preguntar-nueva { background: none; border: none; color: #72706b; font-size: 20px; line-height: 1; cursor: pointer; padding: 0 4px; }
.preguntar-nueva:hover { color: #141413; }
.preguntar-lista { flex: 1; overflow-y: auto; padding: 0 16px 12px; }
.preguntar-pestanas { display: flex; gap: 16px; padding: 0 16px; margin-bottom: 12px; border-bottom: 1px solid #e8e6dc; }
.preguntar-pestanas button { background: none; border: none; border-bottom: 2px solid transparent; margin-bottom: -1px; padding: 6px 0; color: #72706b; font-size: 13px; cursor: pointer; }
.preguntar-pestanas button:hover { color: #141413; }
.preguntar-pestanas button.activa { color: #141413; font-weight: 600; border-bottom-color: #507294; }
.preguntar-referencias { color: #30302e; line-height: 1.45; }
.preguntar-referencias p { margin: 0 0 10px; }
.preguntar-referencias ul { margin: 0 0 10px; padding-left: 18px; }
.preguntar-referencias li { margin-bottom: 6px; }
.preguntar-ref-titulo { font-weight: 600; color: #141413; }
.preguntar-vacio p { color: #72706b; margin: 4px 0 12px; line-height: 1.45; }
.preguntar-sugerencia { display: flex; align-items: baseline; gap: 8px; width: 100%; text-align: left; background: #faf9f5; border: 1px solid #e8e6dc; border-radius: 6px;
  padding: 8px 10px; margin-bottom: 6px; color: #141413; font-size: 13px; font-weight: 600; cursor: pointer; }
.preguntar-sugerencia span { color: #8a8880; font-weight: 400; }
.preguntar-sugerencia:hover { border-color: #b0aea5; background: #ffffff; }
.preguntar-turno { margin-bottom: 18px; }
.preguntar-pregunta { color: #141413; background: #f4f3ee; border: 1px solid #e8e6dc; border-radius: 6px; padding: 7px 10px; margin-bottom: 8px; }
.preguntar-respuesta { line-height: 1.45; }
.preguntar-avance { display: flex; align-items: center; gap: 8px; color: #72706b; font-size: 12px; }
.preguntar-trazo { color: #507294; }
.preguntar-problema { font-size: 14px; font-weight: 600; color: #141413; line-height: 1.4; margin-bottom: 6px; padding-left: 8px; border-left: 3px solid #c6613f; }
.preguntar-pide .preguntar-problema { border-left-color: #507294; }
.preguntar-cifra { color: #30302e; font-size: 14px; }
.preguntar-cifra strong { color: #141413; font-weight: 700; }
.preguntar-nota { color: #72706b; font-size: 12px; margin: 4px 0 0; }
.preguntar-pastilla { font-family: ui-monospace, 'IBM Plex Mono', Consolas, monospace; font-size: 11.5px; color: #30302e; background: #f1f0e8;
  border: 1px solid #e8e6dc; border-radius: 3px; padding: 0 4px; white-space: nowrap; }
.preguntar-aviso-texto { color: #30302e; }
.preguntar-tenue { color: #8a8880; font-size: 12px; font-weight: 400; margin-top: 4px; }
.preguntar-opciones { display: flex; flex-direction: column; gap: 6px; margin-top: 6px; }
.preguntar-fila { flex-direction: row; flex-wrap: wrap; }
.preguntar-opcion { display: flex; flex-direction: column; gap: 4px; font-size: 12px; color: #30302e; }
.preguntar-boton { align-self: flex-start; background: #ffffff; border: 1px solid #cccac0; border-radius: 4px; padding: 5px 10px; color: #30302e; font-size: 13px; cursor: pointer; text-align: left; }
.preguntar-boton:hover { border-color: #8a8880; }
.preguntar-muestra { display: inline-block; width: 10px; height: 10px; border-radius: 2px; margin-right: 6px; vertical-align: -1px; }
.preguntar-ficha { margin-top: 6px; display: grid; grid-template-columns: 1fr auto; align-items: center; gap: 2px 6px; }
.preguntar-ficha > span { color: #8a8880; font-size: 11px; }
.preguntar-ficha > button { display: inline-flex; background: none; border: none; color: #72706b; padding: 2px; cursor: pointer; }
.preguntar-ficha > pre { grid-column: 1 / -1; margin: 0; max-height: 160px; overflow: auto; font-size: 10.5px; line-height: 1.35; background: #f7f6f1; border-radius: 4px; padding: 6px 8px; white-space: pre-wrap; word-break: break-all; }
.preguntar-tabla-caja { margin-top: 10px; border: 1px solid #e8e6dc; border-radius: 6px; overflow: hidden; }
.preguntar-tabla-barra { display: flex; align-items: center; justify-content: space-between; padding: 4px 6px 4px 10px; color: #8a8880; font-size: 11px; }
.preguntar-tabla-barra button { display: inline-flex; background: none; border: none; color: #72706b; padding: 4px; border-radius: 3px; cursor: pointer; }
.preguntar-tabla-barra button:hover { color: #141413; background: #f1f0e8; }
.preguntar-tabla { width: 100%; border-collapse: collapse; font-size: 12px; font-variant-numeric: tabular-nums; }
.preguntar-tabla th { text-align: left; font-weight: 600; color: #30302e; background: #f4f3ee; border-top: 1px solid #e8e6dc; border-bottom: 1px solid #e8e6dc; padding: 5px 10px; }
.preguntar-tabla td { border-bottom: 1px solid #f1f0e8; padding: 4px 10px; }
.preguntar-tabla .preguntar-num { text-align: right; white-space: nowrap; }
.preguntar-tabla tbody tr:hover td { background: #f6f5f0; cursor: pointer; }
.preguntar-tabla tfoot td { font-weight: 600; color: #141413; border-top: 1px solid #cccac0; border-bottom: none; }
.preguntar-tabla-pie { padding: 4px 10px 6px; margin: 0; }
.preguntar-acciones { display: flex; align-items: center; gap: 4px; margin-top: 8px; flex-wrap: wrap; }
.preguntar-acciones button { background: none; border: 1px solid #e8e6dc; border-radius: 4px; padding: 3px 8px; color: #507294; font-size: 12px; cursor: pointer; }
.preguntar-acciones button:hover { border-color: #b0aea5; }
.preguntar-como { margin-top: 8px; color: #72706b; font-size: 12px; }
.preguntar-como summary { cursor: pointer; color: #8a8880; list-style: none; }
.preguntar-como summary::-webkit-details-marker { display: none; }
.preguntar-como summary::before { content: '›'; display: inline-block; width: 12px; transition: transform .15s; }
.preguntar-como[open] summary::before { transform: rotate(90deg); }
.preguntar-como summary:hover { color: #30302e; }
.preguntar-como div { padding: 4px 0 0 12px; }
.preguntar-select { width: 100%; height: 28px; border: 1px solid #cccac0; border-radius: 2px; font: inherit; }
.preguntar-claude-texto { white-space: pre-wrap; }
.preguntar-preparando { padding: 6px 16px; color: #72706b; font-size: 12px; border-top: 1px solid #f1f0e8; }
.preguntar-caja { position: relative; padding: 10px 16px 14px; border-top: 1px solid #e8e6dc; }
.preguntar-caja textarea { display: block; width: 100%; box-sizing: border-box; resize: none; min-height: 52px; padding: 8px 40px 8px 10px; border: 1px solid #cccac0;
  border-radius: 6px; font: inherit; line-height: 1.4; color: #141413; }
.preguntar-caja textarea:focus-visible { outline: none; border-color: #507294; box-shadow: 0 0 0 1px #507294; }
.preguntar-caja button { position: absolute; right: 22px; bottom: 20px; display: inline-flex; align-items: center; justify-content: center; width: 28px; height: 28px;
  border: none; border-radius: 4px; background: #507294; color: #ffffff; cursor: pointer; }
.preguntar-caja button:disabled { background: #e8e6dc; color: #8a8880; cursor: default; }
`;

export default PreguntarPanel;
