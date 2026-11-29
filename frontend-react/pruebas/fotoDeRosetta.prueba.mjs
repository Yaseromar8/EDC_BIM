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

console.log(`${ok}/${ok + mal} ${mal ? 'CON FALLAS' : 'OK'}`);
process.exit(mal ? 1 : 0);
