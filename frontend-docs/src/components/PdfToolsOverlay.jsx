// PdfToolsOverlay.jsx — Capa de ingeniería sobre PDF.js
// Mediciones (distancia/área/conteo), anotaciones (nube, flecha, rect, lápiz, texto)
// y calibración de escala. Geometrías en coordenadas PDF (independientes del zoom).
import React, { useState, useEffect, useRef, useCallback, useLayoutEffect, useMemo } from 'react';
import toast from 'react-hot-toast';
import { API } from '../utils/helpers';
import { createPortal } from 'react-dom';
import { apiFetch } from '../utils/apiFetch';
import { ventanaDe, cabeEn, escalaParaGuardar, escalaDeLaMarca, medidaDelPlano, sigueEnSuDibujo, avisoAlFijar, conOtraEscala, dependenDeLaHoja, largoReal, areaReal, totales, escalasDistintas, textoDeEscala } from '../utils/escalasDelPlano';
import useEscalasDelPlano from '../hooks/useEscalasDelPlano';
import { RecuadrosDeEscala, BarraDeEscala } from './EscalaDelPlano';
import { useMarcoDelLector, useRanuraDelLector } from '../utils/contextoDelLector';
import { PanelDeMarca, DialogoDeSello } from './MarcaConEnlace';
import BarraDeMarca from './BarraDeMarca';
import ObservacionesDelPlano from './ObservacionesDelPlano';
import { GEOMETRIA_DEL_PIN, PinDeIncidencia, numeroDe } from '../../../design/incidencias/PanelDeIncidencia.jsx';
import { colorDeIndice, PALETA_DE_MARCAS } from '../../../design/incidencias/reglas.js';
import { alCambiarNubes } from '../../../design/incidencias/datosDeNubes.js';
import { fuentesListas } from '../../../design/ui/medirTexto.js';
import { estadoDeIssue } from '../utils/estadosDeIssue';
import { observacionViva } from '../utils/marcasConEnlace';
import { estadoDeSello, fechaCorta } from '../utils/marcasConEnlace';
import { SIN_SELECCION, pedidoAlPanel, pedidoALaBarra } from '../utils/seleccionDelLector';
import { RotuloDeIncidencia, RotuloDeNube } from './nubes/RotulosDeLaHoja';
import LeyendaDeNubes from './nubes/LeyendaDeNubes';
import { confirmAction } from '../utils/confirm';
import useMarcasSinGuardar from '../hooks/useMarcasSinGuardar';
import { idProvisional } from '../utils/marcasPendientes';
import { crearHistorial, cambioEntre, conCambio, esMia, vuelveIgual } from '../utils/historialDeMarcas';
import { AvisoSinGuardar, BarraSinGuardar } from './MarcasSinGuardar';

// El nombre de cada tipo de marca, para quien navega con el teclado o un lector de pantalla.
const NOMBRE_DE_MARCA = { cloud: 'Nube', rect: 'Rectángulo', arrow: 'Flecha', text: 'Texto', pen: 'Trazo',
  measure: 'Medición', area: 'Área', count: 'Conteo', sello: 'Sello', foto: 'Foto' };

// El sello mide lo mismo EN LA HOJA (puntos PDF), como un sello de goma: al alejar el plano se hace pequeño
// con él. 150 × 62 pt ≈ 53 × 22 mm de papel.
const SELLO_ANCHO = 150, SELLO_ALTO = 62;
// El marcador de foto mide lo mismo EN PANTALLA (px), como el conteo: se ve igual a cualquier zoom.
const FOTO_R = 13, FOTO_ABANICO = 36, FOTO_APERTURA = 50;

// Colores de marca: los de la paleta (design/incidencias/reglas.js, sin rojo desde el 5-nov-2026). Cada marca nueva
// toma uno al azar (`alGuardarMarca` cambia el siguiente). Las marcas ya guardadas conservan el color con que se
// dibujaron; una nube asignada se pinta del color de su persona.
const COLORS = PALETA_DE_MARCAS;

function dist2d(a, b) { return Math.hypot(b[0] - a[0], b[1] - a[1]); }
function polyLength(pts) { let s = 0; for (let i = 1; i < pts.length; i++) s += dist2d(pts[i - 1], pts[i]); return s; }
function polyArea(pts) {
  let s = 0;
  for (let i = 0; i < pts.length; i++) {
    const [x1, y1] = pts[i], [x2, y2] = pts[(i + 1) % pts.length];
    s += x1 * y2 - x2 * y1;
  }
  return Math.abs(s) / 2;
}
function fmt(n) { return n >= 100 ? n.toFixed(1) : n.toFixed(2); }

// La escala como la dice un ingeniero: «≈ 1:500». Un punto PDF es 1/72 de pulgada (0,3528 mm de papel).
const A_METROS = { m: 1, cm: 0.01, km: 1000, ft: 0.3048 };
function escalaLegible(unidadesPorPunto, unidad) {
  const metros = unidadesPorPunto * (A_METROS[unidad] || 1);
  const n = metros / 0.000352778;
  if (!Number.isFinite(n) || n < 1) return '';
  const redondo = n >= 1000 ? Math.round(n / 50) * 50 : n >= 100 ? Math.round(n / 5) * 5 : Math.round(n);
  return `≈ 1:${redondo.toLocaleString('es-PE')}`;
}

// Path de nube de revisión: arcos festoneados sobre el perímetro de un rect
// EL ESTILO DE LA MARCA (2-nov-2026, como el «Estilo» de ACC): grosor del trazo, relleno translúcido y tamaño de los
// festones de la nube. Lo guarda `style` (routes/pdf_tools.py `_estilo`); sin él, como siempre.
const GROSOR = { fino: 0.6, medio: 1, grueso: 1.8 };
// Los FESTONES se miden en PUNTOS DEL PLANO, como en papel: con el zoom crecen y menguan con la hoja. Un festón
// mediano mide 10 pt de radio (unos 3,5 mm impreso a escala 1:1).
const FESTON_PT = { pequenos: 6, medianos: 10, grandes: 16 };
const grosorDe = (m) => GROSOR[m?.style?.grosor] || 1;
const radioDeFeston = (m, escala, lado, minimo = 2.5) =>
  Math.max(minimo, Math.min((FESTON_PT[m?.style?.festones] || FESTON_PT.medianos) * (escala || 1), lado / 2.5));

function cloudPath(x, y, w, h, r) {
  const seg = (x1, y1, x2, y2) => {
    const len = Math.hypot(x2 - x1, y2 - y1);
    const n = Math.max(1, Math.round(len / (r * 1.6)));
    let d = '';
    for (let i = 0; i < n; i++) {
      const t2 = (i + 1) / n;
      d += ` A ${r} ${r} 0 0 1 ${x1 + (x2 - x1) * t2} ${y1 + (y2 - y1) * t2}`;
    }
    return d;
  };
  const x2 = x + w, y2 = y + h;
  return `M ${x} ${y}` + seg(x, y, x2, y) + seg(x2, y, x2, y2) + seg(x2, y2, x, y2) + seg(x, y2, x, y) + ' Z';
}

// La NUBE POLIGONAL: los mismos festones a lo largo de cada lado de su polígono (en el sentido de las agujas, para
// que los arcos miren hacia fuera).
function cloudPolyPath(pts, r) {
  if (pts.length < 3) return '';
  const area = pts.reduce((a, p, i) => { const q = pts[(i + 1) % pts.length]; return a + (p[0] * q[1] - q[0] * p[1]); }, 0);
  const ps = area < 0 ? [...pts].reverse() : pts;
  let d = `M ${ps[0][0]} ${ps[0][1]}`;
  for (let i = 0; i < ps.length; i++) {
    const [x1, y1] = ps[i], [x2, y2] = ps[(i + 1) % ps.length];
    const n = Math.max(1, Math.round(Math.hypot(x2 - x1, y2 - y1) / (r * 1.6)));
    const rr = Math.max(r, Math.hypot(x2 - x1, y2 - y1) / n / 2);
    for (let k = 1; k <= n; k++) d += ` A ${rr} ${rr} 0 0 1 ${x1 + (x2 - x1) * k / n} ${y1 + (y2 - y1) * k / n}`;
  }
  return d + ' Z';
}

// El TRIÁNGULO DE REVISIÓN: en la esquina superior derecha de la nube, con el código de la revisión. Tamaño en
// puntos del plano, como los festones.
function TrianguloDeRevision({ caja, codigo, color, escala }) {
  const t = Math.max(16, Math.min(46, 26 * (escala || 1)));
  const cx = caja.x2 - t * 0.2, base = caja.y + t * 0.35;
  const pts = `${cx - t / 2},${base} ${cx + t / 2},${base} ${cx},${base - t * 0.87}`;
  return (
    <g style={{ pointerEvents: 'none' }}>
      <polygon points={pts} fill="#fff" stroke={color} strokeWidth="1.6" strokeLinejoin="round" />
      <text x={cx} y={base - t * 0.2} fontSize={Math.max(7, t * (codigo.length > 3 ? 0.24 : 0.32))} fontWeight="700"
        fill={color} textAnchor="middle" fontFamily="'IBM Plex Sans', sans-serif">{codigo}</text>
    </g>
  );
}

// EDITAR LA FIGURA (29-oct-2026, como la revisión de CAD): la marca entera se arrastra y sus tiradores cambian su
// tamaño o mueven un vértice. Todo en coordenadas del PDF, que es como se guarda.
function trasladar(g, dx, dy) {
  const mv = (p) => [p[0] + dx, p[1] + dy];
  if (g.w != null) return { ...g, x: g.x + dx, y: g.y + dy };
  if (g.p1) return { ...g, p1: mv(g.p1), p2: mv(g.p2) };
  if (g.points) return { ...g, points: g.points.map(mv) };
  if (g.p) return { ...g, p: mv(g.p) };
  return g;
}
// Las esquinas de una caja, en orden, para que la opuesta de la i sea la (i + 2) % 4.
const esquinasDe = (g) => [[g.x, g.y], [g.x + g.w, g.y], [g.x + g.w, g.y + g.h], [g.x, g.y + g.h]];
function tiradoresDe(kind, g) {
  if (g.w != null) return esquinasDe(g);
  if (g.p1) return [g.p1, g.p2];
  if (g.points && kind !== 'pen') return g.points;
  return [];
}
function conTirador(g, i, p) {
  if (g.w != null) {
    const o = esquinasDe(g)[(i + 2) % 4];
    return { ...g, x: Math.min(o[0], p[0]), y: Math.min(o[1], p[1]), w: Math.abs(p[0] - o[0]), h: Math.abs(p[1] - o[1]) };
  }
  if (g.p1) return i === 0 ? { ...g, p1: p } : { ...g, p2: p };
  if (g.points) return { ...g, points: g.points.map((q, j) => (j === i ? p : q)) };
  return g;
}

// Lo que va en el marco sigue colgando de la hoja para React: sin esto, pulsarlo arrastraria el plano.
const parar = (e) => e.stopPropagation();
const AISLADO = { onMouseDown: parar, onPointerDown: parar, onDoubleClick: parar };

export default function PdfToolsOverlay({ vpInfo, page, nodeId, projectPrefix, tool, setTool, color, userName, cuenta,
                                         versionDeLasMarcas = null, versionVigente = null, onIrAVersion = null,
                                         seleccion = SIN_SELECCION, despachar = () => {}, onIrAPagina = null,
                                         onObservacionesDelPlano = null, nombreDelDocumento = '',
                                         alGuardarMarca = null,
                                         // LECTURA SEGUIDA (docs/archivos/33): `alTenerDatos` cuenta lo que hay en todas las
                                         // páginas; con `datos` esta capa solo pinta las de una página vecina, sin pedir ni
                                         // tocar nada. `enCursoRef` dice si hay algo a medias en la hoja.
                                         datos = null, alTenerDatos = null, enCursoRef = null,
                                         // `leerEscalas(pagina)`: las que trae el PDF (docs/archivos/36). null = aún no está abierto.
                                         leerEscalas = null }) {
  const [propias, setMarkups] = useState([]);          // todos los del documento
  const [calibracionesPropias, setCalibrations] = useState({}); // { page: {units_per_pdf, display_unit} }
  const calibrations = datos?.calibrations || calibracionesPropias;
  const [draft, setDraft] = useState(null);            // figura en construcción
  const [textDraft, setTextDraft] = useState(null);    // { p } donde se escribe un texto
  const casilla = useRef(null);                         // la casilla de ese texto
  const [calibAsk, setCalibAsk] = useState(null);      // { p1, p2 } pidiendo distancia real
  const [puedeFijar, setPuedeFijar] = useState(true);  // fijar la escala de la obra; quien no, mide con una suya
  const [misEscalas, setMisEscalas] = useState({});    // { hoja: escala }: no salen de esta pantalla
  const [recalibrar, setRecalibrar] = useState(false);  // «Cambiar» la escala ya fijada
  // LO ELEGIDO (la marca y su barra, el panel del plano) lo lleva el lector en UNA máquina de estados
  // (utils/seleccionDelLector.js, docs/archivos/25 P4): aquí solo se lee y se piden actos.
  const elegida = seleccion.marca;
  const elegir = (m, que = null) => despachar({ tipo: 'elegirMarca', id: m.id, que,
    incidencia: m.kind === 'cloud' && m.observacion?.id ? m.observacion.id : null });
  const elegirId = (id) => despachar({ tipo: 'elegirMarca', id });
  const soltar = () => despachar({ tipo: 'soltarMarca' });
  const [selloEn, setSelloEn] = useState(null);         // { p } donde se colocará un sello
  const [enOtras, setEnOtras] = useState([]);           // [{ version_id, version_number, marcas }]
  // OBSERVACIONES DEL PLANO (docs/archivos/18): tras un acto se vuelven a pedir las marcas (su etiqueta de
  // observación) y cuántas del plano siguen sin cerrar (el número del botón del rail).
  const [vuelta, setVuelta] = useState(0);
  // LOS PINES (2-nov-2026, docs/archivos/21): las incidencias del plano con su punto en la hoja; el que se está
  // levantando (fantasma, gris) y el pedido al panel del plano (abrir el alta con un pin, o una incidencia).
  const [obsPropias, setObsPlano] = useState([]);
  const obsPlano = datos?.obsPlano || obsPropias;
  const [pinPendiente, setPinPendiente] = useState(null);
  const [abiertaDelPlano, setAbiertaDelPlano] = useState(null);
  // Lo que cambia en las nubes (en la barra o en el panel) se ve en la hoja: se vuelven a pedir sus marcas.
  useEffect(() => alCambiarNubes(() => setVuelta(v => v + 1)), []);
  // Los rótulos se miden con su fuente: al cargar las fuentes, se vuelven a medir.
  const [, setFuentes] = useState(0);
  useEffect(() => { let vivo = true; fuentesListas().then(() => { if (vivo) setFuentes(x => x + 1); }); return () => { vivo = false; }; }, []);
  const avisarDelPlano = useRef(onObservacionesDelPlano);
  avisarDelPlano.current = onObservacionesDelPlano;
  // LAS MARCAS SON DE LA VERSIÓN QUE SE MIRA (migración 36). Sin versión (enlace compartido, banco viejo),
  // como antes: todas las del documento.
  const versionId = versionDeLasMarcas?.id || null;
  // LO QUE AÚN NO ESTÁ EN EL SERVIDOR se ve con las demás y no se pierde (docs/archivos/39).
  const sinGuardar = useMarcasSinGuardar({ API, quien: userName || '', cuenta, nodeId, versionId, activo: !datos,
    alGuardarse: (p, r) => alGuardarse(p, r) });
  const markups = useMemo(() => datos?.markups || (sinGuardar.deAqui.length
    ? [...propias, ...sinGuardar.deAqui.map(p => ({ ...p.marca, _unsaved: true, _fallo: !!p.fallo, _motivo: p.motivo || null }))]
    : propias), [datos, propias, sinGuardar.deAqui]);
  useEffect(() => { alTenerDatos?.({ markups, calibrations, obsPlano }); }, [alTenerDatos, markups, calibrations, obsPlano]);
  const vigenteId = versionVigente?.id || null;
  const enVigente = !versionId || !vigenteId || String(versionId) === String(vigenteId);
  const marco = useMarcoDelLector();
  const ranura = useRanuraDelLector();
  const svgRef = useRef(null);
  const draftRef = useRef(null);
  draftRef.current = draft;
  // La marca que se está moviendo o redimensionando: { id, indice (tirador, o null = mover), desde, geo0, geo }.
  const [arrastre, setArrastre] = useState(null);

  useEffect(() => { if (enCursoRef) enCursoRef.current = !!(draft || textDraft || calibAsk || selloEn || arrastre); });

  const vp = vpInfo?.vp;
  const cal = calibrations[String(page)];
  // LA ESCALA VA DENTRO DE MEDIR Y ÁREA: sin escala en esta página (o al pedir «Cambiar»), los dos primeros
  // clics fijan la escala y después se mide en metros. No hay un botón «Escala» aparte.
  const midiendo = tool === 'measure' || tool === 'area';
  // CADA DIBUJO CON SU ESCALA, la que trae el PDF (29-dic-2026, docs/archivos/36). La fijada a mano queda para los planos que no
  // la traen y para cuando no sirva: se elige por hoja.
  // También hacen falta si hay medidas hechas así: para no dejar que una se mueva a otro dibujo.
  const ventanas = useEscalasDelPlano(leerEscalas, page, midiendo || markups.some(m => m.page === page && medidaDelPlano(m)));
  const estaHoja = `${nodeId}:${versionId || ''}:${page}`;
  const miEscala = misEscalas[estaHoja] || null;
  const enUso = miEscala || cal;                              // con la que se mide; `cal` es la de la obra
  const [aMano, setAMano] = useState(() => new Set());        // hojas donde se prefirió la fijada a mano
  const [alturas, setAlturas] = useState({});                 // { hoja:ventana: veces } en los perfiles
  const [ventanaBajo, setVentanaBajo] = useState(null);       // el dibujo bajo el puntero
  const [avisoEscala, setAvisoEscala] = useState(null);       // 'fuera' | 'cruza'
  const planoConEscala = !!ventanas?.some(v => v.porPunto);
  const leyendoEscala = midiendo && !ventanas && !aMano.has(estaHoja);
  const conPlano = midiendo && planoConEscala && !aMano.has(estaHoja);
  const faltaEscala = midiendo && !conPlano && !leyendoEscala && (!enUso || recalibrar);
  // En una medida a medias manda el dibujo donde empezó.
  const ventanaDelTrazo = conPlano && draft?.points && draft.kind === tool ? ventanaDe(draft.points[0], ventanas) : null;
  const ventanaActiva = conPlano ? ventanaDelTrazo || (ventanas.includes(ventanaBajo) ? ventanaBajo : null) : null;
  const claveDeAlturas = (v) => `${estaHoja}:${ventanas?.indexOf(v)}`;
  // Cuál de los ejes del PDF es el vertical, tal como se ve la hoja.
  const ejeVertical = vp && Math.abs(vp.transform[1]) > Math.abs(vp.transform[3]) ? 'x' : 'y';
  const escalaDeTrazo = (puntos) => {
    if (!conPlano) return enUso && !leyendoEscala ? { units_per_pdf: enUso.units_per_pdf, display_unit: enUso.display_unit, origen: 'mano' } : null;
    const v = ventanaDe(puntos[0], ventanas);
    return escalaParaGuardar(v, alturas[claveDeAlturas(v)] || 1, ejeVertical);
  };

  // ── Cargar markups + calibraciones del documento ──
  // Qué queda elegido al cambiar de documento o de versión lo decide el lector («documento»); una recarga tras un acto
  // (`vuelta`) no toca lo elegido.
  useEffect(() => {
    if (!nodeId) return undefined;
    // Saltar a otro documento mientras estas dos respuestas viajaban pintaba
    // las marcas -y la escala- del documento ANTERIOR encima del que estas
    // mirando. Una redlinea sobre el plano equivocado no es una demora, es un
    // error: el pestillo descarta lo que llega cuando ya no es de este nodo.
    let vigente = true;
    setEnOtras([]);
    const deVersion = versionId ? `&version_id=${encodeURIComponent(versionId)}` : '';
    apiFetch(`${API}/api/pdf/markups?node_id=${nodeId}${deVersion}`).then(r => r.json())
      // Una respuesta «success» sin lista no puede dejar `markups` en undefined:
      // el render hace `markups.filter` y la página entera se quedaba en blanco.
      .then(d => {
        if (!vigente || !d.success) return;
        const lista = Array.isArray(d.markups) ? d.markups : [];
        setMarkups(lista);
        setEnOtras(Array.isArray(d.en_otras_versiones) ? d.en_otras_versiones : []);
        const delPlano = Array.isArray(d.observaciones_del_plano) ? d.observaciones_del_plano : [];
        setObsPlano(delPlano);
        avisarDelPlano.current?.(delPlano.filter(o => observacionViva(o)).length);
      }).catch(() => {});
    apiFetch(`${API}/api/pdf/calibration?node_id=${nodeId}`).then(r => r.json())
      .then(d => { if (vigente && d.success) { setCalibrations(d.calibrations || {}); setPuedeFijar(d.puede_fijar !== false); } }).catch(() => {});
    return () => { vigente = false; };
  }, [nodeId, versionId, vuelta]);

  // Píxeles del dibujado por píxel de pantalla: la capa se estira al tamaño de la hoja. Lo usan los pines, que miden
  // lo mismo en pantalla a cualquier zoom. Se mide tras colocar la capa y solo se guarda si cambia.
  const [porPixel, setPorPixel] = useState(1);
  useLayoutEffect(() => {
    const ancho = svgRef.current?.getBoundingClientRect().width;
    if (!ancho || !vpInfo?.w) return;
    const k = vpInfo.w / ancho;
    setPorPixel(prev => (Math.abs(prev - k) > 0.01 ? k : prev));
  });

  // Con el panel cerrado no hay pin a medio poner ni incidencia abierta que señalar: se deriva, sin efectos.
  const pinDelAlta = seleccion.panel ? pinPendiente : null;
  const abiertaEnElPanel = seleccion.panel ? abiertaDelPlano : null;

  // ── Transformaciones ──
  const toPdf = useCallback((e) => {
    const rect = svgRef.current.getBoundingClientRect();
    // La capa se ve al tamaño de la hoja, que durante el zoom va por delante del
    // ultimo dibujado nitido (ver el `viewBox` de abajo): el clic se lleva en
    // proporcion a las coordenadas de ese dibujado. Con la hoja quieta la
    // proporcion es 1, y esto da lo mismo que antes.
    const kx = rect.width ? vpInfo.w / rect.width : 1;
    const ky = rect.height ? vpInfo.h / rect.height : 1;
    return vp.convertToPdfPoint((e.clientX - rect.left) * kx, (e.clientY - rect.top) * ky);
  }, [vp, vpInfo]);
  const toScr = useCallback((p) => vp.convertToViewportPoint(p[0], p[1]), [vp]);

  // ── Persistencia ──
  // DESHACER (docs/archivos/39): los actos de esta sesión en este documento. Con otro, u otra versión, se empieza de cero.
  const historial = useRef(null);
  historial.current ??= crearHistorial();
  useEffect(() => { historial.current.vaciar(); }, [nodeId, versionId]);
  const sigueAqui = useRef(null);
  sigueAqui.current = `${nodeId}:${versionId || ''}`;

  const apuntar = (acto) => { toast.dismiss('marca-suprimida'); historial.current.apuntar(acto); };

  // Una marca pendiente ya está en el servidor, ahora o en un reintento.
  const alGuardarse = (p, r) => {
    if (p.cancelada) { apiFetch(`${API}/api/pdf/markups/${r.id}`, { method: 'DELETE' }).catch(() => {}); return; }
    historial.current.renombrar(p.id, r.id);
    if (`${p.cuerpo.node_id}:${p.cuerpo.version_id || ''}` !== sigueAqui.current) return;
    setMarkups(prev => [...prev.filter(m => m.id !== r.id),
      { ...p.marca, id: r.id, _unsaved: false, ...(r.puede_unirse_a?.length ? { puede_unirse_a: r.puede_unirse_a } : {}) }]);
    if (elegida === p.id) elegirId(r.id);
  };

  // Devuelve el id guardado (o null), para abrir enseguida el panel de una foto o un sello recién puestos.
  const guardarMarca = async (marca) => {
    const { page: pagina, kind, geometry, style, text, version_id } = marca;
    const r = await sinGuardar.enviar(marca, { node_id: nodeId, model_urn: projectPrefix, page: pagina, kind, geometry, style, text,
                                               user: userName, version_id });
    if (r.id) return r.id;
    if (r.motivo) toast.error(r.motivo, { id: 'marca-sin-guardar' });
    return null;
  };
  const saveMarkup = async (kind, geometry, text = null, extra = {}) => {
    const style = { color, ...extra };
    const local = { id: idProvisional(), page, kind, geometry, style, text, created_by: userName, mia: true,
                    created_at: new Date().toISOString(), publicado: false, citas: [], fotos: [],
                    version_id: versionId, version_number: versionDeLasMarcas?.version_number ?? null };
    apuntar({ que: 'crear', id: local.id });
    const id = await guardarMarca(local);
    if (id) alGuardarMarca?.(style.color);      // la próxima marca, de otro color de la paleta
    return id;
  };

  // Devuelve si se borró. Una que no llegó a guardarse solo se tacha de este equipo.
  const quitarMarca = async (m) => {
    if (String(m.id).startsWith('tmp_')) { sinGuardar.descartar(m.id); return true; }
    setMarkups(prev => prev.filter(x => x.id !== m.id));
    try {
      const r = await apiFetch(`${API}/api/pdf/markups/${m.id}`, { method: 'DELETE' });
      if (!r.ok) { const d = await r.json().catch(() => ({})); throw new Error(d.error); }
      return true;
    } catch (e) {
      toast.error(e.message || 'No se pudo eliminar');
      setMarkups(prev => (prev.some(x => x.id === m.id) ? prev : [...prev, m]));
      return false;
    }
  };
  const deleteMarkup = (m) => {
    const igual = vuelveIgual(m, userName);
    const hecho = quitarMarca(m);
    if (!igual) { historial.current.olvidar(m.id); return; }
    const acto = { que: 'borrar', id: m.id, marca: m, hecho };
    apuntar(acto);
    toast((t) => (
      <span className="marca-suprimida">Marca suprimida
        <button type="button" onClick={() => { toast.dismiss(t.id); if (historial.current.ultimo() === acto) deshacerAhora.current(); }}>Deshacer</button>
      </span>
    ), { id: 'marca-suprimida', duration: 6000 });
    hecho.then(ok => { if (!ok) { toast.dismiss('marca-suprimida'); historial.current.quitar(acto); } });
  };

  // LOS CAMBIOS DE UNA MARCA VAN EN FILA: deshacer enseguida no puede llegar al servidor antes que lo que deshace.
  const fila = useRef(Promise.resolve());
  const pedirCambio = (m, cambio, acto) => {
    setMarkups(prev => prev.map(x => (x.id === m.id ? conCambio(x, cambio) : x)));
    fila.current = fila.current.then(async () => {
      try {
        const r = await apiFetch(`${API}/api/pdf/markups/${m.id}`, { method: 'PATCH', body: JSON.stringify(cambio) });
        const d = await r.json();
        if (!r.ok || !d.success) throw new Error(d.error || 'No se pudo cambiar la marca.');
      } catch (err) {
        if (acto) historial.current.quitar(acto);
        const vuelta = cambio === acto?.antes ? acto?.despues : acto?.antes;
        if (vuelta) setMarkups(prev => prev.map(x => (x.id === m.id ? conCambio(x, vuelta) : x)));
        toast.error(err.message || 'No se pudo cambiar la marca.');
      }
    });
  };

  const irA = (pagina) => { if (pagina !== page) onIrAPagina?.(pagina); };
  const recrear = (marca, viejo) => {
    irA(marca.page);
    if (sinGuardar.recuperar(viejo)) return;
    const nueva = { ...marca, id: idProvisional(), created_at: new Date().toISOString(), _unsaved: undefined, _fallo: undefined, _motivo: undefined };
    historial.current.renombrar(viejo, nueva.id);
    guardarMarca(nueva);
  };
  const deshacer = async (rehacer = false) => {
    const h = historial.current;
    const acto = rehacer ? h.rehacer() : h.deshacer();
    toast.dismiss('marca-suprimida');
    if (!acto) return;
    soltar();
    if (acto.que === (rehacer ? 'crear' : 'borrar')) {            // vuelve a la hoja
      if (acto.hecho && !(await acto.hecho)) return;              // no llegó a borrarse: ya está
      recrear(acto.marca, acto.id);
      return;
    }
    const m = markups.find(x => x.id === acto.id);
    if (!m) { h.olvidar(acto.id); return; }
    irA(m.page);
    if (acto.que !== 'cambiar') {                                 // se va de la hoja
      if (!vuelveIgual(m, userName)) {
        h.olvidar(m.id);
        toast('Esa marca ya está publicada o tiene comentarios, referencias o fotos. Para quitarla, suprímela desde su menú.');
        return;
      }
      acto.marca = m;
      acto.hecho = quitarMarca(m);
    } else if (editable(m)) pedirCambio(m, rehacer ? acto.despues : acto.antes, acto);
    else { h.olvidar(m.id); toast('Esa marca ya no se puede cambiar: está publicada o tiene una observación abierta.'); }
  };
  const deshacerAhora = useRef(null);
  deshacerAhora.current = deshacer;
  const quitarUltimoPunto = () => setDraft(prev => (prev?.points?.length > 1 && !prev.dragging
    ? { ...prev, points: prev.points.slice(0, -1) } : null));
  // Lo que cambia su barra (color, grosor, texto…) también se deshace.
  const alCambiarMarca = (nueva) => {
    const m = markups.find(x => x.id === nueva.id);
    const c = m && cambioEntre(m, nueva);
    if (c) apuntar({ que: 'cambiar', id: nueva.id, ...c });
    setMarkups(prev => prev.map(x => (x.id === nueva.id ? { ...x, ...nueva } : x)));
  };

  // EL TEXTO NO SE PIERDE: pulsar en otro sitio lo guarda, como Intro; Escape lo deja.
  const escribiendo = useRef(null);
  escribiendo.current = textDraft;
  const cerrarTexto = (guardar) => {
    const t = escribiendo.current;
    if (!t) return false;
    escribiendo.current = null;
    const v = (casilla.current?.value || '').trim();
    setTextDraft(null);
    if (!guardar || !v) return false;
    saveMarkup('text', { p: t.p }, v);
    return true;
  };

  // SUPR BORRA LA MARCA ELEGIDA (29-oct-2026, estuche compacto): «Borrar marca» ya no es una herramienta del
  // estuche. Como en el panel, solo su autor la borra; con una observación viva el servidor la rechaza (409).
  // Ctrl+Z y Ctrl+Y deshacen y rehacen; con un trazo a medias, Ctrl+Z y Retroceso le quitan el último punto.
  const suprimirElegida = async () => {
    const m = markups.find(x => x.id === elegida);
    if (!esMia(m, userName)) return;
    if (!vuelveIgual(m, userName) && !observacionViva(m.observacion) && !(await confirmAction({
      title: `¿Suprimir esta ${(NOMBRE_DE_MARCA[m.kind] || 'marca').toLowerCase()}?`, confirmText: 'Suprimir', danger: true,
      message: 'Está publicada o tiene comentarios, referencias o fotos: no se podrá deshacer.' }))) return;
    soltar();
    deleteMarkup(m);
  };
  const teclas = useRef(null);
  teclas.current = (e) => {
    const t = e.target;
    if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
    const dialogo = t?.closest?.('[role="dialog"], [role="alertdialog"]');
    if (!svgRef.current || (dialogo && !dialogo.contains(svgRef.current))) return;      // la tecla es de ese diálogo
    const k = e.key.toLowerCase();
    const mando = (e.ctrlKey || e.metaKey) && !e.altKey;
    const deshace = mando && k === 'z' && !e.shiftKey, rehace = mando && (k === 'y' || (k === 'z' && e.shiftKey));
    const quita = k === 'delete' || k === 'backspace';
    if (!deshace && !rehace && !quita) return;
    if (draftRef.current) { if (deshace || k === 'backspace') { e.preventDefault(); quitarUltimoPunto(); } return; }
    if (arrastre || calibAsk || selloEn) return;
    if (quita) { if (elegida != null) { e.preventDefault(); suprimirElegida(); } return; }
    e.preventDefault();
    deshacer(rehace);
  };
  useEffect(() => {
    if (datos) return undefined;
    const alTeclear = (e) => teclas.current(e);
    window.addEventListener('keydown', alTeclear);
    return () => window.removeEventListener('keydown', alTeclear);
  }, [datos]);

  // Publicar o retirar: un acto de su autor (GAP 02). Desde el panel de la marca.
  const publicarMarkup = async (m) => {
    const quiere = !m.publicado;
    try {
      const r = await apiFetch(`${API}/api/pdf/markups/${m.id}/publicar`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ publicado: quiere }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok || !d.success) throw new Error(d.error || 'No se pudo publicar.');
      setMarkups(prev => prev.map(x => x.id === m.id ? { ...x, publicado: d.publicado } : x));
      toast.success(d.publicado ? 'Publicada: la ve toda la obra' : 'Retirada: vuelve a ser solo tuya');
    } catch (e) { toast.error(e.message); }
  };

  // «Llevar a la vigente»: copia la marca (borrador, de quien la lleva) en la versión vigente y va allí a verla.
  // DUPLICAR (como ACC): una copia tuya, en borrador, desplazada para que se vea; con su estilo y su texto, sin sus
  // referencias ni su observación.
  const duplicarMarca = async (m) => {
    const d = 12 / (vp?.scale || 1);
    const id = await saveMarkup(m.kind, trasladar(m.geometry || {}, d, -d), m.text || null,
      { ...(m.style || {}), comentarios: undefined });          // la conversación se queda en la original
    if (id) { elegirId(id); toast.success('Duplicada: la copia es un borrador tuyo'); }
  };

  const llevarMarca = async (m) => {
    try {
      const r = await apiFetch(`${API}/api/pdf/markups/${m.id}/llevar`, { method: 'POST' });
      const d = await r.json().catch(() => ({}));
      if (!r.ok || !d.success) throw new Error(d.error || 'No se pudo llevar la marca.');
      toast.success(`Copiada a la V${versionVigente?.version_number ?? ''} como borrador. La de la V${m.version_number ?? d.desde_version} no cambia.`);
      // Se elige en la vigente en cuanto llegue (el lector la elige al cambiar de versión).
      if (onIrAVersion && vigenteId) { despachar({ tipo: 'llevarA', id: d.id }); onIrAVersion(vigenteId); } else soltar();
    } catch (e) { toast.error(e.message); }
  };

  const colocarSello = async (sello) => {
    const p = selloEn?.p;
    setSelloEn(null);
    if (!p) return;
    const id = await saveMarkup('sello', { p }, null, { sello });
    setTool('pan');
    if (id) elegirId(id);
  };

  // ── Editar la figura ──
  // Solo su autor, y solo mientras es su borrador sin observación abierta: es la regla del servidor (PATCH).
  const editable = (m) => !!m && !String(m.id).startsWith('tmp_') && esMia(m, userName)
    && !m.publicado && !observacionViva(m.observacion);
  const toPdfRef = useRef(toPdf);
  toPdfRef.current = toPdf;
  // Los escuchadores se ponen EN el mismo pointerdown, no en un efecto: un arrastre rápido soltaba el botón antes
  // del siguiente fotograma y la marca se quedaba sin mover (medido en el banco, 29-oct-2026).
  const soltarArrastre = useRef(null);
  useEffect(() => () => soltarArrastre.current?.(), []);
  const guardarArrastre = (a) => {
    if (!a.movido) return;
    if (a.geo.w != null && (a.geo.w < 2 || a.geo.h < 2)) return;   // una caja aplastada no se guarda
    if (!sigueEnSuDibujo(markups.find(x => x.id === a.id), a.geo.points, ventanas)) {
      toast.error('Esa medida es de otro dibujo, con otra escala. Mídela de nuevo ahí.');
      return;
    }
    const m = markups.find(x => x.id === a.id);
    if (!m) return;
    const acto = { que: 'cambiar', id: a.id, antes: { geometria: a.geo0 }, despues: { geometria: a.geo } };
    apuntar(acto);
    pedirCambio(m, acto.despues, acto);
  };
  const empezarArrastre = (m, indice = null) => (e) => {
    if (e.button !== 0) return;
    e.preventDefault();      // y así tampoco llega el mousedown que arrastraría la hoja
    e.stopPropagation();
    elegir(m);
    soltarArrastre.current?.();
    let a = { id: m.id, indice, desde: toPdf(e), cx: e.clientX, cy: e.clientY, movido: false, geo0: m.geometry, geo: m.geometry };
    setArrastre(a);
    const alMover = (ev) => {
      const movido = a.movido || Math.hypot(ev.clientX - a.cx, ev.clientY - a.cy) > 3;
      if (!movido) return;
      const p = toPdfRef.current(ev);
      const geo = a.indice == null
        ? trasladar(a.geo0, p[0] - a.desde[0], p[1] - a.desde[1])
        : conTirador(a.geo0, a.indice, p);
      a = { ...a, movido, geo };
      setArrastre(a);
    };
    const quitar = () => {
      window.removeEventListener('pointermove', alMover, true);
      window.removeEventListener('pointerup', alSoltar, true);
      window.removeEventListener('pointercancel', cancelar, true);
      soltarArrastre.current = null;
    };
    const alSoltar = (ev) => {
      alMover(ev);
      quitar();
      setArrastre(null);
      guardarArrastre(a);
    };
    const cancelar = () => { quitar(); setArrastre(null); };
    // En captura: la barra de la marca para los eventos, y soltarla encima de ella no la guardaba (29-dic-2026).
    window.addEventListener('pointermove', alMover, true);
    window.addEventListener('pointerup', alSoltar, true);
    window.addEventListener('pointercancel', cancelar, true);
    soltarArrastre.current = cancelar;
  };

  // ── Interacción de dibujo ──
  const onPointerDown = (e) => {
    if (tool === 'pan' || !vp) return;
    e.preventDefault(); e.stopPropagation();
    const p = toPdf(e);

    if (tool === 'count') { saveMarkup('count', { p }); return; }
    // Incidencia: el pin se pone donde está el problema y el panel se abre en el alta (como la foto).
    if (tool === 'issue') {
      setTool('pan');
      const pin = { pagina: page, p: [Math.round(p[0] * 100) / 100, Math.round(p[1] * 100) / 100] };
      setPinPendiente(pin);
      despachar({ tipo: 'nuevaIncidencia', pin });
      return;
    }
    // Foto: el marcador se pone y se abre su panel para subir o elegir las fotos.
    if (tool === 'photo') {
      setTool('pan');
      saveMarkup('foto', { p, ang: 0 }).then(id => { if (id) elegirId(id); });
      return;
    }
    if (tool === 'stamp') { setSelloEn({ p }); return; }
    if (tool === 'text') { if (!cerrarTexto(true)) setTextDraft({ p }); return; }
    if (tool === 'cloudpoly') {
      setDraft(prev => ({ kind: 'cloudpoly', points: prev?.kind === 'cloudpoly' ? [...prev.points, p] : [p], cursor: p }));
      return;
    }
    if (tool === 'measure' || tool === 'area' || tool === 'calibrate') {
      const modo = faltaEscala ? 'calibrate' : tool;
      if (modo !== 'calibrate' && tool !== 'calibrate') {
        if (leyendoEscala) return;
        if (conPlano) {
          const primero = draftRef.current?.kind === modo ? draftRef.current.points?.[0] : null;
          const v = ventanaDe(primero || p, ventanas);
          const mal = !v?.porPunto ? 'fuera' : primero && !cabeEn(v, p, ventanas) ? 'cruza' : null;
          setAvisoEscala(mal);
          setVentanaBajo(v);
          if (mal) return;
        }
      }
      setDraft(prev => {
        const pts = prev?.kind === modo && prev?.points ? [...prev.points, p] : [p];
        if (modo === 'calibrate' && pts.length === 2) { setCalibAsk({ p1: pts[0], p2: pts[1] }); return null; }
        return { kind: modo, points: pts, cursor: p };
      });
      return;
    }
    // Figuras: nube, rectángulo y flecha DE DOS CLICS, como en ACC (29-oct-2026): el primero fija una esquina
    // (o el origen) y el segundo crea la figura. Arrastrar de una vez también vale. El lápiz, solo arrastrando.
    const d = draftRef.current;
    if (d && d.esperando && d.kind === tool) {
      setDraft(null);
      guardarFigura(d.kind, d.start, p);
      return;
    }
    if (['cloud', 'rect', 'arrow', 'pen'].includes(tool)) {
      setDraft({ kind: tool, start: p, end: p, points: [p], dragging: true });
    }
  };

  const guardarFigura = (kind, start, end) => {
    if (dist2d(start, end) < 2) return; // los dos clics en el mismo sitio
    if (kind === 'arrow') saveMarkup('arrow', { p1: start, p2: end });
    else saveMarkup(kind, { x: Math.min(start[0], end[0]), y: Math.min(start[1], end[1]), w: Math.abs(end[0] - start[0]), h: Math.abs(end[1] - start[1]) });
  };

  const onPointerMove = (e) => {
    const d = draftRef.current;
    if (!vp || (!d && !conPlano)) return;
    const p = toPdf(e);
    if (conPlano && !d) {
      const v = ventanaDe(p, ventanas);
      if (v !== ventanaBajo) { setVentanaBajo(v); setAvisoEscala(null); }
      return;
    }
    if (avisoEscala && cabeEn(ventanaDelTrazo, p, ventanas)) setAvisoEscala(null);
    if (d.dragging) {
      setDraft(prev => prev && ({ ...prev, end: p, points: prev.kind === 'pen' ? [...prev.points, p] : prev.points }));
    } else if (d.points) {
      setDraft(prev => prev && ({ ...prev, cursor: p }));
    }
  };

  const onPointerUp = () => {
    const d = draftRef.current;
    if (!d || !d.dragging || d.esperando) return;
    const { kind, start, end, points } = d;
    if (kind === 'pen') { setDraft(null); if (points.length > 2) saveMarkup('pen', { points }); return; }
    // Un clic sin arrastrar: la figura espera el segundo clic y sigue al cursor hasta entonces.
    if (dist2d(start, end) < 2) { setDraft({ ...d, esperando: true }); return; }
    setDraft(null);
    guardarFigura(kind, start, end);
  };

  const onDoubleClick = (e) => {
    const d = draftRef.current;
    if (!d || !d.points || d.points.length < 2) return;
    e.preventDefault(); e.stopPropagation();
    const pts = d.points;
    setDraft(null);
    // CADA MEDIDA GUARDA SU ESCALA: cambiar después la de la hoja no cambia lo que ya se midió.
    if ((d.kind === 'measure' && pts.length >= 2) || (d.kind === 'area' && pts.length >= 3)) {
      const escala = escalaDeTrazo(pts);
      setAvisoEscala(null);
      saveMarkup(d.kind, { points: pts }, null, escala ? { escala } : {});
    }
    // La nube poligonal es una NUBE: se guarda como tal, con sus vértices (sin el último clic repetido del doble).
    if (d.kind === 'cloudpoly') {
      const limpios = pts.filter((q, i) => i === 0 || dist2d(q, pts[i - 1]) > 1);
      if (limpios.length >= 3) saveMarkup('cloud', { points: limpios });
    }
  };

  // Esc cancela el dibujo en curso y DESACTIVA la herramienta, como en ACC (29-oct-2026): hasta entonces la
  // herramienta sigue puesta para dibujar otra.
  useEffect(() => {
    const onKey = (e) => {
      if (e.key !== 'Escape') return;
      setDraft(null); escribiendo.current = null; setTextDraft(null); setCalibAsk(null); setSelloEn(null);
      setTool('pan');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [setTool]);

  // ── Etiquetas con escala ──
  const lenLabel = (pts, e) => (e ? `${fmt(largoReal(pts, e))} ${e.display_unit}` : `${fmt(polyLength(pts))} pt (sin escala)`);
  const areaLabel = (pts, e) => (e ? `${fmt(areaReal(pts, e))} ${e.display_unit}²` : `${fmt(polyArea(pts))} pt² (sin escala)`);

  // El panel del plano no depende de la hoja: se abre aunque el PDF siga dibujándose.
  const panelPlano = seleccion.panel ? (
        <ObservacionesDelPlano API={API} obra={projectPrefix} nodeId={nodeId} nombre={nombreDelDocumento}
          version={{ id: versionId || vigenteId, numero: versionDeLasMarcas?.version_number ?? versionVigente?.version_number }}
          // Las que esta persona ve de esta versión: publicadas o suyas, ya guardadas.
          marcas={markups.filter(m => !String(m.id).startsWith('tmp_') && (m.publicado || esMia(m, userName)))}
          pedido={pedidoAlPanel(seleccion)} onPinPendiente={setPinPendiente} onAbierta={setAbiertaDelPlano}
          onIrAPin={(pin) => onIrAPagina?.(pin.pagina)}
          onCambio={() => setVuelta(v => v + 1)}
          onIrAMarca={(m) => { onIrAPagina?.(m.page); elegir(m); }}
          onCerrar={() => despachar({ tipo: 'cerrarPanel' })} />
  ) : null;
  if (!vp) return panelPlano;
  // La marca que se arrastra se dibuja donde va, antes de guardarla.
  const pageMarkups = markups.filter(m => m.page === page)
    .map(m => (arrastre && arrastre.id === m.id ? { ...m, geometry: arrastre.geo } : m));
  const countTotal = pageMarkups.filter(m => m.kind === 'count').length;

  // ── Render de un markup ──
  // En «Mover» un clic en una marca la ELIGE (su panel: referencias, fotos, publicar, borrar); en «Borrar
  // marca» la borra; con cualquier otra herramienta las marcas no se tocan, para poder dibujar encima.
  const tocable = tool === 'erase' || tool === 'pan';
  const alTocar = (m, que = null) => (e) => {
    e.stopPropagation();
    if (tool === 'erase') deleteMarkup(m);
    // Una NUBE de una incidencia abre también su panel, en ella (el dueño: «cuando le hago clic a la nube no se abre el
    // panel»): lo resuelve «elegirMarca».
    else if (tool === 'pan' && (m._fallo || !m._unsaved)) elegir(m, que);
  };
  // Con el teclado (Intro o espacio), lo mismo que con el clic (docs/archivos/25, P9).
  const alTeclearMarca = (m) => (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    e.preventDefault();
    alTocar(m)(e);
  };
  // La caja del sello en pantalla: esquina en el clic, tamaño fijo en puntos de hoja × escala del dibujado.
  const cajaDelSello = (p) => {
    const s = toScr(p);
    const k = vp?.scale || 1;
    return { x: s[0], y: s[1], w: SELLO_ANCHO * k, h: SELLO_ALTO * k };
  };
  // La caja en pantalla de una marca: para el halo de la elegida y el distintivo de referencias.
  const cajaDe = (m) => {
    const g = m.geometry || {};
    let pts = [];
    if (g.points) pts = g.points.map(toScr);
    else if (g.p1) pts = [toScr(g.p1), toScr(g.p2)];
    else if (m.kind === 'sello' && g.p) { const c = cajaDelSello(g.p); pts = [[c.x, c.y], [c.x + c.w, c.y + c.h]]; }
    else if (g.w != null) pts = [toScr([g.x, g.y]), toScr([g.x + g.w, g.y + g.h])];
    else if (g.p) { const s = toScr(g.p); const r = m.kind === 'foto' ? FOTO_R + 3 : 10; pts = [[s[0] - r, s[1] - r], [s[0] + r, s[1] + r]]; }
    if (!pts.length) return null;
    const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
    return { x: Math.min(...xs), y: Math.min(...ys), x2: Math.max(...xs), y2: Math.max(...ys) };
  };

  // AL ALEJAR, RÓTULOS Y TRAZOS ENCOGEN CON LA HOJA (3/4-nov-2026, el dueño: «me alejo y se agrandan», «la nube se hace
  // más negrita»). Con la hoja a 700 px o más en pantalla van a su tamaño; por debajo, en proporción a ella, hasta el
  // 40 %. Los pines y la barra de la marca no: son para pulsar.
  const esc = Math.min(1, Math.max(0.4, (vpInfo.w || 700) / 700));
  // Las nubes y los pines se eligen también con el teclado: con «Seleccionar» están en el orden del tabulador.
  const enfocable = (m) => (tool === 'pan' && (m._fallo || !m._unsaved)
    ? { tabIndex: 0, role: 'button', 'aria-label': `${NOMBRE_DE_MARCA[m.kind] || 'Marca'}${m.nube_numero != null ? ` ${m.nube_numero}` : ''}${m.observacion?.codigo ? ` de ${m.observacion.codigo}` : ''}`,
        onKeyDown: alTeclearMarca(m), className: 'marca-enfocable' }
    : {});
  const renderMarkup = (m, i) => {
    // UNA NUBE ASIGNADA SE PINTA DEL COLOR DE QUIEN APORTA (46, el dueño: «el color que dijimos en cada nube por
    // usuario»). Sin asignar, el que le dio quien la dibujó. Es solo cómo se pinta: su estilo guardado no cambia.
    const c = m.kind === 'cloud' && m.nube?.destino_nombre && m.nube.color != null
      ? colorDeIndice(m.nube.color) : (m.style?.color || PALETA_DE_MARCAS[0]);
    // Con Seleccionar, una marca tuya en borrador se arrastra entera (y se elige); las demás solo se eligen.
    const arrastrable = tool === 'pan' && editable(m);
    const common = {
      stroke: c, fill: 'none', strokeWidth: 2,
      style: { cursor: tool === 'erase' ? 'not-allowed' : arrastrable ? 'move' : tool === 'pan' ? 'pointer' : 'default', pointerEvents: tocable ? 'all' : 'none' },
      onClick: tocable ? alTocar(m) : undefined,
      onPointerDown: arrastrable ? empezarArrastre(m) : undefined,
    };
    // UNA LÍNEA SE ELIGE SIN ACERTAR EN EL TRAZO: 7 px a cada lado en pantalla, a cualquier zoom.
    const facil = tocable && !datos ? { stroke: 'transparent', strokeWidth: 14 * porPixel, fill: 'none', 'data-facil': '',
      style: { ...common.style, pointerEvents: 'stroke' }, onClick: common.onClick, onPointerDown: common.onPointerDown } : null;
    const g = m.geometry || {};
    if (m.kind === 'foto' && g.p) {
      // El marcador de cámara y, delante, el abanico de lo que se fotografió (0° = arriba en la hoja).
      const s = toScr(g.p);
      const a = ((Number(g.ang) || 0) - 90) * Math.PI / 180;
      const h = FOTO_APERTURA / 2 * Math.PI / 180;
      const R = FOTO_ABANICO + FOTO_R;
      const p1 = [s[0] + R * Math.cos(a - h), s[1] + R * Math.sin(a - h)];
      const p2 = [s[0] + R * Math.cos(a + h), s[1] + R * Math.sin(a + h)];
      const n = (m.fotos || []).length;
      return (
        <g key={m.id} style={common.style} onClick={common.onClick} onPointerDown={common.onPointerDown}>
          <path d={`M ${s[0]} ${s[1]} L ${p1[0]} ${p1[1]} A ${R} ${R} 0 0 1 ${p2[0]} ${p2[1]} Z`} fill={c} fillOpacity="0.14" stroke={c} strokeOpacity="0.5" strokeWidth="1" />
          <circle cx={s[0]} cy={s[1]} r={FOTO_R} fill="#fff" stroke={c} strokeWidth="2" />
          <g transform={`translate(${s[0] - 8} ${s[1] - 8}) scale(0.6667)`} fill="none" stroke={c} strokeWidth="2.2" strokeLinejoin="round">
            <path d="M3 7.5h3.2l1.7-2.3h8.2l1.7 2.3H21v11H3z" /><circle cx="12" cy="13" r="3.3" />
          </g>
          {n > 0 && (
            <g>
              <circle cx={s[0] + FOTO_R - 1} cy={s[1] - FOTO_R + 1} r="7.5" fill={c} stroke="#fff" strokeWidth="1.5" />
              <text x={s[0] + FOTO_R - 1} y={s[1] - FOTO_R + 4.5} fontSize="9.5" fontWeight="700" fill="#fff" textAnchor="middle" style={{ pointerEvents: 'none' }}>{n}</text>
            </g>
          )}
        </g>
      );
    }
    if (m.kind === 'sello' && g.p) {
      // Como un sello de goma, a escala de la hoja. El color dice el estado.
      const sel = m.style?.sello || {};
      const est = estadoDeSello(sel.estado);
      // EN EJES DE PANTALLA, no del PDF: en una lámina que el PDF trae girada (/Rotate 90) los ejes del PDF
      // van cruzados y el sello salía alto y estrecho, con el texto fuera (16-oct-2026, plano 004126).
      // Se ancla en el punto del clic y mide SELLO_ANCHO × SELLO_ALTO puntos a la escala de la hoja.
      const { x, y, w, h: hh } = cajaDelSello(g.p);
      const k = hh / SELLO_ALTO;   // tamaños de letra proporcionales a la caja
      const cx = x + w / 2;
      const pie = [m.created_by, fechaCorta(m.created_at)].filter(Boolean).join(' · ');
      return (
        <g key={m.id} style={common.style} onClick={common.onClick} onPointerDown={common.onPointerDown} fontFamily="'IBM Plex Sans', system-ui, sans-serif">
          <rect x={x} y={y} width={w} height={hh} rx={2 * k} fill="#fff" fillOpacity="0.9" stroke={est.color} strokeWidth={Math.max(1.2, 2 * k)} />
          <rect x={x + 3 * k} y={y + 3 * k} width={w - 6 * k} height={hh - 6 * k} rx={1.5 * k} fill="none" stroke={est.color} strokeWidth={Math.max(0.6, 0.8 * k)} />
          <text x={cx} y={y + 13 * k} fontSize={6.6 * k} fontWeight="600" letterSpacing={1.2 * k} fill={est.color} textAnchor="middle" style={{ pointerEvents: 'none' }}>SELLO DE REVISIÓN</text>
          <text x={cx} y={y + (sel.titulo ? 28 : 33) * k} fontSize={12.5 * k} fontWeight="700" fill={est.color} textAnchor="middle" style={{ pointerEvents: 'none' }}>{est.etiqueta}</text>
          {sel.titulo && <text x={cx} y={y + 40 * k} fontSize={8 * k} fill="#333330" textAnchor="middle" style={{ pointerEvents: 'none' }}>{sel.titulo.length > 34 ? `${sel.titulo.slice(0, 33)}…` : sel.titulo}</text>}
          <line x1={x + 10 * k} x2={x + w - 10 * k} y1={y + 46 * k} y2={y + 46 * k} stroke={est.color} strokeWidth={Math.max(0.5, 0.6 * k)} />
          <text x={cx} y={y + 55 * k} fontSize={6.8 * k} fill="#52524d" textAnchor="middle" fontFamily="'IBM Plex Mono', monospace" style={{ pointerEvents: 'none' }}>{pie}</text>
        </g>
      );
    }
    if (m.kind === 'measure' || m.kind === 'area' || m.kind === 'pen') {
      const pts = (g.points || []).map(toScr);
      if (pts.length < 2) return null;
      const mid = pts[Math.floor(pts.length / 2)];
      return (
        <g key={m.id}>
          {m.kind === 'area'
            ? <polygon points={pts.map(p => p.join(',')).join(' ')} {...common} fill={c + '22'} />
            : <polyline points={pts.map(p => p.join(',')).join(' ')} {...common} strokeWidth={2 * grosorDe(m)} />}
          {facil && m.kind !== 'area' && <polyline points={pts.map(p => p.join(',')).join(' ')} {...facil} />}
          {m.kind !== 'pen' && (
            <text x={mid[0] + 6} y={mid[1] - 6} fontSize="13" fontWeight="700" fill={c} stroke="#fff" strokeWidth="3" paintOrder="stroke" style={{ pointerEvents: 'none' }}>
              {(m.kind === 'measure' ? lenLabel : areaLabel)(g.points, escalaDeLaMarca(m, cal))}
            </text>
          )}
        </g>
      );
    }
    if (m.kind === 'count') {
      const s = toScr(g.p);
      const idx = pageMarkups.filter(x => x.kind === 'count').indexOf(m) + 1;
      return (
        <g key={m.id} style={common.style} onClick={common.onClick} onPointerDown={common.onPointerDown}>
          <circle cx={s[0]} cy={s[1]} r="10" fill={c} stroke="#fff" strokeWidth="2" pointerEvents={tocable ? 'all' : 'none'} />
          <text x={s[0]} y={s[1] + 4} fontSize="11" fontWeight="700" fill="#fff" textAnchor="middle" style={{ pointerEvents: 'none' }}>{idx}</text>
        </g>
      );
    }
    if (m.kind === 'arrow') {
      const a = toScr(g.p1), b = toScr(g.p2);
      const ang = Math.atan2(b[1] - a[1], b[0] - a[0]);
      const h = 12;
      return (
        <g key={m.id}>
          <line x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} {...common} strokeWidth={2.5 * grosorDe(m)} />
          {facil && <line x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} {...facil} />}
          <polygon points={`${b[0]},${b[1]} ${b[0] - h * Math.cos(ang - 0.45)},${b[1] - h * Math.sin(ang - 0.45)} ${b[0] - h * Math.cos(ang + 0.45)},${b[1] - h * Math.sin(ang + 0.45)}`}
            fill={c} style={common.style} onClick={common.onClick} onPointerDown={common.onPointerDown} pointerEvents={tocable ? 'all' : 'none'} />
        </g>
      );
    }
    if (m.kind === 'cloud' && g.points) {
      const pts = g.points.map(toScr);
      const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
      const caja = { x: Math.min(...xs), y: Math.min(...ys), x2: Math.max(...xs), y2: Math.max(...ys) };
      const relleno = m.style?.relleno ? { fill: m.style.relleno, fillOpacity: 0.14 } : {};
      return (
        <g key={m.id} {...enfocable(m)}>
          <path d={cloudPolyPath(pts, radioDeFeston(m, vp?.scale, Math.min(caja.x2 - caja.x, caja.y2 - caja.y), 2.5 * esc))}
            {...common} {...relleno} strokeWidth={2.2 * grosorDe(m) * esc} />
          {m.style?.triangulo && <TrianguloDeRevision caja={caja} codigo={m.style.triangulo} color={c} escala={vp?.scale} />}
        </g>
      );
    }
    if (m.kind === 'rect' || m.kind === 'cloud') {
      const a = toScr([g.x, g.y]), b = toScr([g.x + g.w, g.y + g.h]);
      const x = Math.min(a[0], b[0]), y = Math.min(a[1], b[1]), w = Math.abs(b[0] - a[0]), h = Math.abs(b[1] - a[1]);
      const relleno = m.style?.relleno ? { fill: m.style.relleno, fillOpacity: 0.14 } : {};
      return m.kind === 'cloud'
        ? (
          <g key={m.id} {...enfocable(m)}>
            <path d={cloudPath(x, y, w, h, radioDeFeston(m, vp?.scale, Math.min(w, h), 2.5 * esc))} {...common} {...relleno}
              strokeWidth={2.2 * grosorDe(m) * esc} />
            {m.style?.triangulo && <TrianguloDeRevision caja={{ x, y, x2: x + w, y2: y + h }} codigo={m.style.triangulo}
              color={c} escala={vp?.scale} />}
          </g>
        )
        : <rect key={m.id} x={x} y={y} width={w} height={h} {...common} {...relleno} strokeWidth={2 * grosorDe(m)} />;
    }
    if (m.kind === 'text') {
      const s = toScr(g.p);
      return (
        <text key={m.id} x={s[0]} y={s[1]} fontSize="14" fontWeight="600" fill={c} stroke="#fff" strokeWidth="3" paintOrder="stroke"
          style={common.style} pointerEvents={tocable ? 'all' : 'none'}
          onClick={common.onClick} onPointerDown={common.onPointerDown}>
          {m.text}
        </text>
      );
    }
    return null;
  };

  // Los tiradores de la marca elegida, si es tuya y se puede cambiar: esquinas de una caja, extremos de una
  // flecha y vértices de una medición o un área.
  const renderTiradores = () => {
    if (tool !== 'pan') return null;
    const m = pageMarkups.find(x => x.id === elegida);
    if (!editable(m)) return null;
    return tiradoresDe(m.kind, m.geometry || {}).map((q, i) => {
      const s = toScr(q);
      const caja = m.geometry.w != null;
      return (
        <rect key={`tir-${i}`} x={s[0] - 4.5} y={s[1] - 4.5} width="9" height="9" rx="1.5"
          fill="#fff" stroke="#507294" strokeWidth="1.5"
          style={{ pointerEvents: 'all', cursor: caja ? (i % 2 === 0 ? 'nesw-resize' : 'nwse-resize') : 'move' }}
          onPointerDown={empezarArrastre(m, i)} onClick={e => e.stopPropagation()} />
      );
    });
  };

  // ── Borrador en curso ──
  const renderDraft = () => {
    if (!draft) return null;
    if (draft.kind === 'cloudpoly') {
      const pts = (draft.cursor ? [...draft.points, draft.cursor] : draft.points).map(toScr);
      return (
        <g>
          {pts.length >= 3
            ? <path d={cloudPolyPath(pts, Math.max(2.5, FESTON_PT.medianos * (vp?.scale || 1)))} stroke={color} strokeWidth="2" fill="none" strokeDasharray="6 4" />
            : <polyline points={pts.map(p => p.join(',')).join(' ')} stroke={color} strokeWidth="2" fill="none" strokeDasharray="6 4" />}
          {draft.points.map(toScr).map((p, i) => <circle key={i} cx={p[0]} cy={p[1]} r="3.5" fill={color} />)}
        </g>
      );
    }
    if (draft.points && (draft.kind === 'measure' || draft.kind === 'area' || draft.kind === 'calibrate')) {
      const all = draft.cursor ? [...draft.points, draft.cursor] : draft.points;
      const pts = all.map(toScr);
      return (
        <g>
          <polyline points={pts.map(p => p.join(',')).join(' ')} stroke={color} strokeWidth="2" strokeDasharray="6 4" fill={draft.kind === 'area' ? color + '18' : 'none'} />
          {pts.map((p, i) => <circle key={i} cx={p[0]} cy={p[1]} r="3.5" fill={color} />)}
          {draft.kind !== 'calibrate' && all.length >= 2 && (
            <text x={pts[pts.length - 1][0] + 8} y={pts[pts.length - 1][1] - 8} fontSize="13" fontWeight="700" fill={color} stroke="#fff" strokeWidth="3" paintOrder="stroke">
              {ventanaDelTrazo && !cabeEn(ventanaDelTrazo, all[all.length - 1], ventanas) ? 'Otro dibujo'
                : (draft.kind === 'area' ? areaLabel : lenLabel)(all, escalaDeTrazo(all))}
            </text>
          )}
        </g>
      );
    }
    if (draft.dragging) {
      const { kind, start, end, points } = draft;
      if (kind === 'pen') return <polyline points={points.map(toScr).map(p => p.join(',')).join(' ')} stroke={color} strokeWidth="2" fill="none" />;
      if (kind === 'arrow') { const a = toScr(start), b = toScr(end); return <line x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} stroke={color} strokeWidth="2.5" strokeDasharray="6 4" />; }
      const a = toScr(start), b = toScr(end);
      const x = Math.min(a[0], b[0]), y = Math.min(a[1], b[1]), w = Math.abs(b[0] - a[0]), h = Math.abs(b[1] - a[1]);
      return kind === 'cloud'
        ? <path d={cloudPath(x, y, w, h, Math.max(2.5, Math.min(FESTON_PT.medianos * (vp?.scale || 1), Math.min(w, h) / 2.5)))} stroke={color} strokeWidth="2" fill="none" strokeDasharray="6 4" />
        : <rect x={x} y={y} width={w} height={h} stroke={color} strokeWidth="2" fill="none" strokeDasharray="6 4" />;
    }
    return null;
  };

  const confirmCalibration = async (meters, unit) => {
    const pdfDist = dist2d(calibAsk.p1, calibAsk.p2);
    if (!pdfDist || !meters) return;
    const upp = meters / pdfDist;
    const antes = cal;
    const escrita = escalaLegible(upp, unit);
    setCalibAsk(null);
    setRecalibrar(false);
    // Se vuelve a lo que se estaba haciendo (Medir o Área), ya con la escala.
    if (!midiendo) setTool('measure');
    const suya = (e) => setMisEscalas(prev => ({ ...prev, [estaHoja]: e }));
    if (!puedeFijar) {
      suya({ units_per_pdf: upp, display_unit: unit });
      toast.success(`Escala${escrita ? ` ${escrita}` : ''} solo para tus medidas. La de la obra no cambia.`);
      return;
    }
    suya(null);
    setCalibrations(prev => ({ ...prev, [String(page)]: { units_per_pdf: upp, display_unit: unit } }));
    try {
      const r = await apiFetch(`${API}/api/pdf/calibration`, {
        method: 'PUT',
        body: JSON.stringify({ node_id: nodeId, page, units_per_pdf: upp, display_unit: unit, version_id: versionId })
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok || !d.success) throw new Error(d.error || 'No se pudo guardar la escala.');
      if (d.calibration) setCalibrations(prev => ({ ...prev, [String(page)]: d.calibration }));
      toast.success(`Escala fijada${escrita ? `: ${escrita}` : ''}. Ya puedes medir.`);
    } catch (e) {
      // Sin guardar no se mide con ella: al volver no estaría, y los demás verían otra cifra.
      setCalibrations(prev => { const n = { ...prev }; if (antes) n[String(page)] = antes; else delete n[String(page)]; return n; });
      toast.error(e.message || 'No se pudo guardar la escala.');
    }
  };

  // El halo de la marca elegida y el distintivo de las que citan documentos (con su número).
  // El rótulo «ISS-012 · Abierta» va en las NUBES de la incidencia; sus flechas y textos no llevan estado (el dueño,
  // 3-nov-2026: «¿por qué la flecha debería tener “Abierta”?»). Una incidencia sin ninguna nube en la hoja lo sigue
  // llevando en sus marcas, para no perderla de vista.
  const conNube = new Set(pageMarkups.filter(x => x.kind === 'cloud' && x.observacion).map(x => String(x.observacion.id)));
  const renderEnlaces = () => pageMarkups.map(m => {
    const n = (m.citas || []).length;
    const nc = (m.style?.comentarios || []).length;
    const esElegida = m.id === elegida;
    const obs = m.observacion && (m.kind === 'cloud' || !conNube.has(String(m.observacion.id))) ? m.observacion : null;
    if (!n && !nc && !esElegida && !obs) return null;
    const k = cajaDe(m);
    if (!k) return null;
    const anchoB = n > 9 ? 34 : 28;                       // lo que se dibuja; `ancho`/`alto`, lo que ocupa en la hoja
    const ancho = anchoB * esc;
    const alto = 16 * esc;
    const enBordeSup = k.y < alto + 6;
    const sinSitioDer = k.x2 + ancho + 4 > vpInfo.w;
    const bx = Math.max(4, Math.min(
      enBordeSup || sinSitioDer ? k.x2 - ancho - 4 : k.x2 + 2,
      vpInfo.w - ancho - 4,
    ));
    const by = enBordeSup ? Math.max(4, k.y + 4) : k.y - alto - 2;
    // Los comentarios, con el mismo distintivo, a la izquierda del de referencias (o en su sitio si no cita nada).
    const anchoCB = nc > 9 ? 34 : 28;
    const anchoC = anchoCB * esc;
    const cx = n > 0 ? Math.max(4, bx - anchoC - 4) : Math.max(4, Math.min(
      enBordeSup || k.x2 + anchoC + 4 > vpInfo.w ? k.x2 - anchoC - 4 : k.x2 + 2, vpInfo.w - anchoC - 4));
    const hx = Math.max(2, k.x - 6);
    const hy = Math.max(2, k.y - 6);
    const hw = Math.min(vpInfo.w - 2, k.x2 + 6) - hx;
    const hh = Math.min(vpInfo.h - 2, k.y2 + 6) - hy;
    return (
      <g key={`enl-${m.id}`}>
        {esElegida && <rect x={hx} y={hy} width={Math.max(0, hw)} height={Math.max(0, hh)} rx="4"
          fill="none" stroke="#6a9bcc" strokeWidth="1.5" strokeDasharray="5 3" style={{ pointerEvents: 'none' }} />}
        {n > 0 && (
          <g transform={`translate(${bx} ${by}) scale(${esc})`}
            style={{ pointerEvents: tocable ? 'all' : 'none', cursor: tool === 'erase' ? 'not-allowed' : tool === 'pan' ? 'pointer' : 'default' }}
            onClick={tocable ? alTocar(m, 'referencias') : undefined} data-tip={n === 1 ? '1 referencia' : `${n} referencias`}>
            <rect width={anchoB} height="16" rx="8" fill="#fff" stroke="#507294" strokeWidth="1" />
            <g transform="translate(4 2.5) scale(0.46)" fill="none" stroke="#507294" strokeWidth="2.6" strokeLinecap="round">
              <path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1" /><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" />
            </g>
            <text x="18" y="11.6" fontSize="10" fontWeight="600" fill="#507294" fontFamily="'IBM Plex Mono', monospace" style={{ pointerEvents: 'none' }}>{n}</text>
          </g>
        )}
        {nc > 0 && (
          <g transform={`translate(${cx} ${by}) scale(${esc})`}
            style={{ pointerEvents: tocable ? 'all' : 'none', cursor: tool === 'erase' ? 'not-allowed' : tool === 'pan' ? 'pointer' : 'default' }}
            onClick={tocable ? alTocar(m, 'comentarios') : undefined} data-tip={nc === 1 ? '1 comentario' : `${nc} comentarios`}>
            <rect width={anchoCB} height="16" rx="8" fill="#fff" stroke="#507294" strokeWidth="1" />
            <g transform="translate(3.5 2.2) scale(0.48)" fill="none" stroke="#507294" strokeWidth="2.4" strokeLinejoin="round">
              <path d="M5.5 4.5h13a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H11l-4.5 3v-3h-1a2 2 0 0 1-2-2v-9a2 2 0 0 1 2-2z" />
            </g>
            <text x="18" y="11.6" fontSize="10" fontWeight="600" fill="#507294" fontFamily="'IBM Plex Mono', monospace" style={{ pointerEvents: 'none' }}>{nc}</text>
          </g>
        )}
        {obs && m.kind === 'cloud' && (
          // LA NUBE DE UNA INCIDENCIA: su número (el del panel) y, asignada, a quién le toca, en su color.
          <RotuloDeNube caja={k} esc={esc} ancho={vpInfo.w} alto={vpInfo.h} numero={m.nube_numero} nube={m.nube}
            tocable={tocable} cursor={tool === 'pan' ? 'pointer' : 'default'} onTocar={alTocar(m)} />
        )}
        {obs && m.kind !== 'cloud' && (
          // OBSERVACIÓN (37): «ISS-012 · Abierta» bajo la marca, con la barra del color de su estado.
          <RotuloDeIncidencia caja={k} esc={esc} ancho={vpInfo.w} alto={vpInfo.h} obs={obs} nube={m.nube}
            tocable={tocable} cursor={tool === 'pan' ? 'pointer' : 'default'} onTocar={alTocar(m)} />
        )}
      </g>
    );
  });

  // LOS PINES DE LAS INCIDENCIAS, encima de todo. Tamaño fijo en pantalla (como ACC), con la punta en el punto;
  // el color es el de su estado y el número el de su código. En la versión vigente se ven todos (la incidencia
  // sigue al plano); en una anterior, solo los que se clavaron en ella. Clic: se abre en el panel.
  const renderPines = () => {
    const T = 34 * porPixel;   // caja de 34 px de pantalla: el pin visible mide ~18 × 26 px
    // Las ANULADAS no se clavan en la hoja (2-nov-2026): se levantaron por error; siguen en la lista del panel.
    const pines = obsPlano.filter(o => o.pin && o.estado !== 'Anulado' && o.pin.pagina === page && Array.isArray(o.pin.p)
      && (enVigente || !o.version_id || String(o.version_id) === String(versionId)));
    const G = GEOMETRIA_DEL_PIN;
    const uno = (key, p, color, numero, extra = {}) => {
      const s = toScr(p);
      return (
        <PinDeIncidencia key={key} x={s[0] - T / 2} y={s[1] - T * (G.punta / G.lado)} tamano={T} color={color} numero={numero} {...extra} />
      );
    };
    return (
      <g>
        {pines.map(o => {
          const abierta = String(abiertaEnElPanel) === String(o.id);
          const abrir = () => despachar({ tipo: 'abrirIncidencia', id: o.id });
          return (
            <g key={o.id} style={{ cursor: 'pointer' }} pointerEvents="all" className="marca-enfocable"
              role="button" tabIndex={0} aria-label={`${o.codigo} · ${estadoDeIssue(o.estado).etiqueta}`}
              data-tip={`${o.codigo} · ${estadoDeIssue(o.estado).etiqueta}`}
              onPointerDown={e => e.stopPropagation()} onMouseDown={e => e.stopPropagation()}
              onClick={e => { e.stopPropagation(); abrir(); }}
              onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); abrir(); } }}>
              {/* El anillo de la abierta, centrado en el rombo del pin (su `centro`), un poco mayor que él. */}
              {abierta && (() => { const s = toScr(o.pin.p); return <circle cx={s[0]} cy={s[1] - T * ((G.punta - G.centro) / G.lado)} r={T * 0.42} fill="none" stroke="#141413" strokeWidth="1.5" />; })()}
              {uno(o.id, o.pin.p, estadoDeIssue(o.estado).color, numeroDe(o.codigo))}
            </g>
          );
        })}
        {pinDelAlta && pinDelAlta.pagina === page && uno('nuevo', pinDelAlta.p, '#72706b', null)}
      </g>
    );
  };

  const marcaElegida = elegida != null ? markups.find(m => m.id === elegida) : null;
  // AVISOS Y DIALOGOS EN EL MARCO DEL LECTOR, no en la hoja (24-dic-2026, docs/archivos/33): con zoom puesto quedaban fuera de
  // la vista --y el de la escala, al enfocarse solo, se llevaba el plano a su esquina-- y en una hoja pequeña la tapaban
  // y se tragaban los clics.
  const enMarco = (aviso) => (marco ? createPortal(aviso, marco) : aviso);
  // Con qué escalas está medida la hoja: las de sus medidas, o la fijada a mano.
  const usadas = [...new Set(pageMarkups.map(m => m.style?.escala?.razon).filter(Boolean))];
  const escalasDeLaHoja = conPlano ? `Escala ${escalasDistintas(ventanas).slice(0, 4).map(textoDeEscala).join(' · ')}`
    : usadas.length ? `Escala ${usadas.slice(0, 4).map(textoDeEscala).join(' · ')}`
      : enUso ? `Escala ${escalaLegible(enUso.units_per_pdf, enUso.display_unit) || 'fijada'}` : 'Sin escala';
  const interactive = tool !== 'pan';
  if (datos) {
    return (
      <svg ref={svgRef} className="pdf-marcas-vecina" viewBox={`0 0 ${vpInfo.w} ${vpInfo.h}`} preserveAspectRatio="none" aria-hidden="true" inert>
        {pageMarkups.map(renderMarkup)}
        {renderEnlaces()}
        {renderPines()}
      </svg>
    );
  }
  return (
    // zIndex 9: por encima de las teselas del lector (CapaMosaico, 8), que si no
    // taparian las marcas.
    <div style={{ position: 'absolute', inset: 0, zIndex: 9, pointerEvents: interactive ? 'auto' : 'none' }}>
      <svg
        ref={svgRef}
        width={vpInfo.w} height={vpInfo.h}
        // LA CAPA SIGUE A LA HOJA. Sus coordenadas son las del ultimo dibujado
        // nitido (`viewBox`), pero su tamaño es el de la hoja en pantalla. Con el
        // tamaño fijo de ese dibujado, durante el zoom la hoja y las marcas iban
        // cada una a su tamaño.
        viewBox={`0 0 ${vpInfo.w} ${vpInfo.h}`}
        preserveAspectRatio="none"
        style={{ display: 'block', width: '100%', height: '100%', cursor: interactive ? (tool === 'erase' ? 'pointer' : 'crosshair') : 'default' }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onDoubleClick={onDoubleClick}
      >
        {conPlano && <RecuadrosDeEscala ventanas={ventanas} activa={ventanaActiva} aPantalla={toScr} />}
        {pageMarkups.map((m, i) => (m._fallo ? <g key={m.id} opacity="0.55">{renderMarkup(m, i)}</g> : renderMarkup(m, i)))}
        {renderEnlaces()}
        {renderTiradores()}
        {renderDraft()}
        {renderPines()}
      </svg>

      {/* MARCAS DE OTRAS VERSIONES (36): en la vigente, cuántas hay en las anteriores y un salto para verlas;
          en una anterior, que lo que se ve es de esa versión. Discreto, arriba al centro. */}
      {(enOtras.length > 0 || !enVigente) && !calibAsk && !midiendo && enMarco(
        <div className="marcas-version" role="status" {...AISLADO}>
          {!enVigente
            ? <span>Marcas de la <b>V{versionDeLasMarcas?.version_number}</b>, que no es la vigente.</span>
            : <span>{enOtras.reduce((s, v) => s + v.marcas, 0) === 1 ? 'Hay 1 marca' : `Hay ${enOtras.reduce((s, v) => s + v.marcas, 0)} marcas`} en versiones anteriores:</span>}
          {enOtras.map(v => (
            <button key={v.version_id} type="button" disabled={!onIrAVersion} onClick={() => onIrAVersion?.(v.version_id)}
              title={`Ver V${v.version_number}`}>
              V{v.version_number} <small>{v.marcas}</small>
            </button>
          ))}
        </div>,
      )}

      <AvisoSinGuardar pendientes={sinGuardar.deAqui} onReintentar={() => sinGuardar.reintentar(true)}
        onVer={(p) => { onIrAPagina?.(p.marca.page); elegirId(p.id); }} />

      {/* LA LEYENDA DEL PLANO (doc 23 §6.4): quién es cada color, en el marco del lector. */}
      <LeyendaDeNubes marcas={markups} />

      {/* El panel de la marca elegida: referencias, fotos, sello, publicar y borrar. */}
      {marcaElegida && marcaElegida.page === page && (marcaElegida._unsaved || marcaElegida.kind !== 'foto') && (() => {
        // EL MENÚ DE LA MARCA (2-nov-2026, como ACC): junto a la marca, no un panel. Encima de su caja, o debajo si no
        // cabe; dentro de la hoja.
        const k = cajaDe(marcaElegida);
        if (!k) return null;
        const arriba = k.y > 56;
        const oculta = arrastre?.movido ? { visibility: 'hidden' } : null;      // mientras se arrastra, no estorba
        if (marcaElegida._unsaved) {
          return <BarraSinGuardar motivo={marcaElegida._motivo} onReintentar={() => sinGuardar.reintentar(true)}
            onSuprimir={() => { soltar(); deleteMarkup(marcaElegida); }} onCerrar={soltar}
            posicion={{ left: `${Math.max(0, Math.min(100, (k.x / vpInfo.w) * 100))}%`,
                        top: arriba ? `calc(${(k.y / vpInfo.h) * 100}% - 48px)` : `calc(${(k.y2 / vpInfo.h) * 100}% + 10px)` }} />;
        }
        return (
          <BarraDeMarca key={marcaElegida.id} API={API} obra={projectPrefix} marca={marcaElegida} colores={COLORS}
            onAbrirIncidencia={marcaElegida.observacion?.id
              ? () => despachar({ tipo: 'abrirIncidencia', id: marcaElegida.observacion.id,
                                  nube: marcaElegida.kind === 'cloud' ? marcaElegida.id : null })
              : null}
            // Su panel abierto con ella (una nube de una incidencia): pulsar en él no la suelta.
            conPanel={marcaElegida.kind === 'cloud' && !!marcaElegida.observacion?.id && !!seleccion.panel}
            panelAbierto={!!seleccion.panel}
            revisionSugerida={(/(?:^|[-_ .])([A-Z]\d{1,2})(?=\.[a-z0-9]+$|[-_ ])/i.exec(nombreDelDocumento || '') || [])[1] || ''}
            pedido={pedidoALaBarra(seleccion)}
            esAutor={esMia(marcaElegida, userName)} editable={editable(marcaElegida)}
            posicion={{ ...oculta, left: `${Math.max(0, Math.min(100, (k.x / vpInfo.w) * 100))}%`,
                        top: arriba ? `calc(${(k.y / vpInfo.h) * 100}% - 48px)` : `calc(${(k.y2 / vpInfo.h) * 100}% + 10px)` }}
            bajoLaMarca={{ ...oculta, left: `${Math.max(0, Math.min(100, (k.x / vpInfo.w) * 100))}%`,
                           top: `calc(${(k.y2 / vpInfo.h) * 100}% + ${arriba ? 8 : 52}px)` }}
            versionVigente={versionVigente?.version_number ?? null}
            onLlevar={vigenteId && marcaElegida.version_id && String(marcaElegida.version_id) !== String(vigenteId)
              ? () => llevarMarca(marcaElegida) : null}
            onDuplicar={() => duplicarMarca(marcaElegida)}
            onCambio={alCambiarMarca}
            // Publicar o retirar es un acto terminado: el menú se cierra (antes se quedaba abierto, con el botón
            // marcado).
            onPublicar={() => { soltar(); publicarMarkup(marcaElegida); }}
            onBorrar={() => { soltar(); deleteMarkup(marcaElegida); }}
            onCerrar={soltar} />
        );
      })()}
      {marcaElegida && marcaElegida.kind === 'foto' && !marcaElegida._unsaved && (
        <PanelDeMarca key={marcaElegida.id} API={API} obra={projectPrefix} marca={marcaElegida}
          esAutor={esMia(marcaElegida, userName)}
          editable={editable(marcaElegida)} colores={COLORS}
          versionVigente={versionVigente?.version_number ?? null}
          onLlevar={vigenteId && marcaElegida.version_id && String(marcaElegida.version_id) !== String(vigenteId)
            ? () => llevarMarca(marcaElegida) : null}
          onCambio={(nueva) => setMarkups(prev => prev.map(x => x.id === nueva.id ? { ...x, ...nueva } : x))}
          onPublicar={() => publicarMarkup(marcaElegida)}
          onBorrar={() => { soltar(); deleteMarkup(marcaElegida); }}
          onCerrar={soltar} />
      )}
      {panelPlano}
      {selloEn && (
        <DialogoDeSello autor={userName} onAceptar={colocarSello} onCerrar={() => setSelloEn(null)} />
      )}

      {/* Input de texto flotante */}
      {textDraft && (() => {
        const s = toScr(textDraft.p);
        return (
          <input
            ref={casilla} autoFocus
            placeholder="Texto…"
            style={{ position: 'absolute', left: `${(s[0] / vpInfo.w) * 100}%`, top: `calc(${(s[1] / vpInfo.h) * 100}% - 14px)`, width: 180, padding: '4px 8px', fontSize: 14, border: `2px solid ${color}`, borderRadius: 4, outline: 'none', background: '#fff' }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') cerrarTexto(true);
              if (e.key === 'Escape') cerrarTexto(false);
            }}
            // Cambiar de ventana (a copiar un dato) también le quita el foco: ahí se sigue escribiendo.
            onBlur={(e) => { if (document.activeElement !== e.target) cerrarTexto(true); }}
          />
        );
      })()}

      {/* Diálogo de calibración */}
      {calibAsk && enMarco(
        <div {...AISLADO} style={{ position: 'absolute', top: 16, left: '50%', transform: 'translateX(-50%)', background: '#faf9f5', color: '#141413', padding: '10px 14px', border: '1px solid #cfcabb', borderRadius: 4, boxShadow: '0 2px 8px rgba(20,20,19,0.12)', display: 'flex', flexWrap: 'wrap', maxWidth: 620, alignItems: 'center', gap: 8, zIndex: 50 }}>
          <span style={{ fontSize: 14 }}>Distancia real entre los dos puntos:</span>
          <input id="calib-input" autoFocus type="number" step="any" placeholder="10.00"
            style={{ width: 90, padding: '5px 8px', borderRadius: 3, border: '1px solid #cfcabb', background: '#fff', color: '#141413', fontSize: 14 }}
            onKeyDown={(e) => { if (e.key === 'Enter') confirmCalibration(parseFloat(e.target.value), document.getElementById('calib-unit').value); }} />
          <select id="calib-unit" defaultValue="m" style={{ padding: '5px', borderRadius: 3, background: '#fff', color: '#141413', border: '1px solid #cfcabb' }}>
            <option value="m">m</option><option value="cm">cm</option><option value="km">km</option><option value="ft">ft</option>
          </select>
          <button onClick={() => confirmCalibration(parseFloat(document.getElementById('calib-input').value), document.getElementById('calib-unit').value)}
            style={{ background: '#141413', border: 'none', color: '#fff', padding: '6px 14px', borderRadius: 3, fontWeight: 600, cursor: 'pointer', fontSize: 14 }}>Fijar escala</button>
          <button onClick={() => { setCalibAsk(null); setRecalibrar(false); }} aria-label="Cancelar" style={{ background: 'transparent', border: '1px solid #cfcabb', color: '#52524d', padding: '6px 10px', borderRadius: 3, cursor: 'pointer', fontSize: 14 }}>Cancelar</button>
          <span style={{ flexBasis: '100%', fontSize: 13, color: '#52524d' }}>{avisoAlFijar({ puedeFijar, por: cal?.por,
            aMano: cal && escalaLegible(cal.units_per_pdf, cal.display_unit), dependen: dependenDeLaHoja(pageMarkups) })}</span>
        </div>,
      )}

      {/* LA ESCALA, AL MEDIR: la de cada dibujo si el plano la trae; si no, la fijada a mano. */}
      {midiendo && !calibAsk && ranura && createPortal(
        <BarraDeEscala {...AISLADO} modo={leyendoEscala ? 'leyendo' : conPlano ? 'plano' : faltaEscala ? 'falta' : 'mano'}
          ventanas={ventanas} activa={ventanaActiva} aviso={avisoEscala === 'cruza' && !draft ? null : avisoEscala} conPlano={planoConEscala} puedeCancelar={recalibrar && !!enUso}
          aMano={enUso ? escalaLegible(enUso.units_per_pdf, enUso.display_unit) : ''}
          manual={{ solo: !!miEscala, por: cal?.por, fecha: cal?.en && fechaCorta(cal.en), otras: conOtraEscala(pageMarkups, enUso),
            antes: cal?.anterior && escalaLegible(cal.anterior.units_per_pdf, cal.anterior.display_unit),
            versionFijada: cal?.version_id && versionId && String(cal.version_id) !== String(versionId) ? cal.version_number : null }}
          onCompartida={miEscala && cal ? () => { setDraft(null); setMisEscalas(prev => ({ ...prev, [estaHoja]: null })); } : null}
          alturas={alturas[claveDeAlturas(ventanaActiva)] || 1}
          onAlturas={(n) => setAlturas(prev => ({ ...prev, [claveDeAlturas(ventanaActiva)]: n }))}
          onAMano={() => { setDraft(null); setAvisoEscala(null); setAMano(prev => new Set(prev).add(estaHoja)); }}
          onDelPlano={() => { setDraft(null); setRecalibrar(false); setAMano(prev => { const n = new Set(prev); n.delete(estaHoja); return n; }); }}
          onCambiar={() => { setDraft(null); setRecalibrar(true); }}
          onCancelar={() => { setDraft(null); setRecalibrar(false); }} />,
        ranura,
      )}

      {/* Barra de estado: totales de la página */}
      {(pageMarkups.length > 0 || draft) && enMarco(
        <div style={{ position: 'absolute', bottom: 12, left: 12, zIndex: 40, background: '#faf9f5', color: '#141413', border: '1px solid #cfcabb', padding: '5px 12px', borderRadius: 4, fontSize: 13, display: 'flex', gap: 14, pointerEvents: 'none', whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>
          <span>{escalasDeLaHoja}</span>
          {countTotal > 0 && <span>Conteo: <b>{countTotal}</b></span>}
          {[['Distancias', 'measure', largoReal, ''], ['Áreas', 'area', areaReal, '²']].map(([nombre, kind, medir, sup]) => {
            const por = Object.entries(totales(pageMarkups.filter(m => m.kind === kind), cal, medir));
            return por.length > 0 && <span key={kind}>Σ {nombre}: <b>{por.map(([u, n]) => `${fmt(n)} ${u}${sup}`).join(' + ')}</b></span>;
          })}
        </div>,
      )}
    </div>
  );
}

export { COLORS };
