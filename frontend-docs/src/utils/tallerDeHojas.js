/**
 * EL TALLER DE HOJAS: lo que el lector adelanta y lo que recuerda de un PDF (24-dic-2026, docs/archivos/33).
 *
 * EL PROBLEMA, MEDIDO con los PDF reales del dueño. En el de sustento (623 laminas, 288 MB) pasar a la siguiente
 * tardaba de 1 a 25 s, y volver a la anterior la dibujaba otra vez entera. Tres causas:
 *
 *   · nada recordaba una hoja ya dibujada;
 *   · «calentar las vecinas» era `getPage`, que solo trae la medida de la hoja: ni lee su contenido ni la dibuja;
 *   · las miniaturas dibujaban la hoja completa, todas a la vez y con la misma prioridad que la que se mira.
 *
 * LO QUE HACE
 *   · Guarda la imagen de las ultimas hojas dibujadas: volver es instantaneo.
 *   · Con el lector quieto dibuja la SIGUIENTE, despues las miniaturas a la vista, y despues la anterior.
 *   · Todo eso DE UNO EN UNO y cediendo el paso: en cuanto hay un gesto o un dibujado de la hoja que se mira, espera.
 *   · Suelta el contenido de las hojas lejanas. pdf.js lo conserva para siempre: con laminas de 15 imagenes de
 *     20 megapixeles, cada hoja visitada dejaba cientos de MB ocupados hasta cerrar el documento.
 *
 * Aqui no hay React ni DOM salvo crear lienzos (se inyecta): se prueba con node (pruebas/tallerDeHojas.prueba.mjs).
 */

export const PIXELES_DE_HOJA_GUARDADA = 6_000_000;    // lo que guarda una hoja como mucho (24 MB): una A4 a todo el ancho cabe
export const PIXELES_DEL_ALMACEN = 48_000_000;        // todas juntas (~190 MB)
export const MINIATURAS_GUARDADAS = 300;
export const ANCHO_DE_MINIATURA = 140;                // px CSS
export const CONTENIDO_A_MANO_BYTES = 700 * 1024 * 1024;   // contenido interpretado de las demas hojas
const PAGINAS_A_MANO = 8;                             // cuantas hojas conservan su contenido, como mucho
const REINTENTO_MS = 60;
const TRAZOS_DE_HOJA_DENSA = 1500;                    // por debajo, repasarla entera ya es inmediato

/**
 * El lienzo donde dibuja pdf.js, SIN la tarjeta grafica (`willReadFrequently`), que es como dibuja el visor oficial de
 * pdf.js. Con ella, medido en una lamina del canal, se perdian los guiones de una linea sobre otra y los numeros
 * pequeños salian empastados: un 1,6 % de los pixeles cambiaba de verdad. Un plano se enseña como es.
 * OJO: Chrome lo decide en la PRIMERA llamada de cada lienzo; todas tienen que pasar por aqui.
 */
export const pincel = (lienzo) => lienzo.getContext('2d', { willReadFrequently: true });

export const claveDeHoja = (pagina, rotacion = 0) => `${pagina}:${rotacion}`;

/** Lo que ocupa, a ojo, el contenido interpretado de una pagina: sus imagenes ya descomprimidas y sus trazos. */
export function pesoDelContenido(page) {
  let bytes = 0;
  try {
    for (const [, dato] of page.objs) {
      const imagen = dato?.bitmap || dato;
      if (imagen?.width && imagen?.height) bytes += imagen.width * imagen.height * 4;
    }
  } catch { /* otra version de pdf.js: se queda corto y ya */ }
  try {
    for (const e of page._intentStates.values()) bytes += (e.operatorList?.fnArray?.length || 0) * 200;
  } catch { /* idem */ }
  return bytes;
}

const trazosDe = (page) => {
  try { return Math.max(0, ...[...page._intentStates.values()].map((e) => e.operatorList?.fnArray?.length || 0)); } catch { return 0; }
};

/** Para `page.render`: dibujar solo los trazos que caen en una zona de la hoja (en 0..1). */
export const soloLoQueCae = (registro, { x0, x1, y0, y1 }) => (i) => !registro.isEmpty(i)
  && registro.minX(i) <= x1 && registro.maxX(i) >= x0 && registro.minY(i) <= y1 && registro.maxY(i) >= y0;

// EL REGISTRO DE TRAZOS vale para UN giro de la hoja, y solo si se completo: pdf.js deja uno a medias al cancelar, y
// dibujar con el se comeria la parte que falto por anotar.
const giroRegistrado = new WeakMap();
/** `page.recordedBBoxes` si sirve para la hoja con ese giro; si no, null. */
export const registroVigente = (page, giro) => (page?.recordedBBoxes && giroRegistrado.get(page) === giro ? page.recordedBBoxes : null);

/** La hoja que toca adelantar: primero hacia donde se va, luego la otra y luego la segunda hacia donde se va. */
export function hojasQueAdelantar(actual, total, sentido = 1) {
  const s = sentido < 0 ? -1 : 1;
  return [actual + s, actual - s, actual + 2 * s].filter((p) => p >= 1 && p <= total);
}

export function crearTaller(pdf, {
  crearLienzo = () => document.createElement('canvas'),
  pixelesDelAlmacen = PIXELES_DEL_ALMACEN,
  contenidoAMano = CONTENIDO_A_MANO_BYTES,
} = {}) {
  const hojas = new Map();        // clave -> { lienzo, base, densidad }   (la ultima usada, al final)
  const minis = new Map();        // pagina -> lienzo
  const pendientes = new Map();   // id -> { id, pagina, prioridad, hacer }
  const abiertas = new Map();     // pagina -> page: las que tienen contenido interpretado
  const oyentes = new Set();      // a quien se avisa cuando hay hoja nueva (la lectura seguida)
  let enMarcha = null;            // { id, pagina, tarea, cancelado }
  let reloj = 0;
  let actual = 1;
  let cerrado = false;

  const soltarLienzo = (l) => { if (l) { l.width = 0; l.height = 0; } };

  // ── lo que se recuerda ──
  const hoja = (pagina, rotacion = 0) => {
    const k = claveDeHoja(pagina, rotacion), h = hojas.get(k);
    if (!h) return null;
    hojas.delete(k); hojas.set(k, h);
    return h;
  };
  const anotarHoja = (pagina, rotacion, dato) => {
    if (cerrado) { soltarLienzo(dato.lienzo); return; }
    const k = claveDeHoja(pagina, rotacion);
    const antes = hojas.get(k);
    if (antes && antes.lienzo !== dato.lienzo) soltarLienzo(antes.lienzo);
    hojas.delete(k); hojas.set(k, dato);
    let px = 0;
    for (const h of hojas.values()) px += h.lienzo.width * h.lienzo.height;
    for (const [otra, h] of [...hojas]) {
      if (px <= pixelesDelAlmacen) break;
      if (otra === k || taller.mirando.has(parseInt(otra, 10))) continue;
      px -= h.lienzo.width * h.lienzo.height;
      soltarLienzo(h.lienzo);
      hojas.delete(otra);
    }
    for (const avisar of oyentes) avisar(pagina, rotacion);
    if (!rotacion && !minis.has(pagina)) anotarMini(pagina, reducir(dato.lienzo, anchoDeMini()));
  };
  const anchoDeMini = () => Math.round(ANCHO_DE_MINIATURA * Math.min((typeof window !== 'undefined' && window.devicePixelRatio) || 1, 1.5));

  // Copia un lienzo a otro mas pequeño (o igual), que es lo que se guarda.
  function reducir(origen, ancho) {
    const l = crearLienzo();
    const k = Math.min(1, ancho / origen.width);
    l.width = Math.max(1, Math.round(origen.width * k));
    l.height = Math.max(1, Math.round(origen.height * k));
    const g = pincel(l);
    g.imageSmoothingQuality = 'high';
    g.drawImage(origen, 0, 0, l.width, l.height);
    return l;
  }

  /** La hoja que se acaba de dibujar en pantalla. `densidad` = pixeles de imagen por punto de la hoja. */
  const guardarHoja = (pagina, rotacion, lienzo, base) => {
    const px = lienzo.width * lienzo.height;
    if (cerrado || !px) return;
    const copia = reducir(lienzo, lienzo.width * Math.min(1, Math.sqrt(PIXELES_DE_HOJA_GUARDADA / px)));
    anotarHoja(pagina, rotacion, { lienzo: copia, base, densidad: copia.width / base.width });
  };

  // ── las miniaturas ──
  const esperandoMini = new Map();   // pagina -> aviso
  function anotarMini(pagina, lienzo) {
    if (cerrado) { soltarLienzo(lienzo); return; }
    minis.delete(pagina); minis.set(pagina, lienzo);
    while (minis.size > MINIATURAS_GUARDADAS) {
      const vieja = minis.keys().next().value;
      soltarLienzo(minis.get(vieja));
      minis.delete(vieja);
    }
    const aviso = esperandoMini.get(pagina);
    if (aviso) { olvidarMini(pagina); aviso(lienzo); }
  }
  function olvidarMini(pagina) { esperandoMini.delete(pagina); pendientes.delete(`mini:${pagina}`); }
  const pedirMini = (pagina, alListo) => {
    const ya = minis.get(pagina);
    if (ya) { alListo(ya); return; }
    esperandoMini.set(pagina, alListo);
    pedir({ id: `mini:${pagina}`, pagina, prioridad: 10 + pagina / 1e6, hacer: async (page, dibujar) => {
      const v1 = page.getViewport({ scale: 1 });
      const lienzo = await dibujar(page.getViewport({ scale: anchoDeMini() / v1.width }));
      if (lienzo) anotarMini(pagina, lienzo);
    } });
  };

  // ── la cola: de uno en uno, y cediendo el paso ──
  function pedir(trabajo) {
    if (cerrado) return;
    pendientes.set(trabajo.id, trabajo);
    atenderLuego(0);
  }
  function atenderLuego(ms) {
    if (reloj || cerrado) return;
    reloj = setTimeout(() => { reloj = 0; atender(); }, ms);
  }
  async function atender() {
    if (cerrado || enMarcha || !pendientes.size) return;
    if (taller.ocupado()) { atenderLuego(REINTENTO_MS); return; }
    let toca = null;
    for (const t of pendientes.values()) if (!toca || t.prioridad < toca.prioridad) toca = t;
    pendientes.delete(toca.id);
    const mio = { ...toca, tarea: null, cancelado: false };
    enMarcha = mio;
    try {
      const page = await pdf.getPage(toca.pagina);
      if (!mio.cancelado) {
        abiertas.set(toca.pagina, page);
        await toca.hacer(page, (viewport, extra) => dibujarAparte(mio, page, viewport, extra));
      }
    } catch (e) {
      if (!mio.cancelado && e?.name !== 'RenderingCancelledException') console.warn('[lector] no se pudo adelantar la hoja', toca.pagina, e);
    } finally {
      enMarcha = null;
      podar();
      if (pendientes.size) atenderLuego(0);
    }
  }
  async function dibujarAparte(mio, page, viewport, extra) {
    const lienzo = crearLienzo();
    lienzo.width = Math.max(1, Math.round(viewport.width));
    lienzo.height = Math.max(1, Math.round(viewport.height));
    const g = pincel(lienzo);
    g.fillStyle = '#fff';
    g.fillRect(0, 0, lienzo.width, lienzo.height);
    const registra = !!extra?.recordOperations && !registroVigente(page, viewport.rotation);
    if (registra) { page.recordedBBoxes = null; giroRegistrado.delete(page); }
    const tarea = page.render({ canvas: lienzo, canvasContext: g, viewport, recordOperations: registra });
    mio.tarea = tarea;
    // CEDER EL PASO: pdf.js pregunta entre tramo y tramo (~15 ms) si puede seguir.
    tarea.onContinue = (seguir) => {
      const probar = () => {
        if (mio.cancelado) return;
        if (taller.ocupado()) setTimeout(probar, REINTENTO_MS); else seguir();
      };
      probar();
    };
    if (mio.cancelado) tarea.cancel();
    try { await tarea.promise; } catch (e) {
      soltarLienzo(lienzo);
      if (registra) page.recordedBBoxes = null;
      throw e;
    }
    if (registra && page.recordedBBoxes) giroRegistrado.set(page, viewport.rotation);
    if (mio.cancelado || cerrado) { soltarLienzo(lienzo); return null; }
    return lienzo;
  }
  function interrumpir() {
    if (!enMarcha) return;
    enMarcha.cancelado = true;
    try { enMarcha.tarea?.cancel(); } catch { /* ya habia terminado */ }
  }

  // Se sueltan los contenidos que sobran del tope, empezando por los mas lejanos. El de la hoja que se mira, nunca.
  function podar() {
    const otras = [...abiertas].filter(([p]) => p !== actual).sort((a, b) => Math.abs(b[0] - actual) - Math.abs(a[0] - actual));
    let bytes = 0;
    const pesos = new Map(otras.map(([p, page]) => { const b = pesoDelContenido(page); bytes += b; return [p, b]; }));
    let cuantas = otras.length;
    for (const [p, page] of otras) {
      if (cuantas < PAGINAS_A_MANO && bytes <= contenidoAMano) break;
      if (enMarcha && enMarcha.pagina === p) continue;
      try { if (page.cleanup() === false) continue; } catch { /* ya no existe */ }
      abiertas.delete(p);
      cuantas -= 1;
      bytes -= pesos.get(p);
    }
  }

  const taller = {
    /** Lo pone el lector: hay un gesto o un dibujado de la hoja que se mira. */
    ocupado: () => false,
    /** Lo pone la lectura seguida: las paginas a la vista, que no se sueltan del almacen. */
    mirando: new Set(),
    /** Avisa de cada hoja nueva: `fn(pagina, rotacion)`. Devuelve como dejar de avisar. */
    alHaberHoja(fn) { oyentes.add(fn); return () => oyentes.delete(fn); },

    /**
     * Se pasa a mirar `pagina`: lo adelantado para otras deja de correr prisa, y lo que estuviera a medias se corta. Salvo
     * que la nueva ya este dibujada y lo que va a medias sea una vecina suya: bajando por un informe es la siguiente.
     */
    irA(pagina, rotacion = 0) {
      actual = pagina;
      for (const id of [...pendientes.keys()]) if (!id.startsWith('mini:')) pendientes.delete(id);
      const vecina = enMarcha && enMarcha.id.startsWith('hoja:') && Math.abs(enMarcha.pagina - pagina) <= 2
        && hojas.has(claveDeHoja(pagina, rotacion));
      if (enMarcha && enMarcha.pagina !== pagina && !vecina) {
        const { id, pagina: p } = enMarcha;
        const aviso = id.startsWith('mini:') ? esperandoMini.get(p) : null;
        interrumpir();
        if (aviso) pedirMini(p, aviso);       // la miniatura sigue a la vista: se repite despues
      }
    },
    /** El lector ya esta dibujando `pagina`: lo que se adelantaba de ella sobra. Va DESPUES de pedir su dibujado, para
        que pdf.js no tire lo que lleva leido. */
    relevar(pagina) { if (enMarcha && enMarcha.pagina === pagina) interrumpir(); },
    /** La hoja que se mira tiene su contenido interpretado (para poder soltarlo cuando quede lejos). */
    anotarContenido(pagina, page) { abiertas.set(pagina, page); podar(); },

    /**
     * Adelanta las hojas de alrededor. `medida(page)` dice a que escala y densidad se veria cada una.
     * Se dibuja anotando que trazo cae donde (`recordOperations`): asi, al llegar y acercar, el detalle sale al momento.
     * Las `urgentes` primeras (las que ya se ven) van antes que las miniaturas. La guardada a menos resolucion de la que
     * toca --se acerco despues-- se repite.
     */
    adelantar(paginas, rotacion, medida, urgentes = 1) {
      paginas.forEach((pagina, i) => {
        pedir({ id: `hoja:${pagina}:${rotacion}`, pagina, prioridad: i < urgentes ? 1 + i / 100 : 20 + i, hacer: async (page, dibujar) => {
          const { base, escala, giro } = medida(page);
          const px = base.width * base.height * escala * escala;
          const k = escala * Math.min(1, Math.sqrt(PIXELES_DE_HOJA_GUARDADA / px));
          const guardada = hojas.get(claveDeHoja(pagina, rotacion));
          if (guardada && guardada.densidad >= k * 0.9) return;
          const lienzo = await dibujar(page.getViewport({ scale: k, rotation: giro }), { recordOperations: true });
          if (lienzo) anotarHoja(pagina, rotacion, { lienzo, base, densidad: lienzo.width / base.width });
        } });
      });
    },
    /**
     * Deja la hoja que se mira lista para acercar: su contenido leido (si se llego por la imagen guardada, pudo haberse
     * soltado, y el primer zoom esperaria a leerlo otra vez) y, si es densa, anotado que trazo cae donde.
     */
    registrar(pagina, medida, prioridad = 0) {
      pedir({ id: `registro:${pagina}`, pagina, prioridad, hacer: async (page, dibujar) => {
        const { base, giro } = medida(page);
        const leida = trazosDe(page) > 0;
        if (leida && (registroVigente(page, giro) || trazosDe(page) < TRAZOS_DE_HOJA_DENSA)) return;
        soltarLienzo(await dibujar(page.getViewport({ scale: Math.min(1, 1000 / base.width), rotation: giro }), { recordOperations: true }));
      } });
    },

    hoja, guardarHoja, pedirMini, olvidarMini, mini: (pagina) => minis.get(pagina) || null,
    /** Deja de trabajar (se cierra el lector o se pasa a otro documento) sin perder lo ya dibujado. */
    descansar() {
      pendientes.clear();
      esperandoMini.clear();
      interrumpir();
      clearTimeout(reloj); reloj = 0;
    },
    /** El documento se suelta: fuera todo. */
    cerrar() {
      taller.descansar();
      cerrado = true;
      for (const h of hojas.values()) soltarLienzo(h.lienzo);
      for (const l of minis.values()) soltarLienzo(l);
      hojas.clear(); minis.clear(); abiertas.clear(); oyentes.clear();
    },
    // Para las pruebas y el banco.
    estado: () => ({ hojas: [...hojas.keys()], minis: minis.size, pendientes: [...pendientes.keys()], enMarcha: enMarcha?.id || null, abiertas: [...abiertas.keys()] }),
  };
  return taller;
}

const talleres = new WeakMap();
/** El taller de un documento de pdf.js: vive lo que viva el documento (tambien mientras esta en el almacen). */
export function tallerDe(pdf) {
  if (!pdf) return null;
  let t = talleres.get(pdf);
  if (!t) { t = crearTaller(pdf); talleres.set(pdf, t); }
  return t;
}
