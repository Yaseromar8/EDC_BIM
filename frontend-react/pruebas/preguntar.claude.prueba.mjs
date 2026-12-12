// Banco de PREGUNTAR CON CLAUDE, lado del visor (docs/visor/92). SIN red y SIN Claude: un backend FALSO devuelve lo que
// devolvería /api/preguntar/claude (pedidos de fichas, respuesta, negativa). Se comprueba que las fichas se ejecutan con
// el mismo código que la caja (misma cifra que la frase equivalente), que al backend solo va el resumen (nunca claves de
// elementos), que lo que no se pudo leer NO da cifra, y que los tiempos de Claude y de las fichas van por separado.
//   node frontend-react/pruebas/preguntar.claude.prueba.mjs
import { prepararFrente } from './preguntar.frente.mjs';
import { entender } from '../src/lib/preguntar/entender.js';
import { responder } from '../src/lib/preguntar/responder.js';
import { resumenDelVocabulario } from '../src/lib/preguntar/herramienta.js';
import { preguntarAClaude, ejecutarPedido, esAbierta, etiquetaDeClaude, leerEstadoDeClaude, guardarAjustesDeClaude, RUTA_CLAUDE, MAX_RESULTADO }
    from '../src/lib/preguntar/conClaude.js';

let ok = 0, mal = 0;
const caso = (nombre, cond, detalle = '') => { if (cond) ok++; else { mal++; console.error('FALLA:', nombre, detalle); } };
const base = prepararFrente();
const { filas, ctx, vocab } = base;
const directa = frase => responder(entender(frase, vocab), filas, ctx, {});

/** Backend falso: responde en orden y guarda lo que recibió. */
function backend(...respuestas) {
    const vistas = [];
    const pedir = async (metodo, ruta, cuerpo) => { vistas.push({ metodo, ruta, cuerpo: JSON.parse(JSON.stringify(cuerpo ?? null)) }); return respuestas.shift(); };
    return { pedir, vistas };
}
const okJ = json => ({ ok: true, status: 200, json: { success: true, ...json } });
const enCurso = (id, consultas, pedidos) => okJ({ id, estado: 'en_curso', pedidos, consultas, vueltas: consultas, costo_usd: 0.02 * consultas, ms_claude: 3000 * consultas });
const final = (estado, texto, extra = {}) => okJ({ id: 1, estado, texto, pedidos: [], consultas: 2, vueltas: 3, costo_usd: 0.0712, ms_claude: 9100, modelo: 'claude-opus-5-5', effort: 'medium', tokens: { entrada: 1, cache_leida: 2, cache_escrita: 3, salida: 4 }, ...extra });
let t = 0;
const reloj = () => (t += 250);   // cada lectura del reloj avanza 250 ms

const PASOS_PUERTAS = [
    { nombre: 'puertas', ficha: { accion: 'contar', filtros: [{ tipo: 'categoria', valores: ['Doors'] }], agrupar: [{ columna: 'Datos de identidad::Nombre de tipo' }] } },
    { nombre: 'puertas_n2', ficha: { accion: 'contar', filtros: [{ tipo: 'elementos', de: 'puertas' }, { tipo: 'nivel', valores: ['nivel 2'] }], ver: 'aislar' } },
];

{   // Una pregunta con dos vueltas: fichas encadenadas, buscar_columnas, y la respuesta final.
    const leidas = [];
    const frente = { ...base, op: {}, leerColumnas: async (columnas, soloFilas) => { leidas.push({ columnas, soloFilas }); return { faltan: [], motivo: null }; } };
    const { pedir, vistas } = backend(
        enCurso(1, 1, [{ id: 'toolu_a', nombre: 'buscar_columnas', entrada: { texto: 'tipo' } }]),
        enCurso(1, 2, [{ id: 'toolu_b', nombre: 'consultar_modelo', entrada: { pasos: PASOS_PUERTAS } }]),
        final('respondida', 'Hay N puertas [puertas].'),
    );
    const avances = [];
    const r = await preguntarAClaude({ pedir, scope: 'CS_PRUEBA', frase: 'qué tipos de puertas hay', frente, alAvanzar: a => avances.push(a), reloj });
    caso('empezar lleva la frase, el resumen del frente y las dos herramientas', vistas[0].ruta === RUTA_CLAUDE && vistas[0].cuerpo.accion === 'empezar'
        && vistas[0].cuerpo.frase === 'qué tipos de puertas hay' && vistas[0].cuerpo.contexto.vocabulario === resumenDelVocabulario(vocab, ctx, filas).texto
        && vistas[0].cuerpo.contexto.herramientas.map(h => h.name).join() === 'consultar_modelo,buscar_columnas');
    const r1 = vistas[1].cuerpo.resultados;
    caso('buscar_columnas: devuelve claves del frente', r1.length === 1 && r1[0].tool_use_id === 'toolu_a' && JSON.parse(r1[0].contenido).claves.includes('Datos de identidad::Nombre de tipo') && !r1[0].error, r1[0]?.contenido);
    caso('seguir lleva el id de la pregunta y el tiempo de las fichas', vistas[1].cuerpo.accion === 'seguir' && vistas[1].cuerpo.id === 1 && vistas[1].cuerpo.ms_fichas === 250);
    const res2 = JSON.parse(vistas[2].cuerpo.resultados[0].contenido);
    caso('consultar_modelo: misma cifra que la frase en la caja', res2.pasos[0].cifra === directa('cuántas puertas hay por nombre de tipo').cabeza
        || res2.pasos[0].cifra === directa('cuántas puertas hay').cabeza, `${res2.pasos[0].cifra} / ${directa('cuántas puertas hay').cabeza}`);
    caso('...y el paso encadenado = «puertas del nivel 2»', res2.pasos[1].cifra === directa('cuántas puertas hay en el nivel 2').cabeza, res2.pasos[1].cifra);
    caso('al backend NO van claves de elementos', !vistas.slice(1).some(v => JSON.stringify(v.cuerpo).includes('|')) && !('claves' in res2.pasos[0]));
    caso('las columnas que pide la agrupación se leen antes, sin el filtro encadenado', leidas.some(l => l.columnas.includes('Datos de identidad::Nombre de tipo')), JSON.stringify(leidas.map(l => l.columnas)));
    caso('respuesta: texto, costo y tiempos por separado', r.tipo === 'claude' && r.estado === 'respondida' && r.texto === 'Hay N puertas [puertas].'
        && r.costoUsd === 0.0712 && r.msClaude === 9100 && r.msFichas === 500 && r.msTotal > 0 && r.consultas === 2, JSON.stringify({ ...r, pasos: undefined }));
    caso('«Cómo lo calculé»: las fichas, con su vuelta', r.pasos.length === 2 && r.pasos[0].herramienta === 'buscar_columnas' && r.pasos[1].vuelta === 2
        && r.pasos[1].entrada.pasos === PASOS_PUERTAS && r.pasos[1].pasos[1].ok);
    caso('para el visor: aislar el paso con «ver», con sus claves', r.acciones.length === 1 && r.acciones[0].que === 'aislar' && r.acciones[0].claves.length === res2.pasos[1].elementos && r.acciones[0].claves.length > 0);
    caso('el avance se dice', avances[0] === 'Preguntando a Claude…' && avances.some(a => /vuelta 1/.test(a)) && avances.some(a => /escribiendo/.test(a)), avances.join(' / '));
    caso('etiqueta', etiquetaDeClaude(r) === 'Respondido con Claude · 2 consultas · 0,07 US$ · Claude 9,1 s + fichas 0,5 s · effort medium', etiquetaDeClaude(r));
}

{   // Pintar: lo visible lleva los grupos para el visor.
    const { pedir } = backend(enCurso(1, 1, [{ id: 'p', nombre: 'consultar_modelo', entrada: { pasos: [{ nombre: 'muros', ficha: { accion: 'contar', filtros: [{ tipo: 'categoria', valores: ['Walls'] }], agrupar: ['nivel'], pintar: { porGrupo: true } } }] } }]),
        final('respondida', 'Pintados.'));
    const r = await preguntarAClaude({ pedir, scope: 'X', frase: 'pinta los muros por nivel', frente: { ...base, op: {} }, reloj });
    caso('pintar: los grupos para el visor, con su etiqueta, y sin aislar', r.acciones.length === 1 && r.acciones[0].que === 'pintar' && r.acciones[0].grupos.every(g => g.hex && g.etiqueta && g.claves.length), JSON.stringify(r.acciones)?.slice(0, 200));
}

{   // Sin respuesta completa no se aplica nada en el visor; la negativa se dice.
    const { pedir } = backend(enCurso(1, 1, [{ id: 'p', nombre: 'consultar_modelo', entrada: { pasos: PASOS_PUERTAS } }]),
        final('rechazada', 'Claude no responde a esta pregunta (motivo: cyber).', { motivo: 'cyber' }));
    const r = await preguntarAClaude({ pedir, scope: 'X', frase: 'x', frente: { ...base, op: {} }, reloj });
    caso('refusal: estado, motivo y texto; nada en el visor', r.estado === 'rechazada' && r.motivo === 'cyber' && /no responde/.test(r.texto) && r.acciones.length === 0);
    caso('etiqueta de la negativa', etiquetaDeClaude(r).startsWith('Claude no respondió'));
}

{   // El backend no deja: se dice su motivo.
    const { pedir } = backend({ ok: false, status: 403, json: { error: 'Por ahora Claude solo lo usa el administrador de la obra.', code: 'SOLO_ADMIN' } });
    const r = await preguntarAClaude({ pedir, scope: 'X', frase: 'x', frente: { ...base, op: {} }, reloj });
    caso('403: aviso con el motivo del servidor', r.tipo === 'aviso' && /administrador/.test(r.texto) && r.code === 'SOLO_ADMIN');
    const caido = await preguntarAClaude({ pedir: async () => { throw new Error('red caída'); }, scope: 'X', frase: 'x', frente: { ...base, op: {} }, reloj });
    caso('sin red: aviso, sin romper', caido.tipo === 'aviso' && /red caída/.test(caido.texto));
}

{   // Pedidos uno a uno.
    const frente = { ...base, op: {} };
    const otra = await ejecutarPedido({ id: 'x', nombre: 'borrar_modelo', entrada: {} }, frente);
    caso('una herramienta que no existe: error', otra.resultado.error === true && /No hay ninguna herramienta/.test(otra.resultado.contenido));
    const vacia = await ejecutarPedido({ id: 'x', nombre: 'buscar_columnas', entrada: {} }, frente);
    caso('buscar_columnas sin texto: error', vacia.resultado.error === true);
    const todoMal = await ejecutarPedido({ id: 'x', nombre: 'consultar_modelo', entrada: { pasos: [{ nombre: 'z', ficha: { accion: 'contar', filtros: [{ tipo: 'categoria', valores: ['Zapatas'] }] } }] } }, frente);
    caso('si ningún paso vale: error, con el motivo y sin cifra', todoMal.resultado.error === true && /Zapatas/.test(todoMal.resultado.contenido) && !JSON.parse(todoMal.resultado.contenido).pasos[0].cifra);
    const mitad = await ejecutarPedido({ id: 'x', nombre: 'consultar_modelo', entrada: { pasos: [PASOS_PUERTAS[0], { nombre: 'z', ficha: { accion: 'contar', filtros: [{ tipo: 'categoria', valores: ['Zapatas'] }] } }] } }, frente);
    caso('si alguno vale: no es error (cada paso dice lo suyo)', !mitad.resultado.error);
    const sinPasos = await ejecutarPedido({ id: 'x', nombre: 'consultar_modelo', entrada: {} }, frente);
    caso('sin pasos: error', sinPasos.resultado.error === true);

    let ejecutado = false;
    const faltan = await ejecutarPedido({ id: 'x', nombre: 'consultar_modelo', entrada: { pasos: [PASOS_PUERTAS[0]] } },
        { ...frente, op: { get cajaDe() { ejecutado = true; return null; } },
          leerColumnas: async () => ({ faltan: [{ nombre: 'ST-0001.rvt' }], motivo: 'sin respuesta en 45 s' }) });
    caso('una columna que no se pudo leer: error y SIN cifra', faltan.resultado.error === true && /No terminé de leer/.test(faltan.resultado.contenido)
        && /ST-0001/.test(faltan.resultado.contenido) && !/elementos\./.test(faltan.resultado.contenido) && !ejecutado && !faltan.ejecucion);

    const grande = await ejecutarPedido({ id: 'x', nombre: 'consultar_modelo', entrada: { pasos: [1, 2, 3, 4, 5, 6].map(i => ({ nombre: `p${i}`,
        ficha: { accion: 'contar', agrupar: [{ columna: 'Datos de identidad::Marca' }, { columna: 'Datos de identidad::Comentarios' }] } })) } }, frente);
    caso('el resultado nunca pasa del tope del backend', grande.resultado.contenido.length <= MAX_RESULTADO, grande.resultado.contenido.length);
}

{   // Cuándo entra Claude por la frase.
    const escalera = ['aísla el segundo nivel', 'muestra todo', 'aísla los modelos de estructuras', 'vista en planta', 'cuántos elementos hay por nivel',
        'cuántos elementos hay por especialidad', 'cuántas columnas hay', 'cuántas puertas hay', 'tuberías de 4 pulgadas', 'columnas del primer nivel',
        'volumen de las columnas', 'longitud de las tuberías', 'elementos con la marca vacía', 'elementos sin nivel por modelo',
        'qué tuberías atraviesan las vigas', 'columnas del piso 4', 'cuenta las puertas del segundo nivel y aíslalas', 'las 10 columnas de mayor volumen',
        'qué porcentaje de los muros está en el primer nivel', 'cuántos muros hay', 'qué tipos de puertas hay'];
    caso('la escalera de Tandem NO es abierta (no va a Claude por la frase)', escalera.every(f => !esAbierta(f)), escalera.filter(esAbierta).join(' | '));
    const abiertas = ['qué está mal en el modelo de estructuras', '¿Por qué hay tantos muros sin nivel?', 'analiza el modelo de arquitectura', 'revisa el modelo', 'qué errores tiene el modelo'];
    caso('las abiertas sí', abiertas.every(esAbierta), abiertas.filter(f => !esAbierta(f)).join(' | '));
}

{   // Estado y ajustes.
    const viejo = await leerEstadoDeClaude(async () => ({ ok: false, status: 404, json: null }), 'X');
    caso('servidor sin la ruta: no disponible, y se dice', viejo.disponible === false && /aún no tiene Claude/.test(viejo.motivo));
    const sinFrente = await leerEstadoDeClaude(async () => { throw new Error('no debería llamar'); }, null);
    caso('sin frente: no se pregunta al servidor', sinFrente.disponible === false);
    const { pedir, vistas } = backend(okJ({ disponible: false, admin: true, ajustes: { encendido: false, effort: 'low' } }));
    const g = await guardarAjustesDeClaude(pedir, 'CS', { encendido: false, effort: 'low' });
    caso('ajustes: se mandan tal cual y vuelve el estado', g.ok && g.ajustes.effort === 'low' && vistas[0].cuerpo.accion === 'ajustes' && vistas[0].cuerpo.ajustes.effort === 'low');
    const malo = await guardarAjustesDeClaude(async () => ({ ok: false, status: 400, json: { error: '«effort» es low, medium, high.' } }), 'CS', { effort: 'x' });
    caso('ajustes rechazados: el motivo del servidor', !malo.ok && /effort/.test(malo.error));
}

console.log(`${ok}/${ok + mal}`);
if (mal) process.exit(1);
