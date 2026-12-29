/**
 * IMPRIMIR Y DESCARGAR (29-dic-2026, docs/archivos/38): cada botón pregunta QUÉ sale, la copia con las marcas y el pie o el
 * original tal cual. Son dos cosas distintas: solo el original conserva la huella registrada. Sin `opciones`, hace `alPulsar`.
 */
import React, { useRef, useState } from 'react';
import useCapa from '../../../design/ui/useCapa.js';

export default function SalidaDelPlano({ titulo, icono, ocupado, opciones = null, alPulsar }) {
  const [abierto, setAbierto] = useState(false);
  const raiz = useRef(null);
  useCapa(abierto, { nivel: 2, contiene: (t) => !!raiz.current?.contains(t), cerrar: () => setAbierto(false) });
  return (
    <span ref={raiz} className="pdf-salida">
      <button type="button" className="pdf-ico" title={titulo} aria-haspopup={opciones ? 'menu' : undefined}
        aria-expanded={opciones ? abierto : undefined} disabled={ocupado} onClick={() => (opciones ? setAbierto(a => !a) : alPulsar())}>{icono}</button>
      {abierto && (
        <div className="pdf-salida__menu" role="menu" aria-label={titulo}>
          {opciones.map(o => (
            <button key={o.nombre} type="button" role="menuitem" onClick={() => { setAbierto(false); o.hacer(); }}>
              <b>{o.nombre}</b><small>{o.detalle}</small>
            </button>
          ))}
        </div>
      )}
    </span>
  );
}
