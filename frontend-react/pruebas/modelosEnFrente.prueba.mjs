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

// Por el puente con Autodesk Docs (así entraron los NWC del hospital, visto en producción el 29-nov-2026)
{
    const delHospital = [
        { name: '100017-CNSG001-131-ZZ-MD-AR-100010.nwc', source: 'DOCS', itemId: 'urn:adsk.wipprod:dm.lineage:fytYEPQ1ROW9GJDMZ39Kmw', versionNumber: 1 },
        { name: '100017-CNSG001-131-ZZ-MD-EE-100010.nwc', source: 'DOCS', itemId: 'urn:adsk.wipprod:dm.lineage:o2zi2mtGRFeSS1QUEp6JVA', versionNumber: 1 },
        { name: 'Revit de ACC.rvt', source: 'ACC', itemId: 'urn:adsk.wipprod:dm.lineage:XYZ', versionNumber: 3 },
    ];
    const m = docsEnFrente(delHospital);
    const ar = estadoEnFrente(m, { id: '4ce9f8ee-98cc-42fc-883a-803ba11e9f91', name: '100017-CNSG001-131-ZZ-MD-AR-100010.nwc', version: 1 });
    caso('por el puente: se reconoce por nombre y sale «en el frente»', ar?.tipo === 'en-frente' && ar.porAutodesk === true);
    caso('por el puente: también con versión nueva en Docs (se actualiza con «Buscar actualizaciones»)',
        estadoEnFrente(m, { id: 'x', name: '100017-CNSG001-131-ZZ-MD-EE-100010.nwc', version: 4 })?.tipo === 'en-frente');
    caso('por el puente: mayúsculas y espacios no cambian el nombre',
        estadoEnFrente(m, { id: 'x', name: ' 100017-cnsg001-131-zz-md-ar-100010.NWC ', version: 1 })?.tipo === 'en-frente');
    caso('un archivo que no está: null', estadoEnFrente(m, { id: 'x', name: '100017-CNSG001-131-ZZ-MD-MG-100010.nwc', version: 1 }) === null);
    caso('un modelo de ACC (no de Docs) no marca su nombre', estadoEnFrente(m, { id: 'x', name: 'Revit de ACC.rvt', version: 1 }) === null);
    caso('los de Docs por linaje siguen sin depender del nombre',
        estadoEnFrente(mapa, { id: DOC_A, name: 'otro nombre.nwc', version: 1 })?.tipo === 'en-frente');
}

console.log(`${ok}/${ok + mal} ${mal ? 'CON FALLAS' : 'OK'}`);
process.exit(mal ? 1 : 0);
