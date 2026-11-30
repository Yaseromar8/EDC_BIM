// Perfil por modelo (docs/visor/78): sumar los perfiles recordados de cada modelo da EXACTAMENTE el perfil de todas
// las filas juntas. Juez: perfilarCampos(filas) sin tramos (el cálculo de siempre).
//   node frontend-react/pruebas/planillaPerfil.porModelo.prueba.mjs
import { perfilarCampos, deducirRoles, olvidarPerfilesDeTramos, clavesVistas } from '../src/lib/planillaPerfil.js';
import { aplicarDerivados } from '../src/lib/camposDerivados.js';

let ok = 0, mal = 0;
const caso = (n, c, extra = '') => { if (c) ok++; else { mal++; console.error('FALLA:', n, extra); } };
const igual = (a, b) => JSON.stringify(a, (k, v) => (v instanceof Set ? [...v] : v)) === JSON.stringify(b, (k, v) => (v instanceof Set ? [...v] : v));

// Tres modelos con: parámetros solo en uno; «X» suelto en A cuyo gemelo «Datos::X» solo está en C (se salta en
// total aunque A solo no lo sabría); textos, códigos, unidades, relleno y vacíos; y una columna con más de 20.000
// valores distintos repartidos entre modelos (el tope).
function modelo(linaje, n, desde, extra) {
    const filas = [];
    for (let i = 0; i < n; i++) {
        const j = desde + i;
        const f = { dbId: String(j), source_lineage: linaje, model_urn: 'u', 'Datos::Codigo': `0${1 + (j % 7)}.0${j % 4}.01`,
            'Datos::Descripcion': `Partida de prueba número ${j % 7} del frente`, 'Datos::Unidad': ['m', 'm³', 'kg', 'und'][j % 4],
            'Datos::Unico': `valor-${j}`, 'Datos::Vacio': j % 3 ? '' : 'NA', Codigo: `0${1 + (j % 7)}.0${j % 4}.01` };
        extra(f, j);
        filas.push(f);
    }
    return filas;
}
const A = modelo('LA', 9000, 0, (f, j) => { f.X = `suelto ${j % 5}`; f['Solo A::Nota'] = j % 2 ? 'texto largo de una nota de A' : ''; });
const B = modelo('LB', 8000, 9000, (f, j) => { f['Datos::Fecha'] = `0${1 + (j % 9)}/03/2026`; f['Datos::Numero'] = j * 0.5; });
const C = modelo('LC', 7000, 17000, (f, j) => { f['Datos::X'] = `agrupado ${j % 3}`; f.X = `agrupado ${j % 3}`; f['Datos::Unico'] = `c-${j}`; });
const filas = [...A, ...B, ...C];
const tramos = [
    { clave: 'LA|h1', linaje: 'LA', desde: 0, hasta: A.length },
    { clave: 'LB|h1', linaje: 'LB', desde: A.length, hasta: A.length + B.length },
    { clave: 'LC|h1', linaje: 'LC', desde: A.length + B.length, hasta: filas.length },
];

const juez = perfilarCampos(filas);
olvidarPerfilesDeTramos();
const porModelo = perfilarCampos(filas, null, { tramos });
caso('mismo perfil que todas las filas juntas (primera vez)', igual(juez, porModelo));
caso('«X» suelto se salta porque «Datos::X» está en otro modelo', !juez.some(p => p.clave === 'X') && !porModelo.some(p => p.clave === 'X'));
const unico = porModelo.find(p => p.clave === 'Datos::Unico');
caso('el tope de distintos se respeta (20.000) y cruza modelos', unico && unico.distintos === 20000 && juez.find(p => p.clave === 'Datos::Unico').distintos === 20000);
caso('mismo orden de parámetros', igual(juez.map(p => p.clave), porModelo.map(p => p.clave)));

const otraVez = perfilarCampos(filas, null, { tramos });
caso('mismo perfil con lo recordado', igual(juez, otraVez));

// Lo recordado se usa de verdad: con la misma clave de tramo, filas cambiadas NO se vuelven a perfilar.
const cambiadas = filas.map(f => ({ ...f, 'Datos::Codigo': 'cambiado' }));
const recordado = perfilarCampos(cambiadas, null, { tramos });
caso('misma clave de tramo: se usa lo recordado', igual(juez, recordado));

// Descargar un modelo (solo A y C): igual que perfilar A y C juntas.
const AC = [...A, ...C];
const tramosAC = [{ ...tramos[0] }, { clave: 'LC|h1', linaje: 'LC', desde: A.length, hasta: AC.length }];
caso('quitar un modelo: igual que perfilar lo que queda', igual(perfilarCampos(AC), perfilarCampos(AC, null, { tramos: tramosAC })));

// Otro orden (C, A): el orden de los modelos manda en ejemplos y parámetros.
const CA = [...C, ...A];
const tramosCA = [{ clave: 'LC|h1', linaje: 'LC', desde: 0, hasta: C.length }, { clave: 'LA|h1', linaje: 'LA', desde: C.length, hasta: CA.length }];
caso('otro orden de modelos: igual que perfilar en ese orden', igual(perfilarCampos(CA), perfilarCampos(CA, null, { tramos: tramosCA })));

// Tramos que no cuadran: se perfila todo junto (sin recordar nada).
olvidarPerfilesDeTramos();
const malos = [
    ['hueco', [{ ...tramos[0] }, { ...tramos[2] }]],
    ['no llegan al final', tramos.slice(0, 2)],
    ['linaje que no es el de las filas', [{ ...tramos[0], linaje: 'OTRO' }, tramos[1], tramos[2]]],
    ['vacío', []],
    ['tramo sin filas', [{ clave: 'Z|h', linaje: 'LA', desde: 0, hasta: 0 }, ...tramos]],
];
for (const [nombre, t] of malos) caso(`tramos inválidos (${nombre}): resultado de siempre`, igual(perfilarCampos(cambiadas, null, { tramos: t }), perfilarCampos(cambiadas)));

// Con claves dadas, nunca por tramos.
caso('con claves dadas: el cálculo de siempre', igual(perfilarCampos(cambiadas, ['Datos::Codigo'], { tramos }), perfilarCampos(cambiadas, ['Datos::Codigo'])));

// Lo que ve el usuario: los roles deducidos y los campos derivados, iguales con y sin tramos.
olvidarPerfilesDeTramos();
const indice = {
    porCodigo: new Map([['01', { descripcion: 'OBRAS PROVISIONALES' }]]),
    porDescripcion: new Map(),
    ubicar: c => (/^0[1-7]\.0[0-3]\.01$/.test(c) ? { tipo: 'exacta', item: { codigo: c } } : { tipo: 'fuera' }),
};
caso('roles deducidos iguales', igual(deducirRoles(filas, undefined, { itemizado: indice }), deducirRoles(filas, perfilarCampos(filas, null, { tramos }), { itemizado: indice })));
const copia1 = filas.map(f => ({ ...f })), copia2 = filas.map(f => ({ ...f }));
const itemizado = { indice, items: [] };
let r1, r2;
try {
    r1 = aplicarDerivados(copia1, itemizado);
    r2 = aplicarDerivados(copia2, itemizado, { tramos });
    caso('campos derivados iguales, fila a fila', igual(copia1, copia2));
    caso('mismo recuento por estado', igual(r1.porEstado, r2.porEstado));
} catch (e) {
    caso('aplicarDerivados con el índice de prueba', false, e.message);
}

// Filas REUTILIZADAS entre cargas (docs/visor/78): ya llevan los campos de la vez anterior y se sobrescriben en sitio.
// Juez: las mismas filas recién leídas (copias sin campos derivados).
{
    const limpia = f => { const c = { ...f }; delete c['Planilla::Estado frente al itemizado']; delete c['Planilla::Capítulo']; return c; };
    const sinDerivados = xs => xs.map(limpia);
    const reus = filas.map(f => ({ ...f }));
    aplicarDerivados(reus, itemizado, { tramos });
    const conCapitulo = reus.filter(f => 'Planilla::Capítulo' in f).length;
    caso('el caso de prueba tiene capítulos (si no, no prueba nada)', conCapitulo > 0, String(conCapitulo));

    // 1 · otra vez lo mismo sobre las filas que ya tienen los campos
    const juez1 = sinDerivados(reus);
    const rj1 = aplicarDerivados(juez1, itemizado);
    const r1 = aplicarDerivados(reus, itemizado, { tramos });
    caso('reutilizadas, mismo itemizado: filas iguales a las recién leídas', igual(reus, juez1));
    caso('reutilizadas, mismo itemizado: mismos roles y recuento', igual(r1.roles, rj1.roles) && igual(r1.porEstado, rj1.porEstado));

    // 2 · quitar un modelo (A y C, mismas filas) — los roles se deducen otra vez con lo que queda
    const quedan = [...reus.slice(0, A.length), ...reus.slice(A.length + B.length)];
    const tramosQ = [{ ...tramos[0] }, { clave: 'LC|h1', linaje: 'LC', desde: A.length, hasta: quedan.length }];
    const juez2 = sinDerivados(quedan);
    const rj2 = aplicarDerivados(juez2, itemizado);
    const r2 = aplicarDerivados(quedan, itemizado, { tramos: tramosQ });
    caso('reutilizadas, quitado un modelo: filas iguales a las recién leídas', igual(quedan, juez2));
    caso('reutilizadas, quitado un modelo: mismos roles', igual(r2.roles, rj2.roles));

    // 3 · otro itemizado en el que nada encaja: el capítulo se quita donde ya no corresponde
    const ninguno = { indice: { ...indice, ubicar: () => ({ tipo: 'fuera' }), porCodigo: new Map() }, items: [] };
    const juez3 = sinDerivados(reus);
    aplicarDerivados(juez3, ninguno);
    aplicarDerivados(reus, ninguno, { tramos });
    caso('otro itemizado: filas iguales a las recién leídas (capítulos quitados)', igual(reus, juez3) && !reus.some(f => 'Planilla::Capítulo' in f));

    // 4 · sin itemizado: se quitan los dos campos
    aplicarDerivados(reus, null, { tramos });
    caso('sin itemizado: ningún campo derivado', !reus.some(f => 'Planilla::Estado frente al itemizado' in f || 'Planilla::Capítulo' in f));

    // 5 · el perfil con «excluir» sobre filas con campos = el de las filas sin ellos
    const conCampos = filas.map(f => ({ ...f, 'Planilla::Estado frente al itemizado': 'x', 'Planilla::Capítulo': 'y' }));
    const excluir = new Set(['Planilla::Estado frente al itemizado', 'Planilla::Capítulo']);
    caso('perfil con excluir = perfil sin los campos (todo junto)', igual(perfilarCampos(conCampos, null, { excluir }), juez));
    olvidarPerfilesDeTramos();
    caso('perfil con excluir = perfil sin los campos (por modelo)', igual(perfilarCampos(conCampos, null, { tramos, excluir }), juez));
}

// Lo que el perfil ya vio (docs/visor/78): los códigos de cada parámetro y las claves de las filas, sin recorrerlas
// otra vez. Juez: copias de los perfiles (sin lo recordado), que obligan a recorrer las filas como siempre.
{
    const recorrer = ps => ps.map(p => ({ ...p }));
    for (const [nombre, t] of [['todo junto', null], ['por modelo', tramos]]) {
        olvidarPerfilesDeTramos();
        const ps = perfilarCampos(filas, null, { tramos: t });
        caso(`${nombre}: hay parámetros con forma de código (si no, no prueba nada)`, ps.some(p => p.forma === 'codigo'));
        caso(`${nombre}: mismos roles con lo que vio el perfil que recorriendo las filas`,
            igual(deducirRoles(filas, ps, { itemizado: indice }), deducirRoles(filas, recorrer(ps), { itemizado: indice })));
        const vistas = new Set(); for (const f of filas) for (const k in f) vistas.add(k);
        caso(`${nombre}: las claves del perfil son las de las filas, en su orden`, igual(clavesVistas(ps), [...vistas]));
    }
    // Más de 20.000 códigos distintos: el perfil no los tiene todos y se recorren las filas.
    const muchos = Array.from({ length: 20500 }, (_, i) => ({ 'Datos::Codigo': `01.${String(i % 9000).padStart(4, '0')}.${Math.floor(i / 9000) + 1}`, dbId: String(i) }));
    const pm = perfilarCampos(muchos);
    caso('con el tope de distintos: mismos roles (se recorren las filas)', pm[0].distintos === 20000
        && igual(deducirRoles(muchos, pm, { itemizado: indice }), deducirRoles(muchos, recorrer(pm), { itemizado: indice })));
    caso('con claves dadas: no hay claves vistas', clavesVistas(perfilarCampos(filas, ['Datos::Codigo'])) === null);
}

console.log(`${ok}/${ok + mal} ${mal ? 'CON FALLAS' : 'OK'}`);
process.exit(mal ? 1 : 0);
