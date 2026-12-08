// PREGUNTAR · entender (v2, 8-dic-2026, docs/visor/86 §8). UNA gramática y UN diccionario, sin IA.
//
//   qué hacer   ver / aislar / ocultar / contar / sumar / colorear / revisar
//   qué medir   cantidad, o la suma de una medida (longitud, área, volumen, peso o una columna numérica)
//   filtros     categoría, nivel (con sus variantes), modelo o disciplina, columna con valor («diámetro 4 pulg»)
//   agrupar     por nivel / modelo / categoría / una columna («por», «cada», «en cada», «según»)
//   revisión    vacío, sin nivel, sin partida, duplicados, niveles mal escritos
//
// NADA SOBRA: cada palabra se usa en una de esas piezas o está en la lista cerrada de RELLENO. Lo que quede (una
// palabra, un número, un verbo) va a `dudas`, y con dudas NO se responde con cifra. Interferencias, geometría y
// normas van a `noPuedo`: se dice que no se calculan.
//
// Las palabras salen del diccionario (sinonimos.js), de los valores del propio frente (categorías, niveles,
// disciplinas, columnas) y de los sinónimos que el usuario haya puesto para el frente. Tolerancia a errores de tipeo
// (texto.js), salvo en números y en el relleno.

import { normalizar, palabras, parecida } from './texto.js';
import {
    GRUPOS_DE_CATEGORIAS, GRUPOS_DE_DISCIPLINAS, ORDENES, CANTIDAD, MEDIDAS, PALABRAS_DE_AGRUPAR, GRUPOS_DE_AGRUPAR,
    REVISIONES, PALABRAS_DE_VACIO, NO_CALCULO, RELLENO, UNIDADES_DE_LONGITUD,
} from './sinonimos.js';
import { numeroDe, partesDeNivel, indiceDeNiveles, resolverNivel } from './niveles.js';

const TRAMO = 5;   // palabras como mucho en un nombre (categoría, columna, nivel)
const GENERICAS_DE_COLUMNA = new Set(['parametro', 'parametros', 'campo', 'campos', 'propiedad', 'propiedades', 'columna']);
const NOMBRES_DE_MODELO = ['modelo', 'modelos', 'archivo', 'archivos', 'disciplina', 'disciplinas', 'especialidad', 'especialidades'];
const RELLENO_COMPUESTO = ['por favor', 'en total', 'cada uno', 'cada una', 'modelo cargado', 'otra vez'];
const FRASES_HECHAS = ['mostrarTodo', 'seleccionado', 'planta'];

/** ¿Coinciden dos listas de palabras, una a una, con tolerancia? Coste total o null. Los números, exactos. */
function coinciden(escritas, forma) {
    if (escritas.length !== forma.length) return null;
    let coste = 0;
    for (let i = 0; i < forma.length; i++) {
        const c = parecida(escritas[i], forma[i]);
        if (c === null) return null;
        coste += c;
    }
    return coste;
}
const formaDe = t => t.split(' ');
const porLargo = lista => [...lista].sort((a, b) => b.length - a.length);

/**
 * El vocabulario de un frente. Se arma una vez por frente (o al cambiar sus valores o sus sinónimos).
 * @param {object} p
 * @param {{propId:string, valores:string[]}} [p.categoria]  valores de Categoría del frente
 * @param {{propId:string, valores:string[]}} [p.nivel]      nombres de nivel del frente
 * @param {{propId:string, valores:string[]}} [p.modelo]     rótulos de disciplina («ST · Estructuras»)
 * @param {string[]} [p.columnas]                            columnas del catálogo («Grupo::Nombre»)
 * @param {Object<string,string[]>} [p.sinonimos]            sinónimos del frente: palabra → valores de categoría
 */
export function crearVocabulario({ categoria = null, nivel = null, modelo = null, columnas = [], sinonimos = {} } = {}) {
    const lex = new Map();   // «forma|rol» → { forma, rol, valores:Set, termino }
    const poner = (forma, rol, valor, extra = {}) => {
        const f = palabras(forma);
        if (!f.length) return;
        const k = `${f.join(' ')}|${rol}`;
        if (!lex.has(k)) lex.set(k, { forma: f, rol, valores: new Set(), ...extra });
        if (valor != null) lex.get(k).valores.add(valor);
    };
    // Categorías: el valor tal cual, sus sinónimos del diccionario y los del frente.
    const cats = categoria?.valores || [];
    for (const val of cats) {
        poner(val, 'categoria', val);
        for (const g of GRUPOS_DE_CATEGORIAS) {
            if (!g.some(t => coinciden(palabras(val), formaDe(t)) === 0)) continue;
            for (const t of g) poner(t, 'categoria', val);
        }
    }
    for (const [palabra, valores] of Object.entries(sinonimos || {})) for (const val of valores) if (cats.includes(val)) poner(palabra, 'categoria', val, { delFrente: true });
    // Formas del diccionario que este frente NO tiene: «no hay columnas», nunca una cifra.
    const yaCategoria = new Set([...lex.values()].filter(e => e.rol === 'categoria').map(e => e.forma.join(' ')));
    for (const g of GRUPOS_DE_CATEGORIAS) g.forEach((t, k) => { if (!yaCategoria.has(palabras(t).join(' '))) poner(t, 'ausente', null, { termino: t, ingles: k === 0 }); });
    // Disciplinas: el código, el nombre y sus sinónimos.
    for (const rotulo of modelo?.valores || []) {
        poner(rotulo, 'modelo', rotulo);
        const codigo = palabras(rotulo)[0];
        for (const g of GRUPOS_DE_DISCIPLINAS) if (g[0] === codigo) for (const t of g) poner(t, 'modelo', rotulo);
    }
    const niveles = indiceDeNiveles(nivel?.valores || []);
    const cols = columnas.map(clave => {
        const nombre = String(clave).includes('::') ? String(clave).split('::').slice(1).join('::') : String(clave);
        return { clave, forma: palabras(nombre), completa: palabras(String(clave).replace('::', ' ')) };
    }).filter(c => c.forma.length);
    return { lex: [...lex.values()].map(e => ({ ...e, valores: [...e.valores] })), niveles, columnas: cols,
        categorias: cats, propIds: { categoria: categoria?.propId ?? null, nivel: nivel?.propId ?? '@nivel', modelo: modelo?.propId ?? '@modelo' } };
}

/**
 * Entiende una frase. Nunca lanza.
 * @param {string} frase
 * @param {object} v  vocabulario de crearVocabulario
 * @param {{ignorar?: string[]}} [op]  palabras que el usuario pidió no tener en cuenta («Responder sin «placas»»)
 */
export function entender(frase, v = crearVocabulario(), { ignorar = [] } = {}) {
    const ps = palabras(frase);
    const uso = ps.map(() => null);
    const libre = (i, j) => i >= 0 && j <= ps.length && i < j && uso.slice(i, j).every(u => u === null);
    const marcar = (i, j, rol) => { for (let k = i; k < j; k++) uso[k] = rol; };
    /** Primer tramo libre que coincide con una frase hecha, desde `desde`. [i, j) o null. */
    const buscar = (texto, desde = 0) => {
        const f = formaDe(texto);
        for (let i = desde; i + f.length <= ps.length; i++) if (libre(i, i + f.length) && coinciden(ps.slice(i, i + f.length), f) !== null) return [i, i + f.length];
        return null;
    };
    const buscarTodas = (texto, fn) => { let h; let desde = 0; while ((h = buscar(texto, desde))) { fn(h); desde = h[1]; } };
    /** La columna más larga que empieza en `pos` (o que termina en `pos` si `alFinal`). { clave, i, j } o null. */
    const columnaEn = (pos, alFinal = false) => {
        let mejor = null;
        for (const c of v.columnas) for (const f of [c.completa, c.forma]) {
            const i = alFinal ? pos - f.length : pos, j = i + f.length;
            if (!libre(i, j)) continue;
            const coste = coinciden(ps.slice(i, j), f);
            if (coste === null) continue;
            if (!mejor || f.length > mejor.j - mejor.i || (f.length === mejor.j - mejor.i && coste < mejor.coste)) mejor = { clave: c.clave, i, j, coste };
        }
        return mejor;
    };

    const r = {
        frase: normalizar(frase), accion: null, tambien: [], medida: null, filtros: [], grupos: [], contarGrupos: false,
        revision: null, ausentes: [], noPuedo: [], dudas: [], ignoradas: [],
    };
    const verbos = [];

    // 0 · Lo que el usuario pidió no tener en cuenta.
    const aIgnorar = new Set(ignorar.flatMap(x => palabras(x)));
    ps.forEach((p, i) => { if (aIgnorar.has(p)) { uso[i] = 'ignorada'; r.ignoradas.push(p); } });

    // 1 · Lo que no se calcula: interferencias, geometría, normas, costos.
    //     Palabras cortas, exactas: con tolerancia «cuenta» pasaba por «cuesta» y una cuenta acababa en «no lo calculo».
    for (const [tema, lista] of NO_CALCULO) for (const t of porLargo(lista)) buscarTodas(t, h => {
        if (ps.slice(...h).some((p, k) => formaDe(t)[k].length < 7 && p !== formaDe(t)[k])) return;
        if (v.columnas.some(c => coinciden(ps.slice(...h), c.forma) === 0)) return;   // «Pendiente» de una tubería es su columna
        marcar(...h, 'noPuedo'); r.noPuedo.push({ tema, escrito: ps.slice(...h).join(' ') });
    });

    // 2 · Órdenes de frase hecha que llevan palabras comunes («muestra todo», «vista en planta», «seleccionado»).
    for (const o of ORDENES.filter(o => FRASES_HECHAS.includes(o.accion))) {
        for (const f of porLargo(o.frases)) buscarTodas(f, h => { marcar(...h, 'accion'); verbos.push(o.accion); });
    }

    // 3 · Revisiones.
    for (const [tipo, frases] of REVISIONES) {
        if (r.revision) break;
        for (const f of porLargo(frases)) { const h = buscar(f); if (h) { marcar(...h, 'revision'); r.revision = { tipo, parametro: null }; break; } }
    }
    if (!r.revision) {
        // «marca vacía», «con la marca vacía», «marca está vacía», «vacío en marca», «sin marca», «parámetro vacío».
        for (const f of porLargo(PALABRAS_DE_VACIO)) {
            const h = buscar(f);
            if (!h) continue;
            let col = columnaEn(h[0], true);
            let antes = h[0];
            while (!col && antes > 0 && ['esta', 'estan', 'es', 'son'].includes(ps[antes - 1]) && uso[antes - 1] === null) { antes--; col = columnaEn(antes, true); }
            let j = h[1];
            while (!col && j < ps.length && ['el', 'la', 'los', 'las', 'de', 'del', 'en', 'su', 'sus'].includes(ps[j])) j++;
            if (!col) col = columnaEn(j);
            const generica = col ? -1 : GENERICAS_DE_COLUMNA.has(ps[h[0] - 1]) ? h[0] - 1 : GENERICAS_DE_COLUMNA.has(ps[j]) ? j : -1;
            if (!col && generica < 0 && ['sin', 'no tiene', 'no tienen'].includes(f)) continue;   // «sin» suelto: no es revisión
            marcar(Math.min(h[0], antes), h[1], 'revision');
            if (col) marcar(col.i, col.j, 'revision');
            if (generica >= 0) marcar(generica, generica + 1, 'revision');
            r.revision = { tipo: 'vacio', parametro: col?.clave ?? null };
            break;
        }
    }

    // 4 · Agrupar: «por nivel», «en cada modelo», «por modelo y categoría», «por marca»; «cuántos modelos».
    const agrupar = g => { if (!r.grupos.some(x => x.tipo === g.tipo && x.clave === g.clave)) r.grupos.push(g.tipo === 'campo' ? { tipo: 'campo', clave: g.clave } : { tipo: g.tipo }); };
    const grupoEn = (i) => {
        for (const [tipo, nombres] of GRUPOS_DE_AGRUPAR) for (const n of nombres) {
            const f = formaDe(n);
            if (libre(i, i + f.length) && coinciden(ps.slice(i, i + f.length), f) !== null) return { tipo, i, j: i + f.length };
        }
        const col = columnaEn(i);
        return col ? { tipo: 'campo', clave: col.clave, i: col.i, j: col.j } : null;
    };
    for (const pal of PALABRAS_DE_AGRUPAR) {
        buscarTodas(pal, h => {
            let k = h[1];
            while (k < ps.length && ['el', 'la', 'los', 'las', 'su', 'sus'].includes(ps[k]) && uso[k] === null) k++;
            const g = grupoEn(k);
            if (!g) return;
            marcar(h[0], g.j, 'grupo'); agrupar(g);
            let n = g.j;   // «… y categoría», «…, modelo y categoría»
            while (n < ps.length && ['y', 'e'].includes(ps[n]) && uso[n] === null) {
                const otro = grupoEn(n + 1);
                if (!otro) break;
                marcar(n, otro.j, 'grupo'); agrupar(otro); n = otro.j;
            }
        });
    }
    ps.forEach((p, i) => {   // «cuántos modelos (hay)», «cuántos niveles»: contar los grupos
        if (!['cuantos', 'cuantas'].includes(p) || i + 1 >= ps.length || uso[i + 1] !== null) return;
        const g = grupoEn(i + 1);
        if (!g || g.tipo === 'campo') return;
        marcar(g.i, g.j, 'grupo'); agrupar(g); r.contarGrupos = true;
    });

    // 5 · Niveles: «nivel 1», «NIVLE 1», «primer nivel», «3er piso», «n2», «nivel sótano», «sótano 1», «niveles 1 y 2».
    const filtrarNivel = (valores, escrito) => {
        let f = r.filtros.find(x => x.tipo === 'nivel');
        if (!f) r.filtros.push(f = { tipo: 'nivel', propId: v.propIds.nivel, valores: [], escrito: [], noEncontrado: [] });
        if (valores.length) { for (const x of valores) if (!f.valores.includes(x)) f.valores.push(x); }
        else f.noEncontrado.push(escrito);
        f.escrito.push(escrito);
    };
    for (let i = 0; i < ps.length; i++) {
        if (uso[i] !== null) continue;
        for (let largo = Math.min(4, ps.length - i); largo >= 1; largo--) {
            if (!libre(i, i + largo)) continue;
            const tramo = ps.slice(i, i + largo);
            const partes = partesDeNivel(tramo);
            if (!partes.generico) continue;                                        // hace falta «nivel», «piso», «n2»…
            if (!partes.numeros.length && !partes.palabras.length) continue;
            if (partes.numeros.length > 1 || partes.palabras.some(p => RELLENO.has(p) || p === 'y')) continue;
            const valores = resolverNivel(partes, v.niveles);
            if (!valores.length && partes.palabras.length) continue;              // «nivel techo» que no existe: más corto
            marcar(i, i + largo, 'nivel'); filtrarNivel(valores, tramo.join(' '));
            let k = i + largo;   // «niveles 1 y 2», «nivel 1, 2 y 3»
            while (k + 1 < ps.length && ['y', 'e', 'o'].includes(ps[k]) && numeroDe(ps[k + 1]) !== null && uso[k] === null && uso[k + 1] === null) {
                const otro = { ...partes, numeros: [numeroDe(ps[k + 1])] };
                marcar(k, k + 2, 'nivel'); filtrarNivel(resolverNivel(otro, v.niveles), `${tramo.filter(p => numeroDe(p) === null).join(' ')} ${ps[k + 1]}`.trim()); k += 2;
            }
            break;
        }
    }

    // 6 · Columna con valor («diámetro 4 pulgadas», «marca c-1») y medida suelta («de 4 pulgadas», «110 mm»).
    for (let i = 0; i < ps.length; i++) {
        if (uso[i] !== null || !/^\d+([.,]\d+)?$/.test(ps[i])) continue;
        const n = Number(ps[i].replace(',', '.'));
        const unidad = i + 1 < ps.length && uso[i + 1] === null && ps[i + 1] in UNIDADES_DE_LONGITUD ? ps[i + 1] : null;
        let k = i;
        while (k > 0 && ['de', 'del', '=', 'igual', 'a', 'es'].includes(ps[k - 1]) && uso[k - 1] === null) k--;
        let col = columnaEn(k, true);
        // «volumen de 7 vigas»: una columna que es una medida, con un número sin unidad ni «=»/«igual a», no es un filtro.
        const comparador = ps.slice(col ? col.j : i, i).some(p => ['=', 'igual', 'es'].includes(p));
        if (col && !unidad && !comparador && col.j - col.i === 1 && MEDIDAS.some(m => m.formas.includes(ps[col.i]) || parecida(ps[col.i], m.alias) === 0)) col = null;
        const fin = unidad ? i + 2 : i + 1;
        if (col) { marcar(col.i, fin, 'filtro'); r.filtros.push({ tipo: 'valor', clave: col.clave, num: n, unidad, escrito: ps.slice(col.i, fin).join(' ') }); }
        else if (unidad) { marcar(i, fin, 'filtro'); r.filtros.push({ tipo: 'medida', num: n, unidad, escrito: ps.slice(i, fin).join(' ') }); }
    }
    for (let i = 0; i < ps.length; i++) {   // «marca c-1», «código 06.02.01»: un código con dígito y guion o punto tras una columna
        if (uso[i] !== null || !/\d/.test(ps[i]) || !/[-.]/.test(ps[i])) continue;
        const col = columnaEn(i, true);
        if (col) { marcar(col.i, i + 1, 'filtro'); r.filtros.push({ tipo: 'valor', clave: col.clave, texto: ps[i], escrito: ps.slice(col.i, i + 1).join(' ') }); }
    }

    // 7 · Qué medir: una medida (longitud, área, volumen, peso) o la cantidad.
    for (const { alias, formas } of MEDIDAS) {
        if (r.medida) break;
        for (const f of porLargo(formas)) {
            const h = buscar(f);
            if (!h || coinciden(ps.slice(...h), formaDe(f)) > 1) continue;   // «columns» no es «volumen» (2 cambios)
            marcar(...h, 'medida');
            const candidatas = v.columnas.filter(c => c.forma.length === 1 && parecida(c.forma[0], alias) === 0);
            const elegida = candidatas.find(c => /^(cotas|dimensions|dimensiones)::/i.test(c.clave)) || candidatas[0];
            r.medida = { tipo: 'campo', alias, clave: elegida?.clave ?? null };
            break;
        }
    }
    for (const f of porLargo(CANTIDAD)) buscarTodas(f, h => { marcar(...h, 'medida'); if (!r.medida) r.medida = { tipo: 'cantidad' }; });

    // 8 · Qué hacer: los verbos.
    for (const o of ORDENES) {
        if (FRASES_HECHAS.includes(o.accion)) continue;
        for (const f of porLargo(o.frases)) buscarTodas(f, h => { marcar(...h, 'accion'); verbos.push(o.accion); });
    }

    // 9 · Nombres: categorías, disciplinas, niveles por su nombre, y categorías que el frente no tiene.
    const PRIORIDAD = { categoria: 0, modelo: 1, nivelNombrado: 2, ausente: 3 };
    const entradasNivel = v.niveles.nombres.filter(x => x.partes.palabras.length && !x.partes.numeros.length)
        .map(x => ({ forma: x.partes.palabras, rol: 'nivelNombrado', valores: resolverNivel(x.partes, v.niveles) }));
    const entradas = [...v.lex, ...entradasNivel];
    for (let largo = TRAMO; largo >= 1; largo--) {
        for (let i = 0; i + largo <= ps.length; i++) {
            if (!libre(i, i + largo)) continue;
            const tramo = ps.slice(i, i + largo);
            if (largo === 1 && RELLENO.has(tramo[0])) continue;
            let mejor = null;
            for (const e of entradas) {
                if (e.forma.length !== largo) continue;
                const coste = coinciden(tramo, e.forma);
                if (coste === null) continue;
                const p = PRIORIDAD[e.rol];
                if (!mejor || coste < mejor.coste || (coste === mejor.coste && p < mejor.p)) mejor = { coste, p, rol: e.rol, lista: [e] };
                else if (coste === mejor.coste && p === mejor.p) mejor.lista.push(e);
            }
            if (!mejor) continue;
            const escrito = tramo.join(' ');
            marcar(i, i + largo, mejor.rol);
            if (mejor.rol === 'ausente') { const t = (mejor.lista.find(e => !e.ingles) || mejor.lista[0]).termino;   // «columas» → «columnas», no «columns»
                if (!r.ausentes.includes(t)) r.ausentes.push(t); continue; }
            if (mejor.rol === 'nivelNombrado') { filtrarNivel([...new Set(mejor.lista.flatMap(e => e.valores))], escrito); continue; }
            const tipo = mejor.rol;
            let f = r.filtros.find(x => x.tipo === tipo);
            if (!f) r.filtros.push(f = { tipo, propId: v.propIds[tipo], valores: [], escrito: [] });
            for (const e of mejor.lista) for (const x of e.valores) if (!f.valores.includes(x)) f.valores.push(x);
            f.escrito.push(escrito);
            if (mejor.lista.some(e => e.delFrente)) f.delFrente = true;
            if (tipo === 'modelo') {   // «los modelos de estructuras»: «modelos» va con la disciplina
                let k = i - 1;
                while (k >= 0 && ['de', 'del', 'los', 'las', 'el', 'la'].includes(ps[k]) && uso[k] === null) k--;
                if (k >= 0 && uso[k] === null && NOMBRES_DE_MODELO.some(n => parecida(ps[k], n) === 0)) marcar(k, k + 1, 'modelo');
            }
        }
    }

    // 10 · Una columna suelta es el campo cuando se suma o se colorea («suma el peso de barra»).
    if ((verbos.includes('sumar') || verbos.includes('colorear')) && !r.medida?.clave) {
        for (let i = 0; i < ps.length && !r.medida?.clave; i++) {
            const col = uso[i] === null ? columnaEn(i) : null;
            if (col) { marcar(col.i, col.j, 'medida'); r.medida = { tipo: 'campo', alias: null, clave: col.clave }; }
        }
    }

    // 11 · Relleno: la lista cerrada, sin tolerancia.
    for (const f of RELLENO_COMPUESTO) buscarTodas(f, h => marcar(...h, 'relleno'));
    ps.forEach((p, i) => { if (uso[i] === null && (RELLENO.has(p) || p === 'por' || p === 'cada')) uso[i] = 'relleno'; });

    // 12 · Lo que sobra son dudas: tramos seguidos de palabras sin usar.
    for (let i = 0; i < ps.length; i++) {
        if (uso[i] !== null) continue;
        let j = i;
        while (j < ps.length && uso[j] === null) j++;
        r.dudas.push({ escrito: ps.slice(i, j).join(' '), numero: ps.slice(i, j).some(p => /\d/.test(p)) });
        i = j;
    }

    // La acción.
    const orden = ORDENES.map(o => o.accion);
    const unicos = [...new Set(verbos)].sort((a, b) => orden.indexOf(a) - orden.indexOf(b));
    let accion = unicos[0] ?? null;
    let tambien = unicos.slice(1);
    if (r.revision) { if (accion && accion !== 'revisar') tambien.unshift(accion); accion = 'revisar'; }
    else if (r.medida?.tipo === 'campo' && (accion === null || ['contar', 'aislar', 'revisar'].includes(accion))) {
        if (accion === 'aislar') tambien.unshift('aislar');
        accion = 'sumar';
    } else if (accion === 'sumar' && !r.medida) r.medida = { tipo: 'campo', alias: null, clave: null };
    if (accion === 'revisar' && !r.revision) accion = null;
    if (accion === 'aislar' && tambien.includes('contar')) { accion = 'contar'; tambien.unshift('aislar'); }
    if (!accion && (r.filtros.length || r.grupos.length || r.medida || r.ausentes.length)) accion = 'contar';
    tambien = [...new Set(tambien)].filter(x => x !== accion && !(accion === 'sumar' && x === 'contar') && !(accion === 'revisar' && x === 'contar'));
    r.tambien = tambien;
    r.accion = r.noPuedo.length ? 'noPuedo' : (accion ?? 'nada');
    r.uso = ps.map((p, i) => [p, uso[i]]);
    return r;
}
