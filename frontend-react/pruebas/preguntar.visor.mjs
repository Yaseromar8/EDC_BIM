// Un visor de mentira para los bancos de Preguntar (docs/visor/93). Guarda su estado como LMV (aislados, ocultos,
// selección, colores y juegos de planos, por modelo) y atiende `viewer-select` y `planilla-mostrar-todo` con el MISMO
// código de aislamiento temporal que Viewer.jsx (lib/aislamientoTemporal.js). Lo que se comprueba es el estado de aquí,
// no lo que dice el texto.
import { crearAislamientoTemporal, EVENTOS } from '../src/lib/aislamientoTemporal.js';

export function crearVisorFalso(filas, { modelos: urns, unidad = 0.001, cortesPrevios = 2, cajas = null, sinGeometria = () => false } = {}) {
    const oyentes = new Map();
    const modelos = urns.map(urn => ({
        urn, aislados: [], ocultos: [], seleccion: [], colores: new Map(),
        getData: () => ({ urn }), getUnitScale: () => unidad, getInstanceTree: () => ({ enumNodeChildren: () => {} }),
    }));
    const juegos = new Map([['seccion-del-usuario', Array.from({ length: cortesPrevios }, () => ({}))]]);
    let camara = 'inicio';
    const v = {
        getAllModels: () => modelos,
        getIsolatedNodes: m => m.aislados, getHiddenNodes: m => m.ocultos,
        isolate: (ids, m) => { m.aislados = [...ids]; m.ocultos = []; },
        hide: (ids, m) => { m.ocultos = [...new Set([...m.ocultos, ...ids])]; },
        showAll: () => { for (const m of modelos) { m.aislados = []; m.ocultos = []; } },
        clearSelection: () => { for (const m of modelos) m.seleccion = []; },
        setAggregateSelection: l => { for (const { model, ids } of l) model.seleccion = [...ids]; },
        getAggregateSelection: () => modelos.filter(m => m.seleccion.length).map(model => ({ model, selection: model.seleccion })),
        setThemingColor: (id, c, m) => m.colores.set(id, `#${[c.x, c.y, c.z].map(x => Math.round(x * 255).toString(16).padStart(2, '0')).join('')}`.toUpperCase()),
        clearThemingColors: m => m.colores.clear(),
        getCutPlanes: () => [...juegos.values()].flat(),
        getState: () => ({ camara }), restoreState: e => { camara = e.camara; },
        setViewCube: c => { camara = c; },
        impl: {
            invalidate: () => {}, modelQueue: () => ({ getModels: () => modelos }),
            visibilityManager: { isolate: (ids, m) => v.isolate(ids, m), aggregateIsolate: () => v.showAll() },
            setCutPlaneSet: (n, planos) => { if (planos) juegos.set(n, planos); else juegos.delete(n); },
        },
    };
    const win = {
        __mainViewer: v, rosettaToDbId: {}, rosettaToExtId: {},
        THREE: { Vector4: class { constructor(x, y, z, w) { Object.assign(this, { x, y, z, w }); } } },
        CustomEvent: class { constructor(type, { detail } = {}) { this.type = type; this.detail = detail; } },
        addEventListener: (t, fn) => oyentes.set(t, [...(oyentes.get(t) || []), fn]),
        dispatchEvent: e => { for (const fn of oyentes.get(e.type) || []) fn(e); },
    };
    for (const f of filas) {
        if (sinGeometria(f)) continue;
        (win.rosettaToDbId[f.source_urn] ??= {})[f.external_id] = f.dbId;
        (win.rosettaToExtId[f.source_urn] ??= {})[f.dbId] = f.external_id;
    }
    // Como Viewer.jsx: `encuadrar` aísla y lleva la cámara; sin él, selecciona y deshace el aislamiento temporal.
    const temporal = crearAislamientoTemporal(v);
    const irA = (_v, items) => { camara = `a ${items.reduce((s, x) => s + x.dbIds.length, 0)}`; };
    win.addEventListener('viewer-select', e => {
        if (!e.detail.encuadrar) temporal.restaurar();
        const porModelo = new Map(e.detail.items.map(x => [modelos.find(m => m.urn === x.urn), x.dbIds]));
        if (!e.detail.encuadrar) return v.setAggregateSelection(modelos.map(m => ({ model: m, ids: porModelo.get(m) || [] })));
        v.clearSelection();
        temporal.aislar(porModelo);
        irA(v, e.detail.items);
    });
    win.addEventListener(EVENTOS.MOSTRAR_TODO, () => temporal.restaurar());

    /** El estado, leído del visor de mentira sin pasar por manos.js: es el oráculo. */
    const dbIds = campo => modelos.flatMap(m => m[campo].filter(id => id > 0));
    return { win, v, irA, juegos, crearCaja: () => cajas,
        estado: () => ({ aislados: dbIds('aislados'), ocultos: dbIds('ocultos'), seleccion: dbIds('seleccion'), hayAislado: modelos.some(m => m.aislados.length), camara,
            colores: new Map(modelos.flatMap(m => [...m.colores])), cortes: [...juegos.values()].flat().length, corte: juegos.get('PREGUNTAR') || null }),
        aMano: (campo, ids) => { for (const m of modelos) m[campo] = ids.filter(id => win.rosettaToExtId[m.urn]?.[id]); } };
}

/** Una conversación entera con la gramática, como la lleva el panel: motor → manos → memoria. */
export async function conversacion({ filas, ctx, vocab }, visor, { motor, manos: mm, pantalla, op = () => ({}), aprendidas = null } = {}) {
    const manos = mm.crearManos({ filas, ctx, win: visor.win, irA: visor.irA, crearCaja: visor.crearCaja });
    const memoria = pantalla.crearMemoria();
    let ultimo = null;
    return { manos, memoria, fuente: () => ({ lectura: manos.leer(), memoria, filas }), ultimo: () => ultimo,
        preguntar: async frase => {
            const r = await motor.responderConGramatica(frase, { filas, ctx, vocab, fuente: { lectura: manos.leer(), memoria, filas }, ultimo, op, aprendida: aprendidas?.(frase) || null });
            r.hecho = await mm.aplicar(manos, r.acciones);
            ultimo = motor.siguienteUltimo(r, ultimo);
            if (r.respuesta.tipo === 'cifra') pantalla.recordarTurno(memoria, { frase, cifra: r.respuesta.cabeza || r.respuesta.texto, fichas: r.ficha ? [r.ficha] : [], claves: r.respuesta.deLaVista ? null : r.respuesta.claves });
            return r;
        } };
}
