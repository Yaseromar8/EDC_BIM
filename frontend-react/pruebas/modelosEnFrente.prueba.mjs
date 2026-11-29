// Banco de lib/modelosEnFrente.js: qué archivos de Docs ya están en el frente (docs/visor/76).
//   node frontend-react/pruebas/modelosEnFrente.prueba.mjs
import { docsEnFrente, estadoEnFrente } from '../src/lib/modelosEnFrente.js';

let ok = 0, mal = 0;
const caso = (nombre, cond) => { if (cond) ok++; else { mal++; console.error('FALLA:', nombre); } };

const DOC_A = '0b6f2b1c-1111-4c2a-9d3e-aaaaaaaaaaaa';
const DOC_B = '7e1d9c2a-2222-4c2a-9d3e-bbbbbbbbbbbb';
const DOC_C = '5c3a8f00-3333-4c2a-9d3e-cccccccccccc';
const modelos = [
    { name: 'PL.nwc', source: 'DOCS', itemId: 'urn:alephia:docs.lineage:' + DOC_A, versionNumber: 1 },
    { name: 'EE.nwc', source: 'DOCS', itemId: 'urn:alephia:docs.lineage:' + DOC_B.toUpperCase(), versionNumber: 2 },
    { name: 'Revit de ACC', source: 'ACC', itemId: 'urn:adsk.wipprod:dm.lineage:XYZ', versionNumber: 5 },
    { name: 'sin versión', source: 'DOCS', itemId: 'urn:alephia:docs.lineage:' + DOC_C },
    { name: 'raro', itemId: null }, null,
];
const mapa = docsEnFrente(modelos);

caso('solo los de Docs', mapa.size === 3 && !mapa.has('xyz'));
caso('el id del documento sale en minúsculas', mapa.get(DOC_B) === 2);
caso('lista vacía o no lista: mapa vacío', docsEnFrente(null).size === 0 && docsEnFrente({}).size === 0);

caso('no está en el frente: null', estadoEnFrente(mapa, { id: 'otro', version: 1 }) === null);
caso('misma versión: en el frente', estadoEnFrente(mapa, { id: DOC_A, version: 1 })?.tipo === 'en-frente');
caso('id en mayúsculas en la lista: se reconoce', estadoEnFrente(mapa, { id: DOC_A.toUpperCase(), version: 1 })?.tipo === 'en-frente');
const anterior = estadoEnFrente(mapa, { id: DOC_A, version: 3 });
caso('versión nueva en Docs: «anterior», con las dos versiones', anterior?.tipo === 'anterior' && anterior.version === 1 && anterior.nueva === 3);
caso('el frente va por delante (no debería): en el frente', estadoEnFrente(mapa, { id: DOC_B, version: 1 })?.tipo === 'en-frente');
caso('sin versión en el frente: se trata como presente', estadoEnFrente(mapa, { id: DOC_C, version: 4 })?.tipo === 'en-frente');
caso('archivo sin versión en Docs: cuenta como V1', estadoEnFrente(mapa, { id: DOC_A })?.tipo === 'en-frente');
caso('sin mapa o sin archivo: null', estadoEnFrente(null, { id: DOC_A }) === null && estadoEnFrente(mapa, null) === null);
caso('el mismo documento dos veces: manda la versión más nueva',
    docsEnFrente([{ itemId: 'urn:alephia:docs.lineage:' + DOC_A, versionNumber: 1 }, { itemId: 'urn:alephia:docs.lineage:' + DOC_A, versionNumber: 3 }]).get(DOC_A) === 3);

console.log(`${ok}/${ok + mal} ${mal ? 'CON FALLAS' : 'OK'}`);
process.exit(mal ? 1 : 0);
