/**
 * LO QUE VA ENCIMA DE UNA PAGINA QUE NO ES LA ACTUAL, en la lectura seguida (24-dic-2026, docs/archivos/33): sus marcas,
 * sus pines y lo que haya encontrado la busqueda. Solo para mirar; se tocan en la actual. Sin esto aparecian de golpe
 * al pasar la pagina a ser la actual, cuando ya se llevaba un rato viendola.
 */
import React, { useEffect, useState } from 'react';
import PdfToolsOverlay from './PdfToolsOverlay';
import { Resaltados } from './ResaltadosDeBusqueda';

const nada = () => {};

export default function CapaDeVecina({ pdf, pagina, rotacion, escala, datos, resaltesDe, userName, versionDeLasMarcas, versionVigente }) {
  const [vpInfo, setVpInfo] = useState(null);
  const marcada = !!datos && (datos.markups.some(m => m.page === pagina) || datos.obsPlano.some(o => o.pin?.pagina === pagina));
  const hace = !!pdf && (marcada || !!resaltesDe);
  useEffect(() => {
    if (!hace) return undefined;
    let vivo = true;
    pdf.getPage(pagina).then((page) => {
      if (!vivo) return;
      const vp = page.getViewport({ scale: escala, rotation: ((page.rotate || 0) + rotacion) % 360 });
      setVpInfo({ vp, w: vp.width, h: vp.height });
    }).catch(nada);     // se cerro el documento
    return () => { vivo = false; };
  }, [hace, pdf, pagina, escala, rotacion]);
  if (!hace || !vpInfo) return null;
  return (
    <>
      {resaltesDe && <Resaltados lista={resaltesDe(pagina, vpInfo)} />}
      {marcada && (
        <PdfToolsOverlay vpInfo={vpInfo} page={pagina} nodeId={null} datos={datos} tool="pan" setTool={nada} userName={userName}
          versionDeLasMarcas={versionDeLasMarcas} versionVigente={versionVigente} />
      )}
    </>
  );
}
