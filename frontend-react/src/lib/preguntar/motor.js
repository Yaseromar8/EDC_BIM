// PREGUNTAR · EL MOTOR (11-dic-2026, docs/visor/93). De la frase a la respuesta y a lo que hay que hacer en el visor, sin
// React ni visor: lo usan el panel y los bancos, para que lo probado sea lo que corre. Salió de PreguntarPanel.jsx.
//
// `m`, el modelo y lo que hace falta de fuera:
//   filas, ctx, vocab            el frente (responder.js, entender.js)
//   fuente                       { lectura, memoria, filas }: lo que hay en el visor y lo que se acaba de responder
//   ultimo                       el intento de la última respuesta con elementos («aíslalas», «¿y en el nivel 2?»)
//   op(intento)                  { cajaDe, catalogoDe }: geometría y columnas, solo si hacen falta
//   leerColumnas(cols, filtro)   baja columnas → { faltan: [{ nombre }], motivo }; null: ya están todas
//   aprendida                    { ficha, pasos?, como? } de esta frase, si la hay
//   ignorar, ajustar             lo que el usuario corrigió

import { continuar, entender, intentoDeClaves, pideEscribir, SOLO_DEL_VISOR, variosColores } from './entender.js';
import { ACCIONES_DEL_VISOR, fichaDeIntento, validarFicha } from './ficha.js';
import { ejecutarPasos, NOTAS_DE_HECHO } from './herramienta.js';
import { accionesDe } from './manos.js';
import { describirVista, elementosDe, resolverReferencias } from './pantalla.js';
import { columnasQuePide, filtroBase, responder, responderSeleccion } from './responder.js';
import { inventoryRowKey } from '../inventoryIdentity.js';

const nombreCorto = k => String(k).split('::').pop();
const plural = (n, uno, varios) => `${n.toLocaleString('es-PE')} ${n === 1 ? uno : varios}`;
const PEDIDO_POR_NADA = { tipo: 'pide', texto: '¿Sobre qué? No hay una pregunta anterior en esta conversación: escribe la pregunta entera («las puertas del segundo nivel»).' };

/** «Borra», «mueve»…: se dice que no, sin contar nada y sin gastar en Claude. */
export const respuestaSoloLee = verbo => ({ tipo: 'noPuedo', soloLee: true,
    texto: `Preguntar solo lee: no puede cambiar el modelo («${verbo}»). No hice nada. Para verlos, pide «aísla…», «oculta…», «selecciona…» o «pinta…»; para cambiarlos, en Revit.` });

const TOPE = claves => (claves.length <= 3 ? claves.map(nombreCorto).join(', ') : `${claves.length} columnas`);
export function avisoDeFaltan(claves, { faltan, motivo }) {
    const lista = faltan.slice(0, 4).map(x => x.nombre).join(', ') + (faltan.length > 4 ? ` y ${faltan.length - 4} más` : '');
    return { tipo: 'aviso', reintentar: true,
        texto: `No terminé de leer ${TOPE(claves)} en ${faltan.length === 1 ? 'un modelo' : `${faltan.length} modelos`}: ${lista} (${motivo}). `
            + `Sin ${faltan.length === 1 ? 'ese modelo' : 'esos modelos'} la cifra estaría incompleta, así que no la doy.` };
}

/** Lee las columnas de un intento. → null, o la respuesta «no terminé de leer». */
async function leerLoQuePide(intento, m, { categorias = true } = {}) {
    if (!m.leerColumnas) return null;
    const leer = async (cols, filtro) => {
        if (!cols.length) return null;
        const l = await m.leerColumnas(cols, filtro);
        return l?.faltan?.length ? avisoDeFaltan(cols, l) : null;
    };
    // Categoría y niveles, en TODOS los modelos: sin ellos no se sabe qué filas cumplen.
    const falta = categorias ? await leer(m.ctx.columnasNecesarias, null) : null;
    if (falta) return falta;
    const cols = columnasQuePide(intento, m.ctx);
    if (intento.accion === 'seleccionado') {
        const deSel = new Set(m.fuente?.lectura?.seleccion?.claves || []);
        return deSel.size ? leer(cols, f => deSel.has(inventoryRowKey(f))) : null;
    }
    // «Del mismo tipo que este»: el tipo, en todos los modelos que puedan tenerlo.
    return leer(cols, filtroBase(intento, m.ctx));
}

/**
 * Una frase, con la gramática. → { intento, respuesta, acciones, ficha, limpio, deAprendida?, notas? }
 *   respuesta  lo que se enseña (tipo: cifra, aviso, duda, pide, noPuedo)
 *   acciones   lo que hay que hacer en el visor, en orden (manos.js → aplicar)
 */
export async function responderConGramatica(frase, m) {
    const escribe = pideEscribir(frase);
    if (escribe) return { intento: null, respuesta: respuestaSoloLee(escribe), acciones: [], limpio: false };
    const { ctx, vocab, filas, fuente } = m;
    let intento = null, aprendidaQueNoVale = null;
    if (m.aprendida?.pasos?.length) {
        const r = await responderConPasos(frase, m.aprendida.pasos, m);
        if (r.ok) return { intento: null, respuesta: r.respuesta, acciones: r.acciones, limpio: true, deAprendida: m.aprendida };
        aprendidaQueNoVale = r.motivos;
    } else if (m.aprendida) {
        const va = validarFicha(m.aprendida.ficha, { ctx, vocab });
        if (va.ok) intento = { ...va.intento, frase }; else aprendidaQueNoVale = va.motivos;
    }
    const deAprendida = intento ? m.aprendida : null;
    if (!intento && !m.ajustar) {
        const varios = variosColores(frase);
        if (varios) { const r = await pintarVarios(frase, varios, m); if (r) return { ...r, aprendidaQueNoVale }; }
    }
    if (!intento) intento = entender(frase, vocab, { ignorar: m.ignorar || [] });

    // Seguir: la pregunta anterior, o lo que se acaba de responder o hay a la vista («selecciónalas» tras una de Claude).
    let sinAnterior = false;
    if (intento.seguimiento) {
        let previo = m.ultimo || null;
        if (!previo && intento.seguimiento === 'fuerte' && !intento.dudas.length) {
            const x = elementosDe('@esos', fuente);
            if (x.claves) previo = intentoDeClaves(x.claves, x.origen);
        }
        if (previo) intento = continuar(previo, intento); else sinAnterior = intento.seguimiento === 'fuerte' && !intento.dudas.length;
    }
    m.ajustar?.(intento);
    const limpio = !intento.dudas.length && intento.accion !== 'noPuedo' && !intento.ausentes.length && !sinAnterior;
    const fin = (respuesta, mas = {}) => ({ intento, respuesta, acciones: [], limpio, ficha: null, deAprendida, aprendidaQueNoVale, ...mas });
    if (sinAnterior) return fin(PEDIDO_POR_NADA);
    if (!limpio) return fin(responder(intento, filas, ctx, {}));

    // Lo que hay en pantalla ahora («estos», «lo aislado», «del mismo tipo»).
    const ficha = ['seleccionado', 'planta', 'queVeo'].includes(intento.accion) ? null : fichaDeIntento(intento);   // con la referencia, no con los elementos
    const validada = ficha ? validarFicha(ficha, { ctx, vocab }) : null;
    if (validada && !validada.ok) return fin({ tipo: 'aviso', texto: `No pude armar la consulta: ${validada.motivos.join(' ')}` });
    const deNivel = (intento.filtros || []).some(f => f.de) && await leerLoQuePide({ ...intento, filtros: [], accion: 'contar' }, m);
    if (deNivel) return fin(deNivel);
    const falta = resolverReferencias(intento, fuente, { ctx, vocab });
    if (falta) return fin(falta);

    if (intento.accion === 'queVeo') return fin((await leerLoQuePide(intento, m)) || describirVista(fuente, ctx));
    if (intento.accion === 'planta') return fin({ tipo: 'aviso', texto: 'Vista en planta.' }, { planta: true });
    if (ACCIONES_DEL_VISOR.includes(intento.accion)) {
        const incompleta = intento.accion === 'corte' ? await leerLoQuePide(intento, m) : null;
        return incompleta ? fin(incompleta) : fin({ tipo: 'aviso', texto: '' }, { acciones: accionesDe(intento, null, { frase }), ficha });
    }
    const incompleta = await leerLoQuePide(intento, m);
    if (incompleta) return fin(incompleta);
    if (intento.accion === 'seleccionado') {
        const s = fuente?.lectura?.seleccion, set = new Set(s?.claves || []);
        return fin(!set.size && s?.enVisor
            ? { tipo: 'aviso', texto: `Hay ${plural(s.enVisor, 'elemento seleccionado', 'elementos seleccionados')} en el visor, pero ninguno tiene fila en el inventario de este frente (suelen ser piezas internas o de otro frente).` }
            : responderSeleccion(filas.filter(f => set.has(inventoryRowKey(f))), ctx));
    }
    const respuesta = responder(intento, filas, ctx, m.op?.(intento) || {});
    if (respuesta.tipo !== 'cifra') return fin(respuesta);
    respuesta.ficha = ficha;
    sinNotasDeHecho(respuesta);
    return fin(respuesta, { ficha, acciones: accionesDe(intento, respuesta, { frase }), planta: !!intento.tambien?.includes('planta'), elementos: respuesta.claves || [] });
}

/** «Aislados en el visor» lo dice el visor, después de hacerlo. */
function sinNotasDeHecho(r) {
    if (!r.notas) return;
    r.notas = r.notas.filter(n => !NOTAS_DE_HECHO.includes(n));
    if (r.cabeza) r.texto = [r.cabeza, ...r.notas].join(' ');
}

/** «Pinta de rojo las columnas repetidas y de amarillo las vigas sin partida»: un grupo por color, una sola leyenda. */
async function pintarVarios(frase, frases, m) {
    const partes = [];
    for (const f of frases) {
        const i = entender(f, m.vocab, { ignorar: m.ignorar || [] });
        if (i.dudas.length || i.ausentes.length || !i.color || i.seguimiento || i.accion === 'noPuedo') return null;   // que decida el camino normal
        partes.push(i);
    }
    const grupos = [], filasT = [], fichas = [], notas = new Set();
    for (const i of partes) {
        const ficha = fichaDeIntento(i), va = validarFicha(ficha, { ctx: m.ctx, vocab: m.vocab });
        if (!va.ok) return null;
        const falta = (await leerLoQuePide(i, m)) || resolverReferencias(i, m.fuente, m);
        if (falta) return { intento: i, respuesta: falta, acciones: [], limpio: true };
        const r = responder(i, m.filas, m.ctx, m.op?.(i) || {});
        if (r.tipo !== 'cifra') return { intento: i, respuesta: r, acciones: [], limpio: true };
        const g = r.pintar?.[0] || { hex: i.color.hex, nombre: i.color.nombre, etiqueta: '', claves: r.claves || [] };
        grupos.push(g); fichas.push(ficha);
        filasT.push({ celdas: [i.color.nombre[0].toUpperCase() + i.color.nombre.slice(1), g.etiqueta, g.claves.length.toLocaleString('es-PE')], claves: g.claves });
        for (const n of r.notas || []) if (!NOTAS_DE_HECHO.includes(n)) notas.add(n);
    }
    const claves = [...new Set(grupos.flatMap(g => g.claves))];
    const cabeza = `${plural(claves.length, 'elemento', 'elementos')} en ${grupos.length} colores.`;
    const respuesta = { tipo: 'cifra', cabeza, notas: [...notas], texto: [cabeza, ...notas].join(' '), entendi: partes.map((p, i) => `pintar de ${p.color.nombre}: ${grupos[i].etiqueta}`).join(' · '),
        claves, aislar: false, fichas, pintar: grupos, tabla: { columnas: ['Color', 'Qué', 'Elementos'], filas: filasT, colores: grupos.map(g => g.hex) } };
    return { intento: intentoDeClaves(claves, 'lo pintado', frase), respuesta, limpio: true, ficha: null, elementos: claves,
        acciones: claves.length ? [{ que: 'pintar', grupos: grupos.filter(g => g.claves.length) }] : [] };
}

/**
 * Una frase aprendida de Claude: se ejecutan sus fichas, sin Claude. La cifra se calcula de nuevo con el modelo de hoy.
 * → { ok, respuesta, acciones } o { ok: false, motivos }
 */
export async function responderConPasos(frase, pasos, m) {
    const incompleta = await leerPasos(pasos, m);
    if (incompleta) return { ok: true, respuesta: incompleta, acciones: [] };
    const e = ejecutarPasos(pasos, { filas: m.filas, ctx: m.ctx, vocab: m.vocab, op: m.op?.(null) || {}, fuente: m.fuente, frase, sinTope: true });
    const malos = e.pasos.filter(p => !p.ok);
    if (malos.length) return { ok: false, motivos: malos.flatMap(p => p.motivos) };
    const conCifra = e.internos.filter(p => p.ok);
    const ultimo = [...e.internos].reverse().find(p => p.respuesta?.claves?.length);
    const claves = ultimo?.respuesta.claves || [];
    return { ok: true, acciones: accionesDeEjecuciones([e]), respuesta: { tipo: 'cifra', aprendidaDeClaude: true, texto: conCifra.map(p => p.cifra).join(' '), claves, aislar: false,
        resultados: conCifra.map(p => ({ nombre: p.nombre, cifra: p.cifra, notas: p.notas || [], entendi: p.entendi, tabla: p.respuesta?.tabla || null, claves: p.respuesta?.claves || [] })),
        entendi: conCifra.map(p => `[${p.nombre}] ${p.entendi}`).join(' · ') } };
}

/** Las columnas que piden unos pasos, y de qué filas (sin el filtro de pasos anteriores). */
export function lecturasDe(pasos, { ctx, vocab }) {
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
async function leerPasos(pasos, m) {
    if (!m.leerColumnas) return null;
    for (const { columnas, soloFilas } of [{ columnas: m.ctx.columnasNecesarias, soloFilas: null }, ...lecturasDe(pasos, m)]) {
        if (!columnas.length) continue;
        const l = await m.leerColumnas(columnas, soloFilas);
        if (l?.faltan?.length) return avisoDeFaltan(columnas, l);
    }
    return null;
}

/**
 * Las acciones de todas las consultas de una pregunta, en orden. Un paso repetido en otra vuelta sustituye al anterior
 * (Claude lo corrigió). De aislar y ocultar lo mismo dos veces, una.
 */
export function accionesDeEjecuciones(ejecuciones) {
    const porPaso = new Map();
    for (const e of ejecuciones) for (const [nombre, l] of e.acciones) { porPaso.delete(nombre); porPaso.set(nombre, l); }
    const vistas = new Set();
    return [...porPaso.values()].flat().filter(a => {
        if (a.que === 'pintar') return true;
        const k = `${a.que}|${a.claves ? `${a.claves.length}|${a.claves[0]}|${a.claves[a.claves.length - 1]}` : (a.nombres || []).join('|')}`;
        return !vistas.has(k) && vistas.add(k);
    });
}

/** ¿La respuesta deja elementos a los que decir «ellas»? Entonces es el `ultimo` de la siguiente pregunta. */
export function siguienteUltimo(resultado, anterior) {
    const { intento, respuesta } = resultado;
    if (respuesta?.tipo !== 'cifra' || respuesta.deLaVista) return anterior;
    if (intento && !SOLO_DEL_VISOR.includes(intento.accion) && intento.accion !== 'seleccionado') return intento;
    return respuesta.claves?.length ? intentoDeClaves(respuesta.claves, intento?.accion === 'seleccionado' ? 'lo seleccionado' : 'la respuesta anterior') : anterior;
}
