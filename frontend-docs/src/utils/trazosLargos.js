/**
 * LOS TRAZOS ENORMES DE UN PLANO, SIN CONGELAR LA PANTALLA (24-dic-2026, docs/archivos/33).
 *
 * EL PROBLEMA, MEDIDO. Un plano de CAD con tramas junta miles de figuras cerradas en UN trazo. pdf.js lo convierte en
 * camino figura a figura, y en Chrome cada `closePath` recorre el camino entero: el coste crece con el CUADRADO. 32.000
 * figuras: 14,6 s. En el plano de 162 MB del dueño, 83 de los 95 s de la apertura, con la pantalla parada hasta 27 s.
 *
 * EL ARREGLO. El mismo camino, armado por tandas y unido con `addPath`: cada `closePath` recorre solo su tanda. Mismas
 * figuras, en el mismo orden y con los mismos puntos: 0,07 s.
 *
 * DONDE SE ENGANCHA. pdf.js acepta el camino ya hecho (si `data[0]` es un Path2D, no lo vuelve a crear), asi que al
 * llegar cada tanda de ordenes se deja dicho como se hace, y se hace cuando le toca dibujarse: hechos todos al llegar, un
 * trozo con cientos de trazos largos paraba la pantalla 0,8 s. Se apoya en un metodo interno: si una version nueva lo quita, no se engancha
 * y pdf.js trabaja como siempre, lento pero igual. Lo comprueba pruebas/trazosLargos.prueba.mjs.
 */

export const DATOS_DE_TRAZO_LARGO = 4000;   // por debajo, pdf.js solo ya es inmediato
export const PASOS_POR_TANDA = 100;

/** El camino de un trazo de pdf.js (los numeros de `DrawOPS`), o null si trae algo que no se conoce. */
export function caminoPorTandas(datos, { Camino = globalThis.Path2D, porTanda = PASOS_POR_TANDA } = {}) {
  const todo = new Camino();
  let tanda = new Camino(), pasos = 0;
  for (let i = 0; i < datos.length;) {
    // Solo se corta donde empieza una figura: dentro de una, partirla cambiaria las uniones del trazo.
    if (datos[i] === 0 && pasos >= porTanda) { todo.addPath(tanda); tanda = new Camino(); pasos = 0; }
    switch (datos[i++]) {
      case 0: tanda.moveTo(datos[i++], datos[i++]); break;
      case 1: tanda.lineTo(datos[i++], datos[i++]); break;
      case 2: tanda.bezierCurveTo(datos[i++], datos[i++], datos[i++], datos[i++], datos[i++], datos[i++]); break;
      case 3: tanda.quadraticCurveTo(datos[i++], datos[i++], datos[i++], datos[i++]); break;
      case 4: tanda.closePath(); break;
      default: return null;
    }
    pasos += 1;
  }
  todo.addPath(tanda);
  return todo;
}

/** Prepara los trazos largos de una tanda de ordenes de pdf.js. */
export function prepararTrazos(tanda, ordenDeTrazo, opciones) {
  for (let i = 0; i < tanda.length; i++) {
    if (tanda.fnArray[i] !== ordenDeTrazo) continue;
    const datos = tanda.argsArray[i]?.[1];
    if (!Array.isArray(datos) || !ArrayBuffer.isView(datos[0]) || datos[0].length < DATOS_DE_TRAZO_LARGO) continue;
    alPedirlo(datos, datos[0], opciones);
  }
}
/** `datos[0]` sera el camino la primera vez que se lea, y desde entonces una propiedad normal. */
function alPedirlo(datos, numeros, opciones) {
  const dejar = (value) => Object.defineProperty(datos, 0, { value, writable: true, enumerable: true, configurable: true });
  Object.defineProperty(datos, 0, {
    enumerable: true, configurable: true, set: dejar,
    get() {
      let camino = null;
      try { camino = caminoPorTandas(numeros, opciones); } catch { /* que lo haga pdf.js */ }
      dejar(camino || numeros);
      return datos[0];
    },
  });
}

const enganchadas = new WeakSet();
/** Engancha la preparacion en las paginas de pdf.js (una vez: vale para todos los documentos). */
export function acelerarTrazos(pagina, ordenDeTrazo) {
  const molde = pagina && Object.getPrototypeOf(pagina);
  const original = molde?._renderPageChunk;
  if (typeof original !== 'function' || enganchadas.has(molde)) return false;
  enganchadas.add(molde);
  molde._renderPageChunk = function conTrazosPreparados(tanda, estado) {
    try { prepararTrazos(tanda, ordenDeTrazo); } catch { /* que lo haga pdf.js */ }
    return original.call(this, tanda, estado);
  };
  return true;
}
