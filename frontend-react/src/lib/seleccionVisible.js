// LO ELEGIDO EN LA PLANILLA SE VE AUNQUE ESTÉ TAPADO (30-nov-2026, docs/visor/79).
//
// Medido en el hospital: al elegir una fila de la Planilla el visor sí selecciona la pieza y lleva la cámara a ella,
// pero una válvula de 19 × 9 × 10 cm quedaba DETRÁS del concreto: en su sitio de la pantalla lo visible era la losa, y
// el azul de la selección no se veía. «Me lleva al lugar pero no sé cuál es».
//
// Como en Navisworks y Tandem, la pieza elegida se dibuja ADEMÁS en una capa superpuesta del visor sin prueba de
// profundidad (rayos X): azul translúcido por encima de lo que la tape. No cambia el modelo, la selección, el
// aislamiento ni los colores de Filtros; solo se añade una capa. Se quita en cuanto la selección deja de ser esa
// (otra fila, un clic en el 3D, vaciar la selección) o al descargar el modelo.
//
// SVF2 baja la geometría de cada pieza cuando la cámara se acerca: al elegir la fila, las piezas lejanas aún no la
// tienen, y hasta la LISTA de fragmentos de cada pieza llega por partes (medido: un lavamopas con 2 fragmentos
// conocidos al elegirlo y 17 al llegar la cámara). Por eso la capa se vuelve a dibujar durante los primeros 8 s cada
// vez que aparecen fragmentos nuevos con geometría, siempre que la selección siga siendo la misma.
const ESCENA = 'alephia-seleccion-visible';
const COLOR = 0x6699ff;            // el azul de selección del visor
const OPACIDAD = 0.55;
const REINTENTOS_MS = [250, 600, 1200, 2000, 3000, 4500, 6000, 8000];

export function crearSeleccionVisible(viewer) {
    const A = window.Autodesk?.Viewing;
    let material = null;
    let mostrada = null;   // { grupos, ids: Map(model -> Set(dbId)) }
    let relojes = [];

    const asegurarEscena = () => {
        if (material) return true;
        if (!viewer?.impl?.createOverlayScene || !window.THREE) return false;
        // CON WEBGPU NO (2-dic-2026). Medido en local con `?graficos=webgpu`: dibujar en la capa la GEOMETRÍA DEL
        // MODELO (`getRenderProxy(...).geometry`) rompe el dibujo de WebGPU dentro de LMV («Script error.») y el 3D
        // se queda congelado: la cámara cambia de sitio pero no sale ni un fotograma más (14 antes del clic, 0
        // después). Con esta capa bloqueada, el mismo clic no da error y sigue dibujando. Con WebGPU la pieza queda
        // seleccionada en azul, como un clic en el 3D, pero sin verse a través de lo que la tape.
        if (viewer.impl._useWebGPU) return false;
        material = new window.THREE.MeshBasicMaterial({
            color: COLOR, transparent: true, opacity: OPACIDAD, depthTest: false, depthWrite: false,
        });
        viewer.impl.matman?.().addMaterial?.(ESCENA + '-material', material, true);
        viewer.impl.createOverlayScene(ESCENA, material);
        return true;
    };

    const pararReintentos = () => { relojes.forEach(clearTimeout); relojes = []; };

    const quitar = () => {
        pararReintentos();
        if (!mostrada) return;
        mostrada = null;
        try { viewer.impl.clearOverlay(ESCENA); } catch { /* el visor ya no está */ }
        viewer.impl?.invalidate?.(false, false, true);
    };

    /** Los fragmentos de `mostrada` que ya tienen geometría: [{ model, fragId }]. */
    const dibujables = () => {
        const lista = [];
        for (const { model, dbIds } of mostrada.grupos) {
            const arbol = model?.getInstanceTree?.();
            if (!arbol) continue;
            for (const dbId of dbIds) {
                arbol.enumNodeFragments(dbId, (fragId) => {
                    if (viewer.impl.getRenderProxy(model, fragId)?.geometry) lista.push({ model, fragId });
                }, true);
            }
        }
        return lista;
    };

    /** Dibuja los fragmentos con geometría; devuelve cuántos dibujó. El proxy se pide al dibujar (el visor lo
     *  puede reutilizar entre llamadas: no se guarda). */
    const dibujar = (fragmentos = dibujables()) => {
        try { viewer.impl.clearOverlay(ESCENA); } catch { /* nada que borrar */ }
        let n = 0;
        for (const { model, fragId } of fragmentos) {
            const proxy = viewer.impl.getRenderProxy(model, fragId);
            if (!proxy?.geometry) continue;
            const malla = new window.THREE.Mesh(proxy.geometry, material);
            malla.matrix.copy(proxy.matrixWorld);
            malla.matrixWorldNeedsUpdate = true;
            malla.matrixAutoUpdate = false;
            malla.frustumCulled = false;
            viewer.impl.addOverlay(ESCENA, malla);
            n++;
        }
        viewer.impl.invalidate(false, false, true);
        return n;
    };

    /** Dibuja por encima de todo las piezas [{ model, dbIds }]. Sustituye lo dibujado antes. */
    const mostrar = (grupos) => {
        quitar();
        const validos = (grupos || []).filter(g => g?.model?.getInstanceTree?.() && g.dbIds?.length);
        if (!validos.length || !asegurarEscena()) return;
        const esta = { grupos: validos, ids: new Map(validos.map(g => [g.model, new Set(g.dbIds)])) };
        mostrada = esta;
        let dibujados = dibujar();
        for (const ms of REINTENTOS_MS) {
            relojes.push(setTimeout(() => {
                if (mostrada !== esta) return;
                const fragmentos = dibujables();
                if (fragmentos.length !== dibujados) dibujados = dibujar(fragmentos);   // llegaron fragmentos nuevos
            }, ms));
        }
    };

    // La capa vale mientras la selección sea exactamente la que se dibujó.
    const alCambiarSeleccion = () => {
        if (!mostrada) return;
        const actual = viewer.getAggregateSelection?.() || [];
        const total = actual.reduce((n, s) => n + s.selection.length, 0);
        const esperado = [...mostrada.ids.values()].reduce((n, s) => n + s.size, 0);
        const igual = total === esperado && actual.every(s => {
            const ids = mostrada.ids.get(s.model);
            return ids && s.selection.every(id => ids.has(id));
        });
        if (!igual) quitar();
    };
    const alQuitarModelo = (e) => { if (mostrada?.ids.has(e?.model)) quitar(); };
    if (A) {
        viewer.addEventListener(A.AGGREGATE_SELECTION_CHANGED_EVENT, alCambiarSeleccion);
        viewer.addEventListener(A.MODEL_REMOVED_EVENT, alQuitarModelo);
    }

    /** Dibuja lo que el visor tiene seleccionado AHORA. Una fila de la Planilla puede ser una parte de una familia
     *  (el «Brass» de un lavamopas) y el visor selecciona la familia entera: se dibuja lo que el visor marca. */
    const mostrarSeleccion = () => mostrar((viewer.getAggregateSelection?.() || [])
        .map(s => ({ model: s.model, dbIds: s.selection })));

    return {
        mostrar,
        mostrarSeleccion,
        quitar,
        dispose() {
            quitar();
            if (A) {
                viewer.removeEventListener(A.AGGREGATE_SELECTION_CHANGED_EVENT, alCambiarSeleccion);
                viewer.removeEventListener(A.MODEL_REMOVED_EVENT, alQuitarModelo);
            }
            try { if (material) viewer.impl.removeOverlayScene(ESCENA); } catch { /* el visor ya no está */ }
            material = null;
        },
    };
}
