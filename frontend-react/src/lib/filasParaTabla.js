// LAS FILAS DE LA TABLA DE INVENTARIO, SIN COPIARLAS (29-nov-2026, docs/rendimiento/16).
//
// La tabla (InventoryDataGrid) recibía el inventario global y clonaba cada fila (`{ ...row }`). Medido con el hospital
// completo (doc 14, 300.000 piezas): +895 MB, casi la mitad de la memoria del inventario. La tabla no escribe sobre sus
// filas: al editar crea filas nuevas, en su lista y en la global (`updateInventoryRows` en lib/inventoryIdentity.js),
// así que puede mostrar las mismas filas que el resto del visor.
//
// Lo que hacía la copia, se conserva exacto:
//   - la fila sin `Name` pero con `name` recibe `Name` (esa fila, y solo esa, se copia: la global no se toca);
//   - las columnas: todas las claves que no son metadatos internos, en orden de primera aparición.
// Cada clave distinta se mira una vez (las filas comparten casi todas: 300.000 × 384 claves para ~400 distintas).

/** `{ filas, propiedades }`: las filas para la tabla (las mismas, salvo las que necesitan `Name`) y sus columnas. */
export function filasParaTabla(inventario, clavesInternas, iniciales = ['Name', 'Material', 'Status', 'Vaciado_Nro']) {
    const propiedades = new Set(iniciales);
    const vistas = new Set();
    const filas = (inventario || []).map(row => {
        for (const k of Object.keys(row)) {
            if (vistas.has(k)) continue;
            vistas.add(k);
            if (!clavesInternas.has(k)) propiedades.add(k);
        }
        return !row.Name && row.name ? { ...row, Name: row.name } : row;
    });
    return { filas, propiedades };
}
