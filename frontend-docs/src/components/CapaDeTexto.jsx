/**
 * EL TEXTO Y LOS ENLACES DE LA HOJA QUE SE MIRA (24-dic-2026, docs/archivos/33).
 *
 * TEXTO: el que el PDF ya trae, transparente y colocado encima del dibujo, para poder seleccionarlo y copiarlo. Solo en
 * documentos: en un plano, arrastrar es mover la hoja. Un PDF escaneado no trae texto y no se puede copiar nada de el.
 *
 * ENLACES: los del propio PDF, a otra pagina o a una web. En el lector de antes no hacian nada.
 *
 * Todo mide en funcion de `--e` (la escala), asi que acompaña al zoom sin volver a construirse.
 */
import React, { useEffect, useRef, useState } from 'react';
import { pdfjsLib } from '../utils/pdfjs';

const ESPERA_MS = 180;     // al pasar paginas deprisa no se construye la capa de cada una

const paginaDelDestino = async (pdf, destino) => {
  const d = typeof destino === 'string' ? await pdf.getDestination(destino) : destino;
  if (!Array.isArray(d) || d[0] == null) return null;
  return typeof d[0] === 'number' ? d[0] + 1 : (await pdf.getPageIndex(d[0])) + 1;
};
const DE_ACCION = { NextPage: (p) => p + 1, PrevPage: (p) => p - 1, FirstPage: () => 1, LastPage: (p, n) => n };

export default function CapaDeTexto({ pdf, pagina, rotacion, conTexto, activa, onIrAPagina }) {
  const caja = useRef(null);
  const [enlaces, setEnlaces] = useState({ de: '', lista: [] });
  const clave = `${pagina}:${rotacion}`;

  useEffect(() => {
    if (!pdf) return undefined;
    let vivo = true, capa = null;
    const donde = caja.current;
    const reloj = setTimeout(async () => {
      try {
        const page = await pdf.getPage(pagina);
        const viewport = page.getViewport({ scale: 1, rotation: ((page.rotate || 0) + rotacion) % 360 });
        const [texto, anotaciones] = await Promise.all([
          conTexto ? page.getTextContent() : null, page.getAnnotations({ intent: 'display' }),
        ]);
        if (!vivo) return;
        const lista = [];
        for (const a of anotaciones) {
          if (a.subtype !== 'Link' || !a.rect) continue;
          const accion = DE_ACCION[a.action];
          if (!a.url && !a.dest && !accion) continue;
          const [x0, y0, x1, y1] = viewport.convertToViewportRectangle(a.rect);
          lista.push({
            id: a.id, url: a.url || null, destino: a.dest || null, a: accion ? accion(pagina, pdf.numPages) : null,
            sitio: {
              left: `${(Math.min(x0, x1) / viewport.width) * 100}%`, top: `${(Math.min(y0, y1) / viewport.height) * 100}%`,
              width: `${(Math.abs(x1 - x0) / viewport.width) * 100}%`, height: `${(Math.abs(y1 - y0) / viewport.height) * 100}%`,
            },
          });
        }
        setEnlaces({ de: clave, lista });
        if (texto?.items.length && donde) {
          capa = new pdfjsLib.TextLayer({ textContentSource: texto, container: donde, viewport });
          await capa.render();
        }
      } catch (e) {
        if (vivo && e?.name !== 'AbortException') console.warn('[lector] hoja sin capa de texto:', e);
      }
    }, ESPERA_MS);
    return () => {
      vivo = false;
      clearTimeout(reloj);
      try { capa?.cancel(); } catch { /* ya habia terminado */ }
      donde?.replaceChildren();
    };
  }, [pdf, pagina, rotacion, conTexto, clave]);

  const ir = async (e, enlace) => {
    e.preventDefault();
    const p = enlace.a || await paginaDelDestino(pdf, enlace.destino).catch(() => null);
    if (p) onIrAPagina(p);
  };
  return (
    <div className="pdf-capa-texto" style={{ pointerEvents: activa ? undefined : 'none' }} data-inerte={activa ? undefined : ''}>
      <div ref={caja} className="textLayer" />
      {enlaces.de === clave && enlaces.lista.map((l) => (
        <a key={l.id} className="pdf-enlace" style={l.sitio} href={l.url || '#'} title={l.url || 'Ir a esa página'}
          target={l.url ? '_blank' : undefined} rel="noopener noreferrer"
          onClick={l.url ? undefined : (e) => ir(e, l)} aria-label={l.url || 'Enlace a otra página'} />
      ))}
    </div>
  );
}
