/**
 * LA ESCALA, AL MEDIR (docs/archivos/36): los recuadros de cada dibujo con la suya, y la barra que dice con cual se mide.
 */
import { textoDeEscala, rotuloDeVentana, escalasDistintas, rotuloAMano } from '../utils/escalasDelPlano';

const AZUL = '#507294';
const S = {
  barra: { maxWidth: 620, minWidth: 0,
    display: 'flex', alignItems: 'center', gap: 8, padding: '6px 10px', border: '1px solid #cfcabb', borderRadius: 4, fontSize: 13 },
  boton: { padding: '2px 8px', border: '1px solid #cfcabb', borderRadius: 3, background: '#fff', color: '#141413', fontSize: 13, cursor: 'pointer', whiteSpace: 'nowrap', flexShrink: 0 },
  lista: { width: 'auto', appearance: 'auto', padding: '2px 4px', border: '1px solid #cfcabb', borderRadius: 3, background: '#fff', color: '#141413', fontSize: 13 },
};

/** Los dibujos de la hoja, cada uno con su recuadro y su escala. Solo se miran: no reciben el raton. */
export function RecuadrosDeEscala({ ventanas, activa, aPantalla }) {
  const vistas = ventanas.filter(v => v.porPunto);
  return (
    <g aria-hidden="true" style={{ pointerEvents: 'none' }}>
      {(vistas.length > 40 ? vistas.filter(v => v === activa) : vistas).map((v, i) => {
        const [a, b] = [aPantalla([v.caja[0], v.caja[1]]), aPantalla([v.caja[2], v.caja[3]])];
        const x = Math.min(a[0], b[0]), y = Math.min(a[1], b[1]), w = Math.abs(a[0] - b[0]), h = Math.abs(a[1] - b[1]);
        if (w < 24 || h < 16) return null;
        const es = v === activa;
        return (
          <g key={i}>
            <rect x={x} y={y} width={w} height={h} fill="none" stroke={AZUL} strokeWidth={es ? 2 : 1} strokeDasharray={es ? undefined : '5 4'} opacity={es ? 1 : 0.7} />
            <text x={x + 5} y={y + 15} fontSize="12" fontWeight={es ? 700 : 500} fill={AZUL} stroke="#fff" strokeWidth="3" paintOrder="stroke">{textoDeEscala(v.razon)}</text>
          </g>
        );
      })}
    </g>
  );
}

const AVISOS = {
  fuera: 'Ahí no hay un dibujo con escala. Mide dentro de un recuadro.',
  cruza: 'La medida no puede pasar a otro dibujo: tiene otra escala.',
};

/**
 * `modo`: 'leyendo' · 'plano' (cada dibujo con la suya) · 'falta' (hay que fijarla a mano) · 'mano' (fijada).
 * `aMano`: la fijada a mano, ya escrita, o ''. `manual`: el resto de lo que se sabe de ella (`rotuloAMano`).
 */
export function BarraDeEscala({ modo, ventanas, activa, aviso, alturas, onAlturas, aMano, manual = {}, conPlano, puedeCancelar, onCompartida, onAMano, onDelPlano, onCambiar, onCancelar, ...resto }) {
  const mano = rotuloAMano({ aMano, ...manual });
  const alerta = modo === 'falta' || !!aviso || (modo === 'mano' && !!mano.aviso);
  const distintas = modo === 'plano' ? escalasDistintas(ventanas) : [];
  return (
    <div {...resto} role="status" style={{ ...S.barra, background: alerta ? '#f6efe2' : '#faf9f5', color: alerta ? '#734500' : '#141413' }}>
      {modo === 'leyendo' && <span>Leyendo la escala del plano…</span>}
      {modo === 'falta' && <span>Primero la escala: marca dos puntos de una cota del dibujo que vas a medir.</span>}
      {modo === 'mano' && <span>Escala <b>{mano.titulo}</b>, {mano.detalle}.{mano.aviso && ` ${mano.aviso}`}</span>}
      {modo === 'plano' && (
        <span>
          {aviso ? AVISOS[aviso]
            : activa?.porPunto ? <>Escala <b>{rotuloDeVentana(activa)}</b>, la trae el plano. Compruébala con una cota.</>
              : distintas.length === 1 ? `El plano trae su escala: ${textoDeEscala(distintas[0])}. Mide dentro del recuadro.`
                : `El plano trae ${distintas.length} escalas: ${distintas.slice(0, 4).map(textoDeEscala).join(' · ')}${distintas.length > 4 ? '…' : ''}. Mide dentro de cada recuadro.`}
        </span>
      )}
      {modo === 'plano' && !aviso && activa?.porPunto && (
        <label style={{ display: 'flex', alignItems: 'center', gap: 4, whiteSpace: 'nowrap' }} title="En un perfil, cuántas veces está ampliada la vertical: H 1:500 y V 1:50 es ×10">
          Alturas
          <select value={alturas} onChange={e => onAlturas(Number(e.target.value))} style={S.lista}>
            <option value={1}>iguales</option>
            {[2, 4, 5, 10, 20].map(n => <option key={n} value={n}>×{n}</option>)}
          </select>
        </label>
      )}
      {(modo === 'plano' || modo === 'leyendo') && <button type="button" onClick={onAMano} style={S.boton}>{aMano ? `Usar la fijada a mano (${aMano})` : 'Fijar a mano'}</button>}
      {modo === 'mano' && <button type="button" onClick={onCambiar} style={S.boton}>Cambiar</button>}
      {modo === 'mano' && onCompartida && <button type="button" onClick={onCompartida} style={S.boton}>Usar la de la obra</button>}
      {(modo === 'mano' || modo === 'falta') && conPlano && <button type="button" onClick={onDelPlano} style={S.boton}>Usar la del plano</button>}
      {modo === 'falta' && puedeCancelar && <button type="button" onClick={onCancelar} style={S.boton}>Cancelar</button>}
    </div>
  );
}
