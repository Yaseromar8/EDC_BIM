// PREGUNTAR · entender (v2, 8-dic-2026, docs/visor/86 §8). UNA gramática y UN diccionario, sin IA.
//
//   qué hacer   ver / aislar / ocultar / contar / sumar / colorear / revisar / quitar colores
//   qué medir   cantidad, o la suma de una medida (longitud, área, volumen, peso o una columna numérica)
//   filtros     categoría, nivel (con sus variantes), modelo o disciplina, columna con valor («diámetro 4 pulg»),
//               comparación («volumen mayor a 2 m3», «entre 1 y 2 m»), texto en una columna («revisar en comentarios»),
//               con dato en una columna, texto en el nombre o el tipo («65x65»); cualquiera, negado («que no son de…»)
//   agrupar     por nivel / modelo / categoría / tipo / familia / una columna («por», «cada», «qué tipos… hay»)
//   ordenar     «qué nivel tiene más…», «las 10 columnas de mayor volumen»
//   porcentaje  «qué porcentaje de los elementos no tiene nivel»: lo que va antes de «que/no/es/son…» es el total
//   revisión    vacío, sin nivel, sin partida, duplicados, repetidos entre modelos, niveles mal escritos
//   sin repetir «sin repetidos»: cuenta y suma quitando las copias de un elemento que está en dos modelos
//   catálogo    «qué parámetros tienen las columnas», «qué valores toma la marca»
//   seguir      «¿y en el segundo nivel?», «aíslalas»: sobre la pregunta anterior (continuar)
//   dos órdenes «aísla las columnas del piso 4 y píntalas de rojo»: la segunda sobre el resultado de la primera
//   pantalla    «de lo aislado», «lo seleccionado», «estos», «ellas», «este mismo tipo»: los elementos que tiene el visor
//               (o la respuesta anterior) en ese momento; quien pregunta los pone con resolverReferencias (pantalla.js)
//   manos       seleccionar, acercar, corte por nivel, quitar el corte, volver a la vista anterior, «qué estoy viendo»
//   escribir    «borra los muros», «mueve…»: Preguntar solo lee (pideEscribir). Sin cifra.
//
// NADA SOBRA: cada palabra se usa en una de esas piezas o está en la lista cerrada de RELLENO. Lo que quede (una
// palabra, un número, un verbo) va a `dudas`, y con dudas NO se responde con cifra. Interferencias, geometría y
// normas van a `noPuedo`: se dice que no se calculan.
//
// Las palabras salen del diccionario (sinonimos.js), de los valores del propio frente (categorías, niveles,
// disciplinas, columnas) y de los sinónimos que el usuario haya puesto para el frente. Tolerancia a errores de tipeo
// (texto.js), salvo en números, en el relleno y en las palabras de la gramática nueva (comparar, ordenar, negar).

import { normalizar, palabras, parecida, singular } from './texto.js';
import {
    GRUPOS_DE_CATEGORIAS, GRUPOS_DE_DISCIPLINAS, ORDENES, CANTIDAD, MEDIDAS, PALABRAS_DE_AGRUPAR, GRUPOS_DE_AGRUPAR,
    REVISIONES, PALABRAS_DE_VACIO, NO_CALCULO, RELLENO, UNIDADES_DE_LONGITUD, GENERICAS_DE_DATO, COLUMNAS_COMUNES,
    ESTANDAR, NEGACIONES, PUENTE_DE_NEGACION, COMPARADORES, UNIDADES_DE_COMPARAR, ORDEN, PORCENTAJE, DONDE, CATALOGO,
    VERBOS_CON_PRONOMBRE, DEMOSTRATIVOS, COLORES, SIN_REPETIDOS, REFERENCIAS, NOMBRE_DE_REFERENCIA, PRONOMBRES, PREGUNTA_POR_SELECCION,
    MISMO, IGUAL_A_ESTE, ESCRITURA,
} from './sinonimos.js';
import { numeroDe, partesDeNivel, indiceDeNiveles, resolverNivel } from './niveles.js';

const TRAMO = 5;   // palabras como mucho en un nombre (categoría, columna, nivel)
const GENERICAS_DE_COLUMNA = new Set(['parametro', 'parametros', 'campo', 'campos', 'propiedad', 'propiedades', 'columna']);
const NOMBRES_DE_MODELO = ['modelo', 'modelos', 'archivo', 'archivos', 'disciplina', 'disciplinas', 'especialidad', 'especialidades'];
const RELLENO_COMPUESTO = ['por favor', 'en total', 'cada uno', 'cada una', 'de cada uno', 'de cada una', 'modelo cargado', 'otra vez'];
const FRASES_HECHAS = ['quitarColores', 'mostrarTodo', 'seleccionado', 'vistaAnterior', 'quitarCorte', 'corte', 'queVeo', 'planta'];
const EXACTAS = ['vistaAnterior', 'quitarCorte', 'corte', 'queVeo'];   // «corto» no es «corte»
/** Acciones que se hacen solo en el visor: no cuentan nada y no siguen a la pregunta anterior. */
export const SOLO_DEL_VISOR = ['vistaAnterior', 'quitarCorte', 'corte', 'queVeo', 'quitarColores', 'mostrarTodo', 'planta'];
const MANOS_SOBRE_ELEMENTOS = ['aislar', 'seleccionar', 'acercar'];
const ARTICULOS = ['el', 'la', 'los', 'las', 'su', 'sus'];
// Contiene / con dato. «que tengan X en comentarios», «comentarios que digan X», «que tengan comentarios».
const VERBOS_DE_TENER = ['tengan', 'tenga', 'tiene', 'tienen', 'lleven', 'lleve', 'lleva', 'llevan'];
const VERBOS_DE_DECIR = ['contengan', 'contenga', 'contiene', 'contienen', 'digan', 'diga', 'dice', 'dicen'];
// Porcentaje: lo que va antes de una de estas palabras es el total; lo que va después, la parte.
const FRONTERA = new Set(['que', 'tiene', 'tienen', 'tenga', 'tengan', 'no', 'es', 'son', 'esta', 'estan', 'con', 'sin', 'pertenece',
    'pertenecen', 'lleva', 'llevan']);
const ADJETIVOS_DE_ORDEN = { largo: ['longitud', 'desc'], larga: ['longitud', 'desc'], largos: ['longitud', 'desc'], largas: ['longitud', 'desc'],
    corto: ['longitud', 'asc'], corta: ['longitud', 'asc'], cortos: ['longitud', 'asc'], cortas: ['longitud', 'asc'],
    pesado: ['peso', 'desc'], pesada: ['peso', 'desc'], pesados: ['peso', 'desc'], pesadas: ['peso', 'desc'],
    liviano: ['peso', 'asc'], liviana: ['peso', 'asc'], livianos: ['peso', 'asc'], livianas: ['peso', 'asc'] };
const PRIMEROS = ['primeros', 'primeras', 'primero', 'primera', 'top'];
const ES_NUMERO = /^\d+([.,]\d+)?$/;
const ENTERO = /^\d+$/;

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
const exacta = (escritas, forma) => escritas.length === forma.length && escritas.every((p, k) => p === forma[k]);

/** «aíslalas» → { accion:'aislar', pronombre:true }; «aíslame» → { accion:'aislar', pronombre:false }; o null. */
export function enclitico(p) {
    const m = /^(.+?)(me|nos)?(lo|la|los|las)?$/.exec(p);
    if (!m || (!m[2] && !m[3])) return null;
    const accion = VERBOS_CON_PRONOMBRE[m[1]];
    return accion ? { accion, pronombre: !!m[3] } : null;
}

/**
 * ¿Pide cambiar el modelo? El verbo escrito («borra», «muévelos»), o null. Se mira ANTES que nada: con la tolerancia a
 * errores, «borra» pasaba por «barras» y contaba acero (prueba del dueño, 11-dic-2026). «Borra los colores», «mueve la
 * cámara» son de la vista, no del modelo.
 */
export function pideEscribir(frase) {
    const ps = palabras(frase);
    if (ps.some(p => ESCRITURA.deLaVista.includes(p))) return null;
    for (const [i, p] of ps.entries()) {
        if (ESCRITURA.ordenes.includes(p)) return p;
        const m = /^(.+?)(?:me|nos|les|le)?(?:lo|la|los|las)$/.exec(p);
        if (m && (ESCRITURA.ordenes.includes(m[1]) || ESCRITURA.infinitivos.includes(m[1]))) return p;
        if (ESCRITURA.infinitivos.includes(p) && (i === 0 || ESCRITURA.antesDelInfinitivo.includes(ps[i - 1]))) return p;
    }
    return null;
}

/**
 * «pinta de rojo las columnas repetidas y de amarillo las vigas sin partida» → ['pinta de rojo las columnas repetidas',
 * 'pinta de amarillo las vigas sin partida']; también «pinta las columnas de rojo y las vigas de azul». null: no son
 * varios colores.
 */
export function variosColores(frase) {
    const ps = palabras(frase);
    const v = ps.findIndex(p => ['pinta', 'pintar', 'pintame', 'colorea', 'colorear', 'coloreame'].includes(p));
    if (v < 0) return null;
    const colores = ps.map((p, i) => (i > v && COLORES.some(([, , formas]) => formas.includes(p)) ? i : -1)).filter(i => i >= 0);
    if (colores.length < 2) return null;
    const nexo = ['de', 'en', 'con', 'color', 'y', 'e', 'a'];
    const delante = ps.slice(v + 1, colores[0]).every(p => nexo.includes(p));   // el color va antes de lo que se pinta
    const tramos = [];
    for (const [n, c] of colores.entries()) {
        let a = delante ? c + 1 : (n ? colores[n - 1] + 1 : v + 1);
        let b = delante ? (colores[n + 1] ?? ps.length) : c;
        while (a < b && ['y', 'e', ...(delante ? ['a'] : [])].includes(ps[a])) a++;
        while (b > a && nexo.includes(ps[b - 1])) b--;
        if (b <= a) return null;   // un color sin nada que pintar: no se adivina
        tramos.push(`pinta de ${ps[c]} ${ps.slice(a, b).join(' ')}`);
    }
    return tramos;
}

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
    // Columnas por su nombre común («tipo» → Nombre de tipo, Type Name…): solo las que el frente tiene.
    const hay = new Set(columnas);
    const comunes = COLUMNAS_COMUNES.map(c => ({ ...c, formas: c.formas.map(formaDe), claves: c.claves.filter(k => k.startsWith('@') || hay.has(k)) }))
        .filter(c => c.claves.length);
    return { lex: [...lex.values()].map(e => ({ ...e, valores: [...e.valores] })), niveles, columnas: cols, comunes,
        categorias: cats, disciplinas: [...(modelo?.valores || [])], propIds: { categoria: categoria?.propId ?? null, nivel: nivel?.propId ?? '@nivel', modelo: modelo?.propId ?? '@modelo' } };
}

/** Lo explícito de una frase que decide la acción: los verbos, la revisión y la medida. */
function decidir(r, verbos) {
    const orden = ORDENES.map(o => o.accion);
    const unicos = [...new Set(verbos)].sort((a, b) => orden.indexOf(a) - orden.indexOf(b));
    let accion = unicos[0] ?? null;
    let tambien = unicos.slice(1);
    if (r.catalogo?.tipo === 'parametros') { if (accion) tambien.unshift(accion); accion = 'catalogo'; }
    else if (r.revision) { if (accion && accion !== 'revisar') tambien.unshift(accion); accion = 'revisar'; }
    else if (r.medida?.tipo === 'campo' && (accion === null || ['contar', 'revisar', ...MANOS_SOBRE_ELEMENTOS].includes(accion))) {
        if (MANOS_SOBRE_ELEMENTOS.includes(accion)) tambien.unshift(accion);
        accion = 'sumar';
    } else if (accion === 'sumar' && !r.medida) r.medida = { tipo: 'campo', alias: null, clave: null };
    if (accion === 'revisar' && !r.revision) accion = null;
    if (MANOS_SOBRE_ELEMENTOS.includes(accion) && tambien.includes('contar')) { tambien.unshift(accion); accion = 'contar'; }
    if (!accion && (r.filtros.length || r.grupos.length || r.medida || r.ausentes.length || r.porcentaje || r.orden)) accion = 'contar';
    tambien = [...new Set(tambien)].filter(x => x !== accion && !(accion === 'sumar' && x === 'contar') && !(accion === 'revisar' && x === 'contar'));
    r.tambien = tambien;
    r.accion = r.noPuedo.length ? 'noPuedo' : (accion ?? 'nada');
    r.verbos = unicos;
    return r;
}

/** ¿Dónde se corta «X y píntalos de rojo»? El índice de la «y», o -1. Solo si tras la «y» viene una orden. */
function corteDeDosOrdenes(ps) {
    const verbosSueltos = new Set(ORDENES.filter(o => ['aislar', 'ocultar', 'colorear', 'sumar', 'seleccionar', 'acercar'].includes(o.accion))
        .flatMap(o => o.frases).filter(f => !f.includes(' ') && !['ver', 'solo', 'show', 'colores'].includes(f)));
    for (let i = 1; i < ps.length - 1; i++) {
        if (!['y', 'e', 'luego', 'despues'].includes(ps[i])) continue;
        const sig = ps[i + 1];
        if (enclitico(sig)?.pronombre || verbosSueltos.has(sig)) return i;
    }
    return -1;
}

/**
 * Entiende una frase. Nunca lanza.
 * @param {string} frase
 * @param {object} v  vocabulario de crearVocabulario
 * @param {{ignorar?: string[]}} [op]  palabras que el usuario pidió no tener en cuenta («Responder sin «placas»»)
 */
export function entender(frase, v = crearVocabulario(), { ignorar = [], sinCorte = false } = {}) {
    const ps = palabras(frase);
    // Dos órdenes en una frase: la segunda actúa sobre el resultado de la primera.
    const corte = sinCorte ? -1 : corteDeDosOrdenes(ps);
    if (corte > 0) {
        const a = entender(ps.slice(0, corte).join(' '), v, { ignorar, sinCorte: true });
        const b = entender(ps.slice(corte + 1).join(' '), v, { ignorar, sinCorte: true });
        if (!b.filtros.some(f => f.tipo === 'categoria') && a.accion !== 'noPuedo' && b.accion !== 'noPuedo') {
            const r = continuar(a, b, { enLaMismaFrase: true });
            r.frase = normalizar(frase);
            r.uso = [...a.uso, [ps[corte], 'relleno'], ...b.uso];
            return r;
        }
    }
    const uso = ps.map(() => null);
    const libre = (i, j) => i >= 0 && j <= ps.length && i < j && uso.slice(i, j).every(u => u === null);
    const marcar = (i, j, rol) => { for (let k = i; k < j; k++) uso[k] = rol; };
    /** Primer tramo libre que coincide con una frase hecha, desde `desde`. [i, j) o null. */
    const buscar = (texto, desde = 0, sinTolerancia = false) => {
        const f = formaDe(texto);
        for (let i = desde; i + f.length <= ps.length; i++) {
            if (!libre(i, i + f.length)) continue;
            const tramo = ps.slice(i, i + f.length);
            if (sinTolerancia ? exacta(tramo, f) : coinciden(tramo, f) !== null) return [i, i + f.length];
        }
        return null;
    };
    const buscarTodas = (texto, fn, sinTolerancia = false) => { let h; let desde = 0; while ((h = buscar(texto, desde, sinTolerancia))) { fn(h); desde = h[1]; } };
    /** La columna más larga que empieza en `pos` (o que termina en `pos` si `alFinal`). { clave, i, j } o null. */
    const columnaEn = (pos, alFinal = false) => {
        let mejor = null;
        for (const c of v.columnas) for (const f of [c.completa, c.forma]) {
            const i = alFinal ? pos - f.length : pos, j = i + f.length;
            if (!libre(i, j)) continue;
            if (ps.slice(i, j).some(p => p in ORDEN)) continue;   // «mayor» no es la columna «Lmayor»
            const coste = coinciden(ps.slice(i, j), f);
            if (coste === null) continue;
            if (!mejor || f.length > mejor.j - mejor.i || (f.length === mejor.j - mejor.i && coste < mejor.coste)) mejor = { clave: c.clave, i, j, coste };
        }
        return mejor;
    };
    /** Una columna por su nombre común («tipo», «familia», «comentarios») o por el suyo. { clave, candidatas, nombre, i, j }. */
    const columnaComunEn = (pos, alFinal = false, soloComunes = false) => {
        let mejor = null;
        for (const c of v.comunes || []) for (const f of c.formas) {
            const i = alFinal ? pos - f.length : pos, j = i + f.length;
            if (!libre(i, j) || coinciden(ps.slice(i, j), f) === null) continue;
            if (!mejor || f.length > mejor.j - mejor.i) mejor = { clave: c.claves[0], candidatas: c.claves, nombre: c.nombre, plural: c.plural, i, j };
        }
        const col = soloComunes ? null : columnaEn(pos, alFinal);
        if (col && (!mejor || col.j - col.i > mejor.j - mejor.i)) return col;
        return mejor;
    };
    const esColumnaDeNivel = clave => /::(nivel|level|nivel base|base level|restriccion de base|restricción de base|nivel de referencia|reference level)$/i.test(clave);
    const saltar = (k, lista) => { while (k < ps.length && lista.includes(ps[k]) && uso[k] === null) k++; return k; };

    const r = {
        frase: normalizar(frase), accion: null, tambien: [], medida: null, filtros: [], grupos: [], contarGrupos: false,
        revision: null, ausentes: [], noPuedo: [], dudas: [], ignoradas: [], orden: null, porcentaje: null, catalogo: null,
        color: null, seguimiento: null, donde: false, sinRepetidos: false,
    };
    const verbos = [];
    const referencias = [];   // los filtros de «lo que hay en pantalla», para negarlos cuando se sepan las negaciones

    // 0 · Lo que el usuario pidió no tener en cuenta.
    const aIgnorar = new Set(ignorar.flatMap(x => palabras(x)));
    ps.forEach((p, i) => { if (aIgnorar.has(p)) { uso[i] = 'ignorada'; r.ignoradas.push(p); } });

    // 0.1 · Seguir la pregunta anterior: «¿y en el segundo nivel?», «aíslalas», «píntalos de rojo».
    if (ps.length > 1 && ['y', 'e'].includes(ps[0]) && uso[0] === null) { marcar(0, 1, 'seguimiento'); r.seguimiento = 'fuerte'; }
    ps.forEach((p, i) => {
        if (uso[i] !== null || ORDENES.some(o => o.frases.includes(p))) return;
        const e = enclitico(p);
        if (!e) return;
        marcar(i, i + 1, 'accion'); verbos.push(e.accion);
        if (e.pronombre) r.seguimiento = 'fuerte';
    });

    // 0.15 · Lo que hay en pantalla: «de este mismo tipo», «de lo aislado», «a ellas». Antes que los verbos: «aisladas» no
    //        es «aísla». «Estas columnas» (con su nombre detrás) no señala: lo decide el paso 11, como siempre.
    const ponerReferencia = (f, desde, hasta) => { marcar(desde, hasta, 'referencia'); const x = { ...f, escrito: ps.slice(desde, hasta).join(' '), i: desde }; r.filtros.push(x); referencias.push(x); };
    const columnaComun = nombre => { const c = v.comunes?.find(x => x.nombre === nombre && x.claves.length); return c ? { clave: c.claves[0], candidatas: c.claves } : {}; };
    for (const f of porLargo(IGUAL_A_ESTE)) {
        const h = buscar(f, 0, true);
        if (!h) continue;
        const tipo = COLUMNAS_COMUNES.find(c => c.nombre === 'tipo');
        ponerReferencia({ tipo: 'mismo', nombre: tipo.nombre, ...columnaComun(tipo.nombre), de: '@seleccion' }, ...h);
        break;
    }
    for (let i = 0; i < ps.length; i++) {   // «(de) (este|el) mismo tipo (que el seleccionado)», «este nivel»
        const propio = MISMO.includes(ps[i]);
        if (uso[i] !== null || !(propio || ['este', 'esta'].includes(ps[i]))) continue;
        let que = null;
        for (const [nombre, formas] of [['nivel', ['nivel', 'piso']], ...(propio ? [['categoria', ['categoria']], ['disciplina', ['disciplina', 'especialidad']],
            ...COLUMNAS_COMUNES.map(c => [c.nombre, c.formas.filter(f => !f.endsWith('s') || f === 'type')])] : [])]) {
            for (const f of formas) { const fo = formaDe(f); if ((!que || fo.length > que.largo) && libre(i + 1, i + 1 + fo.length) && coinciden(ps.slice(i + 1, i + 1 + fo.length), fo) !== null) que = { nombre, largo: fo.length }; }
        }
        if (!que) continue;
        let desde = i, hasta = i + 1 + que.largo;
        while (desde > 0 && uso[desde - 1] === null && ['de', 'del', 'este', 'esta', 'el', 'la', 'en', 'al'].includes(ps[desde - 1])) desde--;
        for (const cola of ['que el elemento seleccionado', 'que lo seleccionado', 'que el seleccionado', 'que la seleccionada', 'que este', 'que esta', 'que el', 'que la'])
            if (exacta(ps.slice(hasta, hasta + formaDe(cola).length), formaDe(cola)) && libre(hasta, hasta + formaDe(cola).length)) { hasta += formaDe(cola).length; break; }
        ponerReferencia({ tipo: 'mismo', nombre: que.nombre, ...columnaComun(que.nombre), de: '@seleccion' }, desde, hasta);
    }
    if (!PREGUNTA_POR_SELECCION.some(f => buscar(f)) && !ORDENES.find(o => o.accion === 'queVeo').frases.some(f => buscar(f, 0, true))) {
        for (const [ref, formas] of REFERENCIAS) for (const f of porLargo(formas)) {
            const h = buscar(f, 0, !f.includes(' '));
            if (!h || referencias.some(x => x.de === ref)) continue;
            // «los pintados de rojo»: solo los de ese color.
            const color = ref === '@pintado' && ['de', 'en'].includes(ps[h[1]]) ? COLORES.find(([, , fs]) => fs.includes(ps[h[1] + 1])) : null;
            ponerReferencia({ tipo: 'claves', de: color ? `${ref}:${color[0]}` : ref, claves: [], origen: NOMBRE_DE_REFERENCIA[ref] + (color ? ` de ${color[0]}` : '') }, h[0], color ? h[1] + 2 : h[1]);
        }
    }
    // Pronombre suelto: «de estos», «a ellas», «entre esos», «pinta esos de rojo», «muestra solo estos».
    const NO_ES_NOMBRE = new Set(['que', 'de', 'del', 'no', 'sin', 'con', 'por', 'en', 'y', 'e', 'tienen', 'tiene', 'hay', 'estan', 'son', 'cuantos', 'cuantas', 'cual', 'cuales', 'a']);
    ps.forEach((p, i) => {
        if (uso[i] !== null || referencias.length) return;
        const ref = Object.keys(PRONOMBRES).find(k => PRONOMBRES[k].includes(p));
        if (!ref) return;
        const sig = ps[i + 1], previa = ps[i - 1];
        if (sig !== undefined && !NO_ES_NOMBRE.has(sig) && !COLORES.some(([, , fs]) => fs.includes(sig)) && !(['de', 'entre'].includes(previa) && uso[i - 1] === null)) return;
        // «solo los de…», «esos del nivel 2»: sin «de», «a» ni «entre» delante sigue siendo continuar la pregunta.
        if (!['de', 'a', 'entre', 'con', 'sobre', 'en'].includes(previa) && sig !== undefined && ['de', 'del', 'en', 'por', 'que', 'y', 'con'].includes(sig) && !COLORES.some(([, , fs]) => fs.includes(ps[i + 2]))) return;
        if (p === 'este' && sig !== undefined) return;
        ponerReferencia({ tipo: 'claves', de: ref, claves: [], origen: `${p}` }, i, i + 1);
    });

    // 0.2 · Texto o dato en una columna (antes de «contiene», que también es geometría).
    const textoEn = (i) => {   // un texto entre comillas que empieza en i → [i, j) del contenido, o null
        if (ps[i] !== '"') return null;
        let j = i + 1;
        while (j < ps.length && ps[j] !== '"') j++;
        return j < ps.length && j > i + 1 ? [i + 1, j] : null;
    };
    const negadoAntes = i => (i > 0 && ps[i - 1] === 'no' && uso[i - 1] === null ? i - 1 : -1);
    const ponerTexto = (f, desde, hasta, no) => {
        marcar(desde, hasta, 'filtro');
        if (no >= 0) { marcar(no, no + 1, 'negacion'); f.negado = true; }
        r.filtros.push({ ...f, i: no >= 0 ? no : desde });
    };
    for (let i = 0; i < ps.length; i++) {
        if (uso[i] !== null) continue;
        // A · «que tengan X en comentarios», «que digan X en comentarios», «con "X" en comentarios»
        if ([...VERBOS_DE_TENER, ...VERBOS_DE_DECIR, 'con'].includes(ps[i])) {
            const comillas = textoEn(i + 1);
            const t0 = comillas ? comillas[0] : i + 1;
            let t1 = comillas ? comillas[1] : -1;
            // Sin comillas, UNA palabra (o «información», «datos»…): varias palabras sueltas se tragarían las que sobran.
            if (!comillas) { if (ps[i] === 'con') continue; for (let k = i + 1; k < Math.min(ps.length, i + 3); k++) if (ps[k] === 'en') { t1 = k; break; } }
            if (t1 <= t0 || (!comillas && (t1 - t0 > 1 || RELLENO.has(ps[t0]) || uso[t0] !== null))) continue;
            const despues = comillas ? t1 + 1 : t1;
            if (ps[despues] !== 'en') continue;
            const col = columnaComunEn(saltar(despues + 1, ARTICULOS));
            if (!col || esColumnaDeNivel(col.clave) || ES_NUMERO.test(ps[col.j] || '')) continue;
            const texto = ps.slice(t0, t1);
            const no = negadoAntes(i);
            if (!comillas && texto.every(p => GENERICAS_DE_DATO.includes(p))) {
                if (no >= 0) continue;   // «no tengan información en X»: es la revisión «vacío»
                ponerTexto({ tipo: 'conDato', clave: col.clave, candidatas: col.candidatas, nombre: col.nombre, escrito: ps.slice(i, col.j).join(' ') }, i, col.j, no);
            } else ponerTexto({ tipo: 'contiene', clave: col.clave, candidatas: col.candidatas, nombre: col.nombre, texto: texto.join(' '), escrito: ps.slice(i, col.j).join(' ') }, i, col.j, no);
            i = col.j - 1;
            continue;
        }
        // B · «comentarios que digan X», «comentarios con "X"»
        const col = columnaComunEn(i);
        if (!col || esColumnaDeNivel(col.clave)) continue;
        let k = col.j;
        if (ps[k] === 'que') k++;
        const no = ps[k] === 'no' ? k++ : -1;
        if (!VERBOS_DE_DECIR.includes(ps[k]) && !(ps[k] === 'con' && textoEn(k + 1))) continue;
        const comillas = textoEn(k + 1);
        const [t0, t1] = comillas || [k + 1, k + 2];
        if (t1 > ps.length || !ps[t0] || uso[t0] !== null || (!comillas && RELLENO.has(ps[t0]))) continue;
        const fin = comillas ? t1 + 1 : t1;
        marcar(i, fin, 'filtro');
        r.filtros.push({ tipo: 'contiene', clave: col.clave, candidatas: col.candidatas, nombre: col.nombre, texto: ps.slice(t0, t1).join(' '), escrito: ps.slice(i, fin).join(' '),
            negado: no >= 0 || undefined, i });
        i = fin - 1;
    }
    // C · «que tengan comentarios», «que lleven marca»: con dato en esa columna.
    for (let i = 0; i < ps.length; i++) {
        if (uso[i] !== null || !VERBOS_DE_TENER.includes(ps[i]) || negadoAntes(i) >= 0) continue;
        const col = columnaComunEn(saltar(i + 1, ARTICULOS));
        // Solo los nombres comunes (tipo, comentarios, marca…): «tiene el modelo de sanitarias» no es la columna «Modelo».
        if (!col?.candidatas || ES_NUMERO.test(ps[col.j] || '') || ['mayor', 'menor', 'mas', 'menos', 'entre'].includes(ps[col.j])) continue;
        if (PALABRAS_DE_VACIO.some(p => exacta(ps.slice(col.j, col.j + formaDe(p).length), formaDe(p)))) continue;   // «tiene la marca vacía»
        marcar(i, col.j, 'filtro');
        r.filtros.push({ tipo: 'conDato', clave: col.clave, candidatas: col.candidatas, nombre: col.nombre, escrito: ps.slice(i, col.j).join(' '), i });
    }

    // 0.9 · El estándar del frente: «sin los parámetros completos», «según el estándar», «qué le falta a las columnas».
    //       Antes de «lo que no se calcula»: «no cumplen el estándar» es una revisión de datos, no una norma.
    //       Primero exactas; con errores de tipeo solo las que dicen «estándar» o «requisitos»: con tolerancia,
    //       «incompletos» pasaba por «completos» y los que cumplen salían como los que no.
    const deEstandar = porLargo([...ESTANDAR.fallan, ...ESTANDAR.cumplen]);
    for (const tolerante of [false, true]) {
        if (r.revision) break;
        for (const f of deEstandar) {
            if (tolerante && !/estandar|requisitos/.test(f)) continue;
            const h = buscar(f, 0, !tolerante);
            if (!h) continue;
            marcar(...h, 'revision');
            r.revision = { tipo: 'estandar', parametro: null, ...(ESTANDAR.cumplen.includes(f) ? { cumplen: true } : {}), i: h[0] };
            break;
        }
    }

    // 1 · Lo que no se calcula: interferencias, geometría, normas, costos.
    //     Palabras cortas, exactas: con tolerancia «cuenta» pasaba por «cuesta» y una cuenta acababa en «no lo calculo».
    for (const [tema, lista] of NO_CALCULO) for (const t of porLargo(lista)) buscarTodas(t, h => {
        if (ps.slice(...h).some((p, k) => formaDe(t)[k].length < 7 && p !== formaDe(t)[k])) return;
        if (v.columnas.some(c => coinciden(ps.slice(...h), c.forma) === 0)) return;   // «Pendiente» de una tubería es su columna
        marcar(...h, 'noPuedo'); r.noPuedo.push({ tema, escrito: ps.slice(...h).join(' ') });
    });

    // 2 · Órdenes de frase hecha que llevan palabras comunes («muestra todo», «quita los colores», «vista en planta»).
    //     «Selecciona» va antes y exacto: con la tolerancia era «seleccionado».
    for (const f of ORDENES.find(o => o.accion === 'seleccionar').frases) buscarTodas(f, h => { marcar(...h, 'accion'); verbos.push('seleccionar'); }, true);
    const hablaDeMedida = MEDIDAS.some(m => m.formas.some(f => buscar(f, 0, true)));   // «volumen de corte en el nivel 2» no es cortar
    for (const o of ORDENES.filter(o => FRASES_HECHAS.includes(o.accion))) {
        if (o.accion === 'corte' && hablaDeMedida) continue;
        for (const f of porLargo(o.frases)) buscarTodas(f, h => { marcar(...h, 'accion'); verbos.push(o.accion); }, EXACTAS.includes(o.accion));
    }

    // 2.5 · Porcentaje, «dónde están», catálogo de parámetros.
    for (const f of porLargo(PORCENTAJE)) {
        const h = buscar(f, 0, true);
        if (!h) continue;
        marcar(...h, 'porcentaje');
        r.porcentaje = { desde: h[1] };
        break;
    }
    for (const f of porLargo(DONDE)) { const h = buscar(f, 0, true); if (h) { marcar(...h, 'donde'); r.donde = true; break; } }
    // 2.7 · «sin repetidos»: quitar las copias de un elemento que está en dos modelos. Antes de las revisiones.
    for (const f of porLargo(SIN_REPETIDOS)) { const h = buscar(f, 0, true); if (h) { marcar(...h, 'sinRepetidos'); r.sinRepetidos = true; break; } }

    // 3 · Revisiones.
    for (const [tipo, frases] of REVISIONES) {
        if (r.revision) break;
        for (const f of porLargo(frases)) { const h = buscar(f); if (h) { marcar(...h, 'revision'); r.revision = { tipo, parametro: null, i: h[0] }; break; } }
    }
    if (!r.revision) {
        // «marca vacía», «con la marca vacía», «marca está vacía», «vacío en marca», «sin marca», «parámetro vacío»,
        // «que no tengan información en comentarios».
        for (const f of porLargo(PALABRAS_DE_VACIO)) {
            const h = buscar(f);
            if (!h) continue;
            let col = columnaComunEn(h[0], true);
            let antes = h[0];
            while (!col && antes > 0 && ['esta', 'estan', 'es', 'son'].includes(ps[antes - 1]) && uso[antes - 1] === null) { antes--; col = columnaComunEn(antes, true); }
            let j = h[1];
            while (!col && j < ps.length && ['el', 'la', 'los', 'las', 'de', 'del', 'en', 'su', 'sus', ...GENERICAS_DE_DATO].includes(ps[j])) j++;
            if (!col) col = columnaComunEn(j);
            const generica = col ? -1 : GENERICAS_DE_COLUMNA.has(ps[h[0] - 1]) ? h[0] - 1 : GENERICAS_DE_COLUMNA.has(ps[j]) ? j : -1;
            if (!col && generica < 0 && (f === 'sin' || f.startsWith('no '))) continue;   // «sin» suelto, «no tiene»: no es revisión
            marcar(Math.min(h[0], antes), col ? Math.max(h[1], col.j) : h[1], 'revision');
            if (col) marcar(col.i, col.j, 'revision');
            if (generica >= 0) marcar(generica, generica + 1, 'revision');
            r.revision = { tipo: 'vacio', parametro: col?.clave ?? null, candidatas: col?.candidatas, nombre: col?.nombre, i: Math.min(h[0], antes) };
            break;
        }
    }

    // 3.1 · Comparar un número: «volumen mayor a 2 m3», «más de 3 m», «entre 1 y 2 m3», «menor o igual a 0.5».
    const unidadEn = (k) => {   // la unidad que empieza en k: { alias, factor, j } o null
        for (const u of porLargo(Object.keys(UNIDADES_DE_COMPARAR))) {
            const f = formaDe(u);
            if (libre(k, k + f.length) && exacta(ps.slice(k, k + f.length), f)) return { alias: UNIDADES_DE_COMPARAR[u][0], factor: UNIDADES_DE_COMPARAR[u][1], escrita: u, j: k + f.length };
        }
        return null;
    };
    const medidaAntes = (k) => {   // la medida o columna que termina en k (saltando «con», «de», «un»…)
        while (k > 0 && ['con', 'de', 'del', 'un', 'una', 'el', 'la', 'su', 'sus', 'que', 'sea', 'sean', 'es', 'son', 'tenga', 'tengan', 'tiene', 'tienen'].includes(ps[k - 1]) && uso[k - 1] === null) k--;
        for (const { alias, formas } of MEDIDAS) for (const f of porLargo(formas)) {
            const fo = formaDe(f);
            if (k - fo.length >= 0 && libre(k - fo.length, k) && coinciden(ps.slice(k - fo.length, k), fo) !== null && coinciden(ps.slice(k - fo.length, k), fo) <= 1) return { alias, i: k - fo.length };
        }
        const col = columnaEn(k, true);
        return col && !esColumnaDeNivel(col.clave) ? { clave: col.clave, i: col.i } : null;   // «qué nivel tiene más de 1000»
    };
    const columnaDeMedida = alias => {
        const candidatas = v.columnas.filter(c => c.forma.length === 1 && parecida(c.forma[0], alias) === 0);
        return (candidatas.find(c => /^(cotas|dimensions|dimensiones)::/i.test(c.clave)) || candidatas[0])?.clave ?? null;
    };
    for (const [op, frases] of COMPARADORES) for (const f of porLargo(frases)) buscarTodas(f, h => {
        let k = h[1];
        if (!ES_NUMERO.test(ps[k] || '') || uso[k] !== null) return;
        const num = Number(ps[k].replace(',', '.'));
        let num2 = null;
        if (op === 'entre') {
            if (!['y', 'e', 'a'].includes(ps[k + 1]) || !ES_NUMERO.test(ps[k + 2] || '')) return;
            // «entre 1 m y 2 m»: la unidad del primero se acepta y se descarta si es la misma
            num2 = Number(ps[k + 2].replace(',', '.'));
            k += 2;
        }
        const unidad = unidadEn(k + 1);
        if (!unidad && ES_NUMERO.test(ps[k + 1] || '')) return;   // «menor que 2.5 7 m»: dos números, no se adivina
        const antes = medidaAntes(h[0]);
        if (!antes && !unidad) return;   // «más de 1000» suelto: se queda sin usar (duda)
        const alias = antes?.alias ?? (antes?.clave ? null : unidad.alias);
        const fin = unidad ? unidad.j : k + 1;
        const desde = antes ? antes.i : h[0];
        marcar(desde, fin, 'filtro');
        const clave = antes?.clave ?? (alias && !['diametro', 'lineal'].includes(alias) ? columnaDeMedida(alias) : null);
        r.filtros.push({ tipo: 'comparar', op: op === 'entre' ? 'entre' : op, num: op === 'entre' ? Math.min(num, num2) : num, num2: op === 'entre' ? Math.max(num, num2) : null,
            alias, clave, factor: unidad ? unidad.factor : null, unidad: unidad?.escrita ?? null, escrito: ps.slice(desde, fin).join(' '), i: desde });
    }, true);

    // 3.2 · Negar: se guardan las marcas; niegan el filtro que empieza justo después (pocas palabras de puente).
    const negaciones = [];
    for (const n of porLargo(NEGACIONES)) buscarTodas(n, h => {
        if (n === 'menos' && !['los', 'las', 'el', 'la', 'lo'].includes(ps[h[1]])) return;   // «menos tuberías» es ordenar
        if (negaciones.some(x => h[0] < x[1] && x[0] < h[1])) return;
        negaciones.push(h);
    }, true);
    const negadoEn = (i) => {
        for (const [a, b] of negaciones) {
            let k = b;
            while (k < i && PUENTE_DE_NEGACION.includes(ps[k]) && uso[k] === null) k++;
            if (k === i && i - b <= 4 && uso[a] === null) { marcar(a, i, 'negacion'); return true; }
        }
        return false;
    };

    for (const f of referencias) if (negadoEn(f.i)) f.negado = true;   // «los que no están aislados»

    // 4 · Agrupar: «por nivel», «en cada modelo», «por modelo y categoría», «por tipo»; «cuántos modelos».
    const agrupar = g => {
        if (r.grupos.some(x => x.tipo === g.tipo && x.clave === g.clave)) return;
        r.grupos.push(g.tipo === 'campo' ? { tipo: 'campo', clave: g.clave, ...(g.candidatas ? { candidatas: g.candidatas, nombre: g.nombre, plural: g.plural } : {}) } : { tipo: g.tipo });
    };
    const grupoEn = (i) => {
        for (const [tipo, nombres] of GRUPOS_DE_AGRUPAR) for (const n of nombres) {
            const f = formaDe(n);
            if (libre(i, i + f.length) && coinciden(ps.slice(i, i + f.length), f) !== null) return { tipo, i, j: i + f.length };
        }
        const col = columnaComunEn(i);
        return col ? { tipo: 'campo', ...col } : null;
    };
    // «qué tipos de puertas hay»: el tipo, agrupando puertas, aunque el frente tenga una columna «TIPO DE PUERTA» (CS_SECHURA).
    const grupoComunEn = (i) => {
        const g = grupoEn(i);
        if (!g || g.tipo !== 'campo' || g.candidatas) return g;
        const c = columnaComunEn(i, false, true);
        return c ? { tipo: 'campo', ...c } : g;
    };

    // 3.3 · Ordenar: «qué nivel tiene más tuberías», «la categoría con más elementos…», «las 10 columnas de mayor volumen».
    for (let o = 0; o < ps.length && !r.orden; o++) {
        if (uso[o] !== null || !(ps[o] in ORDEN)) continue;
        let dir = ORDEN[ps[o]];
        let finOrden = o + 1;
        // ¿Hay un nombre de grupo antes, tras «qué», «cuál», «el», «los 3»…?
        let grupo = null, limite = null;
        for (let i = 0; i < o && !grupo; i++) {
            const g = uso[i] === null ? grupoEn(i) : null;
            if (!g || g.j > o || (g.tipo === 'campo' && !g.candidatas)) continue;   // «las 10 columnas»: no es la columna «Columna»
            const prev = ps[i - 1];
            if (!(i === 0 || ['que', 'cual', 'cuales', 'el', 'la', 'los', 'las'].includes(prev) || (ENTERO.test(prev || '') && uso[i - 1] === null))) continue;
            grupo = g;
            if (ENTERO.test(prev || '')) { limite = Number(prev); marcar(i - 1, i, 'orden'); }
            else if (singular(ps[g.j - 1]) === ps[g.j - 1]) limite = 1;
        }
        // Un adjetivo de medida justo después: «más larga», «más cortas», «más pesados».
        const adj = ADJETIVOS_DE_ORDEN[ps[o + 1]];
        if (adj && uso[o + 1] === null) {
            dir = ORDEN[ps[o]] === 'asc' ? (adj[1] === 'asc' ? 'desc' : 'asc') : adj[1];
            marcar(o + 1, o + 2, 'medida');
            r.medida = { tipo: 'campo', alias: adj[0], clave: columnaDeMedida(adj[0]) };
            finOrden = o + 2;
        }
        if (grupo) {
            marcar(grupo.i, grupo.j, 'grupo'); agrupar(grupo);
            r.orden = { dir, limite, objetivo: 'grupos', escrito: ps[o] };
        } else {
            // Elementos: el número delante («las 10 columnas», «los 5 primeros»), o «la/el» = uno.
            for (let i = 0; i < o; i++) {
                if (uso[i] !== null) continue;
                if (ENTERO.test(ps[i]) && (i === 0 || ['los', 'las', 'top', ...PRIMEROS].includes(ps[i - 1]))) { limite = Number(ps[i]); marcar(i, i + 1, 'orden'); break; }
            }
            for (let i = 0; i < ps.length; i++) if (uso[i] === null && PRIMEROS.includes(ps[i])) {
                if (ENTERO.test(ps[i + 1] || '') && uso[i + 1] === null) { limite = Number(ps[i + 1]); marcar(i, i + 2, 'orden'); }
                else marcar(i, i + 1, 'orden');
            }
            if (limite === null) { const art = ps.slice(0, o).find(p => ['el', 'la', 'los', 'las'].includes(p)); if (art === 'el' || art === 'la') limite = 1; }
            r.orden = { dir, limite, objetivo: 'elementos', escrito: ps[o] };
        }
        marcar(o, finOrden, 'orden');
    }

    // 3.4 · Catálogo y «qué X hay»: «qué parámetros tienen las columnas», «qué valores toma la marca», «qué tipos de muro hay».
    for (const f of CATALOGO) {
        const h = buscar(f, 0, true);
        if (!h) continue;
        marcar(...h, 'catalogo'); r.catalogo = { tipo: 'parametros' };
        break;
    }
    for (let i = 0; i < ps.length; i++) {
        if (uso[i] !== null || !['valores', 'valor'].includes(ps[i])) continue;
        const k = saltar(i + 1, ['que', 'toma', 'toman', 'tiene', 'tienen', 'puede', 'pueden', 'tomar', 'de', 'del', 'el', 'la', 'los', 'las', 'parametro', 'columna', 'en']);
        const g = grupoEn(k);
        if (!g) continue;
        marcar(i, g.j, 'grupo'); agrupar(g); r.catalogo = { tipo: 'valores' };
    }
    for (let i = 0; i < ps.length; i++) {   // «qué tipos de muro hay», «cuáles familias hay»
        if (uso[i] !== null || !['que', 'cuales'].includes(ps[i])) continue;
        const g = grupoComunEn(i + 1);
        if (!g || (g.tipo !== 'campo' && singular(ps[g.j - 1]) === ps[g.j - 1])) continue;   // «qué nivel» sin ordenar: no agrupa
        if (g.tipo === 'campo' && !g.candidatas) continue;   // solo los nombres comunes (tipo, familia…), no cualquier columna
        marcar(g.i, g.j, 'grupo'); agrupar(g);
    }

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
    ps.forEach((p, i) => {   // «cuántos modelos (hay)», «cuántos niveles», «cuántos tipos de muro»: contar los grupos
        if (!['cuantos', 'cuantas'].includes(p) || i + 1 >= ps.length || uso[i + 1] !== null) return;
        const g = grupoComunEn(i + 1);
        if (!g || (g.tipo === 'campo' && !g.candidatas)) return;
        marcar(g.i, g.j, 'grupo'); agrupar(g); r.contarGrupos = true;
    });

    // 5 · Niveles: «nivel 1», «NIVLE 1», «primer nivel», «3er piso», «n2», «nivel sótano», «sótano 1», «niveles 1 y 2».
    const filtrarNivel = (valores, escrito, i) => {
        const negado = negadoEn(i) || undefined;
        let f = r.filtros.find(x => x.tipo === 'nivel' && !!x.negado === !!negado);
        if (!f) r.filtros.push(f = { tipo: 'nivel', propId: v.propIds.nivel, valores: [], escrito: [], noEncontrado: [], i, negado });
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
            marcar(i, i + largo, 'nivel'); filtrarNivel(valores, tramo.join(' '), i);
            let k = i + largo;   // «niveles 1 y 2», «nivel 1, 2 y 3»
            while (k + 1 < ps.length && ['y', 'e', 'o'].includes(ps[k]) && numeroDe(ps[k + 1]) !== null && uso[k] === null && uso[k + 1] === null) {
                const otro = { ...partes, numeros: [numeroDe(ps[k + 1])] };
                marcar(k, k + 2, 'nivel'); filtrarNivel(resolverNivel(otro, v.niveles), `${tramo.filter(p => numeroDe(p) === null).join(' ')} ${ps[k + 1]}`.trim(), i); k += 2;
            }
            break;
        }
    }
    // «¿y en el tercero?», «y del segundo»: tras la pregunta anterior, un ordinal en letra solo es un nivel.
    if (r.seguimiento === 'fuerte') for (let i = 1; i < ps.length; i++) {
        if (uso[i] !== null || !/^(primer|primero|primera|segundo|segunda|tercer|tercero|tercera|cuarto|cuarta|quinto|quinta|sexto|sexta|septimo|septima|octavo|octava|noveno|novena|decimo|decima)$/.test(ps[i])) continue;
        if (!['el', 'del', 'al', 'la'].includes(ps[i - 1]) || (i + 1 < ps.length && uso[i + 1] === null && !RELLENO.has(ps[i + 1]))) continue;
        marcar(i, i + 1, 'nivel'); filtrarNivel(resolverNivel({ numeros: [numeroDe(ps[i])], palabras: [], generico: true }, v.niveles), ps[i], i);
    }

    // 6 · Columna con valor («diámetro 4 pulgadas», «marca c-1») y medida suelta («de 4 pulgadas», «110 mm»).
    for (let i = 0; i < ps.length; i++) {
        if (uso[i] !== null || !ES_NUMERO.test(ps[i])) continue;
        const n = Number(ps[i].replace(',', '.'));
        const unidad = i + 1 < ps.length && uso[i + 1] === null && ps[i + 1] in UNIDADES_DE_LONGITUD ? ps[i + 1] : null;
        let k = i;
        while (k > 0 && ['de', 'del', '=', 'igual', 'a', 'es'].includes(ps[k - 1]) && uso[k - 1] === null) k--;
        let col = columnaEn(k, true);
        // «volumen de 7 vigas»: una columna que es una medida, con un número sin unidad ni «=»/«igual a», no es un filtro.
        const comparador = ps.slice(col ? col.j : i, i).some(p => ['=', 'igual', 'es'].includes(p));
        if (col && !unidad && !comparador && col.j - col.i === 1 && MEDIDAS.some(m => m.formas.includes(ps[col.i]) || parecida(ps[col.i], m.alias) === 0)) col = null;
        const fin = unidad ? i + 2 : i + 1;
        if (col) { const negado = negadoEn(col.i) || undefined; marcar(col.i, fin, 'filtro'); r.filtros.push({ tipo: 'valor', clave: col.clave, num: n, unidad, escrito: ps.slice(col.i, fin).join(' '), i: col.i, negado }); }
        else if (unidad) { const negado = negadoEn(i) || undefined; marcar(i, fin, 'filtro'); r.filtros.push({ tipo: 'medida', num: n, unidad, escrito: ps.slice(i, fin).join(' '), i, negado }); }
    }
    for (let i = 0; i < ps.length; i++) {   // «marca c-1», «código 06.02.01»: un código con dígito y guion o punto tras una columna
        if (uso[i] !== null || !/\d/.test(ps[i]) || !/[-.]/.test(ps[i]) || /x\d/.test(ps[i])) continue;
        const col = columnaEn(i, true);
        if (col) { marcar(col.i, i + 1, 'filtro'); r.filtros.push({ tipo: 'valor', clave: col.clave, texto: ps[i], escrito: ps.slice(col.i, i + 1).join(' '), i: col.i, negado: negadoEn(col.i) || undefined }); }
    }

    // 6.5 · Texto en el nombre o el tipo: «columnas de 65x65», «65 x 65», «"PCF-04"», «que se llamen X».
    const columnasDeTexto = (v.comunes || []).filter(c => ['tipo', 'familia'].includes(c.nombre)).flatMap(c => c.claves);
    const ponerBusqueda = (texto, desde, hasta) => {
        marcar(desde, hasta, 'filtro');
        r.filtros.push({ tipo: 'texto', texto, claves: [...new Set(['@nombre', ...columnasDeTexto])], escrito: ps.slice(desde, hasta).join(' '), i: desde, negado: negadoEn(desde) || undefined });
    };
    for (let i = 0; i < ps.length; i++) {
        if (uso[i] !== null) continue;
        if (/^\d+([.,]\d+)?x\d+([.,]\d+)?$/.test(ps[i])) { ponerBusqueda(ps[i], i, i + 1); continue; }
        if (ES_NUMERO.test(ps[i]) && ['x', 'por'].includes(ps[i + 1]) && ES_NUMERO.test(ps[i + 2] || '') && libre(i, i + 3)) { ponerBusqueda(`${ps[i]}x${ps[i + 2]}`, i, i + 3); i += 2; continue; }
        const comillas = textoEn(i);
        if (comillas) { ponerBusqueda(ps.slice(...comillas).join(' '), i, comillas[1] + 1); i = comillas[1]; continue; }
        if (['llamen', 'llame', 'llamado', 'llamados', 'llamada', 'llamadas', 'nombre'].includes(ps[i]) && ps[i + 1] && uso[i + 1] === null && !RELLENO.has(ps[i + 1])) {
            ponerBusqueda(ps[i + 1], i, i + 2);
            if (i > 0 && ps[i - 1] === 'se' && uso[i - 1] === null) marcar(i - 1, i, 'filtro');
            i++;
        }
    }

    // 7 · Qué medir: una medida (longitud, área, volumen, peso) o la cantidad.
    for (const { alias, formas } of MEDIDAS) {
        if (r.medida) break;
        for (const f of porLargo(formas)) {
            const h = buscar(f);
            if (!h || coinciden(ps.slice(...h), formaDe(f)) > 1) continue;   // «columns» no es «volumen» (2 cambios)
            marcar(...h, 'medida');
            r.medida = { tipo: 'campo', alias, clave: columnaDeMedida(alias) };
            break;
        }
    }
    for (const f of porLargo(CANTIDAD)) buscarTodas(f, h => { marcar(...h, 'medida'); if (!r.medida) r.medida = { tipo: 'cantidad' }; });

    // 8 · Qué hacer: los verbos.
    for (const o of ORDENES) {
        if (FRASES_HECHAS.includes(o.accion)) continue;
        for (const f of porLargo(o.frases)) buscarTodas(f, h => { marcar(...h, 'accion'); verbos.push(o.accion); });
    }
    // 8.5 · El color: solo con una orden de pintar («píntalos de rojo», «pinta en azul las columnas»).
    if (verbos.includes('colorear')) {
        ps.forEach((p, i) => {
            if (uso[i] !== null) return;
            if (['color', 'colores'].includes(p)) { marcar(i, i + 1, 'accion'); return; }
            const c = COLORES.find(([, , formas]) => formas.includes(p));
            if (c && !r.color) { marcar(i, i + 1, 'color'); r.color = { nombre: c[0], hex: c[1] }; }
        });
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
            if (largo === 1 && (RELLENO.has(tramo[0]) || ESCRITURA.ordenes.includes(tramo[0]))) continue;   // «borra» no es «barras»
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
            if (mejor.rol === 'nivelNombrado') { filtrarNivel([...new Set(mejor.lista.flatMap(e => e.valores))], escrito, i); continue; }
            const tipo = mejor.rol;
            const negado = negadoEn(i) || undefined;
            let f = r.filtros.find(x => x.tipo === tipo && !!x.negado === !!negado);
            if (!f) r.filtros.push(f = { tipo, propId: v.propIds[tipo], valores: [], escrito: [], i, negado });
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

    // 10 · Una columna suelta es el campo cuando se suma («suma el peso de barra»).
    if (verbos.includes('sumar') && !r.medida?.clave) {
        for (let i = 0; i < ps.length && !r.medida?.clave; i++) {
            const col = uso[i] === null ? columnaEn(i) : null;
            if (col) { marcar(col.i, col.j, 'medida'); r.medida = { tipo: 'campo', alias: null, clave: col.clave }; }
        }
    }

    // 11 · Relleno: la lista cerrada, sin tolerancia. «solo», «esos», «estas»: piden seguir la pregunta anterior.
    for (const f of RELLENO_COMPUESTO) buscarTodas(f, h => marcar(...h, 'relleno'));
    ps.forEach((p, i) => {
        if (uso[i] !== null && !(uso[i] === 'accion' && p === 'solo')) return;
        if (DEMOSTRATIVOS.includes(p) || ['solo', 'solamente', 'unicamente'].includes(p)) { if (!r.seguimiento) r.seguimiento = 'debil'; if (uso[i] === null) uso[i] = 'relleno'; return; }
        if (uso[i] === null && (RELLENO.has(p) || p === 'por' || p === 'cada')) uso[i] = 'relleno';
    });
    // Las palabras de negar que no negaron nada quedan sin usar (y son duda): «no» suelto no se ignora.
    // (negadoEn ya marcó las que sí negaron.)

    // 12 · Lo que sobra son dudas: tramos seguidos de palabras sin usar.
    for (let i = 0; i < ps.length; i++) {
        if (uso[i] !== null) continue;
        let j = i;
        while (j < ps.length && uso[j] === null) j++;
        r.dudas.push({ escrito: ps.slice(i, j).join(' '), numero: ps.slice(i, j).some(p => /\d/.test(p)) });
        i = j;
    }

    // El porcentaje: el total son los filtros escritos antes de la frontera («de las columnas | que son del nivel 1»).
    // Sin frontera («porcentaje de columnas del nivel 1») el total es el frente entero. Cada filtro del total lleva
    // `enTotal`; los demás son la parte.
    if (r.porcentaje) {
        let k = r.porcentaje.desde;
        while (k < ps.length && !FRONTERA.has(ps[k])) k++;
        if (k < ps.length) for (const f of r.filtros) if (f.i >= r.porcentaje.desde && f.i < k) f.enTotal = true;
        r.porcentaje = true;
    }
    // «dónde están»: por nivel, y se aíslan.
    if (r.donde) { if (!r.grupos.length) r.grupos.push({ tipo: 'nivel' }); verbos.push('aislar'); }
    // Un «solo», «esos» con su propio sujeto (una categoría o una revisión) no sigue a nadie.
    if (r.seguimiento === 'debil' && (r.filtros.some(f => f.tipo === 'categoria') || r.revision || r.catalogo)) r.seguimiento = null;

    // «Lo seleccionado» a secas, o «qué tiene lo seleccionado»: la ficha del elemento, no un recuento.
    const soloSeleccion = r.filtros.length === 1 && r.filtros[0].de === '@seleccion' && r.filtros[0].tipo === 'claves' && !r.filtros[0].negado;
    if (soloSeleccion && !verbos.length && !r.revision && !r.grupos.length && !r.orden && !r.porcentaje && !r.catalogo && !(r.medida?.tipo === 'campo')) {
        r.filtros = []; r.medida = null; verbos.push('seleccionado');
    }
    // Una referencia ya dice sobre qué elementos es: no se sigue además a la pregunta anterior.
    if (referencias.length && r.filtros.some(f => referencias.includes(f)) && r.seguimiento !== 'fuerte') r.seguimiento = null;

    decidir(r, verbos);
    if (SOLO_DEL_VISOR.includes(r.accion)) r.seguimiento = null;
    r.uso = ps.map((p, i) => [p, uso[i]]);
    return r;
}

const copia = x => JSON.parse(JSON.stringify(x));
const mismoFiltro = (a, b) => a.tipo === b.tipo && !!a.negado === !!b.negado && (a.clave ?? null) === (b.clave ?? null) && (a.de ?? null) === (b.de ?? null);

/**
 * Un intento que es «estos elementos»: para seguir («selecciónalas») a una respuesta que no salió de una sola frase (la
 * de Claude, la de varios colores) o a lo que hay aislado en el visor.
 */
export function intentoDeClaves(claves, origen, frase = '') {
    return { frase, accion: 'contar', tambien: [], medida: null, filtros: [{ tipo: 'claves', claves: [...claves], origen, escrito: origen, i: -1 }], grupos: [],
        contarGrupos: false, revision: null, ausentes: [], noPuedo: [], dudas: [], ignoradas: [], orden: null, porcentaje: null, catalogo: null, color: null,
        seguimiento: null, donde: false, sinRepetidos: false, deClaves: true };
}

/**
 * Seguir una pregunta: lo nuevo sustituye a lo de antes del mismo tipo (otro nivel, otra categoría) y lo demás se
 * conserva. La acción cambia solo si se escribió un verbo («aíslalas»). Devuelve un intento nuevo.
 * @param {object} previo  el intento de la pregunta anterior (con cifra)
 * @param {object} actual  el intento de esta frase
 * @param {{enLaMismaFrase?: boolean}} [op]  «X y píntalos»: la acción de X se conserva como «también»
 */
export function continuar(previo, actual, { enLaMismaFrase = false } = {}) {
    const r = copia(previo);
    const filtros = r.filtros.filter(f => !actual.filtros.some(n => mismoFiltro(f, n)));
    // Tras un porcentaje, «¿y en el nivel 3?» cambia el universo: los filtros nuevos van al total.
    const alTotal = !!previo.porcentaje && !actual.porcentaje;
    r.filtros = [...filtros, ...copia(actual.filtros).map(f => ({ ...f, i: -1, ...(alTotal ? { enTotal: true } : {}) }))];
    if (actual.medida) r.medida = copia(actual.medida);
    if (actual.revision) r.revision = copia(actual.revision);
    if (actual.grupos.length) { r.grupos = copia(actual.grupos); r.contarGrupos = actual.contarGrupos; }
    if (actual.orden) r.orden = copia(actual.orden);
    if (actual.porcentaje) r.porcentaje = true;
    if (actual.sinRepetidos) r.sinRepetidos = true;
    if (actual.catalogo) r.catalogo = copia(actual.catalogo);
    r.color = actual.color ? copia(actual.color) : null;
    r.donde = actual.donde;
    r.dudas = [...(enLaMismaFrase ? previo.dudas : []), ...actual.dudas];
    r.noPuedo = [...(enLaMismaFrase ? previo.noPuedo : []), ...actual.noPuedo];
    r.ausentes = [...new Set([...(enLaMismaFrase ? previo.ausentes : []), ...actual.ausentes])];
    r.ignoradas = [...new Set([...(previo.ignoradas || []), ...(actual.ignoradas || [])])];
    // La acción: la del verbo nuevo; sin verbo, la de antes. En la misma frase, la primera queda como «también».
    const antes = [previo.accion, ...(previo.tambien || [])].filter(a => a && !['nada', 'noPuedo'].includes(a));
    const verbos = actual.verbos?.length ? [...actual.verbos] : antes.slice(0, 1);
    if (actual.donde && !verbos.includes('aislar')) verbos.push('aislar');
    if (enLaMismaFrase) for (const a of antes) if (!verbos.includes(a)) verbos.push(a);
    const accionNueva = actual.verbos?.[0];
    if (r.revision && accionNueva && accionNueva !== 'revisar') verbos.unshift('revisar');
    if (accionNueva && accionNueva !== 'sumar' && !actual.medida && r.medida?.tipo === 'campo' && !['ocultar', 'colorear', ...MANOS_SOBRE_ELEMENTOS].includes(accionNueva)) r.medida = null;
    if (accionNueva === 'colorear' && !enLaMismaFrase && !actual.grupos.length) { r.grupos = []; r.contarGrupos = false; }
    if (!enLaMismaFrase) r.sigue = previo.sigue ? `${previo.sigue} → ${previo.frase}` : previo.frase;
    r.frase = actual.frase;
    r.seguimiento = null;
    r.uso = actual.uso;
    return decidir(r, verbos);
}
