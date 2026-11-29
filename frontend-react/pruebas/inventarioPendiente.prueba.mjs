// Banco de lib/inventarioPendiente.js (Fase C, docs/rendimiento/13).
//   node frontend-react/pruebas/inventarioPendiente.prueba.mjs
import { pendientesDeVersion, textoDePendientes } from '../src/lib/inventarioPendiente.js';

let ok = 0, mal = 0;
const caso = (nombre, cond) => { if (cond) ok++; else { mal++; console.error('FALLA:', nombre); } };

caso('sin pendientes: lista vacía', pendientesDeVersion({ count: 3, last_updated: 'r' }).length === 0);
caso('respuesta nula: lista vacía', pendientesDeVersion(null).length === 0);
caso('pendientes no lista: vacía', pendientesDeVersion({ pendientes: 'PL.nwc' }).length === 0);
caso('limpia vacíos y no-textos', JSON.stringify(pendientesDeVersion({ pendientes: [' PL.nwc ', '', 3, null, 'IE.nwc'] })) === '["PL.nwc","IE.nwc"]');

caso('sin pendientes: sin aviso', textoDePendientes([]) === null && textoDePendientes(undefined) === null);
const uno = textoDePendientes(['PL.nwc']);
caso('uno: singular', uno.includes('El inventario de PL.nwc sigue en preparación'));
caso('dice que el resto está disponible', uno.includes('El resto del frente ya está disponible'));
const dos = textoDePendientes(['PL.nwc', 'IE.nwc']);
caso('dos: plural', dos.includes('PL.nwc, IE.nwc siguen en preparación'));
const quince = textoDePendientes(Array.from({ length: 15 }, (_, i) => `M${i + 1}.nwc`));
caso('quince: tres nombres y «12 más»', quince.includes('M1.nwc, M2.nwc, M3.nwc y 12 más siguen') && !quince.includes('M4.nwc'));

console.log(`${ok}/${ok + mal} ${mal ? 'CON FALLAS' : 'OK'}`);
process.exit(mal ? 1 : 0);
