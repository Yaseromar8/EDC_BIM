/**
 * LAS ESCALAS QUE TRAE LA HOJA, al medir (29-dic-2026, docs/archivos/36). `leer(pagina)` las saca del PDF; es null mientras
 * no esta abierto, y otra funcion al cambiar de documento. Devuelve null mientras se leen y [] si la hoja no trae.
 */
import { useEffect, useState } from 'react';

export default function useEscalasDelPlano(leer, pagina, midiendo) {
  const [leido, setLeido] = useState(null);           // { leer, pagina, ventanas }
  const alDia = !!leido && leido.leer === leer && leido.pagina === pagina;
  useEffect(() => {
    if (!midiendo || !leer || alDia) return undefined;
    let vivo = true;
    leer(pagina).catch(() => []).then(ventanas => { if (vivo) setLeido({ leer, pagina, ventanas }); });
    return () => { vivo = false; };
  }, [leer, pagina, midiendo, alDia]);
  return alDia ? leido.ventanas : null;
}
