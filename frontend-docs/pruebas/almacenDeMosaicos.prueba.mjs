// Banco del ALMACEN DE MOSAICOS: las laminas de al lado, traidas antes del clic (docs/archivos/35).
//
// Lo que fija:
//  · lo adelantado se usa al abrir: ni otra pregunta al servidor ni otra fuente;
//  · se baja la hoja entera (nivel 0) y nada mas;
//  · si esta caducado o alguna tesela fallo, se abre con una fuente nueva;
//  · abrir mientras se esta adelantando comparte la misma pregunta;
//  · una lamina sin mosaico no se queda guardada, y no se insiste por ella;
//  · solo el lector adelanta, y solo las dos pegadas: cada peticion deja constancia de acceso.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { crearAlmacen, VIDA_MS } from '../src/utils/almacenDeMosaicos.js';
import { crearFuente } from '../src/utils/fuenteDeMosaico.js';

let pass = 0, fail = 0;
async function test(name, fn) {
    try { await fn(); pass++; console.log(JSON.stringify({ name, status: 'PASS' })); }
    catch (e) { fail++; console.log(JSON.stringify({ name, status: 'FAIL', error: e.stack })); }
}
const src = join(dirname(fileURLToPath(import.meta.url)), '..', 'src');
const siempre = () => true;
const MAN = { tesela: 512, hoja_mm: [841, 594], preparados: [0, 1], niveles: [{ columnas: 3, filas: 3 }, { columnas: 6, filas: 5 }] };

function banco({ manifiesto = MAN, pendiente = false, tope } = {}) {
    const preguntas = [], imagenes = [];
    let reloj = 0;
    const preguntar = async (cuerpo) => {
        preguntas.push(cuerpo);
        await new Promise(r => setTimeout(r, 5));
        const urls = {};
        if (manifiesto) manifiesto.niveles.forEach((n, z) => {
            for (let y = 0; y < n.filas; y++) for (let x = 0; x < n.columnas; x++) urls[`${z}/${x}_${y}`] = `u:${cuerpo.node_id}:${z}/${x}_${y}`;
        });
        return { success: true, manifiesto, urls, pendiente };
    };
    const almacen = crearAlmacen({
        crear: (n, v) => crearFuente({ node_id: n || null, version_id: v || null }, preguntar, { esperaSiSePrepara: 5 }),
        cargarImagen: (u) => imagenes.push(u), ahora: () => reloj, ...(tope ? { tope } : {}),
    });
    return { almacen, preguntas, imagenes, pasar: (ms) => { reloj += ms; } };
}

await test('lo adelantado se usa al abrir, sin volver a preguntar', async () => {
    const b = banco();
    assert.equal(await b.almacen.adelantar('n1'), 9);
    assert.ok(b.imagenes.every(u => u.startsWith('u:n1:0/')), 'solo la hoja entera');
    const f = b.almacen.dar('n1', null);
    assert.equal(await f.manifiesto(siempre), MAN);
    assert.equal(f.url(0, 2, 2), 'u:n1:0/2_2', 'la misma direccion: el navegador ya la tiene');
    assert.equal(b.preguntas.length, 1);
    assert.equal(await b.almacen.adelantar('n1'), 0, 'dos veces no se adelanta');
    assert.equal(b.preguntas.length, 1);
});

await test('abrir mientras se adelanta comparte la pregunta', async () => {
    const b = banco();
    const adelanto = b.almacen.adelantar('n1');
    assert.equal(await b.almacen.dar('n1', null).manifiesto(siempre), MAN);
    await adelanto;
    assert.equal(b.preguntas.length, 1);
});

await test('caducada, o con una tesela fallida, se abre con una fuente nueva', async () => {
    const b = banco();
    await b.almacen.adelantar('n1');
    const f = b.almacen.dar('n1', null);
    f.fallo(0, 0, 0);
    assert.notEqual(b.almacen.dar('n1', null), f);
    await b.almacen.adelantar('n2');
    const g = b.almacen.dar('n2', null);
    b.pasar(VIDA_MS + 1);
    assert.notEqual(b.almacen.dar('n2', null), g);
});

await test('una version concreta no recibe la hoja de la vigente', async () => {
    const b = banco();
    await b.almacen.adelantar('n1');
    const f = b.almacen.dar('n1', 'v-anterior');
    await f.manifiesto(siempre);
    assert.equal(b.preguntas.length, 2);
    assert.equal(b.preguntas[1].version_id, 'v-anterior');
});

await test('sin mosaico no se guarda, y si se esta preparando no se insiste', async () => {
    const b = banco({ manifiesto: null, pendiente: true });
    assert.equal(await b.almacen.adelantar('n1'), 0);
    assert.equal(b.preguntas.length, 1);
    assert.equal(b.imagenes.length, 0);
});

await test('tiene tope: se va la mas antigua', async () => {
    const b = banco({ tope: 2 });
    for (const n of ['a', 'b', 'c']) await b.almacen.adelantar(n);
    await b.almacen.dar('c', null).manifiesto(siempre);
    assert.equal(b.preguntas.length, 3);
    await b.almacen.dar('a', null).manifiesto(siempre);
    assert.equal(b.preguntas.length, 4);
});

await test('solo el lector adelanta, y solo las dos pegadas', () => {
    const usan = [];
    const mirar = (dir) => readdirSync(dir, { withFileTypes: true }).forEach(e => {
        const p = join(dir, e.name);
        if (e.isDirectory()) return mirar(p);
        if (/\.jsx?$/.test(e.name) && /adelantarMosaico\(/.test(readFileSync(p, 'utf8'))) usan.push(e.name);
    });
    mirar(src);
    assert.deepEqual(usan.sort(), ['PDFViewer.jsx', 'mosaicoRemoto.js']);
    assert.equal(readFileSync(join(src, 'components/PDFViewer.jsx'), 'utf8').match(/adelantarMosaico\(/g).length, 2);
});

console.log(JSON.stringify({ banco: 'almacenDeMosaicos', pass, fail }));
if (fail) process.exit(1);
