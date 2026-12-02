// QUÉ MODELOS DEL FRENTE SE CARGAN, Y LOS CONJUNTOS DEL EQUIPO (29-nov-2026, docs/visor/78).
//
// Hook de App: guarda la selección de modelos cargados (null = todos), la recuerda por persona y frente en este
// equipo, lee y escribe los conjuntos del frente en el servidor (/api/config/project/conjuntos, migración 54) y, cuando
// la persona cambia lo cargado, avisa al inventario para que se recargue solo con esos modelos (las piezas de los
// demás siguen en la caché del navegador: volver a cargarlos no baja nada).
//
// La selección INICIAL de cada frente (la propia guardada, si no la del conjunto por defecto, si no todos) se decide
// cuando llegan los modelos y los conjuntos; `esperarSeleccion()` la entrega a la precarga del inventario para que no
// normalice modelos que no se van a cargar.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { TODOS, modelosCargados, seleccionInicial, seleccionValida, conjuntoQueCoincide, alternarModelo, alternarVarios,
         linajeDeModelo, leerSeleccion, guardarSeleccion } from './conjuntosDeModelos.js';
import { linajeDeUrn } from './savedViewV2.js';

const linajesDe = (modelos, cargados) => (cargados instanceof Set
    ? new Set(modelosCargados(modelos, cargados).map(m => linajeDeModelo(m, linajeDeUrn)).filter(Boolean))
    : null);

export function useConjuntosDeModelos({ backendUrl, frente, modelos, compartido, pedir }) {
    const [cargados, setCargados] = useState(null);
    const [conjuntos, setConjuntos] = useState([]);
    const [error, setError] = useState('');
    const estado = useRef({ frente: null, compartido: false, conjuntosListos: false, inicial: false, esperas: [], linajes: null });

    // Cambio de frente: todo de nuevo.
    useEffect(() => {
        const e = estado.current;
        e.frente = frente || null;
        e.compartido = !!compartido;
        e.conjuntosListos = false;
        e.inicial = false;
        e.linajes = null;
        clearTimeout(e.recarga);
        window.__inventarioEnCamino = 0;
        setCargados(null);
        setConjuntos([]);
        setError('');
        if (!frente || compartido) { e.conjuntosListos = true; return undefined; }
        let vivo = true;
        pedir(`${backendUrl}/api/config/project/conjuntos?project=${encodeURIComponent(frente)}`)
            .then(r => (r.ok ? r.json() : { conjuntos: [] }))
            .catch(() => ({ conjuntos: [] }))
            .then(d => {
                if (!vivo || estado.current.frente !== frente) return;
                estado.current.conjuntosListos = true;   // antes del render que dispara la selección inicial
                setConjuntos(Array.isArray(d?.conjuntos) ? d.conjuntos : []);
            });
        return () => { vivo = false; };
    }, [backendUrl, frente, compartido, pedir]);

    // Selección inicial: cuando hay modelos y ya se sabe qué conjuntos tiene el frente.
    useEffect(() => {
        const e = estado.current;
        if (e.inicial || !e.frente || !e.conjuntosListos || !Array.isArray(modelos) || !modelos.length) return;
        // La vista compartida por enlace carga lo que el enlace dice: todos, sin la selección de este navegador.
        const sel = e.compartido ? null : seleccionInicial({ modelos, conjuntos, guardada: leerSeleccion(e.frente) });
        e.inicial = true;
        e.linajes = linajesDe(modelos, sel);
        setCargados(sel);
        const esperas = e.esperas.splice(0);
        esperas.forEach(fin => fin(e.linajes));
    }, [modelos, conjuntos]);

    // Los linajes de lo cargado, para la recarga del inventario.
    useEffect(() => {
        if (estado.current.inicial) estado.current.linajes = linajesDe(modelos, cargados);
    }, [modelos, cargados]);

    /** Los linajes cargados en cuanto se decida la selección inicial del frente (null = todos). */
    const esperarSeleccion = useCallback(() => {
        const e = estado.current;
        if (e.inicial) return Promise.resolve(e.linajes);
        return new Promise(fin => e.esperas.push(fin));
    }, []);
    const linajesCargados = useCallback(() => estado.current.linajes, []);

    // Un cambio de la persona: se recuerda y el inventario se recarga solo con lo cargado, UNA vez cuando deja de
    // marcar casillas (600 ms), no una por casilla.
    const aplicar = useCallback((nueva) => {
        const e = estado.current;
        setCargados(nueva);
        e.linajes = linajesDe(modelos, nueva);
        if (e.frente) guardarSeleccion(e.frente, nueva);
        // Filtros espera al inventario nuevo en vez de calcular con el viejo; no mientras se restaura una vista v2
        // (el restaurador decide cuándo se calcula).
        if (!window.__restaurandoVistaV2) window.__inventarioEnCamino = Date.now();
        clearTimeout(e.recarga);
        e.recarga = setTimeout(() => window.dispatchEvent(new CustomEvent('inventory-needs-refresh')), 600);
    }, [modelos]);

    const alternar = useCallback((id) => {
        const nueva = alternarModelo(modelos, cargados, id);
        if (nueva !== cargados) aplicar(nueva);
    }, [modelos, cargados, aplicar]);

    // Un grupo entero del panel (docs/visor/84): una sola recarga del inventario, no una por modelo.
    const alternarGrupo = useCallback((ids, cargar) => {
        const nueva = alternarVarios(modelos, cargados, ids, cargar);
        if (nueva !== cargados) aplicar(nueva);
    }, [modelos, cargados, aplicar]);

    // Una Saved View (E-5) pide modelos por linaje: si alguno no está cargado, se carga (se añade a la selección).
    const asegurar = useCallback((linajes) => {
        if (!(cargados instanceof Set) || !Array.isArray(linajes) || !linajes.length) return;
        const quiere = new Set(linajes);
        const faltan = (modelos || []).filter(m => !cargados.has(String(m.id))
            && (quiere.has(linajeDeModelo(m, linajeDeUrn)) || quiere.has(m.lineage) || quiere.has(m.item_id)));
        if (faltan.length) aplicar(seleccionValida(modelos, [...cargados, ...faltan.map(m => String(m.id))]));
    }, [modelos, cargados, aplicar]);

    const elegir = useCallback((id) => {
        if (id === TODOS) { aplicar(null); return; }
        const c = conjuntos.find(x => x.id === id);
        if (c) aplicar(seleccionValida(modelos, c.modelos));
    }, [conjuntos, modelos, aplicar]);

    const escribir = useCallback(async (cuerpo) => {
        setError('');
        try {
            const r = await pedir(`${backendUrl}/api/config/project/conjuntos`, {
                method: 'POST', headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ project: estado.current.frente, ...cuerpo }),
            });
            const d = await r.json().catch(() => ({}));
            if (!r.ok) { setError(d.error || `No se pudo guardar (HTTP ${r.status}).`); return false; }
            setConjuntos(Array.isArray(d.conjuntos) ? d.conjuntos : []);
            return true;
        } catch {
            setError('No se pudo conectar con el servidor.');
            return false;
        }
    }, [backendUrl, pedir]);

    const guardarComo = useCallback((nombre) => escribir({
        accion: 'guardar', nombre,
        modelos: modelosCargados(modelos, cargados).map(m => String(m.id)),
    }), [escribir, modelos, cargados]);
    const actualizar = useCallback((id) => {
        const c = conjuntos.find(x => x.id === id);
        return c ? escribir({ accion: 'guardar', id, nombre: c.nombre,
                              modelos: modelosCargados(modelos, cargados).map(m => String(m.id)) }) : false;
    }, [escribir, conjuntos, modelos, cargados]);
    const borrar = useCallback((id) => escribir({ accion: 'borrar', id }), [escribir]);
    const porDefecto = useCallback((id) => escribir({ accion: 'por_defecto', id }), [escribir]);

    const visibles = useMemo(() => modelosCargados(modelos, cargados), [modelos, cargados]);
    const activo = useMemo(() => conjuntoQueCoincide(conjuntos, modelos, cargados), [conjuntos, modelos, cargados]);

    useEffect(() => {
        const alPedir = (e) => asegurar(e?.detail?.lineages || []);
        window.addEventListener('viewer-request-models', alPedir);
        return () => window.removeEventListener('viewer-request-models', alPedir);
    }, [asegurar]);

    return { cargados, visibles, conjuntos, activo, error, alternar, alternarGrupo, elegir, guardarComo, actualizar, borrar, porDefecto,
             esperarSeleccion, linajesCargados };
}
