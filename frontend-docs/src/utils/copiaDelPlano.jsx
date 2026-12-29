/**
 * LA COPIA PARA LLEVAR A OBRA (29-dic-2026, docs/archivos/38): el mismo PDF con las marcas que se ven y un pie que dice qué
 * versión es, en qué estado está y quién la sacó y cuándo. El original no se toca: pdf.js le AÑADE una anotación por hoja.
 * Todo pasa en el navegador; al servidor no se le pide nada.
 */
import React from 'react';
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import PdfToolsOverlay from '../components/PdfToolsOverlay';
import { fuentesListas } from '../../../design/ui/medirTexto.js';
import { dibujoDelSvg, inversa } from './svgAPdf';

const SELLO = 13;                 // AnnotationEditorType.STAMP de pdf.js
const LADO_EN_PANTALLA = 1400;    // las marcas salen con el tamaño que tienen con la hoja entera en un monitor
const nada = () => {};

/** Lo que mide la letra del pie, en puntos de la hoja: se lee en un A4 y en un A1 impreso a la mitad. */
export const letraDelPie = (ladoMayor) => Math.min(16, Math.max(6.5, ladoMayor * 0.0062));

/** Las hojas que llevan alguna marca o algún pin. */
export function hojasConMarcas(datos) {
  const hojas = new Set((datos?.markups || []).map(m => m.page));
  for (const o of datos?.obsPlano || []) if (o.pin && o.estado !== 'Anulado') hojas.add(o.pin.pagina);
  return hojas;
}

function dibujarPie({ w, h, letra, aviso, texto }) {
  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} style={{ position: 'absolute', left: 0, top: 0 }} fontFamily="Helvetica, Arial, sans-serif">
      <rect x={0} y={h - letra * 1.7} width={w} height={letra * 1.7} fill="#ffffff" fillOpacity="0.88" />
      {aviso && <text x={letra * 1.2} y={h - letra * 0.55} fontSize={letra} fontWeight="700" fill="#8a4b12">{aviso}</text>}
      <text x={letra * 1.2} y={h - letra * 0.55} fontSize={letra} fill="#333330">{texto}</text>
    </svg>
  );
}

/** Coloca el pie: el texto detrás del aviso y, si no caben a lo ancho, los dos más pequeños. */
function ajustarPie(svg, w, letra) {
  const textos = [...svg.querySelectorAll('text')], hueco = letra * 0.8;
  const anchos = textos.map(t => t.getComputedTextLength());
  const k = Math.min(1, (w - letra * 2.4) / (anchos.reduce((s, a) => s + a, 0) + hueco * (textos.length - 1)));
  let x = letra * 1.2;
  textos.forEach((t, i) => { t.setAttribute('x', x); t.setAttribute('font-size', letra * k); x += (anchos[i] + hueco) * k; });
}

/**
 * Los bytes del PDF con las marcas y el pie. `pie`: { aviso, texto } de `pieDeLaCopia`. `alAvanzar(hechas, total)`.
 * Si algo falla, lanza: nunca se entrega una copia sin marcas como si las llevara.
 */
export async function copiaConMarcas({ pdf, datos, pie, quien, versionDeLasMarcas = null, versionVigente = null, alAvanzar = nada }) {
  await fuentesListas();
  const conMarcas = hojasConMarcas(datos);
  const caja = document.createElement('div');
  caja.setAttribute('aria-hidden', 'true');
  caja.style.cssText = 'position:fixed;left:-30000px;top:0;contain:strict;';
  document.body.appendChild(caja);
  const raiz = createRoot(caja);
  const claves = [];
  try {
    for (let p = 1; p <= pdf.numPages; p++) {
      const hoja = await pdf.getPage(p);
      const puntos = hoja.getViewport({ scale: 1 });
      const escala = LADO_EN_PANTALLA / Math.max(puntos.width, puntos.height);
      const vp = hoja.getViewport({ scale: escala });
      const w = vp.width, h = vp.height, letra = letraDelPie(Math.max(puntos.width, puntos.height)) * escala;
      caja.style.width = `${w}px`; caja.style.height = `${h}px`;
      flushSync(() => raiz.render(
        <React.Fragment key={p}>
          {conMarcas.has(p) && (
            <PdfToolsOverlay vpInfo={{ vp, w, h }} page={p} nodeId={null} datos={datos} tool="pan" setTool={nada} userName={quien}
              versionDeLasMarcas={versionDeLasMarcas} versionVigente={versionVigente} />
          )}
          {dibujarPie({ w, h, letra, aviso: pie.aviso, texto: pdf.numPages > 1 ? `${pie.texto} · hoja ${p} de ${pdf.numPages}` : pie.texto })}
        </React.Fragment>,
      ));
      const svgs = [...caja.children];
      ajustarPie(svgs[svgs.length - 1], w, letra);
      const opacidades = [];
      const dibujo = svgs.map(s => dibujoDelSvg(s, opacidades)).join('\n');
      const clave = `pdfjs_internal_editor_alephia_${p}`;
      claves.push(clave);
      pdf.annotationStorage.setValue(clave, {
        annotationType: SELLO, pageIndex: p - 1, rect: [...hoja.view], rotation: 0, user: `ALEPHIA · ${quien}`, date: new Date(),
        alephia: { opacidades, dibujo: `q ${inversa(vp.transform).map(v => v.toFixed(6)).join(' ')} cm\n${dibujo}\nQ` },
      });
      if (p % 20 === 0) { alAvanzar(p, pdf.numPages); await new Promise(r => setTimeout(r)); }
    }
    return await pdf.saveDocument();
  } finally {
    claves.forEach(c => pdf.annotationStorage.remove(c));
    raiz.unmount();
    caja.remove();
  }
}
