/**
 * LAS PAGINAS DE ALREDEDOR EN LA LECTURA SEGUIDA (24-dic-2026, docs/archivos/33).
 *
 * Debajo de la hoja viva --la que lleva las marcas y el detalle nitido-- va la imagen ya dibujada de cada pagina a la
 * vista. Al pasar de una a otra, la viva se coloca encima de la nueva: como debajo ya estaba su imagen, no parpadea.
 *
 * El lienzo es EL MISMO que guarda el taller (se cuelga aqui, no se copia): enseñar una pagina no cuesta memoria.
 */
import React, { useLayoutEffect, useRef } from 'react';
import { sitioDe } from '../utils/lecturaSeguida';

const Hoja = React.memo(function Hoja({ taller, pagina, rotacion, sitio, ancho, alto, onElegir }) {
  const caja = useRef(null);
  useLayoutEffect(() => {
    const poner = () => {
      const lienzo = taller.hoja(pagina, rotacion)?.lienzo;
      if (lienzo) {
        if (caja.current && caja.current.firstChild !== lienzo) caja.current.replaceChildren(lienzo);
        return;
      }
      // Aun sin dibujar: su miniatura, si la hay, estirada. Se copia: la original es de la lista de paginas.
      const mini = !rotacion && taller.mini(pagina);
      if (!mini || !caja.current || caja.current.firstChild) return;
      const copia = document.createElement('canvas');
      copia.width = mini.width; copia.height = mini.height;
      copia.getContext('2d').drawImage(mini, 0, 0);
      caja.current.replaceChildren(copia);
    };
    poner();
    return taller.alHaberHoja((p, r) => { if (p === pagina && r === rotacion) poner(); });
  }, [taller, pagina, rotacion]);
  return (
    <div ref={caja} className="pdf-hoja-vecina" data-hoja={pagina} onMouseEnter={() => onElegir(pagina)} onMouseDown={() => onElegir(pagina)}
      style={{ ...sitio, width: `calc(${ancho}px * var(--e))`, height: `calc(${alto}px * var(--e))` }} />
  );
}, (a, b) => a.taller === b.taller && a.pagina === b.pagina && a.rotacion === b.rotacion && a.ancho === b.ancho
  && a.alto === b.alto && a.sitio.top === b.sitio.top && a.onElegir === b.onElegir);

export default function HojasDelDocumento({ taller, disposicion, medidaDe, tramo, rotacion, onElegir, encima }) {
  if (!taller || !disposicion) return null;
  const paginas = [];
  for (let p = Math.max(1, tramo[0]); p <= Math.min(disposicion.total, tramo[1]); p++) paginas.push(p);
  return paginas.map((p) => {
    const m = medidaDe(p);
    const sitio = sitioDe(disposicion, p, m);
    return (
      <React.Fragment key={p}>
        <Hoja taller={taller} pagina={p} rotacion={rotacion} sitio={sitio} ancho={m.width} alto={m.height} onElegir={onElegir} />
        <div className="pdf-encima-vecina" style={{ ...sitio, width: `calc(${m.width}px * var(--e))`, height: `calc(${m.height}px * var(--e))` }}>
          {encima(p)}
        </div>
      </React.Fragment>
    );
  });
}
