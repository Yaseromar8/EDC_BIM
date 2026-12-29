/**
 * LAS VENTANAS CON ESCALA DE UNA HOJA, leidas del PDF (29-dic-2026, docs/archivos/36).
 *
 * pdf.js no las da. `leerVentanas` corre en su trabajador, que ya tiene el PDF abierto y solo baja lo que falte;
 * `ventanasDeLaHoja` se lo pide desde la pagina. El camino entre los dos lo pone `vite-fotos-del-pdf.js`. Se piden al elegir
 * Medir, no al abrir: abrir no paga nada. Si algo falla no hay ventanas, y se mide fijando la escala a mano, como siempre.
 */
const TOPE = 200;

/** En el trabajador: `hoja` es el diccionario de la pagina. Lo que falte por bajar lo pide pdf.js y vuelve a llamar. */
export function leerVentanas(hoja) {
  const lista = hoja.getArray('VP');
  if (!Array.isArray(lista)) return [];
  const sale = [];
  for (const v of lista.slice(0, TOPE)) {
    const medida = v?.get?.('Measure'), caja = v?.getArray?.('BBox');
    const eje = medida?.getArray?.('X'), distancia = medida?.getArray?.('D');
    const c = eje?.[0]?.get?.('C') * (distancia?.[0]?.get?.('C') || 1);
    if (Array.isArray(caja) && caja.length === 4 && c > 0) sale.push({ caja: caja.map(Number), c });
  }
  return sale;
}

/** En la pagina: las de la hoja `pagina` de `pdf` (el documento de pdf.js). Nunca falla: sin respuesta, lista vacia. */
export function ventanasDeLaHoja(pdf, pagina, espera = 8000) {
  const canal = pdf?._transport?.messageHandler;
  if (!canal) return Promise.resolve([]);
  let reloj;
  const tarde = new Promise(listo => { reloj = setTimeout(listo, espera, []); });
  return Promise.race([canal.sendWithPromise('AlephiaVentanas', { pageIndex: pagina - 1 }), tarde])
    .then(v => (Array.isArray(v) ? v : []), () => [])
    .finally(() => clearTimeout(reloj));
}
