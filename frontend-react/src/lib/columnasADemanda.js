// COLUMNAS A DEMANDA (2-dic-2026, docs/rendimiento/21, paso 3 · E2).
//
// Con el inventario ESTRECHO cada pieza llega solo con las propiedades de base (backend/inventario_columnas.py) y un
// CATÁLOGO con todas las columnas del modelo. Cuando alguien necesita otra (una faceta de Filtros, un color, una
// columna de la Planilla, el Excel), se pide SOLO esa columna al servidor y se escribe en las filas que ya existen.
//
// Lo escrito tiene que quedar IGUAL que si hubiera venido al abrir (lib/inventoryNormalizers.js):
//   - la clave cualificada es `Grupo::nombreLimpio` (`nombreDePropiedad`); si dos nombres crudos de un grupo se limpian
//     igual, gana el último en el orden del servidor;
//   - el valor pasa por `valorDePropiedad`;
//   - el nombre SUELTO se recalcula con la regla del normalizador (gana el último grupo con dato; uno vacío no pisa a
//     uno lleno), recorriendo los grupos en el orden en que el servidor los da: el de PostgreSQL `jsonb`, primero las
//     claves más cortas en bytes y, a igual largo, por bytes.
// Por eso, al pedir una columna se piden también las del mismo nombre suelto en otros grupos.
//
// Sin React ni visor: pruebas/columnasADemanda.prueba.mjs.
import { nombreDePropiedad, valorDePropiedad } from './inventoryNormalizers.js';

export const MAX_CLAVES_POR_PETICION = 40;   // = inventario_columnas.MAX_CLAVES

const codificador = new TextEncoder();
/** El orden de las claves de un objeto `jsonb` de PostgreSQL: más cortas en bytes primero; a igual largo, por bytes. */
export function ordenJsonb(a, b) {
    const x = codificador.encode(a), y = codificador.encode(b);
    if (x.length !== y.length) return x.length - y.length;
    for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return x[i] - y[i];
    return 0;
}

/**
 * El catálogo de un modelo (respuesta de `vista=catalogo`) en la forma del visor:
 * Map(claveLimpia -> { clave, nombre, grupo, crudos: [nombres crudos], n, numericos, ejemplos, base }).
 */
export function catalogoDelModelo(respuesta) {
    const salida = new Map();
    for (const c of respuesta?.columnas || []) {
        if (!c || typeof c.grupo !== 'string' || typeof c.nombre !== 'string') continue;
        const nombre = nombreDePropiedad(c.grupo, c.nombre);
        const clave = c.grupo + '::' + nombre;
        const ya = salida.get(clave);
        if (ya) {
            ya.crudos.push(c.nombre);
            ya.crudos.sort(ordenJsonb);
            ya.n = Math.max(ya.n, c.n || 0);
            ya.base = ya.base && !!c.base;
            continue;
        }
        salida.set(clave, { clave, nombre, grupo: c.grupo, crudos: [c.nombre], n: c.n || 0,
                            numericos: c.numericos || 0, ejemplos: c.ejemplos || [], base: !!c.base });
    }
    return salida;
}

/**
 * Qué claves hay que pedir para tener `pedidas` en un modelo: las que su catálogo tiene y aún no están cargadas, más
 * las del MISMO nombre suelto en otros grupos (para que el nombre suelto salga como con la fila completa).
 */
export function clavesAPedir(catalogo, cargadas, pedidas) {
    const faltan = new Set();
    for (const k of pedidas || []) if (catalogo.has(k) && !cargadas.has(k)) faltan.add(k);
    if (!faltan.size) return [];
    const nombres = new Set([...faltan].map(k => catalogo.get(k).nombre));
    for (const [k, c] of catalogo) if (nombres.has(c.nombre) && !cargadas.has(k)) faltan.add(k);
    return [...faltan];
}

/** Las peticiones de una pieza para esas claves limpias: lotes de nombres CRUDOS `Grupo::crudo`. */
export function lotesDeClavesCrudas(catalogo, claves, max = MAX_CLAVES_POR_PETICION) {
    const crudas = [];
    for (const k of claves) {
        const c = catalogo.get(k);
        for (const crudo of c.crudos) crudas.push(c.grupo + '::' + crudo);
    }
    const lotes = [];
    for (let i = 0; i < crudas.length; i += max) lotes.push(crudas.slice(i, i + max));
    return lotes;
}

/**
 * Escribe en las filas de un modelo las columnas recibidas.
 *   filas      las filas del modelo (de su tramo), con `external_id`
 *   catalogo   el del modelo
 *   claves     las claves limpias que se pidieron (todas sus columnas crudas vienen en `lineas`)
 *   respuestas listas de líneas: [{ claves: [crudas…] }, [external_id, {posición: valor}], …], una por petición
 *   cargadas   Set de claves limpias ya en las filas (se le añaden `claves`)
 * Devuelve cuántas filas se tocaron.
 */
export function escribirColumnas(filas, catalogo, claves, respuestas, cargadas) {
    // external_id -> { 'Grupo::crudo': valor bruto }
    const porPieza = new Map();
    for (const lineas of respuestas) {
        const cabecera = lineas[0]?.claves || [];
        for (let i = 1; i < lineas.length; i++) {
            const [ext, presentes] = lineas[i];
            let d = porPieza.get(String(ext));
            if (!d) { d = {}; porPieza.set(String(ext), d); }
            // Solo las que la pieza TIENE (también vacías o nulas): una que no viene es una que no está.
            for (const j in presentes || {}) if (cabecera[j] !== undefined) d[cabecera[j]] = presentes[j];
        }
    }
    const nuevas = claves.map(k => catalogo.get(k)).filter(Boolean);
    const nombres = new Set(nuevas.map(c => c.nombre));
    // Para el nombre suelto: TODAS las columnas de esos nombres (cargadas o no), por grupo en el orden del servidor.
    const delNombre = new Map();
    for (const c of catalogo.values()) {
        if (!nombres.has(c.nombre)) continue;
        if (!delNombre.has(c.nombre)) delNombre.set(c.nombre, []);
        delNombre.get(c.nombre).push(c);
    }
    for (const lista of delNombre.values()) lista.sort((a, b) => ordenJsonb(a.grupo, b.grupo));

    let tocadas = 0;
    for (const fila of filas) {
        const datos = porPieza.get(String(fila.external_id));
        if (!datos) continue;
        let toco = false;
        for (const c of nuevas) {
            let valor;
            for (const crudo of c.crudos) {
                const k = c.grupo + '::' + crudo;
                if (k in datos) valor = valorDePropiedad(datos[k]);    // gana el último crudo (orden del servidor)
            }
            if (valor !== undefined) { fila[c.clave] = valor; toco = true; }
        }
        for (const [nombre, lista] of delNombre) {
            let suelto, hay = false;
            for (const c of lista) {
                const v = fila[c.clave];
                if (v === undefined) continue;
                if (v !== '' || !hay || suelto === '') { suelto = v; hay = true; }
            }
            if (hay && fila[nombre] !== suelto) { fila[nombre] = suelto; toco = true; }
        }
        if (toco) tocadas += 1;
    }
    for (const k of claves) cargadas.add(k);
    return tocadas;
}

/** Las líneas de una respuesta `vista=columnas` (gzip, una línea JSON por pieza; la primera, la cabecera). */
export async function leerLineas(respuesta) {
    const texto = await new Response(respuesta.body.pipeThrough(new DecompressionStream('gzip'))).text();
    return texto.split('\n').filter(Boolean).map(l => JSON.parse(l));
}
