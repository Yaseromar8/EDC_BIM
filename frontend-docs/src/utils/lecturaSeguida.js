/**
 * LECTURA SEGUIDA: las paginas de un documento una debajo de otra (24-dic-2026, docs/archivos/33).
 *
 * En un informe la rueda BAJA, como en cualquier lector; en un plano sigue siendo zoom. Aqui solo estan las cuentas:
 * donde cae cada pagina, cuales se ven y cual se esta mirando. Lo que se dibuja lo pone el taller de hojas.
 *
 * Las posiciones van en puntos del PDF y se multiplican por la escala al usarlas: al acercar no hay que rehacer nada.
 */

export const MARGEN = 32;    // px por encima de la primera (la mitad de HOLGURA_DE_ENCUADRE)
export const MARGEN_FINAL = 84;   // debajo de la ultima: que el mando que flota no tape su final
export const HUECO = 16;     // px entre paginas: no crece con el zoom
const ALTO_MAXIMO = 30_000_000;   // Chrome no admite cajas de mas de ~33 millones de px

/** `medidaDe(p)` -> { width, height } a escala 1, ya con su giro. */
export function disponer(total, medidaDe) {
  const arriba = new Float64Array(total + 2);
  for (let p = 1; p <= total; p++) arriba[p + 1] = arriba[p] + medidaDe(p).height;
  return { total, arriba, alto: arriba[total + 1] };
}
/** La mas ancha de un tramo de paginas. */
export function anchoDelTramo([a, b], total, medidaDe) {
  let ancho = 0;
  for (let p = Math.max(1, a); p <= Math.min(b, total); p++) ancho = Math.max(ancho, medidaDe(p).width);
  return ancho;
}

/** Donde va una pagina, en funcion de `--e` (la escala): al hacer zoom se recolocan todas sin pasar por React. */
export function sitioDe(disposicion, pagina, medida) {
  const y = disposicion.arriba[pagina], fijo = MARGEN + (pagina - 1) * HUECO;
  return {
    top: `calc(${y}px * var(--e) + ${fijo}px)`,
    left: `calc(50% - ${medida.width / 2}px * var(--e))`,
  };
}

/**
 * La caja del documento entero: con ella el scroll y su barra son los de verdad. De ancho, lo que ocupan las paginas a la
 * vista: con la mas ancha de TODO el documento, un informe con un plano A3 en la 300 tenia barra horizontal desde la 1.
 */
export const cajaDe = (d, ancho) => ({
  height: `calc(${d.alto}px * var(--e) + ${MARGEN + MARGEN_FINAL + (d.total - 1) * HUECO}px)`,
  width: `max(100%, calc(${ancho}px * var(--e) + ${2 * MARGEN}px))`,
});

/** px desde el principio hasta el borde de arriba de la pagina. */
export const arribaDe = (d, p, escala) => MARGEN + d.arriba[p] * escala + (p - 1) * HUECO;
export const abajoDe = (d, p, escala) => arribaDe(d, p, escala) + (d.arriba[p + 1] - d.arriba[p]) * escala;

/** La pagina que hay a esa altura (en el hueco entre dos, la mas cercana). */
export function paginaEn(d, y, escala) {
  let a = 1, b = d.total;
  while (a < b) {
    const m = (a + b + 1) >> 1;
    if (arribaDe(d, m, escala) - HUECO / 2 <= y) a = m; else b = m - 1;
  }
  return a;
}

/** Las paginas que tocan la vista, con media vista de adelanto por cada lado. */
export const tramoALaVista = (d, y, alto, escala) => [paginaEn(d, y - alto / 2, escala), paginaEn(d, y + alto * 1.5, escala)];

/**
 * La que se esta mirando: la del centro de la vista. La actual no cambia mientras se vea ENTERA; si no, alejando hasta
 * ver tres paginas, ir a la primera saltaria solo a la segunda.
 */
export function paginaQueSeMira(d, actual, y, alto, escala) {
  if (actual >= 1 && actual <= d.total && arribaDe(d, actual, escala) >= y - 1 && abajoDe(d, actual, escala) <= y + alto + 1) return actual;
  return paginaEn(d, y + alto / 2, escala);
}

/** ¿Se ve algo de esa pagina? */
export const seVe = (d, p, y, alto, escala) => arribaDe(d, p, escala) < y + alto && abajoDe(d, p, escala) > y;

/**
 * El scroll que deja la pagina bien puesta: centrada si cabe entera; si no, por su principio (o donde diga `desde`, en puntos).
 * Con `exacto`, donde diga `desde` aunque quepa: es seguir leyendo por donde se iba.
 */
export function scrollPara(d, p, alto, escala, desde = null, exacto = false) {
  const y = arribaDe(d, p, escala), h = abajoDe(d, p, escala) - y;
  if (exacto && desde !== null) return Math.max(0, y + desde * escala);
  if (h + HUECO * 2 <= alto) return Math.max(0, y - (alto - h) / 2);
  return Math.max(0, desde === null ? y - HUECO : y + desde * escala);
}

/** Hasta donde se puede acercar sin pasarse de lo que mide una caja en Chrome. */
export const escalaMaxima = (d, tope) => Math.min(tope, (ALTO_MAXIMO - MARGEN - MARGEN_FINAL - d.total * HUECO) / d.alto);

/** ¿Se abre en lectura seguida? Lo que eligio el usuario para ese tipo; si no eligio, solo los documentos. */
export function lecturaInicial(modo, guardado) {
  if (guardado === '1') return true;
  if (guardado === '0') return false;
  return modo === 'documento';
}
