// BANCO DE NAVEGACIÓN DEL VISOR (29-nov-2026, docs/investigacion/reports/Navegación fluida con modelos federados.md,
// Etapa 0). NO es código del producto: no lo importa la app. Se inyecta en una pestaña del visor ya cargada (consola, o
// la extensión de Chrome) para medir, siempre con el MISMO recorrido de cámara, cuánto cuesta navegar con cada ajuste.
//
//   await __bancoNavegacion.matriz()            → todos los escenarios, y deja el visor como estaba
//   await __bancoNavegacion.medir('nombre')     → un escenario con los ajustes actuales
//
// Qué mide, por escenario:
//   - imagen completa: el tiempo desde que la cámara salta a una de 6 posiciones fijas hasta que el visor dice que la
//     imagen está completa (FINAL_FRAME_RENDERED_CHANGED_EVENT, finalFrame=true). Es lo que el usuario ve como «tarda
//     en dibujarse».
//   - órbita: 150 cuadros girando 90° alrededor del centro del conjunto; intervalo entre cuadros (fps) y bloqueos.
//   - memoria del montón JS.
// Las posiciones se calculan sobre el centro y el tamaño de lo VISIBLE, no sobre la cámara del usuario: repetible.
// Al terminar se restauran la cámara y las preferencias tocadas.
(() => {
    const A = window.Autodesk?.Viewing;
    const visor = () => window.NOP_VIEWER;
    const esperar = ms => new Promise(r => setTimeout(r, ms));
    const mediana = xs => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)] : null; };
    const p95 = xs => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.floor(s.length * 0.95)] : null; };
    const memMB = () => Math.round((performance.memory?.usedJSHeapSize || 0) / 1048576);

    function geometria(v) {
        const caja = v.impl.getVisibleBounds(true);
        const centro = caja.getCenter(new THREE.Vector3());
        const tam = caja.getSize(new THREE.Vector3());
        const radio = Math.max(tam.x, tam.y, tam.z) * 0.9;
        return { centro, radio };
    }
    const posicion = ({ centro, radio }, azimut, elevacion) => new THREE.Vector3(
        centro.x + radio * Math.cos(elevacion) * Math.cos(azimut),
        centro.y + radio * Math.cos(elevacion) * Math.sin(azimut),
        centro.z + radio * Math.sin(elevacion));

    function hastaImagenCompleta(v, mover, plazo = 20000) {
        return new Promise(resolve => {
            const t0 = performance.now();
            const fin = (ms) => { v.removeEventListener(A.FINAL_FRAME_RENDERED_CHANGED_EVENT, alCambiar); clearTimeout(reloj); resolve(ms); };
            const alCambiar = e => { if (e?.value?.finalFrame) fin(Math.round(performance.now() - t0)); };
            const reloj = setTimeout(() => fin(-1), plazo);
            v.addEventListener(A.FINAL_FRAME_RENDERED_CHANGED_EVENT, alCambiar);
            mover();
        });
    }

    async function medir(nombre = 'actual') {
        const v = visor();
        const g = geometria(v);
        const nav = v.navigation;
        // 1 · imagen completa en 6 posiciones fijas
        const posiciones = [[0.6, 0.5], [1.6, 0.5], [2.6, 0.4], [3.6, 0.6], [4.6, 0.3], [5.6, 0.5]];
        await hastaImagenCompleta(v, () => nav.setView(posicion(g, 0, 0.5), g.centro));   // calentar
        const imagen = [];
        for (const [az, el] of posiciones) {
            await esperar(250);
            imagen.push(await hastaImagenCompleta(v, () => nav.setView(posicion(g, az, el), g.centro)));
        }
        // 2 · órbita continua
        await esperar(300);
        const intervalos = [], largas = [];
        const obs = new PerformanceObserver(l => { for (const e of l.getEntries()) largas.push(Math.round(e.duration)); });
        obs.observe({ type: 'longtask' });
        await new Promise(resolve => {
            let i = 0, antes = performance.now();
            const paso = t => {
                intervalos.push(t - antes); antes = t;
                nav.setView(posicion(g, (i / 150) * Math.PI / 2, 0.5), g.centro);
                if (++i <= 150) requestAnimationFrame(paso); else resolve();
            };
            requestAnimationFrame(paso);
        });
        obs.disconnect();
        const iv = intervalos.slice(3);
        const validas = imagen.filter(x => x >= 0);
        return {
            escenario: nombre,
            imagen_completa_ms: { mediana: mediana(validas), max: validas.length ? Math.max(...validas) : null, sin_terminar: imagen.filter(x => x < 0).length, todas: imagen },
            orbita: { fps_mediana: Math.round(1000 / mediana(iv)), ms_p95: Math.round(p95(iv)), ms_max: Math.round(Math.max(...iv)), tirones_100ms: iv.filter(x => x > 100).length, tareas_largas: largas.length },
            memoria_MB: memMB(),
        };
    }

    function leerAjustes(v) {
        return {
            ao: v.prefs.get('ambientShadows'), aa: v.prefs.get('antialiasing'), aristas: v.prefs.get('edgeRendering'),
            suelo: v.prefs.get('groundShadow'), presupuesto: v.impl.targetFrameBudget,
        };
    }
    function ponerAjustes(v, a) {
        v.setQualityLevel(a.ao, a.aa);
        v.setDisplayEdges(a.aristas);
        v.setGroundShadow(a.suelo);
        if ('targetFrameBudget' in v.impl && a.presupuesto != null) v.impl.targetFrameBudget = a.presupuesto;
        v.impl.invalidate(true, true, true);
    }

    async function matriz() {
        const v = visor();
        const original = leerAjustes(v);
        const estado = v.getState({ viewport: true });
        const escenarios = [
            ['actual', {}],
            ['sin sombra ambiental', { ao: false }],
            ['sin aristas', { aristas: false }],
            ['sin sombra de suelo', { suelo: false }],
            ['sin los tres', { ao: false, aristas: false, suelo: false }],
            ['presupuesto 33 ms', { presupuesto: 33 }],
            ['sin los tres + presupuesto 33 ms', { ao: false, aristas: false, suelo: false, presupuesto: 33 }],
            ['actual (repetido)', {}],
        ];
        const resultados = [];
        try {
            for (const [nombre, cambio] of escenarios) {
                ponerAjustes(v, { ...original, ...cambio });
                await esperar(1500);
                resultados.push(await medir(nombre));
            }
        } finally {
            ponerAjustes(v, original);
            v.restoreState(estado, { viewport: true }, true);
        }
        return { modelos: v.impl.modelQueue().getModels().length,
                 fragmentos: v.impl.modelQueue().getModels().reduce((s, m) => s + (m.getFragmentList()?.getCount() || 0), 0),
                 ajustes_originales: original, restaurado: leerAjustes(v), resultados };
    }

    window.__bancoNavegacion = { medir, matriz };
    return 'banco de navegación cargado';
})();
