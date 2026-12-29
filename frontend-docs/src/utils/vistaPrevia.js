// Lo que se enseña al abrir un documento por su VERSIÓN, sin mezclarlo con su nombre.
//
// El visor rápido decide cómo pintar un fichero por la EXTENSIÓN de su nombre.
// `useDocPreview` le pegaba la versión al nombre --«DOC-OK3.pdf · v1»-- y el
// nombre dejaba de acabar en `.pdf`: el visor contestaba «Sin vista previa para
// este formato» a un PDF válido. El nombre se entrega intacto y la versión viaja
// aparte, en `versionLabel`, que es como el visor ya la recibe desde el panel de
// versiones. La versión pedida y la URL firmada no cambian.

export function etiquetaDeVersion(it) {
  if (!it || !it.version_id) return 'versión actual';
  return `v${it.version_number || it.version || '?'}`;
}

// LAS MARCAS SON DE LA VERSIÓN QUE SE MIRA (docs/archivos/41). Lo dice quien firma la URL (`d.version`, `d.vigente`); si es un
// servidor anterior, la que se pidió. Sin esto, lo dibujado sobre la V1 se guardaba en la vigente.
export function versionesAbiertas(it, d) {
  const pedida = it && it.version_id ? { id: it.version_id, version_number: it.version_number ?? it.version ?? null } : null;
  return { version: (d && d.version) || pedida, vigente: (d && d.vigente) || null };
}

export function previsualizacion(it, url, d = null) {
  const abiertas = versionesAbiertas(it, d);
  return {
    name: (it && it.name) || '',
    versionLabel: etiquetaDeVersion(it && it.version_id && !it.version_number && !it.version
      ? { ...it, version_number: abiertas.version?.version_number } : it),
    ...abiertas,
    url,
    nodeId: it ? it.node_id : undefined,
    // La imagen de espera y los mosaicos se piden POR VERSION: sin esto, al abrir una version anterior el lector
    // enseñaba los de la vigente hasta que llegaba el PDF.
    versionId: (it && it.version_id) || null,
  };
}

const IMAGENES = ['.jpg', '.jpeg', '.png', '.gif', '.webp', '.svg'];
const VIDEOS = ['.mp4', '.webm', '.ogg'];

export function tipoDeVista(nombre) {
  const n = String(nombre || '').toLowerCase();
  if (n.endsWith('.pdf')) return 'pdf';
  if (IMAGENES.some(e => n.endsWith(e))) return 'imagen';
  if (VIDEOS.some(e => n.endsWith(e))) return 'video';
  return null;
}
