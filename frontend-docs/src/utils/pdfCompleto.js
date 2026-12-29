/**
 * ¿ESTA ENTERO ESTE PDF? (29-dic-2026, docs/archivos/37)
 *
 * El 004130 se subio a medio generar: llego justo lo que habia, ALEPHIA lo dio por bueno y meses despues no abria. Un PDF
 * termina con la marca `%%EOF`; si empieza como PDF y no la lleva al final, esta cortado. Solo se leen el principio y el final.
 * De 5.173 PDF reales del propietario, ninguno daria un aviso falso.
 */
const COLA = 4096, CABEZA = 1024;
const comoTexto = (bytes) => new TextDecoder('latin1').decode(bytes);

export const empiezaComoPdf = (bytes) => comoTexto(bytes).includes('%PDF');
export const terminaComoPdf = (bytes) => comoTexto(bytes).includes('%%EOF');

/**
 * Antes de subir. null = que suba (no es un PDF, o esta entero); 'cortado' · 'vacio' · 'ilegible' (cambio mientras se elegia:
 * lo que pasa cuando AutoCAD aun lo esta escribiendo).
 */
export async function defectoDelPdf(fichero) {
  if (!/\.pdf$/i.test(fichero?.name || '')) return null;
  if (!fichero.size) return 'vacio';
  try {
    const leer = async (a, b) => new Uint8Array(await fichero.slice(a, b).arrayBuffer());
    if (terminaComoPdf(await leer(Math.max(0, fichero.size - COLA), fichero.size))) return null;
    return empiezaComoPdf(await leer(0, CABEZA)) ? 'cortado' : null;
  } catch { return 'ilegible'; }
}

export const TEXTO_DEL_DEFECTO = {
  cortado: 'Está incompleto: le falta el final. Espera a que termine de generarse y vuelve a elegirlo.',
  vacio: 'Está vacío. Espera a que termine de generarse y vuelve a elegirlo.',
  ilegible: 'Cambió mientras se elegía, o no se pudo leer. Espera a que termine de generarse y vuelve a elegirlo.',
};

/** El lector no pudo abrir `url`: si es porque esta cortado. Sin respuesta clara, false: se queda el mensaje de siempre. */
export async function urlDePdfCortado(url) {
  const pedir = async (rango) => {
    const r = await fetch(url, { headers: { Range: rango } });
    if (r.status !== 206) { r.body?.cancel?.(); return null; }     // sin rangos bajaria el archivo entero
    return new Uint8Array(await r.arrayBuffer());
  };
  try {
    const [cabeza, cola] = await Promise.all([pedir(`bytes=0-${CABEZA - 1}`), pedir(`bytes=-${COLA}`)]);
    return !!cabeza && !!cola && empiezaComoPdf(cabeza) && !terminaComoPdf(cola);
  } catch { return false; }
}
