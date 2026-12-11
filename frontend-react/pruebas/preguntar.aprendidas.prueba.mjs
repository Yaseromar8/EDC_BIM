// Banco de lo que se guarda POR FRENTE en Preguntar (docs/visor/91, Parte 3): frases no entendidas, frases aprendidas
// («frase → ficha») y el almacén. Una frase aprendida tiene que responder EXACTAMENTE lo mismo que la frase con la que
// se enseñó, y dejar de valer (con su motivo) en un frente donde su ficha ya no se puede armar.
//   node frontend-react/pruebas/preguntar.aprendidas.prueba.mjs
import { prepararFrente } from './preguntar.frente.mjs';
import { entender } from '../src/lib/preguntar/entender.js';
import { responder } from '../src/lib/preguntar/responder.js';
import { fichaDeIntento, validarFicha } from '../src/lib/preguntar/ficha.js';
import { leer, guardar, claveDelAlmacen, anotarNoEntendida, quitarNoEntendida, aprendidaDe, aprender, olvidar, cambiarFrase }
    from '../src/lib/preguntar/almacenDelFrente.js';

let ok = 0, mal = 0;
const caso = (nombre, cond, detalle = '') => { if (cond) ok++; else { mal++; console.error('FALLA:', nombre, detalle); } };

// Un localStorage de mentira.
const memoria = () => { const m = new Map(); return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k), m }; };
const alm = memoria();
caso('vacíos por tipo', JSON.stringify(leer('sinonimos', 'F', alm)) === '{}' && leer('estandar', 'F', alm) === null
    && Array.isArray(leer('noEntendidas', 'F', alm)) && JSON.stringify(leer('aprendidas', 'F', alm)) === '{}');
caso('la clave de los sinónimos es la de siempre (lo guardado antes sigue valiendo)', claveDelAlmacen('sinonimos', 'F1') === 'alephia.preguntar.sinonimos.F1');
guardar('sinonimos', 'F1', { placas: ['Walls'] }, alm);
caso('por frente: F1 no ve lo de F2', leer('sinonimos', 'F1', alm).placas[0] === 'Walls' && JSON.stringify(leer('sinonimos', 'F2', alm)) === '{}');
guardar('estandar', 'F1', null, alm);
caso('guardar null borra', !alm.m.has(claveDelAlmacen('estandar', 'F1')));
alm.setItem(claveDelAlmacen('aprendidas', 'F1'), '{roto');
caso('algo roto en el navegador: vacío, no un error', JSON.stringify(leer('aprendidas', 'F1', alm)) === '{}');
caso('tipo desconocido: error', (() => { try { leer('otro', 'F', alm); return false; } catch { return true; } })());

let lista = [];
lista = anotarNoEntendida(lista, '¿Cuántas zapatas hay?', ['zapatas'], new Date('2026-12-10T10:00:00Z'));
lista = anotarNoEntendida(lista, 'cuantas ZAPATAS hay', ['zapatas'], new Date('2026-12-10T11:00:00Z'));
lista = anotarNoEntendida(lista, 'metrado de buzones', ['metrado', 'buzones']);
caso('no entendidas: una por frase, con las veces', lista.length === 2 && lista.find(x => /zapatas/i.test(x.frase)).veces === 2
    && lista[0].frase === 'metrado de buzones');
caso('...se quita sin mayúsculas ni signos', quitarNoEntendida(lista, 'CUANTAS zapatas hay').length === 1);
caso('...tope de 200', Array.from({ length: 250 }, (_, i) => `frase ${i}`).reduce((l, f) => anotarNoEntendida(l, f), []).length === 200);

// ── Enseñar y responder con lo aprendido ──────────────────────────────────────────────────────────────────────────
const { filas, ctx, vocab } = prepararFrente();
const original = 'cuántos encofrados hay en el segundo nivel';
caso('la frase original no se entiende', entender(original, vocab).dudas.length > 0);
const como = 'cuantas losas hay en el nivel 2';
const iComo = entender(como, vocab);
const ficha = fichaDeIntento(iComo);
let ap = aprender({}, original, ficha, { entendi: 'Contar · Floors · nivel 2', como });
const a = aprendidaDe(ap, '¿CUÁNTOS encofrados hay en el segundo nivel?');
caso('aprendida: se encuentra sin mayúsculas, tildes ni signos', a?.como === como);
const va = validarFicha(a.ficha, { ctx, vocab });
const r1 = responder(iComo, filas, ctx, {}), r2 = responder({ ...va.intento, frase: original }, filas, ctx, {});
caso('...responde EXACTAMENTE lo mismo que la frase con la que se enseñó', va.ok && r1.cabeza === r2.cabeza && r1.claves.join() === r2.claves.join(), `${r1.cabeza} / ${r2.cabeza}`);
ap = cambiarFrase(ap, original, 'encofrados del 2do nivel');
caso('cambiar la frase: la nueva responde, la vieja ya no', !!aprendidaDe(ap, 'encofrados del 2do nivel') && !aprendidaDe(ap, original)
    && aprendidaDe(ap, 'encofrados del 2do nivel').ficha === ficha);
ap = olvidar(ap, 'Encofrados del 2do nivel');
caso('olvidar', Object.keys(ap).length === 0);
caso('sin ficha no se aprende', Object.keys(aprender({}, 'x', null)).length === 0);

// En otro frente sin losas, la ficha ya no se arma: se dice por qué (y el panel entiende la frase de nuevo).
const otro = prepararFrente({ n: 40 });
const sinLosas = otro.filas.filter(f => f._v.cat !== 'Floors');
const { valoresDelFrente } = await import('../src/lib/preguntar/responder.js');
const { crearVocabulario } = await import('../src/lib/preguntar/entender.js');
const vocabSinLosas = crearVocabulario({ ...valoresDelFrente(sinLosas, otro.ctx), columnas: otro.ctx.claves });
const vb = validarFicha(ficha, { ctx: otro.ctx, vocab: vocabSinLosas });
caso('en un frente sin esa categoría: no vale, con su motivo', !vb.ok && vb.motivos.some(m => /Floors/.test(m)), JSON.stringify(vb.motivos));

console.log(`${ok}/${ok + mal}`);
process.exit(mal ? 1 : 0);
