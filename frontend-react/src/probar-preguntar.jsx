// Banco visual de Preguntar: probar-preguntar.html (docs/visor/93). Claude es un guion: pide fichas, escribe una cifra y un
// «ninguno» inventados y, al devolvérselos, los quita. `window.__banco.insistir = true` para que no los quite.
import { createRoot } from 'react-dom/client';
import './index.css';
import './tailwind-congelado.css';
import { prepararFrente, MODELOS } from '../pruebas/preguntar.frente.mjs';
import { crearVisorFalso } from '../pruebas/preguntar.visor.mjs';
import PreguntarPanel from './components/PreguntarPanel.jsx';

const base = prepararFrente();
const filas = base.filas.map(f => ({ ...f, scope_id: 'BANCO' }));
const COTA = { 1: 0, 2: 3500, 3: 7000, S: -3200, A: 10500 };
const visor = crearVisorFalso(filas, { modelos: MODELOS.map(m => m.urn) });
window.__mainViewer = visor.v;
window.rosettaToDbId = visor.win.rosettaToDbId;
window.rosettaToExtId = visor.win.rosettaToExtId;
window.THREE = { ...visor.win.THREE, Box3: class {
    makeEmpty() { this.min = null; this.max = null; return this; }
    union(b) { this.min = b.min; this.max = b.max; return this; }
    isEmpty() { return !this.max; }
} };
for (const ev of ['viewer-select', 'planilla-mostrar-todo']) window.addEventListener(ev, e => visor.win.dispatchEvent(e));
const porDb = new Map(filas.map(f => [f.dbId, f]));
for (const m of visor.v.getAllModels()) {
    m.getInstanceTree = () => ({ enumNodeFragments: (id, cb) => cb(id), enumNodeChildren: () => {} });
    m.getFragmentList = () => ({ getWorldBounds: (id, b) => {
        const f = porDb.get(id), z = COTA[f?._v.nivel], losa = f?._v.cat === 'Floors';
        if (z === undefined) return;
        b.min = { x: 0, y: 0, z: losa ? z - 200 : z }; b.max = { x: 1, y: 1, z: losa ? z : z + 3000 };
    } });
}
window.postgresInventory = filas;
window.__banco = { visor, filas, pedidos: [], insistir: false };

const json = (x, status = 200) => new Response(JSON.stringify(x), { status, headers: { 'Content-Type': 'application/json' } });
const comun = { success: true, id: 1, consultas: 1, vueltas: 2, costo_usd: 0, ms_claude: 900, tokens: {}, pedidos: [] };
const cifra = {};
const red = window.fetch.bind(window);
window.fetch = async (u, o = {}) => {
    const url = String(u.url || u), c = o.body ? JSON.parse(o.body) : null;
    if (!url.includes('/api/')) return red(u, o);
    window.__banco.pedidos.push({ url, c });
    if (!url.includes('/api/preguntar/claude')) return json({ success: false, error: 'Not found' }, 404);
    if (!c) return json({ success: true, disponible: true, admin: true, modelo: 'claude-opus-5-5', gasto_hoy: { usd: 0, preguntas: 0 }, gasto_mes: { usd: 0, preguntas: 0 }, ultimas: [],
        ajustes: { encendido: true, effort: 'medium', tope_pregunta_usd: 0.5, tope_dia_usd: 5, tope_preguntas_dia: 100 } });
    if (c.accion === 'empezar') return json({ ...comun, estado: 'en_curso', pedidos: [{ id: 't', nombre: 'consultar_modelo', entrada: { pasos: [
        { nombre: 'muros', ficha: { accion: 'contar', filtros: [{ tipo: 'categoria', valores: ['Walls'] }], ver: 'aislar' } },
        { nombre: 'sin_marca', ficha: { accion: 'contar', filtros: [{ tipo: 'elementos', de: 'muros' }, { tipo: 'conDato', columna: 'marca', negado: true }], pintar: { color: 'rojo' } } },
        { nombre: 'sin_partida', ficha: { accion: 'revisar', revision: { tipo: 'sinPartida' }, filtros: [{ tipo: 'elementos', de: 'muros' }], pintar: { color: 'amarillo' } } },
        { nombre: 'pct', calculo: { op: 'porcentaje', de: ['sin_marca', 'muros'] } },
    ] } }] });
    if (c.accion === 'seguir') for (const p of JSON.parse(c.resultados[0].contenido).pasos) cifra[p.nombre] = p.cifra;
    const n = k => /[\d.,]+/.exec(cifra[k])[0];
    // Con la forma de las respuestas de verdad (11-dic): negrita, lista, tabla, emoji y números a la española.
    const bien = `**Al ${n('pct').replace('.', ',')} % de los muros le falta la marca:** ${n('sin_marca')} de ${n('muros')} [pct] [muros].\n\n`
        + `| | Muros | % |\n|---|---|---|\n| **Sin marca** | ${n('sin_marca')} | ${n('pct')} % |\n| Sin partida | ${n('sin_partida')} | — |\n\n`
        + `Conviene saber:\n- 🔴 **Rojo:** sin marca, en la columna «Datos de identidad::Marca» [sin_marca].\n  - Si un muro tiene los dos problemas, lleva el último color.\n- 🟡 **Amarillo:** sin código de partida [sin_partida].\n\n1. Primero, la marca.\n2. Después, la partida.`;
    if (c.accion === 'corregir' && !window.__banco.insistir) return json({ ...comun, estado: 'respondida', texto: bien });
    return json({ ...comun, estado: 'respondida', texto: `${bien} Además hay 4.321 muros repetidos y ningún nivel mal escrito.` });
};

createRoot(document.getElementById('raiz')).render(
    <div style={{ position: 'fixed', right: 0, top: 0, bottom: 0, width: 440 }}>
        <PreguntarPanel models={MODELOS} onClose={() => {}} />
    </div>,
);
