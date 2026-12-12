// PREGUNTAR CON CLAUDE (11-dic-2026, docs/visor/92, migración 56). El bucle del lado del visor.
//
// Claude no ve las filas ni calcula: el backend le pasa la frase y el resumen del frente, Claude pide FICHAS, y este
// módulo las ejecuta AQUÍ con ejecutarPasos / buscarColumnas (el mismo código que la caja de Preguntar y la Planilla).
// Lo que vuelve al backend es el resumen de cada paso (cifra, notas, tabla recortada), nunca la lista de elementos.
// Con eso Claude escribe la respuesta. Al final, el panel hace en el visor TODO lo que pidieron los pasos, en orden.
// Con la pregunta van también LA PANTALLA y las últimas preguntas (pantalla.js); y antes de enseñar la respuesta, cada
// cifra y cada «no hay» se comprueban (comprobar.js): lo que no cuadra vuelve a Claude una vez (docs/visor/93).
//
// Sin React ni red: `pedir(metodo, ruta, cuerpo)` → { ok, status, json } y `leerColumnas(columnas, soloFilas)` →
// { faltan, motivo } los pone el panel. El tiempo de Claude (lo mide el backend) y el de las fichas (lo mide este
// módulo, con la lectura de columnas incluida) se dan POR SEPARADO.

import { buscarColumnas, ejecutarPasos, HERRAMIENTAS, resumenDelVocabulario } from './herramienta.js';
import { comprobar, valoresConocidos } from './comprobar.js';
import { numerosIguales } from './formato.js';
import { accionesDeEjecuciones, lecturasDe } from './motor.js';
import { situacionParaClaude } from './pantalla.js';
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
export async function ejecutarPedido(pedido, frente, { previos = null, frase = '' } = {}) {
    const { filas, ctx, vocab, op, leerColumnas, fuente } = frente;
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
    const ej = ejecutarPasos(pasos, { filas, ctx, vocab, op, previos, fuente, frase });
    const resumen = { ok: ej.ok, pasos: ej.pasos };
    return {
        resultado: { tool_use_id: pedido.id, contenido: contenidoDe(resumen), ...(ej.pasos.some(p => p.ok) ? {} : { error: true }) },
        paso: { herramienta: 'consultar_modelo', entrada: { pasos }, pasos: ej.pasos },
        ejecucion: ej,
    };
}

const citados = texto => new Set([...String(texto).matchAll(/\[([a-z0-9_]+(?:\s*,\s*[a-z0-9_]+)*)\]/g)].flatMap(m => m[1].split(/\s*,\s*/)));

/**
 * Las fichas que hay que guardar para responder esto sin Claude (Aprender, docs/visor/93 §4): los pasos que el texto
 * cita y los que hacen algo en el visor, con los que usan por dentro. Sin citas, todos los que fueron bien.
 * → [{ nombre, ficha | calculo }]
 */
export function pasosParaAprender(texto, pasos, conAcciones = new Set()) {
    const bien = new Map();
    for (const p of pasos) for (const x of p.pasos || []) {
        if (!x.ok) continue;
        const pedido = (p.entrada?.pasos || []).find(y => y?.nombre === x.nombre);
        if (pedido) { bien.delete(x.nombre); bien.set(x.nombre, { nombre: x.nombre, ...(pedido.calculo ? { calculo: pedido.calculo } : { ficha: pedido.ficha }) }); }
    }
    const cita = citados(texto);
    let quiere = [...bien.keys()].filter(n => cita.has(n) || conAcciones.has(n));
    if (!quiere.length) quiere = [...bien.keys()];
    const usa = p => (p.calculo ? p.calculo.de.map(o => (typeof o === 'string' ? o : o.paso)) : (p.ficha?.filtros || []).filter(f => f?.tipo === 'elementos' && f.de && !String(f.de).startsWith('@')).map(f => f.de));
    const todos = new Set();
    const meter = n => { if (todos.has(n) || !bien.has(n)) return; for (const d of usa(bien.get(n))) meter(d); todos.add(n); };
    quiere.forEach(meter);
    return [...todos].map(n => bien.get(n));
}

/**
 * Una pregunta entera. `frente`: { filas, ctx, vocab, op, leerColumnas, fuente }. `alAvanzar(texto)`: el estado.
 * → { tipo: 'claude', estado, motivo, texto, marcas, corregida, costoUsd, msClaude, msFichas, msTotal, consultas, modelo,
 *     effort, tokens, pasos, acciones, elementos, paraAprender }  o  { tipo: 'aviso', texto } si el servidor no deja.
 *   marcas     lo que no tiene respaldo en ninguna consulta (comprobar.js), para enseñarlo marcado
 *   acciones   lo que hay que hacer en el visor, en orden (manos.js → aplicar)
 *   elementos  a qué se refiere «ellas» después: lo último que se toca en el visor o el último paso citado
 */
export async function preguntarAClaude({ pedir, scope, frase, frente, sinLeer = [], alAvanzar = null, reloj = () => performance.now() }) {
    const t0 = reloj();
    const resumen = resumenDelVocabulario(frente.vocab, frente.ctx, frente.filas).texto;
    const situacion = frente.fuente ? situacionParaClaude(frente.fuente, frente.ctx, { sinLeer }) : '';
    const contexto = { vocabulario: resumen, herramientas: HERRAMIENTAS, ...(situacion ? { situacion } : {}) };
    const pasos = [], ejecuciones = [], internos = [];
    const previos = { claves: new Map(), valores: new Map() };
    let msFichas = 0;
    /** Ejecuta lo que pida Claude hasta que responda (o se corte). */
    const seguir = async primera => {
        let r = primera;
        while (r.ok && r.json?.estado === 'en_curso' && r.json.pedidos?.length) {
            const vuelta = r.json.consultas;
            alAvanzar?.(`Claude pidió ${r.json.pedidos.length === 1 ? 'una consulta' : `${r.json.pedidos.length} consultas`} (vuelta ${vuelta}); calculando…`);
            const t = reloj();
            const resultados = [];
            for (const pedido of r.json.pedidos) {
                const e = await ejecutarPedido(pedido, frente, { previos, frase });
                resultados.push(e.resultado);
                pasos.push({ vuelta, ...e.paso });
                if (!e.ejecucion) continue;
                ejecuciones.push(e.ejecucion);
                internos.push(...e.ejecucion.internos);
                for (const [k, v] of e.ejecucion.claves) previos.claves.set(k, v);
                for (const [k, v] of e.ejecucion.valores) previos.valores.set(k, v);
            }
            const ms = Math.round(reloj() - t);
            msFichas += ms;
            alAvanzar?.(`Claude está escribiendo (vuelta ${vuelta + 1})…`);
            r = await intentar(pedir, 'POST', RUTA_CLAUDE, { project: scope, accion: 'seguir', id: r.json.id, resultados, ms_fichas: ms });
        }
        return r;
    };
    const otros = () => [situacion, resumen, ...pasos.filter(p => p.herramienta === 'buscar_columnas').map(p => p.resumen)];
    const revisar = texto => comprobar(texto, { pasos: internos, pregunta: frase, vocab: frente.vocab, ctx: frente.ctx, lectura: frente.fuente?.lectura || null, otros: otros() });

    alAvanzar?.('Preguntando a Claude…');
    let r = await seguir(await intentar(pedir, 'POST', RUTA_CLAUDE, { project: scope, accion: 'empezar', frase, contexto }));
    if (!r.ok || !r.json) return { tipo: 'aviso', texto: r.json?.error || 'No se pudo preguntar a Claude.', code: r.json?.code || null, pasos };
    let marcas = [], corregida = false;
    if (r.json.estado === 'respondida') {
        marcas = revisar(r.json.texto || '').marcas;
        if (marcas.length) {
            alAvanzar?.('Comprobando las cifras de Claude…');
            const antes = r;
            const c = await seguir(await intentar(pedir, 'POST', RUTA_CLAUDE, { project: scope, accion: 'corregir', id: r.json.id, problemas: marcas.map(m => m.motivo).slice(0, 12) }));
            // Un servidor anterior no sabe corregir, o no quedaba presupuesto: se queda lo primero, marcado.
            if (c.ok && c.json?.estado === 'respondida' && c.json.texto) {
                const m2 = revisar(c.json.texto).marcas;
                if (m2.length <= marcas.length) { r = c; marcas = m2; corregida = true; } else r = { ...c, json: { ...c.json, texto: antes.json.texto } };
            } else if (c.ok && c.json?.costo_usd) r = { ok: true, json: { ...antes.json, costo_usd: c.json.costo_usd, ms_claude: c.json.ms_claude, vueltas: c.json.vueltas, consultas: c.json.consultas } };
        }
    }
    const j = r.json, bien = j.estado === 'respondida';
    // Los números, con el formato del visor; las marcas van por su sitio en el texto, así que se buscan otra vez.
    const texto = bien ? numerosIguales(j.texto || '', valoresConocidos({ pasos: internos, otros: otros(), pregunta: frase })) : j.texto || '';
    if (marcas.length && texto !== j.texto) marcas = revisar(texto).marcas;
    const acciones = bien ? accionesDeEjecuciones(ejecuciones) : [];
    const conAcciones = new Set(ejecuciones.flatMap(e => [...e.acciones.keys()]));
    const ultimaCitada = [...citados(texto)].reverse().map(n => previos.claves.get(n)).find(k => k?.length);
    return {
        tipo: 'claude', estado: j.estado, motivo: j.motivo || null, texto, marcas, corregida, costoUsd: j.costo_usd || 0,
        msClaude: j.ms_claude || 0, msFichas, msTotal: Math.round(reloj() - t0), consultas: j.consultas || 0, vueltas: j.vueltas || 0,
        modelo: j.modelo, effort: j.effort, tokens: j.tokens || {}, id: j.id, pasos, acciones,
        elementos: bien ? ([...acciones].reverse().find(a => a.claves?.length)?.claves || ultimaCitada || []) : [],
        paraAprender: bien && !marcas.length ? pasosParaAprender(texto, pasos, conAcciones) : [],
    };
}

const seg = ms => `${(ms / 1000).toFixed(1)} s`;
/** «Respondido con Claude · 2 consultas · 0.04 US$ · Claude 8.1 s + fichas 0.9 s» */
export function etiquetaDeClaude(r) {
    const costo = r.costoUsd < 0.01 ? '< 0.01' : r.costoUsd.toFixed(2);
    const quien = { respondida: 'Respondido con Claude', rechazada: 'Claude no respondió', cortada: 'Claude, cortado', error: 'Claude, con error' }[r.estado] || 'Claude';
    return `${quien} · ${r.consultas === 1 ? '1 consulta' : `${r.consultas} consultas`} · ${costo} US$ · Claude ${seg(r.msClaude)} + fichas ${seg(r.msFichas)}`
        + (r.effort ? ` · effort ${r.effort}` : '');
}
