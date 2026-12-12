// Cómo se enseña lo que escribe Claude: sin «**» ni «|», con las marcas en su sitio y los números con un solo formato.
//   node frontend-react/pruebas/preguntar.formato.prueba.mjs
import { bloquesDe, numeroDeCita, numerosIguales } from '../src/lib/preguntar/formato.js';

let ok = 0, mal = 0;
const caso = (nombre, cond, detalle = '') => { if (cond) ok++; else { mal++; console.error('FALLA:', nombre, String(detalle).slice(0, 500)); } };
const plano = l => l.map(t => (t.cita ? `{${t.cita}}` : t.marca ? `<${t.texto}>` : t.fuerte ? `*${t.texto}*` : t.texto)).join('');
const b = (t, marcas, citas = ['st', 'n1', 'n2']) => bloquesDe(t, marcas, new Set(citas));

// Respuestas de Claude del 11-dic en CS_SECHURA, recortadas.
{
    const l = b('En **ST · Estructuras** (62,883 elementos [st]) hay cuatro problemas:\n\n1. **Repetidos (lo más grave):** 2,735 [n1].\n2. **Sin nivel:** 7,293 [n1] [n2].\n   Aun así, pesa menos.\n\n**Lo que está bien:** los niveles.');
    caso('párrafo, lista y párrafo', l.map(x => x.tipo).join() === 'parrafo,lista,parrafo', JSON.stringify(l));
    caso('la negrita y la cita, sin «**» ni corchetes', plano(l[0].trozos) === 'En *ST · Estructuras* (62,883 elementos{st}) hay cuatro problemas:', plano(l[0].trozos));
    caso('la lista numerada, con su número', l[1].items.map(x => x.numero).join() === '1,2');
    caso('dos citas seguidas son una', plano(l[1].items[1].trozos).startsWith('*Sin nivel:* 7,293{n1,n2}.'), plano(l[1].items[1].trozos));
    caso('el renglón que sigue es del mismo punto', /\nAun así, pesa menos\.$/.test(plano(l[1].items[1].trozos)), plano(l[1].items[1].trozos));
}
{
    const [t, p] = b('| | Primer Nivel | Segundo Nivel |\n|---|---:|---|\n| Columnas | 1,288.7 m³ | 333.75 m³ |\n| **Total** | 5,870.5 m³ | <0.1 % |\n\nFin.');
    caso('la tabla, con cabecera y filas', t.tipo === 'tabla' && t.columnas.length === 3 && t.filas.length === 2 && p.tipo === 'parrafo', JSON.stringify(t));
    caso('...las columnas de cifras, a la derecha', t.numericas.join() === 'false,true,true', t.numericas);
    caso('...y la negrita dentro', plano(t.filas[1][0]) === '*Total*');
    caso('una barra suelta no es una tabla', b('a | b')[0].tipo === 'parrafo');
}
{
    const l = b('- 🔴 **Rojo, 5,470 elementos:** repetidos [st].\n  - Entre dos modelos, 1,184 vigas.\n- Otro `Nombre de tipo`');
    caso('viñetas con un nivel dentro', l.length === 1 && l[0].items.map(x => x.nivel).join() === '0,1,0', JSON.stringify(l));
    caso('viñetas y luego números: dos listas', b('- a\n- b\n\n1. c\n2. d').length === 2);
    caso('sin emojis', plano(l[0].items[0].trozos) === '*Rojo, 5,470 elementos:* repetidos{st}.', plano(l[0].items[0].trozos));
    caso('código', l[0].items[2].trozos.some(t => t.codigo && t.texto === 'Nombre de tipo'));
    caso('un corchete que no es un paso se queda', plano(b('Muro básico [12293777] y [otro_paso]')[0].trozos) === 'Muro básico [12293777] y [otro_paso]');
    caso('título y raya', b('## Resumen\n---\nHola').map(x => x.tipo).join() === 'titulo,parrafo');
    caso('«m²», «°» y «→» no son emojis', plano(b('3 m² a 45° → sí ©')[0].trozos) === '3 m² a 45° → sí ©', plano(b('3 m² a 45° → sí ©')[0].trozos));
}
{
    const t = 'Hay **40 muros** y 35 puertas.', i = t.indexOf('40');
    const l = b(t, [{ inicio: i, fin: i + 2, motivo: 'x' }])[0].trozos;
    caso('lo «sin respaldo» queda marcado dentro de la negrita', plano(l) === 'Hay <40>* muros* y 35 puertas.' && l.find(x => x.marca).fuerte && l.find(x => x.marca).cierra, plano(l));
    const largo = 'No hay **ninguno** aquí', m = b(largo, [{ inicio: 0, fin: largo.length, motivo: 'x' }])[0].trozos;
    caso('una marca partida se cierra una sola vez', m.filter(x => x.cierra).length === 1 && m.every(x => x.marca), JSON.stringify(m));
}
caso('miles y decimales al formato del visor', numerosIguales('De 4.233,6 m³, 2.945,2 [p]; el 43,7 % y 10.342 más', [4233.6, 10342]) === 'De 4,233.6 m³, 2,945.2 [p]; el 43.7 % y 10,342 más', numerosIguales('De 4.233,6 m³, 2.945,2 [p]; el 43,7 % y 10.342 más', [4233.6, 10342]));
caso('lo que ya está bien no cambia', numerosIguales('62,883 elementos, 307.5 % y 333.75 m³', [62883]) === '62,883 elementos, 307.5 % y 333.75 m³');
caso('«1.234» sin saber cuál es: se deja', numerosIguales('son 1.234', []) === 'son 1.234');
caso('un año o un id, tampoco', numerosIguales('En 2025, el elemento 12293777', [2025, 12293777]) === 'En 2025, el elemento 12293777');
caso('los nombres no se tocan', numerosIguales('ST-101010, «Nivel 1,5», C1, F\'C=280, 1.º', []) === 'ST-101010, «Nivel 1,5», C1, F\'C=280, 1.º');
caso('las citas, numeradas por orden', [...numeroDeCita('[n2] y [n1, n2] y [nada]', [{ pasos: [{ nombre: 'n1', ok: true }, { nombre: 'n2', ok: true }] }])].join('|') === 'n2,1|n1,2');
console.log(`${ok}/${ok + mal}`);
process.exit(mal ? 1 : 0);
