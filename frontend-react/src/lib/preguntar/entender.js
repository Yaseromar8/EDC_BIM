// PREGUNTAR · entender una frase (8-dic-2026, docs/visor/86, F0). SIN IA: reglas sobre las palabras del propio frente.
//
// Lo que se reconoce sale del frente, no de una lista fija: los valores de las facetas de Filtros (categorías,
// niveles…), las disciplinas de los modelos y los nombres de columna del catálogo. Encima, sinónimos escritos a mano
// (sinonimos.js) y tolerancia a errores de tipeo (texto.js). Lo que no se reconoce se devuelve en `noEntendido`:
// nunca se adivina.
//
//   entender('CUANTAS COLUNMAS HAY EN EL PISO 1', vocabulario) →
//     { accion: 'contar', condiciones: [{ propId: 'Revit Category', valores: ['Columns', 'Structural Columns'] },
//                                       { propId: 'Level', valores: ['Nivel 1'] }], … }

import { normalizar, palabras, parecida } from './texto.js';
import { GRUPOS_DE_CATEGORIAS, GRUPOS_DE_DISCIPLINAS, PALABRAS_DE_NIVEL, ORDENES } from './sinonimos.js';

const VACIAS = new Set(['el', 'la', 'los', 'las', 'lo', 'de', 'del', 'en', 'y', 'e', 'a', 'al', 'que', 'hay', 'con', 'un', 'una',
    'unos', 'unas', 'me', 'mi', 'mis', 'se', 'su', 'sus', 'es', 'son', 'esta', 'estan', 'este', 'estos', 'esas', 'esos', 'tiene',
    'tienen', 'tengo', 'dame', 'dime', 'quiero', 'ver', 'porfa', 'por favor', 'favor', 'pls', 'the', 'of', 'in', 'all', 'elementos',
    'elemento', 'modelo', 'modelos', 'objetos', 'piezas', 'otra', 'vez', 'para', 'o', 'u', 'total', 'todos', 'todas',
    'ay', 'ahy', 'hai', 'pon', 'poner', 'ponme', 'tambien', 'luego', 'despues']);

const ORDINALES = { primer: 1, primero: 1, primera: 1, segundo: 2, segunda: 2, tercer: 3, tercero: 3, tercera: 3, cuarto: 4,
    cuarta: 4, quinto: 5, quinta: 5, sexto: 6, septimo: 7, octavo: 8, noveno: 9, decimo: 10, uno: 1, dos: 2, tres: 3,
    cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10 };

const numeroDe = p => (/^\d+$/.test(p) ? Number(p) : ORDINALES[p] ?? null);

/** ¿Coinciden dos listas de palabras, una a una, con tolerancia? Devuelve el coste total o null. */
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

/**
 * El vocabulario de un frente, para entender sus frases. Se arma una vez por frente (o cuando cambian las facetas).
 * @param {object} p
 * @param {{propId:string, etiqueta?:string, tipo?:'categoria'|'nivel'|'modelo'|'otro', valores:string[]}[]} p.facetas
 * @param {string[]} [p.columnas] nombres de columna del catálogo («Grupo::Nombre»), para sumar, colorear y auditar.
 */
const PRIORIDAD_DE_FACETA = ['categoria', 'modelo', 'otro', 'nivel'];
const GENERICAS = new Set(['parametro', 'parametros', 'campo', 'campos', 'propiedad', 'propiedades']);   // «columnas» no: es una categoría

export function crearVocabulario({ facetas = [], columnas = [] } = {}) {
    const entradas = [];   // { forma: string[], propId, valor, por }
    const niveles = [];    // { propId, valor, numeros:Set<number>, forma }
    for (const f of facetas) {
        const tipo = f.tipo || 'otro';
        for (const valor of f.valores || []) {
            const forma = palabras(valor);
            if (!forma.length) continue;
            if (tipo === 'nivel') {
                const numeros = new Set(forma.map(numeroDe).filter(n => n !== null));
                niveles.push({ propId: f.propId, valor, numeros, forma });
            }
            // Valores de una sola letra o solo números no se reconocen sueltos: «1», «A» darían falsos aciertos.
            if (forma.length === 1 && (forma[0].length < 3 || /^\d+$/.test(forma[0]))) continue;
            entradas.push({ forma, propId: f.propId, valor, por: 'valor', tipo });
            if (tipo === 'categoria' || tipo === 'otro') {
                const norm = forma.join(' ');
                for (const grupo of GRUPOS_DE_CATEGORIAS) {
                    if (!grupo.some(t => t === norm || coinciden(forma, t.split(' ')) === 0)) continue;
                    for (const t of grupo) if (t !== norm) entradas.push({ forma: t.split(' '), propId: f.propId, valor, por: 'sinonimo', tipo });
                }
            }
            if (tipo === 'modelo') {
                // «ST · Estructuras»: el código y el rótulo de la disciplina, y sus sinónimos.
                for (const grupo of GRUPOS_DE_DISCIPLINAS) {
                    if (!grupo.some(t => forma.includes(t) || forma.join(' ').includes(t))) continue;
                    for (const t of grupo) entradas.push({ forma: t.split(' '), propId: f.propId, valor, por: 'sinonimo', tipo });
                }
            }
        }
    }
    const cols = columnas.map(clave => {
        const nombre = String(clave).includes('::') ? String(clave).split('::').slice(1).join('::') : String(clave);
        return { clave, forma: palabras(nombre), formaCompleta: palabras(String(clave).replace('::', ' ')) };
    }).filter(c => c.forma.length);
    const nivelPropId = facetas.find(f => f.tipo === 'nivel')?.propId ?? null;
    return { entradas, niveles, columnas: cols, nivelPropId, facetas };
}

/** Busca una frase hecha (de ORDENES) dentro de las palabras, con tolerancia. Devuelve [inicio, fin) o null. */
function buscarFrase(ps, usada, frase) {
    const f = frase.split(' ');
    for (let i = 0; i + f.length <= ps.length; i++) {
        if (usada.slice(i, i + f.length).some(Boolean)) continue;
        if (coinciden(ps.slice(i, i + f.length), f) !== null) return [i, i + f.length];
    }
    return null;
}

/** Una columna del catálogo nombrada en `ps` desde `desde` (la más larga y exacta). */
function buscarColumna(ps, usada, vocab, desde = 0) {
    let mejor = null;
    for (const c of vocab.columnas) {
        for (const forma of [c.formaCompleta, c.forma]) {
            for (let i = desde; i + forma.length <= ps.length; i++) {
                if (usada.slice(i, i + forma.length).some(Boolean)) continue;
                const coste = coinciden(ps.slice(i, i + forma.length), forma);
                if (coste === null) continue;
                const puntos = forma.length * 10 - coste;
                if (!mejor || puntos > mejor.puntos) mejor = { clave: c.clave, i, j: i + forma.length, puntos, coste };
            }
        }
    }
    return mejor;
}

/**
 * Entiende una frase. Nunca lanza: lo que no reconoce va a `noEntendido`.
 * @returns {{accion:string, condiciones:{propId:string, valores:string[], escrito:string, por:string}[], agruparPor:string|null,
 *   campo:string|null, auditoria:null|{tipo:string, parametro?:string|null}, noEntendido:string[], frase:string}}
 */
export function entender(frase, vocab) {
    const ps = palabras(frase);
    const usada = ps.map(() => false);
    const marcar = (i, j) => { for (let k = i; k < j; k++) usada[k] = true; };
    const r = { accion: null, condiciones: [], agruparPor: null, campo: null, auditoria: null, noEntendido: [], frase: normalizar(frase) };
    const v = vocab || crearVocabulario();

    // 1 · Auditorías (antes que todo: «sin nivel» no es «nivel»).
    const aud = [
        ['nivelesMal', ['niveles repetidos', 'niveles duplicados', 'niveles mal escritos', 'nivel mal escrito', 'niveles mal',
            'nombres de nivel', 'niveles con nombre repetido', 'niveles iguales']],
        ['sinNivel', ['sin nivel', 'no tienen nivel', 'sin level', 'nivel vacio']],
        ['sinPartida', ['sin partida', 'sin codigo de partida', 'sin codigo', 'sin partidas', 'partida vacia', 'codigo vacio']],
        ['duplicados', ['duplicados', 'elementos duplicados', 'repetidos', 'elementos repetidos', 'superpuestos', 'duplicadas']],
    ];
    for (const [tipo, frases] of aud) {
        for (const f of frases) { const h = buscarFrase(ps, usada, f); if (h) { marcar(...h); r.auditoria = { tipo }; break; } }
        if (r.auditoria) break;
    }
    if (!r.auditoria) {
        // «parámetro vacío»: «<columna> vacío», «vacío <columna>», «sin <columna>», «sin llenar <columna>».
        for (const f of ['vacios', 'vacias', 'vacio', 'vacia', 'en blanco', 'sin llenar', 'sin dato', 'sin datos', 'sin valor', 'sin']) {
            const h = buscarFrase(ps, usada, f);
            if (!h) continue;
            marcar(...h);
            // «parámetro vacío» sin decir cuál: se pregunta. «parametro» no es la columna «Perímetro» (PQT8, 8-dic).
            ps.forEach((p, k) => { if (GENERICAS.has(p)) usada[k] = true; });
            const col = buscarColumna(ps, usada, v);
            if (col) marcar(col.i, col.j);
            r.auditoria = { tipo: 'vacio', parametro: col?.clave ?? null };
            break;
        }
    }
    if (r.auditoria) r.accion = 'auditar';

    // 2 · «por nivel», «por categoría», «por modelo»: cómo agrupar la respuesta.
    // Se puede agrupar por más de una («por modelo y categoría»): la primera manda, las demás van a `agruparTambien`.
    r.agruparTambien = [];
    const POR = [['nivel', ['nivel', 'niveles', 'piso', 'pisos', 'planta']], ['categoria', ['categoria', 'categorias', 'tipo de elemento']],
        ['modelo', ['modelo', 'modelos', 'archivo', 'disciplina']]];
    const agrupar = que => { if (!r.agruparPor) r.agruparPor = que; else if (r.agruparPor !== que && !r.agruparTambien.includes(que)) r.agruparTambien.push(que); };
    for (const [que, nombres] of POR) {
        for (const n of nombres) { const h = buscarFrase(ps, usada, `por ${n}`); if (h) { marcar(...h); agrupar(que); break; } }
    }
    if (r.agruparPor) for (const [que, nombres] of POR) {   // «… por modelo y categoría»
        for (const n of nombres) { const h = buscarFrase(ps, usada, `y ${n}`); if (h && !/^\d/.test(ps[h[1]] || '')) { marcar(...h); agrupar(que); break; } }
    }

    // 3 · La orden.
    // Puede haber más de una («muestra todo y pon la vista en planta»): la primera de la lista manda, las demás van a
    // `tambien`, en el orden de ORDENES.
    r.tambien = [];
    const deSumar = new Set();   // «volumen total»: la orden se lleva «volumen», que también es el campo
    for (const o of ORDENES) {
        for (const f of o.frases) {
            const h = buscarFrase(ps, usada, f);
            if (!h) continue;
            marcar(...h);
            if (o.accion === 'sumar') for (let k = h[0]; k < h[1]; k++) deSumar.add(k);
            if (!r.accion) r.accion = o.accion; else if (r.accion !== o.accion && !r.tambien.includes(o.accion)) r.tambien.push(o.accion);
        }
    }

    // 4 · Sumar / colorear: el campo (una columna del catálogo).
    if (r.accion === 'sumar' || r.accion === 'colorear') {
        // Primero las medidas (longitud, área, volumen), que se resuelven contra el catálogo: «Cotas::Área» si existe.
        for (const [clave, alias] of [['longitud', ['longitud', 'largo', 'metros lineales', 'ml', 'length']],
            ['area', ['area', 'superficie', 'm2', 'metros cuadrados']], ['volumen', ['volumen', 'm3', 'metros cubicos', 'volume']]]) {
            const libre = usada.map((u, k) => u && !deSumar.has(k));
            for (const a of alias) {
                const h = buscarFrase(ps, libre, a);
                if (!h) continue;
                marcar(...h);
                const enCatalogo = v.columnas.filter(c => c.forma.length === 1 && parecida(c.forma[0], clave) === 0);
                const preferida = enCatalogo.find(c => /^(cotas|dimensions|dimensiones)::/i.test(c.clave)) || enCatalogo[0];
                r.campo = preferida ? preferida.clave : `@${clave}`;
                break;
            }
            if (r.campo) break;
        }
        if (!r.campo) {
            // Cualquier otra columna, salvo una palabra de nivel seguida de un número («nivel 2» es un filtro).
            const col = buscarColumna(ps, usada, v);
            const esNivel = col && PALABRAS_DE_NIVEL.includes(ps[col.i]) && numeroDe(ps[col.j] || '') !== null;
            if (col && !esNivel) { marcar(col.i, col.j); r.campo = col.clave; }
        }
    }

    // 5 · Niveles: «nivel 3», «piso 1», «N2», «primer nivel», «3er piso».
    const añadir = (propId, valor, escrito, por) => {
        let c = r.condiciones.find(x => x.propId === propId);
        if (!c) r.condiciones.push(c = { propId, valores: [], escrito: '', por });
        if (!c.valores.includes(valor)) c.valores.push(valor);
        c.escrito = c.escrito ? `${c.escrito} · ${escrito}` : escrito;
        if (por !== 'valor') c.por = por;
    };
    for (let i = 0; i < ps.length; i++) {
        if (usada[i]) continue;
        let n = null, j = i;
        const m = /^(?:n|nv|nivel|piso|p|lvl|l)(\d+)$/.exec(ps[i]);                 // «n2», «nivel3»
        const ord = /^(\d+)(?:er|ro|do|to|vo|no|mo|°|º)$/.exec(ps[i]);              // «3er», «1ro»
        if (m) { n = Number(m[1]); j = i + 1; }
        else if (PALABRAS_DE_NIVEL.some(w => parecida(ps[i], w) === 0) && i + 1 < ps.length && numeroDe(ps[i + 1]) !== null) {
            n = numeroDe(ps[i + 1]); j = i + 2;
        } else if ((ord || ORDINALES[ps[i]] && !/^\d/.test(ps[i])) && i + 1 < ps.length && PALABRAS_DE_NIVEL.some(w => parecida(ps[i + 1], w) === 0)) {
            n = ord ? Number(ord[1]) : ORDINALES[ps[i]]; j = i + 2;
        }
        if (n === null || !v.niveles.length) continue;
        // «nivel 1» no es «Sótano 1»: los sótanos y la azotea solo si se nombran.
        const escritoSotano = ps.slice(i, j).some(p => parecida(p, 'sotano') === 0 || parecida(p, 'azotea') === 0);
        const candidatos = v.niveles.filter(x => x.numeros.has(n)
            && (escritoSotano ? x.forma.some(p => parecida(p, 'sotano') === 0 || parecida(p, 'azotea') === 0)
                : !x.forma.some(p => parecida(p, 'sotano') === 0 || parecida(p, 'azotea') === 0)));
        if (!candidatos.length) continue;
        for (const x of candidatos) añadir(x.propId, x.valor, ps.slice(i, j).join(' '), 'nivel');
        marcar(i, j);
    }

    // 6 · Valores de las facetas (categorías, disciplinas, otros), del tramo más largo al más corto.
    for (let largo = 4; largo >= 1; largo--) {
        for (let i = 0; i + largo <= ps.length; i++) {
            if (usada.slice(i, i + largo).some(Boolean)) continue;
            const tramo = ps.slice(i, i + largo);
            if (largo === 1 && VACIAS.has(tramo[0])) continue;
            let mejor = null;
            const aciertos = [];
            for (const e of v.entradas) {
                if (e.forma.length !== largo) continue;
                const coste = coinciden(tramo, e.forma);
                if (coste === null) continue;
                if (mejor === null || coste < mejor) { mejor = coste; aciertos.length = 0; }
                if (coste === mejor) aciertos.push(e);
            }
            if (!aciertos.length) continue;
            // Una palabra, una sola faceta: «tuberías» es la categoría aunque haya un nivel llamado «Tuberia»
            // (PQT8, 8-dic). Dentro de la faceta elegida sí valen varios valores («columnas» = las dos categorías).
            // Salvo que delante diga «nivel»: «el nivel tuberia» es el nivel.
            const trasNivel = i > 0 && PALABRAS_DE_NIVEL.some(w => parecida(ps[i - 1], w) === 0) && aciertos.some(e => e.tipo === 'nivel');
            if (trasNivel) marcar(i - 1, i);
            const tipoElegido = trasNivel ? 'nivel' : PRIORIDAD_DE_FACETA.find(t => aciertos.some(e => e.tipo === t)) ?? aciertos[0].tipo;
            for (const e of aciertos.filter(x => x.tipo === tipoElegido)) añadir(e.propId, e.valor, tramo.join(' '), mejor === 0 ? e.por : 'parecido');
            marcar(i, i + largo);
        }
    }

    // 6b · Una categoría que se reconoce pero que este frente NO tiene («columnas» donde no hay columnas): se dice que
    // no hay, en vez de contar el frente entero como si la palabra no estuviera (PQT8, 8-dic).
    r.ausentes = [];
    for (let largo = 3; largo >= 1; largo--) {
        for (let i = 0; i + largo <= ps.length; i++) {
            if (usada.slice(i, i + largo).some(Boolean)) continue;
            const tramo = ps.slice(i, i + largo);
            if (largo === 1 && VACIAS.has(tramo[0])) continue;
            let termino = null, menor = Infinity;   // el más parecido, bien escrito: «colunmas» → «columnas»
            for (const g of GRUPOS_DE_CATEGORIAS) for (const t of g) {
                const c = coinciden(tramo, t.split(' '));
                if (c !== null && c < menor) { menor = c; termino = t; }
            }
            if (!termino) continue;
            r.ausentes.push(termino);
            marcar(i, i + largo);
        }
    }

    // 7 · Lo que sobra y no es una palabra vacía: se dice.
    r.noEntendido = ps.filter((p, i) => !usada[i] && !VACIAS.has(p) && !/^\d+$/.test(p));
    if (!r.accion) r.accion = r.condiciones.length ? 'aislar' : (r.noEntendido.length ? 'nada' : 'nada');
    return r;
}
