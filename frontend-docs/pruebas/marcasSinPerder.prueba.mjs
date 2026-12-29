/**
 * NO PERDER LO DIBUJADO (docs/archivos/39): las marcas pendientes de enviar y el historial de deshacer, sin navegador.
 *   node pruebas/marcasSinPerder.prueba.mjs
 */
const almacen = new Map();
let lleno = false;
globalThis.localStorage = { getItem: k => almacen.get(k) ?? null, setItem: (k, v) => { if (lleno) throw new Error('lleno'); almacen.set(k, v); } };
const P = await import('../src/utils/marcasPendientes.js');
const { crearHistorial, cambioEntre, conCambio, esMia, vuelveIgual, mismoValor } = await import('../src/utils/historialDeMarcas.js');

let bien = 0, mal = 0;
const ok = (n, c, d = '') => { if (c) bien += 1; else { mal += 1; console.log('  MAL ', n, d); } };
const igual = (n, a, b) => ok(n, JSON.stringify(a) === JSON.stringify(b), `${JSON.stringify(a)} ≠ ${JSON.stringify(b)}`);

// ── Pendientes ──
const cuerpo = { node_id: 'n1', page: 2, kind: 'cloud', geometry: { x: 1, y: 2, w: 3, h: 4 }, text: null, version_id: 'v1' };
const id = P.idProvisional();
ok('el id provisional empieza por tmp_ (así lo reconoce el lector)', id.startsWith('tmp_') && id !== P.idProvisional());
P.apuntarPendiente({ id, quien: 'Ana', marca: { id }, cuerpo, enviando: 1000 });
P.apuntarPendiente({ id: 'tmp_x', quien: 'Beto', marca: {}, cuerpo });
igual('cada quien ve solo las suyas', P.pendientesDe('Ana').map(p => p.id), [id]);
ok('una que está viajando no se reenvía', !P.leToca(P.pendiente(id), 5000));
ok('una que se quedó a medias (pestaña cerrada), sí', P.leToca(P.pendiente(id), 1000 + 61000));
P.cambiarPendiente(id, { enviando: null, fallo: true });
ok('la que falló por la red se reintenta sola', P.leToca(P.pendiente(id), 5000));
P.cambiarPendiente(id, { motivo: 'No puedes' });
ok('la que el servidor rechazó, no', !P.leToca(P.pendiente(id), 5000));
ok('…salvo que se pida', P.leToca(P.pendiente(id), 5000, true));
const pa = P.pendiente(id);
const enBd = { id: 7, created_by: 'Ana', kind: 'cloud', page: 2, text: null, geometry: { h: 4, w: 3, y: 2, x: 1 } };
igual('la reconoce ya guardada aunque las claves vengan en otro orden', P.yaEsta([enBd], pa)?.id, 7);
for (const [n, c] of [['otra hoja', { page: 3 }], ['otra persona', { created_by: 'Beto' }], ['otro tipo', { kind: 'rect' }],
  ['otra figura', { geometry: { x: 1, y: 2, w: 3, h: 5 } }], ['otro texto', { text: 'a' }]]) ok(`no la confunde con ${n}`, !P.yaEsta([{ ...enBd, ...c }], pa));
ok('la de otro que se llama igual no es la mía que se perdió (docs/archivos/40)', !P.yaEsta([{ ...enBd, mia: false }], pa));
P.apuntarPendiente({ id: 'tmp_8', quien: 'Ana', cuenta: 8, marca: {}, cuerpo });
igual('en un equipo compartido, la otra Ana no envía las mías', [P.pendientesDe('Ana', 7).map(p => p.id), P.pendientesDe('Ana', 8).map(p => p.id)], [[id], [id, 'tmp_8']]);
P.tacharPendiente('tmp_8');
P.tacharPendiente(id);
igual('tachada, no queda; la del otro sigue', [P.pendientesDe('Ana').length, P.pendientesDe('Beto').length], [0, 1]);
for (const [e, r] of [[undefined, true], [401, true], [429, true], [500, true], [503, true], [400, false], [403, false], [404, false], [409, false]]) igual(`estado ${e}: se reintenta sola`, P.seReintenta(e), r);
almacen.set('alephia.marcas.sinGuardar.v1', '{roto');
igual('con lo apuntado estropeado no se rompe', P.pendientesDe('Ana'), []);
lleno = true;
P.apuntarPendiente({ id: 'tmp_m', quien: 'Ana', marca: {}, cuerpo });
igual('si el navegador no deja guardar, siguen en memoria', P.pendientesDe('Ana').map(p => p.id), ['tmp_m']);

// ── Historial ──
let h = crearHistorial(3);
igual('vacío no deshace', [h.deshacer(), h.rehacer()], [null, null]);
h.apuntar({ que: 'crear', id: 'a' }); h.apuntar({ que: 'cambiar', id: 'a' }); h.apuntar({ que: 'crear', id: 'b' });
igual('deshace del último al primero', [h.deshacer().id, h.deshacer().que], ['b', 'cambiar']);
igual('y rehace en orden', [h.rehacer().que, h.rehacer().id, h.rehacer()], ['cambiar', 'b', null]);
h.deshacer(); h.apuntar({ que: 'crear', id: 'c' });
igual('un acto nuevo borra lo que había para rehacer', h.rehacer(), null);
h.renombrar('a', 9);
igual('al llegar su número, todos sus actos lo llevan', [h.deshacer().id, h.deshacer().id, h.deshacer().id], ['c', 9, 9]);
h = crearHistorial(2); ['a', 'b', 'c'].forEach(x => h.apuntar({ que: 'crear', id: x }));
igual('no crece sin fin', [h.deshacer().id, h.deshacer().id, h.deshacer()], ['c', 'b', null]);
h.vaciar(); igual('otro documento empieza de cero', h.rehacer(), null);
h.apuntar({ que: 'crear', id: 'a' }); h.apuntar({ que: 'crear', id: 'b' }); h.olvidar('b'); igual('olvidar una marca', h.ultimo().id, 'a');

// ── De quién es ──
igual('manda lo que dice el servidor', [esMia({ mia: true, created_by: 'Otro nombre' }, 'Ana'), esMia({ mia: false, created_by: 'Ana' }, 'Ana')], [true, false]);
igual('con un servidor anterior, el nombre', [esMia({ created_by: 'Ana' }, 'Ana'), esMia({ created_by: 'Beto' }, 'Ana'), esMia({ created_by: '' }, ''), esMia(null, 'Ana')], [true, false, false, false]);

// ── Qué cambió ──
const m = { id: 1, kind: 'cloud', geometry: { x: 1, y: 2 }, style: { color: '#111111' }, text: null, created_by: 'Ana', created_at: '2026-12-29T10:00:00' };
igual('un comentario no es un cambio que deshacer', cambioEntre(m, { ...m, geometry: { y: 2, x: 1 }, style: { ...m.style, comentarios: [1] } }), null);
igual('color', cambioEntre(m, { ...m, style: { color: '#222222' } }), { antes: { color: '#111111' }, despues: { color: '#222222' } });
const c = cambioEntre(m, { ...m, style: { ...m.style, grosor: 'grueso', relleno: '#333333' } });
igual('grosor y relleno vuelven a los de fábrica con valores que el servidor acepta', c.antes, { estilo: { grosor: 'medio', relleno: 'ninguno' } });
const ida = conCambio(m, c.despues), vuelta = conCambio(ida, c.antes);
ok('puesto y quitado, la marca se ve como antes', ida.style.relleno === '#333333' && vuelta.style.relleno === undefined && vuelta.style.color === '#111111');
igual('texto', cambioEntre({ ...m, text: 'a' }, { ...m, text: 'b' }), { antes: { texto: 'a' }, despues: { texto: 'b' } });
ok('mismoValor distingue listas en otro orden', !mismoValor([1, 2], [2, 1]));

// ── Suprimir y que vuelva igual ──
const hoy = new Date('2026-12-29T18:00:00');
ok('una marca propia sin nada más, sí', vuelveIgual(m, 'Ana', hoy));
for (const [n, x] of [['publicada', { publicado: true }], ['con comentarios', { style: { comentarios: [{}] } }], ['con referencias', { citas: [{}] }],
  ['con fotos', { fotos: [{}] }], ['con observación', { observacion: { id: 1 } }], ['de una incidencia', { nube: {} }], ['de otra persona', { created_by: 'Beto' }],
  ['sello de otro día', { kind: 'sello', created_at: '2026-12-20T10:00:00' }]]) ok(`${n}: no`, !vuelveIgual({ ...m, ...x }, 'Ana', hoy));
ok('sello de hoy: sí', vuelveIgual({ ...m, kind: 'sello' }, 'Ana', hoy));

console.log(`${bien}/${bien + mal} correctas`);
process.exit(mal ? 1 : 0);
