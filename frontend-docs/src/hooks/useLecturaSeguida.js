/**
 * LA LECTURA SEGUIDA, enganchada al lector (24-dic-2026, docs/archivos/33). Las cuentas estan en utils/lecturaSeguida.js.
 *
 * El scroll es el del navegador, sobre una caja que mide lo que mide el documento entero: por eso va fino y la barra
 * dice de verdad por donde se va. Al cruzar de pagina solo cambia cual es la hoja viva; el scroll no se toca.
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { disponer, anchoDelTramo, tramoALaVista, paginaQueSeMira, scrollPara, arribaDe, seVe } from '../utils/lecturaSeguida';

const girada = (m, rotacion) => (rotacion % 180 ? { width: m.height, height: m.width } : m);

export function useLecturaSeguida({ activa, pdf, docNonce, numPages, currentPage, setCurrentPage, rotacion, contRef, escalaRef, motorRef, retener }) {
  // LO QUE MIDE CADA PAGINA (sin girar). Hasta saberlo, se supone como la primera conocida.
  const medidas = useRef({ de: 0, mapa: new Map(), comun: null });
  const [version, setVersion] = useState(0);
  if (medidas.current.de !== docNonce) medidas.current = { de: docNonce, mapa: new Map(), comun: null };
  const medidaDe = useCallback((p) => {
    const { mapa, comun } = medidas.current;
    return girada(mapa.get(p) || comun || { width: 595, height: 842 }, rotacion);
  }, [rotacion]);
  const anotarMedida = useCallback((p, base, giro) => {
    const m = girada(base, giro), { mapa, comun } = medidas.current, antes = mapa.get(p) || comun;
    mapa.set(p, m);
    if (!comun) medidas.current.comun = m;
    if (!antes || Math.abs(antes.width - m.width) > 0.5 || Math.abs(antes.height - m.height) > 0.5) setVersion(n => n + 1);
  }, []);

  // `version` y `docNonce` no se leen dentro: avisan de que `medidas` (una referencia) cambio.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const disposicion = useMemo(() => (activa && numPages ? disponer(numPages, medidaDe) : null), [activa, numPages, medidaDe, version, docNonce]);
  const actualRef = useRef(currentPage);
  const dispRef = useRef(null);
  const porScroll = useRef(0);          // la pagina a la que se llego desplazandose: no hay que llevar la vista a ella
  const [tramo, setTramo] = useState([1, 2]);
  const ancho = disposicion ? anchoDelTramo(tramo, numPages, medidaDe) : 0;

  /** Donde esta la vista dentro de la pagina, en puntos (para volver ahi si cambia la escala). */
  const ancla = useCallback(() => {
    const cont = contRef.current, d = dispRef.current;
    return cont && d ? (cont.scrollTop - arribaDe(d, actualRef.current, escalaRef.current)) / escalaRef.current : null;
  }, [contRef, escalaRef]);
  const mirarTramo = useCallback(() => {
    const cont = contRef.current, d = dispRef.current;
    if (!cont || !d) return;
    const [a, b] = tramoALaVista(d, cont.scrollTop, cont.clientHeight, escalaRef.current);
    setTramo(t => (t[0] === a && t[1] === b ? t : [a, b]));
  }, [contRef, escalaRef]);
  const colocar = useCallback((desde = null, exacto = false) => {
    const cont = contRef.current, d = dispRef.current;
    if (!cont || !d) return;
    cont.scrollTop = scrollPara(d, Math.min(actualRef.current, d.total), cont.clientHeight, escalaRef.current, desde, exacto);
    cont.scrollLeft = (cont.scrollWidth - cont.clientWidth) / 2;
    mirarTramo();
  }, [contRef, escalaRef, mirarTramo]);
  /** Que pagina toca segun donde esta la vista. En pleno zoom no se cambia: cambiarla lo cortaria. */
  const revisar = useCallback(() => {
    const cont = contRef.current, d = dispRef.current;
    if (!cont || !d) return;
    mirarTramo();
    if (motorRef.current.raf) return;
    // Marcando, la actual es donde se esta marcando, no la del centro: 'siempre' con algo a medias (se perderia), 'vista'
    // con una herramienta puesta o una marca elegida, mientras no se vaya de la vista.
    const como = retener.current();
    if (como === 'siempre' || (como === 'vista' && seVe(d, actualRef.current, cont.scrollTop, cont.clientHeight, escalaRef.current))) return;
    const p = paginaQueSeMira(d, actualRef.current, cont.scrollTop, cont.clientHeight, escalaRef.current);
    if (p !== actualRef.current) { porScroll.current = p; setCurrentPage(p); }
  }, [contRef, escalaRef, motorRef, mirarTramo, setCurrentPage, retener]);
  /** Otra pagina de las que ya se ven: pasa a ser la actual sin mover la vista. */
  const elegir = useCallback((p) => {
    if (p === actualRef.current) return;
    porScroll.current = p;
    setCurrentPage(p);
  }, [setCurrentPage]);

  // CAMBIA LA DISPOSICION: al empezar o al girar, a la pagina en la que se esta; si solo se supo lo que miden otras, la
  // vista se queda sobre lo mismo que miraba.
  const antesRef = useRef(null);
  useLayoutEffect(() => {
    const antes = antesRef.current, ahora = disposicion && { disposicion, rotacion, docNonce };
    antesRef.current = ahora;
    dispRef.current = disposicion;
    if (!ahora) return;
    const cont = contRef.current;
    if (antes && antes.rotacion === rotacion && antes.docNonce === docNonce && cont) {
      const p = actualRef.current;
      const baja = arribaDe(disposicion, p, escalaRef.current) - arribaDe(antes.disposicion, p, escalaRef.current);
      // Solo si hace falta: tocar el scroll, aunque sea para dejarlo igual, corta el movimiento suave de la rueda.
      if (Math.abs(baja) > 0.5) cont.scrollTop += baja;
      mirarTramo();
    } else {
      actualRef.current = currentPage;
      colocar();
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [disposicion, rotacion, docNonce]);

  // ENTRA O SALE UNA HOJA MAS ANCHA: la caja cambia de ancho y las paginas, que van centradas, se moverian de lado.
  const corrido = useRef(0);
  useLayoutEffect(() => {
    const cont = contRef.current;
    if (!cont || !ancho) return;
    const x = corrido.current + (cont.scrollWidth - cont.clientWidth) / 2;
    if (Math.abs(cont.scrollLeft - x) > 0.5) cont.scrollLeft = x;
  }, [ancho, contRef]);

  // OTRA PAGINA: si se llego con la rueda ya esta a la vista; si se pidio (miniatura, indice, busqueda, teclado), se va.
  useLayoutEffect(() => {
    actualRef.current = currentPage;
    const llego = porScroll.current === currentPage;
    porScroll.current = 0;
    if (dispRef.current && !llego) colocar();
  }, [currentPage, colocar]);

  useEffect(() => {
    const cont = contRef.current;
    if (!activa || !cont) return undefined;
    let raf = 0;
    const alDesplazar = () => {
      corrido.current = cont.scrollLeft - (cont.scrollWidth - cont.clientWidth) / 2;     // lo que se aparta del centro
      if (!raf) raf = requestAnimationFrame(() => { raf = 0; revisar(); });
    };
    cont.addEventListener('scroll', alDesplazar, { passive: true });
    return () => { cancelAnimationFrame(raf); cont.removeEventListener('scroll', alDesplazar); };
  }, [activa, contRef, revisar]);

  // LO QUE MIDEN TODAS, cuando el fichero ya bajo entero: pedirlo antes obligaria a traer trozos sueltos por la red.
  useEffect(() => {
    if (!activa || !pdf) return undefined;
    let vivo = true;
    (async () => {
      try {
        await pdf.getDownloadInfo();
        let cambio = false;
        for (let p = 1; vivo && p <= pdf.numPages; p++) {
          const { mapa, comun } = medidas.current;
          if (mapa.has(p)) continue;
          const page = await pdf.getPage(p);
          const v = page.getViewport({ scale: 1 });
          const m = { width: v.width, height: v.height };
          if (!vivo) return;
          mapa.set(p, m);
          cambio = cambio || !comun || Math.abs(comun.width - m.width) > 0.5 || Math.abs(comun.height - m.height) > 0.5;
          if (!comun) medidas.current.comun = m;
        }
        if (vivo && cambio) setVersion(n => n + 1);
      } catch { /* se cerro el documento: ya no hace falta */ }
    })();
    return () => { vivo = false; };
  }, [activa, pdf, docNonce]);

  return { activa: !!disposicion, disposicion, ancho, medidaDe, anotarMedida, tramo, ancla, colocar, revisar, elegir };
}
