// Banco de la COMPROBACIÓN, la CALCULADORA y APRENDER de Preguntar (docs/visor/93 §3 y §4). SIN red y SIN Claude: un
// backend falso devuelve lo que escribiría Claude, bien y mal, y se comprueba qué se marca, qué vuelve a Claude, qué se
// guarda y que una frase guardada se responde después sin llamarlo.
//   node frontend-react/pruebas/preguntar.comprobar.prueba.mjs
import { prepararFrente, MODELOS } from './preguntar.frente.mjs';
import { calcularPaso } from '../src/lib/preguntar/calcular.js';
import { cantidadesDe, comprobar, lecturasDe, textoConMarcas } from '../src/lib/preguntar/comprobar.js';
import { ejecutarPasos } from '../src/lib/preguntar/herramienta.js';
import { preguntarAClaude } from '../src/lib/preguntar/conClaude.js';
import { responderConGramatica } from '../src/lib/preguntar/motor.js';
import { aprender, aprendidaDe } from '../src/lib/preguntar/almacenDelFrente.js';
import { aplicar, crearManos } from '../src/lib/preguntar/manos.js';
import { crearMemoria } from '../src/lib/preguntar/pantalla.js';
import { crearVisorFalso } from './preguntar.visor.mjs';

let ok = 0, mal = 0;
const caso = (nombre, cond, detalle = '') => { if (cond) ok++; else { mal++; console.error('FALLA:', nombre, detalle); } };
const base = prepararFrente();
const { filas, ctx, vocab } = base;
const n = cond => filas.filter(cond).length;
const ejecutar = pasos => ejecutarPasos(pasos, { filas, ctx, vocab, op: {} });
const cat = (...valores) => ({ tipo: 'categoria', valores });

// ── Calculadora ───────────────────────────────────────────────────────────────────────────────────────────────────
{
    const col = n(f => f._v.cat === 'Structural Columns'), muros = n(f => f._v.cat === 'Walls');
    const volDe = (c, niv) => filas.filter(f => f._v.cat === c && f._v.nivel === niv).reduce((s, f) => s + f._v.vol, 0);
    const e = ejecutar([
        { nombre: 'cols', ficha: { accion: 'contar', filtros: [cat('Structural Columns')] } },
        { nombre: 'muros', ficha: { accion: 'contar', filtros: [cat('Walls')] } },
        { nombre: 'v1', ficha: { accion: 'sumar', filtros: [cat('Structural Columns'), { tipo: 'nivel', valores: ['nivel 1'] }], medida: { medida: 'volumen' } } },
        { nombre: 'v2', ficha: { accion: 'sumar', filtros: [cat('Structural Columns'), { tipo: 'nivel', valores: ['nivel 2'] }], medida: { medida: 'volumen' } } },
        { nombre: 'por_nivel', ficha: { accion: 'contar', filtros: [cat('Walls')], agrupar: ['disciplina'] } },
        { nombre: 'resta', calculo: { op: 'diferencia', de: ['muros', 'cols'] } },
        { nombre: 'pct', calculo: { op: 'porcentaje', de: ['v2', 'v1'] } },
        { nombre: 'razon', calculo: { op: 'razon', de: ['v1', 'cols'] } },
        { nombre: 'suma', calculo: { op: 'suma', de: ['muros', 'cols', 'resta'] } },
        { nombre: 'de_tabla', calculo: { op: 'porcentaje', de: [{ paso: 'por_nivel', fila: 'ST' }, 'muros'] } },
    ]);
    const v = k => e.valores.get(k)?.valor, p = k => e.pasos.find(x => x.nombre === k);
    caso('diferencia', v('resta') === muros - col, String(v('resta')));
    caso('porcentaje: con las sumas enteras, no las redondeadas', Math.abs(v('pct') - 100 * volDe('Structural Columns', 2) / volDe('Structural Columns', 1)) < 1e-9, `${v('pct')}`);
    caso('razón con unidades distintas', Math.abs(v('razon') - volDe('Structural Columns', 1) / col) < 1e-9 && /m³ por/.test(p('razon').cifra), p('razon').cifra);
    caso('suma de varios, uno de ellos calculado', v('suma') === muros + col + (muros - col));
    caso('una celda de la tabla, por su fila', Math.abs(v('de_tabla') - 100 * n(f => f._v.cat === 'Walls' && f._v.modelo === 'ST') / muros) < 1e-9, p('de_tabla').motivos?.join(' '));
    caso('la cuenta se ve con sus operandos', /Calculadora · diferencia: .*\[muros\] − .*\[cols\] = /.test(p('resta').entendi), p('resta').entendi);
    const malos = [[{ op: 'resta', de: ['muros', 'cols'] }, /No hay ninguna operación/], [{ op: 'diferencia', de: ['muros', 12] }, /números sueltos/], [{ op: 'diferencia', de: ['muros', 'nada'] }, /no es un paso anterior/],
        [{ op: 'diferencia', de: ['muros', 'v1'] }, /unidades distintas/], [{ op: 'suma', de: ['muros'] }, /2 a/], [{ op: 'suma', de: ['muros', { paso: 'por_nivel', fila: 'XX' }] }, /ninguna fila «XX»/], [{ op: 'suma', de: ['muros', 'cols'], x: 1 }, /no es un campo/]];
    for (const [c, re] of malos) { const r = calcularPaso(c, e.valores); caso(`no calcula: ${JSON.stringify(c)}`, !r.ok && re.test(r.motivos[0]), r.motivos?.[0]); }
    const cero = ejecutar([{ nombre: 'a', ficha: { accion: 'contar' } }, { nombre: 'b', ficha: { accion: 'contar', filtros: [cat('Doors'), { tipo: 'disciplina', valores: ['ST · Estructuras'] }] } }, { nombre: 'c', calculo: { op: 'porcentaje', de: ['a', 'b'] } }]);
    caso('no divide entre cero', !cero.pasos[2].ok && /es 0/.test(cero.pasos[2].motivos[0]), JSON.stringify(cero.pasos[2]));
}

// ── Leer números en los dos formatos, y qué números son nombres ───────────────────────────────────────────────────
{
    const l = t => lecturasDe(t).map(x => x.valor).join('/');
    caso('1.234,5 y 1,234.5', l('1.234,5') === '1234.5' && l('1,234.5') === '1234.5');
    caso('1.234: miles o decimales', l('1.234') === '1234/1.234' && l('12,5') === '12.5' && l('1.234.567') === '1234567' && l('1 234') === '1234');
    const c = t => cantidadesDe(t).map(x => x.escrito).join('|');
    caso('nombres: no son cantidades', c('ST-101010, C1, 15x30, 2.º nivel, Nivel 2, «Nivel 1», f\'c 280, [paso_2], paso 3') === '', c('ST-101010, C1, 15x30, 2.º nivel, Nivel 2, «Nivel 1», f\'c 280, [paso_2], paso 3'));
    caso('cantidades: sí', c('1. Hay 1.397 columnas y 5.893,2 m³ (96,2 %).') === '1.397|5.893,2|96,2', c('1. Hay 1.397 columnas y 5.893,2 m³ (96,2 %).'));
    caso('niveles 1 y 2: nombres', c('entre los niveles 1 y 2 hay 35') === '35', c('entre los niveles 1 y 2 hay 35'));
}

// ── Comprobar un texto contra los resultados ──────────────────────────────────────────────────────────────────────
const niveles = filtros => ({ accion: 'revisar', revision: { tipo: 'nivelesMal' }, ...(filtros ? { filtros } : {}) });
{
    const muros = n(f => f._v.cat === 'Walls');
    const e = ejecutar([
        { nombre: 'muros', ficha: { accion: 'contar', filtros: [cat('Walls')] } },
        { nombre: 'puertas_st', ficha: { accion: 'contar', filtros: [cat('Doors'), { tipo: 'disciplina', valores: ['ST · Estructuras'] }] } },
        { nombre: 'vol', ficha: { accion: 'sumar', filtros: [cat('Walls')], medida: { medida: 'volumen' } } },
        { nombre: 'mal', ficha: niveles() },
    ]);
    const rev = (t, mas = {}) => comprobar(t, { pasos: e.internos, pregunta: mas.pregunta ?? '', vocab, ctx, lectura: mas.lectura ?? null, otros: mas.otros ?? [] });
    const vol = e.valores.get('vol').valor;
    caso('la cifra de la ficha: con respaldo', rev(`Hay ${muros} muros [muros].`).ok);
    caso('en el otro formato y redondeada: con respaldo', rev(`Suman ${Math.round(vol).toLocaleString('de-DE')} m³ [vol].`).ok, JSON.stringify(rev(`Suman ${Math.round(vol).toLocaleString('de-DE')} m³ [vol].`).marcas));
    const inventada = rev(`Hay ${muros} muros [muros], unos ${muros + 37} con las copias.`);
    caso('una cifra inventada: marcada, y solo esa', inventada.marcas.length === 1 && inventada.marcas[0].escrito === String(muros + 37), JSON.stringify(inventada.marcas));
    caso('...y se enseña donde está', textoConMarcas('a 12 b', [{ inicio: 2, fin: 4 }]).map(x => (x.marca ? `<${x.texto}>` : x.texto)).join('') === 'a <12> b');
    caso('la cifra de la pregunta vale', rev('De los 4.233,6 m³ que dices, no todo es concreto.', { pregunta: '¿4.233,6 m³ es confiable?' }).ok);
    caso('«no hay» con la ficha que da cero', rev('No hay puertas en estructuras [puertas_st].').ok, JSON.stringify(rev('No hay puertas en estructuras [puertas_st].').marcas));
    const ancho = rev('No hay ninguna puerta [puertas_st].');
    caso('«no hay» más ancho que su ficha: marcado, dice dónde se miró', ancho.marcas[0]?.tipo === 'negacion' && /solo se miró en ST/.test(ancho.marcas[0].motivo), JSON.stringify(ancho.marcas));
    caso('«no hay» sin ninguna ficha: marcado', /no sale de ninguna consulta/.test(rev('No hay vigas sin nivel.').marcas[0]?.motivo ?? '') || /solo se miró/.test(rev('No hay vigas sin nivel.').marcas[0]?.motivo ?? ''));
    caso('«ningún nivel mal escrito» con la ficha que da 3: marcado', /\[mal\] dio/.test(rev('Ningún nivel está mal escrito [mal].').marcas[0]?.motivo ?? ''), JSON.stringify(rev('Ningún nivel está mal escrito [mal].').marcas));
    caso('algo que no existe en el frente: con respaldo', rev('No existe la categoría «encofrados» en el frente.').ok, JSON.stringify(rev('No existe la categoría «encofrados» en el frente.').marcas));
    caso('...y si existe, marcado', !rev('No existe la categoría «Doors» en el frente.').ok);
    caso('«no hay forma de…» no es una cifra', rev('No hay forma de medir eso con una ficha.').ok);
    caso('«todos» sin citar: marcado; citando, no', !rev('Todos los muros tienen marca.').ok && rev('Todos los muros están contados [muros].').ok);
    const sel = k => ({ seleccion: { claves: k } });
    caso('«no hay nada seleccionado» se mira en el visor', rev('No hay nada seleccionado.', { lectura: sel([]) }).ok && !rev('No hay nada seleccionado.', { lectura: sel(['x']) }).ok);
}

// ── El fallo del 11-dic: «ningún nivel mal escrito», mirado disciplina por disciplina ─────────────────────────────
{
    const porDisciplina = ['ST · Estructuras', 'AR · Arquitectura', 'PL'].map(d => ({ nombre: `mal_${d.slice(0, 2).toLowerCase()}`, ficha: niveles([{ tipo: 'disciplina', valores: [d] }]) }));
    const e = ejecutar(porDisciplina), todo = ejecutar([{ nombre: 'mal', ficha: niveles() }]);
    caso('el frente tiene niveles escritos de varias formas', todo.valores.get('mal').valor > 0, todo.pasos[0].cifra);
    caso('por disciplina también salen: se compara con todo el frente', e.pasos.every(p => p.ok) && e.pasos.some(p => e.valores.get(p.nombre).valor > 0), e.pasos.map(p => p.cifra).join(' / '));
}

// ── Claude escribe mal: vuelve UNA vez, y si sigue igual, marcado ─────────────────────────────────────────────────
const backend = (...respuestas) => { const vistas = []; return { vistas, pedir: async (_m, _r, cuerpo) => { vistas.push(JSON.parse(JSON.stringify(cuerpo))); return respuestas.shift(); } }; };
const okJ = json => ({ ok: true, status: 200, json: { success: true, id: 9, pedidos: [], consultas: 1, vueltas: 2, costo_usd: 0.05, ms_claude: 5000, tokens: {}, ...json } });
const pide = pasos => okJ({ estado: 'en_curso', pedidos: [{ id: 'p', nombre: 'consultar_modelo', entrada: { pasos } }] });
const dice = (texto, mas) => okJ({ estado: 'respondida', texto, ...mas });
const PASO_MUROS = [{ nombre: 'muros', ficha: { accion: 'contar', filtros: [cat('Walls')] } }];
const muros = n(f => f._v.cat === 'Walls');
const visor = () => crearVisorFalso(filas, { modelos: MODELOS.map(m => m.urn) });
const preguntar = (b, frase = 'revisa los muros', mas = {}) => preguntarAClaude({ pedir: b.pedir, scope: 'F', frase, frente: { ...base, op: {}, ...mas }, reloj: () => 0 });
{
    const b = backend(pide(PASO_MUROS), dice('Hay 999999 muros [muros].'), dice(`Hay ${muros} muros [muros].`, { costo_usd: 0.07 }));
    const r = await preguntar(b);
    caso('lo que no cuadra vuelve a Claude, con su motivo', b.vistas[2]?.accion === 'corregir' && b.vistas[2].id === 9 && /999999/.test(b.vistas[2].problemas[0]), JSON.stringify(b.vistas[2]));
    caso('...y se enseña lo corregido, sin marcas, con el costo entero', r.texto === `Hay ${muros} muros [muros].` && !r.marcas.length && r.corregida && r.costoUsd === 0.07, JSON.stringify({ ...r, pasos: 0 }));
}
{
    const b = backend(pide(PASO_MUROS), dice('Hay 999999 muros [muros].'), dice('Son 999999 muros.'));
    const r = await preguntar(b);
    caso('si insiste: una sola corrección, y marcado', b.vistas.length === 3 && r.marcas.length === 1 && r.marcas[0].escrito === '999999' && !r.paraAprender.length);
}
{
    const b = backend(pide(PASO_MUROS), dice('Hay 999999 muros [muros].'), { ok: false, status: 400, json: { error: 'Acción no válida.' } });
    const r = await preguntar(b);
    caso('un servidor anterior, que no sabe corregir: se enseña marcado', r.tipo === 'claude' && r.estado === 'respondida' && r.marcas.length === 1);
}
{
    const b = backend(pide(PASO_MUROS), dice('Hay 999999 muros [muros].'), pide([{ nombre: 'resta', calculo: { op: 'suma', de: ['muros', 'muros'] } }]), dice(`El doble son ${2 * muros} [resta].`));
    const r = await preguntar(b);
    caso('al corregir puede pedir otra ficha, que usa pasos de la vuelta anterior', r.corregida && !r.marcas.length && b.vistas[3].accion === 'seguir' && r.pasos[1].pasos[0].ok, JSON.stringify(r.pasos[1]?.pasos));
}
{
    const b = backend(pide(PASO_MUROS), dice(`Hay ${muros} muros [muros].`));
    const r = await preguntar(b);
    caso('si todo cuadra, no hay otra llamada', b.vistas.length === 2 && !r.corregida && !r.marcas.length);
}

// ── Lo que recibe Claude, y varias acciones en una respuesta ──────────────────────────────────────────────────────
{
    const vf = visor(), manos = crearManos({ filas, ctx, win: vf.win, irA: vf.irA });
    const columna = filas.find(f => f._v.cat === 'Structural Columns');
    vf.aMano('seleccion', [columna.dbId]);
    const b = backend(pide([
        { nombre: 'mismas', ficha: { accion: 'contar', filtros: [{ tipo: 'mismo', columna: 'tipo', de: '@seleccion' }], agrupar: ['nivel'], ver: 'aislar', acercar: true } },
        { nombre: 'sin_partida', ficha: { accion: 'revisar', revision: { tipo: 'sinPartida' }, filtros: [{ tipo: 'elementos', de: 'mismas' }], pintar: { color: 'rojo' } } },
        { nombre: 'con_marca', ficha: { accion: 'contar', filtros: [{ tipo: 'elementos', de: 'mismas' }, { tipo: 'conDato', columna: 'marca' }], pintar: { color: 'azul' }, seleccionar: true } },
        { nombre: 'corte', ficha: { accion: 'corte', filtros: [{ tipo: 'nivel', valores: ['nivel 2'] }] } },
    ]), dice('Pedí aislarlas, acercarme y pintarlas [mismas].'));
    const r = await preguntar(b, 'qué hay de este mismo tipo', { fuente: { lectura: manos.leer(), memoria: crearMemoria(), filas } });
    const s = b.vistas[0].contexto.situacion;
    caso('a Claude le llega lo seleccionado con sus propiedades', /SELECCIÓN \(@seleccion\): 1 elemento/.test(s) && s.includes('Categoría: Structural Columns') && s.includes('Volumen:') && s.includes(`Tipo: ${columna._v.tipo}`), s);
    caso('...y los resultados no llevan elementos', !b.vistas[1].resultados[0].contenido.includes('"claves"'));
    const iguales = filas.filter(f => f._v.cat === 'Structural Columns' && f._v.tipo === columna._v.tipo);
    caso('«mismo tipo que lo seleccionado», pedido por Claude', r.pasos[0].pasos[0].elementos === iguales.length, JSON.stringify(r.pasos[0].pasos[0]));
    caso('varias acciones, en orden', r.acciones.map(a => a.que).join() === 'aislar,acercar,pintar,seleccionar,pintar,corte', r.acciones.map(a => a.que).join());
    const hecho = await aplicar(manos, r.acciones), e = vf.estado();
    const conMarca = iguales.filter(f => !f._v.marcaVacia), sinPartida = iguales.filter(f => f._v.partidaVacia);
    caso('...y el visor las hizo: aisladas, seleccionadas y pintadas de dos colores', e.aislados.length === iguales.length && e.seleccion.length === conMarca.length && e.colores.size === new Set([...conMarca, ...sinPartida]).size && new Set(e.colores.values()).size === 2,
        JSON.stringify({ ...e, colores: e.colores.size, aislados: e.aislados.length, seleccion: e.seleccion.length }));
    caso('...y lo que no se pudo (corte sin geometría) se dice', hecho.some(h => h.que === 'corte' && !h.ok && /No hice el corte/.test(h.texto)), JSON.stringify(hecho));
    caso('«ellas» después son las últimas que se tocaron', r.elementos.length > 0 && r.elementos.length === conMarca.length, String(r.elementos.length));
}

// ── Aprender: la próxima vez, sin Claude y con la cifra de entonces ───────────────────────────────────────────────
{
    const frase = '¿está bien el metrado de muros?';
    const pasos = [
        { nombre: 'muros', ficha: { accion: 'contar', filtros: [cat('Walls')] } },
        { nombre: 'sin_marca', ficha: { accion: 'contar', filtros: [{ tipo: 'elementos', de: 'muros' }, { tipo: 'conDato', columna: 'marca', negado: true }] } },
        { nombre: 'sobra', ficha: { accion: 'contar', filtros: [cat('Doors')] } },
        { nombre: 'pct', calculo: { op: 'porcentaje', de: ['sin_marca', 'muros'] } },
        { nombre: 'roja', ficha: { accion: 'contar', filtros: [{ tipo: 'elementos', de: 'sin_marca' }], pintar: { color: 'rojo' } } },
    ];
    const pct = (100 * n(f => f._v.cat === 'Walls' && f._v.marcaVacia) / muros).toLocaleString('es-PE', { maximumFractionDigits: 1 });
    const r = await preguntar(backend(pide(pasos), dice(`Al ${pct} % le falta la marca [pct].`)), frase);
    caso('se guardan los pasos citados, los que usan y los del visor; no los demás', r.paraAprender.map(p => p.nombre).join() === 'muros,sin_marca,pct,roja', JSON.stringify({ p: r.paraAprender.map(p => p.nombre), m: r.marcas }));
    const ap = aprender({}, frase, r.paraAprender[0].ficha, { entendi: '4 consultas de Claude', pasos: r.paraAprender });
    const guardado = JSON.stringify(ap);
    caso('...fichas, nunca la cifra ni elementos', !guardado.includes(pct) && !guardado.includes(String(muros)) && !guardado.includes('claves'), guardado);
    const otro = prepararFrente({ n: 700 });   // el modelo cambió
    const vf = crearVisorFalso(otro.filas, { modelos: MODELOS.map(m => m.urn) }), manos = crearManos({ filas: otro.filas, ctx: otro.ctx, win: vf.win, irA: vf.irA });
    const d = await responderConGramatica('ESTÁ BIEN EL METRADO DE MUROS', { ...otro, fuente: { lectura: manos.leer(), memoria: crearMemoria(), filas: otro.filas }, aprendida: aprendidaDe(ap, 'ESTÁ BIEN EL METRADO DE MUROS') });
    const muros2 = otro.filas.filter(f => f._v.cat === 'Walls');
    const sin2 = muros2.filter(f => f._v.marcaVacia).length;
    caso('la próxima vez responde el visor, con la cifra de hoy', d.deAprendida && d.respuesta.resultados[0].cifra.startsWith(`${muros2.length} `) && muros2.length !== muros
        && d.respuesta.resultados[2].cifra === `${(100 * sin2 / muros2.length).toLocaleString('es-PE', { maximumFractionDigits: 1 })} %`, JSON.stringify(d.respuesta.resultados?.map(x => x.cifra)));
    await aplicar(manos, d.acciones);
    caso('...y vuelve a pintar', vf.estado().colores.size === sin2);
    const sinMuros = prepararFrente({ n: 40 }); const filas3 = sinMuros.filas.filter(f => f._v.cat !== 'Walls');
    const { crearVocabulario } = await import('../src/lib/preguntar/entender.js'); const { valoresDelFrente } = await import('../src/lib/preguntar/responder.js');
    const v3 = crearVocabulario({ ...valoresDelFrente(filas3, sinMuros.ctx), columnas: sinMuros.ctx.claves });
    const z = await responderConGramatica(frase, { filas: filas3, ctx: sinMuros.ctx, vocab: v3, fuente: { lectura: null, memoria: crearMemoria(), filas: filas3 }, aprendida: aprendidaDe(ap, frase) });
    caso('en un frente donde ya no vale, se dice por qué y se entiende de nuevo', !z.deAprendida && z.aprendidaQueNoVale?.length > 0, JSON.stringify(z.respuesta));
}
console.log(`${ok}/${ok + mal}`);
process.exit(mal ? 1 : 0);
