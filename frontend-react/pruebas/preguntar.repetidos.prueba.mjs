// Banco de los REPETIDOS ENTRE MODELOS (11-dic-2026, docs/visor/92 §1). El hospital tiene el modelo ST-101010 con
// copias de elementos de ST-400010 (mismo elemento de Revit, mismo UniqueId): 848 columnas. Aquí, un frente de prueba
// con un segundo modelo de estructuras que copia uno de cada tres elementos del primero. Se comprueba, contra un
// oráculo que cuenta sobre la verdad de cada fila (`_v`) sin pasar por el código que se prueba:
//   · «sin repetidos»: contar y sumar cada elemento de Revit una vez, y decir cuántas copias se quitaron y la cifra con ellas;
//   · la revisión «repetidos entre modelos»: por par de modelos y categoría, cada fila aísla todas sus copias;
//   · la frase y la ficha dan lo mismo; las fichas mal formadas se rechazan con su motivo;
//   · «duplicados por modelo» agrupa por modelo (antes, por disciplina).
// Uso: node frontend-react/pruebas/preguntar.repetidos.prueba.mjs
import { crearFrente, MODELOS, COLUMNAS } from './preguntar.frente.mjs';
import { contextoDelFrente, valoresDelFrente, responder } from '../src/lib/preguntar/responder.js';
import { crearVocabulario, entender } from '../src/lib/preguntar/entender.js';
import { fichaDeIntento, validarFicha } from '../src/lib/preguntar/ficha.js';
import { ejecutarPasos } from '../src/lib/preguntar/herramienta.js';
import { inventoryRowKey } from '../src/lib/inventoryIdentity.js';

let ok = 0, mal = 0;
const caso = (nombre, cond, detalle = '') => { if (cond) ok++; else { mal++; console.error('FALLA:', nombre, detalle); } };

// ── El frente: ST-0002 copia uno de cada tres elementos de ST-0001 (mismo external_id) ───────────────────────────
const ST2 = { urn: 'urn-st2', name: 'PQT8-TAL-SEC1-XX-M3-ST-0002.rvt', codigo: 'ST' };
const MODELOS2 = [...MODELOS, ST2];
const originales = crearFrente();
const copias = originales.filter((f, i) => f.source_urn === 'urn-st' && i % 3 === 0)
    .map((f, k) => ({ ...f, source_urn: ST2.urn, dbId: 100000 + k, _v: { ...f._v, copia: true } }));
const filas = [...originales, ...copias];
const ctx = contextoDelFrente({ claves: COLUMNAS, modelos: MODELOS2 });
const vocab = crearVocabulario({ ...valoresDelFrente(filas, ctx), columnas: COLUMNAS });
const frente = { ctx, vocab };
const pregunta = frase => responder(entender(frase, vocab), filas, ctx, {});
const porFicha = ficha => { const v = validarFicha(ficha, frente); return v.ok ? responder(v.intento, filas, ctx, {}) : v; };
const numero = t => Number((/-?[\d,]+(?:\.\d+)?/.exec(String(t))?.[0] || 'NaN').replace(/,/g, ''));
const set = fs => new Set(fs.map(inventoryRowKey));
const mismas = (a, b) => a.size === b.size && [...a].every(x => b.has(x));

// Oráculo
const de = cat => filas.filter(f => !cat || f._v.cat === cat);
const unaVez = fs => { const vistos = new Set(); return fs.filter(f => (vistos.has(f.external_id) ? false : (vistos.add(f.external_id), true))); };
const volumen = fs => fs.reduce((s, f) => s + (f._v.vol ?? 0), 0);
const CATS = { 'Structural Columns': 'columnas', 'Structural Framing': 'vigas', Walls: 'muros', Floors: 'losas' };

caso('el frente tiene copias', copias.length > 50, String(copias.length));

// ── «sin repetidos»: contar ──────────────────────────────────────────────────────────────────────────────────────
for (const [cat, palabra] of Object.entries(CATS)) {
    const todas = de(cat), una = unaVez(todas), quitadas = todas.length - una.length;
    for (const frase of [`cuántas ${palabra} hay sin repetidos`, `cuantos ${palabra} sin repetir`, `${palabra} sin contar los repetidos`, `cuenta las ${palabra} sin duplicados`]) {
        const r = pregunta(frase);
        caso(`«${frase}» tiene cifra`, r.tipo === 'cifra', `${r.tipo}: ${r.texto}`);
        if (r.tipo !== 'cifra') continue;
        caso(`«${frase}» = ${una.length} (oráculo)`, numero(r.cabeza) === una.length, r.cabeza);
        caso(`«${frase}»: aísla los ${una.length} elementos sin repetir`, mismas(new Set(r.claves), set(una)));
        caso(`«${frase}»: dice las ${quitadas} copias quitadas y los ${todas.length} con ellas`,
            r.notas.some(n => n.includes(`quité ${quitadas.toLocaleString('es-PE')} copia`) && n.includes(`serían ${todas.length.toLocaleString('es-PE')} elementos`)), r.notas.join(' | '));
        caso(`«${frase}»: ya no avisa de elementos dos veces`, !r.notas.some(n => n.includes('dos veces: el mismo elemento')));
        caso(`«${frase}»: la ficha lleva sinRepetidos y da lo mismo`, (() => { const f = fichaDeIntento(entender(frase, vocab)); const x = porFicha(f); return f.sinRepetidos === true && x.cabeza === r.cabeza; })());
    }
    const sin = pregunta(`cuántas ${palabra} hay`);
    caso(`«cuántas ${palabra} hay» (sin pedirlo) sigue contando las copias: ${todas.length}`, numero(sin.cabeza) === todas.length, sin.cabeza);
    caso(`«cuántas ${palabra} hay» avisa de las ${quitadas} que están dos veces`, sin.notas.some(n => n.includes('dos veces') && n.includes(`serían ${una.length.toLocaleString('es-PE')}`)), sin.notas.join(' | '));
}

// ── «sin repetidos»: sumar ───────────────────────────────────────────────────────────────────────────────────────
for (const [cat, palabra] of Object.entries(CATS)) {
    const todas = de(cat), una = unaVez(todas);
    for (const frase of [`volumen de las ${palabra} sin repetidos`, `suma el volumen de los ${palabra} sin repetir`]) {
        const r = pregunta(frase);
        caso(`«${frase}» tiene cifra`, r.tipo === 'cifra', `${r.tipo}: ${r.texto}`);
        if (r.tipo !== 'cifra') continue;
        const esperado = volumen(una);
        caso(`«${frase}» = ${esperado.toFixed(2)} m³ (oráculo)`, Math.abs(numero(r.cabeza) - esperado) <= Math.max(0.01, esperado * 1e-4) && r.cabeza.includes('sin repetir'), r.cabeza);
        const conEllas = volumen(todas);
        const nota = r.notas.find(n => n.startsWith('Sin repetidos')) || '';
        caso(`«${frase}»: dice la suma con las copias (${conEllas.toFixed(2)})`, Math.abs(numero(nota.split('serían')[1]) - conEllas) <= Math.max(0.01, conEllas * 1e-4), nota);
    }
}

// ── Sin copias en el frente: la cifra es la misma y se dice ──────────────────────────────────────────────────────
{
    const ctx1 = contextoDelFrente({ claves: COLUMNAS, modelos: MODELOS });
    const vocab1 = crearVocabulario({ ...valoresDelFrente(originales, ctx1), columnas: COLUMNAS });
    const a = responder(entender('volumen de las columnas sin repetidos', vocab1), originales, ctx1, {});
    const b = responder(entender('volumen de las columnas', vocab1), originales, ctx1, {});
    caso('sin copias: «sin repetidos» da la misma suma', numero(a.cabeza) === numero(b.cabeza), `${a.cabeza} / ${b.cabeza}`);
    caso('sin copias: lo dice', a.notas.some(n => n.includes('ninguno de estos elementos está en dos modelos')), a.notas.join(' | '));
}

// ── Revisión «repetidos entre modelos» ───────────────────────────────────────────────────────────────────────────
{
    const ids = new Set(copias.map(f => f.external_id));
    const todasLasCopias = filas.filter(f => ids.has(f.external_id));
    for (const frase of ['repetidos entre modelos', 'qué elementos están repetidos entre modelos', 'elementos duplicados entre modelos', 'elementos que están en más de un modelo']) {
        const r = pregunta(frase);
        caso(`«${frase}» es la revisión nueva`, r.tipo === 'cifra' && r.entendi?.includes('repetidos entre modelos'), `${r.tipo}: ${r.texto} · ${r.entendi}`);
        if (r.tipo !== 'cifra') continue;
        caso(`«${frase}»: ${ids.size} elementos, ${todasLasCopias.length} copias, ${copias.length} de más`, numero(r.cabeza) === ids.size
            && r.cabeza.includes(`${todasLasCopias.length.toLocaleString('es-PE')} copias, ${copias.length.toLocaleString('es-PE')} de más`), r.cabeza);
        caso(`«${frase}»: sin la nota de «dos veces» (ya lo dice)`, !r.notas.some(n => n.includes('dos veces: el mismo elemento')));
        caso(`«${frase}»: aísla todas las copias (${todasLasCopias.length})`, mismas(new Set(r.claves), set(todasLasCopias)));
        const filasT = r.tabla?.filas || [];
        caso(`«${frase}»: tabla por par de modelos y categoría`, r.tabla?.columnas.join() === 'Modelos,Categoría,Elementos,Copias,De más'
            && filasT.every(x => x.celdas[0] === 'PQT8-TAL-SEC1-XX-M3-ST-0001 + PQT8-TAL-SEC1-XX-M3-ST-0002'), JSON.stringify(r.tabla?.columnas));
        for (const x of filasT) {
            const enCat = todasLasCopias.filter(f => f._v.cat === x.celdas[1]);
            caso(`«${frase}» fila ${x.celdas[1]}: aísla sus ${enCat.length} copias`, mismas(new Set(x.claves), set(enCat)) && numero(x.celdas[4]) === enCat.length / 2);
        }
    }
    const c = pregunta('aísla las columnas repetidas entre modelos');
    const enCols = todasLasCopias.filter(f => f._v.cat === 'Structural Columns');
    caso('«aísla las columnas repetidas entre modelos»: solo columnas, aisladas', c.tipo === 'cifra' && c.aislar === true && mismas(new Set(c.claves), set(enCols)), `${c.tipo}: ${c.texto}`);
    const porNivel = pregunta('repetidos entre modelos por nivel');
    caso('«repetidos entre modelos por nivel»: tabla por nivel', porNivel.tabla?.columnas[0] === 'Nivel', JSON.stringify(porNivel.tabla?.columnas));
    const f = porFicha({ accion: 'revisar', revision: { tipo: 'repetidosEntreModelos' }, filtros: [{ tipo: 'categoria', valores: ['Structural Columns'] }] });
    caso('ficha de la revisión = la frase', f.cabeza && numero(f.cabeza) === enCols.length / 2, f.cabeza);
    // Sin copias: lo dice, sin tabla.
    const ctx1 = contextoDelFrente({ claves: COLUMNAS, modelos: MODELOS });
    const vocab1 = crearVocabulario({ ...valoresDelFrente(originales, ctx1), columnas: COLUMNAS });
    const n = responder(entender('repetidos entre modelos', vocab1), originales, ctx1, {});
    caso('sin copias: «ningún elemento está en dos modelos»', n.tipo === 'cifra' && n.cabeza.startsWith('Ningún elemento') && !n.tabla && !n.claves.length, n.cabeza);
}

// ── «repetidos» a secas sigue siendo duplicados (misma caja), y «por modelo» agrupa por modelo ────────────────────
{
    const cajaDe = f => `${f._v.cat}|${f.dbId % 40}`;
    const r = responder(entender('elementos duplicados por modelo', vocab), filas, ctx, { cajaDe });
    caso('«elementos duplicados por modelo» es la revisión de duplicados', r.entendi?.startsWith('Revisar · duplicados'), r.entendi);
    caso('«elementos duplicados por modelo»: la tabla va por MODELO, no por disciplina', r.tabla?.columnas[0] === 'Modelo' && r.tabla.filas.some(x => x.celdas[0] === 'PQT8-TAL-SEC1-XX-M3-ST-0002'), JSON.stringify(r.tabla?.columnas));
    // 11-dic-2026 (docs/visor/93): «repetidos» a secas es «en dos modelos», como en «sin repetidos»; «duplicados», en el mismo.
    const rep = responder(entender('elementos repetidos', vocab), filas, ctx, { cajaDe });
    caso('«elementos repetidos» = en dos modelos, y dice cómo pedir los otros', rep.entendi?.startsWith('Revisar · repetidos entre modelos') && rep.notas.some(n => n.includes('«duplicados»')), rep.entendi);
    const s = responder(entender('elementos duplicados', vocab), filas, ctx, { cajaDe });
    caso('«elementos duplicados» avisa de los repetidos entre modelos', s.notas.some(n => n.includes(`${copias.length.toLocaleString('es-PE')} copias están repetidas entre modelos`)), s.notas.join(' | '));
    const sin = responder(entender('elementos duplicados', vocab), filas, ctx, { cajaDe });
    caso('«elementos duplicados» sin agrupar: por disciplina y categoría, como antes', sin.tabla?.columnas.slice(0, 2).join() === 'Disciplina,Categoría', JSON.stringify(sin.tabla?.columnas));
}

// ── Porcentaje sin repetidos (ficha): parte y total sin copias ───────────────────────────────────────────────────
{
    const cols = unaVez(de('Structural Columns'));
    const n1 = cols.filter(f => f._v.nivel === 1);
    const r = porFicha({ accion: 'contar', porcentaje: true, sinRepetidos: true,
        filtros: [{ tipo: 'categoria', valores: ['Structural Columns'], enTotal: true }, { tipo: 'nivel', valores: ['nivel 1'] }] });
    caso(`porcentaje sin repetidos: ${n1.length} de ${cols.length}`, r.cabeza?.includes(`${n1.length.toLocaleString('es-PE')} de ${cols.length.toLocaleString('es-PE')} elementos`), r.cabeza);
}

// ── Fichas mal formadas ──────────────────────────────────────────────────────────────────────────────────────────
{
    const motivo = ficha => { const v = validarFicha(ficha, frente); return v.ok ? '' : v.motivos.join(' '); };
    caso('sinRepetidos no booleano: se rechaza', motivo({ accion: 'contar', sinRepetidos: 'si' }).includes('«sinRepetidos» es true o false'));
    caso('sinRepetidos con catálogo: se rechaza', motivo({ accion: 'catalogo', sinRepetidos: true }).includes('no va con esa acción'));
    caso('sinRepetidos con la revisión de repetidos: se rechaza', motivo({ accion: 'revisar', sinRepetidos: true, revision: { tipo: 'repetidosEntreModelos' } }).includes('esa revisión los busca'));
    caso('revisión desconocida: dice las que hay, con la nueva', motivo({ accion: 'revisar', revision: { tipo: 'copias' } }).includes('repetidosEntreModelos'));
}

// ── La herramienta: encadenar «repetidos» → volumen sin repetidos ────────────────────────────────────────────────
{
    const e = ejecutarPasos([
        { nombre: 'cols', ficha: { accion: 'contar', filtros: [{ tipo: 'categoria', valores: ['Structural Columns'] }] } },
        { nombre: 'vol', ficha: { accion: 'sumar', sinRepetidos: true, medida: { medida: 'volumen' }, filtros: [{ tipo: 'elementos', de: 'cols' }] } },
        { nombre: 'rep', ficha: { accion: 'revisar', revision: { tipo: 'repetidosEntreModelos' }, filtros: [{ tipo: 'elementos', de: 'cols' }] } },
    ], { ...frente, filas });
    caso('herramienta: tres pasos bien', e.ok && e.pasos.every(p => p.cifra), JSON.stringify(e.pasos.map(p => p.motivos)));
    caso('herramienta: el volumen sin repetidos = la frase', e.pasos[1].cifra === pregunta('volumen de las columnas sin repetidos').cabeza, e.pasos[1].cifra);
    caso('herramienta: la revisión = la frase', e.pasos[2].cifra === pregunta('columnas repetidas entre modelos').cabeza, `${e.pasos[2].cifra} / ${pregunta('columnas repetidas entre modelos').cabeza}`);
}

console.log(`${ok}/${ok + mal}`);
process.exit(mal ? 1 : 0);
