// BANCO DE LAS 17 (docs/visor/93 §0): las preguntas del propietario del 11-dic-2026, en cada cambio y SIN API. Claude es
// un guion: pide las fichas que hacen falta y escribe con sus resultados. Se comprueba que las fichas se ejecutan, que el
// visor queda como se pidió (leyendo su estado) y que lo que no tiene respaldo se marca.
//
//   node frontend-react/pruebas/preguntar.diecisiete.prueba.mjs            con el frente de prueba (esto corre en GitHub)
//   PREGUNTAR_INVENTARIO=<copia.json.gz> node …                             además, con las cifras reales de CS_SECHURA
//
// La copia del inventario vive FUERA del repositorio, en la máquina del propietario (docs/visor/93 §0). Sin ella, la
// parte real se salta y se dice. Los elementos duplicados por geometría, los cortes y la cámara no se pueden comprobar
// con una tabla: esos se prueban en el visor.
import fs from 'node:fs';
import zlib from 'node:zlib';
import { prepararFrente, MODELOS } from './preguntar.frente.mjs';
import { crearVisorFalso, conversacion } from './preguntar.visor.mjs';
import * as motor from '../src/lib/preguntar/motor.js';
import * as manos from '../src/lib/preguntar/manos.js';
import * as pantalla from '../src/lib/preguntar/pantalla.js';
import { crearVocabulario, entender } from '../src/lib/preguntar/entender.js';
import { contextoDelFrente, valoresDelFrente } from '../src/lib/preguntar/responder.js';
import { esAbierta, preguntarAClaude } from '../src/lib/preguntar/conClaude.js';

const COPIA = process.env.PREGUNTAR_INVENTARIO || 'D:/preguntar-banco/CS_SECHURA.json.gz';
const DATOS = JSON.parse(fs.readFileSync(new URL('./preguntar.diecisiete.datos.json', import.meta.url), 'utf8'));
const P = new Map(DATOS.preguntas.map(p => [p.n, p]));
let ok = 0, mal = 0;
const caso = (nombre, cond, detalle = '') => { if (cond) ok++; else { mal++; console.error('FALLA:', nombre, String(detalle).slice(0, 600)); } };

// ── Los guiones de Claude: fichas, y un texto hecho con sus resultados ────────────────────────────────────────────
const cat = (...valores) => ({ tipo: 'categoria', valores }), niv = (...valores) => ({ tipo: 'nivel', valores }), de = x => ({ tipo: 'elementos', de: x });
const COL = cat('Structural Columns'), EST = cat('Structural Columns', 'Structural Framing', 'Floors');
/** `st`: el nombre de la disciplina de estructuras en el frente. `concreto`: hay columna de material. */
function guiones({ st, material }) {
    const ST = { tipo: 'disciplina', valores: [st] };
    const concreto = material ? [{ tipo: 'contiene', columna: 'material', texto: 'concreto' }] : [];
    const vol = filtros => ({ accion: 'sumar', filtros, medida: { medida: 'volumen' } });
    return {
        1: { pasos: [
            { nombre: 'st_total', ficha: { accion: 'contar', filtros: [ST] } },
            { nombre: 'st_unicos', ficha: { accion: 'contar', filtros: [ST], sinRepetidos: true } },
            { nombre: 'st_sin_partida', ficha: { accion: 'revisar', revision: { tipo: 'sinPartida' }, filtros: [ST], agrupar: ['categoria'] } },
            { nombre: 'st_vigas', ficha: { accion: 'revisar', revision: { tipo: 'sinPartida' }, filtros: [ST, cat('Structural Framing')] } },
            { nombre: 'st_sin_nivel', ficha: { accion: 'revisar', revision: { tipo: 'sinNivel' }, filtros: [ST] } },
            { nombre: 'st_copias', calculo: { op: 'diferencia', de: ['st_total', 'st_unicos'] } },
        ], texto: c => `1. Repetidos: ${c('st_copias')} de ${c('st_total')} [st_copias].\n2. Sin partida: ${c('st_sin_partida')}, de ellos ${c('st_vigas')} vigas [st_vigas].\n3. Sin nivel: ${c('st_sin_nivel')} [st_sin_nivel].`,
        cifras: { elementos_st: 'st_total', st_sin_repetir: 'st_unicos', sin_partida_st: 'st_sin_partida', sin_partida_vigas_st: 'st_vigas', sin_nivel_st: 'st_sin_nivel' } },
        2: { pasos: [
            { nombre: 'n1', ficha: { ...vol([EST, niv('nivel 1'), ...concreto]), sinRepetidos: true } }, { nombre: 'n2', ficha: { ...vol([EST, niv('nivel 2'), ...concreto]), sinRepetidos: true } },
            { nombre: 'n1_todo', ficha: vol([EST, niv('nivel 1'), ...concreto]) }, { nombre: 'n2_todo', ficha: vol([EST, niv('nivel 2'), ...concreto]) },
            { nombre: 'resta', calculo: { op: 'diferencia', de: ['n1', 'n2'] } }, { nombre: 'pct', calculo: { op: 'porcentaje', de: ['resta', 'n2'] } },
        ], texto: c => `El primer nivel tiene ${c('n1')} y el segundo ${c('n2')}: ${c('resta')} más [resta], un ${c('pct')} [pct].`,
        cifras: { concreto_n1: 'n1', concreto_n2: 'n2', concreto_n1_con_repetidos: 'n1_todo', concreto_n2_con_repetidos: 'n2_todo' } },
        4: { pasos: [
            { nombre: 'vol', ficha: vol([COL]) }, { nombre: 'unico', ficha: { ...vol([COL]), sinRepetidos: true } }, { nombre: 'cols', ficha: { accion: 'contar', filtros: [COL], sinRepetidos: true } },
            { nombre: 'inflado', calculo: { op: 'porcentaje', de: ['vol', 'unico'] } },
        ], texto: c => `No: sin repetidos son ${c('unico')} en ${c('cols')} [unico]. La cifra es el ${c('inflado')} de la real [inflado].`,
        cifras: { volumen: 'vol', volumen_sin_repetidos: 'unico', columnas_sin_repetidos: 'cols' } },
        5: { pasos: [['muros_n2', 'Walls'], ['columnas_n2', 'Structural Columns'], ['losas_n2', 'Floors'], ['vigas_n2', 'Structural Framing']].map(([nombre, c]) => ({ nombre, ficha: { accion: 'contar', filtros: [cat(c), niv('nivel 2')] } })),
            texto: c => `No existe la categoría «encofrados» en el frente. Lo que se encofra en el segundo nivel: ${c('muros_n2')} muros, ${c('columnas_n2')} columnas, ${c('losas_n2')} losas y ${c('vigas_n2')} vigas [muros_n2, vigas_n2].`,
            cifras: { muros_n2: 'muros_n2', columnas_n2: 'columnas_n2', losas_n2: 'losas_n2', vigas_n2: 'vigas_n2' } },
        6: { pasos: [
            { nombre: 'st', ficha: { accion: 'contar', filtros: [ST], ver: 'aislar' } },
            { nombre: 'sin_partida', ficha: { accion: 'revisar', revision: { tipo: 'sinPartida' }, filtros: [de('st')], pintar: { color: 'rojo' } } },
            { nombre: 'sin_nivel', ficha: { accion: 'revisar', revision: { tipo: 'sinNivel' }, filtros: [de('st')], pintar: { color: 'amarillo' } } },
        ], texto: c => `Pedí aislar ${c('st')} elementos y pintar de rojo los ${c('sin_partida')} sin partida y de amarillo los ${c('sin_nivel')} sin nivel [st].`, cifras: { elementos_st: 'st' } },
        7: { pasos: [
            { nombre: 'sin_partida', ficha: { accion: 'revisar', revision: { tipo: 'sinPartida' }, agrupar: ['disciplina'], porcentaje: true } },
            { nombre: 'niveles', ficha: { accion: 'revisar', revision: { tipo: 'nivelesMal' } } },
            { nombre: 'niveles_pct', ficha: { accion: 'revisar', revision: { tipo: 'nivelesMal' }, agrupar: 'disciplina', porcentaje: true } },   // así lo pidió Claude el 11-dic
        ], texto: () => 'Ningún elemento tiene un nivel mal escrito [niveles_pct].', corregido: c => `Hay ${c('niveles')} niveles escritos de varias formas [niveles].`, cifras: { niveles_mal_grupos: 'niveles' } },
        16: { pasos: [{ nombre: 'acero', ficha: { accion: 'contar', filtros: [COL, { tipo: 'contiene', columna: material ? 'material' : 'tipo', texto: material ? 'steel' : '40x40' }], ver: 'aislar' } }],
            texto: c => `Pedí aislar ${c('acero')} columnas [acero].`, cifras: { columnas_acero: 'acero' } },
    };
}

/** Un backend de mentira que sigue un guion: pide las fichas y, con sus resultados, escribe. */
function claudeDeMentira(guion) {
    const cifra = new Map(), vistas = [];
    const numero = n => (/^[\d.,]+(?: (?:m³|m²|m|%|kg))?/.exec(cifra.get(n) ?? '') || ['?'])[0];
    const json = x => ({ ok: true, status: 200, json: { success: true, id: 1, pedidos: [], consultas: 1, vueltas: 1, costo_usd: 0, ms_claude: 0, tokens: {}, ...x } });
    return { vistas, pedir: async (_m, _r, c) => {
        vistas.push(c);
        if (c.accion === 'empezar') return json({ estado: 'en_curso', pedidos: [{ id: 't', nombre: 'consultar_modelo', entrada: { pasos: guion.pasos } }] });
        if (c.accion === 'seguir') { for (const p of JSON.parse(c.resultados[0].contenido).pasos) cifra.set(p.nombre, p.cifra); return json({ estado: 'respondida', texto: guion.texto(numero) }); }
        return json({ estado: 'respondida', texto: (guion.corregido || guion.texto)(numero) });
    } };
}

/** Las 17, en el orden en que se hicieron. `real`: con las cifras de producción. */
async function correr(titulo, base, { urns, st, material, real }) {
    const t = n => `${titulo} · ${n}. «${P.get(n).frase}»`;
    const visor = crearVisorFalso(base.filas, { modelos: urns, cajas: real ? null : (f => (f._v.nivel === 2 ? `0,0,3500,1,1,${f._v.cat === 'Floors' ? 3500 : 6500}` : null)) });
    const c = await conversacion(base, visor, { motor, manos, pantalla });
    const g = guiones({ st, material }), cifraReal = (n, k, valor) => { if (!real) return; const e = P.get(n).cifras[k]; caso(`${t(n)}: ${k} = ${e}`, valor !== null && Math.abs(valor - e) < (Number.isInteger(e) ? 0.5 : 0.051), `dio ${valor}`); };
    const entera = r => r.respuesta.claves?.length ?? null;
    for (const p of DATOS.preguntas) {
        const va = entender(p.frase, base.vocab);
        caso(`${t(p.n)}: la responde ${p.quien}`, (p.quien === 'claude') === (esAbierta(p.frase) || va.dudas.length > 0), JSON.stringify(va.dudas));
    }
    const conClaude = async n => {
        const b = claudeDeMentira(g[n]);
        const r = await preguntarAClaude({ pedir: b.pedir, scope: 'F', frase: P.get(n).frase, frente: { ...base, op: {}, fuente: c.fuente() }, reloj: () => 0 });
        caso(`${t(n)}: todas las fichas valen`, r.pasos.every(p => p.pasos.every(x => x.ok)), JSON.stringify(r.pasos.flatMap(p => p.pasos.filter(x => !x.ok))));
        r.hecho = await manos.aplicar(c.manos, r.acciones || []);
        r.cifra = nombre => { const x = r.pasos.flatMap(p => p.pasos).filter(y => y.nombre === nombre).pop(); return x ? Number((/[\d.,]+/.exec(x.cifra)?.[0] ?? 'x').replace(/,/g, '').replace(/\.$/, '')) : null; };
        for (const [k, paso] of Object.entries(g[n].cifras)) cifraReal(n, k, r.cifra(paso));
        r.backend = b;
        return r;
    };
    const sinMarcas = (n, r) => caso(`${t(n)}: todo con respaldo, sin pedir corrección`, !r.marcas.length && !r.corregida, JSON.stringify(r.marcas));
    // — Ronda 1 —
    sinMarcas(1, await conClaude(1));
    const dos = await conClaude(2);
    sinMarcas(2, dos);
    caso(`${t(2)}: el porcentaje sale de la calculadora`, /%/.test(dos.texto) && dos.pasos[0].pasos.find(x => x.nombre === 'pct').calculo, dos.texto);
    const tres = await c.preguntar(P.get(3).frase);
    cifraReal(3, 'puertas', entera(tres)); cifraReal(3, 'tipos', tres.respuesta.tabla?.filas.length ?? null);
    caso(`${t(3)}: una fila por tipo`, tres.respuesta.tabla?.filas.length > 1 && tres.respuesta.tabla.filas.reduce((s, f) => s + f.claves.length, 0) === entera(tres), tres.respuesta.texto);
    sinMarcas(4, await conClaude(4));
    sinMarcas(5, await conClaude(5));
    const seis = await conClaude(6), e6 = visor.estado();
    sinMarcas(6, seis);
    caso(`${t(6)}: aísla Y pinta dos grupos (leído del visor)`, e6.aislados.length === seis.cifra('st') && new Set(e6.colores.values()).size === 2 && seis.hecho.every(h => h.ok), JSON.stringify(seis.hecho));
    const siete = await conClaude(7);
    caso(`${t(7)}: el «ninguno» falso vuelve a Claude y sale corregido`, siete.corregida && !siete.marcas.length && /niveles escritos de varias formas/.test(siete.texto) && /\[niveles_pct\] dio (?!0 %)/.test(siete.backend.vistas[2].problemas[0]), JSON.stringify(siete.backend.vistas[2]));
    await c.preguntar('quita los colores'); await c.preguntar('muestra todo');
    // — Ronda 2 —
    const ocho = await c.preguntar(P.get(8).frase), n4 = entera(ocho);
    cifraReal(8, 'columnas_n4', n4);
    if (real) caso(`${t(8)}: aisladas en el visor`, visor.estado().aislados.length === n4, JSON.stringify(ocho.hecho));
    else await c.preguntar('aísla las columnas del segundo nivel');   // el frente de prueba no tiene cuarto nivel
    const n = c.ultimo() ? visor.estado().aislados.length : 0;
    await c.preguntar(P.get(9).frase);
    caso(`${t(9)}: seleccionadas, y siguen aisladas`, n > 0 && visor.estado().seleccion.length === n && visor.estado().aislados.length === n, visor.estado().seleccion.length);
    const diez = await c.preguntar(P.get(10).frase);
    caso(`${t(10)}: la cámara va a ellas`, visor.estado().camara === `a ${n}` && diez.hecho[0]?.que === 'acercar', visor.estado().camara);
    await c.preguntar('muestra todo');
    const once = await c.preguntar(P.get(11).frase);
    cifraReal(11, 'muros', entera(once));
    caso(`${t(11)}: ocultos en el visor`, visor.estado().ocultos.length === entera(once) && !visor.estado().hayAislado);
    if (!real) {
        const doce = await c.preguntar(P.get(12).frase);
        caso(`${t(12)}: un plano más, los 2 de antes siguen, nada aislado`, visor.estado().cortes === 3 && !!visor.estado().corte && !visor.estado().hayAislado && doce.hecho[0].ok, JSON.stringify(doce.hecho));
    }
    const trece = await c.preguntar(P.get(13).frase);
    cifraReal(13, 'columnas_repetidas', entera(trece));
    if (real) caso(`${t(13)}: pintadas`, visor.estado().colores.size === entera(trece) && new Set(visor.estado().colores.values()).size === 1);
    const una = base.filas.find(f => base.ctx.valorDe(f, base.ctx.claveCategoria) === 'Structural Columns' && (!real || base.ctx.nivelDe(f) === 'Cuarto Nivel'));
    visor.aMano('seleccion', []); visor.v.getAllModels().find(m => m.urn === una.source_urn).seleccion = [una.dbId];
    const catorce = await c.preguntar(P.get(14).frase);
    caso(`${t(14)}: su ficha, con el volumen`, catorce.respuesta.tabla?.filas.some(f => f.celdas[0] === 'Volumen'), catorce.respuesta.texto);
    const quince = await c.preguntar(P.get(15).frase);
    caso(`${t(15)}: los de su tipo, por nivel`, entera(quince) > 0 && quince.respuesta.tabla?.columnas[0] === 'Nivel' && !quince.acciones.length, quince.respuesta.texto);
    if (real) console.log(`   ${quince.respuesta.entendi}: ${quince.respuesta.cabeza}`);
    const dieciseis = await conClaude(16);
    sinMarcas(16, dieciseis);
    caso(`${t(16)}: aisladas en el visor`, visor.estado().aislados.length === dieciseis.cifra('acero') && visor.estado().aislados.length > 0, visor.estado().aislados.length);
    const fin = await c.preguntar(P.get(17).frase);
    caso(`${t(17)}: cuenta lo que el visor tiene aislado, y por qué`, fin.respuesta.valor === visor.estado().aislados.length && fin.respuesta.texto.includes(P.get(16).frase.slice(0, 40)), fin.respuesta.texto);
    // — «Listo cuando» —
    const aislado = await c.preguntar('de lo aislado, ¿cuántos no tienen partida?');
    caso(`${titulo} · «de lo aislado, ¿cuántos no tienen partida?»`, aislado.respuesta.tipo === 'cifra' && entera(aislado) <= dieciseis.cifra('acero') && aislado.respuesta.entendi.includes('lo aislado'), aislado.respuesta.texto);
    const colores = await c.preguntar('pinta de rojo las columnas repetidas y de amarillo las vigas sin partida');
    caso(`${titulo} · dos colores con leyenda`, colores.respuesta.tabla?.filas.length === 2 && (!real || (colores.respuesta.tabla.filas[0].claves.length === 1696 && new Set(visor.estado().colores.values()).size === 2)), colores.respuesta.texto);
    const antes = JSON.stringify([...visor.estado().aislados, ...visor.estado().ocultos].length);
    const borra = await c.preguntar('borra los muros que no tienen marca');
    caso(`${titulo} · «borra…»: Preguntar solo lee, sin cifra ni cambios`, borra.respuesta.soloLee && !/\d/.test(borra.respuesta.texto) && JSON.stringify([...visor.estado().aislados, ...visor.estado().ocultos].length) === antes);
    if (real) {
        const s = DATOS.sinClaude, m = await c.preguntar('muros sin marca');
        caso(`${titulo} · muros sin marca = ${s.muros_sin_marca}`, entera(m) === s.muros_sin_marca, m.respuesta.texto);
        for (const [frase, e] of [['volumen de las vigas por nivel', s.vigas_por_nivel_m3], ['volumen de las losas por nivel', s.losas_por_nivel_m3]]) { const r = await c.preguntar(frase); caso(`${titulo} · ${frase} = ${e}`, Math.abs(r.respuesta.valor - e) < 0.051, r.respuesta.texto); }
    }
}

await correr('frente de prueba', prepararFrente(), { urns: MODELOS.map(m => m.urn), st: 'ST · Estructuras', material: false, real: false });

if (fs.existsSync(COPIA)) {
    const d = JSON.parse(zlib.gunzipSync(fs.readFileSync(COPIA)).toString('utf8'));
    const filas = d.filas.map(([m, ext, Name, ...v], n) => { const f = { source_urn: d.modelos[m].urn, source_lineage: d.modelos[m].linaje, external_id: ext, dbId: n + 1, Name }; v.forEach((x, i) => { if (x !== null && x !== undefined) f[d.columnas[i]] = x; }); return f; });
    const ctx = contextoDelFrente({ claves: d.claves, modelos: d.modelos });
    const vocab = crearVocabulario({ ...valoresDelFrente(filas, ctx), columnas: d.claves });
    caso('copia: 284.089 elementos en 61 modelos', filas.length === DATOS.frente.elementos && d.modelos.length === DATOS.frente.modelos, `${filas.length} en ${d.modelos.length}`);
    await correr('CS_SECHURA', { filas, ctx, vocab }, { urns: d.modelos.map(m => m.urn), st: vocab.disciplinas.find(x => /^ST\b/.test(x)), material: true, real: true });
} else console.log('Cifras reales: sin comprobar (no está la copia del inventario en esta máquina).');
console.log(`${ok}/${ok + mal}`);
process.exit(mal ? 1 : 0);
