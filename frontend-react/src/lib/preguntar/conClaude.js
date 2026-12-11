// PREGUNTAR CON CLAUDE (11-dic-2026, docs/visor/92, migración 56). El bucle del lado del visor.
//
// Claude no ve las filas ni calcula: el backend le pasa la frase y el resumen del frente, Claude pide FICHAS, y este
// módulo las ejecuta AQUÍ con ejecutarPasos / buscarColumnas (el mismo código que la caja de Preguntar y la Planilla).
// Lo que vuelve al backend es el resumen de cada paso (cifra, notas, tabla recortada), nunca la lista de elementos.
// Con eso Claude escribe la respuesta. Al final, el panel aísla, oculta o pinta lo que pidió el último paso que lo lleve.
//
// Sin React ni red: `pedir(metodo, ruta, cuerpo)` → { ok, status, json } y `leerColumnas(columnas, soloFilas)` →
// { faltan, motivo } los pone el panel. El tiempo de Claude (lo mide el backend) y el de las fichas (lo mide este
// módulo, con la lectura de columnas incluida) se dan POR SEPARADO.

import { buscarColumnas, ejecutarPasos, HERRAMIENTAS, resumenDelVocabulario } from './herramienta.js';
import { validarFicha } from './ficha.js';
import { columnasQuePide, filtroBase } from './responder.js';
import { normalizar } from './texto.js';

export const RUTA_CLAUDE = '/api/preguntar/claude';
export const MAX_RESULTADO = 38000;   // el backend admite 40.000 caracteres por resultado

async function intentar(pedir, metodo, ruta, cuerpo) {
    try { return await pedir(metodo, ruta, cuerpo); } catch (e) { return { ok: false, status: 0, json: { error: e?.message || String(e) } }; }
}

/**
 * ¿Puede este usuario preguntar a Claude en este frente? Al administrador, además: ajustes, gasto de hoy y del mes, y
 * las últimas preguntas. → { disponible, motivo, admin, ajustes?, hoy?, mes?, ultimas?, modelo?, topes_fijos? }
 */
export async function leerEstadoDeClaude(pedir, frente) {
    if (!frente) return { disponible: false, motivo: '', admin: false };
    const r = await intentar(pedir, 'GET', `${RUTA_CLAUDE}?project=${encodeURIComponent(frente)}`);
    if (r.ok && r.json) return { ...r.json, disponible: !!r.json.disponible };
    const motivo = r.status === 404 ? 'Este servidor aún no tiene Claude.' : (r.json?.error || 'No se pudo saber si Claude está disponible.');
    return { disponible: false, motivo, admin: false };
}

/** Cambia el interruptor, el effort o los topes del frente (solo el administrador). → el estado nuevo, o { ok:false, error }. */
export async function guardarAjustesDeClaude(pedir, frente, ajustes) {
    const r = await intentar(pedir, 'POST', RUTA_CLAUDE, { project: frente, accion: 'ajustes', ajustes });
    if (!r.ok) return { ok: false, error: r.json?.error || 'No se pudo guardar.' };
    return { ok: true, ...r.json, disponible: !!r.json.disponible };
}

// Frases abiertas: van a Claude aunque la gramática saque algo de ellas («revisa el modelo» no es una cifra).
const ABIERTAS = ['que esta mal', 'que tiene mal', 'que hay mal', 'que falla', 'analiza', 'analizame', 'por que', 'porque hay',
    'revisa el modelo', 'revisame el modelo', 'revisa los modelos', 'que problemas', 'que errores'];
export const esAbierta = frase => { const t = ` ${normalizar(frase)} `; return ABIERTAS.some(a => t.includes(` ${a} `)); };

/** Las columnas que hay que leer antes de ejecutar los pasos, y de qué filas (sin el filtro de pasos anteriores). */
function lecturasDe(pasos, { ctx, vocab }) {
    const lecturas = [];
    for (const p of Array.isArray(pasos) ? pasos : []) {
        const ficha = p?.ficha;
        if (!ficha || typeof ficha !== 'object') continue;
        const sinCadena = Array.isArray(ficha.filtros) ? { ...ficha, filtros: ficha.filtros.filter(f => !(f && f.tipo === 'elementos' && f.de !== undefined)) } : ficha;
        const v = validarFicha(sinCadena, { ctx, vocab });
        if (!v.ok) continue;
        const columnas = columnasQuePide(v.intento, ctx);
        if (columnas.length) lecturas.push({ columnas, soloFilas: filtroBase(v.intento, ctx) });
    }
    return lecturas;
}

const nombreCorto = k => String(k).split('::').pop();

/** Recorta el resumen si pasa del tamaño que admite el backend: primero las tablas, luego las notas. */
function contenidoDe(objeto) {
    let t = JSON.stringify(objeto);
    if (t.length <= MAX_RESULTADO) return t;
    const sinTablas = { ...objeto, pasos: objeto.pasos.map(p => (p.tabla ? { ...p, tabla: { columnas: p.tabla.columnas, filasTotales: p.tabla.filasTotales, recortada: 'demasiado grande' } } : p)) };
    t = JSON.stringify(sinTablas);
    if (t.length <= MAX_RESULTADO) return t;
    return JSON.stringify({ ok: objeto.ok, pasos: objeto.pasos.map(p => ({ nombre: p.nombre, ok: p.ok, cifra: p.cifra, motivos: p.motivos, elementos: p.elementos })) }).slice(0, MAX_RESULTADO);
}

/**
 * Ejecuta un pedido de Claude. → { resultado: {tool_use_id, contenido, error?}, paso: lo que se enseña en «Cómo lo
 * calculé», ejecucion? (claves y pinturas, para el panel) }
 */
export async function ejecutarPedido(pedido, frente) {
    const { filas, ctx, vocab, op, leerColumnas } = frente;
    const malo = texto => ({ resultado: { tool_use_id: pedido.id, contenido: texto, error: true }, paso: { herramienta: pedido.nombre, entrada: pedido.entrada, error: texto } });
    if (pedido.nombre === 'buscar_columnas') {
        const texto = pedido.entrada?.texto;
        if (typeof texto !== 'string' || !texto.trim()) return malo('Falta «texto».');
        const r = buscarColumnas(texto, ctx.claves || []);
        return { resultado: { tool_use_id: pedido.id, contenido: JSON.stringify(r) }, paso: { herramienta: 'buscar_columnas', entrada: { texto }, resumen: `${r.total} columnas` } };
    }
    if (pedido.nombre !== 'consultar_modelo') return malo(`No hay ninguna herramienta «${pedido.nombre}».`);
    const pasos = pedido.entrada?.pasos;
    if (leerColumnas) {
        for (const { columnas, soloFilas } of lecturasDe(pasos, { ctx, vocab })) {
            const l = await leerColumnas(columnas, soloFilas);
            if (l?.faltan?.length) {
                const lista = l.faltan.slice(0, 4).map(m => m.nombre).join(', ') + (l.faltan.length > 4 ? ` y ${l.faltan.length - 4} más` : '');
                return malo(`No terminé de leer ${columnas.slice(0, 3).map(nombreCorto).join(', ')} en ${l.faltan.length} modelos (${lista}; ${l.motivo}). `
                    + 'Sin ellos la cifra estaría incompleta: no la des.');
            }
        }
    }
    const ej = ejecutarPasos(pasos, { filas, ctx, vocab, op });
    const resumen = { ok: ej.ok, pasos: ej.pasos };
    return {
        resultado: { tool_use_id: pedido.id, contenido: contenidoDe(resumen), ...(ej.pasos.some(p => p.ok) ? {} : { error: true }) },
        paso: { herramienta: 'consultar_modelo', entrada: { pasos }, pasos: ej.pasos },
        ejecucion: ej,
    };
}

/** Lo que se aplica en el visor al terminar: el ÚLTIMO paso con «ver» o «pintar». */
function loVisible(ejecuciones) {
    for (let i = ejecuciones.length - 1; i >= 0; i--) {
        const ej = ejecuciones[i];
        for (let j = ej.pasos.length - 1; j >= 0; j--) {
            const p = ej.pasos[j];
            if (p.ok && (p.ver || p.pintar)) return { nombre: p.nombre, ver: p.ver || null, claves: ej.claves.get(p.nombre) || [], pintar: ej.pinturas?.get(p.nombre) || null };
        }
    }
    return null;
}

/**
 * Una pregunta entera. `frente`: { filas, ctx, vocab, op, leerColumnas }. `alAvanzar(texto)`: el estado, para el panel.
 * → { tipo: 'claude', estado, motivo, texto, costoUsd, msClaude, msFichas, msTotal, consultas, modelo, effort, tokens,
 *     pasos, visible }  o  { tipo: 'aviso', texto } si el servidor no deja preguntar.
 */
export async function preguntarAClaude({ pedir, scope, frase, frente, alAvanzar = null, reloj = () => performance.now() }) {
    const t0 = reloj();
    const contexto = { vocabulario: resumenDelVocabulario(frente.vocab, frente.ctx, frente.filas).texto, herramientas: HERRAMIENTAS };
    const pasos = [], ejecuciones = [];
    let msFichas = 0;
    alAvanzar?.('Preguntando a Claude…');
    let r = await intentar(pedir, 'POST', RUTA_CLAUDE, { project: scope, accion: 'empezar', frase, contexto });
    while (r.ok && r.json?.estado === 'en_curso' && r.json.pedidos?.length) {
        const vuelta = r.json.consultas;
        alAvanzar?.(`Claude pidió ${r.json.pedidos.length === 1 ? 'una consulta' : `${r.json.pedidos.length} consultas`} (vuelta ${vuelta}); calculando…`);
        const t = reloj();
        const resultados = [];
        for (const pedido of r.json.pedidos) {
            const e = await ejecutarPedido(pedido, frente);
            resultados.push(e.resultado);
            pasos.push({ vuelta, ...e.paso });
            if (e.ejecucion) ejecuciones.push(e.ejecucion);
        }
        const ms = Math.round(reloj() - t);
        msFichas += ms;
        alAvanzar?.(`Claude está escribiendo (vuelta ${vuelta + 1})…`);
        r = await intentar(pedir, 'POST', RUTA_CLAUDE, { project: scope, accion: 'seguir', id: r.json.id, resultados, ms_fichas: ms });
    }
    if (!r.ok || !r.json) return { tipo: 'aviso', texto: r.json?.error || 'No se pudo preguntar a Claude.', code: r.json?.code || null, pasos };
    const j = r.json;
    return {
        tipo: 'claude', estado: j.estado, motivo: j.motivo || null, texto: j.texto || '', costoUsd: j.costo_usd || 0,
        msClaude: j.ms_claude || 0, msFichas, msTotal: Math.round(reloj() - t0), consultas: j.consultas || 0, vueltas: j.vueltas || 0,
        modelo: j.modelo, effort: j.effort, tokens: j.tokens || {}, id: j.id, pasos,
        visible: j.estado === 'respondida' ? loVisible(ejecuciones) : null,
    };
}

const seg = ms => `${(ms / 1000).toFixed(1).replace('.', ',')} s`;
/** «Respondido con Claude · 2 consultas · 0,04 US$ · Claude 8,1 s + fichas 0,9 s» */
export function etiquetaDeClaude(r) {
    const costo = r.costoUsd < 0.01 ? '<0,01' : r.costoUsd.toFixed(2).replace('.', ',');
    const quien = { respondida: 'Respondido con Claude', rechazada: 'Claude no respondió', cortada: 'Claude, cortado', error: 'Claude, con error' }[r.estado] || 'Claude';
    return `${quien} · ${r.consultas === 1 ? '1 consulta' : `${r.consultas} consultas`} · ${costo} US$ · Claude ${seg(r.msClaude)} + fichas ${seg(r.msFichas)}`
        + (r.effort ? ` · effort ${r.effort}` : '');
}
