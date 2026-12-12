// PREGUNTAR · CÓMO SE ENSEÑA LO QUE ESCRIBE CLAUDE (11-dic-2026, docs/visor/93). Claude escribe markdown: en el panel se
// veían «**» y tablas con «|», y cada respuesta traía los números a su manera.
//   numerosIguales  los números del texto, con el formato del visor (1,234.5): el de las fichas y la Planilla
//   bloquesDe       el texto en bloques (título, párrafo, lista, tabla), sin perder las marcas «sin respaldo»
// El texto nunca se trata como HTML: son trozos de texto y el panel decide cómo se pintan.

import { cantidadesDe, lecturasDe } from './comprobar.js';

/**
 * Los números, todos con el mismo formato. `conocidos`: los valores de las consultas; hacen falta para «1.234», que
 * puede ser mil doscientos o uno con doscientos. Un número sin separador se deja: puede ser un año o un id. Si no se puede saber cuál es, se deja como está.
 */
export function numerosIguales(texto, conocidos = []) {
    let s = '', a = 0;
    for (const c of cantidadesDe(texto)) {
        if (!/[.,\u00a0\u202f ]/.test(c.escrito)) continue;   // «2025», «12293777»: puede ser un año o un id de Revit
        const lee = lecturasDe(c.escrito);
        const casan = lee.filter(l => conocidos.some(k => Math.abs(Math.abs(k) - l.valor) <= 0.5 * 10 ** -l.decimales + 1e-9));
        const l = lee.length === 1 ? lee[0] : casan.length === 1 ? casan[0] : null;
        if (!l) continue;
        s += texto.slice(a, c.inicio) + l.valor.toLocaleString('es-PE', { minimumFractionDigits: l.decimales, maximumFractionDigits: l.decimales });
        a = c.fin;
    }
    return s + texto.slice(a);
}

const ESPECIAL = /\*\*|__|`([^`\n]+)`|[ \t]*\[([a-z0-9_]+(?:\s*,\s*[a-z0-9_]+)*)\]|\p{Extended_Pictographic}[\ufe0f\u200d]*[ \t]?/gu;

/** Un renglón en trozos: [{ texto, fuerte?, codigo?, marca? } | { cita: [nombres] }]. `citas`: los pasos que existen. */
function trozosDe(texto, inicio, fin, marcas, citas) {
    const l = [];
    let fuerte = false;
    const poner = (a, b, mas = {}) => {
        while (a < b) {
            const m = marcas.find(x => x.fin > a && x.inicio < b);
            const corte = !m ? b : m.inicio > a ? m.inicio : Math.min(m.fin, b);
            const marca = m && m.inicio <= a ? m : null;
            l.push({ texto: texto.slice(a, corte), ...(fuerte ? { fuerte } : {}), ...mas, ...(marca ? { marca, cierra: corte === marca.fin } : {}) });
            a = corte;
        }
    };
    let a = inicio;
    const trozo = texto.slice(inicio, fin);
    for (const m of trozo.matchAll(ESPECIAL)) {
        const i = inicio + m.index, f = i + m[0].length;
        if (m[0] === '__' && /\w/.test(texto[i - 1] || '') && /\w/.test(texto[f] || '')) continue;   // Nombre__largo
        if (/^\p{Extended_Pictographic}/u.test(m[0]) && m[0].codePointAt(0) < 0x2190) continue;        // ©, ®, ™
        const nombres = m[2]?.split(/\s*,\s*/);
        if (nombres && !nombres.every(n => citas.has(n))) continue;
        poner(a, i);
        if (m[0] === '**' || m[0] === '__') fuerte = !fuerte;
        else if (nombres) {
            const u = l[l.length - 1];
            if (u?.cita) u.cita = [...new Set([...u.cita, ...nombres])]; else l.push({ cita: nombres });
        } else if (m[1] !== undefined) poner(i + 1, f - 1, { codigo: true });
        a = f;
    }
    poner(a, fin);
    return l;
}

const esTabla = r => /^\s*\|.*\|\s*$/.test(r);
const esRaya = r => /^\s*\|[\s:|-]+\|\s*$/.test(r) && r.includes('-');
const ITEM = /^(\s*)(?:([-*•])|(\d{1,2})[.)])\s+/;

/**
 * El texto en bloques: { tipo: 'titulo' | 'parrafo', trozos } · { tipo: 'lista', items: [{ numero, nivel, trozos }] } ·
 * { tipo: 'tabla', columnas: [trozos], filas: [[trozos]], numericas: [bool] }. Las marcas van por su sitio en `texto`.
 */
export function bloquesDe(texto, marcas = [], citas = new Set()) {
    const renglones = [];
    for (let a = 0; a <= texto.length;) {
        let b = texto.indexOf('\n', a); if (b < 0) b = texto.length;
        renglones.push({ a, b, t: texto.slice(a, b) });
        a = b + 1;
    }
    const en = (a, b) => trozosDe(texto, a, b, marcas, citas);
    const celdasDe = r => {
        const l = [];
        let a = r.a + r.t.indexOf('|') + 1;
        for (let i = a; i < r.b; i++) if (texto[i] === '|') { let x = a, y = i; while (x < y && texto[x] === ' ') x++; while (y > x && texto[y - 1] === ' ') y--; l.push(en(x, y)); a = i + 1; }
        return l;
    };
    const bloques = [];
    let sigue = false;   // ¿el renglón de antes deja seguir el párrafo?
    for (let i = 0; i < renglones.length; i++) {
        const r = renglones[i], ultimo = bloques[bloques.length - 1];
        if (!r.t.trim()) { sigue = false; continue; }
        if (esTabla(r.t) && renglones[i + 1] && esRaya(renglones[i + 1].t)) {
            const columnas = celdasDe(r), filas = [];
            for (i += 2; i < renglones.length && esTabla(renglones[i].t); i++) filas.push(columnas.map((_, j, __, c = celdasDe(renglones[i])) => c[j] || []));
            i--;
            const plano = c => c.map(x => x.texto || '').join('').trim();
            bloques.push({ tipo: 'tabla', columnas, filas, numericas: columnas.map((_, j) => filas.length > 0 && filas.every(f => /^(?:—|-|[<~≈]?\s?-?[\d.,]+(?:\s?\S{1,3})?)$/.test(plano(f[j])))) });
            sigue = false;
            continue;
        }
        if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(r.t)) { sigue = false; continue; }   // ---
        const titulo = /^\s*#{1,6}\s+/.exec(r.t);
        if (titulo) { bloques.push({ tipo: 'titulo', trozos: en(r.a + titulo[0].length, r.b) }); sigue = false; continue; }
        const item = ITEM.exec(r.t);
        if (item) {
            const x = { numero: item[3] ? Number(item[3]) : null, nivel: item[1].length >= 2 ? 1 : 0, trozos: en(r.a + item[0].length, r.b) };
            if (ultimo?.tipo === 'lista' && (x.nivel || !x.numero === !ultimo.items[0].numero)) ultimo.items.push(x); else bloques.push({ tipo: 'lista', items: [x] });
            sigue = true;
            continue;
        }
        const salto = { texto: '\n' }, hueco = r.t.length - r.t.trimStart().length;
        if (sigue && ultimo?.tipo === 'lista') ultimo.items[ultimo.items.length - 1].trozos.push(salto, ...en(r.a + hueco, r.b));
        else if (sigue && ultimo?.tipo === 'parrafo') ultimo.trozos.push(salto, ...en(r.a, r.b));
        else bloques.push({ tipo: 'parrafo', trozos: en(r.a + hueco, r.b) });
        sigue = true;
    }
    return bloques;
}

/** Los pasos en el orden en que se citan, para numerarlos: Map nombre → n. Los de «Cómo lo calculé» llevan el mismo número. */
export function numeroDeCita(texto, pasos) {
    const hay = new Set(pasos.flatMap(p => (p.pasos || []).filter(x => x.ok).map(x => x.nombre)));
    const n = new Map();
    for (const m of texto.matchAll(/\[([a-z0-9_]+(?:\s*,\s*[a-z0-9_]+)*)\]/g)) for (const x of m[1].split(/\s*,\s*/)) if (hay.has(x) && !n.has(x)) n.set(x, n.size + 1);
    return n;
}
