// PREGUNTAR · el ESTÁNDAR de parámetros del frente (10-dic-2026, docs/visor/91; diseño en docs/visor/88 §3.1).
// Un Excel de reglas, una por fila: Categoría · Parámetro · Obligatorio · Valores admitidos o patrón (las cuatro partes
// de una regla IDS de buildingSMART). Con él, Preguntar responde «elementos sin los parámetros completos», «según el
// estándar», «qué le falta a las columnas»: una tabla por categoría y parámetro (cuántos, %) y cada fila aísla los suyos.
// Y una hoja «Sinónimos» (Palabra · Categoría): las palabras de obra del frente («zapatas» → Cimentación estructural).
//
// Puro: no lee ficheros ni toca el visor. La hoja llega como filas de celdas (XLSX.utils.sheet_to_json con header:1).
// Sin IA: las columnas del Excel se reconocen por su encabezado y se dice cuál se tomó; lo que no se reconoce se avisa.

import { GRUPOS_DE_CATEGORIAS, COLUMNAS_COMUNES } from './sinonimos.js';
import { normalizar, palabras, singular } from './texto.js';

export const VERSION_DE_ESTANDAR = 1;
const nombreCorto = k => String(k).split('::').pop();
const vacio = v => v === undefined || v === null || (Array.isArray(v) ? !v.some(x => String(x ?? '').trim()) : String(v).trim() === '');
const forma = t => palabras(t).map(singular).join(' ');

// ── Leer el Excel ─────────────────────────────────────────────────────────────────────────────────────────────────
// Encabezados que se reconocen (sin tildes ni mayúsculas), por la palabra que llevan: «Valores admitidos o patrón»,
// «Nombre del parámetro», «Category». Cada columna es de una sola cosa; la primera fila que tenga las que se piden manda.
const ENCABEZADOS = [
    ['palabra', /\b(palabras?|sinonimos?|terminos?)\b/],
    ['categoria', /\b(categorias?|category|categories|aplica a)\b/],
    ['parametro', /\b(parametros?|parameters?|propiedad(es)?)\b/],
    ['obligatorio', /\b(obligatori[oa]s?|requerid[oa]s?|required|exigid[oa]s?|exigencia)\b/],
    ['admitidos', /\b(valor(es)?|patron|admitid[oa]s?|permitid[oa]s?)\b/],
    ['frente', /\b(frentes?)\b/],
];
const TODAS = ['todas', 'todos', 'todas las categorias', 'cualquiera', '*'];
const SI = ['si', 's', 'x', 'yes', 'y', 'true', 'verdadero', '1', 'obligatorio', 'obligatoria', 'requerido'];
const NO = ['no', 'n', 'false', 'falso', '0', 'opcional', 'no obligatorio'];
const DEL_ITEMIZADO = ['del itemizado', 'itemizado', 'segun itemizado', 'segun el itemizado'];

const textoDe = c => (c === null || c === undefined ? '' : String(c).trim());
/** Fila del encabezado y qué columna es cada cosa: { fila, col: { categoria: j, … }, rotulos: { categoria: 'B · Categoría', … } }. */
function encabezado(filas, pide) {
    for (let i = 0; i < Math.min(10, filas.length); i++) {
        const celdas = (filas[i] || []).map(c => normalizar(textoDe(c)));
        const col = {}, usadas = new Set();
        for (const [k, re] of ENCABEZADOS) {
            const j = celdas.findIndex((c, x) => !usadas.has(x) && c && re.test(c));
            if (j >= 0) { col[k] = j; usadas.add(j); }
        }
        if (pide.every(k => k in col)) {
            const letra = j => String.fromCharCode(65 + (j % 26));
            const rotulos = Object.fromEntries(Object.entries(col).map(([k, j]) => [k, `${letra(j)} · ${textoDe(filas[i][j])}`]));
            return { fila: i, col, rotulos };
        }
    }
    return null;
}

/** «110 mm; 160 mm» → ['110 mm','160 mm'];  «^[A-Z]-\d+$» o «/…/» → patrón;  «del itemizado» → aviso. */
function leerAdmitidos(texto) {
    const t = textoDe(texto);
    if (!t) return { admitidos: null, patron: null };
    if (DEL_ITEMIZADO.includes(normalizar(t))) return { admitidos: null, patron: null, itemizado: true };
    const m = /^\/(.+)\/$/.exec(t);
    if (m || t.startsWith('^') || t.endsWith('$')) {
        const p = m ? m[1] : t;
        try { new RegExp(p); return { admitidos: null, patron: p }; } catch { return { error: `el patrón «${t}» no es válido` }; }
    }
    const partes = (t.includes(';') ? t.split(';') : t.includes('\n') ? t.split('\n') : t.split(',')).map(s => s.trim()).filter(Boolean);
    return { admitidos: partes, patron: null };
}

/**
 * La hoja del estándar → reglas. `frente`: nombres con los que el Excel puede nombrar este frente (columna «Frente»
 * opcional: vacía = vale para todos).
 * @returns {{ ok: boolean, reglas: object[], avisos: string[], rotulos?: object, motivo?: string }}
 */
export function leerHojaDeEstandar(filas, { frente = [] } = {}) {
    const e = encabezado(filas || [], ['categoria', 'parametro']);
    if (!e) return { ok: false, reglas: [], avisos: [], motivo: 'No encontré los encabezados «Categoría» y «Parámetro» en las 10 primeras filas.' };
    const nombresDelFrente = new Set(frente.map(normalizar).filter(Boolean));
    const reglas = [], avisos = [];
    let deOtroFrente = 0, itemizado = 0;
    for (let i = e.fila + 1; i < filas.length; i++) {
        const f = filas[i] || [];
        const celda = k => (k in e.col ? textoDe(f[e.col[k]]) : '');
        const categoria = celda('categoria'), parametro = celda('parametro');
        if (!categoria && !parametro && !celda('admitidos')) continue;   // fila vacía
        const n = i + 1;   // fila de Excel
        if (celda('frente') && nombresDelFrente.size && !nombresDelFrente.has(normalizar(celda('frente')))) { deOtroFrente++; continue; }
        if (!parametro) { avisos.push(`Fila ${n}: falta el parámetro; no se usa.`); continue; }
        const ob = normalizar(celda('obligatorio'));
        if (ob && !SI.includes(ob) && !NO.includes(ob)) { avisos.push(`Fila ${n}: «Obligatorio» = «${celda('obligatorio')}»: se toma como sí.`); }
        const a = leerAdmitidos(celda('admitidos'));
        if (a.error) { avisos.push(`Fila ${n}: ${a.error}; no se usa.`); continue; }
        if (a.itemizado) itemizado++;
        reglas.push({ fila: n, categoria: categoria || 'Todas', parametro, obligatorio: !NO.includes(ob), admitidos: a.admitidos, patron: a.patron,
            ...(a.itemizado ? { itemizado: true } : {}) });
    }
    if (deOtroFrente) avisos.push(`${deOtroFrente} ${deOtroFrente === 1 ? 'fila es' : 'filas son'} de otro frente (columna «Frente»): no se usan aquí.`);
    if (itemizado) avisos.push(`${itemizado} ${itemizado === 1 ? 'regla dice' : 'reglas dicen'} «del itemizado»: de momento solo se revisa que tengan dato.`);
    return { ok: reglas.length > 0, reglas, avisos, rotulos: e.rotulos, ...(reglas.length ? {} : { motivo: 'La hoja no tiene ninguna regla.' }) };
}

/** La hoja de sinónimos → { palabra: [texto de categoría] } (la categoría se resuelve contra el frente al usarla). */
export function leerHojaDeSinonimos(filas) {
    const e = encabezado(filas || [], ['palabra', 'categoria']);
    if (!e) return { ok: false, sinonimos: {}, avisos: [], motivo: 'No encontré los encabezados «Palabra» y «Categoría».' };
    const sinonimos = {}, avisos = [];
    for (let i = e.fila + 1; i < filas.length; i++) {
        const f = filas[i] || [];
        const palabra = textoDe(f[e.col.palabra]), categoria = textoDe(f[e.col.categoria]);
        if (!palabra && !categoria) continue;
        if (!palabra || !categoria) { avisos.push(`Fila ${i + 1}: falta la palabra o la categoría; no se usa.`); continue; }
        const k = normalizar(palabra);
        sinonimos[k] = [...new Set([...(sinonimos[k] || []), categoria])];
    }
    return { ok: Object.keys(sinonimos).length > 0, sinonimos, avisos, rotulos: e.rotulos };
}

/**
 * Un libro entero ({ nombreDeHoja: filas }): la hoja del estándar es la que se llame «Estándar», «Requisitos» o
 * «Parámetros», o la primera con los encabezados; la de sinónimos, la que se llame «Sinónimos».
 */
export function leerLibroDeEstandar(hojas, op = {}) {
    const nombres = Object.keys(hojas || {});
    const porNombre = re => nombres.find(n => re.test(normalizar(n)));
    const hSin = porNombre(/sinonim/);
    const candidatas = [porNombre(/estandar|requisit|parametr/), ...nombres.filter(n => n !== hSin)].filter(Boolean);
    let est = null, hoja = null;
    for (const n of [...new Set(candidatas)]) { const r = leerHojaDeEstandar(hojas[n], op); if (r.ok) { est = r; hoja = n; break; } if (!est) est = r; }
    const sin = hSin ? leerHojaDeSinonimos(hojas[hSin]) : null;
    return { estandar: est, hojaDeEstandar: hoja, sinonimos: sin, hojaDeSinonimos: hSin ?? null };
}

/** La plantilla vacía para bajar: las dos hojas, con un ejemplo de cada cosa. */
export function plantillaDeEstandar() {
    return {
        'Estándar': [
            ['Frente', 'Categoría', 'Parámetro', 'Obligatorio', 'Valores admitidos o patrón'],
            ['', 'Columnas estructurales', '03_05_DSI_CodigoDePartida1', 'Sí', ''],
            ['', 'Muros', 'Comentarios', 'Sí', ''],
            ['', 'Tuberías', 'Diámetro', 'Sí', '110 mm; 160 mm; 200 mm'],
            ['', 'Todas', 'Marca', 'No', '^[A-Z]{1,3}-\\d+$'],
        ],
        'Sinónimos': [
            ['Palabra', 'Categoría'],
            ['zapatas', 'Cimentación estructural'],
            ['buzones', 'Estructuras'],
        ],
    };
}

// ── El estándar contra el frente ──────────────────────────────────────────────────────────────────────────────────
/**
 * Las categorías del frente que nombra el texto de una regla: la misma, un sinónimo del diccionario («Columnas» →
 * Structural Columns) o uno del frente. «Todas» → todas. [] si el frente no la tiene.
 */
export function categoriasDeRegla(texto, categoriasDelFrente, sinonimos = {}) {
    const n = forma(texto);
    if (!n || TODAS.map(forma).includes(n)) return [...categoriasDelFrente];
    const del = new Set(categoriasDelFrente.filter(c => forma(c) === n));
    for (const [palabra, valores] of Object.entries(sinonimos || {})) {
        if (forma(palabra) !== n) continue;
        for (const v of valores) for (const c of categoriasDelFrente) if (c === v || forma(c) === forma(v)) del.add(c);
    }
    for (const g of GRUPOS_DE_CATEGORIAS) {
        if (!g.some(t => forma(t) === n)) continue;
        for (const c of categoriasDelFrente) if (g.some(t => forma(t) === forma(c))) del.add(c);
    }
    return [...del];
}

/** Las columnas del frente que son el parámetro de la regla: la clave exacta, o las que se llaman así en cualquier grupo. */
export function clavesDeParametro(parametro, claves) {
    const p = String(parametro || '').trim();
    if (!p) return [];
    if (claves.includes(p)) return [p];
    const n = normalizar(nombreCorto(p));
    const comun = COLUMNAS_COMUNES.find(c => normalizar(c.nombre) === n);
    const porNombre = claves.filter(k => String(k).includes('::') && normalizar(nombreCorto(k)) === n);
    return [...new Set([...porNombre, ...(comun ? comun.claves.filter(k => claves.includes(k)) : [])])];
}

/** Las columnas que hay que bajar para revisar el estándar. */
export function clavesDelEstandar(estandar, claves) {
    return [...new Set((estandar?.reglas || []).flatMap(r => clavesDeParametro(r.parametro, claves)))];
}

// Un valor admitido: el mismo texto (sin mayúsculas ni tildes) o el mismo número con la misma unidad (± 0,5 %).
const NUM = /^(-?\d+(?:\.\d+)?)\s*([a-z²³%"]*)$/;
function admite(valor, admitidos) {
    const v = normalizar(valor);
    const mv = NUM.exec(v);
    return admitidos.some(a => {
        const n = normalizar(a);
        if (n === v) return true;
        const ma = NUM.exec(n);
        if (!mv || !ma || (ma[2] && mv[2] && ma[2] !== mv[2])) return false;
        const x = Number(mv[1]), y = Number(ma[1]);
        return Math.abs(x - y) <= 0.005 * Math.max(Math.abs(x), Math.abs(y), 1e-9);
    });
}

/**
 * Revisa los elementos `de` contra el estándar. `filas`: todo el frente (para saber qué categorías hay).
 * @returns {{ reglas: {regla, categorias:string[], claves:string[], revisados:number, sinDato:object[], noAdmitido:object[]}[],
 *            fallan: object[], revisados: number, sinCategoria: object[], sinColumna: object[] }}
 */
export function revisarEstandar(de, filas, estandar, ctx, { sinonimos = {} } = {}) {
    const cat = f => ctx.valorDe(f, ctx.claveCategoria);
    const categoriasDelFrente = [...new Set(filas.map(cat).filter(Boolean))];
    const porCategoria = new Map();
    for (const f of de) { const c = cat(f); if (!porCategoria.has(c)) porCategoria.set(c, []); porCategoria.get(c).push(f); }
    const fallan = new Set(), revisados = new Set();
    const reglas = [], sinCategoria = [], sinColumna = [];
    for (const regla of estandar?.reglas || []) {
        const categorias = categoriasDeRegla(regla.categoria, categoriasDelFrente, sinonimos);
        if (!categorias.length) { sinCategoria.push(regla); continue; }
        const claves = clavesDeParametro(regla.parametro, ctx.claves || []);
        if (!claves.length) sinColumna.push(regla);
        const elementos = categorias.flatMap(c => porCategoria.get(c) || []);
        const re = regla.patron ? new RegExp(regla.patron) : null;
        const sinDato = [], noAdmitido = [];
        for (const f of elementos) {
            revisados.add(f);
            const k = claves.find(x => !vacio(f[x]));
            if (!k) { if (regla.obligatorio) { sinDato.push(f); fallan.add(f); } continue; }
            const v = String(f[k]).trim();
            if ((re && !re.test(v)) || (regla.admitidos && !admite(v, regla.admitidos))) { noAdmitido.push(f); fallan.add(f); }
        }
        reglas.push({ regla, categorias, claves, revisados: elementos.length, sinDato, noAdmitido });
    }
    return { reglas, fallan: de.filter(f => fallan.has(f)), revisados: revisados.size, sinCategoria, sinColumna };
}

/**
 * Los sinónimos leídos del Excel (palabra → texto de categoría) llevados a las categorías del frente, que es lo que
 * usa el vocabulario. Lo que no se encuentra se devuelve aparte para decirlo.
 */
export function resolverSinonimos(sinonimosDeTexto, categoriasDelFrente) {
    const sinonimos = {}, sinResolver = [];
    for (const [palabra, textos] of Object.entries(sinonimosDeTexto || {})) {
        const valores = [...new Set(textos.flatMap(t => categoriasDeRegla(t, categoriasDelFrente)))];
        if (valores.length && !TODAS.map(forma).includes(forma(textos[0]))) sinonimos[palabra] = valores;
        else sinResolver.push(`${palabra} → ${textos.join(', ')}`);
    }
    return { sinonimos, sinResolver };
}
