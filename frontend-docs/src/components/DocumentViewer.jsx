// frontend-docs/src/components/DocumentViewer.jsx
import React, { useState, useEffect, useRef, useMemo, lazy, Suspense } from 'react';
import PDFViewer from './PDFViewer';
import SelloEscritorio from './SelloEscritorio';
import AccLinkPicker from './AccLinkPicker';
import DecisionEnLector from './DecisionEnLector';
const LectorDeTabla = lazy(() => import('./LectorDeTabla'));
import { nombreDePersona } from '../hooks/useNombreDePersona';
import CajetinDelDocumento, { SelloSustituida, AccionesDelCajetin } from './CajetinDelDocumento';
import { PEDIR_COMPARAR_NUBE } from './AsignacionDeNube';
import { CapaDeSustento, CapaDeSustentoEnCad, PanelDeSustento } from './SustentoDelPlano';
import { useSustento } from '../hooks/useSustento';
import { vincularDeLaDireccion, sinCircuito, conCircuito, numeroDe, cantidadLegible } from '../utils/sustento';
import { confirmAction } from '../utils/confirm';
import { conArchivos, leerEnlaceDeArchivos } from '../utils/enlacesDeArchivos';
const PdfCompareView = lazy(() => import('./PdfCompareView'));
import { chipDeVersion, verdadDelPlano, modoDelDocumento, cajetinDelDocumento, pieDeLaCopia } from '../utils/lectorDePlanos';
import { estadoDe } from '../utils/estadosECD';
import { apiFetch, apiJson } from '../utils/apiFetch';
import { accPreviewEnabled, accPreviewKey, readAccPreview } from '../utils/accPreviewLocal';
import { getRecentPdfUrl } from '../utils/recentPdfCache';
import { urlFirmadaEnMano, pedirUrlFirmada } from '../utils/urlFirmada';
import toast from 'react-hot-toast';
import VistaDeApertura from './VistaDeApertura';
import { useVistaDeApertura } from '../hooks/useVistaDeApertura';
import { tipoDeVista } from '../utils/vistaDeApertura';

// El visor CAD arrastra el visor de Autodesk: diferido para que no pese en el
// arranque de quien nunca abre un DWG.
const CadViewer = lazy(() => import('./CadViewer'));

// Formatos que Model Derivative sabe traducir. Debe ir en paralelo con
// CAD_EXTENSIONS de backend/routes/docs_cad.py.
const CAD_EXTENSIONS = [
  '.dwg', '.dxf', '.dwf', '.dwfx', '.rvt', '.rfa', '.ifc', '.nwd', '.nwc',
  '.dgn', '.3dm', '.sat', '.step', '.stp', '.iges', '.igs', '.obj', '.fbx', '.stl',
];

// Utility formatters
function formatDate(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  return d.toLocaleDateString() + ' ' + d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export default function DocumentViewer({
  file,
  projectPrefix,
  isShared = false,
  sharedRole = null,
  
  versionHistory = [],
  viewedVersionInfo = null,
  setViewedVersionInfo = null,
  showVersions = false,
  setShowVersions = null,
  
  isAdmin = false,
  esEntityAdmin = false,
  onPromote = null,
  onNuevaVersion = null,
  
  API,
  onClose,
  // LA VISTA DE APERTURA (docs/archivos/28): la carpeta desde la que se abre --la de un enlace--; sin ella, la suya.
  carpetaDeContexto = null,
  // LDA C9: copiar el enlace de lo que se mira (el explorador sabe hacerlo) y el nombre del juego que
  // recorren ‹ › («Publicados», la carpeta…), para el pie del lector.
  onCopiarEnlace = null,
  nombreDelJuego = '',
  // La tira de la carpeta (boton de cuadricula del lector, como ACC):
  // el explorador YA tiene la lista de la carpeta abierta, asi que se
  // pasa tal cual -- ni una peticion nueva por abrir un plano.
  hermanos = [],
  onAbrirHermano = null,
  // TABLEROS (docs/visor/59 §9): el lector como ventana encima del tablero, con el tablero a la vista alrededor
  // (como el visor de ACC al hacer doble clic en una lámina), y una acción más junto a «Copiar enlace»
  // («Abrir en Archivos»). Archivos no los usa.
  enMarco = false,
  accionExtra = null,
}) {

  const [officeUrl, setOfficeUrl] = useState('');
  const [loadingOffice, setLoadingOffice] = useState(false);
  const [securePreviewUrl, setSecurePreviewUrl] = useState('');
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [previewError, setPreviewError] = useState('');
  const [previewRetry, setPreviewRetry] = useState(0);
  const [conectorAviso, setConectorAviso] = useState(null);
  // CAD POR ENLACE PUBLICO (decision del dueno, 28-ago): si alguien de la
  // obra ya lo tradujo, el invitado lo VE; si no, se le ofrece descargarlo.
  // Un invitado nunca dispara una traduccion -- el coste manda.
  const [cadCompartido, setCadCompartido] = useState(null);
  const [accLink, setAccLink] = useState(null);
  const [accBridge, setAccBridge] = useState(null);
  const [accBridgeActionError, setAccBridgeActionError] = useState('');
  const [accLinkFor, setAccLinkFor] = useState('');
  const [accLinkError, setAccLinkError] = useState('');
  const [accLinkRetry, setAccLinkRetry] = useState(0);
  const lastAccFocusCheck = useRef(0);
  const [showAccPicker, setShowAccPicker] = useState(false);
  // SUSTENTO DE METRADOS SOBRE EL PLANO (ESTANDAR_LDA §6): zonas que sustentan ítems de partida.
  // Solo PDF y nunca en enlaces compartidos. Si el servidor no tiene la ruta (migración 34 sin
  // aplicar), `disponible` es false y no se enseña nada.
  // También en un DWG (16-oct-2026): hay planos que se entregan en CAD y su sustento se marca en su vista 2D.
  const esDwgSustento = !isShared && /\.(dwg|dxf)$/i.test(file?.name || '');
  const sustento = useSustento(API, !isShared && (/\.pdfx?$/i.test(file?.name || '') || esDwgSustento) ? file?.id : null, 'documento');
  // En el DWG: la vista que se mira (la da CadViewer) y cómo pedirle otra (un vínculo de otra presentación).
  const [vistaCad, setVistaCad] = useState(null);
  const irAVistaRef = useRef(null);
  // LA VISTA DE APERTURA de un CAD o un PDF en ESTA carpeta (docs/archivos/28): la que se fijó para quien entra por
  // ella, y cómo fijar la que se mira. No en enlaces compartidos: el invitado no está en ninguna carpeta.
  const tipoDeLaVista = !isShared ? tipoDeVista(file?.name) : null;
  const apertura = useVistaDeApertura(API, projectPrefix, file?.id, carpetaDeContexto, !!tipoDeLaVista);
  const aperturaParaElVisor = useMemo(() => ({ listo: apertura.listo, vista: apertura.vista }),
    [apertura.listo, apertura.vista]);
  const capturarVistaRef = useRef(null);
  const capturarVista = () => capturarVistaRef.current?.() || null;
  // La presentación con la que abrir, si la dirección la trae (la planilla abre el DWG en la del vínculo).
  const [vistaPedida] = useState(() => {
    const p = new URLSearchParams(window.location.search);
    return leerEnlaceDeArchivos(window.location.search)?.documento === String(file?.id) ? (p.get('vista') || null) : null;
  });
  // EXCEL O PLANILLA (15-oct-2026, a petición del propietario): un Excel se ve COMO EXCEL (visor de Office),
  // igual que siempre. Solo la planilla que ya sustenta algún plano se abre como PLANILLA, para todos: así
  // quien revisa ve de dónde sale cada cantidad. El conmutador del cajetín cambia la vista de ESTE documento
  // (no se transforma nada: el fichero es el mismo). CSV, ODS y XLSM van siempre como planilla: esta rama de Office no los muestra.
  const esHojaDeCalculo = !isShared && /\.(xlsx|xls)$/i.test(file?.name || '');
  const sustentoDeLaObra = useSustento(API, esHojaDeCalculo ? file?.id : null, 'obra');
  const sustentaPlanos = sustentoDeLaObra.vinculos.some(v => String(v.planilla_node_id) === String(file?.id));
  const [vistaElegida, setVistaElegida] = useState({});      // { [id del documento]: 'excel' | 'planilla' }
  // La vista automática se decide UNA vez, al abrir: si luego cambian los vínculos (otra pestaña del
  // circuito), la hoja no salta de vista bajo los ojos de quien la lee.
  const [vistaAlAbrir, setVistaAlAbrir] = useState({});
  if (esHojaDeCalculo && file?.id && sustentoDeLaObra.listo && !vistaAlAbrir[file.id]) {
    setVistaAlAbrir(v => ({ ...v, [file.id]: sustentaPlanos ? 'planilla' : 'excel' }));
  }
  const vistaDeLaHoja = vistaElegida[file?.id] || vistaAlAbrir[file?.id] || (sustentaPlanos ? 'planilla' : 'excel');
  const vistaDecidida = Boolean(vistaElegida[file?.id]) || sustentoDeLaObra.listo;
  // LLEGAR DESDE LA PLANILLA («+ Vincular un plano» en la fila del Excel): la dirección trae el ítem, lo
  // que falta y la planilla. Se toma UNA vez, solo si la dirección es de ESTE documento, y se borra.
  const [desdePlanilla] = useState(() => {
    const v = vincularDeLaDireccion(window.location.search);
    return v && leerEnlaceDeArchivos(window.location.search)?.documento === String(file?.id)
      ? { ...v, nodeId: String(file.id) } : null;
  });
  useEffect(() => {
    if (!vincularDeLaDireccion(window.location.search) && !new URLSearchParams(window.location.search).get('vista')) return;
    window.history.replaceState(window.history.state, '',
      window.location.pathname + sinCircuito(window.location.search) + window.location.hash);
  }, []);
  // «Metrados» (zonas y panel) NO tiene botón fijo: se enciende desde el estuche si el plano tiene
  // vínculos, o solo al llegar desde la planilla.
  const [sustentoAbierto, setSustentoAbierto] = useState(() => !!desdePlanilla);
  const [dibujandoZona, setDibujandoZona] = useState(() => !!desdePlanilla);
  const [compararAbierto, setCompararAbierto] = useState(false);
  // «Comparar en esta nube» (doc 23 §6.7): con qué versión y dónde encuadrar; null = la comparación de siempre.
  const [compararEnNube, setCompararEnNube] = useState(null);   // { versionA, enfoque: { pagina, geometria } }
  const [zonaBorrador, setZonaBorrador] = useState(null);   // { zona, pagina }
  const [vinculoElegido, setVinculoElegido] = useState(null);
  // La zona a medio guardar es de UN documento: al pasar a otro (‹ ›) deja de valer sola.
  const borradorVigente = zonaBorrador && zonaBorrador.nodeId === file?.id ? zonaBorrador : null;
  // La intención es de UN plano: al pasar a otro con ‹ › deja de valer.
  const intencionVigente = desdePlanilla && desdePlanilla.nodeId === String(file?.id) ? desdePlanilla : null;

  // Abre un documento de la obra en una pestaña con nombre (una para planos, otra para planillas): ir y
  // volver entre plano y Excel no llena el navegador de pestañas.
  const abrirEnPestana = (destino, pestana, extra = {}) => {
    const obra = leerEnlaceDeArchivos(window.location.search)?.obra || new URLSearchParams(window.location.search).get('obra');
    if (!obra) { toast.error('No se pudo saber la obra.'); return; }
    const base = sinCircuito(conArchivos(window.location.search, { obra, ...destino }));
    window.open(window.location.pathname + conCircuito(base, extra), pestana);
  };
  const accFileId = file?.id;
  const accFileName = file?.name;
  const accVersionId = viewedVersionInfo?.id;
  const accKey = `${accFileId || ''}:${accVersionId || 'actual'}`;
  const accGcsUrn = viewedVersionInfo?.gcs_urn || file?.gcs_urn;
  const previewOnly = accPreviewEnabled();
  // La pareja de carpetas administra estas vistas: no ofrecer otro vinculo
  // manual por archivo ni mostrar detalles internos del puente en el lector.
  const esVistaPuente = !previewOnly && (accLink?.source === 'emergency_folder_bridge' || !!accBridge);
  useEffect(() => {
    if (!accFileId || isShared || !CAD_EXTENSIONS.some(e => (accFileName || '').toLowerCase().endsWith(e))) return;
    if (previewOnly) {
      let vigente = true;
      queueMicrotask(() => {
        if (!vigente) return;
        setAccLink(readAccPreview(accPreviewKey(accFileId, accVersionId, accGcsUrn)));
        setAccBridge(null);
        setAccLinkError('');
        setAccLinkFor(accKey);
      });
      return () => { vigente = false; };
    }
    let vigente = true;
    const params = new URLSearchParams({ node_id: accFileId, ...(accVersionId ? { version_id: accVersionId } : {}) });
    apiJson(`${API}/api/docs/cad/acc-link?${params}`, { retries: 0 })
      .then(data => {
        if (!data?.success) throw new Error(data?.error || 'No se pudo consultar la vista ACC');
        if (vigente) { setAccLink(data.link || null); setAccBridge(data.bridge || null); setAccLinkError(''); setAccLinkFor(accKey); }
      })
      .catch(cause => { if (vigente) { setAccLink(null); setAccBridge(null); setAccLinkError(cause.message); setAccLinkFor(accKey); } });
    return () => { vigente = false; };
  }, [accFileId, accFileName, accVersionId, accGcsUrn, isShared, API, accKey, accLinkRetry, previewOnly]);
  useEffect(() => {
    if (previewOnly || accLinkFor !== accKey || accLink || accBridge?.paused ||
        !['queued', 'uploading', 'preparing'].includes(accBridge?.status)) return;
    const timer = setTimeout(() => setAccLinkRetry(value => value + 1), 10000);
    return () => clearTimeout(timer);
  }, [previewOnly, accLinkFor, accKey, accLink, accBridge?.status, accBridge?.paused, accLinkRetry]);
  // Al volver de la pestaña ACC, consultar una vez de inmediato: el sondeo de
  // 10 s sigue siendo el respaldo, pero no obliga a esperar otro ciclo completo.
  // Los dos eventos pueden llegar juntos; coalescerlos evita consultas dobles.
  useEffect(() => {
    if (previewOnly || accLinkFor !== accKey || accLink || accBridge?.paused ||
        !['queued', 'uploading', 'preparing'].includes(accBridge?.status)) return;
    const alVolver = () => {
      if (document.visibilityState !== 'visible') return;
      const ahora = Date.now();
      if (ahora - lastAccFocusCheck.current < 2000) return;
      lastAccFocusCheck.current = ahora;
      setAccLinkRetry(value => value + 1);
    };
    window.addEventListener('focus', alVolver);
    document.addEventListener('visibilitychange', alVolver);
    return () => {
      window.removeEventListener('focus', alVolver);
      document.removeEventListener('visibilitychange', alVolver);
    };
  }, [previewOnly, accLinkFor, accKey, accLink, accBridge?.status, accBridge?.paused]);
  useEffect(() => {
    if (!isShared || !file?.shareId) return;
    const abrible = CAD_EXTENSIONS.some(e => (file.name || '').toLowerCase().endsWith(e))
      || /\.pdfx?$/i.test(file.name || '');
    if (!abrible) return;
    fetch(`${API}/api/docs/cad/compartido/${file.shareId}`)
      .then(r => r.json())
      .then(d => setCadCompartido(d && d.success ? d : { listo: false }))
      .catch(() => setCadCompartido({ listo: false }));
  }, [isShared, file, API]);

  // El original FIRMADO se pide al ABRIR un CAD, no al pulsar el boton. En el
  // plan gratuito de Render el backend se duerme a los 15 min y despierta en
  // ~30-50 s: pedir la URL en el clic convertia «Abrir en Revit» en medio
  // minuto MUDO (lo reporto el dueno: «¿estara cargando o que?»). Pedida
  // aqui, el clic la tiene lista; si caduca de vieja, el clic la renueva
  // avisando en pantalla.
  //
  // POR EL ALMACEN COMPARTIDO (`utils/urlFirmada.js`), no por libre. Esta
  // peticion salia a la vez que la de la vista del PDF, que pide la MISMA URL:
  // cada apertura autorizaba dos veces el mismo fichero (medido en produccion
  // el 15-sep-2026). Por el almacen, si la vista ya la pidio o la esta
  // pidiendo, no sale otra; y al reabrir, ninguna.
  useEffect(() => {
    if (!file || isShared) return;
    const abrible = CAD_EXTENSIONS.some(e => (file.name || '').toLowerCase().endsWith(e))
      || /\.pdfx?$/i.test(file.name || '');
    if (!abrible) return;
    const urn = viewedVersionInfo?.gcs_urn || file.gcs_urn;
    if (!urn) return;
    pedirUrlFirmada(urn, projectPrefix)
      .catch(() => { /* el clic tiene su propio camino con aviso */ });
  }, [file, viewedVersionInfo, projectPrefix, isShared]);

  useEffect(() => {
    if (!file) return undefined;

    // Abrir un documento y saltar enseguida a otro dejaba la URL firmada del
    // PRIMERO ganando la carrera: se veia el documento anterior con el nombre
    // del actual. El pestillo tira lo que llega cuando ya no es de este fichero.
    let vigente = true;
    const soltar = () => { vigente = false; };

    const lowerName = file.name.toLowerCase();
    if (['.docx', '.doc', '.xlsx', '.xls', '.xlsm', '.csv', '.ods', '.pptx', '.ppt'].some(ext => lowerName.endsWith(ext))) {
      // Si es enlace compartido, ya tenemos la URL firmada
      if (isShared && file.url) {
        queueMicrotask(() => { if (vigente) setOfficeUrl(file.url); });
        return soltar;
      }
      
      // Lógica interna (plataforma)
      queueMicrotask(() => { if (vigente) setLoadingOffice(true); });
      const urn = viewedVersionInfo?.gcs_urn || file.gcs_urn;
      const url = urn 
        ? `${API}/api/docs/signed-url?urn=${encodeURIComponent(urn)}&model_urn=${encodeURIComponent(projectPrefix)}`
        : `${API}/api/docs/signed-url?path=${encodeURIComponent(file.fullName)}&model_urn=${encodeURIComponent(projectPrefix)}`;

      apiFetch(url)
        .then(r => r.json())
        .then(data => {
          if (!vigente) return;
          if (data.success) setOfficeUrl(data.url);
          else console.error("Error fetching signed URL:", data.error);
        })
        .catch(err => console.error("Fetch Office URL error:", err))
        .finally(() => { if (vigente) setLoadingOffice(false); });
    } else {
      queueMicrotask(() => {
        if (!vigente) return;
        setOfficeUrl('');
        setLoadingOffice(false);
      });
    }
    return soltar;
  }, [file, viewedVersionInfo, projectPrefix, isShared, API]);

  useEffect(() => {
    if (!file) return undefined;
    const lowerName = file.name.toLowerCase();
    const isOffice = ['.docx', '.doc', '.xlsx', '.xls', '.pptx', '.ppt'].some(ext => lowerName.endsWith(ext));
    const isPdf = lowerName.endsWith('.pdf') || lowerName.endsWith('.pdfx');
    // UN CAD NO LEE ESTA URL. El visor de Autodesk abre el modelo TRADUCIDO por
    // su URN (`CadViewer`), nunca el fichero original: la URL firmada de aqui
    // no la usaba nadie en la rama del CAD, y aun asi el visor esperaba a que
    // llegase detras de «Preparando vista segura…» -- 0,9 s medidos en
    // produccion el 15-sep-2026. «Abrir en escritorio», que SI necesita el
    // original, la tiene por el efecto de arriba.
    const isCad = CAD_EXTENSIONS.some(ext => lowerName.endsWith(ext));
    if (isShared || isOffice || isCad) {
      queueMicrotask(() => {
        setSecurePreviewUrl(isShared ? (file.url || '') : '');
        setLoadingPreview(false);
        setPreviewError('');
      });
      return undefined;
    }

    const recentPdfUrl = isPdf && !viewedVersionInfo
      ? getRecentPdfUrl({
          nodeId: file.id,
          version: file.version || 1,
          gcsUrn: file.gcs_urn,
        })
      : null;
    if (recentPdfUrl) {
      queueMicrotask(() => {
        setSecurePreviewUrl(recentPdfUrl);
        setLoadingPreview(false);
        setPreviewError('');
      });
      return undefined;
    }

    let cancelled = false;
    const urn = viewedVersionInfo?.gcs_urn || file.gcs_urn;

    // ¿YA ESTABA AUTORIZADA? Entonces el clic no espera nada aqui.
    // El lector va preparando las de las laminas vecinas mientras miras la
    // actual (ver `prepararVecinas`), asi que al saltar por la cinta esta
    // fase --que llego a costar OCHO SEGUNDOS en produccion-- desaparece.
    const yaAutorizada = urn ? urlFirmadaEnMano(urn) : null;
    if (yaAutorizada) {
      queueMicrotask(() => {
        if (cancelled) return;
        setSecurePreviewUrl(yaAutorizada);
        setLoadingPreview(false);
        setPreviewError('');
      });
      return () => { cancelled = true; };
    }

    const url = urn
      ? `${API}/api/docs/signed-url?urn=${encodeURIComponent(urn)}&model_urn=${encodeURIComponent(projectPrefix)}`
      : `${API}/api/docs/signed-url?path=${encodeURIComponent(file.fullName)}&model_urn=${encodeURIComponent(projectPrefix)}`;

    queueMicrotask(() => {
      if (cancelled) return;
      setLoadingPreview(true);
      setPreviewError('');
      // LA URL ANTERIOR NO SE BORRA. Borrarla dejaba a la vista sin nada que
      // pintar, y la rama de «Preparando vista segura...» de mas abajo
      // devolvia el spinner EN LUGAR DEL LECTOR: React lo desmontaba entero
      // -- con su cinta, su documento en memoria y todo su estado -- y lo
      // volvia a construir de cero al llegar la URL nueva.
      //
      // Ese era el motivo de que al pulsar otra lamina «desapareciera todo,
      // incluida la cinta». Manteniendo la anterior, el lector sigue montado
      // mostrando el plano previo hasta que llega el nuevo, que es como se
      // comporta ACC.
    });
    // Con urn se pasa por el almacen compartido (asi queda guardada para la
    // proxima). Sin urn --ficheros antiguos sin identificador-- se pide como
    // siempre: no hay clave con la que guardarla.
    (urn ? pedirUrlFirmada(urn, projectPrefix) : apiFetch(url)
      .then(async response => {
        const data = await response.json();
        if (!response.ok || !data.success || !data.url) throw new Error(data.error || 'No se pudo autorizar la vista previa');
        return data.url;
      }))
      .then(u => { if (!cancelled) setSecurePreviewUrl(u); })
      .catch(err => {
        if (!cancelled) setPreviewError(err.message || 'No se pudo abrir el archivo');
      })
      .finally(() => {
        if (!cancelled) setLoadingPreview(false);
      });

    return () => { cancelled = true; };
  }, [file, viewedVersionInfo, projectPrefix, isShared, API, previewRetry]);

  // El lector puede montarse sin archivo: los hooks deben conservar el mismo
  // orden cuando luego se elige un plano.
  const [conectorListo, setConectorListo] = useState(() => {
    try { return localStorage.getItem('alephia_conector') === 'si'; } catch { return false; }
  });

  // El panel de la incidencia pide comparar EN UNA NUBE de este plano: la versión en que se dibujó contra la vigente,
  // encuadrado en ella (AsignacionDeNube.pedirCompararNube).
  useEffect(() => {
    const alPedir = (e) => {
      const d = e.detail || {};
      if (!file || isShared || !d.documento || String(d.documento) !== String(file.id) || !/\.pdfx?$/i.test(file.name || '')) return;
      const lista = versionHistory || [];
      const deLaNube = lista.find(v => String(v.id) === String(d.version));
      if (!deLaNube || lista.length < 2 || deLaNube === lista[0]) {
        toast('Esta nube es de la versión vigente: aún no hay una versión nueva con la que compararla.');
        return;
      }
      setCompararEnNube({ versionA: deLaNube, enfoque: { pagina: d.pagina || 1, geometria: d.geometria } });
      setCompararAbierto(true);
    };
    window.addEventListener(PEDIR_COMPARAR_NUBE, alPedir);
    return () => window.removeEventListener(PEDIR_COMPARAR_NUBE, alPedir);
  }, [file, isShared, versionHistory]);

  if (!file) return null;

  // UNA SOLA BARRA PARA LOS PLANOS (como ACC).
  //
  // El lector ya lleva nombre, versión y cierre: repetir aquí la cabecera del
  // expediente daba DOS barras apiladas y 100 px de cromo por delante del
  // plano. Para los PDF la cabecera se calla y el lector manda; el desplegable
  // de versiones sigue siendo el mismo, solo que flota sobre el documento.
  const esPdf = /\.pdfx?$/i.test(file.name || '');
  // CAD/BIM tienen aplicacion de escritorio (Revit, Civil 3D, Navisworks).
  // Un navegador NO puede lanzarlas -- eso exige un agente instalado, que es
  // exactamente lo que hace el Desktop Connector de ACC --, pero SI puede
  // entregar el ORIGINAL con su nombre real por URL firmada: al abrirlo,
  // Windows lo lleva a la aplicacion asociada.
  const esCad = CAD_EXTENSIONS.some(e => (file.name || '').toLowerCase().endsWith(e));

  // EL PDF TAMBIEN SE PUEDE ABRIR EN EL ESCRITORIO, y no hizo falta tocar el
  // Conector: no mira la extension. Descarga el original con su nombre real y
  // deja que Windows lo lleve a la aplicacion asociada -- Acrobat, Bluebeam,
  // el lector que cada uno tenga. Es el mismo camino que Revit y Civil 3D.
  const esPdfDeEscritorio = /\.pdfx?$/i.test(file.name || '');
  const abribleEnEscritorio = esCad || esPdfDeEscritorio;

  // El boton dice A DONDE va, no un generico: Revit para RVT, Civil 3D para
  // DWG, Navisworks para NWD — con su sello de letra. (Peticion del dueno:
  // «para abrir Civil o Revit debe aparecer el icono segun corresponda».)
  const appEscritorio = (() => {
    const n = (file.name || '').toLowerCase();
    if (/\.(rvt|rfa|rte)$/.test(n)) return { nombre: 'Revit', letra: 'R', color: '#507294' };
    if (/\.(dwg|dxf|dwf|dwfx)$/.test(n)) return { nombre: 'Civil 3D', letra: 'C', color: '#0F7E5C' };
    if (/\.(nwd|nwc)$/.test(n)) return { nombre: 'Navisworks', letra: 'N', color: '#507294' };
    // Sin nombre de marca: el lector de PDF lo elige el usuario en su Windows,
    // asi que prometer «Acrobat» seria mentir la mitad de las veces.
    if (/\.pdfx?$/.test(n)) return { nombre: 'tu lector de PDF', letra: 'P', color: '#B93535' };
    return { nombre: 'el escritorio', letra: null, color: '#72706B' };
  })();

  // El botón invoca el protocolo alephia:// del CONECTOR ALEPHIA (ver
  // public/conector/), que descarga el original con URL firmada y lo abre en
  // la aplicación asociada — Revit, Civil 3D, Navisworks.
  //
  // DETECCIÓN: un navegador no puede saber si el protocolo tiene manejador.
  // La v1 lo infería por pérdida de foco (la ventana del conector robaba el
  // foco al saltar)… y al hacer el conector INVISIBLE esa señal murió: el
  // dueño vio el plano abrirse Y el modal de «falta el conector» a la vez.
  // Ahora manda la MEMORIA: la primera vez el modal acompaña («¿se abrió?»),
  // y con un clic en «Sí, se abrió» —o con la pérdida de foco del diálogo de
  // permiso de Chrome, que sigue siendo buena señal— queda recordado y nunca
  // se vuelve a preguntar: clic → aviso «enviado al Conector» y nada más.
  const recordarConector = () => {
    try { localStorage.setItem('alephia_conector', 'si'); } catch { /* noop */ }
    setConectorListo(true);
  };

  const abrirEnEscritorio = async () => {
    const urn = viewedVersionInfo?.gcs_urn || file.gcs_urn;
    if (!urn) { toast.error('Este documento no tiene fichero asociado.'); return; }
    // Pre-firmada al abrir el documento, en el almacen compartido: el clic es
    // INSTANTANEO.
    let firmada = urlFirmadaEnMano(urn) || '';
    if (!firmada) {
      // Toca pedirla ahora — puede tardar ~30 s si el backend estaba dormido
      // (plan gratuito de Render): que la espera se VEA, no un boton mudo.
      const espera = toast.loading(`Preparando ${file.name}… (si el servidor estaba dormido, tarda ~30 s)`);
      try {
        firmada = await pedirUrlFirmada(urn, projectPrefix);
        toast.dismiss(espera);
      } catch (e) {
        toast.dismiss(espera);
        toast.error(e.message || 'No se pudo preparar el archivo.');
        return;
      }
    }

    // `v` = identidad de la version (el objeto del almacen es unico por
    // version): el conector la usa como CACHE — abrir el mismo plano cien
    // veces descarga UNA; solo una version nueva vuelve a bajar.
    const uri = `alephia://abrir?u=${encodeURIComponent(firmada)}&n=${encodeURIComponent(file.name)}&v=${encodeURIComponent(urn)}`;
    const marcar = () => { recordarConector(); setConectorAviso(null); };
    window.addEventListener('blur', marcar);
    const marco = document.createElement('iframe');
    marco.style.display = 'none';
    marco.src = uri;
    document.body.appendChild(marco);
    setTimeout(() => { window.removeEventListener('blur', marcar); marco.remove(); }, 4000);

    if (conectorListo) {
      toast.success(`Enviado al Conector: abriendo ${file.name}…`, { duration: 4500 });
    } else {
      setConectorAviso({ firmada });
    }
  };
  // ── LDA C9 y el conmutador [Vigente | Anterior]: lo mismo para todos los formatos ──
  const vvActual = viewedVersionInfo || versionHistory[0] || null;
  const enVersionAnterior = !!(vvActual && versionHistory[0] && vvActual.version_number !== versionHistory[0].version_number);
  const copiarEnlaceDeLoQueSeMira = onCopiarEnlace && !isShared
    ? () => onCopiarEnlace(file, enVersionAnterior ? vvActual.id : null) : null;
  const puedeComparar = !isShared && /\.pdfx?$/i.test(file?.name || '') && versionHistory.length >= 2;
  const irAVigente = setViewedVersionInfo && versionHistory[0] ? () => setViewedVersionInfo(versionHistory[0]) : null;
  const irAAnterior = setViewedVersionInfo && versionHistory[1] ? () => setViewedVersionInfo(versionHistory[1]) : null;
  // Más atrás de la anterior (con tres versiones o más): a la que se pida por su número.
  const irAVersion = setViewedVersionInfo ? (numero) => {
    const v = (versionHistory || []).find(x => x.version_number === numero);
    if (v) setViewedVersionInfo(v);
  } : null;

  const popoverVersiones = (
              <div className="version-popover" style={{ top: 32, left: 0, width: 350 }}>
                <div style={{ padding: '8px 12px', borderBottom: '1px solid #f1f0e8', fontSize: 13, fontWeight: 600, color: '#72706b' }}>
                  Versiones
                </div>
                <div style={{ maxHeight: 300, overflowY: 'auto', overflowX: 'hidden' }}>  {/* overflowX explícito: fijar solo overflowY hace que el navegador calcule overflowX=auto, y ahí nacía la barra horizontal */}
                  {(!versionHistory || versionHistory.length === 0) ? (
                    <div style={{ padding: '24px', textAlign: 'center', color: '#72706b', fontSize: 14 }}>
                       <div className="adsk-spinner" style={{ width: 20, height: 20, margin: '0 auto 8px', borderWidth: 2 }} />
                       Cargando historial...
                    </div>
                  ) : (
                    versionHistory.map((v, i) => {
                      const isLatest = v.version_number === (versionHistory[0]?.version_number || file.version);
                      return (
                       <div 
                        key={i} 
                        className="version-popover-item"
                        style={{ 
                          padding: '12px', 
                          borderBottom: '1px solid #f1f0e8',
                          background: viewedVersionInfo?.id === v.id ? '#ecf0f1' : 'transparent',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between'
                        }}
                      >
                        <div 
                          onClick={() => { if (setViewedVersionInfo) setViewedVersionInfo(v); if (setShowVersions) setShowVersions(false); }}
                          style={{ display: 'flex', alignItems: 'center', gap: 12, cursor: 'pointer', flex: 1 }}
                        >
                           <div className="version-link-acc" style={{ minWidth: 32 }}>V{v.version_number || 1}</div>
                           <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                             <span title={file.name} style={{ fontSize: 14, fontWeight: 500, color: '#333330' }}>{file.name}</span>
                             <span style={{ fontSize: 12, color: '#72706b' }}>
                               Cargado por <span style={{ textTransform: 'uppercase' }}>{v.updated_by || 'ADMIN'}</span> el {formatDate(v.updated)}
                             </span>
                           </div>
                        </div>
                        
                        {!isLatest && isAdmin && onPromote && (
                          <button 
                            className="acc-btn-promote"
                            onClick={(e) => { e.stopPropagation(); onPromote(v); }}
                            title="Hacer versión actual"
                            style={{ 
                              padding: '4px 8px', 
                              fontSize: 12, 
                              background: '#fff', 
                              border: '1px solid var(--accent)', 
                              color: 'var(--accent)', 
                              borderRadius: 2,
                              cursor: 'pointer'
                            }}
                          >
                            Hacer actual
                          </button>
                        )}
                      </div>
                    );
                  })
                  )}
                </div>
              </div>
  );

  return (
    <div className="file-viewer-overlay" style={isShared ? { position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, zIndex: 9999, display: 'flex', flexDirection: 'column', background: '#fff' }
      : enMarco ? { top: 56, bottom: 40, left: 'max(16px, 6vw)', right: 'max(16px, 6vw)', width: 'auto', height: 'auto', borderRadius: 8, overflow: 'hidden',
        boxShadow: '0 12px 48px rgba(20,20,19,0.35)' } : undefined}>
      {!esPdf && (
      <div className={`file-viewer-header${isShared ? '' : ' file-viewer-header--cajetin'}`} style={isShared ? { padding: '0 24px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', borderBottom: '1px solid #e8e6dc', flexShrink: 0 } : undefined}>
        {/* EL CAJETÍN EN TODOS LOS FORMATOS (ESTANDAR_LDA.md, capa 1): CAD, modelos, Office,
            imagen y vídeo dicen lo mismo y con la misma forma que un PDF. El modo (Plano, Modelo,
            Planilla, Documento, Imagen) sale del formato y del código. Los enlaces compartidos
            conservan su cabecera: el invitado no tiene el historial. */}
        {!isShared ? (
          <div className="file-viewer-cajetin">
            <CajetinDelDocumento API={API} obra={projectPrefix}
              vv={viewedVersionInfo || versionHistory[0] || null} file={file} historial={versionHistory}
              modo={modoDelDocumento({ nombre: file.name })}
              onVersiones={setShowVersions ? () => setShowVersions(!showVersions) : null}
              onIrVigente={irAVigente} onIrAnterior={irAAnterior} onIrVersion={irAVersion} />
            {showVersions && <div className="file-viewer-cajetin__versiones">{popoverVersiones}</div>}
          </div>
        ) : (
          <div className="file-viewer-title" style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <span style={{ fontSize: 16, fontWeight: 500, color: 'var(--accent)', maxWidth: 400, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {file.name}
            </span>
          
            <div style={{ position: 'relative' }}>
              <div 
                className="version-link-acc" 
                onClick={() => { if (!isShared && setShowVersions) setShowVersions(!showVersions); }}
                style={{ fontSize: 14, padding: '2px 12px', cursor: isShared ? 'default' : 'pointer' }}
              >
                {viewedVersionInfo ? `V${viewedVersionInfo.version_number}` : (file.version ? `V${file.version}` : 'V1')}
                {!isShared && (
                  <svg width="10" height="10" viewBox="0 0 24 24" fill="currentColor" style={{ marginLeft: 6, transform: showVersions ? 'rotate(180deg)' : 'none' }}>
                    <path d="M7 10l5 5 5-5H7z"/>
                  </svg>
                )}
              </div>

              {!isShared && showVersions && !esPdf && popoverVersiones}
            </div>

            {!isShared && viewedVersionInfo && viewedVersionInfo.version_number !== (versionHistory[0]?.version_number || file.version) && (
              <div className="no-actual-badge">
                No actual
              </div>
            )}
          </div>
        )}

        <div className="file-viewer-actions">
           {esCad && !isShared && !esVistaPuente && accLinkFor === accKey && accLink && (
             <span
               style={{ marginRight: 12, color: '#507294', fontSize: 13 }}>
               {previewOnly ? 'Prueba local' : 'Vista ACC'} · V{accLink.version_number || '?'}
             </span>
           )}
           {esCad && !isShared && esEntityAdmin && !esVistaPuente && (
             <button type="button" onClick={() => setShowAccPicker(true)}
               style={{ marginRight: 12, padding: '5px 10px', cursor: 'pointer' }}>
               {previewOnly ? 'Probar vista ACC' : accLinkFor === accKey && accLink ? 'Cambiar vista ACC' : 'Vincular vista ACC'}
             </button>
           )}
           {tipoDeLaVista === 'cad' && (
             <VistaDeApertura estado={apertura} capturar={capturarVista} estiloBoton={{ marginRight: 12, padding: '4px 8px', background: '#fff', border: '1px solid #cccac0', borderRadius: 4, cursor: 'pointer' }} />
           )}
           {abribleEnEscritorio && !isShared && (
             <button onClick={abrirEnEscritorio}
               style={{ display: 'inline-flex', alignItems: 'center', gap: 7, marginRight: 14,
                        padding: '5px 12px', fontSize: 13, fontWeight: 600,
                        background: '#fff', border: '1px solid var(--accent)', color: 'var(--accent)',
                        borderRadius: 4, cursor: 'pointer' }}>
               <SelloEscritorio app={appEscritorio} tamano={16} />
               Abrir en {appEscritorio.nombre}
             </button>
           )}
           {isShared && sharedRole && (
             <span style={{ fontFamily: 'var(--a-font-sans)', fontSize: 14, fontWeight: 500, color: '#72706b', marginRight: 16 }}>
               Acceso compartido: {sharedRole === 'viewer' ? 'Lector' : 'Comentador'}
             </span>
           )}
           {esHojaDeCalculo && vistaDecidida && (
             <span className="cajetin__alternar cajetin__vista" role="group" aria-label="Cómo se ve la hoja de cálculo">
               <button type="button" aria-pressed={vistaDeLaHoja === 'excel'}
                 onClick={() => setVistaElegida(v => ({ ...v, [file.id]: 'excel' }))}>Excel</button>
               <button type="button" aria-pressed={vistaDeLaHoja === 'planilla'}
                 onClick={() => setVistaElegida(v => ({ ...v, [file.id]: 'planilla' }))}>Planilla</button>
             </span>
           )}
           {esDwgSustento && sustento.disponible && (sustento.vinculos.length > 0 || intencionVigente) && (
             <button type="button" className="cajetin__metrados" aria-pressed={sustentoAbierto}
               onClick={() => { setSustentoAbierto(a => !a); setDibujandoZona(false); setZonaBorrador(null); }}>
               <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5"
                 strokeLinecap="round" strokeLinejoin="round"><path d="M17.5 5.5V5H6.5l6 7-6 7h11v-.5" /></svg>
               Metrados ({sustento.vinculos.length})
             </button>
           )}
           {!isShared && <AccionesDelCajetin onCopiarEnlace={copiarEnlaceDeLoQueSeMira} />}
           {!isShared && accionExtra?.('cajetin__accion')}
           <button className="file-viewer-close" onClick={onClose || (() => window.close())}>✕</button>
        </div>
      </div>
      )}

      {showAccPicker && esCad && !isShared && esEntityAdmin && (
        <AccLinkPicker API={API} file={file} docsVersionId={viewedVersionInfo?.id || null}
          docsGcsUrn={accGcsUrn} previewOnly={previewOnly}
          currentLink={accLinkFor === accKey ? accLink : null}
          onLinked={link => { setAccLink(link); setAccLinkError(''); setAccLinkFor(accKey); }}
          onClose={() => setShowAccPicker(false)} />
      )}

      {conectorAviso && (
        <div onClick={() => setConectorAviso(null)}
          style={{ position: 'fixed', inset: 0, zIndex: 10050, background: 'rgba(20,20,19,0.45)',
                   display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <div onClick={e => e.stopPropagation()}
            style={{ width: 470, maxWidth: '92vw', background: '#fff', borderRadius: 10,
                     padding: '22px 24px', boxShadow: '0 18px 50px rgba(20,20,19,0.35)' }}>
            <div style={{ fontSize: 15.5, fontWeight: 700, color: '#141413', marginBottom: 8 }}>
              ¿Se abrió en tu software?
            </div>
            <div style={{ fontSize: 14, color: '#52524d', lineHeight: 1.6, marginBottom: 14 }}>
              Acabamos de avisar al Conector ALEPHIA. Si el modelo se está abriendo (verás un aviso
              junto al reloj), confirma abajo y no volveremos a preguntar. Si no pasó nada, es que
              falta el Conector: un instalador de <b>un clic, sin administrador</b> que registra el
              enlace {' '}<code style={{ background: '#f1f0e8', padding: '1px 5px', borderRadius: 3 }}>alephia://</code>{' '}
              — el navegador no puede lanzar Revit ni Civil 3D por sí solo.
            </div>
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
              <button onClick={() => { recordarConector(); setConectorAviso(null); toast.success('Recordado: los próximos se abren sin preguntar.'); }}
                 style={{ padding: '8px 14px', fontSize: 14, fontWeight: 600, background: 'var(--accent)',
                          color: '#fff', border: 'none', borderRadius: 5, cursor: 'pointer' }}>
                Sí, se abrió
              </button>
              <a href="/conector/instalar-conector-alephia.bat" download
                 style={{ padding: '8px 14px', fontSize: 14, fontWeight: 600, background: '#fff',
                          border: '1px solid var(--accent)', color: 'var(--accent)', borderRadius: 5, textDecoration: 'none' }}>
                No pasó nada — descargar el Conector
              </a>
              <button onClick={() => { window.open(conectorAviso.firmada, '_blank', 'noopener'); setConectorAviso(null); }}
                 style={{ padding: '8px 12px', fontSize: 14, background: 'transparent', border: 'none',
                          color: '#72706b', cursor: 'pointer', textDecoration: 'underline' }}>
                Solo descargar el archivo
              </button>
            </div>
            <div style={{ fontSize: 12, color: '#72706b', marginTop: 12, lineHeight: 1.6 }}>
              Tras instalarlo (doble clic al .bat), vuelve y pulsa «Abrir en el escritorio» otra vez.
              Si el navegador bloquea el .bat, abre PowerShell y pega esta línea — hace lo mismo:
              <code style={{ display: 'block', marginTop: 5, padding: '6px 8px', background: '#f1f0e8',
                             borderRadius: 4, fontSize: 12, color: '#333330', userSelect: 'all' }}>
                irm https://visor-ecd-portal.onrender.com/conector/instalar.ps1 | iex
              </code>
            </div>
          </div>
        </div>
      )}

      {/* Para un PDF, el desplegable de versiones flota sobre el documento:
          la barra es la del lector y no hay dónde colgarlo. Cuelga DEL CHIP,
          como en ACC: la barra lleva menú (32) + búsqueda (32) + el hueco, así
          que el chip empieza sobre los 76 px. */}
      {esPdf && !isShared && showVersions && (
        <div style={{ position: 'absolute', top: 56, left: 408, zIndex: 40 }}>
          {popoverVersiones}
        </div>
      )}
      
      <div className="file-viewer-content" style={{ flex: 1, position: 'relative', background: '#f1f0e8', display: 'flex', justifyContent: 'center' }}>
        {!esPdf && !isShared && (() => {
          const selloFuera = verdadDelPlano({ vv: viewedVersionInfo || versionHistory[0] || null, file, historial: versionHistory })?.sello;
          return selloFuera ? <div className="sello-sustituida--flotante"><SelloSustituida sello={selloFuera} /></div> : null;
        })()}
        {(() => {
          const fileUrl = isShared && file.url ? file.url : securePreviewUrl;
          const lowerName = file.name.toLowerCase();

          // El spinner SOLO cuando no hay nada que ensenar todavia (primera
          // apertura). Con un documento ya abierto se conserva el lector: ver
          // el comentario de setSecurePreviewUrl mas arriba.
          // LOS PDF NO PASAN POR AQUI. Tenian DOS pantallas de carga
          // seguidas: esta («Preparando vista segura...») y despues la del
          // propio lector. Se veia como si cargara dos veces, y sumaban sus
          // esperas. El lector se monta ya y ensena UNA sola, la suya, desde
          // el primer instante -- sabe que esta preparando porque se le dice
          // con `preparando`.
          const esPdfAqui = /\.pdfx?$/i.test(lowerName);
          // NI LOS CAD: no esperan ninguna URL (ver el efecto de la vista).
          const esCadAqui = CAD_EXTENSIONS.some(ext => lowerName.endsWith(ext));
          if (!isShared && !esPdfAqui && !esCadAqui && !['.docx', '.doc', '.xlsx', '.xls', '.pptx', '.ppt'].some(ext => lowerName.endsWith(ext)) && loadingPreview && !fileUrl) {
            return (
              <div role="status" aria-live="polite" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', height: '100%', gap: 16 }}>
                <div className="spinner-acc" style={{ width: 40, height: 40, border: '3px solid #e8e6dc', borderTop: '3px solid var(--accent)', borderRadius: '50%', animation: 'spin-acc 1s linear infinite' }} />
                <div style={{ fontSize: 14, color: '#72706b' }}>Preparando vista segura…</div>
              </div>
            );
          }

          if (!isShared && !esCadAqui && previewError) {
            return (
              <div role="alert" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', height: '100%', gap: 12, color: '#52524d' }}>
                <div>No se pudo abrir la vista previa.</div>
                <div style={{ fontSize: 13, color: '#72706b' }}>{previewError}</div>
                <button type="button" onClick={() => setPreviewRetry(value => value + 1)} style={{ padding: '8px 16px', background: 'var(--accent)', color: '#fff', border: 0, borderRadius: 4, cursor: 'pointer' }}>
                  Reintentar
                </button>
              </div>
            );
          }
          
          // 1. VIDEOS
          if (lowerName.endsWith('.mp4') || lowerName.endsWith('.webm') || lowerName.endsWith('.ogg')) {
            return (
              <video controls autoPlay style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain', background: '#000' }}>
                <source src={fileUrl} type={`video/${lowerName.split('.').pop()}`} />
                Tu navegador no soporta la reproducción de video.
              </video>
            );
          }
          
          // 2. IMAGES
          if (['.jpg', '.jpeg', '.png', '.gif', '.webp', '.svg'].some(ext => lowerName.endsWith(ext))) {
            return (
              <div style={isShared ? { width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 24 } : { width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <img src={fileUrl} alt={file.name} style={isShared ? { maxWidth: '100%', maxHeight: '100%', objectFit: 'contain', boxShadow: '0 4px 20px rgba(0,0,0,0.1)', borderRadius: 8, background: '#fff' } : { maxWidth: '100%', maxHeight: '100%', objectFit: 'contain' }} />
              </div>
            );
          }
          
          // 2.b MODO TABLA (ESTANDAR_LDA §5): las planillas se leen como TABLA en el propio lector,
          //     no en el visor de Office: así ALEPHIA sabe qué hay en cada fila (la clave, el ítem) y
          //     cada fila tiene su ancla LDA. Los enlaces compartidos siguen con el visor de Office.
          if (esHojaDeCalculo && !vistaDecidida) {
            return <div style={{ padding: 40, textAlign: 'center' }}><div className="adsk-spinner" style={{ margin: '0 auto' }} /></div>;
          }
          if (!isShared && modoDelDocumento({ nombre: file.name }) === 'tabla' && (!esHojaDeCalculo || vistaDeLaHoja === 'planilla')) {
            const vvT = viewedVersionInfo || versionHistory[0] || null;
            return (
              <Suspense fallback={<div style={{ padding: 40, textAlign: 'center' }}><div className="adsk-spinner" style={{ margin: '0 auto' }} /></div>}>
                <LectorDeTabla key={officeUrl || 'sin-url'} url={officeUrl} cargando={loadingOffice}
                  codigo={file.name.replace(/\.[^.]+$/, '')} version={vvT?.version_number || file.version || null}
                  API={API} nodeId={file.id} projectPrefix={projectPrefix} nombre={file.name} />
              </Suspense>
            );
          }

          // 3. OFFICE (Word, Excel, PPT)
          if (['.docx', '.doc', '.xlsx', '.xls', '.pptx', '.ppt'].some(ext => lowerName.endsWith(ext))) {
            if (loadingOffice) {
              return (
                <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', height: '100%', gap: 16 }}>
                  <div className="spinner-acc" style={{ width: 40, height: 40, border: '3px solid #f1f0e8', borderTop: '3px solid var(--accent)', borderRadius: '50%', animation: 'spin-acc 1s linear infinite' }}></div>
                  <div style={{ fontSize: 14, color: '#72706b' }}>Cargando visor de Office...</div>
                </div>
              );
            }
            if (!officeUrl) {
              return (
                <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', height: '100%', color: '#72706b' }}>
                  <div style={{ fontSize: 14 }}>No se pudo cargar la vista previa de Office.</div>
                  <button onClick={() => window.open(fileUrl, '_blank')} style={{ marginTop: 12, padding: '8px 16px', background: 'var(--accent)', color: 'white', border: 'none', borderRadius: 4, cursor: 'pointer' }}>Descargar archivo</button>
                </div>
              );
            }
            // El visor de Microsoft baja el fichero DESDE SUS SERVIDORES: una dirección local (el banco,
            // localhost) no la alcanza y enseñaba un «Se produjo un error» sin explicación. Se dice claro.
            const direccionLocal = (() => {
              try { return /^(localhost|127\.0\.0\.1|\[::1\])$|\.localhost$/i.test(new URL(officeUrl, window.location.href).hostname); }
              catch { return true; }
            })();
            if (direccionLocal) {
              return (
                <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', height: '100%', gap: 10, color: '#52524d', textAlign: 'center', padding: 24 }}>
                  <div style={{ fontSize: 15, fontWeight: 600, color: '#141413' }}>La vista «Excel» no está disponible en este equipo</div>
                  <div style={{ fontSize: 14, maxWidth: 460 }}>La muestra el visor de Microsoft, que baja el archivo desde internet y no puede leer uno que está en tu PC. En la plataforma publicada funciona.</div>
                  <button type="button" onClick={() => window.open(officeUrl, '_blank')} className="barra-btn">Descargar el Excel</button>
                </div>
              );
            }
            const viewerUrl = `https://view.officeapps.live.com/op/view.aspx?src=${encodeURIComponent(officeUrl)}`;
            return (
              <iframe src={viewerUrl} title={file.name} style={{ width: '100%', height: '100%', border: 'none' }} />
            );
          }
          
          // 4. SIN VISTA PREVIA PARA EL RESTO, EN MODO COMPARTIDO
          //
          // EL CAD QUEDA FUERA DE ESTE CORTE, y esa es la correccion: la vista
          // compartida de CAD YA ESTABA CONSTRUIDA -- estado `cadCompartido`,
          // el endpoint /api/docs/cad/compartido/<share_id> con su decorador
          // de solo lectura, y el visor con `urnDirecto` en la rama 6 -- pero
          // esta rama devuelve ANTES para todo lo que no sea PDF, asi que la 6
          // era inalcanzable. Resultado: el invitado solo podia descargar un
          // DWG que el dueño ya estaba viendo en la web.
          //
          // Lo dijo el dueño: «comparto un CAD, le envio el link, y el otro
          // usuario solo puede descargar, a pesar de que yo ya lo abri».
          //
          // No se abre ninguna puerta nueva: la rama 6 solo enseña el modelo si
          // la obra YA lo tradujo, y un invitado nunca dispara una traduccion
          // --el coste manda--; si no esta traducido, sigue viendo la descarga.
          if (!['.pdf', '.pdfx'].some(ext => lowerName.endsWith(ext))
              && !CAD_EXTENSIONS.some(ext => lowerName.endsWith(ext))
              && isShared) {
             return (
               <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', height: '100%', background: '#fff', width: '100%' }}>
                 <div style={{ background: '#f1f0e8', padding: 32, borderRadius: '50%', marginBottom: 24 }}>
                   <svg width="48" height="48" viewBox="0 0 24 24" fill="#52524d"><path d="M14 2H6c-1.1 0-1.99.9-1.99 2L4 20c0 1.1.89 2 1.99 2h12c1.1 0 2-.9 2-2V8l-6-6zm2 16H8v-2h8v2zm0-4H8v-2h8v2zm-3-5V3.5L18.5 9H13z"/></svg>
                 </div>
                 <p style={{ fontFamily: 'var(--a-font-sans)', fontSize: 16, color: '#333330', fontWeight: 500 }}>No hay vista previa disponible</p>
                 <a href={fileUrl} target="_blank" rel="noopener noreferrer" style={{ display: 'inline-flex', alignItems: 'center', gap: 8, marginTop: 24, background: 'var(--accent)', color: '#fff', padding: '10px 24px', borderRadius: 8, textDecoration: 'none', fontFamily: 'var(--a-font-sans)', fontWeight: 500, fontSize: 14, transition: 'background 0.2s' }}>
                   <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path><polyline points="7 10 12 15 17 10"></polyline><line x1="12" y1="15" x2="12" y2="3"></line></svg>
                   Descargar Archivo
                 </a>
               </div>
             )
          }

          // 5. PDF (Mozilla PDF.js — Motor intercambiable)
          if (lowerName.endsWith('.pdf') || lowerName.endsWith('.pdfx')) {
            // El chip de versión viaja DENTRO del lector: en pantalla completa
            // la cabecera del documento desaparece y la versión debe seguir
            // a la vista (la trazabilidad no se va con el fullscreen).
            const vv = viewedVersionInfo || versionHistory[0] || null;
            // EL CAJETÍN (LDA-1, docs/ux/LECTOR_ALEPHIA_ESTANDAR.md §15): la cabecera del lector dice
            // qué es, qué versión, para qué sirve y si sigue vigente, igual en planos y documentos.
            // En una versión anterior, además, el sello encima de la hoja.
            // No en enlaces compartidos: el invitado no tiene el historial.
            const sello = isShared ? null : verdadDelPlano({ vv, file, historial: versionHistory })?.sello;
            return <PDFViewer url={fileUrl} fileName={file.name}
              vistaDeApertura={tipoDeLaVista === 'pdf' ? aperturaParaElVisor : null} capturarVistaRef={capturarVistaRef}
              cajetin={isShared ? null : ({ apaisada }) => (
                <CajetinDelDocumento API={API} obra={projectPrefix} vv={vv} file={file} historial={versionHistory}
                  modo={modoDelDocumento({ nombre: file.name, apaisada })}
                  onVersiones={setShowVersions ? () => setShowVersions(!showVersions) : null}
                  onIrVigente={irAVigente} onIrAnterior={irAAnterior} onIrVersion={irAVersion} />
              )}
              accionesDelCajetin={isShared ? null : (
                <>
                  <AccionesDelCajetin claseBoton="pdf-ico" onCopiarEnlace={copiarEnlaceDeLoQueSeMira}
                    onComparar={puedeComparar ? () => setCompararAbierto(true) : null} />
                  {tipoDeLaVista === 'pdf' && <VistaDeApertura estado={apertura} capturar={capturarVista} claseBoton="pdf-ico" />}
                  {accionExtra?.('pdf-ico')}
                </>
              )}
              // «Metrados» en el estuche SOLO si este plano ya sustenta algo (o se llega a vincular).
              extrasDelEstuche={!isShared && sustento.disponible && (sustento.vinculos.length || intencionVigente) ? [{
                id: 'metrados', etiqueta: `Metrados (${sustento.vinculos.length})`,
                titulo: 'Las partidas que salen de este plano, con su zona',
                icono: <path d="M17.5 5.5V5H6.5l6 7-6 7h11v-.5" />,
                activo: sustentoAbierto,
                onClick: () => { setSustentoAbierto(a => !a); setDibujandoZona(false); setZonaBorrador(null); },
              }] : []}
              nombreDelJuego={nombreDelJuego} onNuevaVersion={isShared ? null : onNuevaVersion}
              pieDeCopia={isShared ? null : (quien) => {
                const persona = nombreDePersona(projectPrefix, vv?.updated_by);
                return pieDeLaCopia(cajetinDelDocumento({ vv: persona ? { ...vv, updated_by: persona } : vv, file, historial: versionHistory,
                                                          etiquetaDeEstado: c => estadoDe(c)?.etiqueta || '' }), { quien });
              }}
              sobreLaHoja={({ pagina }) => (
                <>
                  {sello && <SelloSustituida sello={sello} enLaHoja />}
                  {/* Las zonas se VEN siempre que el plano sustente algo (al reabrirlo, el revisor las encuentra);
                      con el panel cerrado van discretas y solo su etiqueta se pulsa, para no estorbar a las
                      demás herramientas (Medir, Nube…). La etiqueta abre el panel con ese vínculo. */}
                  {!isShared && sustento.disponible && (sustentoAbierto || dibujandoZona || sustento.vinculos.length > 0) && (
                    <CapaDeSustento vinculos={sustento.vinculos} pagina={pagina} discreta={!sustentoAbierto && !dibujandoZona}
                      versionVista={vv?.version_number || null} dibujando={dibujandoZona}
                      borrador={borradorVigente && borradorVigente.pagina === pagina ? borradorVigente.zona : null}
                      elegido={vinculoElegido}
                      onZona={(zona) => { setZonaBorrador({ zona, pagina, nodeId: file.id }); setDibujandoZona(false); setSustentoAbierto(true); }}
                      onElegir={(id) => { setVinculoElegido(id); setSustentoAbierto(true); }} />
                  )}
                </>
              )}
              // El lector conserva el plano anterior mientras se pide la URL
              // firmada del nuevo (asi la cinta no se desmonta), pero entonces
              // NO SABE que viene otro. Sin este aviso, el primer tramo de la
              // espera era mudo -- justo el que mas ansiedad da, porque es el
              // que sigue al clic.
              preparando={loadingPreview}
              // EL BOTON DE ESCRITORIO, TAMBIEN EN LA BARRA DEL LECTOR. Estaba
              // solo en la cabecera del expediente, que es justo la que
              // desaparece al abrir el plano: el dueno lo busco ahi y no
              // estaba. Se le pasa la ACCION, no se duplica la logica.
              alEscritorio={esPdfDeEscritorio && !isShared ? abrirEnEscritorio : null}
              appEscritorio={appEscritorio}
              nodeId={isShared ? null : file.id} projectPrefix={projectPrefix}
              // Las marcas son de la VERSIÓN que se mira (migración 36).
              versionDeLasMarcas={isShared ? null : vv} versionVigente={isShared ? null : (versionHistory[0] || null)}
              onIrAVersion={isShared || !setViewedVersionInfo ? null
                : (id) => { const v = versionHistory.find(x => String(x.id) === String(id)); if (v) setViewedVersionInfo(v); }}
              onClose={onClose || (() => window.close())}
              onVersionClick={!isShared && setShowVersions
                ? () => setShowVersions(!showVersions) : null}
              hermanos={isShared ? [] : hermanos}
              onAbrirHermano={isShared ? null : onAbrirHermano}
              esAdmin={!isShared && isAdmin}
              obraDelDocumento={projectPrefix}
              // «V2 · P02 · Compartido», como el visor de Procore: versión,
              // revisión y estado (este, solo si es la vigente). utils/lectorDePlanos.js
              versionLabel={isShared ? (vv ? `V${vv.version_number || 1}` : null)
                : chipDeVersion({ vv, file, actual: versionHistory[0]?.version_number || file.version,
                                  etiquetaDeEstado: c => estadoDe(c)?.etiqueta || '' }).texto}
              // La vista previa legible se pide por documento Y VERSIÓN: con una
              // versión fijada tiene que salir la de ESA, no la de la actual.
              versionId={isShared ? null : (viewedVersionInfo ? viewedVersionInfo.id : null)}
              versionInfo={vv && (vv.updated_by || vv.updated)
                ? `Cargado por ${vv.updated_by || '—'}${vv.updated ? ` · ${formatDate(vv.updated)}` : ''}`
                : null} />;
          }

          // 6. CAD / BIM: DWG de Civil 3D, RVT, IFC... El navegador no sabe
          //    dibujarlos, así que el iframe genérico acababa DESCARGANDO el
          //    archivo. Se traducen con Model Derivative y se muestran con el
          //    visor de Autodesk, el mismo que usa ACC por dentro.
          //    En vistas compartidas no: un invitado no debe poder gastar
          //    créditos de traducción.
          // 6.a CAD POR ENLACE: lo YA traducido se ve; lo demas se descarga.
          if (isShared && CAD_EXTENSIONS.some(ext => lowerName.endsWith(ext))) {
            if (!cadCompartido) {
              return <div style={{ padding: 40, textAlign: 'center' }}>
                <div className="adsk-spinner" style={{ margin: '0 auto' }} /></div>;
            }
            if (cadCompartido.listo && cadCompartido.urn) {
              return (
                <Suspense fallback={<div style={{ padding: 40, textAlign: 'center' }}><div className="adsk-spinner" style={{ margin: '0 auto' }} /></div>}>
                  <CadViewer file={file} urnDirecto={cadCompartido.urn} />
                </Suspense>
              );
            }
            return (
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center',
                            justifyContent: 'center', height: '100%', gap: 14, padding: 30,
                            textAlign: 'center', background: '#f1f0e8' }}>
                <svg width="46" height="46" viewBox="0 0 24 24" fill="none" stroke="#72706b"
                  strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
                  <polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/>
                </svg>
                <div style={{ fontSize: 15, fontWeight: 600, color: '#141413' }}>{file.name}</div>
                <div style={{ fontSize: 14, color: '#72706b', maxWidth: 420, lineHeight: 1.6 }}>
                  Este plano CAD todavía no tiene vista previa preparada. Puedes
                  descargar el archivo original y abrirlo en tu AutoCAD, Civil 3D
                  o Revit.
                </div>
                <a href={fileUrl} download={file.name}
                  style={{ padding: '9px 18px', fontSize: 14, fontWeight: 600,
                           background: 'var(--accent, #507294)', color: '#fff',
                           borderRadius: 6, textDecoration: 'none' }}>
                  Descargar el archivo original
                </a>
              </div>
            );
          }

          if (!isShared && CAD_EXTENSIONS.some(ext => lowerName.endsWith(ext))) {
            if (accLinkFor !== accKey) return <div style={{ padding: 40, textAlign: 'center' }}>Consultando vista del plano…</div>;
            if (previewOnly && !accLink) return (
              <div style={{ padding: 40, textAlign: 'center' }}>
                <p>Prueba local: elige una versión ya preparada en ACC con «Probar vista ACC».</p>
                <p>Esta prueba no envía el plano a traducir ni cambia los datos de ALEPHIA Docs.</p>
              </div>
            );
            if (accLinkError) return (
              <div style={{ padding: 40, textAlign: 'center' }}>
                <p>No se pudo comprobar si este plano tiene una vista vinculada: {accLinkError}</p>
                <button type="button" onClick={() => { setAccLinkFor(''); setAccLinkRetry(v => v + 1); }}>Reintentar</button>
                <p>El original sigue disponible mediante «Abrir en {appEscritorio.nombre}».</p>
              </div>
            );
            if (accBridge && !accLink) return (
              <div style={{ padding: 40, textAlign: 'center' }}>
                <p>{accBridge.paused ? 'El puente temporal está pausado en el servidor.'
                  : ['queued', 'uploading', 'preparing'].includes(accBridge.status) ? 'Procesando…'
                  : 'No se pudo completar el puente temporal a ACC.'}</p>
                {accBridge.error && <p role="alert">{accBridge.error}</p>}
                {accBridgeActionError && <p role="alert">{accBridgeActionError}</p>}
                {accBridge.status === 'error' && esEntityAdmin && (
                  <button type="button" onClick={async () => {
                    try {
                      await apiJson(`${API}/api/docs/cad/acc-bridge/retry`, {
                        method: 'POST', retries: 0,
                        body: JSON.stringify({ node_id: accFileId, version_id: accVersionId }),
                      });
                      setAccBridgeActionError(''); setAccLinkRetry(value => value + 1);
                    } catch (cause) { setAccBridgeActionError(cause.message); }
                  }}>Reintentar si no se creó una versión ACC</button>
                )}
                <p>El original permanece disponible para descarga.</p>
              </div>
            );
            return (
              <Suspense fallback={<div style={{ padding: 40, textAlign: 'center' }}><div className="adsk-spinner" style={{ margin: '0 auto' }} /></div>}>
                {/* LA VERSION ELEGIDA (21-sep-2026). Sin ella el visor de planos
                    abria siempre la actual: al elegir la V1 no cambiaba nada. La
                    clave lo vuelve a montar entero al cambiar de version. */}
                <CadViewer key={`${accKey}:${accLink?.version_id || 'sin-acc'}`}
                           file={file} projectPrefix={projectPrefix}
                           urnDirecto={accLink?.viewer_urn || null}
                           versionId={viewedVersionInfo ? viewedVersionInfo.id : null}
                           vistaInicial={vistaPedida} onVista={setVistaCad} irAVistaRef={irAVistaRef}
                           vistaDeApertura={tipoDeLaVista === 'cad' ? aperturaParaElVisor : null}
                           capturarVistaRef={capturarVistaRef}
                           capa={esDwgSustento && sustento.disponible && (sustentoAbierto || dibujandoZona || sustento.vinculos.length > 0)
                             ? ({ viewer, vista }) => (
                               <CapaDeSustentoEnCad viewer={viewer} vista={vista.guid} vinculos={sustento.vinculos}
                                 dibujando={dibujandoZona} discreta={!sustentoAbierto && !dibujandoZona}
                                 borrador={borradorVigente && borradorVigente.vista === vista.guid ? borradorVigente.zona : null}
                                 elegido={vinculoElegido}
                                 onZona={(zona) => { setZonaBorrador({ zona, pagina: 1, nodeId: file.id, vista: vista.guid, vistaNombre: vista.nombre }); setDibujandoZona(false); setSustentoAbierto(true); }}
                                 onElegir={(id) => { setVinculoElegido(id); setSustentoAbierto(true); }} />
                             ) : null} />
              </Suspense>
            );
          }

          // 7. DEFAULT FALLBACK (Iframe genérico)
          return (
            <iframe 
              src={fileUrl} 
              title={file.name} 
              style={{ width: '100%', height: '100%', border: 'none', background: '#fff' }}
            />
          );
        })()}
        {/* DECIDIR SIN SALIR DEL PLANO (C2): solo aparece si quien mira tiene que
            decidir una revisión que incluye este documento. Nunca en un enlace
            compartido. Ver components/DecisionEnLector.jsx. */}
        {!isShared && file?.id && (
          <DecisionEnLector API={API} projectPrefix={projectPrefix} nodeId={file.id} />
        )}
        {/* METRADOS (ESTANDAR_LDA §6): lo que sale de este plano. Sin botón fijo: se abre desde el estuche
            («Ver → Metrados») o al llegar desde la fila de la planilla para vincular. */}
        {!isShared && (esPdf || esDwgSustento) && sustento.disponible && (
          <PanelDeSustento key={intencionVigente ? 'desde-planilla' : 'plano'} vinculos={sustento.vinculos}
            abierto={sustentoAbierto}
            onCerrar={() => { setSustentoAbierto(false); setDibujandoZona(false); setZonaBorrador(null); }}
            desdePlanilla={intencionVigente}
            onVolverAPlanilla={intencionVigente?.planilla
              ? () => abrirEnPestana({ documento: intencionVigente.planilla }, 'lda-planilla', { fila: intencionVigente.item }) : null}
            onAbrirPlanilla={(v) => abrirEnPestana({ documento: v.planilla_node_id }, 'lda-planilla', { fila: v.item })}
            dibujando={dibujandoZona} onDibujar={() => setDibujandoZona(d => !d)}
            borrador={borradorVigente} onDescartar={() => setZonaBorrador(null)}
            elegido={vinculoElegido}
            onElegir={(id) => {
              setVinculoElegido(id);
              // En un DWG, un vínculo de otra presentación lleva a esa presentación.
              const v = sustento.vinculos.find(x => x.id === id);
              if (esDwgSustento && v?.vista && v.vista !== vistaCad?.guid) irAVistaRef.current?.(v.vista);
            }}
            onRetirar={async (v) => {
              // Un vínculo es lo que el cliente revisa: retirarlo se confirma (la zona dibujada se pierde).
              const ok = await confirmAction({
                title: `¿Retirar el sustento de ${v.item}?`,
                message: `Esta zona deja de sustentar ${cantidadLegible(v.cantidad, v.unidad)} de la partida ${v.item}. El plano y la planilla no cambian.`,
                confirmText: 'Retirar', danger: true,
              });
              if (!ok) return;
              const r = await sustento.retirar(v.id);
              if (!r.ok) toast.error(r.error);
            }}
            onGuardar={async (form) => {
              const vvS = viewedVersionInfo || versionHistory[0] || null;
              const r = await sustento.crear({
                node_id: file.id, version_id: vvS?.id || null, pagina: borradorVigente?.pagina || 1,
                // La cantidad viaja como NÚMERO ya interpretado (miles/decimales resueltos aquí, con la misma
                // regla que la planilla); un texto que no es número se manda tal cual para que el servidor lo rechace.
                zona: borradorVigente?.zona, item: form.item.trim(), unidad: form.unidad.trim(), nota: form.nota,
                cantidad: String(form.cantidad).trim() === '' ? '' : (numeroDe(form.cantidad) ?? form.cantidad),
                // El vínculo recuerda de qué planilla vino: el plano ofrecerá «Planilla ›». Aunque se cambie el
                // ítem en el formulario: la planilla es la misma (sustentar también la partida de al lado).
                planilla_node_id: intencionVigente ? intencionVigente.planilla : null,
                // En un DWG: la vista donde se marcó (la zona va en coordenadas del dibujo).
                vista: borradorVigente?.vista || null, vista_nombre: borradorVigente?.vistaNombre || null,
              });
              if (r.ok) setZonaBorrador(null);
              return r;
            }} />
        )}
        {compararAbierto && puedeComparar && (
          <Suspense fallback={null}>
            <PdfCompareView fileName={file.name} nodeId={file.id} versiones={versionHistory}
              versionA={compararEnNube?.versionA || (enVersionAnterior ? vvActual : versionHistory[1])}
              versionB={versionHistory[0]} enfoque={compararEnNube?.enfoque || null}
              projectPrefix={projectPrefix} onClose={() => { setCompararAbierto(false); setCompararEnNube(null); }} />
          </Suspense>
        )}
      </div>
    </div>
  );
}
