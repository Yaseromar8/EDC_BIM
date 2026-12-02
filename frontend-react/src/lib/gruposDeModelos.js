// EL PANEL DE MODELOS AGRUPADO POR ESPECIALIDAD (2-dic-2026, docs/visor/84).
//
// Pedido del dueño: el hospital de Sechura son 58 RVT; en una lista plana «se llenaría». Los nombres siguen la
// nomenclatura ISO 19650 de la obra, Proyecto-Originador-Volumen-Nivel-Tipo-ESPECIALIDAD-Número:
//     100017-CNSG001-131-ZZ-MD-ST-100010.rvt                → ST
//     500125-CSSP001-780-XX-DR-HD-011264@011268-ENCOFRADOS.rvt → HD
// La especialidad es el SEXTO campo cuando son 2–3 letras. Lo que no la sigue (un DWG, otra nomenclatura) va a «Otros»:
// nunca se adivina por palabras sueltas del nombre.
//
// Se agrupa a partir de dos modelos (pedido del dueño, 2-dic-2026: «a partir de dos»), también si todos son de UNA
// especialidad: diez RVT de estructuras son un grupo «ST · Estructuras (10)» plegable. Solo si todo cae en «Otros»
// (nombres sin la nomenclatura de la obra) se queda la lista de siempre. Sin React ni visor:
// pruebas/gruposDeModelos.prueba.mjs.

export const MIN_PARA_AGRUPAR = 2;
export const OTROS = 'OTROS';

// Nombres tal como los rotula la obra en ACC (carpetas 01.01_TP … 01.07_VT, columna «Descripción»). Los códigos que
// no están aquí se muestran tal cual, sin inventarles un nombre.
const NOMBRES = {
    TP: 'Topografía',
    AR: 'Arquitectura',
    LS: 'Paisajismo',
    ST: 'Estructuras',
    ME: 'Mecánicas',
    EE: 'Eléctricas',
    VT: 'Transporte vertical',
};
// Orden de las carpetas de la obra; lo demás, alfabético; «Otros», al final.
const ORDEN = ['TP', 'AR', 'LS', 'ST', 'ME', 'EE', 'VT', 'PL', 'FS', 'MG', 'SC'];

const sinExtension = n => String(n || '').trim().replace(/\.[a-z0-9]+$/i, '').replace(/\.shared$/i, '');

/** El código de especialidad del nombre de un archivo («ST»), o OTROS. */
export function especialidadDe(nombre) {
    const campos = sinExtension(nombre).split('-').map(c => c.trim());
    if (campos.length < 7) return OTROS;
    const codigo = campos[5].toUpperCase();
    return /^[A-Z]{2,3}$/.test(codigo) ? codigo : OTROS;
}

/** «ST · Estructuras», «PL» u «Otros». */
export function rotuloDe(codigo) {
    if (codigo === OTROS) return 'Otros';
    return NOMBRES[codigo] ? `${codigo} · ${NOMBRES[codigo]}` : codigo;
}

const nombreDeModelo = m => m?.name || m?.label || '';

/** [{codigo, rotulo, modelos}] en el orden de la obra, conservando el orden de los modelos dentro de cada grupo. */
export function agruparModelos(modelos, nombreDe = nombreDeModelo) {
    const grupos = new Map();
    for (const m of modelos || []) {
        const codigo = especialidadDe(nombreDe(m));
        if (!grupos.has(codigo)) grupos.set(codigo, []);
        grupos.get(codigo).push(m);
    }
    const peso = c => (c === OTROS ? 2 : ORDEN.includes(c) ? 0 : 1);
    return [...grupos.entries()]
        .sort(([a], [b]) => peso(a) - peso(b) || (peso(a) === 0 ? ORDEN.indexOf(a) - ORDEN.indexOf(b) : a.localeCompare(b)))
        .map(([codigo, lista]) => ({ codigo, rotulo: rotuloDe(codigo), modelos: lista }));
}

/** ¿Merece la pena agrupar? Desde dos modelos, salvo que todos sean «Otros». */
export function debeAgrupar(grupos, total) {
    const g = grupos || [];
    return total >= MIN_PARA_AGRUPAR && g.length >= 1 && !(g.length === 1 && g[0].codigo === OTROS);
}

/**
 * El nombre partido para recortarlo POR EL MEDIO (estilo Tandem, 2-dic-2026): `inicio` puede acortarse con «…», `final`
 * se ve siempre. Con la nomenclatura de la obra el final es lo que distingue un modelo de otro («ST-100010»); si no,
 * los últimos 12 caracteres.
 */
export function partesDelNombre(nombre) {
    const limpio = sinExtension(nombre);
    const campos = limpio.split('-');
    if (campos.length >= 7 && /^[A-Z]{2,3}$/i.test(campos[5].trim())) {
        return { inicio: campos.slice(0, 5).join('-') + '-', final: campos.slice(5).join('-') };
    }
    if (limpio.length <= 16) return { inicio: '', final: limpio };
    return { inicio: limpio.slice(0, -12), final: limpio.slice(-12) };
}

const normal = t => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** Los modelos cuyo nombre o rótulo contiene el texto (sin tildes ni mayúsculas). Texto vacío: todos. */
export function filtrarModelos(modelos, texto) {
    const t = normal(texto).trim();
    if (!t) return modelos || [];
    return (modelos || []).filter(m => normal(`${m?.label || ''} ${m?.name || ''}`).includes(t));
}

const PREFIJO_ABIERTOS = 'alephia.gruposAbiertos.';

/** Los grupos que esta persona dejó abiertos en este frente (por defecto, todos cerrados). */
export function leerAbiertos(frente, almacen = globalThis.localStorage) {
    try {
        const v = JSON.parse(almacen?.getItem(PREFIJO_ABIERTOS + (frente || '')) || '[]');
        return new Set(Array.isArray(v) ? v.map(String) : []);
    } catch { return new Set(); }
}

export function guardarAbiertos(frente, abiertos, almacen = globalThis.localStorage) {
    try { almacen?.setItem(PREFIJO_ABIERTOS + (frente || ''), JSON.stringify([...abiertos])); }
    catch { /* sin almacenamiento: se vuelven a abrir la próxima vez */ }
}
