// PERSPECTIVA, COMO ACC (1-dic-2026, docs/visor/82).
//
// Los NWC del hospital traen guardada una cámara ORTOGRÁFICA (los 4: PL, ST, ME, AR) y el visor la respetaba
// (preferencia «Proyección: predeterminada»). En ortográfica no hay distancia: la rueda solo amplía la imagen, la
// cámara se queda lejos y al girar describe un círculo grande, así que la columna que hay en medio se cruza delante y
// nunca se «llega» a la tubería. ACC abre el mismo hospital en perspectiva, lente de 45° (medido).
//
// Aquí:
//   - «Predeterminada» pasa a «Perspectiva» (la preferencia `viewType` = 2): Configuración dice lo que se ve.
//   - Cuando la cámara se queda quieta en ortográfica y la proyección es «Perspectiva» (al abrir, con el botón de
//     inicio, que restaura la cámara del modelo tal cual aunque la preferencia diga otra cosa —medido—, o al añadir
//     un modelo), vuelve a perspectiva con 45°, conservando el encuadre.
//   - Si el usuario elige «Ortográfica» en Configuración (`viewType` = 1), no se toca nada.

export const LENTE_ACC = 45;
const PREDETERMINADA = 0, ORTOGRAFICA = 1, PERSPECTIVA = 2;
const QUIETA_MS = 200;

const leerVista = viewer => { try { return Number(viewer.prefs?.get?.('viewType') ?? PREDETERMINADA); } catch { return PREDETERMINADA; } };

/** ¿Hay que pasar a perspectiva? Solo si la cámara es ortográfica y nadie eligió «Ortográfica». */
export function tocaPerspectiva(camara, viewType) {
  return !!camara && camara.isPerspective === false && Number(viewType) !== ORTOGRAFICA;
}

/**
 * @param {object} viewer  GuiViewer3D
 * @param {object} [opts]
 * @param {(fn: () => void, ms: number) => any} [opts.esperar=setTimeout]  (pruebas)
 * @returns {() => void} limpieza
 */
export function installPerspectivaComoACC(viewer, { esperar = setTimeout, cancelar = clearTimeout } = {}) {
  const AV = globalThis.Autodesk?.Viewing;
  const eventos = [AV?.CAMERA_CHANGE_EVENT, AV?.MODEL_ADDED_EVENT, AV?.GEOMETRY_LOADED_EVENT].filter(Boolean);
  if (!viewer?.addEventListener || !eventos.length) return () => {};
  try { if (leerVista(viewer) === PREDETERMINADA) viewer.prefs?.set?.('viewType', PERSPECTIVA); } catch { /* sin preferencias */ }

  let reloj = null;
  const revisar = () => {
    reloj = null;
    if (!viewer.model) return;   // sin modelo, la cámara aún no es la suya
    const nav = viewer.navigation || viewer.getNavigation?.();
    if (!nav?.getCamera || !tocaPerspectiva(nav.getCamera(), leerVista(viewer))) return;
    try {
      nav.toPerspective();
      nav.setVerticalFov(LENTE_ACC, true);   // true: mueve la cámara para conservar el encuadre
    } catch (e) { console.warn('[Visor] No se pudo pasar a perspectiva:', e); }
  };
  // Se espera a que la cámara se quede quieta: cambiarla en medio de una transición (el vuelo del botón de inicio)
  // la rompería.
  const alCambiar = () => { if (reloj !== null) cancelar(reloj); reloj = esperar(revisar, QUIETA_MS); };
  for (const e of eventos) viewer.addEventListener(e, alCambiar);
  return () => {
    for (const e of eventos) viewer.removeEventListener(e, alCambiar);
    if (reloj !== null) cancelar(reloj);
  };
}
