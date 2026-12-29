/**
 * ENVIAR LAS MARCAS Y NO PERDER NINGUNA (docs/archivos/39). `enviar(marca, cuerpo)` la apunta en este equipo, la manda y
 * devuelve { id } | { luego } | { motivo }. Las que quedan se reintentan solas: al volver la red, al abrir un plano y cada
 * poco mientras haya. Antes de reenviar se mira si ya había llegado.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { apiFetch } from '../utils/apiFetch';
import { apuntarPendiente, cambiarPendiente, esClaveDePendientes, leToca, pendiente, pendientesDe, seReintenta, tacharPendiente,
  yaEsta } from '../utils/marcasPendientes';

const ESPERAS = [5000, 15000, 30000, 60000];
const PLAZO = 30000;
const NADA = [];

async function mandar(API, p) {
  try {
    const r = await apiFetch(`${API}/api/pdf/markups`, { method: 'POST', body: JSON.stringify(p.cuerpo), timeoutMs: PLAZO });
    const d = await r.json().catch(() => ({}));
    if (r.ok && d.success) return { id: d.id, puede_unirse_a: d.puede_unirse_a };
    return seReintenta(r.status) ? { luego: true } : { motivo: d.error || 'El servidor no la aceptó.' };
  } catch { return { luego: true }; }
}

async function buscarla(API, p) {
  const v = p.cuerpo.version_id ? `&version_id=${encodeURIComponent(p.cuerpo.version_id)}` : '';
  try {
    const r = await apiFetch(`${API}/api/pdf/markups?node_id=${p.cuerpo.node_id}${v}`, { retries: 0, timeoutMs: PLAZO });
    if (!r.ok) return seReintenta(r.status) ? null : { hay: null };     // sin permiso o sin documento: que lo diga al enviarla
    const d = await r.json();
    return d.success ? { hay: yaEsta(d.markups, p) } : null;
  } catch { return null; }
}

// Dos pestañas no reenvían a la vez la misma.
const deUnaEnUna = (hacer) => (navigator.locks ? navigator.locks.request('alephia-marcas', { ifAvailable: true }, (c) => (c ? hacer() : null)) : hacer());

export default function useMarcasSinGuardar({ API, quien, cuenta, nodeId, versionId, activo, alGuardarse }) {
  const [lista, setLista] = useState(() => (activo ? pendientesDe(quien, cuenta) : NADA));
  const persona = `${cuenta ?? ''}·${quien}`;
  const [deQuien, setDeQuien] = useState(persona);
  if (activo && deQuien !== persona) { setDeQuien(persona); setLista(pendientesDe(quien, cuenta)); }
  const ver = useCallback(() => setLista(pendientesDe(quien, cuenta)), [quien, cuenta]);
  const avisar = useRef(alGuardarse);
  useEffect(() => { avisar.current = alGuardarse; });

  const resolver = useCallback((id, r) => {
    const p = pendiente(id);
    if (!p) return r;
    if (r.id || (p.cancelada && !r.luego)) tacharPendiente(id);
    else cambiarPendiente(id, { enviando: null, fallo: true, motivo: r.motivo || null });
    if (r.id) avisar.current?.(p, r);
    ver();
    return r;
  }, [ver]);

  const enviar = useCallback(async (marca, cuerpo) => {
    apuntarPendiente({ id: marca.id, quien, cuenta, marca, cuerpo, enviando: Date.now() });
    ver();
    return resolver(marca.id, await mandar(API, { cuerpo }));
  }, [API, quien, cuenta, ver, resolver]);

  const reintentar = useCallback((aMano = false) => deUnaEnUna(async () => {
    for (const { id } of pendientesDe(quien, cuenta)) {
      const p = pendiente(id);
      if (!p || !leToca(p, Date.now(), aMano)) continue;
      cambiarPendiente(id, { enviando: Date.now() });
      const ya = await buscarla(API, p);
      const r = !ya ? { luego: true } : ya.hay ? { id: ya.hay.id } : pendiente(id)?.cancelada ? {} : await mandar(API, p);
      resolver(id, r);
      if (r.luego) break;            // sigue sin haber servidor: las demás, después
    }
    ver();
  }), [API, quien, cuenta, ver, resolver]);

  /** Quitarla: si viaja, o si pudo llegar sin que se supiera, se borrará del servidor. */
  const descartar = useCallback((id) => {
    if (pendiente(id)?.motivo) tacharPendiente(id); else cambiarPendiente(id, { cancelada: true });
    ver();
  }, [ver]);
  /** La que se quitó y sigue apuntada, otra vez a la vista. */
  const recuperar = useCallback((id) => {
    const p = pendiente(id);
    if (p) { cambiarPendiente(id, { cancelada: false }); ver(); }
    return !!p;
  }, [ver]);

  const quedan = activo && lista.some(p => !p.motivo);
  useEffect(() => {
    if (!quedan) return undefined;
    let n = 0, reloj = null;
    const otra = () => { reloj = setTimeout(async () => { await reintentar(); n += 1; otra(); }, ESPERAS[Math.min(n, ESPERAS.length - 1)]); };
    otra();
    const alVolver = () => { n = 0; reintentar(); };
    window.addEventListener('online', alVolver);
    return () => { clearTimeout(reloj); window.removeEventListener('online', alVolver); };
  }, [quedan, reintentar]);

  useEffect(() => {
    if (!activo) return undefined;
    const alCambiar = (e) => { if (esClaveDePendientes(e.key)) ver(); };
    window.addEventListener('storage', alCambiar);
    return () => window.removeEventListener('storage', alCambiar);
  }, [activo, ver]);

  const deAqui = useMemo(() => (activo ? lista.filter(p => !p.cancelada && String(p.cuerpo.node_id) === String(nodeId)
    && String(p.cuerpo.version_id || '') === String(versionId || '')) : NADA), [activo, lista, nodeId, versionId]);
  return { deAqui, enviar, reintentar, descartar, recuperar };
}
