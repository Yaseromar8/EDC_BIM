// Banco del inventario ESTRECHO de punta a punta (docs/rendimiento/21, paso 3 · E2): lib/inventarioPorModelo.js con
// `estrecho: true` + `asegurarColumnas`, contra un servidor simulado con las vistas `base`, `catalogo` y `columnas`
// en el formato de backend/inventario_columnas.py. JUEZ: la carga completa de siempre.
//   node frontend-react/pruebas/inventarioEstrecho.prueba.mjs
import zlib from 'node:zlib';
import { cargarInventarioPorModelo, asegurarColumnas, estrechoDelInventario, columnasSinBajar, clavesDeVistaV2, lectorConColumnas, modelosQueFaltan,
         inventarioEstrechoActivo }
    from '../src/lib/inventarioPorModelo.js';
import { inventoryRevision, clavesEscritasEnSitio } from '../src/lib/inventoryIdentity.js';
import { ordenJsonb } from '../src/lib/columnasADemanda.js';

let ok = 0, mal = 0;
const caso = (nombre, cond) => { if (cond) ok++; else { mal++; console.error('FALLA:', nombre); } };

const BASE = 'https://api.ejemplo';
const FRENTE = 'F_HOSPITAL';
const nrc = c => String(c).toUpperCase();
const LA = 'urn:adsk.wipprod:dm.lineage:AAAA', LB = 'urn:adsk.wipprod:dm.lineage:BBBB';

// Propiedades en el orden jsonb, como las da PostgreSQL.
const jsonb = props => Object.fromEntries(Object.keys(props).sort(ordenJsonb)
    .map(g => [g, Object.fromEntries(Object.keys(props[g]).sort(ordenJsonb).map(k => [k, props[g][k]]))]));
const fila = (lin, ext, props) => ({ scope_id: FRENTE, source_lineage: lin, source_urn: 'V-' + lin, model_urn: 'V-' + lin,
    external_id: ext, name: ext, properties: jsonb(props) });
const filasA = Array.from({ length: 25 }, (_, i) => fila(LA, 'a' + String(i).padStart(2, '0'), {
    __category__: { __category__: 'Walls' },
    Datos: { '03_05_DSI_CodigoDePartida1': '01.0' + (i % 3), 'Marca': 'M' + i },
    Cotas: { Volumen: `${i} m³`, Anchura: i % 4 ? '0.2 m' : '' },
    Otros: { Volumen: i % 2 ? '' : 'x', Comentarios: i % 5 ? '' : 'revisar' },
}));
const filasB = Array.from({ length: 15 }, (_, i) => fila(LB, 'b' + String(i).padStart(2, '0'), {
    'Tubería': { 'Diámetro': `${i}"`, 'Estado': 'Nuevo' }, Elemento: { 'Categoría': 'Tuberías' },
}));
const FILAS = { [LA]: filasA, [LB]: filasB };
const esBase = (g, n) => ['__node__', '__category__', 'Live Edit'].includes(g) || /DSI_CodigoDePartida|^Volumen$|estado/i.test(n);

const gz = texto => zlib.gzipSync(Buffer.from(texto));
const lista = filas => '[\n' + filas.map((f, i) => (i ? ',' : '') + JSON.stringify(f)).join('\n') + '\n]';
const estrechar = f => ({ ...f, properties: Object.fromEntries(Object.entries(f.properties)
    .map(([g, d]) => [g, ['__node__', '__category__', 'Live Edit'].includes(g) ? d
        : Object.fromEntries(Object.entries(d).filter(([n]) => esBase(g, n)))])
    .filter(([, d]) => Object.keys(d).length)) });
function catalogo(filas) {
    const c = new Map();
    for (const f of filas) for (const [g, d] of Object.entries(f.properties)) for (const [n, v] of Object.entries(d)) {
        const e = c.get(g + '::' + n) || { clave: g + '::' + n, grupo: g, nombre: n, base: esBase(g, n), presentes: 0, n: 0, numericos: 0, ejemplos: [] };
        e.presentes += 1; if (String(v).trim()) e.n += 1; c.set(e.clave, e);
    }
    return { version: 1, columnas: [...c.values()].sort((a, b) => a.clave < b.clave ? -1 : 1) };
}
// La respuesta de `modelos=1&columnas=` (backend/inventory_http.py): cabecera y, por modelo con alguna de esas columnas,
// sus líneas de `vista=columnas` con solo las que tiene. `op.faltan`: linajes que el servidor no terminó; `op.huella`.
function columnasDelFrente(claves, op = {}) {
    const modelos = [], faltan = [], lineas = [];
    for (const l of [LA, LB]) {
        if (op.faltan?.includes(l)) { faltan.push({ linaje: l, nombre: l === LA ? 'AR.rvt' : 'PL.rvt', motivo: 'sin terminar en 35 s' }); continue; }
        const tiene = new Set(catalogo(FILAS[l]).columnas.map(c => c.clave));
        const presentes = claves.filter(k => tiene.has(k));
        if (!presentes.length) continue;
        const propias = columnas(FILAS[l], presentes).trim().split('\n');
        modelos.push({ linaje: l, huella: op.huella?.[l] ?? 'h' + l.slice(-1), lineas: propias.length });
        lineas.push(...propias);
    }
    return [JSON.stringify({ version: 1, claves, modelos, faltan }), ...lineas].join('\n');
}
function columnas(filas, claves) {
    const lineas = [JSON.stringify({ claves })];
    for (const f of filas) {
        const p = {};
        claves.forEach((k, j) => { const [g, n] = k.split('::'); if (f.properties[g] && n in f.properties[g]) p[j] = f.properties[g][n]; });
        if (Object.keys(p).length) lineas.push(JSON.stringify([f.external_id, p]));
    }
    return lineas.join('\n') + '\n';
}

function servidor() {
    const s = { pedidas: [] };
    s.pedir = async (url, op = {}) => {
        s.pedidas.push(url);
        // `colgar(url)`: ese pedido no contesta nunca, hasta que se corte su señal (lectura cortada).
        if (s.colgar?.(url)) return new Promise((_, no) => op.signal?.addEventListener('abort', () => no(op.signal.reason)));
        const u = new URL(url);
        // `s.frente`: el servidor sabe dar las columnas de todo el frente en una petición (docs/visor/90).
        if (s.frente && u.searchParams.has('modelos') && u.searchParams.has('columnas'))
            return new Response(gz(columnasDelFrente(JSON.parse(u.searchParams.get('columnas')), s.frente)), { headers: { 'Content-Type': 'application/gzip' } });
        if (u.searchParams.has('modelos'))
            return Response.json({ modelos: [LA, LB].map(l => ({ scope_id: FRENTE, linaje: l, nombre: l === LA ? 'AR.rvt' : 'PL.rvt', huella: 'h' + l.slice(-1) })) });
        const filas = FILAS[u.searchParams.get('linaje')];
        const vista = u.searchParams.get('vista');
        const cuerpo = vista === 'base' ? lista(filas.map(estrechar)) : vista === 'catalogo' ? JSON.stringify(catalogo(filas))
            : vista === 'columnas' ? columnas(filas, JSON.parse(u.searchParams.get('claves'))) : lista(filas);
        return new Response(gz(cuerpo), { headers: { 'Content-Type': 'application/gzip' } });
    };
    return s;
}
const cargar = (s, extra = {}) => cargarInventarioPorModelo({ base: BASE, obraId: FRENTE, pedir: s.pedir, cajas: null,
    normalizeRevitCategory: nrc, ...extra });
const igual = (a, b) => {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) {
        const ka = Object.keys(a[i]).sort(), kb = Object.keys(b[i]).sort();
        if (ka.length !== kb.length || ka.some((k, j) => k !== kb[j] || a[i][k] !== b[i][k])) return false;
    }
    return true;
};

const completo = await cargar(servidor());
const s = servidor();
const estrecho = await cargar(s, { estrecho: true });

caso('las piezas se piden en su vista base, con su catálogo', s.pedidas.filter(u => /vista=base/.test(u)).length === 2
    && s.pedidas.filter(u => /vista=catalogo/.test(u)).length === 2 && !s.pedidas.some(u => /linaje=/.test(u) && !/vista=/.test(u)));
caso('mismas filas en el mismo orden', estrecho.mappedData.map(f => f.external_id).join() === completo.mappedData.map(f => f.external_id).join());
caso('las de base ya están; las demás no', estrecho.mappedData[0]['Cotas::Volumen'] === '0 m³' && !('Datos::Marca' in estrecho.mappedData[0]));
caso('el esquema ofrece TODAS las columnas, también las no bajadas', Object.keys(completo.schemaMap).every(k => k in estrecho.schemaMap));
caso('aún no es igual al completo', !igual(estrecho.mappedData, completo.mappedData));

const revisionAntes = inventoryRevision();
const tocadas = await asegurarColumnas(estrecho.mappedData, ['Datos::Marca']);
caso('pedir una columna la escribe en sus filas', tocadas === 25 && estrecho.mappedData[3]['Datos::Marca'] === 'M3' && estrecho.mappedData[3].Marca === 'M3');
caso('sube la revisión y declara las claves escritas en sitio', inventoryRevision() > revisionAntes
    && clavesEscritasEnSitio().has('Datos::Marca') && clavesEscritasEnSitio().has('Marca'));
const antes = s.pedidas.length;
caso('pedirla otra vez no pide nada', (await asegurarColumnas(estrecho.mappedData, ['Datos::Marca'])) === 0 && s.pedidas.length === antes);
caso('lo que ningún modelo tiene no se pide', (await asegurarColumnas(estrecho.mappedData, ['Nada::X'])) === 0 && s.pedidas.length === antes);

// Todas las que faltan: el resultado tiene que ser EL COMPLETO, también los nombres sueltos y los vacíos.
const todas = Object.keys(completo.schemaMap);
await Promise.all([asegurarColumnas(estrecho.mappedData, todas), asegurarColumnas(estrecho.mappedData, todas)]);
caso('estrecho + todas las columnas = completo (claves, valores, sueltos, vacíos)', igual(estrecho.mappedData, completo.mappedData));
caso('dos pantallas pidiendo lo mismo a la vez: no se baja dos veces',
    s.pedidas.filter(u => /vista=columnas/.test(u)).length === new Set(s.pedidas.filter(u => /vista=columnas/.test(u))).size);
caso('cada modelo pide solo lo suyo', s.pedidas.filter(u => /vista=columnas/.test(u) && /AAAA/.test(u)).every(u => !/Tuber/.test(decodeURIComponent(u))));
caso('sin inventario estrecho no hace nada', (await asegurarColumnas(completo.mappedData, ['Datos::Marca'])) === 0
    && estrechoDelInventario(completo.mappedData) === null);

// ── Lectura cortada (10-dic-2026, Preguntar con tope): un modelo que no responde no deja la cola atascada ─────────
{
    const s3 = servidor();
    const r3 = await cargar(s3, { estrecho: true });
    s3.colgar = url => /vista=columnas/.test(url) && /BBBB/.test(url);   // el de PL no contesta
    const corte = new AbortController();
    const lectura = asegurarColumnas(r3.mappedData, ['Datos::Marca', 'Tubería::Diámetro'], { senal: corte.signal });
    setTimeout(() => corte.abort(new Error('tope')), 30);
    let error = null;
    try { await lectura; } catch (e) { error = e; }
    const faltan = modelosQueFaltan(r3.mappedData, ['Datos::Marca', 'Tubería::Diámetro']);
    caso('cortar la lectura: falla con el motivo y dice qué modelo faltó', error?.message === 'tope'
        && faltan.length === 1 && faltan[0].nombre === 'PL.rvt');
    caso('...lo ya leído queda escrito', r3.mappedData.filter(f => f.source_lineage === LA).every(f => 'Datos::Marca' in f));
    s3.colgar = null;
    await asegurarColumnas(r3.mappedData, ['Datos::Marca', 'Tubería::Diámetro']);
    caso('...la cola quedó libre: reintentar lee el que faltaba', modelosQueFaltan(r3.mappedData, ['Datos::Marca', 'Tubería::Diámetro']).length === 0);
    caso('modelosQueFaltan: solo los modelos con filas que interesan', modelosQueFaltan(r3.mappedData, ['Nada::X']).length === 0);
}

// ── E3 · Vistas guardadas: sus columnas se piden antes de que el restaurador compruebe los filtros ──────────────
{
    const s2 = servidor();
    const r2 = await cargar(s2, { estrecho: true });
    caso('columnas sin bajar: las del catálogo que no vinieron, sumadas por modelos',
        columnasSinBajar(r2.mappedData).has('Datos::Marca') && !columnasSinBajar(r2.mappedData).has('Cotas::Volumen')
        && columnasSinBajar(completo.mappedData).size === 0);
    const vista = { filters: { properties: ['Standard::Revit Category', 'Datos::Marca'], selections: { 'Otros::Comentarios': ['revisar'] },
                               colors: { 'Datos::Marca': true } },
                    inventory: { columns: { mode: 'custom', keys: ['Name', 'Cotas::Anchura'] }, groupBy: 'Tubería::Diámetro', totals: [] } };
    caso('las claves de una vista: filtros, selecciones, colores, columnas y agrupación',
        JSON.stringify(clavesDeVistaV2(vista).sort()) === JSON.stringify(['Cotas::Anchura', 'Datos::Marca', 'Otros::Comentarios', 'Standard::Revit Category', 'Tubería::Diámetro'].sort()));
    let avisos = 0;
    const leer = lectorConColumnas(() => r2.mappedData, clavesDeVistaV2(vista), () => { avisos += 1; });
    caso('mientras faltan columnas, el restaurador ve «todavía no»', leer() === null && leer() === null);
    await new Promise(r => setTimeout(r, 50));
    await asegurarColumnas(r2.mappedData, []);   // espera a la cola
    caso('al llegar avisa una vez y entonces da las filas con las columnas', avisos === 1 && leer() === r2.mappedData
        && r2.mappedData.some(f => f['Datos::Marca'] === 'M3') && r2.mappedData.some(f => f['Otros::Comentarios'] === 'revisar'));
    caso('con el inventario completo, las filas al momento', lectorConColumnas(() => completo.mappedData, ['Datos::Marca'], () => {})() === completo.mappedData);
    caso('sin inventario, null como siempre', lectorConColumnas(() => null, ['Datos::Marca'], () => {})() === null);
}

// ── El interruptor: encendido por defecto desde el 2-dic-2026 ──────────────────────────────────────────────────────
{
    const alm = v => ({ getItem: () => (v === undefined ? null : JSON.stringify(v)) });
    caso('sin nada: estrecho', inventarioEstrechoActivo('F', alm(), ''));
    caso('?estrecho=0 lo apaga en esa visita', !inventarioEstrechoActivo('F', alm(), '?estrecho=0'));
    caso('«apagado» en el navegador lo apaga', !inventarioEstrechoActivo('F', alm('apagado'), ''));
    caso('apagado solo para un frente', !inventarioEstrechoActivo('F', alm({ apagado: ['F'] }), '') && inventarioEstrechoActivo('G', alm({ apagado: ['F'] }), ''));
    caso('?estrecho=1 lo enciende aunque esté apagado', inventarioEstrechoActivo('F', alm('apagado'), '?estrecho=1'));
    caso('un valor roto no apaga nada', inventarioEstrechoActivo('F', { getItem: () => '{roto' }, ''));
    caso('sin almacén ni dirección: estrecho', inventarioEstrechoActivo('F', null, undefined));
}

// ── Varios modelos a la vez, y un fallo no se lleva lo ya escrito (2-dic-2026) ─────────────────────────────────────
{
    const base = servidor();
    let enVuelo = 0, maximo = 0;
    const lento = { pedidas: base.pedidas, pedir: async url => {
        if (!/vista=columnas/.test(url)) return base.pedir(url);
        enVuelo++; maximo = Math.max(maximo, enVuelo);
        await new Promise(r => setTimeout(r, 20));
        enVuelo--;
        return base.pedir(url);
    } };
    const inv = await cargar(lento, { estrecho: true });
    await asegurarColumnas(inv.mappedData, ['Datos::Marca', 'Tubería::Diámetro']);
    caso('las columnas de los dos modelos se piden a la vez, no una detrás de otra', maximo === 2);
    caso('y llegan las de los dos', inv.mappedData[3]['Datos::Marca'] === 'M3' && inv.mappedData[25 + 4]['Tubería::Diámetro'] === '4"');

    const roto = { pedidas: [], pedir: async url => (/vista=columnas/.test(url) && /BBBB/.test(url))
        ? new Response('no', { status: 500 }) : base.pedir(url) };
    const inv2 = await cargar(roto, { estrecho: true });
    let error = null;
    try { await asegurarColumnas(inv2.mappedData, ['Datos::Marca', 'Tubería::Diámetro']); } catch (e) { error = e; }
    caso('si un modelo falla, se avisa del error', /HTTP 500/.test(String(error?.message)));
    caso('...pero lo que otro modelo ya trajo queda escrito', inv2.mappedData[3]['Datos::Marca'] === 'M3');
}

// ── Preguntar (8-dic-2026): solo los modelos con filas que interesan, y el avance modelo a modelo ───────────────────
{
    const s3 = servidor();
    const inv = await cargar(s3, { estrecho: true });
    const deA = new Set(inv.mappedData.slice(0, 25));
    const avances = [];
    await asegurarColumnas(inv.mappedData, ['Datos::Marca', 'Tubería::Diámetro'], { soloFilas: f => deA.has(f), alAvanzar: (h, t) => avances.push(`${h}/${t}`) });
    const pedidas = s3.pedidas.filter(u => /vista=columnas/.test(u));
    caso('soloFilas: se pide solo al modelo que tiene esas filas', pedidas.length === 1 && /AAAA/.test(pedidas[0]));
    caso('soloFilas: sus filas la tienen; el otro modelo sigue sin bajar la suya', inv.mappedData[3]['Datos::Marca'] === 'M3'
        && !('Tubería::Diámetro' in inv.mappedData[30]) && columnasSinBajar(inv.mappedData).has('Tubería::Diámetro'));
    caso('alAvanzar: 0 de 1 y 1 de 1', avances.join() === '0/1,1/1');
    await asegurarColumnas(inv.mappedData, ['Tubería::Diámetro']);
    caso('después, sin soloFilas, se baja el resto', inv.mappedData[30]['Tubería::Diámetro'] === '5"');
}

// ── Filtros no se vacía mientras llega una propiedad nueva (2-dic-2026) ─────────────────────────────────────────────
{
    const { mountFiltersRuntime } = await import('../src/lib/filterRuntimeBridge.js');
    const { makeRuntimeFixture, microtasks, tick } = await import('./filtersRuntime/fixture.mjs');
    const montar = async (estado) => {
        const base = servidor();
        let soltar; const puerta = new Promise(r => { soltar = r; });
        const conPuerta = { pedidas: base.pedidas, pedir: async url => {
            if (/vista=columnas/.test(url)) await puerta;
            return base.pedir(url);
        } };
        const inv = await cargar(conPuerta, { estrecho: true });
        const urns = ['V-' + LA, 'V-' + LB];
        const f = makeRuntimeFixture({ sources: urns });
        f.host.postgresInventory = inv.mappedData;
        f.host.rosettaToDbId = Object.fromEntries(urns.map(u => [u, Object.fromEntries(
            inv.mappedData.filter(r => r.source_urn === u).map((r, i) => [r.external_id, i + 1]))]));
        const pendientes = [];
        f.host.addEventListener('filtros-columnas-pendientes', e => pendientes.push(e.detail.claves));
        f.state = { ...f.state, schema: ['Cotas::Volumen', 'Datos::Marca', 'Otros::Comentarios'], ...estado };
        const runtime = mountFiltersRuntime({ host: f.host, viewer: f.viewer, getIntent: () => f.state,
            models: () => f.models, ready: () => true });
        await microtasks(); await tick();
        return { f, runtime, pendientes, soltar };
    };
    const esperar = async () => { for (let i = 0; i < 20; i++) { await microtasks(); await tick(); } };

    // Una propiedad recién añadida, sin nada marcado.
    const a = await montar({ filterProperties: ['Cotas::Volumen', 'Datos::Marca'], filterSelections: {} });
    const r1 = a.f.host.__filterResult;
    caso('propiedad nueva sin marcar: el resto se calcula ya (no se queda «actualizando»)', r1?.status === 'ready');
    caso('...y la propiedad que ya estaba muestra sus valores', (r1?.facets?.['Cotas::Volumen']?.values?.length || 0) > 0);
    caso('...y solo la nueva queda «cargando»', JSON.stringify(a.pendientes.at(-1)) === '["Datos::Marca"]'
        && JSON.stringify(a.f.host.__columnasPendientes) === '["Datos::Marca"]');
    a.soltar(); await esperar();
    // 25 marcas del modelo A + el «vacío» de los 15 elementos de B, que no tienen Marca.
    const marcas = (a.f.host.__filterResult?.facets?.['Datos::Marca']?.values || []).map(v => v.value);
    caso('al llegar, la nueva se llena y deja de estar «cargando»',
        marcas.length === 26 && marcas.includes('M3') && marcas.includes('M24')
        && JSON.stringify(a.pendientes.at(-1)) === '[]');
    a.runtime.dispose();

    // La que falta TIENE valores marcados: calcular sin ella mostraría todo y luego ocultaría; se espera.
    const b = await montar({ filterProperties: ['Cotas::Volumen', 'Otros::Comentarios'],
        filterSelections: { 'Otros::Comentarios': ['revisar'] } });
    caso('con valores marcados en la que falta: espera (sin cálculo a medias)', b.f.host.__filterResult?.status === 'pending'
        && b.f.host.__filterResult?.diagnostics?.[0]?.code === 'INVENTORY_PENDING');
    b.soltar(); await esperar();
    caso('...y al llegar filtra bien (5 de 25 dicen «revisar»)', b.f.host.__filterResult?.status === 'ready'
        && b.f.host.__filterResult.matches.length === 5);
    b.runtime.dispose();
    caso('al desmontar no queda nada «cargando»', JSON.stringify(b.f.host.__columnasPendientes) === '[]');
}

// ── Columnas del frente en UNA petición (10-dic-2026, docs/visor/90) ─────────────────────────────────────────────
{
    const claves = ['Datos::Marca', 'Tubería::Diámetro', 'Otros::Comentarios'];
    const viejo = servidor();
    const rv = await cargar(viejo, { estrecho: true });
    await asegurarColumnas(rv.mappedData, claves);
    const nuevo = servidor();
    nuevo.frente = {};
    const rn = await cargar(nuevo, { estrecho: true });
    const antes = nuevo.pedidas.length;
    await asegurarColumnas(rn.mappedData, claves);
    const pedidas = nuevo.pedidas.slice(antes);
    caso('servidor nuevo: UNA petición para los dos modelos, ninguna por modelo',
        pedidas.length === 1 && /modelos=1/.test(pedidas[0]) && !pedidas.some(u => /vista=columnas/.test(u)));
    caso('...y las filas quedan igual que pidiendo modelo a modelo', igual(rn.mappedData, rv.mappedData));
    caso('...igual que la carga completa en esas columnas', claves.every(k => rn.mappedData.every((f, i) => f[k] === completo.mappedData[i][k])));
    caso('...y el nombre suelto también', rn.mappedData.every((f, i) => f['Marca'] === completo.mappedData[i]['Marca'] && f['Diámetro'] === completo.mappedData[i]['Diámetro']));
    caso('servidor anterior: vuelve al camino por modelo', viejo.pedidas.some(u => /vista=columnas/.test(u)));

    const corto = servidor();
    corto.frente = { faltan: [LB] };
    const rc = await cargar(corto, { estrecho: true });
    let error = null;
    try { await asegurarColumnas(rc.mappedData, ['Datos::Marca', 'Tubería::Diámetro']); } catch (e) { error = e; }
    caso('el servidor no terminó un modelo: falla nombrándolo', /PL\.rvt/.test(error?.message || ''));
    caso('...el otro sí queda escrito', rc.mappedData.filter(f => f.source_lineage === LA).every(f => 'Datos::Marca' in f));
    caso('...y el que faltó no se da por leído', modelosQueFaltan(rc.mappedData, ['Tubería::Diámetro']).map(m => m.nombre).join() === 'PL.rvt');
    corto.frente = {};
    await asegurarColumnas(rc.mappedData, ['Datos::Marca', 'Tubería::Diámetro']);
    caso('...al reintentar se lee el que faltaba', modelosQueFaltan(rc.mappedData, ['Tubería::Diámetro']).length === 0
        && rc.mappedData.filter(f => f.source_lineage === LB).every(f => f['Tubería::Diámetro'] === completo.mappedData.find(g => g.external_id === f.external_id)['Tubería::Diámetro']));

    const viejaHuella = servidor();
    viejaHuella.frente = { huella: { [LA]: 'otra' } };
    const rh = await cargar(viejaHuella, { estrecho: true });
    let caducada = null;
    try { await asegurarColumnas(rh.mappedData, ['Datos::Marca']); } catch (e) { caducada = e; }
    caso('una huella que ya no es la del visor: PiezaCaducada, nada escrito', caducada?.name === 'PiezaCaducada'
        && !rh.mappedData.some(f => 'Datos::Marca' in f));
}

console.log(`${ok}/${ok + mal}`);
process.exit(mal ? 1 : 0);
