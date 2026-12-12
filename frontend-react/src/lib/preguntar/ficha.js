// PREGUNTAR · la ficha (10-dic-2026, docs/visor/89). La CONSULTA ESTRUCTURADA que es el contrato de Preguntar: una
// frase se traduce a una ficha (fichaDeIntento) y lo que se responde es siempre una ficha validada (validarFicha).
// Quien no escribe frases (otra herramienta, un programa) manda fichas directamente, y encadena varias: el resultado
// de una (sus `claves`) entra en la siguiente como filtro `{ tipo: 'elementos', claves }`.
//
// FICHA v1 — todos los campos son opcionales salvo `accion`; un campo desconocido se rechaza (no se ignora).
//   version      1
//   accion       'contar' | 'sumar' | 'revisar' | 'catalogo' | 'quitarColores' | 'mostrarTodo'
//                | 'corte' (pide UN filtro nivel) | 'quitarCorte' | 'vistaAnterior'      solo en el visor, sin cifra
//   ver          null | 'aislar' | 'ocultar'                  qué se hace en el visor con el resultado
//   seleccionar  bool   los selecciona      acercar  bool   lleva la cámara a ellos      (11-dic-2026, docs/visor/93)
//   pintar       null | { color: 'rojo' | '#RRGGBB' } | { porGrupo: true }   (porGrupo pide `agrupar`)
//   filtros      [filtro]                                     todos a la vez (Y); cada uno puede llevar
//                                                             `negado: true` y `enTotal: true` (ver porcentaje)
//       { tipo: 'categoria',  valores: [categoría del frente] }
//       { tipo: 'nivel',      valores: [nombre de nivel, o «nivel 2», «primer nivel»…: se resuelven todas sus escrituras] }
//       { tipo: 'disciplina', valores: [rótulo, p. ej. «ST · Estructuras»] }
//       { tipo: 'valor',      columna, texto }  |  { tipo: 'valor', columna, numero, unidad? }   igual a
//       { tipo: 'diametro',   numero, unidad }                (± 5 %, en la columna de diámetro que tenga datos)
//       { tipo: 'comparar',   columna | medida, op: '>' | '<' | '>=' | '<=' | 'entre', valor, valor2?, unidad? }
//                             medida: volumen, area, longitud, peso, diametro; sin unidad: la de la columna
//       { tipo: 'contiene',   columna, texto }                el texto aparece en la columna (sin mayúsculas ni tildes)
//       { tipo: 'conDato',    columna }                       la columna tiene dato (negado: está vacía)
//       { tipo: 'texto',      texto }                         en el nombre, el tipo o la familia
//       { tipo: 'elementos',  claves: [clave de elemento], origen? }   el resultado de otra ficha
//       { tipo: 'elementos',  de: '@seleccion' | '@aislado' | '@oculto' | '@pintado' | '@pintado:rojo' | '@vista' | '@anterior' }
//                             lo que hay en el visor AHORA (o la respuesta anterior): se resuelve al ejecutar
//       { tipo: 'mismo',      columna: 'tipo' | 'nivel' | 'categoria' | nombre común, de: '@seleccion'… }   los que tienen
//                             el mismo valor que esos (mismo tipo = misma categoría, familia y tipo)
//   medida       null | { medida: 'volumen' | 'area' | 'longitud' | 'peso' } | { columna }   (sumar, ordenar elementos)
//   agrupar      [ 'nivel' | 'categoria' | 'modelo' | 'disciplina' | { columna } ]
//   contarGrupos bool                                         «cuántos niveles»: la cifra es el número de grupos
//   ordenar      null | { dir: 'desc' | 'asc', limite?: entero > 0, objetivo: 'grupos' | 'elementos' }
//   revision     null | { tipo: 'vacio', columna } | { tipo: 'sinNivel' | 'sinPartida' | 'duplicados' | 'nivelesMal' }
//                       | { tipo: 'repetidosEntreModelos' }   el mismo elemento de Revit en dos o más modelos, por par y categoría
//                       | { tipo: 'estandar', cumplen?: true }   el estándar del frente (docs/visor/91): los que no lo
//                                                                cumplen, o los que sí con `cumplen`
//   porcentaje   bool   la parte es la ficha entera; el total, solo los filtros con `enTotal` (ninguno: el frente)
//   sinRepetidos bool   quita las copias de un elemento que está en dos modelos (mismo elemento de Revit): cuenta y suma
//                       cada uno una vez (11-dic-2026)
//
// `columna` es una clave «Grupo::Nombre» del frente, un nombre común («tipo», «familia», «comentarios», «marca»,
// «material», «sistema», «descripción»: se usa la columna que tenga datos) o una virtual (@nivel, @modelo, @archivo,
// @familia, @nombre).

import { COLUMNAS_COMUNES, COLORES, NOMBRE_DE_REFERENCIA, UNIDADES_DE_COMPARAR, UNIDADES_DE_LONGITUD } from './sinonimos.js';
import { partesDeNivel, resolverNivel } from './niveles.js';
import { normalizar } from './texto.js';

export const VERSION_DE_FICHA = 1;
export const ACCIONES = ['contar', 'sumar', 'revisar', 'catalogo', 'quitarColores', 'mostrarTodo', 'corte', 'quitarCorte', 'vistaAnterior'];
/** Acciones que solo tocan el visor: no tienen cifra. */
export const ACCIONES_DEL_VISOR = ['quitarColores', 'mostrarTodo', 'corte', 'quitarCorte', 'vistaAnterior'];
export const CAMPOS = ['version', 'accion', 'ver', 'seleccionar', 'acercar', 'pintar', 'filtros', 'medida', 'agrupar', 'contarGrupos', 'ordenar', 'revision', 'porcentaje', 'sinRepetidos'];
export const CAMPOS_DE_FILTRO = {
    categoria: ['valores'], nivel: ['valores'], disciplina: ['valores'], valor: ['columna', 'texto', 'numero', 'unidad'],
    diametro: ['numero', 'unidad'], comparar: ['columna', 'medida', 'op', 'valor', 'valor2', 'unidad'], contiene: ['columna', 'texto'],
    conDato: ['columna'], texto: ['texto'], elementos: ['claves', 'origen', 'de'], mismo: ['columna', 'de'],
};
/** ¿Es «@aislado», «@pintado:rojo»…? Los elementos que hay en el visor ahora. */
export const esReferencia = de => typeof de === 'string' && de.startsWith('@') && de.split(':')[0] in NOMBRE_DE_REFERENCIA;
const MEDIDAS = { volumen: ['volumen', 'volume'], area: ['area', 'área'], longitud: ['longitud', 'length'], peso: ['peso', 'weight'] };
export const GRUPOS = ['nivel', 'categoria', 'modelo', 'disciplina'];
export const REVISIONES = ['vacio', 'sinNivel', 'sinPartida', 'duplicados', 'repetidosEntreModelos', 'nivelesMal', 'estandar'];
export const VIRTUALES = ['@nivel', '@modelo', '@archivo', '@familia', '@nombre'];
const OPS = ['>', '<', '>=', '<=', 'entre'];
const esObjeto = x => x && typeof x === 'object' && !Array.isArray(x);
const numero = x => typeof x === 'number' && Number.isFinite(x);
const nombreCorto = k => String(k).split('::').pop();

// ── Intento → ficha ─────────────────────────────────────────────────────────────────────────────────────────────
const columnaDe = x => x.nombre ?? x.clave;
/** La ficha de un intento entendido (lo que dijo la frase). Sin dudas: una frase con dudas no tiene ficha. */
export function fichaDeIntento(i) {
    const acciones = [i.accion, ...(i.tambien || [])];
    const accion = ['aislar', 'ocultar', 'colorear', 'seleccionar', 'acercar'].includes(i.accion)
        ? (i.medida?.tipo === 'campo' && i.medida.clave ? 'sumar' : 'contar') : i.accion;
    const ficha = { version: VERSION_DE_FICHA, accion };
    const ver = acciones.includes('ocultar') ? 'ocultar' : acciones.includes('aislar') ? 'aislar' : null;
    if (ver) ficha.ver = ver;
    if (acciones.includes('seleccionar')) ficha.seleccionar = true;
    if (acciones.includes('acercar')) ficha.acercar = true;
    if (acciones.includes('colorear')) ficha.pintar = i.color ? { color: i.color.nombre } : { porGrupo: true };
    const filtros = (i.filtros || []).map(f => {
        const marcas = { ...(f.negado ? { negado: true } : {}), ...(f.enTotal ? { enTotal: true } : {}) };
        if (f.tipo === 'categoria') return { tipo: 'categoria', valores: [...f.valores], ...marcas };
        if (f.tipo === 'nivel') return { tipo: 'nivel', valores: [...f.valores], ...marcas };
        if (f.tipo === 'modelo') return { tipo: 'disciplina', valores: [...f.valores], ...marcas };
        if (f.tipo === 'valor') return { tipo: 'valor', columna: f.clave, ...(f.texto !== undefined ? { texto: f.texto } : { numero: f.num }), ...(f.unidad ? { unidad: f.unidad } : {}), ...marcas };
        if (f.tipo === 'medida') return { tipo: 'diametro', numero: f.num, unidad: f.unidad, ...marcas };
        if (f.tipo === 'comparar') return { tipo: 'comparar', ...(f.clave ? { columna: f.clave } : { medida: f.alias }), op: f.op, valor: f.num,
            ...(f.num2 != null ? { valor2: f.num2 } : {}), ...(f.unidad ? { unidad: f.unidad } : {}), ...marcas };
        if (f.tipo === 'contiene') return { tipo: 'contiene', columna: columnaDe(f), texto: f.texto, ...marcas };
        if (f.tipo === 'conDato') return { tipo: 'conDato', columna: columnaDe(f), ...marcas };
        if (f.tipo === 'texto') return { tipo: 'texto', texto: f.texto, ...marcas };
        if (f.tipo === 'mismo') return { tipo: 'mismo', columna: f.nombre ?? f.clave, de: f.de, ...marcas };
        if (f.tipo === 'claves' && f.de) return { tipo: 'elementos', de: f.de, ...marcas };
        if (f.tipo === 'claves') return { tipo: 'elementos', claves: [...f.claves], ...(f.origen ? { origen: f.origen } : {}), ...marcas };
        return { tipo: f.tipo };
    });
    if (filtros.length) ficha.filtros = filtros;
    if (i.medida?.tipo === 'campo') ficha.medida = i.medida.clave ? { columna: i.medida.clave } : { medida: i.medida.alias ?? null };
    if (i.grupos?.length) ficha.agrupar = i.grupos.map(g => (g.tipo === 'campo' ? { columna: columnaDe(g) } : g.tipo));
    if (i.contarGrupos) ficha.contarGrupos = true;
    if (i.orden) ficha.ordenar = { dir: i.orden.dir, objetivo: i.orden.objetivo, ...(i.orden.limite ? { limite: i.orden.limite } : {}) };
    if (i.revision) ficha.revision = { tipo: i.revision.tipo, ...(i.revision.cumplen ? { cumplen: true } : {}), ...(i.revision.tipo === 'vacio' && i.revision.parametro ? { columna: columnaDe({ nombre: i.revision.nombre, clave: i.revision.parametro }) } : {}) };
    if (i.porcentaje) ficha.porcentaje = true;
    if (i.sinRepetidos) ficha.sinRepetidos = true;
    return ficha;
}

// ── Ficha → intento, validando ──────────────────────────────────────────────────────────────────────────────────
/**
 * Valida una ficha contra el frente. `{ ok: true, intento, ficha }` o `{ ok: false, motivos: [texto] }`.
 * @param {object} ficha
 * @param {{ ctx: object, vocab: object }} frente  contexto (responder.contextoDelFrente) y vocabulario (crearVocabulario)
 */
export function validarFicha(ficha, { ctx, vocab }) {
    const motivos = [];
    const mal = m => { motivos.push(m); return null; };
    if (!esObjeto(ficha)) return { ok: false, motivos: ['La ficha tiene que ser un objeto.'] };
    for (const k of Object.keys(ficha)) if (!CAMPOS.includes(k)) mal(`Campo desconocido «${k}». Campos: ${CAMPOS.join(', ')}.`);
    if (ficha.version !== undefined && ficha.version !== VERSION_DE_FICHA) mal(`Versión ${ficha.version}: solo se entiende la ${VERSION_DE_FICHA}.`);
    if (!ACCIONES.includes(ficha.accion)) mal(`«accion» tiene que ser una de: ${ACCIONES.join(', ')}.`);
    const hay = new Set(ctx.claves || []);
    const comunes = new Map(COLUMNAS_COMUNES.map(c => [normalizar(c.nombre), c]));

    /** Una columna escrita en la ficha → { clave, candidatas?, nombre? } o null (con motivo). */
    const columna = (x, donde) => {
        if (typeof x !== 'string' || !x.trim()) return mal(`${donde}: falta «columna».`);
        if (VIRTUALES.includes(x)) return { clave: x };
        const comun = comunes.get(normalizar(x));
        if (comun) {
            const candidatas = comun.claves.filter(k => k.startsWith('@') || hay.has(k));
            return candidatas.length ? { clave: candidatas[0], candidatas, nombre: comun.nombre } : mal(`${donde}: el frente no tiene ninguna columna de «${comun.nombre}».`);
        }
        if (hay.has(x)) return { clave: x };
        const parecidas = [...hay].filter(k => normalizar(nombreCorto(k)) === normalizar(nombreCorto(x))).slice(0, 5);
        return mal(`${donde}: el frente no tiene la columna «${x}».${parecidas.length ? ` ¿Quisiste decir ${parecidas.map(k => `«${k}»`).join(', ')}?` : ''}`);
    };
    const columnaDeMedida = (alias, donde) => {
        const nombres = MEDIDAS[alias];
        if (!nombres) return mal(`${donde}: «medida» tiene que ser ${Object.keys(MEDIDAS).join(', ')}.`);
        const cands = [...hay].filter(k => nombres.includes(normalizar(nombreCorto(k))));
        const clave = cands.find(k => /^(cotas|dimensions|dimensiones)::/i.test(k)) || cands[0];
        return clave ? { clave, alias } : mal(`${donde}: el frente no tiene una columna de ${alias}.`);
    };
    const valores = (f, donde, lista) => {
        if (!Array.isArray(f.valores) || !f.valores.length || !f.valores.every(x => typeof x === 'string')) return mal(`${donde}: «valores» tiene que ser una lista de textos.`);
        const fuera = lista ? f.valores.filter(x => !lista.includes(x)) : [];
        if (fuera.length) return mal(`${donde}: no existe${fuera.length > 1 ? 'n' : ''} ${fuera.map(x => `«${x}»`).join(', ')}. Hay: ${lista.slice(0, 20).join(', ')}${lista.length > 20 ? '…' : ''}.`);
        return [...f.valores];
    };

    const filtros = [];
    if (ficha.filtros !== undefined && !Array.isArray(ficha.filtros)) mal('«filtros» tiene que ser una lista.');
    for (const [n, f] of (Array.isArray(ficha.filtros) ? ficha.filtros : []).entries()) {
        const donde = `filtros[${n}]`;
        if (!esObjeto(f) || !CAMPOS_DE_FILTRO[f.tipo]) { mal(`${donde}: «tipo» tiene que ser ${Object.keys(CAMPOS_DE_FILTRO).join(', ')}.`); continue; }
        for (const k of Object.keys(f)) if (![...CAMPOS_DE_FILTRO[f.tipo], 'tipo', 'negado', 'enTotal'].includes(k)) mal(`${donde}: campo desconocido «${k}» en un filtro ${f.tipo}.`);
        const marcas = { ...(f.negado === true ? { negado: true } : {}), ...(f.enTotal === true ? { enTotal: true } : {}), i: n };
        if (f.tipo === 'categoria') { const v = valores(f, donde, vocab.categorias); if (v) filtros.push({ tipo: 'categoria', propId: ctx.claveCategoria, valores: v, escrito: v, ...marcas }); }
        else if (f.tipo === 'disciplina') { const v = valores(f, donde, vocab.disciplinas); if (v) filtros.push({ tipo: 'modelo', propId: '@modelo', valores: v, escrito: v, ...marcas }); }
        else if (f.tipo === 'nivel') {
            const v = valores(f, donde, null);
            if (!v) continue;
            const exactos = new Set(vocab.niveles.nombres.map(x => x.nombre));
            const resueltos = [], fuera = [];
            for (const x of v) {
                if (exactos.has(x)) { resueltos.push(x); continue; }
                const r = resolverNivel(partesDeNivel(normalizar(x).split(' ')), vocab.niveles);
                if (r.length) resueltos.push(...r); else fuera.push(x);
            }
            if (fuera.length) { mal(`${donde}: no hay nivel ${fuera.map(x => `«${x}»`).join(', ')}. Hay: ${[...exactos].slice(0, 20).join(', ')}.`); continue; }
            filtros.push({ tipo: 'nivel', propId: '@nivel', valores: [...new Set(resueltos)], escrito: v, noEncontrado: [], ...marcas });
        } else if (f.tipo === 'valor') {
            const c = columna(f.columna, donde);
            if (!c) continue;
            if (typeof f.texto === 'string' && f.texto.trim()) filtros.push({ tipo: 'valor', clave: c.clave, texto: f.texto, escrito: `${nombreCorto(c.clave)} = ${f.texto}`, ...marcas });
            else if (numero(f.numero)) {
                if (f.unidad !== undefined && !(f.unidad in UNIDADES_DE_LONGITUD)) { mal(`${donde}: unidad «${f.unidad}»: ${Object.keys(UNIDADES_DE_LONGITUD).join(', ')}.`); continue; }
                filtros.push({ tipo: 'valor', clave: c.clave, num: f.numero, unidad: f.unidad ?? null, escrito: `${nombreCorto(c.clave)} = ${f.numero}`, ...marcas });
            } else mal(`${donde}: un filtro «valor» lleva «texto» o «numero».`);
        } else if (f.tipo === 'diametro') {
            if (!numero(f.numero) || !(f.unidad in UNIDADES_DE_LONGITUD)) { mal(`${donde}: «diametro» lleva «numero» y «unidad» (${Object.keys(UNIDADES_DE_LONGITUD).join(', ')}).`); continue; }
            filtros.push({ tipo: 'medida', num: f.numero, unidad: f.unidad, escrito: `${f.numero} ${f.unidad}`, ...marcas });
        } else if (f.tipo === 'comparar') {
            if (!OPS.includes(f.op)) { mal(`${donde}: «op» tiene que ser ${OPS.join(', ')}.`); continue; }
            if (!numero(f.valor)) { mal(`${donde}: «valor» tiene que ser un número.`); continue; }
            if (f.op === 'entre' && (!numero(f.valor2) || f.valor2 < f.valor)) { mal(`${donde}: «entre» lleva «valor2», mayor o igual que «valor».`); continue; }
            if (f.op !== 'entre' && f.valor2 !== undefined) { mal(`${donde}: «valor2» solo va con «entre».`); continue; }
            const u = f.unidad === undefined ? null : UNIDADES_DE_COMPARAR[f.unidad];
            if (f.unidad !== undefined && !u) { mal(`${donde}: unidad «${f.unidad}»: ${Object.keys(UNIDADES_DE_COMPARAR).join(', ')}.`); continue; }
            if ((f.columna === undefined) === (f.medida === undefined)) { mal(`${donde}: lleva «columna» o «medida» (una de las dos).`); continue; }
            // «diametro» (o «lineal», mm/cm sin medida): la columna de diámetro con datos se elige al responder.
            const c = f.columna !== undefined ? columna(f.columna, donde)
                : ['diametro', 'lineal'].includes(f.medida) ? { clave: null, alias: f.medida } : columnaDeMedida(f.medida, donde);
            if (!c) continue;
            filtros.push({ tipo: 'comparar', op: f.op, num: f.valor, num2: f.op === 'entre' ? f.valor2 : null, alias: c.alias ?? null, clave: c.clave,
                candidatas: c.candidatas, factor: u ? u[1] : null, unidad: f.unidad ?? null, escrito: `${c.clave ? nombreCorto(c.clave) : c.alias} ${f.op} ${f.valor}`, ...marcas });
        } else if (f.tipo === 'contiene' || f.tipo === 'conDato') {
            const c = columna(f.columna, donde);
            if (!c) continue;
            if (f.tipo === 'contiene' && (typeof f.texto !== 'string' || !f.texto.trim())) { mal(`${donde}: «contiene» lleva «texto».`); continue; }
            filtros.push({ tipo: f.tipo, clave: c.clave, candidatas: c.candidatas, nombre: c.nombre, ...(f.tipo === 'contiene' ? { texto: f.texto } : {}), escrito: nombreCorto(c.clave), ...marcas });
        } else if (f.tipo === 'texto') {
            if (typeof f.texto !== 'string' || !f.texto.trim()) { mal(`${donde}: «texto» vacío.`); continue; }
            const cols = COLUMNAS_COMUNES.filter(c => ['tipo', 'familia'].includes(c.nombre)).flatMap(c => c.claves).filter(k => k.startsWith('@') || hay.has(k));
            filtros.push({ tipo: 'texto', texto: f.texto, claves: [...new Set(['@nombre', ...cols])], escrito: f.texto, ...marcas });
        } else if (f.tipo === 'mismo') {
            if (!esReferencia(f.de)) { mal(`${donde}: «mismo» lleva «de»: @seleccion, @aislado, @pintado, @vista o @anterior.`); continue; }
            const propio = { nivel: '@nivel', categoria: ctx.claveCategoria, disciplina: '@modelo' }[normalizar(f.columna ?? '')];
            const c = propio ? { clave: propio, nombre: normalizar(f.columna) } : columna(f.columna, donde);
            if (c) filtros.push({ tipo: 'mismo', clave: c.clave, candidatas: c.candidatas, nombre: c.nombre ?? nombreCorto(c.clave), de: f.de, escrito: `mismo ${c.nombre ?? nombreCorto(c.clave)}`, ...marcas });
        } else if (f.tipo === 'elementos' && f.de !== undefined) {
            if (!esReferencia(f.de)) { mal(`${donde}: «de» es un paso anterior o @seleccion, @aislado, @oculto, @pintado, @vista, @anterior.`); continue; }
            if (f.claves !== undefined) { mal(`${donde}: lleva «de» o «claves», no los dos.`); continue; }
            const [ref, color] = f.de.split(':');
            filtros.push({ tipo: 'claves', de: f.de, claves: [], origen: NOMBRE_DE_REFERENCIA[ref] + (color ? ` de ${color}` : ''), escrito: f.de, ...marcas });
        } else if (f.tipo === 'elementos') {
            if (!Array.isArray(f.claves) || !f.claves.every(x => typeof x === 'string')) { mal(`${donde}: «claves» tiene que ser una lista de claves de elemento (las de una respuesta anterior).`); continue; }
            filtros.push({ tipo: 'claves', claves: [...f.claves], origen: f.origen ?? null, escrito: 'elementos dados', ...marcas });
        }
    }

    let medida = null;
    if (ficha.medida !== undefined && ficha.medida !== null) {
        if (!esObjeto(ficha.medida) || (ficha.medida.columna === undefined) === (ficha.medida.medida === undefined)) mal('«medida» lleva «columna» o «medida» (una de las dos).');
        else {
            const c = ficha.medida.columna !== undefined ? columna(ficha.medida.columna, 'medida') : columnaDeMedida(ficha.medida.medida, 'medida');
            if (c) medida = { tipo: 'campo', alias: c.alias ?? null, clave: c.clave, elegida: true };
        }
    }
    const grupos = [];
    // Uno solo, sin lista («agrupar: disciplina»), se entiende igual: rechazarlo le costaba a Claude otra vuelta.
    const agrupar = typeof ficha.agrupar === 'string' || esObjeto(ficha.agrupar) ? [ficha.agrupar] : ficha.agrupar;
    if (agrupar !== undefined && !Array.isArray(agrupar)) mal('«agrupar» tiene que ser una lista.');
    for (const [n, g] of (Array.isArray(agrupar) ? agrupar : []).entries()) {
        if (GRUPOS.includes(g)) grupos.push({ tipo: g });
        else if (esObjeto(g) && Object.keys(g).length === 1 && g.columna !== undefined) {
            const c = columna(g.columna, `agrupar[${n}]`);
            if (c) grupos.push({ tipo: 'campo', clave: c.clave, ...(c.candidatas ? { candidatas: c.candidatas, nombre: c.nombre, plural: COLUMNAS_COMUNES.find(x => x.nombre === c.nombre)?.plural } : {}) });
        } else mal(`agrupar[${n}]: tiene que ser ${GRUPOS.join(', ')} o { columna }.`);
    }
    let orden = null;
    if (ficha.ordenar !== undefined && ficha.ordenar !== null) {
        const o = ficha.ordenar;
        if (!esObjeto(o) || !['desc', 'asc'].includes(o.dir) || !['grupos', 'elementos'].includes(o.objetivo)) mal('«ordenar» lleva «dir» (desc, asc) y «objetivo» (grupos, elementos).');
        else if (o.limite !== undefined && !(Number.isInteger(o.limite) && o.limite > 0)) mal('«ordenar.limite» tiene que ser un entero mayor que 0.');
        else if (o.objetivo === 'grupos' && !grupos.length) mal('Ordenar grupos pide «agrupar».');
        else if (o.objetivo === 'elementos' && !medida) mal('Ordenar elementos pide «medida» (por qué se ordena).');
        else orden = { dir: o.dir, objetivo: o.objetivo, limite: o.limite ?? null };
    }
    let revision = null;
    if (ficha.revision !== undefined && ficha.revision !== null) {
        const rv = ficha.revision;
        if (!esObjeto(rv) || !REVISIONES.includes(rv.tipo)) mal(`«revision.tipo» tiene que ser ${REVISIONES.join(', ')}.`);
        else if (rv.tipo === 'vacio') { const c = columna(rv.columna, 'revision'); if (c) revision = { tipo: 'vacio', parametro: c.clave, candidatas: c.candidatas, nombre: c.nombre }; }
        else if (rv.tipo === 'estandar') {
            if (rv.cumplen !== undefined && typeof rv.cumplen !== 'boolean') mal('«revision.cumplen» es true o false.');
            else revision = { tipo: 'estandar', parametro: null, ...(rv.cumplen ? { cumplen: true } : {}) };
        } else revision = { tipo: rv.tipo, parametro: null };
    }
    if (ficha.accion === 'revisar' && !revision) mal('«revisar» pide «revision».');
    if (revision && ficha.accion !== 'revisar') mal('Una «revision» va con la acción «revisar».');
    if (ficha.accion === 'sumar' && !medida) mal('«sumar» pide «medida».');
    if (ficha.ver !== undefined && ficha.ver !== null && !['aislar', 'ocultar'].includes(ficha.ver)) mal('«ver» tiene que ser aislar u ocultar.');
    for (const k of ['seleccionar', 'acercar']) if (ficha[k] !== undefined && typeof ficha[k] !== 'boolean') mal(`«${k}» es true o false.`);
    if (ficha.seleccionar && ficha.ver === 'ocultar') mal('«seleccionar» no va con «ver: ocultar».');
    if (ficha.accion === 'corte' && !(filtros.length === 1 && filtros[0].tipo === 'nivel' && !filtros[0].negado)) mal('«corte» pide un solo filtro «nivel»: en qué nivel se corta.');
    if (ACCIONES_DEL_VISOR.includes(ficha.accion)) for (const k of ['ver', 'seleccionar', 'acercar', 'pintar', 'medida', 'agrupar', 'ordenar', ...(ficha.accion === 'corte' ? [] : ['filtros'])])
        if (ficha[k]) mal(`«${k}» no va con la acción «${ficha.accion}».`);
    let color = null, porGrupo = false;
    if (ficha.pintar !== undefined && ficha.pintar !== null) {
        const p = ficha.pintar;
        if (esObjeto(p) && p.porGrupo === true && Object.keys(p).length === 1) { porGrupo = true; if (!grupos.length) mal('Pintar por grupo pide «agrupar».'); }
        else if (esObjeto(p) && typeof p.color === 'string' && Object.keys(p).length === 1) {
            const c = COLORES.find(([n, , formas]) => n === p.color || formas.includes(normalizar(p.color)));
            if (c) color = { nombre: c[0], hex: c[1] };
            else if (/^#[0-9a-f]{6}$/i.test(p.color)) color = { nombre: p.color, hex: p.color };
            else mal(`«pintar.color»: ${COLORES.map(c => c[0]).join(', ')} o «#RRGGBB».`);
        } else mal('«pintar» es { color } o { porGrupo: true }.');
    }
    if (ficha.porcentaje !== undefined && typeof ficha.porcentaje !== 'boolean') mal('«porcentaje» es true o false.');
    if (ficha.porcentaje && ['catalogo', ...ACCIONES_DEL_VISOR].includes(ficha.accion)) mal('«porcentaje» no va con esa acción.');
    if (filtros.some(f => f.enTotal) && !ficha.porcentaje) mal('«enTotal» solo tiene sentido con «porcentaje».');
    if (ficha.sinRepetidos !== undefined && typeof ficha.sinRepetidos !== 'boolean') mal('«sinRepetidos» es true o false.');
    if (ficha.sinRepetidos && ['catalogo', ...ACCIONES_DEL_VISOR].includes(ficha.accion)) mal('«sinRepetidos» no va con esa acción.');
    if (ficha.sinRepetidos && revision?.tipo === 'repetidosEntreModelos') mal('«sinRepetidos» no va con la revisión de repetidos entre modelos: esa revisión los busca.');
    if (motivos.length) return { ok: false, motivos };

    const tambien = [];
    if (ficha.ver) tambien.push(ficha.ver);
    if (ficha.seleccionar) tambien.push('seleccionar');
    if (ficha.acercar) tambien.push('acercar');
    if (color || porGrupo) tambien.push('colorear');
    const intento = {
        frase: '', accion: ficha.accion, tambien, medida, filtros, grupos, contarGrupos: ficha.contarGrupos === true, revision,
        ausentes: [], noPuedo: [], dudas: [], ignoradas: [], orden, porcentaje: ficha.porcentaje === true,
        catalogo: ficha.accion === 'catalogo' ? { tipo: 'parametros' } : null, color, seguimiento: null, donde: false, deFicha: true,
        sinRepetidos: ficha.sinRepetidos === true,
    };
    return { ok: true, intento, ficha };
}

/** El resultado de una respuesta como filtro de la siguiente ficha. */
export function filtroDeResultado(respuesta, origen = null) {
    return { tipo: 'elementos', claves: [...(respuesta?.claves || [])], ...(origen ? { origen } : {}) };
}
