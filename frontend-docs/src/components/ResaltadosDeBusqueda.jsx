/** Los rectangulos de lo encontrado en una pagina (ver `resaltesDe` en PDFViewer). Van por encima de las teselas (9 > 8). */
import React from 'react';

export function Resaltados({ lista }) {
  return lista.map(h => (
    <div key={h.key} data-hallazgo={h.active || undefined} style={{
      position: 'absolute', pointerEvents: 'none', zIndex: 9,
      left: h.left, top: h.top, width: h.width, height: h.height,
      transform: h.transform, transformOrigin: '0 100%',
      background: h.active ? 'rgba(249,238,218,0.55)' : 'rgba(249,238,218,0.38)',
      outline: h.active ? '1px solid #d97757' : 'none', borderRadius: 2,
    }} />
  ));
}
