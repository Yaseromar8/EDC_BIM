/**
 * LogoTrazo — la «A» de ALEPHIA dibujada de un solo trazo.
 *
 * Es el icono de Preguntar. Tres modos:
 *   - quieto (por defecto): la A limpia, con sus cortes, como el logo.
 *   - alPasar: quieta; mientras el ratón está sobre el elemento padre
 *     (el botón que la contiene) se dibuja, se mantiene, se borra por el
 *     mismo camino y vuelve a empezar. Al salir, vuelve a la A quieta.
 *   - bucle: el ciclo corre siempre (indicador de «calculando»).
 *
 * Una sola línea, sin levantar el lapicero: donde hace falta, el recorrido
 * repasa una línea ya dibujada, así que no aparece ningún enlace que no esté
 * en el logo. Respeta «reducir movimiento»: con él activo, la A queda quieta.
 *
 * Geometría: la A limpia redibujada con curvas (viewBox 451×300), la misma
 * de las piezas del logo de marca.
 */
import React, { useEffect, useId, useRef } from 'react';

const LOGO = [
    { d: 'M 289.06 62 L 272.55 33.4 A 49.7 49.7 0 0 0 186.47 33.4 L 72.99 229.96 A 40.36 40.36 0 0 0 107.94 290.5 A 40.36 40.36 0 0 0 142.89 270.32 L 214.67 146 A 15 15 0 0 1 227.66 138.5 L 390.04 138.5 A 28 28 0 0 1 414.28 152.49 L 434.21 186.99 A 55 55 0 0 1 434.21 242.01 L 414.28 276.51 A 28 28 0 0 1 390.04 290.5 L 329.86 290.5 A 22 22 0 0 1 312.52 282.05 L 270.26 228', m: '' },
    { d: 'M 273.38 232 L 211.04 152.28', m: 'c' },
    { d: 'M 125.79 138.5 L 69.46 138.5 A 38 38 0 0 0 36.54 157.53 L 12.62 199.02 A 31 31 0 0 0 12.62 229.98 L 36.54 271.47 A 38 38 0 0 0 69.46 290.5 L 107.94 290.5 A 40.36 40.36 0 0 0 142.89 270.32', m: 's' },
    { d: 'M 286.75 58 L 333.23 138.5', m: 'a' },
];

// Cortes del logo: donde una línea pasa por encima de otra
const CORTES = {
    a: 'M 290 138.5 L 380 138.5 M 320 290.5 L 400 290.5',
    c: 'M 183.49 200 L 214.67 146 A 15 15 0 0 1 227.66 138.5 L 260 138.5',
    s: 'M 150.9 95 L 98.94 185',
};

// El recorrido del lapicero, de un solo trazo
const RECORRIDO = [
    'M 333.23 138.5 L 286.75 58 L 289.06 62',
    LOGO[0].d,
    'M 270.26 228 L 273.38 232 L 211.04 152.28 L 214.67 146',
    'M 214.67 146 L 142.89 270.32',
    'M 142.89 270.32 A 40.36 40.36 0 0 1 107.94 290.5 L 69.46 290.5 A 38 38 0 0 1 36.54 271.47 L 12.62 229.98 A 31 31 0 0 1 12.62 199.02 L 36.54 157.53 A 38 38 0 0 1 69.46 138.5 L 125.79 138.5',
];

// Tiempos del ciclo, en segundos: dibujar, quieta, borrar, pausa
const DIBUJAR = 2.4, QUIETA = 1.8, BORRAR = 1.2, PAUSA = 0.4;
const CICLO = DIBUJAR + QUIETA + BORRAR + PAUSA;

let puntos = null;   // [[x, y, largoAcumulado]], se mide una vez
let largo = 0;
function medir() {
    if (puntos) return;
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('width', '0'); svg.setAttribute('height', '0');
    svg.style.position = 'absolute';
    document.body.appendChild(svg);
    const pts = [];
    let total = 0;
    RECORRIDO.forEach((d, j) => {
        const p = document.createElementNS(ns, 'path');
        p.setAttribute('d', d);
        svg.appendChild(p);
        const L = p.getTotalLength();
        const n = Math.max(4, Math.round(L / 2.5));
        for (let i = j === 0 ? 0 : 1; i <= n; i++) {
            const q = p.getPointAtLength((L * i) / n);
            pts.push([q.x, q.y, total + (L * i) / n]);
        }
        total += L;
    });
    svg.remove();
    puntos = pts;
    largo = total;
}

const suave = t => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);
const acotar = x => Math.max(0, Math.min(1, x));

function tramo(desde, hasta) {
    const a = desde * largo, b = hasta * largo;
    let d = '';
    for (const [x, y, l] of puntos) {
        if (l < a) continue;
        if (l > b) break;
        d += (d ? 'L' : 'M') + x.toFixed(1) + ' ' + y.toFixed(1);
    }
    return d;
}

export default function LogoTrazo({ alto = 16, grosor = 30, modo = 'quieto', velocidad = 1, className, title }) {
    const id = useId().replace(/:/g, '');
    const raiz = useRef(null);
    const linea = useRef(null);
    const limpia = useRef(null);

    useEffect(() => {
        if (modo === 'quieto') return undefined;
        if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return undefined;
        medir();
        let raf = 0, t0 = 0, activo = false;
        const pintar = (d, opLimpia) => {
            if (linea.current) { linea.current.setAttribute('d', d); linea.current.setAttribute('opacity', String(1 - opLimpia)); }
            if (limpia.current) limpia.current.setAttribute('opacity', String(opLimpia));
        };
        const cuadro = now => {
            const c = (((now - t0) / 1000) * velocidad) % CICLO;
            if (c < DIBUJAR) pintar(tramo(0, suave(c / DIBUJAR)), 0);
            else if (c < DIBUJAR + QUIETA) pintar(tramo(0, 1), acotar((c - DIBUJAR) / 0.35));
            else if (c < DIBUJAR + QUIETA + BORRAR) pintar(tramo(suave((c - DIBUJAR - QUIETA) / BORRAR), 1), 0);
            else pintar('', 0);
            if (activo) raf = requestAnimationFrame(cuadro);
        };
        const girar = () => { if (activo) return; activo = true; t0 = performance.now(); raf = requestAnimationFrame(cuadro); };
        const parar = () => { activo = false; cancelAnimationFrame(raf); pintar('', 1); };

        if (modo === 'bucle') { girar(); return parar; }
        // alPasar: escucha al botón que la contiene
        const padre = raiz.current?.parentElement;
        if (!padre) return undefined;
        padre.addEventListener('mouseenter', girar);
        padre.addEventListener('mouseleave', parar);
        return () => { padre.removeEventListener('mouseenter', girar); padre.removeEventListener('mouseleave', parar); parar(); };
    }, [modo, velocidad]);

    const margen = grosor + 22;
    return (
        <svg ref={raiz} className={className} viewBox="-14 -14 479 328" height={alto} width={Math.round((alto * 479) / 328)}
            fill="none" stroke="currentColor" aria-hidden={title ? undefined : 'true'} role={title ? 'img' : undefined}
            style={{ display: 'block', flex: 'none', overflow: 'visible' }}>
            {title && <title>{title}</title>}
            <defs>
                {Object.entries(CORTES).map(([k, d]) => (
                    <mask key={k} id={`${id}${k}`} maskUnits="userSpaceOnUse" x="-120" y="-120" width="740" height="560">
                        <rect x="-120" y="-120" width="740" height="560" fill="#fff" />
                        <path d={d} stroke="#000" strokeWidth={margen} fill="none" />
                    </mask>
                ))}
            </defs>
            <path ref={linea} d="" strokeWidth={grosor} strokeLinecap="round" strokeLinejoin="round" opacity="0" />
            <g ref={limpia} strokeWidth={grosor} strokeLinejoin="round">
                {LOGO.map(p => <path key={p.d} d={p.d} mask={p.m ? `url(#${id}${p.m})` : undefined} />)}
            </g>
        </svg>
    );
}
