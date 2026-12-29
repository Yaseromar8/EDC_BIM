/**
 * BUSCAR UNA PALABRA EN EL PDF ABIERTO (24-dic-2026, docs/archivos/33).
 *
 * LO QUE HABIA. Se leian TODAS las paginas en fila y no se enseñaba nada hasta acabar: 11 s mirando «Buscando…» en un
 * informe de 828 paginas. Escribir otra letra no paraba la busqueda anterior, que podia terminar despues y pisar los
 * resultados buenos. Y solo se encontraba lo que cabia en un fragmento: un PDF parte las frases en trozos (a veces en
 * medio de la palabra), asi que «canal pluvial» o una palabra con dos tipos de letra no salian.
 *
 * AHORA. Se empieza por la pagina que se mira, se avisa segun aparecen, se puede cortar, y se busca en el texto
 * SEGUIDO de la pagina, anotando de que fragmento sale cada letra para resaltar solo la palabra.
 *
 * El texto es el que el PDF ya trae, en memoria: ni se sube ni se guarda. Sin DOM: pruebas/buscarEnPdf.prueba.mjs.
 */

const normalizar = (s) => (s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

/** Lo escrito, listo para buscar: sin tildes, en minusculas y con un solo espacio entre palabras. */
export const aguja = (q) => normalizar(q).replace(/\s+/g, ' ').trim();

/**
 * El texto seguido de una pagina. `de[i]` y `letra[i]` dicen de que fragmento sale el caracter i y cual es dentro de el
 * (normalizar puede cambiar el largo, asi que se hace letra a letra).
 */
export function textoSeguido(items) {
  let texto = '';
  const de = [], letra = [];
  const poner = (c, i, k) => { texto += c; de.push(i); letra.push(k); };
  const espacio = (i, k) => { if (texto && texto[texto.length - 1] !== ' ') poner(' ', i, k); };
  items.forEach((it, i) => {
    const s = it.str || '';
    for (let k = 0; k < s.length; k++) {
      if (/\s/.test(s[k])) { espacio(i, k); continue; }
      for (const c of normalizar(s[k])) poner(c, i, k);
    }
    // El salto de linea separa palabras, salvo si la linea acaba en guion: ahi la palabra sigue.
    if (it.hasEOL) {
      if (texto.endsWith('-') && /[a-zñ]-$/.test(texto)) { texto = texto.slice(0, -1); de.pop(); letra.pop(); }
      else espacio(i, Math.max(0, s.length - 1));
    }
  });
  return { texto, de, letra };
}

/** Las apariciones en una pagina: cada una, los trozos de fragmento que ocupa ([{ item, desde, hasta }]). */
export function aparicionesEn(seguido, buscado) {
  const salida = [];
  if (!buscado) return salida;
  for (let p = seguido.texto.indexOf(buscado); p >= 0; p = seguido.texto.indexOf(buscado, p + buscado.length)) {
    const trozos = [];
    for (let i = p; i < p + buscado.length; i++) {
      const item = seguido.de[i], k = seguido.letra[i], ultimo = trozos[trozos.length - 1];
      if (ultimo && ultimo.item === item) ultimo.hasta = Math.max(ultimo.hasta, k + 1);
      else trozos.push({ item, desde: k, hasta: k + 1 });
    }
    salida.push(trozos);
  }
  return salida;
}

/** En que orden se miran: desde la que se tiene delante hasta el final, y luego las de antes. */
export function ordenDeBusqueda(actual, total) {
  const orden = [];
  for (let p = actual; p <= total; p++) orden.push(p);
  for (let p = 1; p < actual; p++) orden.push(p);
  return orden;
}

/**
 * Recorre el documento. `seguidoDe(pagina)` devuelve su texto seguido (o falla: esa pagina se salta).
 * `alAvanzar({ hallados, leidas, fin })` se llama cada `cadaMs` y al terminar, con los hallados en orden de pagina.
 * `vale()` a false la corta sin avisar mas.
 */
export async function buscarEnPdf({ buscado, actual, total, seguidoDe, alAvanzar, vale = () => true, cadaMs = 150, ahora = () => performance.now() }) {
  const hallados = [];
  const enOrden = () => [...hallados].sort((a, b) => a.page - b.page || a.n - b.n);
  let ultimo = ahora(), leidas = 0, avisado = false;
  for (const page of ordenDeBusqueda(actual, total)) {
    let seguido = null;
    try { seguido = await seguidoDe(page); } catch { /* pagina ilegible: se sigue con las demas */ }
    if (!vale()) return;
    leidas += 1;
    if (seguido) aparicionesEn(seguido, buscado).forEach((trozos, n) => hallados.push({ page, n, trozos }));
    // El primer hallazgo se enseña en el acto; despues, por tandas.
    if ((hallados.length && !avisado) || ahora() - ultimo >= cadaMs) {
      avisado = avisado || hallados.length > 0;
      ultimo = ahora();
      alAvanzar({ hallados: enOrden(), leidas, fin: false });
    }
  }
  alAvanzar({ hallados: enOrden(), leidas, fin: true });
}
