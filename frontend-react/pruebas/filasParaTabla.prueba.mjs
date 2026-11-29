// Banco de lib/filasParaTabla.js (docs/rendimiento/16): la tabla de inventario sin copiar las filas.
//   node frontend-react/pruebas/filasParaTabla.prueba.mjs
// Juez: el algoritmo ANTERIOR de InventoryDataGrid.jsx (origin/main, copiado abajo tal cual) sobre las mismas filas.
import { filasParaTabla } from '../src/lib/filasParaTabla.js';
import { crearNormalizador } from '../src/lib/inventoryNormalizers.js';
import { INVENTORY_INTERNAL_KEYS, updateInventoryRows } from '../src/lib/inventoryIdentity.js';

let ok = 0, mal = 0;
const caso = (nombre, cond) => { if (cond) ok++; else { mal++; console.error('FALLA:', nombre); } };

// ── El de antes, literal (InventoryDataGrid.jsx en origin/main) ─────────────────────────────────────────────────────
function anterior(inventario) {
    const allProps = new Set(['Name', 'Material', 'Status', 'Vaciado_Nro']);
    const mappedData = inventario.map(row => {
        const newRow = { ...row };
        if (!newRow.Name && newRow.name) newRow.Name = newRow.name;
        Object.keys(newRow).forEach(k => {
            if (!INVENTORY_INTERNAL_KEYS.has(k)) {
                allProps.add(k);
            }
        });
        return newRow;
    });
    return { mappedData, allProps };
}

// ── Filas reales del normalizador: dos modelos con propiedades distintas y homónimos ────────────────────────────────
const LA = 'urn:adsk.wipprod:dm.lineage:AAAA', LB = 'urn:adsk.wipprod:dm.lineage:BBBB';
const norm = crearNormalizador(c => c);
for (let i = 0; i < 300; i++) {
    const b = i % 3 === 0;
    norm.fila({ scope_id: 'F', source_lineage: b ? LB : LA, source_urn: 'V', model_urn: 'V', external_id: 'e' + i, name: 'N' + i,
        properties: b ? { Tubería: { Estado: 'Nuevo', Diámetro: `${i}"` }, Elemento: { Categoría: 'Tuberías' } }
                      : { Elemento: { Categoría: 'Muros', Estado: i % 2 ? 'X' : '' }, Datos: { Nivel: 'N' + (i % 4) } } });
}
const reales = norm.fin().mappedData;
// Filas trampa: sin Name pero con name; Name vacío; claves con nombre de metadato; claves nuevas tarde.
const trampa = [
    { dbId: 't1', name: 'solo minúscula', source_urn: 'V', 'G::Tarde': 'nueva al final' },
    { dbId: 't2', Name: '', name: 'Name vacío', source_urn: 'V' },
    { dbId: 't3', Name: 'con Name', name: 'ignorada', source_urn: 'V', scope_id: 'F', _isSaving: false },
    { dbId: 't4', source_urn: 'V', 'Otra::Clave': 1 },
];
const inventario = [...reales, ...trampa];
const copiaProfunda = JSON.stringify(inventario);

const viejo = anterior(inventario);
const nuevo = filasParaTabla(inventario, INVENTORY_INTERNAL_KEYS);
const forma = filas => JSON.stringify(filas.map(f => [Object.keys(f), Object.values(f)]));

caso('mismas filas: mismas claves en el mismo orden y mismos valores', forma(nuevo.filas) === forma(viejo.mappedData));
caso('mismas columnas en el mismo orden', JSON.stringify([...nuevo.propiedades]) === JSON.stringify([...viejo.allProps]));
caso('las columnas no incluyen metadatos internos', ![...nuevo.propiedades].some(k => INVENTORY_INTERNAL_KEYS.has(k)));
caso('la columna que aparece tarde está', nuevo.propiedades.has('G::Tarde') && nuevo.propiedades.has('Otra::Clave'));

const iguales = nuevo.filas.filter((f, i) => f === inventario[i]).length;
caso(`sin copia: ${iguales} de ${inventario.length} filas son las mismas (solo se copian las 2 que necesitan Name)`, iguales === inventario.length - 2);
caso('la fila sin Name recibe el de name', nuevo.filas[reales.length].Name === 'solo minúscula' && nuevo.filas[reales.length + 1].Name === 'Name vacío');
caso('el inventario global NO se modificó', JSON.stringify(inventario) === copiaProfunda);
caso('vacío o null no falla', filasParaTabla(null, INVENTORY_INTERNAL_KEYS).filas.length === 0 && filasParaTabla([], INVENTORY_INTERNAL_KEYS).propiedades.size === 4);

// Editar desde la tabla no toca la fila global (las ediciones crean filas nuevas): es lo que permite no copiar.
{
    const global = reales.slice(0, 5);
    const tabla = filasParaTabla(global, INVENTORY_INTERNAL_KEYS).filas;
    const antes = JSON.stringify(global);
    const editada = updateInventoryRows(tabla, [tabla[1]], 'Status', 'Ejecutado');
    caso('editar en la tabla crea una fila nueva', editada[1] !== tabla[1] && editada[1].Status === 'Ejecutado');
    caso('editar en la tabla deja intacta la fila global', JSON.stringify(global) === antes && global[1].Status !== 'Ejecutado');
    caso('las no editadas siguen siendo las mismas', editada[0] === global[0] && editada[2] === global[2]);
}

console.log(`${ok}/${ok + mal} ${mal ? 'CON FALLAS' : 'OK'}`);
process.exit(mal ? 1 : 0);
