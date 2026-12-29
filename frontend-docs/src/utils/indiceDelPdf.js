/**
 * Que entradas del indice del PDF corresponden a una pagina (24-dic-2026): las que empiezan en ella; si no empieza ninguna,
 * la ultima que empezo antes. Devuelve sus posiciones en la lista.
 */
export function actualesDelIndice(indice, pagina) {
  let mejor = 0, ultima = -1;
  const exactas = [];
  indice.forEach((e, k) => {
    if (!e.pagina || e.pagina > pagina) return;
    if (e.pagina === pagina) exactas.push(k);
    if (e.pagina >= mejor) { mejor = e.pagina; ultima = k; }
  });
  return exactas.length ? exactas : ultima >= 0 ? [ultima] : [];
}
