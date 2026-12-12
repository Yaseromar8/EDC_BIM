// PREGUNTAR · LA CALCULADORA (11-dic-2026, docs/visor/93 §3). Diferencia, porcentaje, razón y suma sobre RESULTADOS de
// fichas. Claude no calcula: pide un paso { nombre, calculo: { op, de: [...] } } y la cuenta se hace aquí, visible en
// «Cómo lo calculé» con sus operandos. No admite números sueltos: solo pasos anteriores.
//
//   de: cada operando es 'paso' (la cifra de ese paso) o { paso, fila?, columna? } (una celda de su tabla: la fila se
//       nombra por su primera celda, «Segundo Nivel»; sin columna, la última que sea un número).
//   diferencia = a − b     porcentaje = a / b × 100     razon = a / b     suma = a + b + …

import { formatearNumero, leerValor } from '../inventoryTabla.js';
import { normalizar } from './texto.js';

export const OPERACIONES = ['diferencia', 'porcentaje', 'razon', 'suma'];
const CAMPOS_DE_CALCULO = ['op', 'de'];
const MAX_OPERANDOS = 12;
const SIGNO = { diferencia: ' − ', suma: ' + ', porcentaje: ' / ', razon: ' / ' };

/** Número escrito por el visor («1,397 elementos», «96.2 %», «5,893.2 m³», «Ningún …») → { valor, unidad } o null. */
export function numeroDelVisor(texto) {
    const t = String(texto ?? '').trim();
    if (/^(ning[uú]n[oa]?|no hay|ninguno)\b/i.test(t)) return { valor: 0, unidad: '' };
    const m = /(-?\d{1,3}(?:,\d{3})+(?:\.\d+)?|-?\d+(?:\.\d+)?)(\s*(%|m³|m²|m3|m2|m|km|kg|t|cm|mm)(?![a-záéíóú]))?/i.exec(t);
    return m ? { valor: Number(m[1].replace(/,/g, '')), unidad: (m[3] || '').replace('m3', 'm³').replace('m2', 'm²') } : null;
}

/** La cifra de una respuesta: { valor, unidad } o null. La suma trae su número entero; el resto, el que se lee arriba. */
export function valorDeRespuesta(r) {
    if (typeof r?.valor === 'number' && Number.isFinite(r.valor)) return { valor: r.valor, unidad: r.unidad || '' };
    if (r?.tipo !== 'cifra') return null;
    const sumas = String(r.cabeza ?? r.texto ?? '').match(/\d[\d,.]*\s*(m³|m²|kg)/g) || [];
    return sumas.length > 1 ? null : numeroDelVisor(r.cabeza ?? r.texto);
}

function celda(tabla, operando) {
    if (!tabla) return { falta: `«${operando.paso}» no tiene tabla.` };
    const q = normalizar(operando.fila);
    // Por su nombre entero o, si es una sola, por cómo empieza («ST» → «ST · Estructuras»).
    const exactas = tabla.filas.filter(f => normalizar(f.celdas[0]) === q);
    const filas = exactas.length ? exactas : tabla.filas.filter(f => normalizar(f.celdas[0]).startsWith(`${q} `));
    if (filas.length !== 1) return { falta: filas.length ? `Hay ${filas.length} filas «${operando.fila}» en «${operando.paso}».` : `No hay ninguna fila «${operando.fila}» en «${operando.paso}». Filas: ${tabla.filas.slice(0, 12).map(f => f.celdas[0]).join(', ')}.` };
    const leida = j => { const v = leerValor(filas[0].celdas[j]); return v.tipo === 'numero' ? v : null; };
    let j = -1;
    if (operando.columna !== undefined) {
        j = tabla.columnas.findIndex(c => normalizar(c) === normalizar(operando.columna));
        if (j < 0) return { falta: `«${operando.paso}» no tiene la columna «${operando.columna}». Columnas: ${tabla.columnas.join(', ')}.` };
    } else for (let k = tabla.columnas.length - 1; k > 0 && j < 0; k--) if (leida(k) || numeroDelVisor(filas[0].celdas[k])) j = k;
    const n = j >= 0 ? numeroDelVisor(filas[0].celdas[j]) : null;
    if (!n) return { falta: `«${operando.fila}» de «${operando.paso}» no tiene un número.` };
    return { ...n, unidad: n.unidad || (/\((m³|m²|m|kg)\)/.exec(tabla.columnas[j])?.[1] ?? '') };
}

/**
 * Hace el cálculo. `resultados`: Map nombre → { valor, unidad, tabla }.
 * → { ok: true, valor, unidad, cifra, entendi, operandos } o { ok: false, motivos }
 */
export function calcularPaso(calculo, resultados) {
    const mal = m => ({ ok: false, motivos: [m] });
    if (!calculo || typeof calculo !== 'object') return mal('Falta «calculo».');
    const raros = Object.keys(calculo).filter(k => !CAMPOS_DE_CALCULO.includes(k));
    if (raros.length) return mal(`«${raros.join('», «')}» no es un campo de «calculo»: ${CAMPOS_DE_CALCULO.join(', ')}.`);
    const { op, de } = calculo;
    if (!OPERACIONES.includes(op)) return mal(`No hay ninguna operación «${op}». Hay: ${OPERACIONES.join(', ')}.`);
    if (!Array.isArray(de) || de.length < 2 || de.length > MAX_OPERANDOS || (op !== 'suma' && de.length !== 2)) return mal(op === 'suma' ? `«suma» lleva de 2 a ${MAX_OPERANDOS} operandos.` : `«${op}» lleva dos operandos.`);
    const operandos = [];
    for (const x of de) {
        const o = typeof x === 'string' ? { paso: x } : x;
        if (!o || typeof o !== 'object' || typeof o.paso !== 'string') return mal('Cada operando es el nombre de un paso, o { paso, fila, columna }. No admite números sueltos.');
        const r = resultados.get(o.paso);
        if (!r) return mal(`Usa «${o.paso}», que no es un paso anterior con cifra.`);
        const v = o.fila !== undefined ? celda(r.tabla, o) : r.valor === null || r.valor === undefined ? { falta: `«${o.paso}» no da una sola cifra: nombra una fila de su tabla.` } : { valor: r.valor, unidad: r.unidad };
        if (v.falta) return mal(v.falta);
        operandos.push({ ...v, nombre: o.fila !== undefined ? `${o.paso} › ${o.fila}` : o.paso });
    }
    const unidades = [...new Set(operandos.map(o => o.unidad || ''))];
    if (op !== 'razon' && unidades.length > 1) return mal(`No se pueden juntar unidades distintas: ${operandos.map(o => `${o.nombre} en ${o.unidad || 'elementos'}`).join(', ')}.`);
    const [a, b] = operandos.map(o => o.valor);
    if (['porcentaje', 'razon'].includes(op) && b === 0) return mal(`No se puede dividir entre «${operandos[1].nombre}»: es 0.`);
    const valor = op === 'suma' ? operandos.reduce((s, o) => s + o.valor, 0) : op === 'diferencia' ? a - b : op === 'porcentaje' ? (100 * a) / b : a / b;
    const unidad = op === 'porcentaje' ? '%' : op === 'razon' ? (unidades.length > 1 ? `${operandos[0].unidad || 'elementos'} por ${operandos[1].unidad || 'elemento'}` : '') : unidades[0];
    const de_ = o => `${formatearNumero(o.valor)}${o.unidad ? ` ${o.unidad}` : ''}`;
    const numero = op === 'porcentaje' ? valor.toLocaleString('es-PE', { maximumFractionDigits: 1 }) : formatearNumero(valor);
    return { ok: true, valor, unidad, operandos, cifra: `${numero}${unidad ? ` ${unidad}` : ''}`,
        entendi: `Calculadora · ${op}: ${operandos.map(o => `${de_(o)} [${o.nombre}]`).join(SIGNO[op])}${op === 'porcentaje' ? ' × 100' : ''} = ${numero}${unidad ? ` ${unidad}` : ''}` };
}
