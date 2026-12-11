// PREGUNTAR · la HERRAMIENTA para un modelo de lenguaje (10-dic-2026, docs/visor/91 §5, Parte 4). Aquí no se llama a
// ninguna API ni hay ninguna clave: la usa conClaude.js (docs/visor/92), que habla con el backend. El único trabajo de
// Claude es traducir la pregunta a fichas y encadenarlas; TODA cifra la da esta herramienta, con el mismo código que la
// caja de Preguntar y la Planilla.
//
// · ejecutarPasos: una ficha o varias encadenadas. Cada paso tiene un NOMBRE; un paso usa el resultado de otro con el
//   filtro { tipo: 'elementos', de: '<nombre>' }. Devuelve un RESUMEN (cifra, notas, tabla recortada, cuántos
//   elementos): nunca la lista de elementos, que en el hospital son cientos de miles de claves.
// · resumenDelVocabulario: lo que el modelo necesita saber del frente (categorías, niveles, disciplinas, los GRUPOS de
//   columnas), en orden fijo y con su huella, para que el texto sea idéntico entre preguntas (caché de prompt) y cambie
//   solo si cambia el frente. Las columnas NO van una a una: el hospital tiene 4.236 (121.000 caracteres, medido el
//   10-dic-2026); se buscan con buscarColumnas.
// · buscarColumnas: las claves «Grupo::Nombre» del frente que casan con un texto («marca», «diámetro»).
// · HERRAMIENTAS: las dos definiciones (consultar_modelo, buscar_columnas) que se le darían al modelo.
// Solo lectura: una ficha no tiene forma de escribir datos; «ver» y «pintar» son del visor del usuario, y los aplica
// el panel con el último paso, no la herramienta.

import { validarFicha, ACCIONES, CAMPOS_DE_FILTRO, GRUPOS, REVISIONES, VIRTUALES } from './ficha.js';
import { responder } from './responder.js';
import { COLUMNAS_COMUNES, COLORES } from './sinonimos.js';
import { normalizar } from './texto.js';

export const MAX_PASOS = 6;
export const MAX_FILAS_DE_TABLA = 25;
const NOMBRE = /^[a-z][a-z0-9_]{0,39}$/;

/** FNV-1a de 32 bits: una huella corta y estable de un texto (no es criptográfica: solo dice «cambió o no»). */
export function huellaDeTexto(t) {
    let h = 0x811c9dc5;
    for (let i = 0; i < t.length; i++) { h ^= t.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
    return h.toString(16).padStart(8, '0');
}

/**
 * Ejecuta los pasos en orden. `frente`: { filas, ctx, vocab, op } (op: cajaDe, catalogoDe, como en responder).
 * @param {{nombre:string, ficha:object}[]} pasos
 * @returns {{ ok:boolean, pasos: object[], claves: Map<string,string[]>, pinturas: Map<string,object> }}
 *   `claves` y `pinturas` son para el panel (aislar, pintar), no para el modelo
 */
export function ejecutarPasos(pasos, { filas, ctx, vocab, op = {} }) {
    const claves = new Map(), pinturas = new Map();
    const resultados = [];
    if (!Array.isArray(pasos) || !pasos.length) return { ok: false, pasos: [{ ok: false, motivos: ['«pasos» tiene que ser una lista con al menos un paso.'] }], claves, pinturas };
    if (pasos.length > MAX_PASOS) return { ok: false, pasos: [{ ok: false, motivos: [`Como mucho ${MAX_PASOS} pasos por pregunta.`] }], claves, pinturas };
    const nombres = new Set();
    for (const [n, paso] of pasos.entries()) {
        const nombre = paso?.nombre;
        const fuera = (...motivos) => resultados.push({ nombre: nombre ?? `paso_${n + 1}`, ok: false, motivos });
        if (typeof nombre !== 'string' || !NOMBRE.test(nombre)) { fuera(`El nombre del paso ${n + 1} tiene que ser minúsculas, cifras y «_» (p. ej. «muros_n2»).`); continue; }
        if (nombres.has(nombre)) { fuera(`El nombre «${nombre}» está repetido.`); continue; }
        nombres.add(nombre);
        // { tipo:'elementos', de:'otro' } → las claves del paso «otro» (que tiene que haber ido bien y estar ANTES).
        let ficha = paso.ficha;
        const faltan = [];
        if (ficha && Array.isArray(ficha.filtros)) {
            ficha = { ...ficha, filtros: ficha.filtros.map(f => {
                if (!f || f.tipo !== 'elementos' || f.de === undefined) return f;
                const { de, ...resto } = f;
                if (!claves.has(de)) { faltan.push(de); return f; }
                return { ...resto, claves: claves.get(de), origen: de };
            }) };
        }
        if (faltan.length) {
            fuera(...faltan.map(d => (resultados.some(r => r.nombre === d) ? `Usa el paso «${d}», que no dio resultado.` : `Usa «${d}», que no es un paso anterior.`)));
            continue;
        }
        const v = validarFicha(ficha, { ctx, vocab });
        if (!v.ok) { fuera(...v.motivos); continue; }
        const r = responder({ ...v.intento, frase: nombre }, filas, ctx, op);
        if (r.tipo !== 'cifra') { fuera(r.texto); continue; }
        claves.set(nombre, r.claves || []);
        if (r.pintar) pinturas.set(nombre, r.pintar);
        resultados.push({
            nombre, ok: true, cifra: r.cabeza ?? r.texto, notas: r.notas || [], entendi: r.entendi, elementos: (r.claves || []).length,
            ...(r.tabla ? { tabla: { columnas: r.tabla.columnas, filas: r.tabla.filas.slice(0, MAX_FILAS_DE_TABLA).map(f => f.celdas),
                filasTotales: r.tabla.filas.length } } : {}),
            ...(v.ficha.ver ? { ver: v.ficha.ver } : {}), ...(r.pintar ? { pintar: true } : {}),
        });
    }
    return { ok: resultados.every(r => r.ok), pasos: resultados, claves, pinturas };
}

/**
 * El frente en texto corto y SIEMPRE igual para el mismo frente (orden fijo): lo que el modelo necesita para escribir
 * fichas válidas. `filas` solo se usa para contar cuántos elementos tiene cada categoría.
 */
export function resumenDelVocabulario(vocab, ctx, filas = []) {
    const porCat = new Map();
    if (ctx.claveCategoria) for (const f of filas) { const c = ctx.valorDe(f, ctx.claveCategoria); if (c) porCat.set(c, (porCat.get(c) || 0) + 1); }
    const orden = xs => [...xs].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    const niveles = orden(new Set((vocab.niveles?.nombres || []).map(x => x.nombre)));
    const comunes = orden(COLUMNAS_COMUNES.filter(c => c.claves.some(k => k.startsWith('@') || (ctx.claves || []).includes(k))).map(c => c.nombre));
    const lineas = [
        `FRENTE · ${filas.length} elementos`,
        `CATEGORÍAS (${vocab.categorias.length}): ${orden(vocab.categorias).map(c => (porCat.has(c) ? `${c} [${porCat.get(c)}]` : c)).join(' | ')}`,
        `NIVELES (${niveles.length}): ${niveles.join(' | ')}`,
        `DISCIPLINAS: ${orden(vocab.disciplinas).join(' | ')}`,
        `COLUMNAS POR NOMBRE COMÚN: ${comunes.join(' | ')}`,
        `GRUPOS DE COLUMNAS (${(ctx.claves || []).length} columnas «Grupo::Nombre»; búscalas con buscar_columnas): ${gruposDeColumnas(ctx.claves || [])}`,
        ctx.estandar?.reglas?.length ? `ESTÁNDAR: ${ctx.estandar.reglas.length} reglas` : 'ESTÁNDAR: ninguno',
    ];
    const texto = lineas.join('\n');
    return { texto, huella: huellaDeTexto(texto), caracteres: texto.length };
}

function gruposDeColumnas(claves) {
    const n = new Map();
    for (const k of claves) { const g = k.split('::')[0]; n.set(g, (n.get(g) || 0) + 1); }
    return [...n].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0)).map(([g, c]) => `${g} [${c}]`).join(' | ');
}

export const MAX_COLUMNAS_BUSCADAS = 30;
/**
 * Las columnas del frente que casan con `texto`: todas sus palabras tienen que estar en la clave (sin tildes ni
 * mayúsculas). Primero las que se llaman exactamente así, luego las que empiezan así, luego el resto; en orden fijo.
 * → { total, claves } (como mucho `limite`).
 */
export function buscarColumnas(texto, claves, { limite = MAX_COLUMNAS_BUSCADAS } = {}) {
    const q = normalizar(texto);
    if (!q) return { total: 0, claves: [] };
    const palabras = q.split(' ');
    const puntos = k => {
        const nombre = normalizar(k.split('::').pop()), entera = normalizar(k.replace('::', ' '));
        if (!palabras.every(p => entera.includes(p))) return -1;
        return nombre === q ? 0 : nombre.startsWith(q) ? 1 : 2;
    };
    const casan = claves.map(k => [k, puntos(k)]).filter(([, p]) => p >= 0)
        .sort((a, b) => a[1] - b[1] || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
    return { total: casan.length, claves: casan.slice(0, limite).map(([k]) => k) };
}

// La definición para el modelo: estable (no depende del frente) para que vaya en la parte cacheada del prompt.
const descripcion = [
    'Consulta el modelo BIM cargado en el visor. NUNCA calcules tú una cifra: pídela aquí. Lanza uno o varios pasos;',
    'cada paso es una FICHA con un nombre, y un paso puede usar el resultado de otro anterior con el filtro',
    '{ "tipo": "elementos", "de": "<nombre>" }. Devuelve, por paso, la cifra, sus notas y una tabla recortada.',
    `FICHA v1. accion: ${ACCIONES.join(' | ')}. ver: aislar | ocultar. pintar: { color } | { porGrupo: true }.`,
    `filtros (todos a la vez; cada uno admite negado y, con porcentaje, enTotal): ${Object.entries(CAMPOS_DE_FILTRO).map(([t, c]) => `${t}{${c.join(',')}}`).join(' ')}.`,
    `medida: { medida: volumen|area|longitud|peso } | { columna }. agrupar: ${GRUPOS.join(' | ')} | { columna }. contarGrupos: bool.`,
    'ordenar: { dir: desc|asc, objetivo: grupos|elementos, limite? }. porcentaje: bool. sinRepetidos: bool (cuenta y suma cada elemento de Revit una vez aunque esté en dos modelos).',
    `revision: { tipo: ${REVISIONES.join(' | ')} } («vacio» lleva columna; «estandar» admite cumplen: true).`,
    `columna: una clave «Grupo::Nombre» del frente, un nombre común o una virtual (${VIRTUALES.join(', ')}). Colores: ${COLORES.map(c => c[0]).join(', ')} o #RRGGBB.`,
    'Si un paso no vale, se dice por qué y no hay cifra: corrige la ficha, no inventes el número.',
].join(' ');
export const HERRAMIENTA = {
    name: 'consultar_modelo',
    description: descripcion,
    input_schema: {
        type: 'object',
        properties: {
            pasos: {
                type: 'array', minItems: 1, maxItems: MAX_PASOS,
                items: {
                    type: 'object',
                    properties: { nombre: { type: 'string', description: 'minúsculas, cifras y _ ; p. ej. muros_n2' }, ficha: { type: 'object' } },
                    required: ['nombre', 'ficha'],
                },
            },
        },
        required: ['pasos'],
    },
};

export const HERRAMIENTA_COLUMNAS = {
    name: 'buscar_columnas',
    description: `Busca columnas (parámetros) del frente por su nombre, sin tildes ni mayúsculas: «marca», «diametro», «codigo de partida». Devuelve cuántas casan y hasta ${MAX_COLUMNAS_BUSCADAS} claves «Grupo::Nombre» para usarlas en una ficha. Úsala antes de nombrar una columna que no sea un nombre común.`,
    input_schema: { type: 'object', properties: { texto: { type: 'string' } }, required: ['texto'] },
};
export const HERRAMIENTAS = [HERRAMIENTA, HERRAMIENTA_COLUMNAS];

/** Las claves de elemento de un paso (para aislar en el visor el resultado que el modelo eligió). */
export const clavesDelPaso = (ejecucion, nombre) => ejecucion.claves.get(nombre) || [];
