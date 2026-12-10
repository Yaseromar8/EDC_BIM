import { createFilterController } from './filtersCore.js';
import { createFilterVisualDriver } from './filterVisualDriver.js';
import { inventoryRevision } from './inventoryIdentity.js';
import { crearFotoDeRosetta } from './fotoDeRosetta.js';
import { tramosDelInventario, columnasQueFaltan, asegurarColumnas } from './inventarioPorModelo.js';
import { _safeUrn } from '../aps/utils/model.js';

export function mountFiltersRuntime({ host, viewer, getIntent, models, ready }) {
    let controller, snapshotRows, sourceRows, sourceRevision, disposed=false;
    // La Rosetta, copiada y congelada UNA VEZ por cambio, no en cada clic (docs/rendimiento/17, F1.4).
    const fotoRosetta=crearFotoDeRosetta();
    const emit=(name,detail)=>host.dispatchEvent(new CustomEvent(name,{detail}));
    const progress=detail=>emit('filter-progress',detail);
    const driver=createFilterVisualDriver({ viewer, models, window:host,
        onExternal:(kind,owner)=>{
            // Sin dueno --el coloreo ajeno se apago-- se recalcula y se deja que
            // el driver publique su fase real. Declarar 'paused' sin dueno dejaba
            // la linea de estado mintiendo.
            if(kind==='visibility' || !owner) controller?.request({}, {force:true});
            else { controller?.request({}, {force:true}); progress({revision:controller?.getResult()?.revision,phase:'paused',owner}); }
        }});
    // INVENTARIO ESTRECHO (2-dic-2026, docs/rendimiento/21): si filtrar o colorear necesita una columna que aún no está
    // en las filas, se pide y mientras tanto la foto va sin filas (Filtros: «actualizando»); al llegar, se recalcula.
    // Una columna que no se pudo bajar no se vuelve a pedir en bucle: se calcula sin ella.
    let columnasEnCamino=null;
    const columnasFallidas=new Set();
    const clavesDeLaIntencion=state=>[...new Set([...(state.filterProperties || []),
        ...Object.keys(state.filterSelections || {})].filter(k=>typeof k==='string' && !columnasFallidas.has(k)))];
    const pedirColumnas=claves=>{
        if(columnasEnCamino) return;
        columnasEnCamino=asegurarColumnas(host.postgresInventory,claves)
            .catch(error=>{ for(const k of claves) columnasFallidas.add(k);
                console.warn('[Filtros] No se pudo bajar una columna; se calcula sin ella:',error); })
            .finally(()=>{ columnasEnCamino=null; if(!disposed) controller?.request({}, {force:true}); });
    };
    // SOLO ESPERA LO QUE TIENE VALORES MARCADOS (2-dic-2026, el dueño: al añadir CGM_Partida el panel entero se quedaba
    // en «0 of 0 · Actualizando filtros…», también Revit Category). Una propiedad recién añadida, sin nada marcado, no
    // cambia qué se ve: el resto se calcula ya y esa propiedad sale «cargando…» en el panel (evento
    // `filtros-columnas-pendientes`) hasta que llegan sus valores. Si la que falta SÍ tiene valores marcados, calcular
    // sin ella enseñaría primero todo el modelo y luego lo ocultaría: entonces se espera, como antes.
    let pendientesPublicadas='[]';
    const publicarPendientes=claves=>{
        const firma=JSON.stringify(claves);
        if(firma===pendientesPublicadas) return;
        pendientesPublicadas=firma; host.__columnasPendientes=claves;
        emit('filtros-columnas-pendientes',{claves});
    };
    const snapshot=state=>{
        const faltan=columnasQueFaltan(host.postgresInventory,clavesDeLaIntencion(state));
        publicarPendientes(faltan);
        if(faltan.length) pedirColumnas(faltan);
        if(faltan.some(k=>(state.filterSelections?.[k] || []).length)) return { scopeId:host.postgresInventoryUrn,
            rows:null, datasetRevision:inventoryRevision(), tramos:null, rosetta:{},
            models:(state.models || []).map(m=>({modelUrn:m.urn,ready:ready(m.urn)})) };
        const revision=inventoryRevision();
        if(sourceRows!==host.postgresInventory || sourceRevision!==revision) {
            sourceRows=host.postgresInventory;sourceRevision=revision;
            // COPIA DE LA LISTA, NO DE CADA PIEZA (29-nov-2026, docs/rendimiento/10, F0; Filters reabierto con
            // autorización del dueño). `structuredClone` de las filas duplicaba TODAS sus propiedades y con el PL
            // de Sechura (83.501 piezas) la pestaña se quedaba sin memoria: «DataCloneError … out of memory»,
            // Filtros parado en «Actualizando…». La lista propia basta: el cálculo es síncrono sobre esta foto, y
            // una edición en sitio llega con revisión nueva (markInventoryRevision) y vuelve a pasar por aquí.
            snapshotRows=Array.isArray(sourceRows)?sourceRows.slice():null;
        }
        return {
        scopeId:host.postgresInventoryUrn,
        rows:snapshotRows,
        datasetRevision:revision,
        // Qué filas son de cada modelo (las del inventario, en el mismo orden que esta copia de la lista): el índice
        // recuerda por modelo lo que no cambia (docs/visor/78).
        tramos:tramosDelInventario(sourceRows),
        rosetta:fotoRosetta([host.rosettaToDbId || {}])[0],
        models:(state.models || []).map(m=>({modelUrn:m.urn,ready:ready(m.urn)}))
    };};
    controller=createFilterController({ snapshot, progress,
        publish:result=>{
            host.__filterResult=result;
            emit('filter-result',result);
            // Legacy globals are output-only compatibility mirrors.
            host._lastHasActiveFilters=result.hasActivePredicates;
            host._lastValidDbIds=result.status==='ready'?Object.fromEntries(result.matchesByModel.map(
                group=>[group.modelUrn,new Set(group.matches.map(x=>x.dbId))])):null;
            host._lastCalculatedBuckets=result.status==='ready'?result.facets:null;
            if(result.status==='ready') emit('filters-calculated',result.facets);
        },
        apply:(result,state,isCurrent)=>driver.apply(result,state,isCurrent)
    });
    // Un inventario nuevo en camino (lo marca quien cambia los modelos cargados, docs/visor/78): se aplaza el cálculo
    // hasta que llegue. Con plazo de 2 minutos: si la marca se quedara puesta, Filtros vuelve a calcular solo.
    const PLAZO_INVENTARIO_EN_CAMINO=120000;
    const inventarioEnCamino=()=>{
        const desde=host.__inventarioEnCamino;
        return typeof desde==='number' && desde>0 && Date.now()-desde<PLAZO_INVENTARIO_EN_CAMINO;
    };
    const request=patch=>inventarioEnCamino()?controller.aplazar(patch || getIntent()):controller.request(patch || getIntent());
    const recalculate=e=>{
        // V2 supplies a partial intent after readiness; read current schema/Sources.
        if(e.detail?.generacion) request({...getIntent(),...e.detail,filterColors:{}});
        else if(e.detail) request(e.detail);
        else if(inventarioEnCamino()) controller.aplazar({});
        else controller.request({}, {force:true}); // live edit: retain authoritative intent
    };
    // AVISOS DEL VISOR Y DEL INVENTARIO SIN RECALCULAR LO QUE NO CAMBIÓ (29-nov-2026, docs/visor/78; Filters reabierto
    // con autorización del dueño). Medido en el hospital: al descargar UN modelo, `viewer-geometry-loaded` llegaba una
    // vez por cada modelo que seguía cargado y cada aviso forzaba el cálculo entero (0,4–0,6 s con 151.000 piezas):
    // seis cálculos por cambio. El resultado depende solo de la intención, el inventario (su revisión), la Rosetta y los
    // modelos listos, y eso es la firma de la petición: si no cambió, el cálculo daría lo mismo. Entonces solo se
    // vuelve a APLICAR el resultado vigente al visor (lo que el aviso necesita: geometría nueva que aislar o pintar).
    const reaplicar=result=>{
        Promise.resolve(driver.apply(result,controller.getState(),()=>controller.isCurrent(result.revision)))
            .catch(error=>progress({revision:result.revision,phase:'error',message:String(error?.message || error)}));
    };
    const refresh=()=>{
        driver.syncModels();
        if(host.__restaurandoVistaV2) return;
        if(inventarioEnCamino()) { if(controller.getResult()?.status!=='pending') controller.aplazar({}); return; }
        const vigente=controller.getResult();
        controller.request({});
        if(vigente && controller.getResult()===vigente && vigente.status==='ready') reaplicar(vigente);
    };
    const theme=e=>{
        const {propId,active,customColors}=e.detail || {};
        if(!propId) return;
        // Quien pintó por su cuenta (Preguntar) quita sus colores ANTES de que Filtros reclame el color: si no, sus
        // tonos quedaban en las piezas que el tema no pinta (10-dic-2026, docs/visor/89 §5).
        if(active) emit('filtros-toman-colores',{propId});
        driver.cancelColors(!active);
        if(active) driver.claimColors();
        const intent=controller.getState();
        request({filterColors:{...intent.filterColors,[propId]:!!active},
            customColors:customColors || host._customValueColors || {}});
    };
    // OTRA HERRAMIENTA VA A PINTAR (10-dic-2026, docs/visor/89 §5, pedido del dueño: «Filtros no debe quedar marcando un
    // tema que ya no se ve»). Hasta ahora el tema se pausaba con su marca puesta y sin verse. Ahora se apaga como si se
    // desmarcara (intención sin colores; App quita la marca con `filter-intent-colors`). Sin tema activo no hace nada.
    const soltarColores=()=>{
        const colores=controller.getState().filterColors || {};
        if(!Object.keys(colores).some(p=>colores[p])) return;
        driver.cancelColors(true);
        request({filterColors:{}});
        emit('filter-intent-colors',{});
    };
    const reset=()=>{
        driver.cancelColors(true);
        request({filterSelections:{},filterColors:{}});
        emit('filter-intent-reset',{});
    };
    const isolate=e=>{
        const {propId,values}=e.detail || {};
        if(!propId) return;
        const selections={...controller.getState().filterSelections,[propId]:values || []};
        request({filterSelections:selections});
        emit('filter-intent-selection',selections);
    };
    const beforeRestore=()=>{controller.cancel({filterColors:{}});driver.cancelColors(true);driver.resetBase();};
    const scopeReset=()=>{
        driver.syncModels();
        controller.cancel();driver.resetBase();driver.cancelColors(true);
        request({filterSelections:{},filterColors:{}});
    };
    // RESALTAR AL PASAR EL RATÓN POR UN VALOR (8-dic-2026, como Tandem; docs/ux/TANDEM_REVISION_VISOR_08-dic-2026.md
    // §2.1). Usa la bandera de resaltado de cada pieza del visor (`highlightObjectNode` en modo simple): no cambia
    // la selección, ni qué se ve, ni los colores de Filtros. Las piezas ya seleccionadas no se tocan. Se espera un
    // instante para no resaltar cada fila que cruza el ratón, y un valor con muchísimas piezas no se resalta: el coste
    // se notaría al pasar por la fila.
    const RESALTAR_TRAS_MS=120, RESALTAR_MAXIMO=60000;
    let resaltadas=[], esperaResaltar=null;
    const quitarResaltado=()=>{
        if(esperaResaltar) { clearTimeout(esperaResaltar); esperaResaltar=null; }
        if(!resaltadas.length) return;
        for(const {model,ids} of resaltadas) for(const id of ids) {
            try { viewer.impl.highlightObjectNode(model,id,false,true); } catch { /* modelo ya descargado */ }
        }
        resaltadas=[];
        viewer.impl.invalidate?.(true);
    };
    const resaltar=(propId,value)=>{
        const entrada=controller?.getResult()?.facets?.[propId]?.values?.find(v=>v.value===value);
        if(!entrada?.dbIds?.length || entrada.dbIds.length>RESALTAR_MAXIMO) return;
        const modeloDe=new Map();
        for(const model of models()) { const urn=_safeUrn(model.getData?.()?.urn); if(urn) modeloDe.set(urn,model); }
        const seleccionadas=new Map();
        for(const s of viewer.getAggregateSelection?.() || []) seleccionadas.set(s.model,new Set((s.selection || []).map(Number)));
        const porModelo=new Map();
        for(const {id,modelUrn} of entrada.dbIds) {
            const model=modeloDe.get(_safeUrn(modelUrn)), n=Number(id);
            if(!model || !Number.isFinite(n) || seleccionadas.get(model)?.has(n)) continue;
            if(!porModelo.has(model)) porModelo.set(model,[]);
            porModelo.get(model).push(n);
        }
        for(const [model,ids] of porModelo) {
            const hechas=[];
            for(const id of ids) {
                try { viewer.impl.highlightObjectNode(model,id,true,true); hechas.push(id); } catch { /* sigue con las demás */ }
            }
            resaltadas.push({model,ids:hechas});
        }
        viewer.impl.invalidate?.(true);
    };
    const alPasarPorValor=e=>{
        quitarResaltado();
        const {propId,value}=e.detail || {};
        if(disposed || !propId) return;
        esperaResaltar=setTimeout(()=>{ esperaResaltar=null; if(!disposed) resaltar(propId,value); },RESALTAR_TRAS_MS);
    };
    const listeners=[
        ['filtros-resaltar-valor',alPasarPorValor],
        ['recalculate-filters',recalculate],['inventory-ready',refresh],
        ['rosetta-ready',refresh],['viewer-geometry-loaded',refresh],['viewer-model-loaded',refresh],
        ['theme-property-bucket',theme],['filters-reset-all',reset],['filtros-soltar-colores',soltarColores],
        ['isolate-property-bucket',isolate],['viewer-restore-state',beforeRestore],
        ['ecd-frente-reset',scopeReset]
    ];
    for(const [name,handler] of listeners) host.addEventListener(name,handler);
    request();
    return {request,controller,driver,dispose(){
        if(disposed) return;
        quitarResaltado();
        disposed=true;
        const ownedResult=controller.getResult();
        controller.dispose();driver.dispose();
        for(const [name,handler] of listeners) host.removeEventListener(name,handler);
        publicarPendientes([]);
        // No stale result survives this runtime's lifetime.
        if(host.__filterResult===ownedResult) {
            host.__filterResult=null;
            host._lastHasActiveFilters=false;host._lastValidDbIds=null;host._lastCalculatedBuckets=null;
            emit('filter-result',null);
        }
        snapshotRows=null;sourceRows=null;
    }};
}
