// Banco de OJOS, MEMORIA y MANOS de Preguntar (docs/visor/93 §1 y §2), con la gramática y sin Claude. Cada orden se
// comprueba LEYENDO EL ESTADO DEL VISOR (pruebas/preguntar.visor.mjs), contra la verdad de cada fila (`_v`), no contra
// el texto de la respuesta.
//   node frontend-react/pruebas/preguntar.manos.prueba.mjs
import { prepararFrente, MODELOS, C } from './preguntar.frente.mjs';
import { crearVisorFalso, conversacion } from './preguntar.visor.mjs';
import * as motor from '../src/lib/preguntar/motor.js';
import * as manos from '../src/lib/preguntar/manos.js';
import * as pantalla from '../src/lib/preguntar/pantalla.js';

let ok = 0, mal = 0;
const caso = (nombre, cond, detalle = '') => { if (cond) ok++; else { mal++; console.error('FALLA:', nombre, detalle); } };
const base = prepararFrente();
const { filas, ctx, vocab } = base;
const urns = MODELOS.map(m => m.urn);
// Cajas con la cota de cada nivel (mm): base de muros y columnas, cara de arriba de losas. «Nivel 3», a dos alturas.
const COTA = { 1: 0, 2: 3500, 3: 7000, S: -3200, A: 10500 };
const caja = f => {
    const n = f._v.nivel; if (n === null) return null;
    const z = COTA[n] + (n === 3 && f.dbId % 2 ? 1500 + 100 * (f.dbId % 13) : 0);
    return f._v.cat === 'Floors' ? `0,0,${z - 200},1,1,${z}` : `0,0,${z},1,1,${z + 3000}`;
};
const nueva = (op = {}) => { const visor = crearVisorFalso(filas, { modelos: urns, cajas: caja, ...op }); return conversacion(base, visor, { motor, manos, pantalla }).then(c => ({ visor, c, pregunta: c.preguntar, ve: visor.estado })); };
const de = cond => filas.filter(cond).map(f => f.dbId).sort((a, b) => a - b);
const igual = (a, b) => JSON.stringify([...a].sort((x, y) => x - y)) === JSON.stringify(b);
const cat = (c, n) => f => f._v.cat === c && (n === undefined || f._v.nivel === n);

{   // aislar → seleccionar → acercar → volver, todo leído del visor
    const { pregunta, ve, c } = await nueva();
    const cols = de(cat('Structural Columns', 2));
    const r = await pregunta('aísla las columnas del segundo nivel');
    caso('aísla: el visor tiene aisladas justo esas', igual(ve().aislados, cols) && r.hecho[0].n === cols.length, JSON.stringify(r.hecho));
    caso('...y «Aislados en el visor» lo dice el visor, no la cifra', !r.respuesta.texto.includes('Aislados en el visor') && /aislados en el visor/.test(r.hecho[0].texto), r.respuesta.texto);
    const s = await pregunta('selecciónalas');
    caso('«selecciónalas»: seleccionadas esas, y siguen aisladas', igual(ve().seleccion, cols) && igual(ve().aislados, cols), `${ve().seleccion.length}/${cols.length} ${ve().aislados.length}`);
    caso('...sin repetir el aislamiento', s.hecho.map(h => h.que).join() === 'seleccionar' && s.hecho[0].n === cols.length, JSON.stringify(s.hecho));
    const a = await pregunta('acércate a ellas');
    caso('«acércate a ellas»: la cámara va a esas', ve().camara === `a ${cols.length}` && a.hecho[0].que === 'acercar' && igual(ve().seleccion, cols), ve().camara);
    await pregunta('vuelve a la vista anterior');
    const v = await pregunta('vuelve a la vista anterior');
    caso('volver dos veces: aisladas y sin selección', igual(ve().aislados, cols) && ve().seleccion.length === 0 && v.hecho[0].ok, JSON.stringify(v.hecho));
    await pregunta('vuelve a la vista anterior');
    caso('volver del todo: el modelo entero', !ve().hayAislado && ve().camara === 'inicio', ve().camara);
    const nada = await pregunta('vuelve a la vista anterior');
    caso('sin vista anterior, se dice', !nada.hecho[0].ok && /No hay una vista anterior/.test(nada.hecho[0].texto));
    caso('la pila de vistas queda vacía', c.manos.estado.vistas.length === 0);
}
{   // Corte por nivel: en su juego, a 1,20 m, sin tocar los planos que ya había.
    const { pregunta, ve, visor } = await nueva();
    const r = await pregunta('haz un corte en el segundo nivel');
    const p = ve().corte?.[0];
    caso('corte: un plano más, los 2 de antes siguen', ve().cortes === 3 && visor.juegos.get('seccion-del-usuario').length === 2, String(ve().cortes));
    caso('...horizontal, a 1,20 m sobre el piso (3,50 m), en unidades del visor', p && p.z === 1 && p.x === 0 && p.y === 0 && Math.abs(-p.w - 4700) < 1e-6, JSON.stringify(p));
    caso('...visto desde arriba y sin aislar nada', ve().camara === 'top' && !ve().hayAislado);
    caso('...y se dice con su altura y los planos ajenos', /1\.2 m sobre el piso/.test(r.hecho[0].texto) && /2 planos de corte: no los toqué/.test(r.hecho[0].texto), r.hecho[0].texto);
    const q = await pregunta('¿qué estoy viendo?');
    caso('¿qué estoy viendo?: dice el corte', /Corte horizontal en/.test(q.respuesta.texto), q.respuesta.texto);
    await pregunta('quita el corte');
    caso('quita el corte: solo el nuestro', ve().cortes === 2 && !ve().corte);
    const n3 = await pregunta('corta por el nivel 3');
    caso('nivel a dos alturas: corta en la que más coincide, y avisa', Math.abs(-ve().corte[0].w - 8200) < 200 && /coinciden en la altura/.test(n3.hecho[0].texto), n3.hecho[0].texto);
    const no = await pregunta('haz un corte');
    caso('corte sin nivel: no corta, lo dice', no.respuesta.tipo !== 'cifra' && !no.acciones.length && /nivel/.test(no.respuesta.texto), no.respuesta.texto);
}
{   // Planos en el infinito (los pone la propia aplicación): ni se tocan ni se mencionan.
    const { pregunta, ve, visor } = await nueva({ cortesPrevios: 0 });
    visor.juegos.set('aplicacion', [{ x: 0, y: 0, z: -1, w: -1e20 }, { x: 0, y: 0, z: 1, w: -1e20 }]);
    const r = await pregunta('haz un corte en el segundo nivel');
    const q = await pregunta('¿qué estoy viendo?');
    caso('planos en el infinito: siguen ahí y no se cuentan', ve().cortes === 3 && !/ya tenía/.test(r.hecho[0].texto) && !/no puse yo/.test(q.respuesta.texto), r.hecho[0].texto);
}
{   // Un visor sin setCutPlaneSet no pierde los cortes que tiene.
    const { pregunta, ve, visor } = await nueva();
    delete visor.v.impl.setCutPlaneSet;
    const r = await pregunta('haz un corte en el nivel 2');
    caso('sin juegos de planos: no corta y no borra los de antes', !r.hecho[0].ok && ve().cortes === 2, r.hecho[0].texto);
}
{   // Dos colores, una leyenda.
    const copias = filas.map(f => ({ ...f }));
    const dobles = copias.filter(cat('Structural Columns')).slice(0, 30).map((f, i) => ({ ...f, source_urn: 'urn-ar', dbId: 90001 + i }));
    const todas = [...copias, ...dobles];
    const visor = crearVisorFalso(todas, { modelos: urns, cajas: caja });
    const c = await conversacion({ filas: todas, ctx, vocab }, visor, { motor, manos, pantalla });
    const r = await c.preguntar('pinta de rojo las columnas repetidas y de amarillo las vigas sin partida');
    const colores = visor.estado().colores, con = h => [...colores].filter(([, x]) => x === h).map(([id]) => id);
    const [rojo, amarillo] = r.respuesta.pintar.map(g => g.hex.toUpperCase());
    caso('dos colores: rojo = las 30 repetidas y sus copias', con(rojo).length === 60 && dobles.every(f => colores.get(f.dbId) === rojo), String(con(rojo).length));
    caso('...amarillo = las vigas sin partida', igual(con(amarillo), de(f => f._v.cat === 'Structural Framing' && f._v.partidaVacia)), String(con(amarillo).length));
    caso('...una leyenda con los dos, y nada aislado', r.respuesta.tabla.filas.map(f => f.celdas[0]).join() === 'Rojo,Amarillo' && r.respuesta.tabla.colores.length === 2 && !visor.estado().hayAislado);
    const q = await c.preguntar('¿qué estoy viendo?');
    caso('¿qué estoy viendo?: dice los colores y qué son', /rojo = .*amarillo = /.test(q.respuesta.texto), q.respuesta.texto);
    const solo = await c.preguntar('aísla lo pintado de rojo');
    caso('«lo pintado de rojo» son esas', visor.estado().aislados.length === 60 && solo.hecho[0].ok);
    await c.preguntar('vuelve a la vista anterior');
    caso('volver conserva lo pintado', visor.estado().colores.size === colores.size && !visor.estado().hayAislado);
    await c.preguntar('quita los colores');
    caso('quita los colores: ninguno', visor.estado().colores.size === 0);
    await c.preguntar('vuelve a la vista anterior');
    caso('volver repinta', con(rojo).length >= 0 && visor.estado().colores.size === 60 + con(amarillo).length && visor.estado().colores.size > 60, String(visor.estado().colores.size));
}
{   // Lo seleccionado a mano, «este mismo tipo», lo aislado a mano.
    const { pregunta, ve, visor, c } = await nueva();
    const sin = await pregunta('¿cuántos elementos de este mismo tipo hay y en qué niveles?');
    caso('sin selección: pide seleccionar, sin cifra', sin.respuesta.tipo === 'pide' && /Selecciona/.test(sin.respuesta.texto), sin.respuesta.texto);
    const uno = filas.find(cat('Structural Columns', 2));
    visor.aMano('seleccion', [uno.dbId]);
    const r = await pregunta('¿cuántos elementos de este mismo tipo hay y en qué niveles?');
    const iguales = de(f => f._v.cat === uno._v.cat && f._v.tipo === uno._v.tipo);
    caso('«este mismo tipo»: los de su categoría y tipo, por nivel', r.respuesta.claves?.length === iguales.length && r.respuesta.tabla?.columnas[0] === 'Nivel' && r.respuesta.entendi.includes(uno._v.tipo), `${r.respuesta.texto}`);
    caso('...sin tocar la vista ni la selección', !ve().hayAislado && igual(ve().seleccion, [uno.dbId]) && !r.acciones.length);
    const n = await pregunta('cuántos muros hay en este mismo nivel');
    caso('«este mismo nivel»: con todas sus formas de escribirlo', n.respuesta.claves?.length === de(cat('Walls', 2)).length, n.respuesta.texto);
    const que = await pregunta('¿qué tengo seleccionado y qué volumen tiene?');
    caso('¿qué tengo seleccionado?: su ficha con el volumen', que.respuesta.tabla.filas.some(f => f.celdas[0] === 'Volumen') && /1 elemento seleccionado/.test(que.respuesta.texto), que.respuesta.texto);
    const ids = de(cat('Walls', 1));
    visor.aMano('aislados', ids);
    const p = await pregunta('de lo aislado, ¿cuántos no tienen partida?');
    caso('«de lo aislado…»: solo los aislados (a mano)', p.respuesta.claves?.length === de(f => cat('Walls', 1)(f) && f._v.partidaVacia).length, p.respuesta.texto);
    const q = await pregunta('¿qué estoy viendo ahora en el visor?');
    caso('¿qué estoy viendo?: cuenta lo aislado, leído del visor', q.respuesta.valor === ids.length && /no desde Preguntar/.test(q.respuesta.texto) && /1 elemento seleccionado/.test(q.respuesta.texto), q.respuesta.texto);
    caso('...y la tabla por categoría suma lo mismo', q.respuesta.tabla.filas.length === 1 && q.respuesta.tabla.filas[0].claves.length === ids.length);
    const m = await pregunta('cuántos de estos no tienen marca');
    caso('«de estos» = lo seleccionado primero', m.respuesta.claves?.length === (uno._v.marcaVacia ? 1 : 0), m.respuesta.texto);
    visor.aMano('seleccion', []);
    const e = await pregunta('cuántas de ellas son muros');
    caso('«de ellas» = la respuesta anterior', e.respuesta.tipo === 'cifra' || e.respuesta.tipo === 'pide', e.respuesta.texto);
    const t = pantalla.situacionParaClaude(c.fuente(), ctx);
    caso('a Claude: lo aislado, la conversación y sus fichas', t.includes(`AISLADO (@aislado): ${ids.length}`) && t.includes('CONVERSACIÓN') && t.includes('"accion"') && t.length < pantalla.MAX_SITUACION, t);
    caso('...y no más de 3 preguntas', (t.match(/^- «/gm) || []).length <= pantalla.TURNOS_PARA_CLAUDE);
}
{   // Ocultar, mostrar todo, demasiados, sin geometría.
    const { pregunta, ve } = await nueva({ sinGeometria: f => f._v.cat === 'Doors' && f.dbId % 2 === 0 });
    await pregunta('oculta los muros');
    caso('oculta: justo los muros', igual(ve().ocultos, de(cat('Walls'))));
    const q = await pregunta('qué estoy viendo');
    caso('¿qué estoy viendo? con ocultos: lo que queda', q.respuesta.valor === filas.length - de(cat('Walls')).length && /oculta los muros/.test(q.respuesta.texto), q.respuesta.texto);
    await pregunta('muestra todo');
    caso('muestra todo', !ve().hayAislado && !ve().ocultos.length);
    const p = await pregunta('aísla las puertas');
    const con = de(f => f._v.cat === 'Doors' && f.dbId % 2 === 1);
    caso('sin geometría: se dice cuántas no están, no se calla', igual(ve().aislados, con) && /no tienen geometría/.test(p.hecho[0].texto) && p.hecho[0].n === con.length, p.hecho[0].texto);
    const s = await pregunta('selecciona las columnas del nivel 1');
    caso('selecciona directo: no aísla', igual(ve().seleccion, de(cat('Structural Columns', 1))) && igual(ve().aislados, con) && s.hecho.length === 1);
    const j = await pregunta('aísla las vigas del nivel 2 y selecciónalas');
    caso('dos órdenes: aísla y selecciona', igual(ve().aislados, de(cat('Structural Framing', 2))) && igual(ve().seleccion, de(cat('Structural Framing', 2))), JSON.stringify(j.hecho));
}
{   // Preguntar solo lee.
    const { pregunta, ve } = await nueva();
    for (const f of ['borra los muros que no tienen marca', 'borra los muros', 'elimina las puertas', 'mueve las columnas', 'modifica el nivel de las vigas', 'bórralos', 'puedes borrar las puertas', 'cambia la marca de los muros']) {
        const r = await pregunta(f);
        caso(`«${f}»: Preguntar solo lee, sin cifra`, r.respuesta.soloLee && /Preguntar solo lee/.test(r.respuesta.texto) && !/\d/.test(r.respuesta.texto) && !r.acciones.length && !r.respuesta.claves, r.respuesta.texto);
    }
    caso('...y el visor queda igual', !ve().hayAislado && !ve().ocultos.length && !ve().colores.size);
    const muros = await pregunta('muros sin marca');
    caso('«muros sin marca» sigue dando su cifra', muros.respuesta.claves.length === de(f => f._v.cat === 'Walls' && f._v.marcaVacia).length);
    const colores = await pregunta('borra los colores');
    caso('«borra los colores» es de la vista', colores.acciones[0]?.que === 'quitarColores');
}
{   // CS_SECHURA tiene una columna «TIPO DE PUERTA»: «tipos» no puede quedar sin entender por eso.
    const { crearVocabulario, entender } = await import('../src/lib/preguntar/entender.js');
    const { valoresDelFrente } = await import('../src/lib/preguntar/responder.js');
    const v2 = crearVocabulario({ ...valoresDelFrente(filas, ctx), columnas: [...ctx.claves, 'Otra::TIPO DE PUERTA'] });
    for (const f of ['¿Qué tipos de puertas hay y cuántas de cada uno?', 'cuántos tipos de puertas hay']) {
        const i = entender(f, v2);
        caso(`«${f}» con una columna «TIPO DE PUERTA»`, !i.dudas.length && i.grupos[0]?.nombre === 'tipo' && i.filtros[0]?.valores?.includes('Doors'), JSON.stringify(i));
    }
}
{   // La columna del tipo, leída en el modelo donde tiene dato; y la ficha lleva la referencia, no los elementos.
    const { pregunta, visor } = await nueva();
    visor.aMano('seleccion', [filas.find(cat('Walls')).dbId]);
    const r = await pregunta('cuántos de este mismo tipo hay');
    caso('la ficha guarda «@seleccion», nunca elementos', JSON.stringify(r.ficha).includes('@seleccion') && !JSON.stringify(r.ficha).includes('claves'), JSON.stringify(r.ficha));
    caso('el tipo sale de la columna del frente', r.intento.filtros[0].clave === C.tipo, r.intento.filtros[0].clave);
}
console.log(`${ok}/${ok + mal}`);
process.exit(mal ? 1 : 0);
