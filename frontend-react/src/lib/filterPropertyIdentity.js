// Shared identity rule for Filters and the V2 preflight. The schema/dataset,
// never the visible panel alone, decides whether a legacy alias is ambiguous.
export const propertyName = id => String(id).split('::')[1] || String(id);

export function knownPropertyNames(rows = [], schema = []) {
    const owners = new Map();
    const add = id => {
        if (typeof id !== 'string' || !id.includes('::')) return;
        const name = propertyName(id);
        if (!owners.has(name)) owners.set(name, new Set());
        owners.get(name).add(id);
    };
    for (const item of schema || []) add(typeof item === 'string' ? item : item?.id);
    // CADA CLAVE DISTINTA, UNA VEZ (29-nov-2026, docs/rendimiento/12, F1.3). Las filas comparten casi todas sus
    // claves: con el PL de Sechura eran 52.000 × 384 = 20 millones de llamadas a `add` para ~400 claves distintas,
    // ~3,9 s con la pantalla congelada al abrir Filtros. `add` repetido no cambiaba nada (Map y Set no duplican), así
    // que el resultado es el mismo, en el mismo orden de primera aparición.
    const vistas = new Set();
    for (const row of rows || []) {
        for (const key of Object.keys(row || {})) {
            if (vistas.has(key)) continue;
            vistas.add(key);
            add(key);
        }
    }
    return owners;
}

export function legacyAliasAllowed(propId, owners) {
    const ids = owners.get(propertyName(propId));
    return !ids || (ids.size === 1 && ids.has(propId));
}

export function readFilterProperty(row, propId, owners) {
    if (Object.hasOwn(row, propId)) return row[propId];
    const name = propertyName(propId);
    return legacyAliasAllowed(propId, owners) && Object.hasOwn(row, name) ? row[name] : undefined;
}
