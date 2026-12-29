/** LAS MARCAS QUE NO LLEGARON AL SERVIDOR, a la vista (docs/archivos/39): el aviso de la hoja y el menú de una de ellas. */
import { useRef } from 'react';
import { createPortal } from 'react-dom';
import { useRanuraDelLector } from '../utils/contextoDelLector';
import useCapa from '../../../design/ui/useCapa.js';
import './MarcasSinGuardar.css';

const parar = (e) => e.stopPropagation();
const AISLADO = { onMouseDown: parar, onPointerDown: parar, onDoubleClick: parar };

/** «2 marcas sin guardar…», junto a la barra de abajo. No sale mientras una marca viaja con normalidad. */
export function AvisoSinGuardar({ pendientes, onReintentar, onVer }) {
  const ranura = useRanuraDelLector();
  const malas = pendientes.filter(p => p.fallo);
  if (!malas.length || !ranura) return null;
  const rechazada = malas.find(p => p.motivo);
  const n = malas.length;
  return createPortal(
    <div className="sin-guardar" role="status" {...AISLADO}>
      <span><b>{n === 1 ? '1 marca sin guardar.' : `${n} marcas sin guardar.`}</b>{' '}
        {rechazada ? rechazada.motivo : `No hubo conexión con el servidor. ${n === 1 ? 'Está en este equipo y se enviará sola.' : 'Están en este equipo y se enviarán solas.'}`}</span>
      {rechazada && <button type="button" onClick={() => onVer(rechazada)}>Ver</button>}
      <button type="button" onClick={onReintentar}>Reintentar</button>
    </div>, ranura);
}

/** El menú de una marca sin guardar: aún no se puede comentar, publicar ni citar; solo reintentar o suprimir. */
export function BarraSinGuardar({ motivo, posicion, onReintentar, onSuprimir, onCerrar }) {
  const raiz = useRef(null);
  const propios = (t) => !!raiz.current?.contains(t);
  useCapa(true, { nivel: 2, escapeDesdeCampos: true, contiene: propios, propios, cerrar: () => onCerrar?.() });
  return (
    <div ref={raiz} className="bdm" style={posicion} role="toolbar" aria-label="Marca sin guardar" {...AISLADO}>
      <div className="bdm-barra sin-guardar__menu">
        <span className="bdm-info" title={motivo || undefined}>Sin guardar</span>
        <button type="button" onClick={onReintentar}>Reintentar</button>
        <button type="button" onClick={onSuprimir}>Suprimir</button>
      </div>
    </div>
  );
}
