// Banco de lib/inventarioPorModelo.js (docs/rendimiento/15): el inventario del frente, modelo a modelo, con caché.
//   node frontend-react/pruebas/inventarioPorModelo.prueba.mjs
// Servidor y Cache API simulados; el normalizador, el lector por filas y la descompresión son los REALES.
import zlib from 'node:zlib';
import { cargarInventarioPorModelo, urlDePieza, PiezaCaducada, CACHE_DE_PIEZAS, olvidarInventarioLocal, tramosDelInventario } from '../src/lib/inventarioPorModelo.js';
import { inventarioDeRespuesta } from '../src/lib/inventarioPorFilas.js';

let ok = 0, mal = 0;
const caso = (nombre, cond) => { if (cond) ok++; else { mal++; console.error('FALLA:', nombre); } };

const BASE = 'https://api.ejemplo';
const FRENTE = '1_CENTRO_SALUD';
const nrc = c => String(c).toUpperCase();

// Dos modelos con grupos y homónimos distintos, para que el esquema dependa del orden de llegada.
const fila = (lin, ext, props) => ({ scope_id: FRENTE, source_lineage: lin, source_urn: 'V-' + lin, model_urn: 'V-' + lin,
  external_id: ext, name: ext, properties: props });
const LA = 'urn:adsk.wipprod:dm.lineage:AAAA', LB = 'urn:adsk.wipprod:dm.lineage:BBBB';
const filasA = Array.from({ length: 40 }, (_, i) => fila(LA, 'a' + i, { Elemento: { Categoría: 'Muros', Estado: i % 2 ? 'X' : '' }, __category__: { __category__: 'Walls' } }));
const filasB = Array.from({ length: 30 }, (_, i) => fila(LB, 'b' + i, { Tubería: { Estado: 'Nuevo', Diámetro: `${i}"` }, Elemento: { Categoría: 'Tuberías' } }));
const cuerpo = filas => '[\n' + filas.map((f, i) => (i ? ',' : '') + JSON.stringify(f)).join('\n') + '\n]';
const gz = filas => zlib.gzipSync(Buffer.from(cuerpo(filas)));

function servidor({ huellas = { [LA]: 'hA1', [LB]: 'hB1' }, pendientes, estadoLista = 200, lista409 = false } = {}) {
  const s = { pedidas: [], huellas, filas: { [LA]: filasA, [LB]: filasB }, retraso: {} };
  s.pedir = async (url, opciones = {}) => {
    s.pedidas.push(url);
    const u = new URL(url);
    if (u.searchParams.has('modelos')) {
      if (estadoLista !== 200) return new Response('{}', { status: estadoLista });
      const modelos = [LA, LB].map(l => ({ scope_id: FRENTE, linaje: l, nombre: l === LA ? 'AR.nwc' : 'PL.nwc', huella: s.huellas[l], filas: s.filas[l].length }));
      return Response.json({ identity_format: 1, modelos, ...(pendientes ? { pendientes } : {}) });
    }
    const l = u.searchParams.get('linaje');
    if (lista409 || u.searchParams.get('huella') !== s.huellas[l]) return new Response('{"code":"INVENTORY_PIECE_STALE"}', { status: 409 });
    if (s.retraso[l]) await new Promise(r => setTimeout(r, s.retraso[l]));
    caso('la pieza se pide sin la caché HTTP (la guarda la Cache API)', opciones.cache === 'no-store');
    return new Response(gz(s.filas[l]), { headers: { 'Content-Type': 'application/gzip' } });
  };
  return s;
}

function cajasSimuladas() {
  const tiendas = new Map();
  return {
    tiendas,
    async open(nombre) {
      if (!tiendas.has(nombre)) tiendas.set(nombre, new Map());
      const t = tiendas.get(nombre);
      return {
        async match(url) { const b = t.get(url); return b ? new Response(b) : undefined; },
        async put(url, r) { t.set(url, new Uint8Array(await r.arrayBuffer())); },
        async keys() { return [...t.keys()].map(url => ({ url })); },
        async delete(p) { return t.delete(p.url); },
      };
    },
  };
}

const huella = ({ mappedData, schemaMap }) => JSON.stringify([mappedData.map(f => [Object.keys(f), Object.values(f)]), schemaMap]);
const cargar = (s, cajas, extra = {}) => cargarInventarioPorModelo({ base: BASE, obraId: FRENTE, pedir: s.pedir, cajas, normalizeRevitCategory: nrc, ...extra });

// 1 · Idéntico al frente entero
{
  const entero = await inventarioDeRespuesta(new Response(cuerpo([...filasA, ...filasB])), nrc);
  const s = servidor();
  const avances = [];
  const r = await cargar(s, cajasSimuladas(), { alAvanzar: a => avances.push(a) });
  caso('mismas filas, mismas claves en el mismo orden, mismos valores y mismo esquema que /api/inventory', huella(r) === huella(entero));
  caso('70 filas', r.mappedData.length === 70);
  caso('avance en el orden de la lista', JSON.stringify(avances.map(a => [a.hecho, a.total, a.nombre, a.desdeCache])) === JSON.stringify([[1, 2, 'AR.nwc', false], [2, 2, 'PL.nwc', false]]));
  caso('sin pendientes: lista vacía', Array.isArray(r.pendientes) && r.pendientes.length === 0);
  // Qué filas son de cada modelo (docs/visor/78): seguidas, en el orden de la lista, con su linaje y su huella.
  const t = tramosDelInventario(r.mappedData);
  caso('tramos: uno por modelo, seguidos y hasta la última fila',
    JSON.stringify(t) === JSON.stringify([{ clave: `${LA}|hA1`, linaje: LA, desde: 0, hasta: filasA.length },
                                          { clave: `${LB}|hB1`, linaje: LB, desde: filasA.length, hasta: 70 }]), JSON.stringify(t));
  caso('tramos: cada fila es del linaje que dice su tramo', t.every(x => r.mappedData.slice(x.desde, x.hasta).every(f => f.source_lineage === x.linaje)));
  caso('otro arreglo no tiene tramos', tramosDelInventario([...r.mappedData]) === null && tramosDelInventario(null) === null);
}

// 2 · Segunda apertura: todo de la caché, solo se pide la lista
{
  const s = servidor(), cajas = cajasSimuladas();
  await cargar(s, cajas);
  s.pedidas.length = 0;
  const r = await cargar(s, cajas);
  caso('segunda apertura: solo la lista, ninguna pieza', s.pedidas.length === 1 && s.pedidas[0].includes('modelos=1'));
  caso('segunda apertura: dos modelos desde la caché', r.desdeCache === 2 && r.mappedData.length === 70);
  caso('la caché se llama como la constante', cajas.tiendas.has(CACHE_DE_PIEZAS));
}

// 3 · Versión nueva de UN modelo: baja solo ese, y la pieza vieja se borra
{
  const s = servidor(), cajas = cajasSimuladas();
  await cargar(s, cajas);
  s.huellas[LB] = 'hB2';
  s.filas[LB] = filasB.slice(0, 10);
  s.pedidas.length = 0;
  const r = await cargar(s, cajas);
  const piezas = s.pedidas.filter(u => u.includes('linaje='));
  caso('solo baja el modelo que cambió', piezas.length === 1 && piezas[0].includes('huella=hB2'));
  caso('las filas son las nuevas', r.mappedData.length === 50 && r.desdeCache === 1);
  const guardadas = [...cajas.tiendas.get(CACHE_DE_PIEZAS).keys()];
  caso('la pieza vieja se borró y la vigente de A sigue', guardadas.length === 2 && !guardadas.some(u => u.includes('hB1')) && guardadas.some(u => u.includes('hA1')));
}

// 4 · La caché de OTRO frente no se toca
{
  const s = servidor(), cajas = cajasSimuladas();
  const otra = urlDePieza(BASE, { scope_id: 'OTRO_FRENTE', linaje: LA, huella: 'hX' });
  (await cajas.open(CACHE_DE_PIEZAS)).put(otra, new Response('x'));
  await cargar(s, cajas);
  caso('la pieza de otro frente sigue en la caché', cajas.tiendas.get(CACHE_DE_PIEZAS).has(otra));
}

// 5 · Huella caducada mientras se cargaba: error tipado (quien llama vuelve a empezar)
{
  const s = servidor({ lista409: true });
  let error = null;
  try { await cargar(s, cajasSimuladas()); } catch (e) { error = e; }
  caso('409 de una pieza -> PiezaCaducada', error instanceof PiezaCaducada);
}

// 6 · Sin lectura por modelo: null, y quien llama usa la de siempre
{
  caso('servidor anterior (404) -> null', (await cargar(servidor({ estadoLista: 404 }), cajasSimuladas())) === null);
  caso('ningún modelo listo (409) -> null', (await cargar(servidor({ estadoLista: 409 }), cajasSimuladas())) === null);
  const raro = { pedir: async () => Response.json({ modelos: [{ scope_id: FRENTE }] }) };
  caso('lista sin huellas -> null', (await cargar(raro, null)) === null);
  const caida = { pedir: async () => { throw new TypeError('Failed to fetch'); } };
  caso('red caída al pedir la lista -> null', (await cargar(caida, null)) === null);
  const guardado = globalThis.DecompressionStream;
  delete globalThis.DecompressionStream;
  caso('navegador sin DecompressionStream -> null', (await cargar(servidor(), null)) === null);
  globalThis.DecompressionStream = guardado;
}

// 7 · Sin Cache API funciona igual (baja todo)
{
  const s = servidor();
  const r = await cargar(s, null);
  caso('sin caché: carga completa', r.mappedData.length === 70 && r.desdeCache === 0);
}

// 8 · Pendientes de la Fase C
{
  const r = await cargar(servidor({ pendientes: ['IE.nwc'] }), null);
  caso('los pendientes llegan', JSON.stringify(r.pendientes) === '["IE.nwc"]');
}

// 9 · El primero tarda más que el segundo: el orden sigue siendo el de la lista
{
  const s = servidor();
  s.retraso[LA] = 60;
  const r = await cargar(s, null);
  caso('orden de la lista aunque el segundo llegue antes', r.mappedData[0].dbId === 'a0' && r.mappedData[40].dbId === 'b0');
}

// 10 · Un cuerpo cuyos trozos YA están todos (lo que da la caché local, sin esperas de red) no congela la pantalla:
//      el lector cede cada ~40 ms. Sin la pausa, este caso marca el congelamiento entero (comprobado quitándola).
{
  const muchas = Array.from({ length: 12000 }, (_, i) => fila(LA, 'g' + i, Object.fromEntries(
    Array.from({ length: 8 }, (_, g) => ['Grupo' + g, Object.fromEntries(Array.from({ length: 8 }, (_, k) => ['P' + k, `v${(i * k) % 97}`]))]))));
  const bytes = new TextEncoder().encode(cuerpo(muchas));
  const listo = () => new Response(new ReadableStream({ start(c) {
    for (let i = 0; i < bytes.length; i += 65536) c.enqueue(bytes.subarray(i, i + 65536));
    c.close();
  } }));
  let ultimo = performance.now(), peor = 0;
  const latido = setInterval(() => { const t = performance.now(); peor = Math.max(peor, t - ultimo - 5); ultimo = t; }, 5);
  await new Promise(res => setTimeout(res, 20));
  peor = 0; ultimo = performance.now();
  const t0 = performance.now();
  const r = await inventarioDeRespuesta(listo(), nrc);
  const total = performance.now() - t0;
  await new Promise(res => setTimeout(res, 20));
  clearInterval(latido);
  caso(`trozos ya disponibles: la pantalla respira (bloqueo máx ${Math.round(peor)} ms de ${Math.round(total)} ms)`,
       r.mappedData.length === 12000 && total > 300 && peor < 150);
}

// 11 · Cerrar sesión borra el inventario guardado en este navegador
{
  const s = servidor(), cajas = cajasSimuladas();
  cajas.delete = async nombre => cajas.tiendas.delete(nombre);
  await cargar(s, cajas);
  caso('antes de cerrar sesión hay piezas guardadas', cajas.tiendas.get(CACHE_DE_PIEZAS)?.size === 2);
  await olvidarInventarioLocal(cajas);
  caso('al cerrar sesión la caché de piezas desaparece', !cajas.tiendas.has(CACHE_DE_PIEZAS));
  await olvidarInventarioLocal(null);
  caso('sin Cache API no falla', true);
}

// 12 · Solo los modelos cargados en el visor (docs/visor/78); la caché de los demás no se toca
{
  const s = servidor(), cajas = cajasSimuladas();
  await cargar(s, cajas);                                    // las dos piezas a la caché
  s.pedidas.length = 0;
  const r = await cargar(s, cajas, { soloLinajes: new Set([LB]) });
  caso('solo el modelo cargado entra en el inventario', r.mappedData.length === 30 && r.mappedData.every(f => f.source_lineage === LB));
  caso('el no cargado no se pide', !s.pedidas.some(u => u.includes(encodeURIComponent(LA))));
  caso('la pieza del no cargado sigue en la caché', [...cajas.tiendas.get(CACHE_DE_PIEZAS).keys()].some(u => u.includes('hA1')));
  const vacio = await cargar(s, cajas, { soloLinajes: new Set(['otro']) });
  caso('ningún cargado con inventario: inventario vacío, sin error', vacio.mappedData.length === 0 && vacio.modelos === 0);
}

// § reutilizar (docs/visor/78): con `previo`, los modelos con la misma pieza no se leen; el resultado es el de leerlos.
{
  const piezas = s => s.pedidas.filter(u => u.includes('linaje='));
  const s = servidor(), cajas = cajasSimuladas();
  const ambos = await cargar(s, cajas);
  const soloA = await cargar(servidor(), cajasSimuladas(), { soloLinajes: new Set([LA]) });

  // Quitar B: no se lee ninguna pieza (ni de la caché), y queda igual que cargar solo A.
  s.pedidas.length = 0;
  const sinB = await cargar(s, cajas, { soloLinajes: new Set([LA]), previo: ambos.mappedData });
  caso('quitar un modelo: ninguna pieza pedida', piezas(s).length === 0);
  caso('quitar un modelo: igual que cargar solo lo que queda', huella(sinB) === huella(soloA));
  caso('quitar un modelo: las filas que quedan son las mismas (no copias)', sinB.mappedData.every((f, i) => f === ambos.mappedData[i]));
  caso('quitar un modelo: tramos al día', JSON.stringify(tramosDelInventario(sinB.mappedData)) === JSON.stringify([{ clave: `${LA}|hA1`, linaje: LA, desde: 0, hasta: 40 }]));
  caso('quitar un modelo: cuenta como «desde la caché»', sinB.desdeCache === 1 && sinB.modelos === 1);

  // Volver a añadir B a partir de «solo A»: solo se lee B, y queda igual que cargar los dos.
  const s2 = servidor(), cajas2 = cajasSimuladas();
  const a2 = await cargar(s2, cajas2, { soloLinajes: new Set([LA]) });
  s2.pedidas.length = 0;
  const conB = await cargar(s2, cajas2, { previo: a2.mappedData });
  caso('añadir un modelo: solo se pide ese', piezas(s2).length === 1 && piezas(s2)[0].includes(encodeURIComponent(LB)));
  caso('añadir un modelo: igual que cargar los dos (filas, orden, valores y esquema)', huella(conB) === huella(ambos));
  caso('añadir un modelo: tramos al día', JSON.stringify(tramosDelInventario(conB.mappedData).map(t => [t.desde, t.hasta])) === '[[0,40],[40,70]]');

  // Añadir A delante de B (el orden de la lista manda, no el de llegada).
  const s3 = servidor(), cajas3 = cajasSimuladas();
  const b3 = await cargar(s3, cajas3, { soloLinajes: new Set([LB]) });
  const conA = await cargar(s3, cajas3, { previo: b3.mappedData });
  caso('añadir el primero de la lista: mismo orden que cargar los dos', huella(conA) === huella(ambos));

  // Versión nueva de B tras una extracción: A se reutiliza, B se lee.
  const s4 = servidor(), cajas4 = cajasSimuladas();
  const v1 = await cargar(s4, cajas4);
  s4.huellas[LB] = 'hB2';
  s4.filas[LB] = filasB.slice(0, 10);
  s4.pedidas.length = 0;
  const v2 = await cargar(s4, cajas4, { previo: v1.mappedData });
  caso('versión nueva: solo se pide la pieza que cambió', piezas(s4).length === 1 && piezas(s4)[0].includes('huella=hB2'));
  caso('versión nueva: A reutilizado, B nuevo', v2.mappedData.length === 50 && v2.mappedData[0] === v1.mappedData[0] && v2.mappedData[40] !== v1.mappedData[40]);

  // Un `previo` que no salió de aquí (o null): se lee todo, como siempre.
  const s5 = servidor(), cajas5 = cajasSimuladas();
  const r5 = await cargar(s5, cajas5, { previo: [...ambos.mappedData] });
  caso('previo ajeno: se leen todas las piezas', piezas(s5).length === 2 && huella(r5) === huella(ambos));

  // El esquema devuelto es una copia: retocarlo no cambia el de la carga siguiente.
  sinB.schemaMap[Object.keys(sinB.schemaMap)[0]].name = 'retocado';
  const otra = await cargar(s, cajas, { soloLinajes: new Set([LA]), previo: sinB.mappedData });
  caso('el esquema de cada carga es suyo', huella(otra) === huella(soloA));
}

console.log(`${ok}/${ok + mal} ${mal ? 'CON FALLAS' : 'OK'}`);
process.exit(mal ? 1 : 0);
