// Banco de Preguntar POR COMBINACIONES (docs/visor/86 §8, regla 5 del dueño). Las frases se generan cruzando
// verbo × medida × categoría × nivel × modelo × agrupación × formas de escribir (mayúsculas, tildes, errores de
// tipeo, sinónimos). Cada una tiene que dar la respuesta CORRECTA, comprobada contra un oráculo que cuenta sobre la
// verdad guardada en cada fila (`_v`) sin pasar por el código que se prueba, o un «no entiendo». NUNCA una cifra
// equivocada, ni una cifra con palabras sin usar (se inyectan palabras sueltas para comprobarlo).
// Uso: node frontend-react/pruebas/preguntar.responder.prueba.mjs
import { prepararFrente, MODELOS } from './preguntar.frente.mjs';
import { entender } from '../src/lib/preguntar/entender.js';
import { responder } from '../src/lib/preguntar/responder.js';
import { agruparModelos } from '../src/lib/gruposDeModelos.js';
import { inventoryRowKey } from '../src/lib/inventoryIdentity.js';
import { fichaDeIntento, validarFicha } from '../src/lib/preguntar/ficha.js';

const { filas, ctx, vocab } = prepararFrente();

// ── Formas de escribir ────────────────────────────────────────────────────────────────────────────────────────────
const CATEGORIAS = {
    'Structural Columns': ['columnas', 'COLUMNAS', 'columas', 'pilares', 'Columna'],
    'Structural Framing': ['vigas', 'VIGAS', 'viags'],
    Floors: ['losas', 'LOSAS', 'lsoas'],
    Walls: ['muros', 'MUROS', 'paredes', 'mruos'],
    Doors: ['puertas', 'PUERTAS', 'pueras'],
    Pipes: ['tuberias', 'tuberías', 'TUBERIAS', 'caneria', 'tuebrias'],
    'Plumbing Fixtures': ['aparatos sanitarios'],
};
const NIVELES = {
    1: ['nivel 1', 'NIVEL 1', 'nivle 1', 'piso 1', 'n1', 'NIVEL 01', 'primer nivel', '1er piso'],
    2: ['nivel 2', 'NIVEL 2', 'segundo nivel', 'piso 2', 'N2'],
    3: ['nivel 3', 'tercer piso', 'NIVLE 3'],
    S: ['nivel sotano', 'NIVEL SÓTANO', 'sotano'],
    A: ['azotea', 'la azotea'],
};
const MODELO = { ST: ['estructuras', 'ESTRUCTURAS', 'estrucutras'], AR: ['arquitectura'], PL: ['sanitarias'] };
const GRUPOS = { '': [], 'por nivel': ['nivel'], 'en cada nivel': ['nivel'], 'por modelo': ['modelo'], 'por cada modelo': ['modelo'],
    'por categoria': ['categoria'], 'por nivel y modelo': ['nivel', 'modelo'], 'por disciplina': ['disciplina'], 'por especialidad': ['disciplina'] };
const CONTAR = ['cuantos', 'CUANTAS', '¿cuántos hay de', 'cuenta'];
const AISLAR = ['aisla', 'AISLA', 'muestrame', 'ver'];
const MEDIDAS = { vol: ['volumen de', 'VOLUMEN DE', 'suma el volumen de'], lon: ['longitud de', 'largo de', 'suma la longitud de'],
    area: ['area de', 'superficie de'] };

// ── Oráculo: sobre la verdad de cada fila ─────────────────────────────────────────────────────────────────────────
const rotulo = new Map(agruparModelos(MODELOS).flatMap(g => g.modelos.map(m => [m.urn, g.rotulo])));
const ESCRITURA = new Map(filas.map(f => [f, ctx.nivelDe(f) ?? '(sin valor)']));
const archivo = new Map(MODELOS.map(m => [m.urn, m.name.replace(/\.rvt$/, '')]));
const etiqueta = { nivel: f => ESCRITURA.get(f), modelo: f => archivo.get(f.source_urn), disciplina: f => rotulo.get(f.source_urn), categoria: f => f._v.cat };
const oraculo = ({ cat, nivel, modelo, marcaVacia }) => filas.filter(f => (!cat || f._v.cat === cat) && (nivel === undefined || f._v.nivel === nivel)
    && (!modelo || f._v.modelo === modelo) && (!marcaVacia || f._v.marcaVacia));
const clavesDe = fs => new Set(fs.map(inventoryRowKey));
const mismas = (a, b) => a.size === b.size && [...a].every(x => b.has(x));
const numeroDe = texto => Number((/[\d,]+(?:\.\d+)?/.exec(texto)?.[0] || 'NaN').replace(/,/g, ''));

// ── Generar ───────────────────────────────────────────────────────────────────────────────────────────────────────
const casos = [];
const nivelesConNinguno = [[undefined, ['']], ...Object.entries(NIVELES).map(([k, fs]) => [/^\d$/.test(k) ? Number(k) : k, fs])];
const modelosConNinguno = [[null, ['']], ...Object.entries(MODELO)];
for (const [cat, catForms] of Object.entries(CATEGORIAS)) for (const catForm of catForms) {
    for (const [nivel, nivForms] of nivelesConNinguno) for (const nivForm of nivForms) {
        for (const [modelo, modForms] of modelosConNinguno) for (const modForm of modForms) {
            const filtros = [catForm, nivForm ? `del ${nivForm}` : '', modForm ? `de ${modForm}` : ''].filter(Boolean).join(' ');
            const esperado = { cat, nivel, modelo };
            for (const [g, grupos] of Object.entries(GRUPOS)) {
                for (const v of CONTAR) casos.push({ frase: `${v} ${filtros} ${g}`, tipo: 'contar', esperado, grupos });
                casos.push({ frase: `${AISLAR[casos.length % AISLAR.length]} ${filtros} ${g}`, tipo: 'aislar', esperado, grupos });
                for (const [m, formas] of Object.entries(MEDIDAS)) casos.push({ frase: `${formas[casos.length % formas.length]} ${filtros} ${g}`, tipo: 'sumar', medida: m, esperado, grupos });
            }
            casos.push({ frase: `${filtros} con marca vacía`, tipo: 'marca', esperado: { ...esperado, marcaVacia: true }, grupos: [] });
            casos.push({ frase: `MARCA VACIA EN ${filtros}`, tipo: 'marca', esperado: { ...esperado, marcaVacia: true }, grupos: [] });
        }
    }
}
// Muestra fija (cada k-ésimo) para que el banco tarde segundos, no minutos; siempre las mismas frases.
const PASO = process.env.TODAS ? 1 : Math.max(1, Math.floor(casos.length / 6000));   // TODAS=1: las 180.000
const muestra = casos.filter((_, i) => i % PASO === 0);

// ── Comprobar ─────────────────────────────────────────────────────────────────────────────────────────────────────
let bien = 0, noEntiende = 0;
const fichaMal = [];
const fallos = [];
const caja = f => `c${f.dbId}`;
for (const c of muestra) {
    const i = entender(c.frase, vocab);
    const r = responder(i, filas, ctx, { cajaDe: caja });
    const error = (por) => fallos.push({ frase: c.frase, por, entendi: r.entendi, texto: r.texto, uso: i.uso?.filter(([, u]) => !u).map(([p]) => p) });
    if (r.tipo !== 'cifra') {
        if (r.tipo === 'duda') { noEntiende++; continue; }
        error(`tipo ${r.tipo}`); continue;
    }
    if (i.dudas.length) { error('cifra con palabras sin usar'); continue; }
    const oracFilas = oraculo(c.esperado);
    if (!mismas(new Set(r.claves), clavesDe(oracFilas))) { error(`elementos ${r.claves.length} ≠ ${oracFilas.length}`); continue; }
    if (c.tipo === 'sumar') {
        const v = c.medida;
        const conDato = oracFilas.filter(f => f._v[v] !== null);
        const suma = conDato.reduce((s, f) => s + f._v[v], 0);
        if (!conDato.length) { if (!/sin dato/.test(r.texto)) { error('suma sin datos'); continue; } }
        else if (Math.abs(numeroDe(r.texto) - suma) > (suma >= 1000 ? 0.051 : 0.0051)) { error(`suma ${numeroDe(r.texto)} ≠ ${suma.toFixed(3)}`); continue; }
    }
    if (c.tipo === 'aislar' && r.aislar !== true) { error('no aísla'); continue; }
    if (c.grupos.length) {
        const esperadoTabla = new Map();
        for (const f of oracFilas) { const k = c.grupos.map(g => etiqueta[g](f)).join('|'); esperadoTabla.set(k, (esperadoTabla.get(k) || 0) + 1); }
        const real = new Map((r.tabla?.filas || []).map(x => [x.celdas.slice(0, c.grupos.length).join('|'), Number(x.celdas[c.grupos.length].replace(/,/g, ''))]));
        const igual = real.size === esperadoTabla.size && [...esperadoTabla].every(([k, n]) => real.get(k) === n);
        if (!igual) { error('tabla agrupada distinta'); continue; }
    }
    // La ficha (docs/visor/89): la frase traducida a ficha, validada, da los mismos elementos.
    const v = validarFicha(JSON.parse(JSON.stringify(fichaDeIntento(i))), { ctx, vocab });
    const r2 = v.ok ? responder(v.intento, filas, ctx, { cajaDe: caja }) : null;
    if (!v.ok || r2.tipo !== 'cifra' || !mismas(new Set(r2.claves), new Set(r.claves)) || r2.texto.split(' ')[0] !== r.texto.split(' ')[0]) { fichaMal.push({ frase: c.frase, motivos: v.motivos, r2: r2?.texto }); continue; }
    bien++;
}

// ── Palabras que sobran: nunca cifra ──────────────────────────────────────────────────────────────────────────────
const SOBRAN = ['placas', 'rojas', 'grandes', '7', 'del bloque b', 'nuevas', 'que atraviesan vigas', 'de 4 pulgadas y media'];
let sobraBien = 0;
const sobraFallos = [];
const inyectadas = muestra.filter((_, i) => i % 7 === 0).map((c, k) => {
    const ps = c.frase.split(' ');
    const pos = 1 + (k % Math.max(1, ps.length - 1));
    return [...ps.slice(0, pos), SOBRAN[k % SOBRAN.length], ...ps.slice(pos)].join(' ');
});
for (const frase of inyectadas) {
    const r = responder(entender(frase, vocab), filas, ctx, { cajaDe: caja });
    if (r.tipo === 'cifra') sobraFallos.push({ frase, texto: r.texto, entendi: r.entendi }); else sobraBien++;
}

for (const f of fallos.slice(0, 15)) console.log('✗', JSON.stringify(f));
for (const f of sobraFallos.slice(0, 10)) console.log('✗ SOBRA', JSON.stringify(f));
for (const f of fichaMal.slice(0, 10)) console.log('✗ FICHA', JSON.stringify(f));
console.log(JSON.stringify({ suite: 'preguntar.combinaciones', generadas: casos.length, probadas: muestra.length, correctas: bien,
    noEntendidas: noEntiende, equivocadas: fallos.length, fichaDistinta: fichaMal.length, conPalabraQueSobra: `${sobraBien}/${inyectadas.length} sin cifra` }));
process.exitCode = fallos.length || sobraFallos.length || fichaMal.length ? 1 : 0;
