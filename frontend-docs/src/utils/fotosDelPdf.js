/**
 * LAS FOTOS DE UN PDF, DESCOMPRIMIDAS POR CHROME (24-dic-2026, docs/archivos/33).
 *
 * pdf.js ya se las pasa a Chrome cuando la foto va sola. Con mascara de transparencia --asi salen las ortofotos de AutoCAD y
 * muchos informes-- las descomprime en JavaScript: ocho veces mas lento. Este modulo da el mismo resultado que su
 * descompresor, los colores de cada punto, y `vite-fotos-del-pdf.js` lo conecta. Si algo no encaja devuelve `null` y lo hace
 * pdf.js como siempre.
 */
const TOPE_DE_CHROME = 32767;            // lado maximo de lo que devuelve su ImageDecoder; una franja de ortofoto mide 43.522
const DESDE = 250000;                    // por debajo de un cuarto de megapixel no compensa el viaje
const empieza = (foto, en, texto) => [...texto].every((c, k) => foto[en + k] === c.charCodeAt(0));

/** Los trozos de una foto JPEG hasta donde empieza la imagen: su marca, donde empiezan sus datos y donde el siguiente. */
function* trozos(foto) {
  if (foto[0] !== 0xff || foto[1] !== 0xd8) return;
  for (let i = 2; i + 4 < foto.length;) {
    if (foto[i] !== 0xff) return;                                 // no es una marca: lo que sigue ya no se entiende
    const marca = foto[i + 1];
    if (marca === 0xff) { i += 1; continue; }                     // relleno
    if (marca === 0xda || marca === 0xd9) return;
    const sigue = i + 2 + (foto[i + 2] << 8 | foto[i + 3]);
    yield { marca, en: i + 4, sigue };
    i = sigue;
  }
}

/**
 * Sin su perfil de color ni sus datos de camara. En un PDF no cuentan --manda el espacio de color que dice el PDF--, pero
 * Chrome los aplica: cambiaba los colores (en una foto AdobeRGB, tres de cada cuatro pixeles) y la giraria. Devuelve los
 * mismos bytes si no los trae; si no, una copia. No toca el original.
 */
export function fotoLimpia(foto) {
  let copia = null;
  for (const { marca, en } of trozos(foto)) {
    const sobra = (marca === 0xe2 && empieza(foto, en, 'ICC_PROFILE\0')) || (marca === 0xe1 && empieza(foto, en, 'Exif\0\0'));
    if (sobra) (copia ||= foto.slice()).fill(0, en, en + 6);      // sin su firma, nadie lo reconoce
  }
  return copia || foto;
}

/** Ancho, alto y colores por punto; `null` si no es una foto corriente (8 bits, un color o tres). */
export function medidaDeFoto(foto) {
  for (const { marca, en } of trozos(foto)) {
    if (marca < 0xc0 || marca > 0xc2) continue;
    const colores = foto[en + 5];
    const enRgb = colores === 3 && foto[en + 6] === 0x52 && foto[en + 9] === 0x47;      // guardada ya en RGB: que la lea pdf.js
    if (foto[en] !== 8 || (colores !== 1 && colores !== 3) || enRgb) return null;
    return { alto: foto[en + 1] << 8 | foto[en + 2], ancho: foto[en + 3] << 8 | foto[en + 4], colores };
  }
  return null;
}

// CUANTAS A LA VEZ: varias pequeñas, y una sola si es enorme. Una franja de ortofoto ocupa 130 MB abierta y vienen treinta.
const A_LA_VEZ = 4, PUNTOS_A_LA_VEZ = 24e6;
const cola = [];
let abiertas = 0, puntos = 0;
function siguiente() {
  while (cola.length && abiertas < A_LA_VEZ && (!abiertas || puntos + cola[0].n <= PUNTOS_A_LA_VEZ)) {
    const { n, foto, medida, ok } = cola.shift();
    abiertas += 1; puntos += n;
    abrir(foto, medida).catch(() => null).then((sale) => { abiertas -= 1; puntos -= n; ok(sale); siguiente(); });
  }
}

/** La foto como la entrega el descompresor de pdf.js: un byte por color y por punto, sin transparencia. */
export function fotoEnColores(foto, ancho, alto, transformacion) {
  const n = ancho * alto, medida = n >= DESDE && transformacion !== 0 ? medidaDeFoto(foto) : null;
  if (!medida || medida.ancho !== ancho || medida.alto !== alto) return Promise.resolve(null);
  return new Promise((ok) => { cola.push({ n, foto, medida, ok }); siguiente(); });
}

async function abrir(foto, { ancho, alto, colores }) {
  const data = fotoLimpia(foto), type = 'image/jpeg';
  if (Math.max(ancho, alto) <= TOPE_DE_CHROME) {
    const deco = new globalThis.ImageDecoder({ data, type, preferAnimation: false });
    try {
      const { image } = await deco.decode();
      const puntos = new Uint8Array(ancho * alto * 4);
      try { await image.copyTo(puntos, { format: 'RGBA', colorSpace: 'srgb', layout: [{ offset: 0, stride: ancho * 4 }] }); } finally { image.close(); }
      return soloColores(puntos, colores);
    } finally { deco.close(); }
  }
  const imagen = await createImageBitmap(new Blob([data], { type }), { colorSpaceConversion: 'none' });
  const g = new OffscreenCanvas(ancho, alto).getContext('2d', { alpha: false, willReadFrequently: true });
  g.drawImage(imagen, 0, 0);
  imagen.close();
  return soloColores(g.getImageData(0, 0, ancho, alto).data, colores);
}

/** De cuatro bytes por punto a tres (o a uno, en gris). Los de tres, de cuatro en cuatro puntos: tarda la tercera parte. */
export function soloColores(puntos, colores) {
  const n = puntos.length / 4;
  if (colores === 1) {
    const gris = new Uint8ClampedArray(n);
    for (let k = 0, p = 0; k < n; k++, p += 4) gris[k] = puntos[p];
    return gris;
  }
  const de = new Uint32Array(puntos.buffer, puntos.byteOffset, n), a = new Uint32Array(Math.ceil(n / 4) * 3);
  for (let k = 0, q = 0; k < n; k += 4) {                         // rrggbb de cada punto, pegados; fuera del final lee 0
    const p1 = de[k + 1], p2 = de[k + 2];
    a[q++] = (de[k] & 0xffffff) | (p1 << 24);
    a[q++] = ((p1 >>> 8) & 0xffff) | (p2 << 16);
    a[q++] = ((p2 >>> 16) & 0xff) | (de[k + 3] << 8);
  }
  return new Uint8ClampedArray(a.buffer, 0, n * 3);
}

/** El ImageDecoder que usa pdf.js, con dos arreglos: las fotos van limpias y una imagen enorme no falla para repetirse. */
export const descompresorPara = (DeChrome) => class extends DeChrome {
  constructor(opciones) {
    const { type, data } = opciones;
    if (type === 'image/bmp' && data instanceof Uint8Array) {     // pdf.js la arma asi para reducir una foto muy grande
      const v = new DataView(data.buffer, data.byteOffset, data.byteLength);
      if (Math.max(v.getInt32(18, true), Math.abs(v.getInt32(22, true))) > TOPE_DE_CHROME) {
        return { decode: async () => ({ image: await createImageBitmap(new Blob([data], { type })) }), close() {} };
      }
    }
    super(type === 'image/jpeg' && data instanceof Uint8Array ? { ...opciones, data: fotoLimpia(data) } : opciones);
  }
};
