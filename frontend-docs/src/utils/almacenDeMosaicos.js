// LAS LAMINAS DE AL LADO, YA EN LA MANO.
//
// Con mosaico, una lamina se ve en cuanto estan sus teselas. Medido el 29-dic-2026 en el navegador del propietario, contra
// produccion: de los 0,8-1,1 s que tarda la siguiente, 0,5 s son la ida y vuelta del manifiesto y el resto, bajar nueve
// imagenes. Nada de eso depende del clic: mientras se mira una lamina, se trae lo de las dos pegadas (~230 KB cada una).
//
// SOLO LAS PEGADAS, Y SOLO DESDE EL LECTOR. Pedir el manifiesto deja constancia de que se entrego el acceso
// (backend/registro_de_descargas.py). Las vecinas ya la dejaban, porque su URL se firma de antemano; adelantar tambien al
// pasar el raton por la lista de una carpeta llenaria el registro de planos que nadie abrio.
//
// Sin red ni React: quien crea la fuente y quien baja la imagen se pasan por parametro (pruebas/almacenDeMosaicos.prueba.mjs).

export const VIDA_MS = 10 * 60 * 1000;   // menos que la URL firmada del PDF (utils/urlFirmada.js)
export const TOPE = 12;

export function crearAlmacen({ crear, cargarImagen, ahora = Date.now, vidaMs = VIDA_MS, tope = TOPE }) {
  const guardadas = new Map();   // clave -> { fuente, caduca }
  const claveDe = (nodeId, versionId) => `${nodeId || ''}:${versionId || ''}`;

  function enMano(nodeId, versionId) {
    const clave = claveDe(nodeId, versionId);
    const g = guardadas.get(clave);
    if (!g) return null;
    if (ahora() < g.caduca && g.fuente.sana()) return g.fuente;
    guardadas.delete(clave);
    return null;
  }

  return {
    /** La fuente de esa lamina: la adelantada si la hay y sigue sirviendo; si no, una nueva. */
    dar: (nodeId, versionId) => enMano(nodeId, versionId) || crear(nodeId, versionId),

    /** Trae el manifiesto y la hoja entera (nivel 0). Devuelve cuantas imagenes pidio. */
    async adelantar(nodeId, versionId = null) {
      if ((!nodeId && !versionId) || enMano(nodeId, versionId)) return 0;
      const fuente = crear(nodeId, versionId);
      while (guardadas.size >= tope) guardadas.delete(guardadas.keys().next().value);
      guardadas.set(claveDe(nodeId, versionId), { fuente, caduca: ahora() + vidaMs });
      // Una sola pregunta: si aun se esta preparando, no se insiste por una lamina que quiza no se abra.
      let preguntas = 0;
      const man = await fuente.manifiesto(() => { preguntas += 1; return preguntas <= 1; });
      if (!man || !man.niveles || !man.niveles.length) {
        guardadas.delete(claveDe(nodeId, versionId));
        return 0;
      }
      let pedidas = 0;
      const { columnas = 0, filas = 0 } = man.niveles[0];
      for (let y = 0; y < filas; y += 1) {
        for (let x = 0; x < columnas; x += 1) {
          const url = fuente.url(0, x, y);
          if (url) { cargarImagen(url); pedidas += 1; }
        }
      }
      return pedidas;
    },
  };
}
