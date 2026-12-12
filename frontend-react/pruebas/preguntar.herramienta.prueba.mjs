// Banco de la HERRAMIENTA para un modelo de lenguaje (docs/visor/91 §5, Parte 4). Sin IA y sin red: se comprueba que
// los pasos encadenados dan EXACTAMENTE lo mismo que la frase equivalente en la caja de Preguntar, que lo que no vale
// no da cifra (y dice por qué), que el resultado no lleva listas de elementos, y que el resumen del frente es estable.
//   node frontend-react/pruebas/preguntar.herramienta.prueba.mjs
import { prepararFrente } from './preguntar.frente.mjs';
import { entender } from '../src/lib/preguntar/entender.js';
import { responder } from '../src/lib/preguntar/responder.js';
import { ejecutarPasos, resumenDelVocabulario, HERRAMIENTA, HERRAMIENTAS, MAX_PASOS, huellaDeTexto, buscarColumnas } from '../src/lib/preguntar/herramienta.js';
import { ACCIONES, CAMPOS_DE_FILTRO, REVISIONES } from '../src/lib/preguntar/ficha.js';

let ok = 0, mal = 0;
const caso = (nombre, cond, detalle = '') => { if (cond) ok++; else { mal++; console.error('FALLA:', nombre, detalle); } };
const frente = prepararFrente();
const { filas, ctx, vocab } = frente;
const directa = frase => responder(entender(frase, vocab), filas, ctx, {});

{
    const e = ejecutarPasos([
        { nombre: 'muros_n2', ficha: { accion: 'contar', filtros: [{ tipo: 'categoria', valores: ['Walls'] }, { tipo: 'nivel', valores: ['nivel 2'] }] } },
        { nombre: 'volumen', ficha: { accion: 'sumar', medida: { medida: 'volumen' }, filtros: [{ tipo: 'elementos', de: 'muros_n2' }] } },
        { nombre: 'por_modelo', ficha: { accion: 'contar', agrupar: ['modelo'], filtros: [{ tipo: 'elementos', de: 'muros_n2' }] } },
    ], frente);
    caso('tres pasos encadenados, todos bien', e.ok && e.pasos.length === 3, JSON.stringify(e.pasos.map(p => p.motivos)));
    caso('paso 1 = «cuántos muros hay en el nivel 2»', e.pasos[0].cifra === directa('cuántos muros hay en el nivel 2').cabeza, e.pasos[0].cifra);
    caso('paso 2 = «volumen de los muros del nivel 2»', e.pasos[1].cifra === directa('volumen de los muros del nivel 2').cabeza, `${e.pasos[1].cifra} / ${directa('volumen de los muros del nivel 2').cabeza}`);
    caso('paso 3: tabla por modelo con los mismos elementos', e.pasos[2].tabla?.filas.length > 0 && e.pasos[2].elementos === e.pasos[0].elementos);
    caso('el resultado NO lleva claves de elementos (solo cuántos)', !JSON.stringify(e.pasos).includes('|') && e.pasos.every(p => !('claves' in p)));
    caso('...pero el panel sí las tiene, por nombre', e.claves.get('muros_n2').length === e.pasos[0].elementos);
}
{
    const e = ejecutarPasos([
        { nombre: 'malo', ficha: { accion: 'contar', filtros: [{ tipo: 'categoria', valores: ['Zapatas'] }] } },
        { nombre: 'sigue', ficha: { accion: 'contar', filtros: [{ tipo: 'elementos', de: 'malo' }] } },
        { nombre: 'otro', ficha: { accion: 'contar', filtros: [{ tipo: 'elementos', de: 'despues' }] } },
        { nombre: 'despues', ficha: { accion: 'contar' } },
        { nombre: 'despues', ficha: { accion: 'contar' } },
        { nombre: 'Mal Nombre', ficha: { accion: 'contar' } },
    ], frente);
    caso('una categoría que no existe: sin cifra, con el motivo', !e.pasos[0].ok && /no existe «Zapatas»/.test(e.pasos[0].motivos[0]) && !('cifra' in e.pasos[0]));
    caso('...el que dependía de él tampoco', !e.pasos[1].ok && /no dio resultado/.test(e.pasos[1].motivos[0]));
    caso('usar un paso posterior: no', !e.pasos[2].ok && /no es un paso anterior/.test(e.pasos[2].motivos[0]));
    caso('nombre repetido y nombre mal escrito: no', !e.pasos[4].ok && /repetido/.test(e.pasos[4].motivos[0]) && !e.pasos[5].ok);
    caso('los que valen se responden igual', e.pasos[3].ok && e.pasos[3].elementos === filas.length && !e.ok);
}
caso('tope de pasos', !ejecutarPasos(Array.from({ length: MAX_PASOS + 1 }, (_, i) => ({ nombre: `p${i}`, ficha: { accion: 'contar' } })), frente).ok);
caso('sin pasos: no', !ejecutarPasos([], frente).ok);
{
    const e = ejecutarPasos([{ nombre: 'tipos', ficha: { accion: 'contar', agrupar: [{ columna: 'tipo' }] } }], frente);
    caso('tabla recortada a 25 filas, con cuántas había', e.pasos[0].tabla.filas.length <= 25 && e.pasos[0].tabla.filasTotales >= e.pasos[0].tabla.filas.length);
}
{
    const a = resumenDelVocabulario(vocab, ctx, filas);
    const vocab2 = { ...vocab, categorias: [...vocab.categorias].reverse(), disciplinas: [...vocab.disciplinas].reverse() };
    const ctx2 = { ...ctx, claves: [...ctx.claves].reverse() };
    const b = resumenDelVocabulario(vocab2, ctx2, [...filas].reverse());
    caso('el resumen del frente no depende del orden: mismo texto, misma huella', a.texto === b.texto && a.huella === b.huella);
    caso('...cambia si cambia el frente', resumenDelVocabulario(vocab, ctx, filas.slice(1)).huella !== a.huella);
    caso('...lleva categorías con cuántos, niveles, disciplinas y los grupos de columnas con cuántas', /Walls \[\d+\]/.test(a.texto) && /NIVELES/.test(a.texto) && /DISCIPLINAS: .*ST/.test(a.texto)
        && /GRUPOS DE COLUMNAS .*Cotas \[\d+\]/.test(a.texto) && !a.texto.includes('Cotas::Volumen'), a.texto);
}
caso('la definición nombra todas las acciones, filtros y revisiones de la ficha',
    ACCIONES.every(x => HERRAMIENTA.description.includes(x)) && Object.keys(CAMPOS_DE_FILTRO).every(x => HERRAMIENTA.description.includes(`${x}{`))
    && REVISIONES.every(x => HERRAMIENTA.description.includes(x)));
caso('...y es estable (no depende del frente)', huellaDeTexto(JSON.stringify(HERRAMIENTA)) === huellaDeTexto(JSON.stringify(HERRAMIENTA)) && !JSON.stringify(HERRAMIENTA).includes('Walls'));
caso('el filtro «de» está documentado', HERRAMIENTA.description.includes('"de"'));

// buscar_columnas: las 4.236 columnas del hospital no caben en el resumen (121.000 caracteres, medido el 10-dic-2026).
const CLAVES = ['Cotas::Diámetro', 'Mecánica::Diámetro', 'Cotas::Diámetro exterior', 'Datos de identidad::Marca', 'Datos de identidad::Marca de tipo',
    'Otros::03_05_DSI_CodigoDePartida1', 'Cotas::Longitud'];
let bc = buscarColumnas('DIAMETRO', CLAVES);
caso('buscar columnas: sin tildes ni mayúsculas, exactas primero y en orden fijo',
    bc.total === 3 && JSON.stringify(bc.claves) === JSON.stringify(['Cotas::Diámetro', 'Mecánica::Diámetro', 'Cotas::Diámetro exterior']), JSON.stringify(bc));
bc = buscarColumnas('marca tipo', CLAVES);
caso('...todas las palabras tienen que estar', bc.total === 1 && bc.claves[0] === 'Datos de identidad::Marca de tipo');
caso('...por el grupo también', buscarColumnas('mecanica diametro', CLAVES).claves[0] === 'Mecánica::Diámetro');
caso('...con tope', buscarColumnas('a', CLAVES, { limite: 2 }).claves.length === 2 && buscarColumnas('', CLAVES).total === 0);
{
    const muchas = Array.from({ length: 4236 }, (_, i) => `Grupo ${i % 53}::Parámetro largo de ejemplo ${i}`);
    const r = resumenDelVocabulario(vocab, { ...ctx, claves: muchas }, filas);
    caso('el resumen NO lista las columnas una a una: con 4.236 columnas sigue corto', r.caracteres < 6000 && r.texto.includes('4236 columnas') && !r.texto.includes('ejemplo 4235'), String(r.caracteres));
}
caso('las dos herramientas tienen nombre y esquema', HERRAMIENTAS.map(h => h.name).join() === 'consultar_modelo,buscar_columnas' && HERRAMIENTAS.every(h => h.input_schema?.type === 'object'));

{   // Las 17 con Claude (11-dic-2026): pidió los niveles mal escritos por disciplina y en porcentaje; la ficha dio «0 %» y dijo «ninguno».
    const mal2 = { accion: 'revisar', revision: { tipo: 'nivelesMal' } };
    const [a, b] = ejecutarPasos([{ nombre: 'a', ficha: mal2 }, { nombre: 'b', ficha: { ...mal2, agrupar: 'disciplina', porcentaje: true } }], frente).pasos;
    caso('niveles mal escritos: dice cuántos elementos hay que corregir', a.ok && a.elementos >= 1, JSON.stringify(a).slice(0, 300));
    caso('...y en porcentaje no sale 0', b.ok && !/^0 %/.test(b.cifra) && b.elementos === a.elementos, b.cifra || JSON.stringify(b.motivos));
    caso('«agrupar: disciplina», sin lista, vale', b.ok && b.tabla?.filas.length > 0);
}
console.log(`${ok}/${ok + mal}`);
process.exit(mal ? 1 : 0);
