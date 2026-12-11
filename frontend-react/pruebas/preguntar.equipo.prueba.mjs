// Banco de lo de Preguntar COMPARTIDO con el equipo (docs/visor/91 §4, migración 55): el visor habla con un servidor
// de mentira que imita las rutas /api/preguntar/* (versiones, una vigente, solo el administrador cambia, 503 sin la
// migración, 404 en un backend anterior). Lo que importa: con servidor se usa lo del servidor; sin él, el navegador, y
// se dice por qué.
//   node frontend-react/pruebas/preguntar.equipo.prueba.mjs
import { leerDelEquipo, guardarEnEquipo, restaurarEnEquipo, anotarEnEquipo, quitarDelEquipo, frasesQuitadas, pendientesDeSubir, AVISOS }
    from '../src/lib/preguntar/servidorDelFrente.js';

let ok = 0, mal = 0;
const caso = (nombre, cond, detalle = '') => { if (cond) ok++; else { mal++; console.error('FALLA:', nombre, detalle); } };

/** Un servidor de mentira con la forma de routes/preguntar.py. */
function servidor({ migracion = true, admin = true, existe = true } = {}) {
    const s = { versiones: [], noEntendidas: new Map(), peticiones: [] };
    const vigente = (f, t) => s.versiones.find(v => v.f === f && v.t === t && v.vigente) || null;
    const guardar = (f, t, contenido) => {
        const a = vigente(f, t);
        if (a && JSON.stringify(a.contenido) === JSON.stringify(contenido)) return { version: a.version, sin_cambios: true };
        if (!a && contenido === null) return { version: null, sin_cambios: true };
        if (a) a.vigente = false;
        const version = Math.max(0, ...s.versiones.filter(v => v.f === f && v.t === t).map(v => v.version)) + 1;
        s.versiones.push({ f, t, version, contenido, vigente: true });
        return { version, sin_cambios: false };
    };
    s.pedir = async (metodo, ruta, cuerpo) => {
        s.peticiones.push({ metodo, ruta, cuerpo });
        if (!existe) return { ok: false, status: 404, json: {} };
        const [camino, consulta] = ruta.split('?');
        const f = cuerpo?.project ?? new URLSearchParams(consulta).get('project');
        if (camino === '/api/preguntar/frente' && metodo === 'GET') {
            if (!migracion) return { ok: true, status: 200, json: { servidor: false, vigentes: {}, no_entendidas: [] } };
            const vigentes = {};
            for (const t of ['estandar', 'sinonimos', 'aprendidas']) { const v = vigente(f, t); vigentes[t] = v ? { version: v.version, contenido: v.contenido } : null; }
            const versiones = { estandar: s.versiones.filter(v => v.f === f && v.t === 'estandar').map(v => ({ version: v.version, n: v.contenido?.reglas?.length ?? 0, vigente: v.vigente })).reverse() };
            return { ok: true, status: 200, json: { servidor: true, vigentes, versiones, puede_editar: admin,
                no_entendidas: [...s.noEntendidas.values()].filter(x => x.f === f).map(({ f: _f, ...x }) => x) } };
        }
        if (!migracion) return { ok: false, status: 503, json: { code: 'MIGRATION_MISSING', error: 'Falta la migración 55 (preguntar_del_frente) en esta base.' } };
        if (camino === '/api/preguntar/frente') {
            if (!admin) return { ok: false, status: 403, json: { code: 'SOLO_ADMIN', error: 'Solo el administrador de la obra cambia el estándar…' } };
            if (cuerpo.accion === 'guardar') return { ok: true, status: 200, json: guardar(f, cuerpo.tipo, cuerpo.contenido) };
            const v = s.versiones.find(x => x.f === f && x.t === cuerpo.tipo && x.version === cuerpo.version);
            if (!v) return { ok: false, status: 404, json: { code: 'NO_EXISTE', error: 'Esa versión no existe en este frente.' } };
            return { ok: true, status: 200, json: guardar(f, cuerpo.tipo, v.contenido) };
        }
        if (cuerpo.accion === 'anotar') {
            const k = `${f}|${cuerpo.clave}`, p = s.noEntendidas.get(k);
            s.noEntendidas.set(k, { f, frase: cuerpo.frase, dudas: [...new Set([...(p?.dudas || []), ...cuerpo.dudas])], veces: (p?.veces || 0) + 1 });
            return { ok: true, status: 200, json: {} };
        }
        if (!admin) return { ok: false, status: 403, json: { code: 'SOLO_ADMIN', error: 'Solo el administrador de la obra quita frases de la lista.' } };
        s.noEntendidas.delete(`${f}|${cuerpo.clave}`);
        return { ok: true, status: 200, json: {} };
    };
    return s;
}

const EST = { version: 1, archivo: 'e.xlsx', reglas: [{ categoria: 'Muros', parametro: 'Comentarios' }] };
const EST2 = { ...EST, reglas: [...EST.reglas, { categoria: 'Puertas', parametro: 'Marca' }] };

// ── Con la migración 55 ─────────────────────────────────────────────────────────────────────────────────────────────
const s = servidor();
let r = await leerDelEquipo(s.pedir, 'CS_SECHURA');
caso('con servidor y sin nada guardado: modo equipo y vacíos', r.modo === 'equipo' && r.datos.estandar === null
    && JSON.stringify(r.datos.sinonimos) === '{}' && JSON.stringify(r.datos.aprendidas) === '{}' && r.datos.noEntendidas.length === 0
    && r.puedeEditar && r.aviso === AVISOS.equipo, JSON.stringify(r));
caso('el frente va en la consulta, codificado', s.peticiones[0].ruta === '/api/preguntar/frente?project=CS_SECHURA');

let g = await guardarEnEquipo(s.pedir, 'CS_SECHURA', 'estandar', EST);
caso('guardar el estándar: versión 1', g.ok && g.version === 1 && !g.sinCambios);
g = await guardarEnEquipo(s.pedir, 'CS_SECHURA', 'estandar', EST);
caso('lo mismo otra vez: sin cambios, no crea versión', g.ok && g.sinCambios && s.versiones.length === 1);
await guardarEnEquipo(s.pedir, 'CS_SECHURA', 'estandar', EST2);
await guardarEnEquipo(s.pedir, 'CS_SECHURA', 'sinonimos', { tuberias: ['Tubos', 'Pipes'] });
r = await leerDelEquipo(s.pedir, 'CS_SECHURA');
caso('se lee lo vigente del servidor', r.datos.estandar.reglas.length === 2 && r.datos.sinonimos.tuberias[0] === 'Tubos');
caso('las versiones del estándar llegan (la 1 no vigente)', r.versiones.estandar.some(v => v.version === 1 && !v.vigente));
caso('otro frente no ve nada', (await leerDelEquipo(s.pedir, 'OTRO')).datos.estandar === null);

g = await restaurarEnEquipo(s.pedir, 'CS_SECHURA', 'estandar', 1);
r = await leerDelEquipo(s.pedir, 'CS_SECHURA');
caso('restaurar la versión 1: queda como versión 3 con lo de la 1', g.ok && g.version === 3 && r.datos.estandar.reglas.length === 1);
caso('restaurar una que no existe: error claro', !(await restaurarEnEquipo(s.pedir, 'CS_SECHURA', 'estandar', 99)).ok);

await guardarEnEquipo(s.pedir, 'CS_SECHURA', 'sinonimos', {});
const ultimoCuerpo = s.peticiones.at(-1).cuerpo;
caso('quitar todos los sinónimos manda contenido null (versión vacía)', ultimoCuerpo.contenido === null && ultimoCuerpo.accion === 'guardar');
const antes = s.peticiones.length;
caso('tipo desconocido: error en el visor, sin petición', await guardarEnEquipo(s.pedir, 'F', 'otro', {}).then(() => false, () => true) && s.peticiones.length === antes);

await anotarEnEquipo(s.pedir, 'CS_SECHURA', '¿Cuántos ENCOFRADOS hay?', ['encofrados']);
await anotarEnEquipo(s.pedir, 'CS_SECHURA', 'cuantos encofrados hay', ['encofrados']);
r = await leerDelEquipo(s.pedir, 'CS_SECHURA');
caso('anotar dos veces la misma frase (normalizada): una fila, veces 2', r.datos.noEntendidas.length === 1 && r.datos.noEntendidas[0].veces === 2,
    JSON.stringify(r.datos.noEntendidas));
await quitarDelEquipo(s.pedir, 'CS_SECHURA', 'Cuántos encofrados hay?');
caso('quitarla por su frase (cualquier escritura)', (await leerDelEquipo(s.pedir, 'CS_SECHURA')).datos.noEntendidas.length === 0);

// ── Sin ser administrador ───────────────────────────────────────────────────────────────────────────────────────────
const lector = servidor({ admin: false });
r = await leerDelEquipo(lector.pedir, 'CS_SECHURA');
caso('sin ser administrador: se lee, solo lectura, y se dice', r.modo === 'equipo' && !r.puedeEditar && r.aviso === AVISOS.soloLectura);
g = await guardarEnEquipo(lector.pedir, 'CS_SECHURA', 'estandar', EST);
caso('…y guardar devuelve el motivo del servidor', !g.ok && g.code === 'SOLO_ADMIN' && /administrador/.test(g.error));
caso('…pero anotar una frase no entendida sí puede', (await anotarEnEquipo(lector.pedir, 'CS_SECHURA', 'x y z', ['x'])).ok);

// ── Sin la migración, backend anterior, vista compartida, sin red ───────────────────────────────────────────────────
r = await leerDelEquipo(servidor({ migracion: false }).pedir, 'CS_SECHURA');
caso('sin la migración: navegador, y lo dice', r.modo === 'navegador' && r.aviso === AVISOS.sinMigracion);
r = await leerDelEquipo(servidor({ existe: false }).pedir, 'CS_SECHURA');
caso('backend anterior (404): navegador, y lo dice', r.modo === 'navegador' && r.aviso === AVISOS.antiguo);
r = await leerDelEquipo(async () => ({ ok: false, status: 403, json: { code: 'NO_DISPONIBLE' } }), 'CS_SECHURA');
caso('vista compartida: navegador, y lo dice', r.modo === 'navegador' && r.aviso === AVISOS.compartida);
r = await leerDelEquipo(async () => { throw new Error('Failed to fetch'); }, 'CS_SECHURA');
caso('sin red: navegador, sin romper', r.modo === 'navegador' && r.aviso === AVISOS.sinRed);
r = await leerDelEquipo(s.pedir, null);
caso('sin frente: navegador y sin petición', r.modo === 'navegador');

// ── Ayudas ──────────────────────────────────────────────────────────────────────────────────────────────────────────
caso('frases quitadas: las que ya no están (sin mayúsculas ni signos)',
    JSON.stringify(frasesQuitadas([{ frase: '¿Cuántas A?' }, { frase: 'b' }], [{ frase: 'B' }])) === '["¿Cuántas A?"]');
caso('pendientes de subir: lo local que el equipo no tiene',
    JSON.stringify(pendientesDeSubir({ estandar: EST, sinonimos: { a: ['W'] }, aprendidas: {} }, { estandar: null, sinonimos: { b: ['X'] }, aprendidas: {} })) === '["estandar"]');
caso('nada que subir si lo local está vacío', pendientesDeSubir({ estandar: null, sinonimos: {}, aprendidas: {} }, { estandar: null, sinonimos: {}, aprendidas: {} }).length === 0);

console.log(`${ok}/${ok + mal}`);
process.exit(mal ? 1 : 0);
