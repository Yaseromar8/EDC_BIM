import { useEffect, useState } from 'react';
import { apiFetch } from '../utils/apiFetch';

// EL NOMBRE DE QUIEN SUBIÓ LA VERSIÓN, no su correo (29-dic-2026). El documento guarda el correo; los nombres son los de los
// miembros de la obra. Quien ya no está, o sin nombre puesto: se queda el correo.
const directorios = new Map();

/** El nombre registrado de ese correo en la obra, si la lista ya se ha pedido. */
export const nombreDePersona = (obra, quien) => directorios.get(obra)?.get((quien || '').trim().toLowerCase()) || null;

export function useNombreDePersona(API, obra, quien) {
  const [, setVersion] = useState(0);
  const correo = /@/.test(quien || '') ? quien.trim().toLowerCase() : null;
  useEffect(() => {
    if (!correo || !obra || directorios.has(obra)) return undefined;
    let vivo = true;
    apiFetch(`${API}/api/projects/${encodeURIComponent(obra)}/miembros`)
      .then(r => (r.ok ? r.json() : null))
      .then(d => {
        if (!d?.miembros) return;
        directorios.set(obra, new Map(d.miembros.filter(m => m.email && m.name?.trim()).map(m => [m.email.trim().toLowerCase(), m.name.trim()])));
        if (vivo) setVersion(v => v + 1);
      })
      .catch(() => { /* sin la lista: el correo */ });
    return () => { vivo = false; };
  }, [API, obra, correo]);
  return correo ? nombreDePersona(obra, correo) : null;
}
