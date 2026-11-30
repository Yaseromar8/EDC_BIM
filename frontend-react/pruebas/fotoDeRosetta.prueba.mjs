// Banco de lib/fotoDeRosetta.js (docs/rendimiento/17, F1.4): la Rosetta copiada y congelada una vez por cambio.
//   node frontend-react/pruebas/fotoDeRosetta.prueba.mjs
// Lo que NO puede pasar nunca: reutilizar una foto cuando el original cambió (aunque sea un solo valor).
import { crearFotoDeRosetta, huellaDeMapaInmutable } from '../src/lib/fotoDeRosetta.js';

let ok = 0, mal = 0;
const caso = (nombre, cond) => { if (cond) ok++; else { mal++; console.error('FALLA:', nombre); } };

const nueva = () => ({ 'urn:A': { e1: 1, e2: 2, e3: 3 }, 'urn:B': { x: 10 } });
const igualA = (copia, original) => JSON.stringify(copia) === JSON.stringify(structuredClone(original));

// 1 · Contenido igual al de structuredClone, congelado, y el original intacto y modificable
{
    const original = nueva();
    const [copia] = crearFotoDeRosetta()([original]);
    caso('mismo contenido que structuredClone', igualA(copia, original));
    caso('la foto y sus mapas están congelados', Object.isFrozen(copia) && Object.isFrozen(copia['urn:A']));
    caso('el original NO se congela', !Object.isFrozen(original) && !Object.isFrozen(original['urn:A']));
    caso('la foto es otra memoria', copia !== original && copia['urn:A'] !== original['urn:A']);
    let lanzo = false;
    try { copia['urn:A'].e1 = 99; } catch { lanzo = true; }
    caso('escribir en la foto falla (módulo ES estricto) y no cambia nada', lanzo && copia['urn:A'].e1 === 1);
    caso('cada mapa de la foto tiene huella', typeof huellaDeMapaInmutable(copia['urn:A']) === 'string');
    caso('un mapa cualquiera no tiene huella', huellaDeMapaInmutable(original['urn:A']) === null && huellaDeMapaInmutable(null) === null);
}

// 2 · Sin cambios: la MISMA foto. Con cualquier cambio: foto nueva
{
    const original = nueva();
    const foto = crearFotoDeRosetta();
    const [a] = foto([original]);
    caso('sin cambios: misma foto', foto([original])[0] === a);
    const cambios = [
        ['un valor distinto', o => { o['urn:A'].e2 = 22; }],
        ['una clave nueva', o => { o['urn:A'].e4 = 4; }],
        ['una clave quitada', o => { delete o['urn:A'].e1; }],
        ['una clave renombrada (misma cuenta)', o => { delete o['urn:A'].e3; o['urn:A'].e9 = 3; }],
        ['un modelo nuevo', o => { o['urn:C'] = { z: 1 }; }],
        ['un modelo quitado', o => { delete o['urn:B']; }],
        ['un modelo cambiado por otro mapa', o => { o['urn:B'] = { x: 11 }; }],
        ['un valor 1 por "1"', o => { o['urn:A'].e1 = '1'; }],
    ];
    let anterior = a;
    for (const [nombre, cambiar] of cambios) {
        cambiar(original);
        const [siguiente] = foto([original]);
        caso(`${nombre}: foto nueva con el contenido nuevo`, siguiente !== anterior && igualA(siguiente, original));
        caso(`${nombre}: después, sin más cambios, se reutiliza`, foto([original])[0] === siguiente);
        anterior = siguiente;
    }
    // Mismo contenido en un mapa NUEVO (el visor reindexa un modelo igual): se reutiliza, porque el contenido es igual.
    original['urn:A'] = { ...original['urn:A'] };
    caso('mapa reemplazado por otro con el mismo contenido: se reutiliza', foto([original])[0] === anterior);
}

// 3 · Varias fuentes y `preparar`: lo que añade preparar no invalida la foto, y cambiar la 2.ª fuente sí
{
    const rosetta = nueva(), sinFragmentos = { 'urn:A': { h1: true } };
    const foto = crearFotoDeRosetta();
    let preparadas = 0;
    const preparar = (r, sf) => { preparadas++; for (const k of Object.keys(sf['urn:A'] || {})) r['urn:A'][k] = 'HOJA'; };
    const [r1] = foto([rosetta, sinFragmentos], preparar);
    caso('preparar se aplica a la copia nueva', r1['urn:A'].h1 === 'HOJA' && preparadas === 1);
    caso('preparar no toca el original', !Object.hasOwn(rosetta['urn:A'], 'h1'));
    caso('lo que añade preparar no invalida: misma foto y preparar no se repite', foto([rosetta, sinFragmentos], preparar)[0] === r1 && preparadas === 1);
    sinFragmentos['urn:A'].h2 = true;
    const [r2] = foto([rosetta, sinFragmentos], preparar);
    caso('cambiar la 2.ª fuente da foto nueva', r2 !== r1 && r2['urn:A'].h2 === 'HOJA' && preparadas === 2);
    caso('la foto preparada queda congelada', Object.isFrozen(r2['urn:A']));
}

// 4 · Huellas: dos fotos distintas nunca comparten huella (un índice nunca se reutiliza con otro contenido)
{
    const foto = crearFotoDeRosetta(), o = nueva();
    const h1 = huellaDeMapaInmutable(foto([o])[0]['urn:A']);
    o['urn:A'].e1 = 7;
    const h2 = huellaDeMapaInmutable(foto([o])[0]['urn:A']);
    const h3 = huellaDeMapaInmutable(crearFotoDeRosetta()([o])[0]['urn:A']);
    caso('huellas distintas para fotos distintas (también entre puentes)', h1 !== h2 && h2 !== h3 && h1 !== h3);
}

// 5 · Vacíos y valores raros
{
    const foto = crearFotoDeRosetta();
    caso('Rosetta vacía', Object.keys(foto([{}])[0]).length === 0 && foto([{}])[0] === foto([{}])[0]);
    const [c] = foto([{ 'urn:N': null }]);
    caso('un modelo sin mapa (null) se copia tal cual', c['urn:N'] === null);
}

// 6 · Escala: comparar es mucho más barato que clonar
{
    const grande = { 'urn:G': Object.fromEntries(Array.from({ length: 150000 }, (_, i) => ['ext-' + i, i + 1])) };
    const foto = crearFotoDeRosetta();
    foto([grande]);
    let t = performance.now();
    for (let i = 0; i < 5; i++) foto([grande]);
    const comparar = (performance.now() - t) / 5;
    t = performance.now();
    for (let i = 0; i < 5; i++) structuredClone(grande);
    const clonar = (performance.now() - t) / 5;
    // Umbral: «más barato que clonar». Al escribir el banco puse «3 veces» a ojo, antes de medir; medido da 2–3 veces
    // con claves cortas (más con las reales: doc 17). Se deja lo que se puede afirmar y se imprime la proporción.
    console.log(`  escala: comprobar ${Math.round(comparar)} ms, clonar ${Math.round(clonar)} ms (${(clonar / comparar).toFixed(1)}×)`);
    caso('150.000 entradas: comprobar sale más barato que clonar', comparar < clonar);
}

// POR MODELO (docs/visor/78): al cambiar un modelo, los demás conservan su copia (misma identidad y huella); el
// contenido de cada foto sigue siendo exactamente el del original; `preparar` solo ve copias nuevas.
{
    const foto = crearFotoDeRosetta();
    const rosetta = { 'urn:A': { e1: 1, e2: 2 }, 'urn:B': { x: 10 }, 'urn:C': { c: 5 } };
    const marcas = { 'urn:A': { e9: true }, 'urn:B': {} };
    const preparadas = [];
    const preparar = (r, m) => {
        for (const urn of Object.keys(m)) {
            if (!r[urn] || Object.isFrozen(r[urn])) continue;
            preparadas.push(urn);
            for (const k of Object.keys(m[urn])) if (m[urn][k] === true && !Object.hasOwn(r[urn], k)) r[urn][k] = 'HOJA';
        }
    };
    const [r1] = foto([rosetta, marcas], preparar);
    caso('primera foto: preparadas A y B', JSON.stringify(preparadas.splice(0)) === '["urn:A","urn:B"]' && r1['urn:A'].e9 === 'HOJA');

    // Descargar C: A y B iguales → se reutilizan (misma copia, misma huella), preparar no los toca.
    delete rosetta['urn:C'];
    const [r2] = foto([rosetta, marcas], preparar);
    caso('quitar C: A y B son la MISMA copia', r2['urn:A'] === r1['urn:A'] && r2['urn:B'] === r1['urn:B']);
    caso('quitar C: misma huella para A', huellaDeMapaInmutable(r2['urn:A']) === huellaDeMapaInmutable(r1['urn:A']));
    caso('quitar C: C ya no está y la foto es nueva', r2 !== r1 && !('urn:C' in r2) && Object.isFrozen(r2));
    caso('quitar C: preparar no tocó nada reutilizado', preparadas.length === 0 && r2['urn:A'].e9 === 'HOJA');

    // Un valor de B cambia en el original (el visor escribe en sitio): B nuevo, A reutilizado.
    rosetta['urn:B'].x = 11;
    const [r3] = foto([rosetta, marcas], preparar);
    caso('cambia B: B es copia nueva con el valor nuevo', r3['urn:B'] !== r2['urn:B'] && r3['urn:B'].x === 11 && Object.isFrozen(r3['urn:B']));
    caso('cambia B: A sigue siendo la misma copia', r3['urn:A'] === r2['urn:A']);
    caso('cambia B: preparar solo vio B', JSON.stringify(preparadas.splice(0)) === '["urn:B"]');

    // Cambian las MARCAS de A (otra fuente) aunque la Rosetta de A no cambie: A se rehace.
    marcas['urn:A'] = { e8: true };
    const [r4] = foto([rosetta, marcas], preparar);
    caso('cambian las marcas de A: A nuevo, con la marca nueva y sin la vieja', r4['urn:A'] !== r3['urn:A'] && r4['urn:A'].e8 === 'HOJA' && !('e9' in r4['urn:A']));
    caso('cambian las marcas de A: B reutilizado', r4['urn:B'] === r3['urn:B']);

    // Añadir un modelo: los demás reutilizados, el nuevo copiado.
    rosetta['urn:D'] = { d: 1 };
    const [r5] = foto([rosetta, marcas], preparar);
    caso('añadir D: D presente y congelado, A y B reutilizados', r5['urn:D'].d === 1 && Object.isFrozen(r5['urn:D']) && r5['urn:A'] === r4['urn:A'] && r5['urn:B'] === r4['urn:B']);

    // Sin cambios: la misma foto entera.
    caso('sin cambios: la misma foto', foto([rosetta, marcas], preparar)[0] === r5);

    // En cada paso, el contenido es exactamente el del original más las marcas (juez: una foto nueva desde cero).
    const juez = crearFotoDeRosetta()([structuredClone(rosetta), structuredClone(marcas)], preparar)[0];
    caso('contenido final = foto desde cero', JSON.stringify(r5) === JSON.stringify(juez));
}

console.log(`${ok}/${ok + mal} ${mal ? 'CON FALLAS' : 'OK'}`);
process.exit(mal ? 1 : 0);
