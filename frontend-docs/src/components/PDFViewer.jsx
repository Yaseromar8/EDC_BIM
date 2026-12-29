// frontend-docs/src/components/PDFViewer.jsx
// ═══════════════════════════════════════════════════════════════
// FACADE PATTERN: Visor PDF profesional basado en Mozilla PDF.js
// Modo: Single-Page (100% Zoom, Scroll-Zoom, Click-Pan)
// ═══════════════════════════════════════════════════════════════
import React, { useRef, useEffect, useLayoutEffect, useState, useCallback, useMemo } from 'react';
import { pdfjsLib, abrirPdf } from '../utils/pdfjs';
import { pedirUrlFirmada } from '../utils/urlFirmada';
import toast from 'react-hot-toast';
import PdfToolsOverlay, { COLORS } from './PdfToolsOverlay';
import SelloEscritorio from './SelloEscritorio';
import SalidaDelPlano from './SalidaDelPlano';
import { API } from '../utils/helpers';
import { apiFetch } from '../utils/apiFetch';
import { tiraEstaAbierta, recordarTira } from '../utils/tiraDocumentos';
import { urlsDeMiniaturas, urlDeVistaPrevia } from '../utils/colaMiniaturas';
import { ventanasDeLaHoja } from '../utils/ventanasDelPdf';
import { ventanasConEscala } from '../utils/escalasDelPlano';
import { urlDePdfCortado } from '../utils/pdfCompleto';
import { planDeVecinas } from '../utils/vecinasDelLector';
import { tallerDe, hojasQueAdelantar, registroVigente, soloLoQueCae, pincel, ANCHO_DE_MINIATURA } from '../utils/tallerDeHojas';
import { aplanarIndice, modoDelDocumento } from '../utils/lectorDePlanos';
import { aguja, textoSeguido, buscarEnPdf } from '../utils/buscarEnPdf';
import { lecturaInicial, escalaMaxima, sitioDe, cajaDe } from '../utils/lecturaSeguida';
import { useLecturaSeguida } from '../hooks/useLecturaSeguida';
import HojasDelDocumento from './HojasDelDocumento';
import CapaDeVecina from './CapaDeVecina';
import { actualesDelIndice } from '../utils/indiceDelPdf';
import { Resaltados } from './ResaltadosDeBusqueda';
import CapaDeTexto from './CapaDeTexto';
import { marcaDeLaDireccion } from '../utils/marcasConEnlace';
import CapaMosaico from './CapaMosaico';
import IconoModulo from './IconoModulo';
import { fuenteRemota, adelantarMosaico } from '../utils/mosaicoRemoto';
import {
  PASO_DE_TECLADO, pasoDeRueda, suavizar, limitesDeZoom, objetivoDelZoom,
  puntoParaElZoom, desfaseDelPunto,
  DURACION_DE_HOJA_ENTERA_MS, vistaDeHojaEntera, vistaIntermedia,
  areaDelDetalle, detalleSigueValiendo,
} from '../utils/navegacionLector';
import useSeleccionDelLector from '../utils/useSeleccionDelLector';
import { ContextoDelLector } from '../utils/contextoDelLector';
import { vistaDePdf, encuadreDePdf } from '../utils/vistaDeApertura';
import { colorAlAzar } from '../../../design/incidencias/reglas.js';
import './PDFViewer.css';

// El worker y los recursos de pdf.js se configuran en un solo sitio.

// ----------------------------------------------------------------------
// Sub-componente para renderizar Miniaturas en el Sidebar
// ----------------------------------------------------------------------
// Techo de resolución del canvas (~16 MP). Sin esto, un plano A0 a 8× con
// devicePixelRatio 2 pedía cientos de megapíxeles: el navegador se arrodilla.
const MAX_CANVAS_PIXELS = 16_000_000;
// El detalle nitido de lo visible (ver dibujarDetalle) tiene su propio
// presupuesto. Lo visible de una pantalla normal cabe con margen (1920 × 1080
// al 125 % son 3,2 MP), y con la hoja entera al tope (16) y el bufer del
// detalle (8) el pico se queda en 32 MP, el mismo que ya tenia el doble bufer.
const PIXELES_DEL_DETALLE = 8_000_000;

// `?mosaico=0` en la direccion apaga las teselas (docs/archivos/15): para
// comparar con el lector de siempre sin tocar nada mas.
const MOSAICO_APAGADO = (() => {
  try { return new URLSearchParams(window.location.search).get('mosaico') === '0'; } catch { return false; }
})();

const THUMB_W = ANCHO_DE_MINIATURA;
const THUMB_PLACEHOLDER_H = 181; // alto aprox. A4 → reserva espacio y evita saltos de scroll

// La dibuja el TALLER del documento (utils/tallerDeHojas.js): de una en una, cuando el lector esta quieto, y gratis si
// la hoja ya se dibujo. Antes cada una dibujaba su hoja completa por su cuenta, todas a la vez y compitiendo con la que
// se mira. `memo`: en un informe de 828 paginas, cada paso de zoom volvia a calcular las 828.
const Thumbnail = React.memo(function Thumbnail({ pdf, pageNum, isActive, onIr }) {
  const canvasRef = useRef(null);
  const hostRef = useRef(null);
  const [visible, setVisible] = useState(() => typeof IntersectionObserver === 'undefined');
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const el = hostRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return undefined;
    // Entra y SALE: la que pasa de largo al desplazar la lista deja de pedirse.
    const io = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting), { rootMargin: '400px 0px' });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    const taller = visible && !ready ? tallerDe(pdf) : null;
    if (!taller) return undefined;
    taller.pedirMini(pageNum, (mini) => {
      const canvas = canvasRef.current;
      if (!canvas || !mini.width) return;
      canvas.width = mini.width;
      canvas.height = mini.height;
      canvas.style.width = `${THUMB_W}px`;
      canvas.style.height = `${(THUMB_W * mini.height) / mini.width}px`;
      canvas.getContext('2d').drawImage(mini, 0, 0);
      setReady(true);
    });
    return () => taller.olvidarMini(pageNum);
  }, [visible, ready, pdf, pageNum]);

  const onClick = () => onIr(pageNum);
  return (
    <div
      ref={hostRef}
      data-thumb-page={pageNum}
      data-lista={ready || undefined}
      role="button"
      tabIndex={0}
      aria-current={isActive ? 'page' : undefined}
      aria-label={`Ir a la página ${pageNum}`}
      onClick={onClick}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          onClick();
        }
      }}
      style={{
        display: 'flex', flexDirection: 'column', alignItems: 'center',
        padding: '12px 0', cursor: 'pointer',
        background: isActive ? '#f1f0e8' : 'transparent',
        borderBottom: '1px solid #e8e6dc',
        transition: 'background 0.2s'
      }}
    >
      <div style={{
        boxShadow: isActive ? '0 0 0 2px var(--accent)' : '0 2px 5px rgba(0,0,0,0.2)',
        background: '#fff', padding: 2, borderRadius: 2,
        // Reserva el espacio antes de dibujar: la lista no "salta" al hacer scroll.
        minHeight: ready ? undefined : THUMB_PLACEHOLDER_H,
        width: THUMB_W + 4,
        display: 'flex', alignItems: 'center', justifyContent: 'center',
      }}>
        <canvas ref={canvasRef} style={ready ? undefined : { display: 'none' }} />
      </div>
      <span style={{ fontSize: 12, color: '#52524d', marginTop: 8, fontVariantNumeric: 'tabular-nums', fontWeight: isActive ? 600 : 400 }}>
        {pageNum}
      </span>
    </div>
  );
});


// ── EL CATÁLOGO DE HERRAMIENTAS, AGRUPADO POR LO QUE HACE ───────────────
// Once iconos en fila plana no se leen: hay que buscarlos uno a uno. En
// grupos —navegar, medir, anotar, borrar— la mano va sola. Cada uno lleva su
// PISTA, que se enseña cuando está activo en vez de un letrero permanente.
// El estuche (LDA-1 E1) dice el nombre de cada grupo como se dice en obra.
const TITULO_DE_GRUPO = { navegar: 'Ver', medir: 'Medir', anotar: 'Marcar' };

const GRUPOS_DE_HERRAMIENTAS = [
  { nombre: 'navegar', items: [
    { id: 'pan', etiqueta: 'Mover', title: 'Navegar: arrastra para mover, rueda para acercar',
      icon: <><path d="M9 11V6a1.6 1.6 0 0 1 3.2 0v5"/><path d="M12.2 11V4.8a1.6 1.6 0 0 1 3.2 0V11"/><path d="M15.4 11.4V7.6a1.6 1.6 0 0 1 3.2 0V15a6 6 0 0 1-6 6h-1.3a5 5 0 0 1-3.7-1.7L5 15.6a1.6 1.6 0 0 1 2.4-2.1L9 15"/></>,
      hint: 'Arrastra para mover el plano · rueda para acercar' } ] },
  { nombre: 'medir', items: [
    { id: 'measure', etiqueta: 'Medir', title: 'Medir distancia',
      icon: <><path d="M4 7v10M20 7v10"/><path d="M4 12h16"/><path d="m7 9.5-3 2.5 3 2.5M17 9.5l3 2.5-3 2.5"/></>,
      hint: 'Clic por puntos · doble clic termina la medición' },
    { id: 'area', etiqueta: 'Área', title: 'Medir área',
      icon: <><path d="M5 7 14 4l6 7-4 9H6z"/><path d="M4 6h2v2H4zM13 3h2v2h-2zM19 10h2v2h-2zM15 19h2v2h-2zM5 19h2v2H5z" fill="currentColor" stroke="none"/></>,
      hint: 'Clic en cada vértice · doble clic cierra el área' } ] },
  // «Contar» salió del estuche el 2-nov-2026: su sitio es la INCIDENCIA (abajo). Los conteos que ya existan se
  // siguen viendo y se pueden borrar; solo no se crean nuevos.
  { nombre: 'anotar', items: [
    { id: 'cloud', etiqueta: 'Nube', title: 'Nube de revisión',
      // La nube de revisión de siempre: un rectángulo de festones iguales (3 × 2), grandes para que se lean a 18 px.
      icon: <path d="M4.5 7a2.5 2.5 0 0 1 5 0a2.5 2.5 0 0 1 5 0a2.5 2.5 0 0 1 5 0a2.5 2.5 0 0 1 0 5a2.5 2.5 0 0 1 0 5a2.5 2.5 0 0 1-5 0a2.5 2.5 0 0 1-5 0a2.5 2.5 0 0 1-5 0a2.5 2.5 0 0 1 0-5a2.5 2.5 0 0 1 0-5z"/>,
      hint: 'Clic en una esquina y clic en la opuesta' },
    { id: 'cloudpoly', etiqueta: 'Nube poligonal', title: 'Nube de revisión poligonal',
      icon: <path d="M5 8a2.4 2.4 0 0 1 4.3-1.6A2.4 2.4 0 0 1 14 5.6a2.4 2.4 0 0 1 4.4 1.9a2.4 2.4 0 0 1 .8 4.6a2.4 2.4 0 0 1-2.3 3.9a2.4 2.4 0 0 1-4.3 2.4a2.4 2.4 0 0 1-4.5-.6A2.4 2.4 0 0 1 5 13.4a2.4 2.4 0 0 1 0-5.4z"/>,
      hint: 'Clic en cada vértice · doble clic cierra la nube' },
    { id: 'arrow', etiqueta: 'Flecha', title: 'Flecha',
      icon: <><path d="M5 19 18 6"/><path d="M18 6h-6.5M18 6v6.5"/></>,
      hint: 'Clic en el origen y clic en la punta' },
    { id: 'text', etiqueta: 'Texto', title: 'Texto',
      icon: <><path d="M4 4h16v16H4z" strokeDasharray="2 2"/><path d="M8.5 8.5h7M12 8.5v7.5"/></>,
      hint: 'Clic donde quieras escribir' } ] },
  // FOTO y SELLO (16-oct-2026, docs/ux/ACC_LECTOR_MARCAS_FOTO_REFERENCIA.md). Las REFERENCIAS no son una
  // herramienta: cualquier marca las lleva desde su panel (clic sobre ella con «Mover»).
  { nombre: 'evidencia', items: [
    // LA INCIDENCIA EN LA HOJA (2-nov-2026, docs/archivos/21), como ACC: clic donde está el problema → un pin numerado
    // con el color de su estado y el panel lateral para levantarla. El pin vive en la incidencia (su evidencia del
    // plano), no es una marca: no se edita como una nube ni se publica aparte.
    { id: 'issue', etiqueta: 'Incidencia', title: 'Incidencia: clic donde está el problema',
      icon: null, hint: 'Clic donde está el problema · se abre el panel para levantar la incidencia' },
    { id: 'photo', etiqueta: 'Foto', title: 'Foto: marca dónde se tomó y súbela o elígela de la obra',
      icon: <><path d="M4 8h3l1.6-2.2h6.8L17 8h3v11H4z"/><circle cx="12" cy="13" r="3.4"/></>,
      hint: 'Clic donde se tomó la foto · luego súbela o elígela de la obra' },
    { id: 'stamp', etiqueta: 'Sello', title: 'Sello de revisión (no cambia el estado del documento)',
      icon: <><path d="M9.5 4h5l-1 6h-3z"/><path d="M5 13h14v3.5H5z"/><path d="M6 20h12"/></>,
      hint: 'Clic donde va el sello · eliges estado, título y comentario' } ] },
  { nombre: 'borrar', items: [
    { id: 'erase', etiqueta: 'Borrar marca', title: 'Borrar una marca: clic sobre ella',
      icon: <><path d="m5.5 14.5 8-8a1.5 1.5 0 0 1 2.1 0l3.4 3.4a1.5 1.5 0 0 1 0 2.1L12.5 18.5H9.5l-4-4z"/><path d="m9.5 10.5 5 5"/><path d="M12.5 18.5H20"/></>,
      hint: 'Clic sobre una anotación para borrarla' } ] },
];

// El estuche estándar (16-oct-2026): Mover · Medir · Área · Contar · Nube · Flecha · Texto · Foto · Sello · Borrar marca.
// La ESCALA ya no es un botón: Medir y Área la piden la primera vez (PdfToolsOverlay) y se puede cambiar
// desde allí. Marco y Lápiz salen del estuche; las marcas que ya existan de esos tipos se siguen viendo.
const HINTS = {
  ...Object.fromEntries(GRUPOS_DE_HERRAMIENTAS.flatMap(g => g.items.map(t => [t.id, t.hint]))),
  calibrate: 'Marca dos puntos de una distancia conocida y escríbela',
};

// EL ESTUCHE COMPACTO (29-oct-2026, docs/ux/ESTUCHE_COMPACTO.md). El dueño, con la barra de ACC al lado: «el
// nuestro parece herramientas para niños». Columna estrecha de iconos sobre Dark 12, como el mando inferior;
// las variantes de una misma familia van en un desplegable (el triángulo de la esquina) que recuerda la
// última usada, y el nombre con su tecla sale al pasar el ratón. Lo activo en naranja: en la paleta oficial
// (D-24) es el «indicador activo». «Borrar marca» sale del estuche: se elige la marca y se pulsa Supr (o la
// papelera de su panel). Las herramientas son las mismas de arriba; solo cambia cómo se ofrecen.
const HERRAMIENTA = Object.fromEntries(GRUPOS_DE_HERRAMIENTAS.flatMap(g => g.items).map(t => [t.id, t]));
// LOS ICONOS DEL ESTUCHE SON LOS DEL JUEGO OFICIAL (2-nov-2026, design/iconos/iconos-obra.json, grupo «Lector»):
// retícula 24, trazo 1,5, puntas redondas, dibujados a 20 px. Antes eran propios, a 18 px con trazo 1,6: líneas de
// 1,2 px que el navegador emborronaba (el dueño: «los botones los veo pixelados»).
const ICONO_DE = {
  pan: 'seleccionar', measure: 'distancia', area: 'area', count: 'contar', cloud: 'nube', cloudpoly: 'nube-poligonal',
  arrow: 'flecha', text: 'texto', stamp: 'sello', photo: 'marca-foto', erase: 'borrar-marca', issue: 'incidencia-nueva',
};
const IconoDeHerramienta = ({ id, tamano = 20 }) => (ICONO_DE[id]
  ? <IconoModulo nombre={ICONO_DE[id]} tamano={tamano} />
  : <svg width={tamano} height={tamano} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5"
      strokeLinecap="round" strokeLinejoin="round">{HERRAMIENTA[id]?.icon}</svg>);
const NOMBRE_COMPACTO = { pan: 'Seleccionar y mover', measure: 'Distancia' };
const nombreDe = (id) => NOMBRE_COMPACTO[id] || HERRAMIENTA[id]?.etiqueta || id;
const TECLA = { pan: 'V', measure: 'M', area: 'A', cloud: 'C', cloudpoly: 'N', arrow: 'F', text: 'T', stamp: 'S', photo: 'P', issue: 'I' };
const HERRAMIENTA_POR_TECLA = Object.fromEntries(Object.entries(TECLA).map(([id, k]) => [k.toLowerCase(), id]));
const ESTUCHE_COMPACTO = [
  [{ grupo: 'ver', variantes: ['pan'] }],
  [{ grupo: 'medir', nombre: 'Medir', variantes: ['measure', 'area'] },
    { grupo: 'marcar', nombre: 'Marcar', variantes: ['cloud', 'cloudpoly', 'arrow'] },
    { grupo: 'texto', variantes: ['text'] }],
  [{ grupo: 'incidencia', variantes: ['issue'] }, { grupo: 'sello', variantes: ['stamp'] }, { grupo: 'foto', variantes: ['photo'] }],
];

// ----------------------------------------------------------------------
// Visor Principal
// ----------------------------------------------------------------------
// UNA MINIATURA DE OTRO DOCUMENTO DE LA CARPETA.
//
// El servidor rasteriza y CACHEA la primera pagina (?thumb=1), asi que esto
// es una imagen pequena. Se pide con apiFetch y se vuelve un blob local: una
// etiqueta <img> no puede mandar la cabecera de sesion, y meter el token en
// la direccion es justo el defecto que se corrigio en el menu del clic
// derecho. Y se pide SOLO cuando entra en pantalla (IntersectionObserver):
// una carpeta con 100 planos no baja 100 miniaturas de golpe.
// EL GIRO REAL DE LA HOJA = el que trae el plano + el que pidio el usuario.
//
// En pdf.js, `getViewport({ rotation })` NO SUMA la rotacion: la SUSTITUYE.
// Si no se le pasa nada usa la de la pagina (`page.rotate`), que es la
// correcta. El lector le pasaba siempre su propio contador -- que arranca en
// 0 -- y con eso DESCARTABA la rotacion que el plano lleva dentro.
//
// La mayoria de laminas de obra se autoran como hoja vertical con /Rotate 90,
// no como hoja apaisada. Por eso un A3 apaisado se abria de pie. La prueba de
// que la causa era esta y no otra: la miniatura de la tira SI salia bien,
// porque su viewport se pide sin rotacion y hereda la de la pagina.
const giroDeLaHoja = (page, giroPedido) =>
  (((page && page.rotate) || 0) + (giroPedido || 0)) % 360;

// LA FORMA DE LA PRIMERA HOJA (¿mas ancha que alta?), una vez por documento: de ella sale si se lee como plano o como
// informe, y hay que saberlo ANTES de encuadrar.
const _forma = new WeakMap();
const formaDelDocumento = async (pdf) => {
  if (!_forma.has(pdf)) {
    try {
      const p1 = await pdf.getPage(1);
      const v = p1.getViewport({ scale: 1 });
      _forma.set(pdf, v.width > v.height);
    } catch { return null; }
  }
  return _forma.get(pdf);
};

// La escala de «Ajustar a pagina» y «a ancho» para una hoja de esa medida, con 32 px de aire por lado.
const escalaDeEncuadre = (modo, base, cont) => {
  const aLoAncho = (cont.clientWidth - 64) / base.width, aLoAlto = (cont.clientHeight - 64) / base.height;
  return Math.max(0.2, modo === 'width' ? aLoAncho : Math.min(aLoAncho, aLoAlto));
};

// ───────────────────────────────────────────────────────────────────────────
// LOS ULTIMOS DOCUMENTOS ABIERTOS, EN MEMORIA
//
// Reabrir un plano ya visto volvia a tardar lo mismo que la primera vez. Los
// BYTES ya no se bajaban (eso lo resuelve la cache del navegador), pero al
// cerrar el documento se liberaba, asi que pdf.js tenia que INTERPRETARLO
// entero otra vez -- y eso es lo que se sentia.
//
// DOS documentos como tope, no mas. Un plano A1 no es un fichero de texto y
// este mes ya hubo un aviso de memoria por guardar cosas grandes sin pensar;
// el tope se eligio midiendo (ver el commit), no a ojo.
//
// Ademas hay FRENO POR PRESION: antes de guardar se mira cuanta memoria queda
// libre y, si el navegador va justo, se vacia el almacen en vez de crecer. Un
// visor que se queda sin memoria es peor que uno que tarda dos segundos.
// TRES documentos: el que miras, el anterior y el siguiente. Medido: ~13 MB
// cada uno, asi que son unos 40 MB. Con dos, volver atras una lamina obligaba
// a interpretarla otra vez -- y revisar una carpeta es ir y venir, no avanzar
// en linea recta.
const CACHE_MAX_DOCS = 3;
const _docsAbiertos = new Map();          // url -> documento de pdf.js

function _memoriaApretada() {
  try {
    const m = performance && performance.memory;
    if (!m || !m.jsHeapSizeLimit) return false;
    return m.usedJSHeapSize / m.jsHeapSizeLimit > 0.7;
  } catch { return false; }   // navegador que no lo expone: se sigue normal
}

function _soltarDocumento(pdf) {
  tallerDe(pdf)?.cerrar();
  try { pdf && pdf.destroy(); } catch { /* ya liberado */ }
}

function documentoEnCache(url) {
  return url ? _docsAbiertos.get(url) || null : null;
}

// EL QUE SE ESTA MIRANDO NO SE SUELTA NUNCA. Al preparar una vecina con la memoria justa se vaciaba el almacen
// entero, tambien el documento abierto: su siguiente zoom o cambio de pagina fallaba con el documento destruido.
let _docALaVista = null;

function guardarDocumento(url, pdf) {
  if (!url || !pdf) return;
  if (_memoriaApretada()) {
    for (const [u, viejo] of _docsAbiertos) {
      if (viejo === _docALaVista) continue;
      _soltarDocumento(viejo);
      _docsAbiertos.delete(u);
    }
    if (pdf !== _docALaVista) _soltarDocumento(pdf);
    console.warn('[PDFViewer] memoria justa: se vacia el almacen de documentos');
    return;                                // ni siquiera se guarda este
  }
  _docsAbiertos.delete(url);               // reinsertar = pasa a ser el mas reciente
  _docsAbiertos.set(url, pdf);
  while (_docsAbiertos.size > CACHE_MAX_DOCS) {
    const masViejo = [..._docsAbiertos.keys()].find((u) => _docsAbiertos.get(u) !== _docALaVista);
    if (masViejo === undefined) break;
    _soltarDocumento(_docsAbiertos.get(masViejo));
    _docsAbiertos.delete(masViejo);
  }
}

// Lo que mide el banco de pruebas. No se usa en la aplicacion.
if (typeof window !== 'undefined') window.__alephiaDocsEnCache = () => _docsAbiertos.size;

// LA MARCA QUE ESPERA. Una sola definicion para los dos momentos en que se
// ve --la primera apertura y el salto de lamina-- porque son la MISMA espera
// y verlas distintas es lo que hacia pensar que cargaba dos veces.
//
// Sin tarjeta ni texto: el dueno pidio «solo el logo». El aro dice el estado
// y solo se llena cuando hay algo real que medir (la descarga); en las otras
// fases gira, que es decir «trabajando» sin fingir un porcentaje.
function MarcaEsperando({ porcentaje = null }) {
  // NADA DE GIRAR POR GIRAR.
  //
  // El aro daba vueltas mientras no habia nada que medir, y al cambiar de fase
  // se reiniciaba: un movimiento que no significaba nada y encima incoherente.
  // El dueno lo dijo claro -- «que vaya ese efecto, o simplemente el
  // porcentaje». Asi que el aro ES el porcentaje: la unica fase medible es la
  // descarga, y es justo la que se enseña.
  //
  // Mientras aun no hay cifra (los primeros milisegundos, pidiendo el permiso
  // de lectura) el aro se queda vacio y solo la marca respira. Quieto no
  // miente; girando, si.
  const hay = porcentaje !== null && porcentaje >= 0;
  const VUELTA = 2 * Math.PI * 40;
  return (
    <div className="pdf-marca-espera" role="status" aria-live="polite">
      <svg className="pdf-marca-aro" viewBox="0 0 96 96" aria-hidden="true">
        <circle className="pdf-marca-pista" cx="48" cy="48" r="40" />
        {hay && (
          <circle className="pdf-marca-trazo" cx="48" cy="48" r="40"
            style={{ strokeDasharray: VUELTA,
                     strokeDashoffset: VUELTA * (1 - Math.min(100, porcentaje) / 100) }} />
        )}
      </svg>
      <img className="pdf-marca-simbolo" src="/brand/ALEPHIA_Symbol_Navy.svg" alt="" />
      {hay && <div className="pdf-marca-cifra">{Math.round(porcentaje)}%</div>}
    </div>
  );
}

// LA SIGUIENTE LAMINA, PREPARADA DE ANTEMANO.
//
// Mientras el usuario mira una lamina la maquina esta parada: ahi se prepara
// la siguiente, y al pulsarla ya esta interpretada.
//
// SE PERDIO UNA VEZ: un reemplazo posterior --el de la marca de espera-- se
// llevo por delante esta funcion sin que el build dijera nada, porque el uso
// esta dentro de un `setTimeout` y eso no se comprueba al compilar. En
// produccion reventaba con «prepararSiguiente is not defined» EN CADA CAMBIO
// DE LAMINA, y un error sin capturar ahi rompe el ciclo de actualizacion. Lo
// vio el dueño en la consola, no una prueba.
async function prepararUna(hermano, obra, yaPedidos, interpretar, sigueValiendo, enCurso) {
  if (!hermano || !hermano.gcs_urn || yaPedidos.has(hermano.gcs_urn)) return;
  yaPedidos.add(hermano.gcs_urn);
  try {
    // Autorizar es lo caro (hasta OCHO segundos medidos en produccion) y es lo
    // primero que paga el clic. Se hace aqui, antes, y queda en el almacen
    // compartido: cuando el usuario pulse, esa fase ya no existe.
    const url = await pedirUrlFirmada(hermano.gcs_urn, obra);
    if (!interpretar || documentoEnCache(url)) return;
    // Si mientras se autorizaba el usuario cerro el visor o cambio de lamina,
    // no se EMPIEZA una descarga que ya nadie va a mirar. Se olvida el pedido
    // para que la proxima vuelta pueda prepararla.
    if (!sigueValiendo()) { yaPedidos.delete(hermano.gcs_urn); return; }
    // Interpretar el vector es lo caro EN MEMORIA (~13 MB por plano), asi que
    // solo se hace con las inmediatas, y solo si pesan poco (ver
    // `utils/vecinasDelLector.js`). La autorizacion, en cambio, no pesa nada y
    // se adelanta para muchas mas.
    const tarea = abrirPdf({ url, withCredentials: false });
    enCurso.add(tarea);
    let pdf;
    try { pdf = await tarea.promise; } finally { enCurso.delete(tarea); }
    try { await pdf.getPage(1); } catch { /* con tenerlo abierto ya se gana */ }
    guardarDocumento(url, pdf);
  } catch {
    // Adelantar trabajo es un lujo: si falla --o se corto al cerrar el visor--
    // no se dice nada y el plano se abrira como siempre cuando el usuario lo pida.
    yaPedidos.delete(hermano.gcs_urn);
  }
}

// LAS VECINAS, NO SOLO LA SIGUIENTE.
//
// La primera version preparaba unicamente la lamina i+1, y en produccion NO
// SERVIA: con 45 miniaturas delante nadie avanza en linea recta. En la traza
// del dueño --004120 -> 004129 -> 004131 -> 004121 -> 004125-- no aparecio ni
// una vez «PREPARADO-DE-ANTEMANO»: cada clic pagaba el precio entero.
//
// Ahora se adelanta en abanico alrededor de donde esta, y en el orden en que
// es probable que pulse: primero las pegadas, luego hacia fuera. De una en
// una y con un respiro entre ellas, porque disparar cuarenta peticiones a la
// vez es exactamente lo que dejo el backend de rodillas esta misma sesion.
//
// CUALES Y CUANTO lo decide `planDeVecinas` (utils/vecinasDelLector.js): se
// autorizan las de la ventana y solo se descargan las pegadas que pesan poco.
async function prepararVecinas(hermanos, indice, obra, yaPedidos, sigueValiendo, enCurso) {
  for (const { hermano, interpretar } of planDeVecinas(hermanos, indice)) {
    if (!sigueValiendo()) return;   // el usuario ya salto a otra cosa
    await prepararUna(hermano, obra, yaPedidos, interpretar, sigueValiendo, enCurso);
    await new Promise(r => setTimeout(r, 250));
  }
}

// CRONOMETRO POR FASES.
//
// «Sigue demorando en cambiar el plano.» Mis mediciones en el banco no
// reproducen la maquina, la ventana ni la red del dueño, asi que dejan de
// servir para decidir. Esto mide EN SU NAVEGADOR y por fases, que es lo unico
// que distingue «tarda porque el vector es pesado» (inevitable aqui) de
// «tarda por algo que podemos arreglar».
//
// Usa `console.info` a proposito: la construccion de produccion elimina
// `console.log` y `console.debug`, pero conserva este. Una linea por cambio
// de lamina, no un chorro.
const _crono = { t0: 0, marcas: [] };
function cronoIniciar(nombre) {
  _crono.t0 = performance.now();
  _crono.marcas = [];
  _crono.doc = nombre;
}
function cronoMarca(fase) {
  if (!_crono.t0) return;
  _crono.marcas.push(`${fase} ${Math.round(performance.now() - _crono.t0)}ms`);
}
function cronoFin(extra) {
  if (!_crono.t0) return;
  cronoMarca('total');
  console.info('[lector]', _crono.doc || '', _crono.marcas.join('  ·  '), extra || '');
  _crono.t0 = 0;
}

// Las incidencias del plano (docs/archivos/18 y 21). El número: las que siguen sin cerrar. El icono es el PIN que se
// clava en la hoja (antes un bocadillo, que el dueño leía como «un mensaje»).
function BotonObservacionesDelPlano({ activo, cuantas, onClick }) {
  return (
    <button type="button" className="pdf-rail-btn pdf-rail-btn--obs" aria-pressed={activo}
      aria-label="Incidencias del plano" data-tip="Incidencias del plano"
      onClick={onClick}>
      <IconoModulo nombre="incidencia" tamano={20} />
      {cuantas > 0 && <span className="pdf-rail-btn__num">{cuantas > 99 ? '99+' : cuantas}</span>}
    </button>
  );
}

export default function PDFViewer({ url, preparando = false,
  alEscritorio = null, appEscritorio = null, fileName = 'documento.pdf', nodeId = null, projectPrefix = '',
  // MARCAS POR VERSIÓN (36): la versión que se mira, la vigente y cómo saltar a otra.
  versionDeLasMarcas = null, versionVigente = null, onIrAVersion = null,
                                    versionLabel = null, versionInfo = null, versionId = null, hideTitle = false,
                                    onClose = null, onVersionClick = null,
                                    hermanos = [], onAbrirHermano = null,
                                    esAdmin = false, obraDelDocumento = '',
  // MOSAICOS (docs/archivos/15): quien quiera seguir el nivel y las teselas
  // (el banco lo enseña en pantalla). El mosaico en si sale del documento.
  alEstadoMosaico = null,
  // IDENTIDAD PROPIA · LDA-1 (docs/ux/LECTOR_ALEPHIA_ESTANDAR.md §15). `cajetin({ apaisada })`
  // devuelve el cajetín que sustituye a la identificación de la barra; con él el lector pasa a
  // la forma ALEPHIA: mesa de papel, estuche con nombres y la página en el pie. `sobreLaHoja`
  // va encima de la hoja y se mueve con ella (el sello SUSTITUIDA, las zonas de sustento); puede ser
  // una función ({ pagina }) para pintar solo lo de la página que se ve.
  cajetin = null, sobreLaHoja = null,
  // Con cajetín: sus acciones (copiar enlace, comparar), lo que se añade al grupo «Ver» del estuche
  // ([{ id, etiqueta, icono, activo, onClick }]: p. ej. «Metrados», solo si el plano los tiene) y el
  // nombre del juego que recorren ‹ › («Publicados», la carpeta…), para el pie.
  accionesDelCajetin = null, extrasDelEstuche = [], nombreDelJuego = '',
  // LA VISTA DE APERTURA de la carpeta desde la que se abre (docs/archivos/28): {vista, listo}. `capturarVistaRef`
  // recibe la función que devuelve la vista que se mira (hoja, zoom y centro), para fijarla.
  vistaDeApertura = null, capturarVistaRef = null,
  // Subir la versión entera desde el aviso de «incompleto». null = quien mira no puede.
  onNuevaVersion = null,
  // El pie de la copia con marcas (docs/archivos/38): `(quien) => ({ aviso, texto })`. null = solo se saca el original.
  pieDeCopia = null }) {
  const viewerRef = useRef(null); // Para Fullscreen
  const canvasRef = useRef(null);
  const wrapRef = useRef(null); // Envuelve canvas + overlay de herramientas
  const containerRef = useRef(null);
  const sidebarRef = useRef(null);
  const pdfDocRef = useRef(null);
  const loadingTaskRef = useRef(null);
  const renderTaskRef = useRef(null);
  const renderSequenceRef = useRef(0);
  const baseVpRef = useRef({});
  const huboDocumentoRef = useRef(false);          // cache "pagina:rotacion" → viewport a escala 1
  const renderDebounceRef = useRef(null); // coalesce de renders durante el zoom
  // Texto por página SOLO EN MEMORIA: se lee del PDF al vuelo y se descarta al
  // cerrar el documento. No se extrae ni se guarda nada en el servidor.
  const textCacheRef = useRef(new Map());
  const busquedaVivaRef = useRef(null);   // debounce de la busqueda en vivo
  const bufferCanvasRef = useRef(null);   // doble bufer del render (uno, reutilizado)
  // EL ZOOM EN MARCHA: a donde va, por donde va y el punto que no puede
  // escaparse del cursor. En una referencia y no en el estado: cambia en cada
  // fotograma, y React solo se entera cuando el paso termina.
  const zoomVivoRef = useRef({ raf: 0 });
  // ¿El dibujado en marcha es solo el de un zoom? Ese se puede abandonar si
  // vuelve la rueda; el de una pagina o un documento nuevo, no.
  const dibujoDeZoomRef = useRef(false);
  // CADA ESCALA FIJADA PIDE SU DIBUJADO NITIDO, aunque coincida con la de
  // antes. El zoom abandona el dibujado pendiente al empezar (ver zoomHacia);
  // si termina en la misma escala --en el tope, o al volver al encuadre--
  // React no ve cambio en `scale` y, sin este contador, el plano se quedaria
  // sin afinar.
  const [escalaFijada, setEscalaFijada] = useState(0);
  // EL DETALLE NITIDO (ver dibujarDetalle): su lienzo, su dibujado en marcha y
  // lo que tiene dibujado. Y la ultima hoja entera dibujada, para no repetirla
  // cuando, al tope de pixeles, saldria igual.
  const detalleRef = useRef(null);
  const detalleTareaRef = useRef(null);
  const detalleSecuenciaRef = useRef(0);
  const detalleBufferRef = useRef(null);
  const detalleDibujadoRef = useRef(null);
  const baseDibujadaRef = useRef(null);
  // EL DIBUJADO VIGENTE de la hoja: cual es y a que escala, este en marcha o hecho. Con esto un segundo aviso del mismo
  // cambio (React vuelve a pasar por el efecto) no corta el dibujado para empezarlo otra vez.
  const dibujoVigenteRef = useRef(null);
  // LO QUE MANDA SOBRE EL TRABAJO ADELANTADO (utils/tallerDeHojas.js): si se dibuja la hoja que se mira y cuando fue el
  // ultimo gesto. Mientras lo haya, el taller espera.
  const dibujandoRef = useRef(0);
  const ultimoGestoRef = useRef(0);
  const sentidoRef = useRef({ pagina: 1, hacia: 1 });
  const encuadrarRef = useRef(null);      // ajusta una hoja nueva a la vista (se define junto a `fitTo`)
  const [saltandoA, setSaltandoA] = useState(null);

  // CUANDO LA HOJA CABE ENTERA NO HAY SCROLL QUE MOVER, y el zoom crecia
  // desde el centro: el detalle que mirabas se escapaba. Este desplazamiento
  // propio la mueve cuando el scroll no puede, para que el punto bajo el
  // cursor siga bajo el cursor a CUALQUIER zoom.
  const [desplazamiento, setDesplazamiento] = useState({ x: 0, y: 0 });
  const [zoomMenuOpen, setZoomMenuOpen] = useState(false);
  // LA TIRA DE LA CARPETA (el boton de cuadricula, como ACC): saltar al
  // plano siguiente sin volver al explorador. Cerrada por defecto -- ocupa
  // alto util y no todo el mundo la quiere abierta.
  // LAS MINIATURAS DE LA TIRA, en UNA peticion y en paralelo -- el mismo
  // camino que la cuadricula. Antes cada una era un fetch autenticado que
  // obligaba al backend a bajar el objeto y reenviarlo, de dos en dos: por
  // eso salian «sin vista previa» o en blanco. Solo se piden cuando la tira
  // se ABRE: quien no la usa no paga nada.
  const [minisTira, setMinisTira] = useState({});

  // LA SILUETA DEL PLANO, AL INSTANTE.
  //
  // «En la cinta lo que demora es el cambio. Es demasiado y asi el supervisor
  // o gerente se aburrira y preferira no usar el visor.»
  //
  // Y tenia razon: por mucho que se adelante el permiso y la descarga, queda
  // el DIBUJADO DEL VECTOR, que en un A1 denso son segundos y no hay forma de
  // acortarlo en el navegador. Ese es el limite de dibujar vector en el
  // cliente, y por eso ACC NO LO HACE: rasteriza en el servidor y manda
  // IMAGENES, que aparecen en cuanto llegan.
  //
  // Nosotros YA RASTERIZAMOS en el servidor -- la primera pagina de cada plano,
  // cacheada en el almacen, que es lo que alimenta esta misma cinta. Y cuando
  // la cinta esta abierta el lector YA TIENE su URL firmada en la mano y el
  // navegador YA LA BAJO para pintar la miniatura. Enseñarla ampliada al pulsar
  // no cuesta ni una peticion ni un milisegundo de red: el plano aparece EN EL
  // ACTO, suave, y se afina solo cuando el vector termina.
  //
  // Es ademas lo que el dueño pidio con todas las letras hace dos vueltas --
  // «el logo debe aparecer solo hasta que se muestra la silueta del PDF».
  //
  // DESDE EL CLIC, NO DESDE LA DESCARGA. Medido en el banco con un salto frio:
  // la silueta salia a los 1080 ms porque `planoListo` no caia hasta que
  // llegaba la URL firmada. Pero al pulsar YA SE SABE que lamina se pidio, asi
  // que ese valor se apaga en el clic y la silueta sale a los 4 ms. Importa
  // sobre todo en produccion, donde el dueño midio autorizaciones de 793, 2170
  // y hasta 8046 ms con la pantalla en blanco.
  //
  // SOLO EN LA PAGINA 1: la miniatura ES la primera pagina. Enseñarla mientras
  // se abre la 3 seria mentir sobre lo que se esta viendo.
  //
  // DENTRO DE LA HOJA Y HASTA QUE EL DIBUJO ESTA COMPLETO (18-sep-2026). Flotaba
  // sobre todo el visor y se retiraba con el PRIMER trazo. Medido con una lamina
  // pesada sin vista previa: al abrirse el documento la tapaba una hoja EN
  // BLANCO durante 10,5 s, y despues el plano se pintaba por trozos. El dueño lo
  // describio tal cual: «se ve borroso, es como si se actualizara y vuelve a
  // aparecer incompleto». Ahora ocupa la misma capa que la vista previa legible
  // (ver `imagenProvisional`): borroso -> nitido de un solo paso.
  const [tiraAbierta, _setTiraAbierta] = useState(tiraEstaAbierta);
  const setTiraAbierta = (v) => {
    const valor = typeof v === 'function' ? v(tiraAbierta) : v;
    recordarTira(valor);
    _setTiraAbierta(valor);
  };
  useEffect(() => {
    setSaltandoA(null);
    // EL PLANO EN PANTALLA YA NO ES EL QUE SE PIDIO -- desde el clic, no desde
    // que llega la URL firmada. Medido en el banco: con dos señales distintas
    // (`preparando` para el principio y `planoListo` para el resto) quedaba un
    // hueco de 4 ms entre que una se apagaba y la otra caia, y la silueta
    // PARPADEABA. Un solo valor no puede tener huecos.
    setPlanoListo(false);
    cronoIniciar(fileName);   // el usuario acaba de pedir esta lamina
  }, [fileName]);
  const indiceActual = hermanos.findIndex(h => h.name === fileName);
  // LA FIRMA DE LA CARPETA, no el array. `hermanos` llega como un array nuevo
  // en cada renderizado del padre, asi que el efecto se disparaba a cada
  // salto de lamina y volvia a pedir las 45 miniaturas: de ahi que la cinta
  // «se recargara» cada vez. La firma solo cambia si cambia la CARPETA.
  const firmaHermanos = hermanos.map(h => h.gcs_urn || h.name).join('|');
  useEffect(() => {
    if (!tiraAbierta || !hermanos.length) return undefined;
    let vivo = true;
    const conUrn = hermanos.filter(h => h.gcs_urn).map(h => h.gcs_urn);
    urlsDeMiniaturas(obraDelDocumento, conUrn).then(({ urls }) => {
      if (vivo) setMinisTira(prev => ({ ...prev, ...urls }));
    });
    return () => { vivo = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tiraAbierta, firmaHermanos, obraDelDocumento]);

  // La miniatura de la lamina ACTUAL, tambien con la cinta cerrada.
  //
  // El bloque de arriba solo las pide al abrir la cinta; quien llega a un plano
  // desde el explorador se quedaba sin silueta. Es UNA peticion al mismo sitio
  // y solo cuando falta, asi que no repite trabajo.
  const urnActual = indiceActual >= 0 ? (hermanos[indiceActual] || {}).gcs_urn : null;
  const siluetaUrl = urnActual ? minisTira[urnActual] : null;
  useEffect(() => {
    if (!urnActual || siluetaUrl || !obraDelDocumento) return undefined;
    let vivo = true;
    urlsDeMiniaturas(obraDelDocumento, [urnActual]).then(({ urls }) => {
      if (vivo && urls && urls[urnActual]) setMinisTira(prev => ({ ...prev, ...urls }));
    });
    return () => { vivo = false; };
  }, [urnActual, siluetaUrl, obraDelDocumento]);

  // ── LA VISTA PREVIA LEGIBLE (P1, EN PRUEBAS) ─────────────────────────────
  //
  // Una lamina de paisajismo pesa 72 MB: medido en produccion, el lector no
  // dibuja nada hasta los 33-43 s porque pdf.js necesita el fichero entero.
  // La silueta de 420 px tapa el hueco pero NO SE LEE (12 DPI en un A1).
  //
  // Aqui se pide la imagen de ESA VERSION ya preparada en el servidor, con
  // resolucion para leer la lamina encuadrada. Se enseña en cuanto llega, el
  // PDF sigue bajando por detras y el dibujo vectorial la sustituye cuando
  // esta. Si no hay vista previa, el lector se comporta igual que hasta hoy.
  //
  // Se pide por DOCUMENTO Y VERSIÓN: el servidor resuelve el objeto y le aplica
  // la misma puerta que al PDF. Si esto fuera por el `gcs_urn` de la cinta, una
  // version fijada enseñaria la vista previa de la version viva.
  const [vistaPrevia, setVistaPrevia] = useState(null);
  // EL MOSAICO DE LA LAMINA (docs/archivos/15; ver «LA LAMINA SE PUEDE MIRAR
  // SIN PDF» mas abajo). Es DE ESA VERSION y lo sirve el servidor con la puerta
  // del PDF (utils/mosaicoRemoto.js). `?mosaico=0` en la direccion lo apaga,
  // para comparar con el lector de siempre.
  const fuenteMosaico = useMemo(
    () => (MOSAICO_APAGADO || (!nodeId && !versionId) ? null : fuenteRemota(nodeId, versionId)),
    [nodeId, versionId]);
  // Lo que el mosaico dijo de la hoja (su tamaño), y de que fuente: el efecto
  // que abre el documento lo mira sin depender de la fuente (ver alli).
  const fuenteMosaicoRef = useRef(fuenteMosaico);
  const hojaDelMosaicoRef = useRef(null);
  useEffect(() => { fuenteMosaicoRef.current = fuenteMosaico; }, [fuenteMosaico]);
  // De que documento es el mosaico que ya aviso: asi, al cambiar de documento,
  // `hayMosaico` vuelve a falso solo, sin tocar el estado en un efecto.
  const [mosaicoDe, setMosaicoDe] = useState(null);
  const hayMosaico = !!fuenteMosaico && mosaicoDe === fuenteMosaico.clave;
  // LAS DOS PEGADAS, EN CUANTO ESTA SE VE. `prepararVecinas` espera a que el PDF actual este dibujado (6-7 s en una lamina
  // pesada), y quien pasa laminas no espera tanto. Esto trae solo lo que hace falta para VERLAS (utils/almacenDeMosaicos.js).
  const idSiguiente = indiceActual >= 0 ? hermanos[indiceActual + 1]?.id || null : null;
  const idAnterior = indiceActual > 0 ? hermanos[indiceActual - 1]?.id || null : null;
  const puedePasar = !!onAbrirHermano;
  useEffect(() => {
    if (!hayMosaico || !puedePasar || MOSAICO_APAGADO) return undefined;
    const t = setTimeout(async () => {
      if (idSiguiente) await adelantarMosaico(idSiguiente);
      if (idAnterior) await adelantarMosaico(idAnterior);
    }, 250);
    return () => clearTimeout(t);
  }, [hayMosaico, puedePasar, idSiguiente, idAnterior]);
  const [vistaPuesta, setVistaPuesta] = useState(false);
  const vistaPuestaRef = useRef(false);   // lo mismo, para quien lo mira fuera del render
  useEffect(() => { vistaPuestaRef.current = vistaPuesta; }, [vistaPuesta]);
  // Si el usuario ya movio la vista mientras miraba la version ligera, el
  // encuadre automatico no puede devolverlo al principio cuando por fin abre
  // el documento: son 30 s mirando la lamina, no un parpadeo.
  const vistaTocadaRef = useRef(false);
  const centrandoRef = useRef(0);
  useEffect(() => {
    setVistaPrevia(null);
    setVistaPuesta(false);
    vistaTocadaRef.current = false;
    if (!nodeId && !versionId) return undefined;
    let vivo = true;
    urlDeVistaPrevia(nodeId, versionId).then(({ url }) => {
      if (!vivo || !url) return;
      cronoMarca('vista-url');
      setVistaPrevia(url);
    });
    return () => { vivo = false; };
  }, [nodeId, versionId]);

  // Lo que se enseña en la hoja mientras el dibujo vectorial no esta completo:
  // la vista previa legible si la hay y, si no, la miniatura. Una sola capa para
  // las dos, dentro de la caja de la hoja (ver el render).
  const imagenProvisional = vistaPrevia || siluetaUrl;

  // LA CINTA SE CENTRA UNA SOLA VEZ: AL ABRIRLA.
  //
  // Antes esto vivia en el `ref` del carril, que React ejecuta EN CADA
  // RENDERIZADO. Resultado: al pulsar otra lamina la cinta se desplazaba sola
  // -- «como si yo moviera la barra»-- y perdias el sitio donde estabas
  // mirando. Ahora se centra al abrir y despues la cinta es tuya: no se mueve
  // salvo que la muevas.
  const carrilRef = useRef(null);
  const yaCentradaRef = useRef(false);
  useEffect(() => {
    if (!tiraAbierta) { yaCentradaRef.current = false; return; }
    if (yaCentradaRef.current || !carrilRef.current) return;
    const actual = carrilRef.current.querySelector('.pdf-tira-item.es-actual');
    if (actual && actual.scrollIntoView) {
      actual.scrollIntoView({ block: 'nearest', inline: 'center' });
    }
    yaCentradaRef.current = true;
  }, [tiraAbierta, hermanos.length]);

  // LA CINTA SE CIERRA AL TOCAR FUERA: en el plano, en el mando o en
  // cualquier sitio que no sea ella misma. Pedido del dueno -- tener que
  // apuntar a la ✕ para quitarla de en medio era un paso de mas.
  useEffect(() => {
    if (!tiraAbierta) return undefined;
    const alPulsarFuera = (e) => {
      const t = e.target;
      if (t && t.closest && (t.closest('.pdf-tira') || t.closest('.pdf-tira-boton'))) return;
      setTiraAbierta(false);
    };
    document.addEventListener('mousedown', alPulsarFuera, true);
    return () => document.removeEventListener('mousedown', alPulsarFuera, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tiraAbierta]);

  const irAHermano = (paso) => {
    if (!onAbrirHermano || indiceActual < 0) return;
    const destino = hermanos[indiceActual + paso];
    if (destino) onAbrirHermano(destino);
  };   // menu de presets de zoom
  const [colorOpen, setColorOpen] = useState(false);         // paleta del carril de anotacion

  // ── Búsqueda dentro del documento ──
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [matches, setMatches] = useState([]);      // [{ page, n, trozos }] (utils/buscarEnPdf.js)
  const [matchIdx, setMatchIdx] = useState(0);
  const [searching, setSearching] = useState(false);
  const busquedaRef = useRef(0);              // la busqueda en curso: otra la corta
  const activaRef = useRef(null);             // el hallazgo que se mira, para no perderlo al llegar mas
  const soltarBusqueda = useCallback(() => {
    busquedaRef.current += 1;
    activaRef.current = null;
    setMatches([]); setMatchIdx(0); setSearching(false);
  }, []);

  const [numPages, setNumPages] = useState(0);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageDraft, setPageDraft] = useState('1');
  const [scale, setScale] = useState(1.0); // 100% por defecto
  const [rotation, setRotation] = useState(0);
  const [fitMode, setFitMode] = useState('page'); // page | width | custom
  // ESPEJO INMEDIATO DEL MODO. `fitMode` es estado, y el estado llega tarde:
  // al primer giro de rueda se pide 'custom' pero durante unos milisegundos
  // el observador de tamaño todavia lee 'page' y se cree con derecho a
  // reencuadrar -- justo encima del zoom que el usuario esta haciendo. Ese
  // hueco es una de las formas en que «se pierde el punto». El espejo se pone
  // en el mismo instante del giro, sin esperar a React.
  const fitModeRef = useRef('page');

  // LA ESCALA QUE EL USUARIO ESTA VIENDO, sin pasar por el estado.
  //
  // EL SALTO BRUSCO AL ACERCAR: el dibujado nitido se lanza con retardo y, AL
  // TERMINAR, volvia a fijar el tamaño del lienzo a la escala que tenia
  // CUANDO EMPEZO. Si mientras tanto seguiste girando la rueda, eso devuelve
  // la hoja a un tamaño anterior de golpe -- y con ella se va el punto que
  // mirabas. No es deriva que se acumula: es un tiron hacia atras, que es
  // exactamente como el dueño lo describio.
  //
  // Con este espejo el tamaño en pantalla lo decide SIEMPRE el ultimo giro.
  // Los pixeles nitidos pueden llegar un instante despues --y verse suaves
  // ese instante-- pero la hoja NO retrocede nunca.
  const escalaVisualRef = useRef(1.0);
  // LA MISMA ESCALA, EN LA HOJA DE ESTILO (`--e`): las paginas vecinas y la capa de texto se colocan con ella, asi que
  // acompañan al zoom fotograma a fotograma sin pasar por React.
  const padRef = useRef(null);
  const ponerPad = useCallback((el) => { padRef.current = el; el?.style.setProperty('--e', escalaVisualRef.current); }, []);
  const ponerEscalaVisual = useCallback((escala) => {
    escalaVisualRef.current = escala;
    padRef.current?.style.setProperty('--e', escala);
  }, []);
  
  // UI States
  const [loading, setLoading] = useState(true);
  const [progress, setProgress] = useState(0); // % de descarga del documento
  const [error, setError] = useState(null);
  const [cortado, setCortado] = useState(false);     // no abre porque al archivo le falta el final (docs/archivos/37)
  const [showSidebar, setShowSidebar] = useState(false);
  // EL ÍNDICE DEL DOCUMENTO (LDA-1 D2): los marcadores del PDF; y la forma de la primera hoja
  // (apaisada = plano, si el código no lo dice). Se leen una vez por documento abierto.
  const [indice, setIndice] = useState([]);
  const [pestanaLateral, setPestanaLateral] = useState('paginas');
  const [apaisada, setApaisada] = useState(null);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [pageRendering, setPageRendering] = useState(false);
  const [faltaLaHoja, setFaltaLaHoja] = useState(false);     // la pagina a la que se llego, aun sin terminar de dibujar

  // ¿HAY YA ALGO DIBUJADO DEL PLANO NUEVO?
  //
  // EL HUECO QUE ESTO CIERRA: la marca se retiraba al terminar la DESCARGA,
  // pero despues viene el DIBUJADO, que en un plano denso son varios
  // segundos. En ese tramo no habia señal ninguna y el plano nuevo todavia no
  // estaba: «el logo termina de cargar y recien despues de 5 segundos cambia
  // de plano». Ahora la marca dura hasta que el lienzo tiene TINTA, que es lo
  // que el dueño pidio -- «hasta que se muestra la silueta del PDF».
  const [hayTinta, setHayTinta] = useState(false);
  const [planoListo, setPlanoListo] = useState(false);
  const vigilaTintaRef = useRef(0);

  // OJO CON EL ORDEN: este bloque usa `loading` y `pageRendering`, asi que
  // TIENE que ir despues de ellos. Estaba doscientas lineas mas arriba y
  // reventaba la vista entera con «Cannot access before initialization» --
  // zona muerta. Es la SEGUNDA vez que este fichero cae en lo mismo (ver el
  // comentario del `const pdf` en renderPage), y las dos veces lo vio el
  // dueno en produccion, no una prueba.
  // LA ESPERA NO APARECE DE GOLPE: espera un cuarto de segundo.
  //
  // Con el almacen de documentos, reabrir un plano ya visto es instantaneo --
  // y ahi la barra y el atenuado salian y desaparecian en un fotograma: un
  // fogonazo. Peor que no avisar, porque el ojo lo lee como un fallo.
  //
  // Con este retardo, lo rapido no parpadea NADA y lo lento avisa igual. Es
  // la misma idea que usa el navegador con su propia barra de carga.
  const [mostrarEspera, setMostrarEspera] = useState(false);
  // EL ZOOM NO ES UNA ESPERA.
  //
  // Un cambio de escala no es una espera. Al
  // hacer que el atenuado durase hasta tener el plano nuevo pintado, quite
  // esa condicion de aqui -- y la marca empezo a salir EN CADA PASO DE RUEDA.
  // El usuario no esta esperando nada cuando hace zoom: la hoja ya se escalo
  // al instante y solo se esta afinando. Ensenarle el logo ahi convierte una
  // interaccion fluida en una que parece lenta.
  // LA MARCA ACOMPAÑA HASTA QUE EL PLANO ASOMA, NI UN INSTANTE MAS.
  //
  // Ya no incluye el dibujado: desde que se pinta DIRECTO al lienzo (ver
  // `conBufer` en renderPage) el plano va apareciendo por partes, y taparlo
  // con un logo justo cuando el usuario empieza a ver su lamina es lo peor de
  // los dos mundos. La marca cubre lo que de verdad no se ve -- pedir el
  // permiso y descargar-- y se retira cuando empieza el dibujo.
  // La espera cubre TODO el camino: pedir el permiso, descargar y dibujar --
  // hasta que hay tinta. Ni un instante mas: en cuanto el plano asoma, la
  // marca se aparta para no taparlo. El zoom sigue fuera,
  // que ahi no se espera nada.
  // La marca acompaña EXACTAMENTE mientras la hoja no se ve: mismo criterio,
  // asi que no puede haber un instante con la hoja oculta y sin señal, ni al
  // reves. El zoom queda fuera (ahi no se espera nada).
  const ocupado = !planoListo;
  // LA HOJA SE ESCONDE SOLO MIENTRAS NO HAY NADA QUE ENSEÑAR.
  //
  // La escondia durante TODA la espera, dibujado incluido -- y el dibujado es
  // progresivo: el plano se va formando desde el primer medio segundo. Al
  // taparlo, el usuario veia el logo y luego el plano APARECER DE GOLPE al
  // terminar. «Carga el logo y despues demora 5 segundos en cambiar»: esos
  // cinco segundos eran de dibujado, y se los estaba ocultando.
  //
  // Ahora se esconde mientras se pide el permiso y se descarga --ahi de
  // verdad no hay nada que ver-- y en cuanto empieza a dibujarse se enseña.
  // ¿SE VE YA EL PLANO NUEVO? Un solo estado, un solo significado.
  //
  // Antes esto se decidia con tres condiciones distintas segun el sitio, y
  // entre ellas quedaba un hueco: desde que termina la descarga hasta que
  // empieza a dibujarse, el lienzo TODAVIA MUESTRA EL PLANO VIEJO -- y en ese
  // instante se calcula el encuadre del nuevo y SE LE APLICA. El usuario ve su
  // plano anterior reescalarse a otro tamaño («como que quiere restablecer a
  // su zoom original») y solo despues aparece el que pidio.
  //
  // Ahora la hoja se enseña cuando hay algo NUEVO que enseñar, y no antes:
  // se apaga al pedir otro documento y se enciende con la primera tinta.
  // Cubre el hueco entero sin casos especiales.
  // LA HOJA Y LA MARCA CAMBIAN A LA VEZ, mirando el MISMO valor.
  //
  // MEDIDO EN EL BANCO, secuencia real de un cambio de lamina:
  //   ms 1681  hoja oculta, SIN marca   <- casi un segundo de vacio sin señal
  //   ms 2668  hoja oculta, con marca
  //   ms 3669  hoja VISIBLE, marca aun puesta  <- encima del plano ya visible
  //
  // La hoja se ocultaba al instante y la marca esperaba su retardo de
  // cortesia; al final la hoja volvia y la marca se quedaba encima. Dos piezas
  // para un mismo momento, con criterios distintos: de ahi el hueco muerto y
  // la sensacion de que va en dos tiempos.
  //
  // Ahora las dos miran `mostrarEspera`, que ya lleva ese retardo dentro. Un
  // cambio instantaneo no oculta nada ni enseña nada --sin parpadeo-- y uno
  // lento oculta la hoja y avisa EN EL MISMO INSTANTE.
  //
  // CON IMAGEN PROVISIONAL NO SE APARTA NADA (vista previa o miniatura): lo que
  // hay en la zona de la hoja ya no es el plano anterior, es ESTE plano en
  // version ligera. Atenuarlo dejaria la pantalla en blanco justo cuando por fin
  // hay algo que mirar.
  // Y CON MOSAICO TAMPOCO: las teselas son ESTE plano, y nitido.
  const esperandoDocumento = mostrarEspera && !vistaPuesta && !hayMosaico;
  const ocupadoRef = useRef(false);
  useEffect(() => { ocupadoRef.current = ocupado; }, [ocupado]);

  // VA DESPUES DE `ocupado` A PROPOSITO: su lista de dependencias lo nombra,
  // y esa lista se evalua al renderizar. Puesto antes, reventaba con «Cannot
  // access before initialization» -- el mismo fallo que tumbo el explorador
  // esta misma sesion. Segunda vez en el dia; por eso queda escrito aqui.
  // Se prepara la siguiente lamina en cuanto la actual esta quieta.
  const yaPedidosRef = useRef(new Set());
  // Las descargas de vecinas EN CURSO, para cortarlas al CERRAR el visor. El
  // bucle ya paraba entre una vecina y otra, pero la que estaba bajando seguia
  // hasta el final: medido en produccion el 15-sep-2026, 23 MB que terminaron
  // de llegar 2,5 s despues de cerrar. Al cambiar de lamina NO se cortan: la
  // que baja suele ser justo la que el usuario acaba de pulsar.
  const vecinasEnCursoRef = useRef(new Set());
  useEffect(() => {
    const enCurso = vecinasEnCursoRef.current;
    return () => {
      for (const tarea of enCurso) {
        try { tarea.destroy(); } catch { /* ya terminada */ }
      }
      enCurso.clear();
    };
  }, []);
  useEffect(() => {
    if (ocupado || !hermanos.length || !onAbrirHermano) return undefined;
    const i = hermanos.findIndex(h => h.name === fileName);
    if (i < 0) return undefined;
    // Un respiro antes de empezar: si el usuario esta saltando de lamina en
    // lamina, no tiene sentido preparar las que ya va a dejar atras.
    let vigente = true;
    const t = setTimeout(() => {
      prepararVecinas(hermanos, i, obraDelDocumento, yaPedidosRef.current, () => vigente,
        vecinasEnCursoRef.current);
    }, 900);
    return () => { vigente = false; clearTimeout(t); };
  }, [ocupado, hermanos, fileName, obraDelDocumento, onAbrirHermano]);
  useEffect(() => {
    // APARECE con retardo: lo instantaneo no debe parpadear.
    if (ocupado) {
      const t = setTimeout(() => setMostrarEspera(true), 250);
      return () => clearTimeout(t);
    }
    // Y DESAPARECE TAMBIEN CON RETARDO, que es lo que faltaba.
    //
    // MEDIDO EN EL BANCO DE PRUEBAS: al saltar de lamina la marca aparecia a
    // los 259 ms, SE IBA a los 513 y volvia a los 939. No es que cargara dos
    // veces --se dibuja una sola, tambien medido-- es que entre dos fases hay
    // un hueco de milisegundos: llega la URL nueva, se apaga `preparando`, y
    // `loading` todavia no se ha encendido. En ese respiro la señal se
    // apagaba. Esperando un poco antes de ocultarla, las fases se encadenan
    // y se ve UNA sola espera de principio a fin.
    // SE RETIRA AL INSTANTE. Aquel retardo de 180 ms tapaba un hueco entre
    // fases que ya no existe: `ocupado` es ahora UN SOLO valor (`!planoListo`)
    // y no parpadea. Mantenerlo solo conseguia que la marca --y con ella la
    // hoja oculta-- se quedaran un momento de mas sobre un plano ya listo.
    setMostrarEspera(false);
    return undefined;
  }, [ocupado]);
  const [renderError, setRenderError] = useState('');
  const [retryNonce, setRetryNonce] = useState(0);
  
  // Pan States
  const [isDragging, setIsDragging] = useState(false);
  const dragStart = useRef({ x: 0, y: 0, scrollLeft: 0, scrollTop: 0 });

  // Herramientas de ingeniería (overlay)
  const [tool, setTool] = useState('pan');
  // LO ELEGIDO EN EL LECTOR (la marca y su barra, el panel del plano) en UNA máquina de estados (docs/archivos/25 P4):
  // la llevan el lector —que cambia de documento y de versión y tiene el botón del panel— y la capa de marcas.
  const [seleccion, despachar] = useSeleccionDelLector(nodeId, versionDeLasMarcas?.id || null);
  const alternarPanelDelPlano = () => despachar({ tipo: seleccion.panel ? 'cerrarPanel' : 'abrirLista' });
  // OBSERVACIONES DEL PLANO (docs/archivos/18): el panel lo pinta PdfToolsOverlay; el botón está en el rail.
  const [obsDelPlano, setObsDelPlano] = useState(0);
  useEffect(() => { setObsDelPlano(0); }, [nodeId]);
  // Los SITIOS del lector, por contexto (utils/contextoDelLector.js): el cuerpo para el panel lateral, el marco de la
  // hoja para la leyenda. Antes cada pieza los buscaba en el documento.
  const [cuerpo, setCuerpo] = useState(null);
  const [marco, setMarco] = useState(null);
  const [ranura, setRanura] = useState(null);        // junto al mando de abajo, para lo que no debe tapar la hoja
  const sitios = useMemo(() => ({ cuerpo, marco, ranura }), [cuerpo, marco, ranura]);
  // EL COLOR DE LA PRÓXIMA MARCA, AL AZAR DE LA PALETA (5-nov-2026, el dueño: «aleatorio para no perder el tiempo
  // eligiendo»): uno al abrir y otro tras cada marca guardada. Se puede elegir igual en la paleta del estuche.
  const [markupColor, setMarkupColor] = useState(() => colorAlAzar(null));
  // Estuche compacto: la última variante de cada familia y el desplegable abierto (uno a la vez).
  const [variante, setVariante] = useState({ medir: 'measure', marcar: 'cloud' });
  const [desplegable, setDesplegable] = useState(null);
  const estucheRef = useRef(null);
  useEffect(() => {
    const familia = ESTUCHE_COMPACTO.flat().find(g => g.variantes.length > 1 && g.variantes.includes(tool));
    if (familia) setVariante(v => (v[familia.grupo] === tool ? v : { ...v, [familia.grupo]: tool }));
  }, [tool]);
  // Un clic fuera del estuche cierra su desplegable y la paleta.
  useEffect(() => {
    if (!desplegable && !colorOpen) return undefined;
    const fuera = (e) => {
      if (estucheRef.current && !estucheRef.current.contains(e.target)) { setDesplegable(null); setColorOpen(false); }
    };
    document.addEventListener('mousedown', fuera);
    return () => document.removeEventListener('mousedown', fuera);
  }, [desplegable, colorOpen]);
  // Las teclas del estuche (las del aviso de cada botón). Nunca mientras se escribe.
  useEffect(() => {
    if (!nodeId || !cajetin) return undefined;
    const alTeclear = (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const t = e.target;
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
      if (e.key === 'Escape') { setDesplegable(null); setColorOpen(false); return; }
      const id = HERRAMIENTA_POR_TECLA[(e.key || '').toLowerCase()];
      if (!id) return;
      e.preventDefault();
      setTool(id);
      setDesplegable(null);
    };
    window.addEventListener('keydown', alTeclear);
    return () => window.removeEventListener('keydown', alTeclear);
  }, [nodeId, cajetin]);
  const [vpInfo, setVpInfo] = useState(null); // { vp, w, h } del render actual
  const { name: userName = '', id: cuenta } = (() => {
    try { return JSON.parse(localStorage.getItem('visor_user') || sessionStorage.getItem('visor_user') || '{}') || {}; }
    catch { return {}; }
  })();

  // CADA DOCUMENTO ADOPTADO LLEVA UN NUMERO NUEVO.
  //
  // EL FALLO QUE ESTO CORRIGE: al reutilizar un documento del almacen, el
  // efecto hacia setLoading(true) y setLoading(false) seguidos -- React los
  // agrupa, asi que `loading` NO CAMBIABA. Y en un plano de una sola pagina
  // tampoco cambiaban `currentPage`, `rotation` ni `renderPage`. Con todas
  // las dependencias del dibujado iguales, EL EFECTO NO VOLVIA A CORRER: el
  // lienzo se quedaba con el plano anterior y no cambiaba nunca.
  //
  // Este contador cambia SIEMPRE que se adopta un documento -- venga del
  // almacen o de la red-- asi que el dibujado no puede saltarselo.
  const [docNonce, setDocNonce] = useState(0);
  // QUE DOCUMENTO TIENE YA SU DIBUJO VECTORIAL TERMINADO (P1). La vista previa
  // se retira con esto, no con `planoListo`: `planoListo` cae en el PRIMER
  // trazo, y en una lamina pesada faltan todavia 3-4 s de dibujado -- quitarla
  // ahi es enseñar la hoja a medio pintar despues de haberla enseñado entera.
  const [vectorDibujado, setVectorDibujado] = useState(-1);
  const docNonceRef = useRef(0);
  useEffect(() => { docNonceRef.current = docNonce; }, [docNonce]);
  // ¿EL DOCUMENTO ABIERTO ES YA EL DE LA LAMINA PEDIDA? El lector no se desmonta
  // al cambiar de lamina: hasta que pdf.js abre la nueva, `docNonce` sigue siendo
  // el de la anterior, cuyo dibujo ya esta completo. Mirando solo eso, la imagen
  // provisional de la lamina pedida no salia hasta abrirse su documento, y caia
  // en la caja --quiza ampliada-- de la anterior. `pedidoDesde` es el documento
  // que habia cuando se pidio esta: el suyo sera uno posterior.
  const [pedidoDesde, setPedidoDesde] = useState(0);
  useEffect(() => { setPedidoDesde(docNonceRef.current); }, [fileName, url]);
  const documentoAbierto = docNonce > pedidoDesde;
  // Las escalas que trae el PDF, para medir cada dibujo con la suya (docs/archivos/36). Otra función por documento.
  const leerEscalas = useMemo(() => (documentoAbierto && docNonce ? async (pagina) => {
    const pdf = pdfDocRef.current, [crudas, hoja] = await Promise.all([ventanasDeLaHoja(pdf, pagina), pdf.getPage(pagina)]);
    return ventanasConEscala(crudas, hoja.view);
  } : null), [documentoAbierto, docNonce]);

  // ── LECTURA SEGUIDA (docs/archivos/33) ────────────────────────────────────
  //
  // En un INFORME la rueda baja de una pagina a la siguiente, como en cualquier lector (con Ctrl, zoom). En un PLANO nada
  // cambia: rueda = zoom. Se decide por el tipo de documento y se puede cambiar con el boton del mando; lo elegido se
  // recuerda para ese tipo.
  const tipoDeLectura = modoDelDocumento({ nombre: fileName, apaisada }) === 'documento' ? 'documento' : 'plano';
  const [lecturaElegida, setLecturaElegida] = useState(() => {
    try { return Object.fromEntries(['documento', 'plano'].map(t => [t, localStorage.getItem(`lector.seguida.${t}`)])); } catch { return {}; }
  });
  const quiereSeguida = numPages > 1 && apaisada !== null && lecturaInicial(tipoDeLectura, lecturaElegida[tipoDeLectura]);
  // MARCANDO, la pagina actual no cambia con la rueda (ver `revisar`). Escribir un comentario o una medida es tener algo a medias.
  const enCursoRef = useRef(false);
  const retenerRef = useRef(() => null);
  useLayoutEffect(() => {
    retenerRef.current = () => {
      const escribe = document.activeElement;
      if (enCursoRef.current || (/^(INPUT|TEXTAREA)$/.test(escribe?.tagName || '') && wrapRef.current?.contains(escribe))) return 'siempre';
      return tool !== 'pan' || seleccion.marca != null ? 'vista' : null;
    };
  });
  const [datosDeMarcas, setDatosDeMarcas] = useState(null);
  const [escalaDeMarcas, setEscalaDeMarcas] = useState(1);          // la del ultimo dibujado: el trazo mide igual en todas
  if (vpInfo && vpInfo.vp.scale !== escalaDeMarcas) setEscalaDeMarcas(vpInfo.vp.scale);
  // Mientras el documento nuevo solo enseña su vista previa o su mosaico, la hoja se coloca como siempre.
  const seguida = useLecturaSeguida({
    activa: quiereSeguida && (documentoAbierto || !(vistaPuesta || hayMosaico)),
    pdf: pdfDocRef.current, docNonce, numPages, currentPage, setCurrentPage, rotacion: rotation,
    contRef: containerRef, escalaRef: escalaVisualRef, motorRef: zoomVivoRef, retener: retenerRef,
  });
  // LAS BARRAS DE DESPLAZAMIENTO, SOLO SI HAY MÁS HOJA QUE VENTANA (29-dic-2026). La holgura para arrastrar las dejaba puestas
  // con el plano entero a la vista. Se vuelven transparentes, no se quitan: quitarlas ensancha la vista y reencuadraría.
  useEffect(() => {
    const cont = containerRef.current, hoja = wrapRef.current;
    if (!cont || !hoja || seguida.activa) return undefined;
    const ver = new ResizeObserver(() => {
      cont.classList.toggle('cabe-entera', hoja.offsetWidth > 0 && hoja.offsetWidth <= cont.clientWidth + 1 && hoja.offsetHeight <= cont.clientHeight + 1);
    });
    ver.observe(cont); ver.observe(hoja);
    return () => { ver.disconnect(); cont.classList.remove('cabe-entera'); };
  }, [marco, seguida.activa]);
  const seguidaRef = useRef(seguida);
  useLayoutEffect(() => { seguidaRef.current = seguida; });
  const alternarSeguida = () => {
    const valor = seguida.activa ? '0' : '1';
    setLecturaElegida(e => ({ ...e, [tipoDeLectura]: valor }));
    try { localStorage.setItem(`lector.seguida.${tipoDeLectura}`, valor); } catch { /* sin almacen: vale para esta vez */ }
  };
  // Al dejarla, la hoja vuelve al centro de su holgura.
  const eraSeguidaRef = useRef(false);
  useLayoutEffect(() => {
    const c = containerRef.current;
    if (eraSeguidaRef.current && !seguida.activa && c) {
      c.scrollLeft = (c.scrollWidth - c.clientWidth) / 2;
      c.scrollTop = (c.scrollHeight - c.clientHeight) / 2;
    }
    eraSeguidaRef.current = seguida.activa;
  }, [seguida.activa]);
  // AL CAMBIAR DE PAGINA la hoja viva se coloca en la nueva con el dibujo de la anterior aun puesto: se oculta hasta tener
  // el suyo (renderPage la enseña). Debajo esta la imagen de la nueva, asi que no se ve ningun hueco.
  useLayoutEffect(() => {
    if (seguidaRef.current.activa && pdfDocRef.current && canvasRef.current) canvasRef.current.style.visibility = 'hidden';
  }, [currentPage, rotation]);

  useEffect(() => {
    const pdf = pdfDocRef.current;
    if (!pdf || !docNonce) return undefined;
    let vivo = true;
    (async () => {
      const forma = await formaDelDocumento(pdf);
      let lista = [];
      try {
        const marcadores = await pdf.getOutline();
        lista = await aplanarIndice(marcadores, async (dest) => {
          const d = typeof dest === 'string' ? await pdf.getDestination(dest) : dest;
          if (!Array.isArray(d) || d[0] == null) return null;
          return typeof d[0] === 'number' ? d[0] + 1 : (await pdf.getPageIndex(d[0])) + 1;
        });
      } catch { lista = []; }
      if (!vivo || pdfDocRef.current !== pdf) return;
      setApaisada(forma);
      setIndice(lista);
      setPestanaLateral(lista.length ? 'indice' : 'paginas');
    })();
    return () => { vivo = false; };
  }, [docNonce]);

  // QUE DOCUMENTO ESTA YA ENCUADRADO.
  //
  // EL DEFECTO: al abrir un plano se dibujaba a la escala del ANTERIOR y, un
  // instante despues, el encuadre automatico cambiaba la escala y lo dibujaba
  // OTRA VEZ. De ahi la sensacion de «hace dos veces la carga»: es que la
  // hacia dos veces de verdad, y la primera no servia para nada -- el plano
  // aparecia con el tamano equivocado y saltaba.
  //
  // Con esto el dibujado ESPERA a que la escala este decidida. Se pinta una
  // sola vez, y ya a su tamano.
  const encuadradoRef = useRef(0);
  const [encuadrado, setEncuadrado] = useState(0);

  // Load PDF document
  useEffect(() => {
    if (!url) return;
    let cancelled = false;

    setLoading(true);
    setPlanoListo(false);   // hasta que el NUEVO se vea, no se enseña nada
    setError(null);
    setProgress(0);
    setCurrentPage(1);
    setPageDraft('1');
    setScale(1.0);
    setRotation(0);
    baseVpRef.current = {}; // el cache de viewports es por documento
    // ...SALVO LO QUE YA DIJO EL MOSAICO DE ESTE MISMO DOCUMENTO. El manifiesto
    // suele llegar antes que la URL firmada del PDF; si al llegar la URL se
    // borraba su tamaño, la rueda dejaba de acercar hasta que pdf.js tuviera la
    // hoja: en la lamina de 71,9 MB, decenas de segundos. Si el manifiesto llega
    // despues, lo pone el mismo (ver alMosaico).
    const hojaDelMosaico = hojaDelMosaicoRef.current;
    if (hojaDelMosaico && hojaDelMosaico.fuente === fuenteMosaicoRef.current) {
      baseVpRef.current['1:0'] = { ...hojaDelMosaico.hojaPt };
    }
    textCacheRef.current = new Map(); // el texto leído se descarta al cambiar de PDF
    soltarBusqueda(); setSearchQuery(''); setSearchOpen(false);

    cronoMarca('url-firmada');

    // ¿YA LO TENEMOS INTERPRETADO? Entonces no hay nada que esperar.
    const yaAbierto = documentoEnCache(url);
    if (yaAbierto) {
      pdfDocRef.current = yaAbierto;
      _docALaVista = yaAbierto;
      huboDocumentoRef.current = true;
      guardarDocumento(url, yaAbierto);     // pasa a ser el mas reciente
      setApaisada(_forma.get(yaAbierto) ?? null);
      setNumPages(yaAbierto.numPages);
      setLoading(false);
      setShowSidebar(yaAbierto.numPages > 1);
      setDocNonce(n => n + 1);              // <- sin esto, no se redibuja
      cronoMarca('PREPARADO-DE-ANTEMANO');
      // Al cerrar o cambiar de documento, su taller deja de adelantar hojas (lo dibujado se conserva).
      return () => {
        tallerDe(yaAbierto)?.descansar();
        if (_docALaVista === yaAbierto) _docALaVista = null;
      };
    }

    const loadPDF = async () => {
      try {
        // Descarga en streaming continuo (comportamiento por defecto de PDF.js).
        // NO activar `disableAutoFetch`: para PDFs normales dispara decenas de
        // peticiones por rangos y sale MÁS LENTO que bajar el archivo de corrido.
        const loadingTask = abrirPdf({ url, withCredentials: false });
        loadingTaskRef.current = loadingTask;
        loadingTask.onProgress = ({ loaded, total }) => {
          if (!cancelled && total) setProgress(Math.min(99, Math.round((loaded / total) * 100)));
        };
        const pdf = await loadingTask.promise;
        const forma = await formaDelDocumento(pdf);
        if (cancelled) return;
        pdfDocRef.current = pdf;
        setApaisada(forma);
        _docALaVista = pdf;
        huboDocumentoRef.current = true;   // ver el `if (loading)` de abajo
        guardarDocumento(url, pdf);
        cronoMarca('descargado+interpretado');
        setNumPages(pdf.numPages);
        setLoading(false);
        setDocNonce(n => n + 1);
        setShowSidebar(pdf.numPages > 1);
      } catch (err) {
        if (cancelled) return;
        console.error('[PDFViewer] Error loading PDF:', err);
        const leFaltaElFinal = err?.name === 'InvalidPDFException' && await urlDePdfCortado(url);
        if (cancelled) return;
        setCortado(leFaltaElFinal);
        setError(err.message || 'No se pudo cargar el PDF');
        setLoading(false);
      }
    };

    loadPDF();
    return () => {
      cancelled = true;
      clearTimeout(renderDebounceRef.current);
      renderSequenceRef.current += 1;
      try { renderTaskRef.current?.cancel(); } catch { /* render ya finalizado */ }
      try { detalleTareaRef.current?.cancel(); } catch { /* detalle ya finalizado */ }
      // OJO: destruir la tarea de carga destruye TAMBIEN su documento. Si
      // este esta en el almacen, liberarlo aqui haria que la proxima apertura
      // recibiera un documento muerto -- el fallo clasico de esta clase de
      // cache. Solo se libera lo que NO se guarda.
      tallerDe(pdfDocRef.current)?.descansar();
      if (_docALaVista === pdfDocRef.current) _docALaVista = null;
      const guardado = documentoEnCache(url) === pdfDocRef.current && pdfDocRef.current;
      if (!guardado) {
        try { loadingTaskRef.current?.destroy(); } catch { /* tarea ya finalizada */ }
        _soltarDocumento(pdfDocRef.current);
      }
      renderTaskRef.current = null;
      loadingTaskRef.current = null;
      pdfDocRef.current = null;
    };
  }, [url, retryNonce, soltarBusqueda]);

  // ZOOM INSTANTÁNEO: al cambiar la escala se ajusta el tamaño CSS de una vez
  // (el navegador reescala el bitmap actual → respuesta inmediata) y la
  // rasterización nítida llega ~110 ms después, ya sin la rueda girando.
  const applyPreviewSize = useCallback(async () => {
    const pdf = pdfDocRef.current, canvas = canvasRef.current;
    if (!pdf || !canvas) return;
    const key = `${currentPage}:${rotation}`;
    let base = baseVpRef.current[key];
    if (!base) {
      try {
        const page = await pdf.getPage(currentPage);
        const vp1 = page.getViewport({ scale: 1, rotation: giroDeLaHoja(page, rotation) });
        base = { width: vp1.width, height: vp1.height };
        baseVpRef.current[key] = base;
      } catch { return; }
    }
    if (!canvasRef.current) return;
    canvasRef.current.style.width = `${base.width * escalaVisualRef.current}px`;
    canvasRef.current.style.height = `${base.height * escalaVisualRef.current}px`;
  }, [currentPage, rotation]);

  // Mira el lienzo hasta encontrar el primer trazo: nueve cuadritos repartidos, porque pdf.js pinta en el orden del
  // documento y un solo punto puede caer en una zona vacia.
  //
  // SIN LEER EL LIENZO DE LA HOJA (24-dic-2026, docs/archivos/33). Se leia con `getImageData` en CADA fotograma, y si el
  // trazo no aparecia no se dejaba de leer nunca: el tope de cortesia apartaba la marca pero no paraba la vigilancia.
  // Leer un lienzo obliga a la tarjeta grafica a entregarlo entero cada vez; en una lamina densa, el dibujado pasaba de
  // 9,8 a 25,9 s. Ahora se copian los nueve cuadritos a un lienzo aparte, ocho veces por segundo y hasta el tope.
  const vigilarLaTinta = useCallback(() => {
    clearTimeout(vigilaTintaRef.current);
    const limite = performance.now() + 1500;   // TOPE DE CORTESIA: sin certeza, la marca se aparta igual
    const hayTrazo = (c) => {
      const muestra = document.createElement('canvas');
      muestra.width = 48; muestra.height = 48;
      const g = muestra.getContext('2d');
      const en = [0.2, 0.5, 0.8];
      en.forEach((fx, i) => en.forEach((fy, k) => g.drawImage(c, Math.floor(c.width * fx), Math.floor(c.height * fy), 16, 16, i * 16, k * 16, 16, 16)));
      const d = g.getImageData(0, 0, 48, 48).data;
      for (let i = 0; i < d.length; i += 4) if (d[i + 3] && (d[i] < 242 || d[i + 1] < 242 || d[i + 2] < 242)) return true;
      return false;
    };
    const mirar = () => {
      const c = canvasRef.current;
      let visto = performance.now() >= limite;
      try { if (!visto && c && c.width >= 40 && hayTrazo(c)) { visto = true; cronoMarca('PRIMERA-TINTA'); } } catch { visto = true; }
      if (visto) { setHayTinta(true); setPlanoListo(true); return; }
      vigilaTintaRef.current = setTimeout(mirar, 120);
    };
    vigilaTintaRef.current = setTimeout(mirar, 60);
  }, []);

  useEffect(() => () => clearTimeout(vigilaTintaRef.current), []);

  // ── EL DETALLE: LO QUE SE VE, A LA RESOLUCION DE LA PANTALLA ────────────
  //
  // La imagen de la hoja entera tiene un tope de 16 MP (MAX_CANVAS_PIXELS).
  // Pasado cierto zoom cada pixel de esa imagen se estira sobre varios de la
  // pantalla, y el plano se ve borroso: con un A1 a 8× y la pantalla al 100 %,
  // un pixel de imagen por cada cuatro de pantalla.
  //
  // Encima se pone un segundo lienzo con SOLO lo visible, y un margen, dibujado
  // a la resolucion de la pantalla. Lo visible cabe siempre en su presupuesto,
  // sea cual sea el zoom. Es la idea del visor de pdf.js («detail view»); las
  // cuentas estan en utils/navegacionLector.js. Va en porcentajes de la hoja:
  // durante el zoom la acompaña como la capa de marcas, y al parar se rehace.
  const ocultarDetalle = useCallback(() => {
    detalleSecuenciaRef.current += 1;
    try { detalleTareaRef.current?.cancel(); } catch { /* ya termino */ }
    detalleDibujadoRef.current = null;
    const lienzo = detalleRef.current;
    if (lienzo) {
      lienzo.style.display = 'none';
      lienzo.removeAttribute('data-clave');
      lienzo.width = 0;
      lienzo.height = 0;
    }
  }, []);

  // EN DOS PASOS (24-dic-2026, docs/archivos/33). Una lamina densa tiene cientos de miles de trazos y el detalle los
  // repasaba todos para enseñar un trozo: 1 a 2,4 s borroso en cada acercamiento y en cada arrastre.
  //   1. Si el taller ya anoto donde cae cada trazo, se dibujan SOLO los de la zona: 10 a 330 ms.
  //   2. Despues, el dibujado completo lo sustituye. El rapido puede variar un poco el estilo de algun trazo (se vio en
  //      ejes discontinuos), y en un plano lo que se queda en pantalla tiene que ser lo que puso el cadista.
  // Con `soloRapido` se hace nada mas el paso 1: lo usa el dibujado de la hoja entera mientras termina.
  const dibujarDetalle = useCallback(async (paginaDada = null, viewportDado = null, { soloRapido = false } = {}) => {
    const pdf = pdfDocRef.current, cont = containerRef.current, hoja = wrapRef.current, lienzo = detalleRef.current;
    if (!pdf || !cont || !hoja || !lienzo) return;
    // A medio gesto no: al terminar, el gesto pide el suyo.
    const quieto = () => !zoomVivoRef.current.raf && Math.abs(escalaVisualRef.current - (viewportDado?.scale ?? scale)) < 1e-9;
    if (!quieto()) return;
    // Si mientras se pide la pagina se retira el detalle (otra pagina, otro
    // documento), esta peticion ya no vale: pintaria la hoja anterior.
    const alPedir = detalleSecuenciaRef.current;
    dibujandoRef.current += 1;
    try {
      const page = paginaDada || await pdf.getPage(currentPage);
      const viewport = viewportDado || page.getViewport({ scale, rotation: giroDeLaHoja(page, rotation) });
      if (!quieto() || pdfDocRef.current !== pdf || detalleSecuenciaRef.current !== alPedir) return;
      const dpr = window.devicePixelRatio || 1;
      // Si la hoja entera cabe en su tope, ya se ve nitida: sobra el detalle.
      if (!soloRapido && viewport.width * viewport.height * dpr * dpr <= MAX_CANVAS_PIXELS) {
        ocultarDetalle();
        return;
      }
      const registro = registroVigente(page, viewport.rotation);
      if (soloRapido && !registro) return;
      const zona = cont.getBoundingClientRect();
      const izquierda = zona.left + cont.clientLeft, arriba = zona.top + cont.clientTop;
      const area = areaDelDetalle({
        vista: { left: izquierda, top: arriba, right: izquierda + cont.clientWidth, bottom: arriba + cont.clientHeight },
        hoja: hoja.getBoundingClientRect(),
        anchoVp: viewport.width, altoVp: viewport.height, dpr,
        // Mientras se dibuja la hoja entera, solo lo que se ve: con mas margen seria casi toda y no adelantaria nada.
        presupuesto: soloRapido ? Math.min(PIXELES_DEL_DETALLE, Math.max(PIXELES_DEL_DETALLE / 4, cont.clientWidth * cont.clientHeight * dpr * dpr * 1.2)) : PIXELES_DEL_DETALLE,
      });
      if (!area) return;   // la hoja no se ve: lo dibujado sigue valiendo para cuando vuelva
      // Si se ve casi toda la hoja, adelantar la zona cuesta como dibujarla entera, y luego hay que hacerlo otra vez.
      if (soloRapido && (area.maxX - area.minX) * (area.maxY - area.minY) > viewport.width * viewport.height * 0.5) return;
      const clave = `${currentPage}:${rotation}:${viewport.scale}`;
      const dibujado = detalleDibujadoRef.current;
      const sirve = !!dibujado && dibujado.pdf === pdf && dibujado.clave === clave
        && detalleSigueValiendo(dibujado, area.visible, { anchoVp: viewport.width, altoVp: viewport.height });
      if (sirve && (soloRapido || dibujado.completo)) return;

      const secuencia = ++detalleSecuenciaRef.current;
      try { detalleTareaRef.current?.cancel(); } catch { /* ya termino */ }
      const ancho = Math.max(1, Math.round((area.maxX - area.minX) * area.resolucion));
      const alto = Math.max(1, Math.round((area.maxY - area.minY) * area.resolucion));
      const pintar = async (operationsFilter) => {
        const bufer = detalleBufferRef.current || (detalleBufferRef.current = document.createElement('canvas'));
        bufer.width = ancho;
        bufer.height = alto;
        const ctx = pincel(bufer);
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, ancho, alto);
        const sx = ancho / (area.maxX - area.minX), sy = alto / (area.maxY - area.minY);
        detalleTareaRef.current = page.render({
          canvasContext: ctx, viewport, transform: [sx, 0, 0, sy, -area.minX * sx, -area.minY * sy], operationsFilter,
        });
        await detalleTareaRef.current.promise;
        if (secuencia !== detalleSecuenciaRef.current) return false;

        // Se vuelca de golpe: hasta aqui seguia a la vista el detalle anterior.
        lienzo.width = ancho;
        lienzo.height = alto;
        pincel(lienzo).drawImage(bufer, 0, 0);
        bufer.width = 0;    // la memoria del bufer se suelta en cuanto se ha usado
        bufer.height = 0;
        Object.assign(lienzo.style, {
          left: `${(area.minX / viewport.width) * 100}%`,
          top: `${(area.minY / viewport.height) * 100}%`,
          width: `${((area.maxX - area.minX) / viewport.width) * 100}%`,
          height: `${((area.maxY - area.minY) / viewport.height) * 100}%`,
          display: 'block',
        });
        lienzo.dataset.clave = clave;   // de que hoja y a que escala es (lo mira el banco)
        lienzo.dataset.completo = operationsFilter ? '' : '1';
        detalleDibujadoRef.current = { pdf, clave, minX: area.minX, maxX: area.maxX, minY: area.minY, maxY: area.maxY, completo: !operationsFilter };
        return true;
      };
      if (registro && !sirve) {
        const seguir = await pintar(soloLoQueCae(registro, {
          x0: area.minX / viewport.width, x1: area.maxX / viewport.width,
          y0: area.minY / viewport.height, y1: area.maxY / viewport.height,
        }));
        if (!seguir) return;
      }
      if (!soloRapido) await pintar(null);
    } catch (err) {
      if (err?.name !== 'RenderingCancelledException' && err?.name !== 'RenderingCancelled') {
        // Sin detalle, la hoja entera sigue ahi: se ve como antes, no se rompe nada.
        console.warn('[PDFViewer] detalle sin dibujar:', err);
      }
    } finally {
      dibujandoRef.current -= 1;
    }
  }, [currentPage, rotation, scale, ocultarDetalle]);

  // LO QUE SE ADELANTA con el lector quieto: las paginas que ya asoman (lectura seguida) y despues las de alrededor.
  const prepararLoQueViene = useCallback(() => {
    const pdf = pdfDocRef.current, taller = tallerDe(pdf), leyendo = seguidaRef.current;
    if (!taller) return;
    const medida = (otra) => {
      const g = giroDeLaHoja(otra, rotation), v = otra.getViewport({ scale: 1, rotation: g });
      const base = { width: v.width, height: v.height };
      const modo = leyendo.activa ? 'custom' : fitModeRef.current;     // seguida: una sola escala para todo el documento
      const e = modo === 'custom' ? escalaVisualRef.current : escalaDeEncuadre(modo, base, containerRef.current);
      return { base, giro: g, escala: e * (window.devicePixelRatio || 1) };
    };
    const seVen = [];
    if (leyendo.activa) for (let p = leyendo.tramo[0]; p <= Math.min(leyendo.tramo[1], pdf.numPages); p++) if (p !== currentPage) seVen.push(p);
    seVen.sort((a, b) => Math.abs(a - currentPage) - Math.abs(b - currentPage));
    taller.mirando = new Set([currentPage, ...seVen]);
    taller.registrar(currentPage, medida, leyendo.activa ? 5 : 0);     // leyendo, antes lo que ya asoma
    const despues = hojasQueAdelantar(currentPage, pdf.numPages, sentidoRef.current.hacia).filter(p => !seVen.includes(p));
    taller.adelantar([...seVen, ...despues], rotation, medida, Math.max(1, seVen.length));
  }, [currentPage, rotation]);
  // Se desplazo la vista y asoman otras, sin haber cambiado de pagina (de lejos caben varias).
  useEffect(() => {
    if (seguida.activa && dibujoVigenteRef.current?.hecho) prepararLoQueViene();
  }, [seguida.activa, seguida.tramo, prepararLoQueViene]);

  // EL DIBUJADO DE LA HOJA QUE SE MIRA. `nueva`: pagina, giro o documento nuevos; sin ella, solo cambio el zoom.
  const renderPage = useCallback(async (nueva = false) => {
    const pdf = pdfDocRef.current;
    const canvas = canvasRef.current;
    if (!pdf || !canvas) return;
    const taller = tallerDe(pdf);
    const claveDeLaHoja = `${currentPage}:${rotation}`;
    let escala = scale || 1.0;

    // YA ESTA, O ESTA EN ELLO: la misma hoja a la misma escala no se corta para volver a empezarla.
    const vigente = dibujoVigenteRef.current;
    if (!nueva && vigente && vigente.pdf === pdf && vigente.clave === claveDeLaHoja && Math.abs(vigente.escala / escala - 1) < 1e-6) {
      if (vigente.hecho) dibujarDetalle();
      return;
    }

    if (renderTaskRef.current) {
      try { renderTaskRef.current.cancel(); } catch { /* el render ya terminó */ }
    }
    const renderSequence = ++renderSequenceRef.current;
    const sigue = () => renderSequence === renderSequenceRef.current;
    // LAS MARCAS NO SE APAGAN EN CADA ZOOM: siguen a la hoja a cualquier tamaño (ver el `viewBox` de PdfToolsOverlay) y
    // solo se retiran cuando cambia la pagina, el giro o el documento; lo hace el efecto que llama a este dibujado.
    dibujoDeZoomRef.current = !nueva;   // el de zoom se puede abandonar
    dibujoVigenteRef.current = { pdf, clave: claveDeLaHoja, escala, hecho: false };
    dibujandoRef.current += 1;
    setPageRendering(true);
    setRenderError('');
    try {
      const page = await pdf.getPage(currentPage);
      if (!sigue()) return;
      const giro = giroDeLaHoja(page, rotation);
      const vp1 = page.getViewport({ scale: 1, rotation: giro });
      const base = { width: vp1.width, height: vp1.height };
      baseVpRef.current[claveDeLaHoja] = base;
      seguidaRef.current.anotarMedida(currentPage, base, rotation);
      // HOJAS DE DISTINTO TAMAÑO EN EL MISMO PDF: con «Ajustar a pagina» o «a ancho», cada una se ajusta a la suya. Se
      // encuadraba solo al abrir, y pasar de una A4 a una A1 dejaba la A1 desbordando la pantalla.
      if (nueva) {
        const suya = encuadrarRef.current?.(claveDeLaHoja, base, escala);
        if (suya) { escala = suya; dibujoVigenteRef.current.escala = suya; }
      }

      const viewport = page.getViewport({ scale: escala, rotation: giro });
      // LAS MARCAS Y LOS PINES, EN CUANTO SE SABE LA MEDIDA DE LA HOJA (2-nov-2026). El viewport se ponía al
      // TERMINAR el dibujado: en un plano con ortofoto eso son decenas de segundos en los que las teselas ya
      // enseñan la hoja y las marcas no estaban (el dueño: «volví a entrar y no veo ni la nube ni el pin»). La
      // capa sigue a la hoja por su `viewBox`, así que basta con la medida; el dibujado la vuelve a poner al acabar.
      const medidaPuesta = { vp: viewport, w: viewport.width, h: viewport.height };
      setVpInfo(prev => prev || medidaPuesta);

      // TOPE DE PÍXELES: sin esto, un plano grande a 8× con dpr 2 pedía un
      // canvas de cientos de megapíxeles → memoria disparada y render lentísimo.
      const dprPantalla = window.devicePixelRatio || 1;
      const wanted = viewport.width * viewport.height * dprPantalla * dprPantalla;
      const alTope = wanted > MAX_CANVAS_PIXELS;
      const dpr = alTope ? Math.max(0.1, dprPantalla * Math.sqrt(MAX_CANVAS_PIXELS / wanted)) : dprPantalla;
      const densidad = escala * dpr;      // pixeles de imagen por punto de la hoja

      // El tamaño en pantalla lo manda el ultimo giro de rueda (ver escalaVisualRef), no el de este dibujado.
      const ponerTamano = () => {
        canvas.style.width = `${base.width * escalaVisualRef.current}px`;
        canvas.style.height = `${base.height * escalaVisualRef.current}px`;
      };
      const seVe = () => { clearTimeout(vigilaTintaRef.current); setHayTinta(true); setPlanoListo(true); setFaltaLaHoja(false); };

      // VOLVER A UNA HOJA, O LLEGAR A LA QUE YA SE ADELANTO: su imagen se pone en el acto. Si vale para esta escala, no
      // hay nada mas que dibujar; si no, se afina encima sin que se note.
      const lista = nueva ? taller.hoja(currentPage, rotation) : null;
      if (lista) {
        canvas.width = lista.lienzo.width;
        canvas.height = lista.lienzo.height;
        pincel(canvas).drawImage(lista.lienzo, 0, 0);
        ponerTamano();
        canvas.style.visibility = '';
        canvas.dataset.vista = claveDeLaHoja;   // lo mira el banco
        seVe();
      } else if (nueva) {
        setHayTinta(false);
        setFaltaLaHoja(true);
        vigilarLaTinta();
      }
      const exacta = !!lista && lista.densidad >= densidad * 0.98 && lista.densidad <= densidad * 1.6;

      if (!exacta && (!nueva || lista)) {
        // AL ACERCAR, PRIMERO LO QUE SE VE. Antes se dibujaba la hoja entera al tope y DESPUES el detalle: dos repasos
        // completos de la lamina antes de verla nitida.
        const previa = baseDibujadaRef.current;
        const mismaHoja = !nueva && !!previa && previa.pdf === pdf && previa.clave === claveDeLaHoja;
        const puesta = lista ? lista.densidad : mismaHoja ? previa.densidad : 0;
        if (alTope) {
          setVpInfo(medidaPuesta);
          await dibujarDetalle(page, viewport);
          if (!sigue()) return;
          // La hoja ya esta al tope de pixeles: dibujarla otra vez daria la misma imagen.
          if (mismaHoja && previa.alTope) { dibujoVigenteRef.current.hecho = true; return; }
        } else if (puesta && puesta < densidad * 0.9) {
          await dibujarDetalle(page, viewport, { soloRapido: true });
          if (!sigue()) return;
        }
      }

      if (!exacta) {
        // DOBLE BÚFER, SOLO CUANDO HAY ALGO QUE PROTEGER: al cambiar la escala, o si ya se puso la imagen guardada,
        // redimensionar el lienzo lo blanquearia. En una hoja nueva se pinta directo y se la ve aparecer; ademas, un
        // lienzo fuera del documento es mas lento (medido: 5,9 s directo frente a 8,6 s con bufer siempre).
        // Un unico bufer reutilizado: los planos A0 ya rozan el tope de 16 MP.
        const conBufer = !nueva || !!lista;
        let destino = canvas;
        if (conBufer) {
          if (!bufferCanvasRef.current) bufferCanvasRef.current = document.createElement('canvas');
          destino = bufferCanvasRef.current;
        } else {
          ponerTamano();
        }
        destino.width = Math.round(viewport.width * dpr);
        destino.height = Math.round(viewport.height * dpr);
        canvas.style.visibility = '';

        const bctx = pincel(destino);
        bctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        // Fondo blanco: un PDF con transparencia no se vuelca sobre basura del render anterior.
        bctx.fillStyle = '#fff';
        bctx.fillRect(0, 0, viewport.width, viewport.height);

        renderTaskRef.current = page.render({ canvasContext: bctx, viewport });
        taller.relevar(currentPage);
        await renderTaskRef.current.promise;
        if (!sigue()) return;

        // Volcado atomico: solo si se dibujo aparte. Pintando directo ya esta.
        if (conBufer) {
          canvas.width = destino.width;
          canvas.height = destino.height;
          ponerTamano();
          const ctx = pincel(canvas);
          ctx.setTransform(1, 0, 0, 1, 0, 0);
          ctx.drawImage(destino, 0, 0);
          // Volcado, el bufer ya no sirve: se suelta su memoria (16 MP en un A1
          // grande) en vez de tenerla ocupada hasta el siguiente zoom.
          destino.width = 0;
          destino.height = 0;
        }
        if (nueva || !taller.hoja(currentPage, rotation)) taller.guardarHoja(currentPage, rotation, canvas, base);
      }
      baseDibujadaRef.current = { pdf, clave: claveDeLaHoja, alTope, densidad: canvas.width / base.width };
      dibujoVigenteRef.current = { pdf, clave: claveDeLaHoja, escala, hecho: true };
      canvas.dataset.dibujada = `${docNonceRef.current}:${claveDeLaHoja}:${escala}`;   // lo mira el banco

      // El overlay necesita el viewport vigente para transformar coordenadas PDF<->pantalla
      setVpInfo(medidaPuesta);
      dibujarDetalle(page, viewport);
      // RED DE SEGURIDAD: si el vigilante de tinta no llegara a dispararse
      // --una lamina practicamente vacia, o un fallo al leer el lienzo-- la
      // hoja se quedaria oculta para siempre. Al terminar el dibujado se
      // enseña SI O SI.
      cronoFin('(dibujo completo)');
      seVe();
      // LA VISTA PREVIA SE RETIRA CUANDO ESTA DIBUJADA **SU** PAGINA, LA 1.
      //
      // Medido en la puerta multipagina (17-sep, `plano-I.pdf`): con esto por
      // documento y no por pagina, bastaba pasar a la 2 mientras cargaba para
      // que el dibujado de la 2 retirase la vista previa de la 1 -- y al volver
      // a la 1, que todavia no se habia dibujado nunca, quedaba una hoja en
      // blanco cinco segundos teniendo la imagen legible a mano.
      if (currentPage === 1) setVectorDibujado(docNonceRef.current);

      // Y CON EL LECTOR QUIETO, LO QUE VIENE DESPUES (utils/tallerDeHojas.js).
      taller.anotarContenido(currentPage, page);
      prepararLoQueViene();
    } catch (err) {
      if (sigue() && err?.name !== 'RenderingCancelledException' && err?.name !== 'RenderingCancelled') {
        console.error('[PDFViewer] Render error:', err);
        setRenderError('No se pudo representar esta página.');
        dibujoVigenteRef.current = null;
      }
    } finally {
      dibujandoRef.current -= 1;
      if (sigue()) {
        setPageRendering(false);
        dibujoDeZoomRef.current = false;
      }
    }
  }, [currentPage, scale, rotation, vigilarLaTinta, dibujarDetalle, prepararLoQueViene]);

  // Render principal. El debounce se aplica SOLO al zoom (para no rasterizar 15
  // veces en un gesto de rueda). Abrir el documento o cambiar de página rinde
  // AL INSTANTE — meter el retardo ahí era lo que se sentía lento.
  const lastSigRef = useRef('');
  useEffect(() => {
    if (loading || !pdfDocRef.current) return undefined;
    // Sin encuadrar todavia: dibujar ahora seria hacerlo a la escala del
    // plano anterior y repetirlo entero medio segundo despues.
    if (encuadrado !== docNonce) return undefined;
    // El numero del documento entra en la firma: dos planos distintos son
    // ambos «pagina 1», y sin esto el segundo se tomaba por «solo cambio el
    // zoom» y se dibujaba con retardo -- o no se dibujaba.
    const sig = `${docNonce}:${currentPage}:${rotation}`;
    const soloCambioElZoom = sig === lastSigRef.current;
    lastSigRef.current = sig;

    // PAGINA, GIRO O DOCUMENTO NUEVOS: fuera lo que era de la hoja anterior --las
    // marcas, cuyo viewport ya no vale, y el detalle nitido, que es de otra hoja.
    if (!soloCambioElZoom) {
      setVpInfo(null);
      ocultarDetalle();
      const antes = sentidoRef.current.pagina;
      if (antes !== currentPage) sentidoRef.current = { pagina: currentPage, hacia: Math.sign(currentPage - antes) };
      const taller = tallerDe(pdfDocRef.current);
      taller.ocupado = () => dibujandoRef.current > 0 || !!zoomVivoRef.current.raf || performance.now() - ultimoGestoRef.current < 220;
      taller.irA(currentPage, rotation);
    }

    applyPreviewSize();
    seguidaRef.current.revisar();      // acabado un zoom, puede estar mirandose otra pagina
    clearTimeout(renderDebounceRef.current);
    if (soloCambioElZoom) {
      renderDebounceRef.current = setTimeout(() => renderPage(false), 110);
    } else {
      renderPage(true); // primera carga / cambio de página → sin esperar
    }
    return () => clearTimeout(renderDebounceRef.current);
  }, [loading, docNonce, encuadrado, currentPage, rotation, applyPreviewSize, renderPage, escalaFijada, ocultarDetalle]);

  // DONDE SE ESTA EN EL INDICE: la entrada de esta pagina y, si no empieza ninguna en ella, la ultima que empezo antes (se
  // sigue dentro de ese apartado). Antes solo se marcaba la pagina exacta y la lista no la seguia.
  const enElIndice = React.useMemo(() => actualesDelIndice(indice, currentPage), [indice, currentPage]);

  // Auto-scroll sidebar thumbnail into view when page changes
  useEffect(() => {
    if (!showSidebar || !sidebarRef.current) return;
    const activeThumb = sidebarRef.current.querySelector(`[data-thumb-page="${currentPage}"], .pdf-indice__e.es-actual`);
    if (activeThumb) {
      activeThumb.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }, [currentPage, showSidebar, pestanaLateral, enElIndice]);

  // --- Controles de Navegación ---
  const goToPage = useCallback((p) => {
    const clamped = Math.max(1, Math.min(p, numPages));
    setDesplazamiento({ x: 0, y: 0 });   // cada página entra centrada
    setCurrentPage(clamped);
    setPageDraft(String(clamped));
    if (clamped === currentPage) seguidaRef.current.colocar();     // ya es la actual: se vuelve a su principio
  }, [numPages, currentPage]);

  useEffect(() => setPageDraft(String(currentPage)), [currentPage]);

  // LLEGADA DESDE «CITADO EN»: la dirección trae la página de la marca (?pagina=). Se va una vez, cuando
  // el documento ya sabe cuántas páginas tiene; la marca la abre PdfToolsOverlay.
  const paginaPedida = useRef(marcaDeLaDireccion(window.location.search).pagina);
  useEffect(() => {
    const p = paginaPedida.current;
    if (!p || !numPages) return;
    paginaPedida.current = null;
    if (p <= numPages) goToPage(p);
  }, [numPages, goToPage]);

  // ── BÚSQUEDA DENTRO DEL DOCUMENTO ─────────────────────────────────────────
  // Lee el texto que el PDF YA trae, al vuelo y en memoria. No extrae, no sube
  // ni guarda nada: al cerrar el documento se descarta. Como se busca, en utils/buscarEnPdf.js.
  const textoDeLaPagina = useCallback(async (pageNum) => {
    const guardado = textCacheRef.current.get(pageNum);
    if (guardado) return guardado.seguido;
    const cache = textCacheRef.current;      // si se cambia de documento a medias, no se mezcla con el nuevo
    const page = await pdfDocRef.current.getPage(pageNum);
    const { items } = await page.getTextContent();
    const seguido = textoSeguido(items);
    cache.set(pageNum, { items, seguido });
    return seguido;
  }, []);

  const runSearch = useCallback(async (q) => {
    const buscado = aguja(q);
    soltarBusqueda();
    if (buscado.length < 2 || !pdfDocRef.current) return;
    const mia = busquedaRef.current;
    const vale = () => mia === busquedaRef.current && !!pdfDocRef.current;
    setSearching('Buscando…');
    dibujandoRef.current += 1;                // buscar manda sobre adelantar hojas: usan el mismo hilo de pdf.js
    try {
      await buscarEnPdf({
        buscado, actual: currentPage, total: numPages, seguidoDe: textoDeLaPagina, vale,
        alAvanzar: ({ hallados, leidas, fin }) => {
          if (!activaRef.current && hallados.length) {
            const primero = hallados.find(h => h.page >= currentPage) || hallados[0];
            activaRef.current = { page: primero.page, n: primero.n, ir: true };
            setCurrentPage(primero.page);
          }
          const a = activaRef.current;
          setMatches(hallados);
          setMatchIdx(a ? Math.max(0, hallados.findIndex(h => h.page === a.page && h.n === a.n)) : 0);
          setSearching(fin ? false : `Buscando… ${Math.round((leidas * 100) / numPages)} %`);
        },
      });
    } finally {
      dibujandoRef.current -= 1;
    }
  }, [numPages, currentPage, textoDeLaPagina, soltarBusqueda]);

  const gotoMatch = useCallback((delta) => {
    if (!matches.length) return;
    const next = (matchIdx + delta + matches.length) % matches.length;
    activaRef.current = { page: matches[next].page, n: matches[next].n, ir: true };
    setMatchIdx(next);
    setCurrentPage(matches[next].page);
  }, [matches, matchIdx]);

  // Rectángulos a resaltar en la página visible (se recalculan con el zoom).
  const resaltesDe = useCallback((pagina, vpInfo) => {
    if (!vpInfo || !matches.length) return [];
    const items = textCacheRef.current.get(pagina)?.items;
    if (!items) return [];
    // EN PORCENTAJE DE LA HOJA, no en pixeles: asi siguen a la hoja mientras
    // el zoom la agranda, sin esperar al dibujado nitido.
    const enX = (v) => `${(v / vpInfo.w) * 100}%`;
    const enY = (v) => `${(v / vpInfo.h) * 100}%`;
    return matches.flatMap((m, i) => (m.page !== pagina ? [] : m.trozos.map((trozo, k) => {
      const it = items[trozo.item];
      if (!it?.str) return null;
      const tx = pdfjsLib.Util.transform(vpInfo.vp.transform, it.transform);
      const h = Math.hypot(tx[2], tx[3]) || 10;
      // Solo la palabra, no el renglon: la parte del fragmento que le toca, repartida por letras.
      const largo = (it.width || 0) * (vpInfo.vp.scale || 1);
      const en = Math.atan2(tx[1], tx[0]);
      const desde = (largo * trozo.desde) / it.str.length, ancho = Math.max(4, (largo * (trozo.hasta - trozo.desde)) / it.str.length);
      return {
        key: `${i}:${k}`,
        active: i === matchIdx,
        left: enX(tx[4] + desde * Math.cos(en)),
        top: enY(tx[5] + desde * Math.sin(en) - h),
        width: enX(ancho),
        height: enY(h),
        // El texto girado (cotas verticales, rotulos en diagonal) se resalta con su giro.
        transform: Math.abs(en) > 0.01 ? `rotate(${en}rad)` : undefined,
      };
    }).filter(Boolean)));
  }, [matches, matchIdx]);
  const highlights = React.useMemo(() => resaltesDe(currentPage, vpInfo), [resaltesDe, currentPage, vpInfo]);

  // EL HALLAZGO, A LA VISTA. Con zoom puesto, «siguiente» cambiaba de pagina pero la vista se quedaba donde estaba y la
  // palabra resaltada podia quedar fuera. Si no se ve, se lleva al centro, una vez por hallazgo.
  useEffect(() => {
    const a = activaRef.current, cont = containerRef.current;
    if (!a?.ir || a.page !== currentPage || !cont || !highlights.some(h => h.active)) return undefined;
    const raf = requestAnimationFrame(() => {
      const marca = wrapRef.current?.querySelector('[data-hallazgo]');
      if (!marca) return;
      a.ir = false;
      const m = marca.getBoundingClientRect(), v = cont.getBoundingClientRect();
      if (m.left >= v.left + 20 && m.right <= v.right - 20 && m.top >= v.top + 20 && m.bottom <= v.bottom - 20) return;
      cont.scrollLeft += m.left + m.width / 2 - (v.left + v.width / 2);
      cont.scrollTop += m.top + m.height / 2 - (v.top + v.height / 2);
    });
    return () => cancelAnimationFrame(raf);
  }, [highlights, currentPage]);

  // ── EL ZOOM, COMO EN ACC ─────────────────────────────────────────────────
  //
  // Una muesca de rueda acerca ×1,10 y el paso llega SUAVE, en unos 60 ms, con
  // el punto bajo el cursor quieto. Las cifras de ACC y su prueba estan en
  // utils/navegacionLector.js.
  //
  // CADA FOTOGRAMA HACE LO QUE ANTES HACIA CADA GIRO: fija el tamaño de la hoja
  // y corrige el scroll MIDIENDO el resultado, hasta dejar el punto a menos de
  // medio pixel del cursor. Ese metodo acabo con la deriva del zoom (58 % con
  // giros rapidos y 7,4 % con giros lentos, medido en el banco) y se conserva:
  // lo nuevo es que se aplica en cada fotograma del suavizado, siempre contra el
  // MISMO punto anotado, asi que el error no se acumula.
  //
  // React no se entera hasta que el paso termina: entonces se fija `scale` y el
  // dibujado nitido llega como siempre, 110 ms despues. Tocar el estado en cada
  // fotograma redibujaria el lector entero en cada uno.
  const aplicarEscala = useCallback((escala, punto, base) => {
    const cont = containerRef.current, hoja = wrapRef.current, lienzo = canvasRef.current;
    if (!cont || !hoja || !lienzo || !base) return;
    lienzo.style.width = `${base.width * escala}px`;
    lienzo.style.height = `${base.height * escala}px`;
    ponerEscalaVisual(escala);
    // Leer el rectangulo fuerza el recalculo, asi que la medida ya refleja el
    // tamaño nuevo. Dos vueltas bastan; la tercera es un seguro.
    for (let i = 0; i < 3; i++) {
      const { dx, dy } = desfaseDelPunto(hoja.getBoundingClientRect(), punto, escala);
      if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) break;
      cont.scrollLeft += dx;
      cont.scrollTop += dy;
    }
  }, [ponerEscalaVisual]);

  // Detiene el zoom en marcha donde este. Con `confirmar`, esa escala pasa al
  // estado --y con ella el dibujado nitido--; sin el, quien llama pone la suya.
  // Devuelve si habia un zoom en marcha.
  const pararZoom = useCallback((confirmar) => {
    const motor = zoomVivoRef.current;
    if (!motor.raf) return false;
    cancelAnimationFrame(motor.raf);
    motor.raf = 0;
    if (confirmar) {
      setScale(escalaVisualRef.current);
      setEscalaFijada(n => n + 1);
    }
    return true;
  }, []);

  // Abandona el dibujado nitido pendiente, o el de zoom que vaya a medias (ver
  // «NADA DE DIBUJADO NITIDO A MEDIO GESTO» en zoomHacia).
  const soltarDibujadoDeZoom = useCallback(() => {
    clearTimeout(renderDebounceRef.current);
    if (dibujoDeZoomRef.current) {
      renderSequenceRef.current += 1;      // tambien si aun iba por el detalle y no habia empezado la hoja
      dibujoDeZoomRef.current = false;
      dibujoVigenteRef.current = null;
      try { renderTaskRef.current?.cancel(); } catch { /* ya termino */ }
    }
    // Tambien el detalle a medias; el que ya se ve se queda, acompañando a la hoja.
    detalleSecuenciaRef.current += 1;
    try { detalleTareaRef.current?.cancel(); } catch { /* ya termino */ }
  }, []);

  // Cambiar de pagina, de giro o de documento con un zoom a medio camino: su
  // siguiente fotograma le pondria a la hoja nueva el tamaño de la anterior.
  useEffect(() => () => pararZoom(true), [currentPage, rotation, docNonce, pararZoom]);

  // Lleva el zoom un paso mas alla de a donde iba (`lnPaso`, el logaritmo del
  // factor) o a una escala concreta (`lnDestino`), con el punto (clientX,
  // clientY) quieto. Las muescas seguidas se suman AL OBJETIVO y no a la escala
  // del momento: dos muescas rapidas dan ×1,21, igual que dos lentas.
  const zoomHacia = useCallback(({ lnPaso = 0, lnDestino = null }, clientX, clientY) => {
    const cont = containerRef.current, hoja = wrapRef.current;
    const base = baseVpRef.current[`${currentPage}:${rotation}`];
    if (!cont || !hoja || !canvasRef.current || !base || !base.width) return;
    if (lnDestino === null && !lnPaso) return;
    const motor = zoomVivoRef.current;
    // Un viaje a la hoja entera en marcha se detiene donde va: manda la rueda.
    if (motor.raf && motor.tipo !== 'rueda') {
      cancelAnimationFrame(motor.raf);
      motor.raf = 0;
    }

    // Sin zoom en marcha, la escala sale del propio rectangulo de la hoja y no
    // del estado: geometria y escala del mismo instante (su desfase era otra
    // forma de perder el punto). En marcha, es la del ultimo fotograma.
    const rect = hoja.getBoundingClientRect();
    const lnAhora = motor.raf ? motor.lnActual : Math.log(rect.width / base.width);
    if (!Number.isFinite(lnAhora)) return;
    const limites = limitesDeZoom({
      anchoHoja: base.width, altoHoja: base.height,
      anchoVista: cont.clientWidth, altoVista: cont.clientHeight,
    });
    if (seguidaRef.current.activa) limites.maximo = escalaMaxima(seguidaRef.current.disposicion, limites.maximo);
    const lnPedido = lnDestino !== null ? lnDestino : (motor.raf ? motor.lnObjetivo : lnAhora) + lnPaso;
    motor.lnObjetivo = objetivoDelZoom(lnPedido, lnAhora, limites);
    motor.lnActual = lnAhora;
    motor.punto = puntoParaElZoom(motor.punto, rect, clientX, clientY, Math.exp(lnAhora));
    motor.base = base;
    if (motor.raf || motor.lnObjetivo === lnAhora) return;   // ya en marcha, o en el tope

    motor.tipo = 'rueda';
    fitModeRef.current = 'custom';
    setFitMode('custom');
    // NADA DE DIBUJADO NITIDO A MEDIO GESTO. El pendiente, o el que estuviera
    // a medias, era para una escala que ya no va a quedar, y le robaba los
    // fotogramas al suavizado: medido en el banco, alejando con muescas
    // seguidas, uno de cada veinte fotogramas pasaba de 50 ms. Solo se
    // abandona el de zoom; el de una pagina o un documento nuevo sigue. Al
    // terminar el gesto se pide otro (`escalaFijada`).
    soltarDibujadoDeZoom();
    const fotograma = () => {
      const ahora = performance.now();
      const { ln, llegado } = suavizar(motor.lnActual, motor.lnObjetivo, ahora - motor.ultimo);
      motor.ultimo = ahora;
      motor.lnActual = ln;
      aplicarEscala(Math.exp(ln), motor.punto, motor.base);
      if (llegado) {
        motor.raf = 0;
        setScale(Math.exp(ln));
        setEscalaFijada(n => n + 1);
      } else {
        motor.raf = requestAnimationFrame(fotograma);
      }
    };
    motor.ultimo = performance.now();
    motor.raf = requestAnimationFrame(fotograma);
  }, [currentPage, rotation, aplicarEscala, soltarDibujadoDeZoom]);

  // + y - del teclado y Ctrl+1, por el mismo camino y anclados al centro de la
  // vista. Antes cambiaban la escala del ESTADO sin tocar la de la pantalla:
  // medido en el banco, con «+» el plano no crecia y la capa de marcas si, y
  // quedaban desplazadas 1.626 px.
  const zoomDesdeElCentro = useCallback((pedido) => {
    const cont = containerRef.current;
    if (!cont) return;
    const r = cont.getBoundingClientRect();
    zoomHacia(pedido, r.left + cont.clientWidth / 2, r.top + cont.clientHeight / 2);
  }, [zoomHacia]);
  const zoomIn = useCallback(() => zoomDesdeElCentro({ lnPaso: Math.log(PASO_DE_TECLADO) }), [zoomDesdeElCentro]);

  // ── LA VISTA DE APERTURA (docs/archivos/28) ───────────────────────────────
  //
  // Una vez por documento: ir a su hoja y, con ella ya encuadrada, ponerla al zoom y con el punto guardado en el
  // centro, por el MISMO camino que la rueda (`aplicarEscala`), así la hoja nítida y las marcas siguen como siempre.
  // Una dirección con ?pagina= (llegada desde «Citado en») manda sobre ella.
  const aperturaPendienteRef = useRef(null);
  const aperturaHechaRef = useRef(null);
  useEffect(() => {
    const v = vistaDeApertura?.listo ? vistaDeApertura.vista : null;
    if (!numPages || aperturaHechaRef.current === nodeId) return;
    if (!vistaDeApertura?.listo) return;
    aperturaHechaRef.current = nodeId;
    if (v?.tipo !== 'pdf' || paginaPedida.current || marcaDeLaDireccion(window.location.search).pagina) return;
    const pagina = Math.max(1, Math.min(v.pagina, numPages));
    aperturaPendienteRef.current = { ...v, pagina };
    if (pagina !== currentPage) goToPage(pagina);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [numPages, vistaDeApertura, nodeId]);
  useEffect(() => {
    const v = aperturaPendienteRef.current;
    if (!v || encuadrado !== docNonce || currentPage !== v.pagina) return;
    const base = baseVpRef.current[`${currentPage}:${rotation}`];
    if (!base?.width) return;
    const raf = requestAnimationFrame(() => {
      const cont = containerRef.current;
      if (!cont || aperturaPendienteRef.current !== v) return;
      const r = cont.getBoundingClientRect();
      const rectVista = { left: r.left, top: r.top, width: cont.clientWidth, height: cont.clientHeight };
      const e = encuadreDePdf(v, base, rectVista);
      if (!e) return;
      aperturaPendienteRef.current = null;
      const { minimo, maximo } = limitesDeZoom({ anchoHoja: base.width, altoHoja: base.height,
                                                 anchoVista: cont.clientWidth, altoVista: cont.clientHeight });
      const escala = Math.max(minimo, Math.min(maximo, e.escala));
      pararZoom(false);
      fitModeRef.current = 'custom';
      setFitMode('custom');
      aplicarEscala(escala, e.punto, base);
      setScale(escala);
      setEscalaFijada(n => n + 1);
    });
    return () => cancelAnimationFrame(raf);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [encuadrado, docNonce, currentPage, rotation, vpInfo]);
  // LA VISTA QUE SE MIRA, para fijarla: la hoja, el zoom sobre la hoja entera y el punto que está en el centro.
  if (capturarVistaRef) {
    capturarVistaRef.current = () => {
      const cont = containerRef.current, hoja = wrapRef.current;
      const base = baseVpRef.current[`${currentPage}:${rotation}`];
      if (!cont || !hoja || !base) return null;
      const r = cont.getBoundingClientRect();
      return vistaDePdf({ pagina: currentPage, rectHoja: hoja.getBoundingClientRect(), base,
                          rectVista: { left: r.left, top: r.top, width: cont.clientWidth, height: cont.clientHeight } });
    };
  }
  const zoomOut = useCallback(() => zoomDesdeElCentro({ lnPaso: -Math.log(PASO_DE_TECLADO) }), [zoomDesdeElCentro]);

  // DOBLE CLIC = LA HOJA ENTERA, con un viaje de medio segundo, como en ACC.
  //
  // Termina en la MISMA vista que el boton «Ajustar pagina»: misma escala y
  // mismo centro (ver vistaDeHojaEntera). El viaje se ve como un zoom alrededor
  // del punto del plano que no se mueve (ver vistaIntermedia), y cada fotograma
  // coloca la hoja con la misma correccion medida que usa la rueda. La rueda o
  // un arrastre a medio viaje lo detienen donde va.
  const verHojaEntera = useCallback(() => {
    const cont = containerRef.current, hoja = wrapRef.current;
    const pad = hoja && hoja.parentElement;
    const base = baseVpRef.current[`${currentPage}:${rotation}`];
    if (!cont || !hoja || !pad || !base || !base.width) return;
    const habiaZoom = pararZoom(false);
    const rect = hoja.getBoundingClientRect();
    const desde = { escala: rect.width / base.width, left: rect.left, top: rect.top };
    if (!(desde.escala > 0)) return;
    const zona = cont.getBoundingClientRect();
    const relleno = getComputedStyle(pad);
    const hasta = vistaDeHojaEntera({
      anchoHoja: base.width, altoHoja: base.height,
      vista: { left: zona.left + cont.clientLeft, top: zona.top + cont.clientTop, ancho: cont.clientWidth, alto: cont.clientHeight },
      relleno: {
        izquierda: parseFloat(relleno.paddingLeft) || 0, derecha: parseFloat(relleno.paddingRight) || 0,
        arriba: parseFloat(relleno.paddingTop) || 0, abajo: parseFloat(relleno.paddingBottom) || 0,
      },
    });

    // YA SE VE LA HOJA ENTERA (a menos de medio pixel) y no habia zoom que cortar:
    // no hay viaje ni dibujado nitido que pedir. Pedirlo redibujaba la hoja entera,
    // en el bufer, con la misma imagen (ver `fitTo`).
    if (!habiaZoom && Math.abs(desde.escala - hasta.escala) * base.width < 0.5
      && Math.abs(desde.left - hasta.left) < 0.5 && Math.abs(desde.top - hasta.top) < 0.5) {
      fitModeRef.current = 'page';
      setFitMode('page');
      return;
    }

    // Mientras viaja, el observador de tamaño no puede reencuadrar por su cuenta.
    fitModeRef.current = 'custom';
    soltarDibujadoDeZoom();
    const motor = zoomVivoRef.current;
    motor.tipo = 'hoja-entera';
    const t0 = performance.now();
    const fotograma = () => {
      const fraccion = Math.min(1, (performance.now() - t0) / DURACION_DE_HOJA_ENTERA_MS);
      const v = vistaIntermedia(desde, hasta, fraccion);
      aplicarEscala(v.escala, { ux: 0, uy: 0, clientX: v.left, clientY: v.top }, base);
      if (fraccion < 1) {
        motor.raf = requestAnimationFrame(fotograma);
        return;
      }
      motor.raf = 0;
      fitModeRef.current = 'page';
      setFitMode('page');
      setScale(hasta.escala);
      setEscalaFijada(n => n + 1);
    };
    motor.raf = requestAnimationFrame(fotograma);
  }, [currentPage, rotation, aplicarEscala, pararZoom, soltarDibujadoDeZoom]);

  // Ajustar a página / ancho según el tamaño real del contenedor
  // `porTamano`: no lo pidio nadie, cambio el sitio (la ventana, la barra lateral al aparecer). Leyendo, no se mueve de donde
  // se iba: centraba la pagina y, si se habia empezado a bajar nada mas abrir, volvia arriba.
  const fitTo = useCallback(async (mode, porTamano = false) => {
    const pdf = pdfDocRef.current, cont = containerRef.current;
    if (!pdf || !cont) return;
    try {
      const page = await pdf.getPage(currentPage);
      const vp1 = page.getViewport({ scale: 1, rotation: giroDeLaHoja(page, rotation) });
      const encuadre = escalaDeEncuadre(mode, vp1, cont);
      // Un zoom a medio camino pisaria este encuadre en su siguiente fotograma.
      const habiaZoom = pararZoom(false);
      const leyendo = seguidaRef.current, ancla = leyendo.ancla();
      fitModeRef.current = mode;
      ponerEscalaVisual(encuadre);
      setFitMode(mode);
      setDesplazamiento({ x: 0, y: 0 });
      // EL LIENZO, A SU TAMAÑO EN EL ACTO. El centrado de abajo mide el scroll en
      // el siguiente fotograma; si para entonces la escala nueva no ha llegado al
      // lienzo --React aun no lo ha pintado, y uno recien montado mide 300×150--
      // centra ese tamaño y la hoja se queda desplazada hasta que la toquen.
      // Medido en el banco: 1 de cada 12 aperturas con HEAD, a (+397, +312) px.
      baseVpRef.current[`${currentPage}:${rotation}`] = { width: vp1.width, height: vp1.height };
      if (canvasRef.current) {
        canvasRef.current.style.width = `${vp1.width * escalaVisualRef.current}px`;
        canvasRef.current.style.height = `${vp1.height * escalaVisualRef.current}px`;
      }
      // Con holgura alrededor, encuadrar tiene que dejar la hoja EN EL CENTRO
      // de esa holgura; si no, apareceria pegada a una esquina.
      // En la lectura seguida, por donde se iba leyendo.
      if (leyendo.activa) leyendo.colocar(porTamano || ancla > 0 ? ancla : null, porTamano);
      else requestAnimationFrame(() => {
        const c = containerRef.current;
        if (!c || seguidaRef.current.activa) return;
        c.scrollLeft = (c.scrollWidth - c.clientWidth) / 2;
        c.scrollTop = (c.scrollHeight - c.clientHeight) / 2;
      });
      setScale(encuadre);
      // EL DIBUJADO NITIDO SE FUERZA SOLO SI SE CORTO UN ZOOM: ese zoom abandono
      // el suyo al empezar (ver `escalaFijada`). Sin zoom en marcha basta con
      // `setScale`: si la escala no cambia, la hoja dibujada ya es la buena.
      // Forzarlo siempre la redibujaba entera, en el bufer, al REABRIR un plano:
      // el primer aviso del ResizeObserver reencuadra sin cambiar nada. Medido en
      // produccion con 004122: 12,6 s de hilo ocupado despues de verse la hoja.
      if (habiaZoom) setEscalaFijada(n => n + 1);
    } catch { /* el documento puede estar cerrándose */ }
  }, [currentPage, rotation, pararZoom, ponerEscalaVisual]);

  // Una hoja nueva que no mide lo que la anterior: el mismo ajuste, para ella (lo pide renderPage). Devuelve su escala,
  // o null si ya estaba bien o el usuario tiene su propio zoom, que se respeta.
  useEffect(() => {
    encuadrarRef.current = (clave, base, escalaActual) => {
      const cont = containerRef.current, modo = fitModeRef.current;
      if (!cont || modo === 'custom' || seguidaRef.current.activa) return null;
      const escala = escalaDeEncuadre(modo, base, cont);
      if (Math.abs(escala / escalaActual - 1) < 0.002) return null;
      ponerEscalaVisual(escala);
      if (canvasRef.current) {
        canvasRef.current.style.width = `${base.width * escala}px`;
        canvasRef.current.style.height = `${base.height * escala}px`;
      }
      cont.scrollLeft = (cont.scrollWidth - cont.clientWidth) / 2;
      cont.scrollTop = (cont.scrollHeight - cont.clientHeight) / 2;
      setScale(escala);
      return escala;
    };
  }, [ponerEscalaVisual]);

  // Al abrir un documento, ajustarlo a la vista (no 100% arbitrario).
  //
  // VA POR `docNonce` Y NO POR `loading`: al reutilizar un documento del
  // almacen, `loading` no llega a cambiar (se pone y se quita en el mismo
  // lote), asi que el plano se quedaba con el zoom del anterior. Segundo
  // defecto de lo mismo, y por eso se corrigen juntos.
  useEffect(() => {
    if (loading || !pdfDocRef.current) return undefined;
    if (encuadradoRef.current === docNonce) return undefined;
    encuadradoRef.current = docNonce;
    let vivo = true;
    (async () => {
      // Si el encuadre falla, NO se puede quedar el plano sin dibujar: se
      // marca igual y se pinta a la escala que haya.
      // Con vista previa ya movida por el usuario se conserva SU encuadre.
      try {
        if (!(vistaTocadaRef.current && await mantenerEncuadreDeLaVista())) await fitTo('page');
      } catch { /* se dibuja igual */ }
      cronoMarca('encuadrado');
      if (vivo) setEncuadrado(docNonce);
    })();
    return () => { vivo = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, docNonce]);

  // LA HOJA OCUPA SU SITIO ANTES DE QUE CONTESTE pdf.js.
  //
  // Con un plano pesado, `fitTo` no puede encuadrar hasta que el documento
  // abre (medido: 3 s en el de 72 MB), y sin caja la vista previa no tendria
  // donde ponerse. La imagen tiene el MISMO lado que la lamina, y el encuadre
  // solo depende de esa proporcion y del contenedor: al llegar el documento,
  // `fitTo` calcula la misma caja y no se mueve nada.
  const encajarConLaVista = useCallback((img) => {
    const cont = containerRef.current, lienzo = canvasRef.current;
    if (!cont || !lienzo || !img || !img.naturalWidth || !img.naturalHeight) return;
    // Ya encuadro su documento: manda el. (Tiene que ser el de ESTA lamina: el
    // encuadre de la anterior no cuenta, y con el primer documento `docNonce`
    // empieza en 0 igual que el ref.)
    if (documentoAbierto && encuadradoRef.current === docNonce) return;
    // Llega la vista previa con la miniatura ya puesta y el usuario ya la movio:
    // la caja ya esta, y recentrarla le quitaria el sitio.
    if (vistaTocadaRef.current) return;
    const proporcion = img.naturalWidth / img.naturalHeight;
    const ancho = Math.max(40, Math.min(cont.clientWidth - 64, (cont.clientHeight - 64) * proporcion));
    lienzo.style.width = `${ancho}px`;
    lienzo.style.height = `${ancho / proporcion}px`;
    centrandoRef.current = performance.now();
    requestAnimationFrame(() => {
      const c = containerRef.current;
      if (!c || seguidaRef.current.activa) return;
      centrandoRef.current = performance.now();
      c.scrollLeft = (c.scrollWidth - c.clientWidth) / 2;
      c.scrollTop = (c.scrollHeight - c.clientHeight) / 2;
    });
  }, [documentoAbierto, docNonce]);

  // LA LAMINA SE PUEDE MIRAR SIN PDF (mosaicos, docs/archivos/15).
  //
  // El zoom del lector necesita la «base» --el tamaño de la hoja a escala 1--,
  // y hasta hoy solo la daba pdf.js: por eso, mientras el PDF bajaba, la rueda
  // no hacia nada (20-sep-2026, el propietario: «no me deja acercar con el
  // scroll»). El mosaico sabe cuanto mide la hoja, asi que sirve de base: la
  // lamina se encuadra, se acerca y se pasea desde el primer segundo, y cuando
  // el PDF llega toma el relevo sin que se mueva nada.
  //
  // (La fuente del mosaico, `fuenteMosaico`, y `hayMosaico` estan arriba: los
  // necesitan el efecto que abre cada documento y la espera.)
  const encajadoPorMosaicoRef = useRef(false);
  const alMosaico = useCallback((e) => {
    if (e && e.hojaPt && e.hojaPt.width > 0) {
      hojaDelMosaicoRef.current = { fuente: fuenteMosaico, hojaPt: { width: e.hojaPt.width, height: e.hojaPt.height } };
      const clave = `${currentPage}:${rotation}`;
      if (!baseVpRef.current[clave]) baseVpRef.current[clave] = { width: e.hojaPt.width, height: e.hojaPt.height };
      if (!encajadoPorMosaicoRef.current && !documentoAbierto) {
        // El manifiesto llega enseguida, a veces antes de que el contenedor
        // tenga tamaño: encuadrar entonces dejaba la hoja en 40 px (medido con
        // `?frio=1`). Se espera a que haya sitio de verdad.
        //
        // Y SE HACE AQUI, NO CON `encajarConLaVista`: ese respeta «el usuario
        // ya movio la vista», pero una hoja de 40 px no es una eleccion de
        // nadie, es un encuadre hecho a destiempo (medido: contenedor de
        // 1265x657 y hoja de 40x28, sin teselas porque no se veia).
        const encuadrar = (intentos) => {
          const cont = containerRef.current, lienzo = canvasRef.current;
          if (!cont || !lienzo || cont.clientWidth <= 120 || cont.clientHeight <= 120) {
            if (intentos > 0) setTimeout(() => encuadrar(intentos - 1), 50);
            return;
          }
          encajadoPorMosaicoRef.current = true;
          // Si la hoja ya tiene un tamaño de ESTE documento (su vista previa),
          // se respeta. El de la lamina anterior no vale: al cambiar de lamina
          // la caja sigue siendo la suya hasta que la nueva se encuadra.
          const actual = parseFloat(lienzo.style.width) || 0;
          if (actual >= 120 && vistaPuestaRef.current) return;
          const proporcion = e.hojaPt.width / e.hojaPt.height;
          const ancho = Math.min(cont.clientWidth - 64, (cont.clientHeight - 64) * proporcion);
          lienzo.style.width = `${ancho}px`;
          lienzo.style.height = `${ancho / proporcion}px`;
          // Centrar en el acto (leer scrollWidth ya recalcula): sin esperar a un
          // fotograma, que con la ventana detras puede no llegar.
          centrandoRef.current = performance.now();
          if (seguidaRef.current.activa) return;     // aun manda el anterior: al dejarlo se centra (ver eraSeguidaRef)
          cont.scrollLeft = (cont.scrollWidth - cont.clientWidth) / 2;
          cont.scrollTop = (cont.scrollHeight - cont.clientHeight) / 2;
        };
        encuadrar(40);
      }
      if (fuenteMosaico) setMosaicoDe(fuenteMosaico.clave);
    }
    if (alEstadoMosaico) alEstadoMosaico(e);
  }, [currentPage, rotation, documentoAbierto, alEstadoMosaico, fuenteMosaico]);
  useEffect(() => { encajadoPorMosaicoRef.current = false; }, [nodeId, versionId]);

  // MIENTRAS SOLO HAY VISTA PREVIA, LO QUE HAGA EL USUARIO MANDA. Se apunta si
  // movio la hoja (arrastre, rueda o barras); el centrado propio de arriba no
  // cuenta, por eso la marca de tiempo.
  useEffect(() => {
    const cont = containerRef.current;
    if (!vistaPuesta || documentoAbierto || !cont) return undefined;
    // Basta con el scroll: arrastrar la hoja y las barras lo mueven, y el zoom
    // todavia no hace nada porque no hay documento del que sacar la escala.
    const tocar = () => { if (performance.now() - centrandoRef.current > 400) vistaTocadaRef.current = true; };
    cont.addEventListener('scroll', tocar, { passive: true });
    return () => { cont.removeEventListener('scroll', tocar); };
  }, [vistaPuesta, documentoAbierto]);

  // El encuadre que respeta lo que ya estaba en pantalla: la hoja se queda del
  // mismo tamaño y en el mismo sitio, y solo cambia de rasterizada a vectorial.
  const mantenerEncuadreDeLaVista = useCallback(async () => {
    const pdf = pdfDocRef.current, lienzo = canvasRef.current;
    if (!pdf || !lienzo) return false;
    const anchoEnPantalla = parseFloat(lienzo.style.width);
    if (!(anchoEnPantalla > 0)) return false;
    const page = await pdf.getPage(currentPage);
    const vp1 = page.getViewport({ scale: 1, rotation: giroDeLaHoja(page, rotation) });
    if (!(vp1.width > 0)) return false;
    baseVpRef.current[`${currentPage}:${rotation}`] = { width: vp1.width, height: vp1.height };
    const escala = anchoEnPantalla / vp1.width;
    ponerEscalaVisual(escala);
    fitModeRef.current = 'custom';
    setFitMode('custom');
    setScale(escala);
    return true;
  }, [currentPage, rotation, ponerEscalaVisual]);

  // Mantiene "ajustar a página/ancho" al redimensionar la ventana o el panel.
  const ultimaMedidaRef = useRef({ w: 0, h: 0 });
  useEffect(() => {
    const el = containerRef.current;
    if (!el || fitMode === 'custom' || typeof ResizeObserver === 'undefined') return undefined;
    let timer;
    const ro = new ResizeObserver(([entrada]) => {
      // DOS FRENOS, y los dos hacen falta.
      //
      // EL DEFECTO: este observador reencuadraba ante CUALQUIER aviso de
      // tamaño -- y un ResizeObserver avisa tambien nada mas engancharse,
      // aunque nada haya cambiado. Al pulsar otra lamina basta con que la
      // maquetacion se mueva un pixel (el nombre del fichero es mas largo, la
      // cabecera cambia de alto) para que se dispare y RECENTRE EL PLANO QUE
      // ESTAS MIRANDO. Es lo que el dueño describio: «el plano actual se
      // centra y despues de segundos recien aparece el otro».
      //
      //   1. Solo si el tamaño cambio DE VERDAD (mas de 2 px). Un aviso sin
      //      cambio real no es un cambio.
      //   2. Nunca mientras se esta trayendo otro documento: reencuadrar lo
      //      que esta a punto de desaparecer no sirve para nada y ademas se ve.
      //
      // LEYENDO, SE MIDE CON LA BARRA INCLUIDA: al pasar por una hoja mas ancha aparece la barra horizontal, y tomarlo por
      // un cambio de ventana reajustaba el zoom solo, a media lectura.
      const r = seguidaRef.current.activa ? { width: el.offsetWidth, height: el.offsetHeight } : entrada.contentRect;
      const ant = ultimaMedidaRef.current;
      if (Math.abs(r.width - ant.w) < 2 && Math.abs(r.height - ant.h) < 2) return;
      ultimaMedidaRef.current = { w: r.width, h: r.height };
      clearTimeout(timer);
      timer = setTimeout(() => {
        // Se vuelve a mirar AL DISPARAR, no al programar: en esos 120 ms el
        // usuario puede haber empezado a hacer zoom.
        if (ocupadoRef.current || fitModeRef.current === 'custom') return;
        fitTo(fitModeRef.current, true);
      }, 120);
    });
    ro.observe(el);
    return () => { clearTimeout(timer); ro.disconnect(); };
  }, [fitMode, fitTo]);
  const rotateRight = () => setRotation(r => (r + 90) % 360);
  const toggleFullscreen = () => {
    if (!document.fullscreenElement) {
      viewerRef.current?.requestFullscreen().catch(err => console.log(err));
    } else {
      document.exitFullscreen();
    }
  };
  // LOS BYTES QUE YA TENEMOS.
  //
  // El lector cargo el PDF entero para dibujarlo: `getData()` los devuelve
  // sin tocar la red. Con ellos se hace un blob de NUESTRO origen, y eso
  // desbloquea las dos cosas que antes obligaban a salir a una pestana de
  // Google: imprimir (un iframe de otro origen no deja llamar a print) y
  // descargar con el nombre real (una URL firmada descarga con el nombre
  // del objeto del almacen, o peor, la abre en el visor del navegador).
  const [descargando, setDescargando] = useState(false);
  const enCurso = async (hacer) => { setDescargando(true); try { return await hacer(); } finally { setDescargando(false); } };
  const bytesDelDocumento = async () => {
    const pdf = pdfDocRef.current;
    if (!pdf) return null;
    try {
      const datos = await pdf.getData();
      return new Blob([datos], { type: 'application/pdf' });
    } catch {
      return null;
    }
  };

  // LA COPIA CON MARCAS (docs/archivos/38). Si no se puede hacer se dice y no sale nada: una hoja sin marcas pasaría por buena.
  const copia = async () => {
    const pdf = pdfDocRef.current;
    if (!pdf) { toast.error('Espera a que el documento termine de abrir.'); return null; }
    const aviso = toast.loading('Preparando la copia…');
    try {
      const { copiaConMarcas } = await import('../utils/copiaDelPlano');
      const bytes = await copiaConMarcas({ pdf, datos: datosDeMarcas, pie: pieDeCopia(userName), quien: userName, versionDeLasMarcas, versionVigente,
        alAvanzar: (h, t) => toast.loading(`Preparando la copia… hoja ${h} de ${t}`, { id: aviso }) });
      toast.dismiss(aviso);
      return new Blob([bytes], { type: 'application/pdf' });
    } catch (e) {
      console.error('La copia con marcas falló', e);
      toast.error('No se pudo hacer la copia con las marcas. El original sí puedes sacarlo.', { id: aviso });
      return null;
    }
  };

  // Imprimir: iframe oculto con el blob PROPIO. Se llama a print() en el
  // onload -- hacerlo antes imprimia una hoja en blanco.
  const printDocument = async (conMarcas = false) => {
    const blob = conMarcas ? await enCurso(copia) : await bytesDelDocumento();
    if (conMarcas && !blob) return;
    if (!blob) { window.open(url, '_blank', 'noopener'); return; }
    const objectUrl = URL.createObjectURL(blob);
    const iframe = document.createElement('iframe');
    Object.assign(iframe.style, { position: 'fixed', right: 0, bottom: 0, width: 0, height: 0, border: 0 });
    iframe.src = objectUrl;
    iframe.onload = () => {
      try { iframe.contentWindow.focus(); iframe.contentWindow.print(); }
      catch { window.open(objectUrl, '_blank', 'noopener'); }
    };
    document.body.appendChild(iframe);
    // El blob y el iframe viven mientras dure el dialogo de impresion.
    setTimeout(() => {
      try { document.body.removeChild(iframe); } catch { /* ya removido */ }
      URL.revokeObjectURL(objectUrl);
    }, 120000);
  };

  // Descargar: el fichero cae con SU nombre, sin pestana intermedia.
  const downloadDocument = async (conMarcas = false) => {
    setDescargando(true);
    try {
      const blob = conMarcas ? await copia() : await bytesDelDocumento();
      if (conMarcas && !blob) return;
      if (!blob) { window.open(url, '_blank', 'noopener'); return; }
      const objectUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = objectUrl;
      const nombre = fileName || 'documento.pdf';
      a.download = conMarcas ? `${nombre.replace(/\.pdf$/i, '')}${versionDeLasMarcas?.version_number ? ` V${versionDeLasMarcas.version_number}` : ''} con marcas.pdf` : nombre;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(objectUrl), 10000);
    } finally {
      setDescargando(false);
    }
  };

  // Fullscreen Listener
  useEffect(() => {
    const handleFsChange = () => setIsFullscreen(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange', handleFsChange);
    return () => document.removeEventListener('fullscreenchange', handleFsChange);
  }, []);

  // Keyboard shortcuts
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (!viewerRef.current?.contains(document.activeElement) && document.activeElement !== document.body) return;
      // Ctrl+F / Cmd+F abre la búsqueda del documento (no la del navegador).
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        setSearchOpen(true);
        setTimeout(() => document.getElementById('pdf-search-input')?.focus(), 0);
        return;
      }
      if (['INPUT', 'SELECT', 'TEXTAREA'].includes(e.target?.tagName) || e.target?.isContentEditable) return;
      if (e.key === 'Escape' && searchOpen) { setSearchOpen(false); return; }
      const cont = containerRef.current;
      if (seguida.activa && cont && ['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', ' '].includes(e.key) && !e.ctrlKey && !e.metaKey) {
        // Leyendo, las flechas mueven un poco y AvPag una pantalla; si la pagina cabe entera, AvPag pasa a la siguiente.
        const haciaAbajo = e.key === 'ArrowDown' || e.key === 'PageDown' || (e.key === ' ' && !e.shiftKey);
        const flecha = e.key.startsWith('Arrow');
        const cabe = (wrapRef.current?.offsetHeight || 0) <= cont.clientHeight;
        e.preventDefault();
        if (!flecha && cabe) goToPage(currentPage + (haciaAbajo ? 1 : -1));
        else cont.scrollBy({ top: (haciaAbajo ? 1 : -1) * (flecha ? 90 : cont.clientHeight * 0.9), behavior: flecha ? 'auto' : 'smooth' });
        return;
      }
      if (e.key === 'ArrowLeft' || e.key === 'ArrowUp' || e.key === 'PageUp') {
        e.preventDefault(); goToPage(currentPage - 1);
      } else if (e.key === 'ArrowRight' || e.key === 'ArrowDown' || e.key === 'PageDown') {
        e.preventDefault(); goToPage(currentPage + 1);
      } else if (e.key === 'Home') {
        e.preventDefault(); goToPage(1);
      } else if (e.key === 'End') {
        e.preventDefault(); goToPage(numPages);
      } else if (e.key === '+' || e.key === '=') {
        e.preventDefault(); zoomIn();
      } else if (e.key === '-') {
        e.preventDefault(); zoomOut();
      } else if ((e.ctrlKey || e.metaKey) && e.key === '0') {
        e.preventDefault(); fitTo('page');
      } else if ((e.ctrlKey || e.metaKey) && e.key === '1') {
        e.preventDefault(); zoomDesdeElCentro({ lnDestino: 0 });
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [currentPage, numPages, searchOpen, fitTo, goToPage, zoomIn, zoomOut, zoomDesdeElCentro, seguida.activa]);

  // LA RUEDA ES ZOOM EN CUALQUIER PUNTO DEL ESCENARIO, como en ACC: sobre la
  // hoja y sobre el margen gris.
  //
  // Medido en el banco antes de este cambio: sobre la hoja acercaba ×1,2 de
  // golpe; sobre el margen gris DESPLAZABA la vista (el scroll nativo del
  // contenedor, 100 px por muesca), y solo sobre las barras de desplazamiento
  // cambiaba de pagina. El mismo gesto hacia tres cosas segun donde cayera el
  // cursor, y al alejar un plano --justo cuando mas margen hay a la vista-- la
  // rueda dejaba de alejar y empezaba a mover la hoja: de 20 muescas, 16
  // desplazaron en vez de alejar.
  //
  // La pagina se cambia con las flechas, RePag/AvPag y la barra de arriba.
  // `preventDefault` siempre, tambien si el evento no trae zoom: el scroll
  // nativo pelearia con la correccion del punto en cada fotograma.
  // Con mosaico, la rueda funciona AUNQUE NO HAYA PDF: la base la pone el
  // mosaico (ver «LA LAMINA SE PUEDE MIRAR SIN PDF»).
  useEffect(() => {
    if ((loading && !hayMosaico) || error) return undefined;
    const container = containerRef.current;
    if (!container) return undefined;
    const alGirarLaRueda = (e) => {
      // LECTURA SEGUIDA: la rueda baja, y lo hace el navegador. Con Ctrl (o el pellizco del panel tactil), zoom.
      if (seguidaRef.current.activa && !e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      ultimoGestoRef.current = performance.now();
      zoomHacia({ lnPaso: pasoDeRueda(e) }, e.clientX, e.clientY);
    };
    container.addEventListener('wheel', alGirarLaRueda, { passive: false });
    return () => container.removeEventListener('wheel', alGirarLaRueda);
  }, [loading, hayMosaico, error, zoomHacia]);

  // AL DESPLAZAR LA VISTA (arrastre, barras), el detalle se rehace para la zona
  // nueva en cuanto la vista se queda quieta. Mientras tanto, lo que asome
  // fuera del detalle se ve con la imagen de la hoja entera.
  useEffect(() => {
    if (loading || error) return undefined;
    const container = containerRef.current;
    if (!container) return undefined;
    let espera = 0;
    const alDesplazar = () => {
      // En la lectura seguida el scroll lo mueve el navegador por su cuenta, y es justo cuando hay que preparar la
      // pagina que viene: contarlo como gesto dejaba al taller parado mientras se bajaba, y llegaban en blanco.
      if (!seguidaRef.current.activa) ultimoGestoRef.current = performance.now();
      clearTimeout(espera);
      espera = setTimeout(() => dibujarDetalle(), 100);
    };
    container.addEventListener('scroll', alDesplazar, { passive: true });
    // Y si cambia el tamaño de la vista (miniaturas, cinta, pantalla completa):
    // asoma plano que el detalle no tenia.
    const vigia = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(alDesplazar);
    if (vigia) vigia.observe(container);
    return () => {
      clearTimeout(espera);
      container.removeEventListener('scroll', alDesplazar);
      if (vigia) vigia.disconnect();
    };
  }, [loading, error, dibujarDetalle]);

  // El menu de zoom se cierra como se espera de un menu: Escape o clic fuera.
  useEffect(() => {
    if (!zoomMenuOpen) return;
    const alTeclear = (e) => { if (e.key === 'Escape') setZoomMenuOpen(false); };
    const alPulsar = (e) => {
      if (!e.target.closest || !e.target.closest('[role="menu"]')) setZoomMenuOpen(false);
    };
    document.addEventListener('keydown', alTeclear);
    document.addEventListener('mousedown', alPulsar);
    return () => {
      document.removeEventListener('keydown', alTeclear);
      document.removeEventListener('mousedown', alPulsar);
    };
  }, [zoomMenuOpen]);

  // --- Click & Drag Panning Logic ---
  const handleMouseDown = (e) => {
    // LA RUEDA PULSADA ARRASTRA SIEMPRE, tenga o no una herramienta activa.
    // Es el gesto de ACC y el de cualquier CAD: no obliga a soltar la
    // herramienta para recolocar la lamina. Antes quedaba bloqueada por el
    // guardia de abajo en cuanto se elegia una marca.
    const conLaRueda = e.button === 1;
    // Con una herramienta activa, el clic IZQUIERDO sobre la hoja es para
    // dibujar, no para panear.
    if (!conLaRueda && tool !== 'pan' && wrapRef.current && wrapRef.current.contains(e.target)) return;
    if (e.button !== 0 && e.button !== 1) return;
    if (!conLaRueda && e.target.closest?.('.textLayer span, .pdf-enlace')) return;   // seleccionar texto o seguir un enlace
    e.preventDefault(); // Evitar scroll automático al usar click central
    pararZoom(true);    // arrastrar manda: un zoom a medio camino se detiene donde esta
    setIsDragging(true);
    dragStart.current = {
      x: e.clientX,
      y: e.clientY,
      scrollLeft: containerRef.current.scrollLeft,
      scrollTop: containerRef.current.scrollTop
    };
  };

  // Con una herramienta de marcar, la pagina bajo el raton pasa a ser la actual: las marcas se ponen en la hoja viva.
  const herramientaRef = useRef(tool);
  useEffect(() => { herramientaRef.current = tool; }, [tool]);
  const elegirHoja = useCallback((p) => {
    if (herramientaRef.current !== 'pan' && retenerRef.current() !== 'siempre') seguidaRef.current.elegir(p);
  }, []);

  const handleMouseMove = (e) => {
    if (!isDragging) return;
    const dx = e.clientX - dragStart.current.x;
    const dy = e.clientY - dragStart.current.y;
    containerRef.current.scrollLeft = dragStart.current.scrollLeft - dx;
    containerRef.current.scrollTop = dragStart.current.scrollTop - dy;
  };

  const handleMouseUp = () => setIsDragging(false);

  // Doble clic con la herramienta Mover: la hoja entera. Con una herramienta de
  // medir o marcar activa, el doble clic es suyo (cierra la medida o el area).
  const alHacerDobleClic = (e) => {
    if (tool !== 'pan' || e.button !== 0) return;
    if (e.target.closest && e.target.closest('button, a, input, select, textarea, .textLayer span')) return;
    e.preventDefault();
    verHojaEntera();
  };

  // --- Render ---
  // SOLO LA PRIMERA VEZ SE VACIA LA PANTALLA.
  //
  // Antes esto era `if (loading)` a secas, y al saltar a otra lamina de la
  // carpeta devolvia la pantalla de carga EN LUGAR DE TODO EL LECTOR: se iban
  // la barra, el mando y LA CINTA, y volvian a construirse. Por eso el salto
  // se sentia en toda la ventana en vez de solo en el plano.
  //
  // Con un documento ya abierto, la carga del siguiente ocurre DENTRO del
  // escenario: la cinta no se entera, y el plano anterior se queda a la vista
  // hasta que el nuevo esta listo -- que es como se comporta ACC.
  // NO HAY PANTALLA APARTE PARA LA PRIMERA APERTURA.
  //
  // La habia, y por eso se veian DOS cargas seguidas: primero el logo sobre
  // un fondo desnudo --sin barra, sin herramientas-- y despues el lector
  // entero con el logo otra vez encima de la hoja en blanco. Dos estados para
  // una sola espera; el dueno lo describio como «de la imagen 01 pasa a la
  // 02».
  //
  // Ahora el lector se dibuja COMPLETO desde el primer instante y la marca
  // espera dentro, sobre la hoja. Una sola pantalla de principio a fin, y
  // cuando termina, el plano aparece donde ya estaba mirando.

  if (error && cortado) {
    const hayOtraVigente = !!versionDeLasMarcas && !!versionVigente && String(versionDeLasMarcas.id) !== String(versionVigente.id);
    return (
      <div style={styles.center} role="alert">
        <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="#734500" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M12 4 2.8 20h18.4z" /><path d="M12 10v4.5" /><path d="M12 17.2h.01" />
        </svg>
        <div style={{ fontSize: 16, fontWeight: 600, color: '#141413', marginTop: 12 }}>Este archivo está incompleto</div>
        <div style={{ fontSize: 14, color: '#72706b', marginTop: 4, maxWidth: 420, textAlign: 'center' }}>
          Le falta el final: se subió antes de terminar de generarse. {hayOtraVigente ? 'Hay una versión más nueva.'
            : onNuevaVersion ? 'Sube el archivo completo como nueva versión.' : 'Hay que subir el archivo completo como nueva versión.'}
        </div>
        <div className="pdf-error-actions">
          {hayOtraVigente ? onIrAVersion && <button type="button" onClick={() => onIrAVersion(versionVigente.id)} style={styles.downloadBtn}>Ver la vigente</button>
            : onNuevaVersion && <button type="button" onClick={onNuevaVersion} style={styles.downloadBtn}>Subir nueva versión</button>}
          <a href={url} target="_blank" rel="noopener noreferrer" style={styles.downloadBtn}>Descargar archivo</a>
          {onClose && <button type="button" onClick={onClose} style={styles.downloadBtn}>Cerrar</button>}
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div style={styles.center} role="alert">
        <svg width="48" height="48" viewBox="0 0 24 24" fill="#b93535">
          <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm1 15h-2v-2h2v2zm0-4h-2V7h2v6z"/>
        </svg>
        <div style={{ fontSize: 14, color: '#72706b', marginTop: 12 }}>No se pudo cargar el PDF</div>
        <details className="pdf-error-details">
          <summary>Ver detalle técnico</summary>
          <div>{error}</div>
        </details>
        <div className="pdf-error-actions">
          <button type="button" onClick={() => setRetryNonce(n => n + 1)} style={styles.downloadBtn}>Reintentar</button>
          <a href={url} target="_blank" rel="noopener noreferrer" style={styles.downloadBtn}>Descargar archivo</a>
          {onClose && <button type="button" onClick={onClose} style={styles.downloadBtn}>Cerrar</button>}
        </div>
      </div>
    );
  }

  // La identidad se enseña aquí SOLO si nadie la enseña fuera (o si estamos en
  // pantalla completa, donde la cabecera del expediente ya no está).
  const mostrarIdentidad = !hideTitle || isFullscreen;
  // La paginación. Sin cajetín vive arriba, en el centro; con él baja al pie (LDA-1 P3 y D4).
  const paginacion = (
    <div className="pdf-pagenav">
      <button className="pdf-ico" aria-label="Página anterior" title="Página anterior"
        onClick={() => goToPage(currentPage - 1)} disabled={currentPage <= 1}><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d="M15 5l-7 7 7 7"/></svg></button>
      <input aria-label="Número de página" inputMode="numeric" type="number"
        value={pageDraft} min={1} max={numPages}
        onChange={(e) => setPageDraft(e.target.value)}
        onBlur={() => goToPage(Number(pageDraft) || currentPage)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') { e.preventDefault(); goToPage(Number(pageDraft) || currentPage); e.currentTarget.blur(); }
          if (e.key === 'Escape') { setPageDraft(String(currentPage)); e.currentTarget.blur(); }
        }} />
      <span>de {numPages || '—'}</span>
      <button className="pdf-ico" aria-label="Página siguiente" title="Página siguiente"
        onClick={() => goToPage(currentPage + 1)} disabled={currentPage >= numPages}><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d="M9 5l7 7-7 7"/></svg></button>
    </div>
  );

  return (
    <ContextoDelLector.Provider value={sitios}>
    <div ref={viewerRef} className={`pdf-viewer${cajetin ? ' pdf-viewer--alephia' : ''}`} tabIndex={-1} aria-busy={pageRendering}>

      <div className={`pdf-topbar${cajetin ? ' pdf-topbar--cajetin' : ''}`} role="toolbar" aria-label="Controles del documento">
        <div className="pdf-topbar__left">
          <button className="pdf-ico" onClick={() => setShowSidebar(!showSidebar)}
            aria-label="Panel de miniaturas" aria-pressed={showSidebar} title="Miniaturas de páginas">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d="M3 6h18M3 12h18M3 18h18"/></svg>
          </button>
          <button className="pdf-ico" aria-label="Buscar en el documento" aria-pressed={searchOpen}
            title="Buscar (Ctrl+F)"
            onClick={() => { setSearchOpen(o => !o); setTimeout(() => document.getElementById('pdf-search-input')?.focus(), 0); }}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.6-3.6"/></svg>
          </button>

          {searchOpen ? (
            <div className="pdf-search">
              <input id="pdf-search-input" value={searchQuery} placeholder="Buscar en el documento…"
                onChange={e => {
                  const v = e.target.value;
                  setSearchQuery(v);
                  if (busquedaVivaRef.current) clearTimeout(busquedaVivaRef.current);
                  busquedaVivaRef.current = setTimeout(() => {
                    runSearch(v);
                  }, 300);
                }}
                onKeyDown={e => {
                  if (e.key === 'Enter') { e.preventDefault(); matches.length ? gotoMatch(e.shiftKey ? -1 : 1) : runSearch(searchQuery); }
                  if (e.key === 'Escape') setSearchOpen(false);
                }} />
              <span className="pdf-search__count">
                {matches.length ? `${matchIdx + 1} de ${matches.length}${searching ? '…' : ''}`
                  : searching ? searching
                  : searchQuery.trim().length >= 2 ? 'Sin resultados' : ''}
              </span>
              <button onClick={() => gotoMatch(-1)} disabled={!matches.length} title="Anterior (Shift+Enter)">‹</button>
              <button onClick={() => gotoMatch(1)} disabled={!matches.length} title="Siguiente (Enter)">›</button>
            </div>
          ) : cajetin ? cajetin({ apaisada }) : mostrarIdentidad && (
            <div className="pdf-ident">
              {versionLabel && (onVersionClick ? (
                <button className="pdf-chip-ver pdf-chip-ver--menu" onClick={onVersionClick}
                  title="Versiones">
                  {versionLabel}
                  <svg width="9" height="9" viewBox="0 0 24 24" fill="currentColor"><path d="M7 10l5 5 5-5z"/></svg>
                </button>
              ) : (
                <span className="pdf-chip-ver" title={versionInfo || versionLabel}>{versionLabel}</span>
              ))}
              <span className="pdf-file-title" title={fileName}>{fileName}</span>
              {versionInfo && <span className="pdf-meta">{versionInfo}</span>}
            </div>
          )}
        </div>

        {!cajetin && (
          <div className="pdf-topbar__center">
            {paginacion}
          </div>
        )}

        <div className="pdf-topbar__right">
          {cajetin && accionesDelCajetin}
          {alEscritorio && (
            <button className="pdf-ico pdf-escritorio" onClick={alEscritorio}
              title={`Abrir en ${appEscritorio?.nombre || 'el escritorio'}`}>
              <SelloEscritorio app={appEscritorio} tamano={21} />
            </button>
          )}
          <SalidaDelPlano titulo="Imprimir" ocupado={descargando} icono={<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d="M6 9V3h12v6"/><rect x="4" y="9" width="16" height="7" rx="1.5"/><path d="M7 16h10v5H7z"/></svg>}
            opciones={pieDeCopia ? [
              { nombre: 'Con marcas y pie', detalle: 'Lo que ves, con versión, estado y fecha', hacer: () => printDocument(true) },
              { nombre: 'Original', detalle: 'El PDF tal cual', hacer: () => printDocument() },
            ] : null} alPulsar={() => printDocument()} />
          <SalidaDelPlano titulo={`Descargar ${fileName}`} ocupado={descargando} icono={<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d="M12 4v11M8 12l4 4 4-4"/><path d="M4 19h16"/></svg>}
            opciones={pieDeCopia ? [
              { nombre: 'Original', detalle: 'El PDF tal cual, con su huella', hacer: () => downloadDocument() },
              { nombre: 'Con marcas y pie', detalle: 'Lo que ves, con versión, estado y fecha', hacer: () => downloadDocument(true) },
            ] : null} alPulsar={() => downloadDocument()} />
          <span className="pdf-sep" />
          <button className="pdf-ico" onClick={toggleFullscreen}
            title={isFullscreen ? 'Salir de pantalla completa' : 'Pantalla completa'}>
            {isFullscreen ? <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5"/></svg> : <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg>}
          </button>

          {onClose && (
            <>
              <span className="pdf-sep" />
              <button className="pdf-ico" onClick={onClose} title="Cerrar" aria-label="Cerrar documento">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                  strokeWidth="1.5" strokeLinecap="round"><path d="M6 6l12 12M18 6 6 18"/></svg>
              </button>
            </>
          )}
        </div>
      </div>

      <div ref={setCuerpo} className="pdf-body">
        {showSidebar && (
          <div ref={sidebarRef} className={`pdf-sidebar${indice.length && pestanaLateral === 'indice' ? ' pdf-sidebar--indice' : ''}`}
            aria-label={indice.length ? 'Índice y páginas' : 'Miniaturas de páginas'}>
            {indice.length > 0 && (
              <div className="pdf-lateral-pest" role="tablist">
                <button role="tab" aria-selected={pestanaLateral === 'indice'} onClick={() => setPestanaLateral('indice')}>Índice</button>
                <button role="tab" aria-selected={pestanaLateral === 'paginas'} onClick={() => setPestanaLateral('paginas')}>Páginas</button>
              </div>
            )}
            {indice.length > 0 && pestanaLateral === 'indice' ? (
              <ol className="pdf-indice">
                {indice.map((e, k) => (
                  <li key={k}>
                    <button className={`pdf-indice__e${enElIndice.includes(k) ? ' es-actual' : ''}`}
                      style={{ paddingLeft: 12 + e.nivel * 14 }} disabled={!e.pagina}
                      onClick={() => e.pagina && goToPage(e.pagina)}>
                      <span>{e.titulo}</span>{e.pagina && <small>{e.pagina}</small>}
                    </button>
                  </li>
                ))}
              </ol>
            ) : Array.from({ length: numPages }, (_, k) => k + 1).map(pageNum => (
              <Thumbnail key={`${docNonce}:${pageNum}`} pdf={pdfDocRef.current} pageNum={pageNum}
                isActive={currentPage === pageNum} onIr={goToPage} />
            ))}
          </div>
        )}

        <div className="pdf-stage">
          {/* ZONA DEL LIENZO: el lienzo, su mando y la marca de espera.
              Antes la cinta y el mando FLOTABAN sobre el contenedor del
              lienzo, y cada vez que crecia uno habia que apartar al otro a
              mano (hubo hasta una regla con `:has()` empujando el mando hacia
              arriba). Eso no escala: cada pieza nueva obliga a recolocar las
              anteriores. Ahora la zona y la cinta son HERMANAS en una columna,
              asi que el lienzo se encoge solo cuando la cinta se abre y nada
              tapa a nada. */}
          <div ref={setMarco} className="pdf-lienzo-zona">
          <div ref={containerRef} className="pdf-canvas-container"
            // «Seleccionar y mover» lleva la FLECHA, como ACC; la mano solo mientras se arrastra la hoja (4-nov-2026,
            // el dueño: «aparece una manito y se queda con eso y no con el del cursor»).
            style={{ cursor: tool === 'pan' ? (isDragging ? 'grabbing' : 'default') : 'crosshair' }}
            onMouseDown={handleMouseDown} onMouseMove={handleMouseMove}
            onMouseUp={handleMouseUp} onMouseLeave={handleMouseUp}
            onDoubleClick={alHacerDobleClic}>


            {renderError && (
              <div className="pdf-render-error" role="alert">
                <span>{renderError}</span>
                <button type="button" onClick={() => renderPage(true)}>Reintentar</button>
              </div>
            )}

            {/* EL PLANO ANTERIOR SE APARTA MIENTRAS LLEGA EL NUEVO.
                Dejarlo puesto evitaba la pantalla en blanco, pero con planos
                pesados --paisajismo, 5 s de espera-- lo que parecia es que el
                clic no habia hecho nada: «sigue en el mismo plano y despues
                recien cambia». Ahora, EN CUANTO LA ESPERA SE NOTA (los mismos
                250 ms que gobiernan la marca), la hoja vieja se retira y queda
                la marca sola. Si el cambio es instantaneo --lamina ya
                preparada-- no se aparta nada: no hay parpadeo. */}
            {/* SIN DOCUMENTO LA ZONA SE OCULTA... salvo que haya imagen
                provisional (vista previa o miniatura): entonces la hoja ligera
                ya ocupa su sitio y es lo unico que se puede enseñar hasta que
                pdf.js abra el fichero. */}
            <div ref={ponerPad} className={`pdf-page-pad${numPages || vistaPuesta || hayMosaico ? '' : ' sin-documento'}${esperandoDocumento ? ' esperando' : ''}${seguida.activa ? ' seguida' : ''}`}
              style={seguida.activa ? cajaDe(seguida.disposicion, seguida.ancho) : undefined}>
              {seguida.activa && (
                <HojasDelDocumento taller={tallerDe(pdfDocRef.current)} disposicion={seguida.disposicion} medidaDe={seguida.medidaDe}
                  tramo={seguida.tramo} rotacion={rotation} onElegir={elegirHoja}
                  encima={(p) => (
                    <CapaDeVecina pdf={pdfDocRef.current} pagina={p} rotacion={rotation} escala={escalaDeMarcas} datos={nodeId ? datosDeMarcas : null}
                      resaltesDe={matches.length ? resaltesDe : null} userName={userName}
                      versionDeLasMarcas={versionDeLasMarcas} versionVigente={versionVigente} />
                  )} />
              )}
              <div ref={wrapRef}
                // ATENUADO HASTA QUE EL PLANO NUEVO ESTA PINTADO, no hasta
                // que termina la descarga. Soltarlo antes hacia lo que el
                // dueno describio: el plano viejo se AVIVABA y un instante
                // despues saltaba al nuevo -- dos movimientos donde deberia
                // haber uno. Ahora se aclara justo cuando aparece el nuevo.
                // Sin atenuado: durante la ESPERA la hoja ya no esta (la
                // aparta `.esperando`), y durante el DIBUJADO se quiere ver
                // como aparece, no verlo a media luz.
                className="pdf-page"
                style={seguida.activa ? sitioDe(seguida.disposicion, currentPage, seguida.medidaDe(currentPage))
                  : { transform: `translate(${desplazamiento.x}px, ${desplazamiento.y}px)` }}>
                <canvas ref={canvasRef} />
                {/* El detalle nitido de lo visible (ver dibujarDetalle). */}
                <canvas ref={detalleRef} className="pdf-detalle" aria-hidden="true" />
                {typeof sobreLaHoja === 'function' ? sobreLaHoja({ pagina: currentPage }) : sobreLaHoja}
                {/* LA IMAGEN PROVISIONAL, EXACTAMENTE SOBRE LA HOJA (ver arriba):
                    la vista previa legible si la hay y, si no, la miniatura.
                    Ocupa la caja del lienzo, asi que al retirarla no se mueve
                    ni el zoom, ni el centro, ni el scroll: solo cambia lo que
                    se ve dentro del mismo rectangulo. Si llega la vista previa
                    con la miniatura ya puesta, el navegador sigue enseñando la
                    miniatura hasta tener la otra: se afina, no parpadea. */}
                {imagenProvisional && !(documentoAbierto && vectorDibujado === docNonce) && !renderError && currentPage === 1 && (
                  <img className={`pdf-vista${vistaPuesta ? ' se-ve' : ''}`}
                       src={imagenProvisional} alt="" aria-hidden="true"
                       onLoad={(e) => {
                         encajarConLaVista(e.currentTarget);
                         cronoMarca(e.currentTarget.getAttribute('src') === vistaPrevia ? 'VISTA-PREVIA' : 'SILUETA');
                         setVistaPuesta(true);
                       }}
                       onError={(e) => {
                         // Si falla la vista previa, se vuelve a la miniatura.
                         if (vistaPrevia && e.currentTarget.getAttribute('src') === vistaPrevia) setVistaPrevia(null);
                         else setVistaPuesta(false);
                       }} />
                )}
                {/* LAS TESELAS (docs/archivos/15). Van encima del lienzo y de la
                    imagen de espera, en la MISMA caja: cada nivel esta dibujado a
                    su resolucion, asi que al acercar no se estira nada. Si el
                    documento no tiene mosaico preparado, no pinta nada. Solo la
                    primera pagina (es la que tiene mosaico) y sin girar: una
                    tesela no gira con la hoja. */}
                {fuenteMosaico && currentPage === 1 && !rotation && (
                  <CapaMosaico fuente={fuenteMosaico} lienzoRef={canvasRef}
                               contenedorRef={containerRef} pagina={currentPage}
                               cedeAlPdf={documentoAbierto && vectorDibujado === docNonce}
                               alEstado={alMosaico} />
                )}
                {documentoAbierto && numPages > 0 && (
                  <CapaDeTexto key={docNonce} pdf={pdfDocRef.current} pagina={currentPage} rotacion={rotation}
                    conTexto={tipoDeLectura === 'documento'} activa={tool === 'pan'} onIrAPagina={goToPage} />
                )}
                {/* Los resaltados de la busqueda y las marcas van POR ENCIMA de
                    las teselas (z-index 9 > 8): sin eso, con mosaico, no se verian. */}
                <Resaltados lista={highlights} />
                {/* EL OVERLAY DE MARCAS NO SE DESMONTA EN CADA REDIBUJADO.
                    Estaba condicionado a `vpInfo`, que se pone a NULO al
                    empezar cada dibujado -- asi que en cada zoom, cada cambio
                    de pagina y cada pasada de render el componente se
                    destruia y se volvia a crear. Dos daños medidos en la
                    consola del dueño:
                      · ONCE peticiones identicas a /api/pdf/markups por plano
                        (una por montaje), golpeando un backend de una sola
                        CPU mientras pdf.js rasteriza. La fase «url-firmada»
                        llego a 8 segundos.
                      · y las marcas ya dibujadas se perdian del estado y
                        habia que recargarlas del servidor cada vez.
                    El propio overlay ya sabe esperar sin viewport (`if (!vp)
                    return null`, con todos sus hooks por encima), asi que
                    basta con dejarlo vivo. */}
                {nodeId && (
                  <PdfToolsOverlay vpInfo={vpInfo} page={currentPage} nodeId={nodeId}
                    projectPrefix={projectPrefix} tool={tool} setTool={setTool}
                    color={markupColor} userName={userName} cuenta={cuenta} alGuardarMarca={(usado) => setMarkupColor(colorAlAzar(usado))}
                    versionDeLasMarcas={versionDeLasMarcas} versionVigente={versionVigente} onIrAVersion={onIrAVersion}
                    seleccion={seleccion} despachar={despachar} onIrAPagina={goToPage}
                    onObservacionesDelPlano={setObsDelPlano} nombreDelDocumento={fileName}
                    alTenerDatos={setDatosDeMarcas} enCursoRef={enCursoRef} leerEscalas={leerEscalas} />
                )}
              </div>
            </div>
          </div>

        {nodeId && cajetin && (
            <div ref={estucheRef} className="pdf-rail pdf-rail--compacto" role="toolbar" aria-label="Herramientas de medición y anotación"
              aria-orientation="vertical" data-obstaculo data-tip-lado="izquierda">
              {ESTUCHE_COMPACTO.map((bloque, i) => (
                <div key={i} className="pdf-rail__group">
                  {bloque.map(g => {
                    const conMas = g.variantes.length > 1;
                    const id = conMas ? (variante[g.grupo] || g.variantes[0]) : g.variantes[0];
                    const activo = g.variantes.includes(tool);
                    return (
                      <span key={g.grupo} className="pdf-estuche__celda">
                        <button type="button" className="pdf-rail-btn" aria-pressed={activo}
                          aria-label={nombreDe(id)} data-tip={`${nombreDe(id)} · ${TECLA[id]}`}
                          aria-haspopup={conMas ? 'menu' : undefined}
                          aria-expanded={conMas ? desplegable === g.grupo : undefined}
                          onClick={() => {
                            setColorOpen(false);
                            if (conMas) { setTool(id); setDesplegable(d => (d === g.grupo ? null : g.grupo)); return; }
                            setDesplegable(null);
                            setTool(prev => (prev === id && id !== 'pan' ? 'pan' : id));
                          }}>
                          <IconoDeHerramienta id={id} />
                          {conMas && <span className="pdf-estuche__mas" aria-hidden="true" />}
                        </button>
                        {conMas && desplegable === g.grupo && (
                          <div className="pdf-estuche__menu" role="menu" aria-label={g.nombre}>
                            {g.variantes.map(v => (
                              <button key={v} type="button" role="menuitemradio" aria-checked={tool === v}
                                title={HERRAMIENTA[v].title}
                                onClick={() => { setTool(v); setDesplegable(null); }}>
                                <IconoDeHerramienta id={v} tamano={16} />
                                <span>{nombreDe(v)}</span><kbd>{TECLA[v]}</kbd>
                              </button>
                            ))}
                          </div>
                        )}
                      </span>
                    );
                  })}
                  {i === 0 && (extrasDelEstuche || []).map(x => (
                    <button key={x.id} type="button" className="pdf-rail-btn" aria-label={x.titulo || x.etiqueta}
                      data-tip={x.etiqueta} aria-pressed={!!x.activo} onClick={x.onClick}>
                      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                        strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">{x.icono}</svg>
                    </button>
                  ))}
                </div>
              ))}
              <div className="pdf-rail__group">
                <BotonObservacionesDelPlano activo={!!seleccion.panel} cuantas={obsDelPlano}
                  onClick={() => { setDesplegable(null); setColorOpen(false); alternarPanelDelPlano(); }} />
              </div>
              <div className="pdf-rail__group">
                <span className="pdf-estuche__celda">
                  <button type="button" className="pdf-swatch" aria-label="Color de la marca" data-tip="Color de la marca"
                    aria-haspopup="true" aria-expanded={colorOpen}
                    onClick={() => { setDesplegable(null); setColorOpen(o => !o); }}>
                    <i style={{ background: markupColor }} />
                  </button>
                  {colorOpen && (
                    <div className="pdf-colors pdf-estuche__colores" role="menu">
                      {COLORS.map(c => (
                        <button key={c} style={{ background: c }} aria-pressed={markupColor === c}
                          aria-label={'Color ' + c} title={c}
                          onClick={() => { setMarkupColor(c); setColorOpen(false); }} />
                      ))}
                    </div>
                  )}
                </span>
              </div>
            </div>
          )}

        {nodeId && !cajetin && (
            <div className="pdf-rail" role="toolbar" aria-label="Herramientas de medición y anotación"
              aria-orientation="vertical" data-obstaculo data-tip-lado="izquierda">
              {GRUPOS_DE_HERRAMIENTAS.map(grupo => (
                <div key={grupo.nombre} className="pdf-rail__group">
                  {cajetin && <span className="pdf-rail__titulo">{TITULO_DE_GRUPO[grupo.nombre] || grupo.nombre}</span>}
                  {grupo.items.map(t => (
                    <button key={t.id} className="pdf-rail-btn" title={t.title}
                      aria-label={t.title} aria-pressed={tool === t.id}
                      onClick={() => setTool(prev => prev === t.id ? 'pan' : t.id)}>
                      <IconoDeHerramienta id={t.id} />
                      {cajetin && <span className="pdf-rail-btn__txt">{t.etiqueta}</span>}
                    </button>
                  ))}
                  {cajetin && grupo.nombre === 'navegar' && (extrasDelEstuche || []).map(x => (
                    <button key={x.id} className="pdf-rail-btn" title={x.titulo || x.etiqueta} aria-label={x.titulo || x.etiqueta}
                      aria-pressed={!!x.activo} onClick={x.onClick}>
                      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                        strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">{x.icono}</svg>
                      <span className="pdf-rail-btn__txt">{x.etiqueta}</span>
                    </button>
                  ))}
                  {grupo.nombre === 'anotar' && (
                    <span style={{ position: 'relative' }}>
                      <button className="pdf-swatch" title="Color de anotación"
                        aria-haspopup="true" aria-expanded={colorOpen}
                        onClick={() => setColorOpen(o => !o)}>
                        <i style={{ background: markupColor }} />
                      </button>
                      {colorOpen && (
                        <div className="pdf-colors" role="menu">
                          {COLORS.map(c => (
                            <button key={c} style={{ background: c }} aria-pressed={markupColor === c}
                              aria-label={'Color ' + c} title={c}
                              onClick={() => { setMarkupColor(c); setColorOpen(false); }} />
                          ))}
                        </div>
                      )}
                    </span>
                  )}
                </div>
              ))}
              <div className="pdf-rail__group">
                <BotonObservacionesDelPlano activo={!!seleccion.panel} cuantas={obsDelPlano}
                  onClick={alternarPanelDelPlano} />
              </div>
            </div>
        )}

          {/* LA MARCA SE ANCLA A LA ZONA, NO AL CONTENEDOR QUE SE DESPLAZA.
              Estaba dentro del contenedor con scroll, asi que su «centro» era
              el centro del CONTENIDO: al alejar la lamina y cambiar de plano
              aparecia lejos, fuera de la vista. Aqui el centro es el de lo que
              se ve, siempre. */}
          {/* PASAR A UNA LAMINA PESADA: la hoja salia en blanco de uno a tres segundos sin nada que dijera que iba a venir. */}
          {pageRendering && faltaLaHoja && !esperandoDocumento && (
            <div className="pdf-dibujando" role="progressbar" aria-label="Dibujando la página" />
          )}
          <div className={`pdf-espera-encima${esperandoDocumento ? ' se-ve' : ''}`}>
            <MarcaEsperando
                porcentaje={loading && progress > 0 && progress < 100 ? progress : null} />
          </div>
          {/* El zoom FLOTA sobre la hoja: no le roba una barra al alto útil. */}
          {/* Una fila abajo: el mando en el centro y, a su derecha, el aviso de la escala al medir (`ranura`). */}
          <div className="pdf-bajo"><div className="pdf-bajo__fila">
          <div ref={setRanura} className="pdf-bajo__aviso" />
          <div className="pdf-dock">
            {/* SIN CONTROLES DE ZOOM. El dueno los retiro enteros -- lupas,
                porcentaje y menu de saltos fijos: el zoom se hace con la rueda
                y el encuadre con los dos botones de ajuste que siguen abajo.
                Los atajos de teclado y `fitTo` se mantienen intactos. */}
            <div className="pdf-dock__group">
              {cajetin && numPages > 1 && <>{paginacion}<span className="pdf-sep" /></>}
              <button className="pdf-ico" onClick={() => fitTo('page')}
                aria-pressed={fitMode === 'page'} title="Ajustar página (Ctrl+0)"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><rect x="4" y="3" width="16" height="18" rx="1.5"/><path d="M9 9l-2 2 2 2M15 9l2 2-2 2"/></svg></button>
              <button className="pdf-ico" onClick={() => fitTo('width')}
                aria-pressed={fitMode === 'width'} title="Ajustar ancho"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d="M3 12h18M7 8l-4 4 4 4M17 8l4 4-4 4"/></svg></button>
              {numPages > 1 && (
                <button className="pdf-ico" onClick={alternarSeguida} aria-pressed={seguida.activa}
                  title={seguida.activa ? 'Lectura seguida: la rueda baja (Ctrl + rueda, zoom)' : 'Lectura seguida: una página debajo de otra'}>
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d="M6 2v6.5A1.5 1.5 0 0 0 7.5 10h9A1.5 1.5 0 0 0 18 8.5V2"/><path d="M6 22v-6.5A1.5 1.5 0 0 1 7.5 14h9a1.5 1.5 0 0 1 1.5 1.5V22"/></svg></button>
              )}
            {/* Las medidas del papel (841 x 594 mm) tambien se retiraron a
                peticion del dueno: en una carpeta de planos del mismo formato
                repetian el mismo dato en cada uno. */}
            <span className="pdf-sep" />
            {hermanos.length > 1 && onAbrirHermano && (
              <>
                <span className="pdf-sep" />
                <button className="pdf-ico" onClick={() => irAHermano(-1)}
                  disabled={indiceActual <= 0} title="Documento anterior">
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                    strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d="M15 18l-6-6 6-6"/></svg>
                </button>
                <button className="pdf-ico pdf-tira-boton" onClick={() => setTiraAbierta(v => !v)}
                  aria-pressed={tiraAbierta}
                  title={`Documentos de la carpeta (${hermanos.length})`}>
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
                    <rect x="3" y="3" width="8" height="8" rx="1.5"/>
                    <rect x="13" y="3" width="8" height="8" rx="1.5"/>
                    <rect x="3" y="13" width="8" height="8" rx="1.5"/>
                    <rect x="13" y="13" width="8" height="8" rx="1.5"/>
                  </svg>
                </button>
                {cajetin && indiceActual >= 0 && (
                  <span className="pdf-juego" title={nombreDelJuego ? `Juego: ${nombreDelJuego}` : 'Documentos del juego'}>
                    <i>{nombreDelJuego ? `Juego · ${nombreDelJuego}` : 'Juego'}</i>
                    <b>{indiceActual + 1} de {hermanos.length}</b>
                  </span>
                )}
                <button className="pdf-ico" onClick={() => irAHermano(1)}
                  disabled={indiceActual < 0 || indiceActual >= hermanos.length - 1}
                  title="Documento siguiente">
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                    strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d="M9 6l6 6-6 6"/></svg>
                </button>
              </>
            )}
            <span className="pdf-sep" />
            <button className="pdf-ico" onClick={rotateRight} title="Girar 90°">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                <path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 5v6h-6"/>
              </svg>
            </button>
            </div>
          </div>
          </div></div>

          </div>{/* fin de la zona del lienzo */}

          {tiraAbierta && hermanos.length > 1 && onAbrirHermano && (
            <div className="pdf-tira">
              <div className="pdf-tira-cabecera">
                <span>{hermanos.length} documentos en esta carpeta</span>
                {/* El boton «Preparar las que falten» se retiro a peticion del
                    dueno: las miniaturas ya se generan solas al abrir la
                    carpeta, asi que pedirlas a mano sobraba. */}
                <button className="pdf-tira-cerrar" onClick={() => setTiraAbierta(false)}
                  title="Cerrar">✕</button>
              </div>
              <div className="pdf-tira-carril" ref={carrilRef}>
                {hermanos.map(h => (
                  <button key={h.id || h.name} title={h.name}
                    className={`pdf-tira-item${h.name === fileName ? ' es-actual' : ''}`
                      + (h.name === saltandoA ? ' esta-abriendo' : '')}
                    onClick={() => {
                      if (h.name === fileName) return;
                      // Interpretar un plano lleva segundos. Sin senal, el clic
                      // parecia no hacer nada y la gente pulsaba otra vez.
                      setSaltandoA(h.name);
                      onAbrirHermano(h);
                    }}>
                    <div className="pdf-tira-lienzo">
                      {minisTira[h.gcs_urn]
                        ? <img src={minisTira[h.gcs_urn]} alt="" loading="lazy" />
                        : <div className="pdf-tira-vacio" />}
                    </div>
                    <div className="pdf-tira-nombre">{h.name}</div>
                  </button>
                ))}
              </div>
            </div>
          )}

          {nodeId && tool !== 'pan' && (
            <div className="pdf-tool-hint">{HINTS[tool]} · Esc para salir</div>
          )}
        </div>
      </div>
    </div>
    </ContextoDelLector.Provider>
  );
}

// Estilos en línea: solo los estados SIN chrome (carga y error). Todo lo
// demás vive en PDFViewer.css, con clases.
const styles = {
  center: { display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', height: '100%', width: '100%', gap: 4, background: 'var(--alephia-mist, #F1F0E8)' },
  spinner: { width: 36, height: 36, border: '3px solid #e8e6dc', borderTop: '3px solid var(--accent)', borderRadius: '50%', animation: 'spin-acc 1s linear infinite' },
  downloadBtn: { marginTop: 16, padding: '8px 20px', background: 'var(--accent)', color: '#fff', border: 'none', borderRadius: 4, textDecoration: 'none', fontSize: 14, fontWeight: 500 },
};
