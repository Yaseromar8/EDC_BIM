// MODELOS CON EL INVENTARIO EN PREPARACIÓN (29-nov-2026, docs/rendimiento/13, Fase C).
// Desde la Fase C el servidor sirve el inventario de los modelos listos aunque otro del frente no lo esté, y dice
// cuáles faltan en `/api/inventory/version` (`pendientes`). Antes ese frente entero quedaba sin inventario (409).

/** Los nombres pendientes de la respuesta de versión; [] si no hay o si la respuesta no los trae. */
export function pendientesDeVersion(version) {
  const lista = version && Array.isArray(version.pendientes) ? version.pendientes : [];
  return lista.filter(n => typeof n === 'string' && n.trim()).map(n => n.trim());
}

/** El aviso en lenguaje claro, o null si no falta nada. Como mucho tres nombres: con quince, una frase legible. */
export function textoDePendientes(pendientes) {
  if (!Array.isArray(pendientes) || !pendientes.length) return null;
  const vistos = pendientes.slice(0, 3).join(', ');
  const resto = pendientes.length > 3 ? ` y ${pendientes.length - 3} más` : '';
  const verbo = pendientes.length === 1 ? 'sigue' : 'siguen';
  return `El inventario de ${vistos}${resto} ${verbo} en preparación. El resto del frente ya está disponible; recarga cuando termine.`;
}
