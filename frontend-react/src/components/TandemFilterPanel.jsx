import React, { useRef, useState, useMemo, useCallback, useEffect } from 'react';
import HeatmapConfigPanel from './HeatmapConfigPanel';
import { agruparModelos, debeAgrupar, partesDelNombre } from '../lib/gruposDeModelos.js';
import { facetItems, searchFacetItems, filterFeedback, filterValueColor } from '../lib/filterPresentation';
import {
    GearIcon,
    RevertIcon,
    SearchIconTandem,
    PaletteIconTandem
} from './TandemIcons';

// Subcomponente memoizado para evitar re-renders masivos
const FilterCategory = React.memo(({
    prop,
    bucket,
    selectedValues,
    expanded,
    searchConfig,
    isColorActive,
    togglePropertyAll,
    seleccionarTodos,
    handleValueToggle,
    setExpandedFilters,
    setFacetSearch,
    handleColorToggle,
    handleCustomColorChange,
    customValueColors,
    ready,
    nombreAmbiguo,
    cargando,
    DEFAULT_VISIBLE_VALUES,
    PALETTE
}) => {
    // 1. Matriz de Inclusión (Pre-filtro)
    const validItems = useMemo(() => {
        return facetItems(bucket, selectedValues);
    }, [bucket, selectedValues]);
    // La casilla nativa sigue en el árbol --estado, `disabled` y nombre
    // accesible-- pero sin dibujarse. No es `display:none`: eso la sacaría del
    // foco por teclado. `.tandem-cb-*` no tiene CSS en ninguna hoja, así que el
    // estilo va aquí y no en App.css.
    // La casilla invisible va posicionada DENTRO de su caja (`.tandem-cb-container` es `position:
    // relative`). Antes su referencia era el marco del panel (`filters-shell`, sin barra): las casillas
    // de una lista larga se salían de la lista y, al marcar un valor de abajo, el navegador desplazaba
    // ese marco para enseñarla: el panel subía 1.544 px y no había forma de bajarlo (25-oct-2026,
    // reproducido en producción con «Mostrar más» de un código de partida).
    const CASILLA_INVISIBLE = { position: 'absolute', opacity: 0, width: 16, height: 16, margin: 0, cursor: 'pointer' };
    const searchQuery = searchConfig?.query || '';
    // SIN RESTRICCIÓN SE VE TODO MARCADO — baseline, y también Tandem.
    // `selectedValues` vacío significa «sin restricción», y el motor ya lo trata
    // así: `handleValueToggle` llama a ese estado «Virtual All» y el primer clic
    // aísla un valor. El B4 dejó de dibujarlo y el panel arrancaba en gris, como
    // si no hubiera nada incluido, cuando en realidad estaba todo.
    const sinRestriccion = selectedValues.length === 0;
    const total = bucket?.values.length || 0;
    // «Todo seleccionado» no es contar: una selección puede arrastrar valores
    // que ya NO están en el bucket --el que desapareció tras un refresco-- y
    // entonces `length` iguala o supera al total sin que esté todo incluido.
    // El `length ===` va primero a propósito: corta el recorrido salvo en el
    // único caso donde hace falta.
    const todoSeleccionado = total > 0 && selectedValues.length === total
        && (() => { const s = new Set(selectedValues); return (bucket?.values || []).every(v => s.has(v.value)); })();
    const parcial = !sinRestriccion && !todoSeleccionado;   // guion en vez de palomita
    const [renderLimit, setRenderLimit] = useState(100);
    // POSICIONES FIJAS (decisión del propietario, 24-oct-2026: «hago clic en una información y
    // se mueve la ubicación de los parámetros»). Antes, los valores que se quedaban sin
    // coincidencias al marcar otro filtro se OCULTABAN: las listas se acortaban y todo lo de
    // debajo subía. Ahora un valor que existe en los datos (totalCount > 0) se queda en su
    // sitio, en gris y desactivado; solo se omite lo que no existe en absoluto.
    const searchedItems = useMemo(() => searchFacetItems(validItems, searchQuery)
        .filter(item => searchQuery.trim() || !item.disabled || item.totalCount > 0), [validItems, searchQuery]);
    const limit = expanded ? renderLimit : DEFAULT_VISIBLE_VALUES;
    const filteredVisibleItems = searchedItems.slice(0, limit);
    const hasMore = searchedItems.length > limit;

    const handleSearchChange = useCallback((e) => {
        setRenderLimit(100);
        setFacetSearch(prev => ({
            ...prev,
            [prop.id]: { ...prev[prop.id], query: e.target.value }
        }));
    }, [prop.id, setFacetSearch]);

    // COLOR PICKER STATE
    const [colorPickerTarget, setColorPickerTarget] = useState(null); // { value, anchorRect }

    const PRESET_COLORS = [
        '#10B981', '#059669', '#34D399', // Greens
        '#7e9bbd', '#5f7fa3', '#6366F1', // Blues
        '#F97316', '#EAB308', '#F59E0B', // Oranges/Yellows
        '#EF4444', '#F43F5E', '#EC4899', // Reds/Pinks
        '#A855F7', '#8B5CF6', '#14B8A6', // Purples/Teals
        '#84CC16', '#22D3EE', '#FB923C', // Lime/Cyan/Light Orange
    ];

    return (
        <div className="tandem-group" data-test-id={`facet-item:${prop.id}`}>
            <div className="tandem-group-header">
                {/* CASILLA DE CABECERA — un interruptor de verdad, no un adorno.
                    Vacía: no hay selección explícita, y entonces pulsar un valor
                    lo AÍSLA. Marcada: están todos elegidos, y entonces pulsar un
                    valor lo QUITA. Guion: la selección es parcial.
                    Pulsarla alterna entre esos dos modos, que es lo que hace
                    falta para el flujo de «selecciono todo y voy quitando». Antes
                    sólo sabía limpiar, así que en el estado inicial parecía un
                    interruptor y no hacía nada. */}
                <button className="tandem-cb-container tandem-action-btn"
                    title={todoSeleccionado ? 'Quitar la selección' : 'Seleccionar todos los valores'}
                    aria-label={`Seleccionar todos los valores de ${prop.id}`}
                    aria-checked={parcial ? 'mixed' : (todoSeleccionado ? 'true' : 'false')} role="checkbox"
                    onClick={e => {
                        e.stopPropagation();
                        if (todoSeleccionado || !total) togglePropertyAll(prop.id);
                        else seleccionarTodos(prop.id, (bucket?.values || []).map(v => v.value));
                    }}>
                    <div className="tandem-cb-wrap">
                        <div className={`tandem-cb-box ${sinRestriccion ? '' : 'checked active'}`}>
                            <svg viewBox="0 0 24 24" preserveAspectRatio="xMidYMid meet" className="tandem-cb-icon">
                                {parcial
                                    ? <line x1="6" y1="12" x2="18" y2="12" stroke="#fff" strokeWidth="3" />
                                    : <path fill="none" stroke={sinRestriccion ? 'transparent' : '#fff'} strokeWidth="3" d="M6,11.3 L10.3,16 L18,6.2" />}
                            </svg>
                        </div>
                    </div>
                </button>
                <div className="tandem-group-info" role="button" tabIndex={0} aria-expanded={!!expanded}
                    onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setExpandedFilters(prev => ({ ...prev, [prop.id]: !prev[prop.id] })); } }}
                    onClick={() => setExpandedFilters(prev => ({ ...prev, [prop.id]: !prev[prop.id] }))}>
                    {/* Rótulo corto, como antes del B4. El identificador completo
                        se queda en el tooltip, y se muestra entero sólo si otra
                        propiedad configurada se llama igual — que fue el motivo
                        real por el que el B4 cualificó el título. */}
                    <span className="tandem-group-title" title={prop.id}>{nombreAmbiguo ? prop.id : (prop.name || prop.id)}</span>
                    {/* «Sin restricción» es «todos»: la cuenta lo dice. */}
                    {/* Sus valores aún vienen del servidor (inventario estrecho), o la propiedad se acaba de añadir y
                        todavía no tiene cálculo: no es «0 of 0». */}
                    {cargando || !bucket
                        ? <span className="tandem-group-count" title="Bajando los valores de esta propiedad">(cargando…)</span>
                        : <span className="tandem-group-count">({sinRestriccion ? total : selectedValues.length} of {total})</span>}
                </div>
                <div className="tandem-actions" style={{ gap: '4px', alignItems: 'center' }}>
                    <button className={`tandem-action-btn ${searchConfig?.open ? 'active' : ''}`} title="Search" onClick={() => setFacetSearch(prev => ({ ...prev, [prop.id]: { open: !prev[prop.id]?.open, query: '' } }))}>
                        <SearchIconTandem />
                    </button>
                    {/* Disparamos Evento de Color Semántico */}
                    <button
                        className={`tandem-action-btn ${isColorActive ? 'active' : ''}`}
                        onClick={(e) => { e.stopPropagation(); handleColorToggle(prop.id, selectedValues, !isColorActive, prop.name); }}
                        title={`Color por ${prop.id}`} aria-label={`Color por ${prop.id}`} aria-pressed={!!isColorActive}
                    >
                        <PaletteIconTandem />
                    </button>
                    <button className="tandem-action-btn" onClick={() => setExpandedFilters(prev => ({ ...prev, [prop.id]: !prev[prop.id] }))}>
                        {expanded ? (
                            <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round"><path d="M4.5 9.5 8 6l3.5 3.5" /></svg>
                        ) : (
                            <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round"><path d="M4.5 6.5 8 10l3.5-3.5" /></svg>
                        )}
                    </button>
                </div>
            </div>
            {searchConfig?.open && (
                <div style={{ padding: '4px 16px 4px 36px' }}>
                    <input
                        type="search"
                        className="facet-search-input"
                        placeholder={`Search ${prop.name}...`}
                        aria-label={`Buscar valores de ${prop.id}`}
                        autoFocus
                        value={searchQuery}
                        onChange={handleSearchChange}
                    />
                </div>
            )}

            <ul className={`tandem-list open`}>
                {filteredVisibleItems.map(item => {
                    // Un valor SIN elementos no se marca aunque no haya
                    // restricción: no está incluido en nada, y sigue
                    // deshabilitado. Sólo se ve al buscarlo.
                    //
                    // `isChecked` es SÓLO el dibujo. La compuerta de abajo mira
                    // `item.selected`, la selección de verdad, para que pintar
                    // «todo marcado» no vuelva pulsable una fila que antes
                    // estaba bloqueada --por ejemplo mientras el resultado se
                    // calcula--. Dibujo y comportamiento, separados.
                    const isChecked = item.selected || (sinRestriccion && !item.disabled);
                    const customColorKey = `${prop.id}::${item.value}`;
                    const customColor = customValueColors[customColorKey];
                    let colorStyle = {};
                    if (isColorActive) {
                        if (customColor === 'none') {
                            // excluido del coloreo: puntito "tachado"
                            colorStyle = {
                                background: 'repeating-linear-gradient(45deg,#e8e6dc 0 3px,#ffffff 3px 6px)',
                                border: '1px solid #cccac0',
                            };
                        } else if (customColor) {
                            colorStyle = { backgroundColor: customColor, border: `1px solid ${customColor}`, boxShadow: `0 0 6px ${customColor}55` };
                        } else {
                            const color = filterValueColor(prop.id, item.value);
                            colorStyle = { backgroundColor: color, border: `1px solid ${color}` };
                        }
                    }
                    return (
                        <li key={item.value} className={`tandem-item${item.disabled ? ' sin-coincidencias' : ''}`} data-test-id={`facet-value:${item.value}`}
                            title={item.disabled ? 'Sin elementos con los filtros actuales' : undefined}
                            // Pasar el ratón resalta esas piezas en el modelo, como Tandem (8-dic-2026). Lo pinta el
                            // puente de Filtros (filterRuntimeBridge.js), que es quien tiene el visor.
                            onMouseEnter={() => window.dispatchEvent(new CustomEvent('filtros-resaltar-valor', { detail: { propId: prop.id, value: item.value } }))}
                            onMouseLeave={() => window.dispatchEvent(new CustomEvent('filtros-resaltar-valor', { detail: null }))}>
                            <label className="tandem-item-label">
                                <span className="tandem-cb-container">
                                    {/* La casilla real se conserva --es la que da el estado, el
                                        `disabled` y el nombre accesible-- pero vuelve a ser
                                        invisible: lo que se ve es la caja con estilo de Tandem,
                                        como en baseline. El `label` que las envuelve hace que
                                        pulsar la caja marque la casilla. */}
                                    <input type="checkbox" style={CASILLA_INVISIBLE} aria-label={`${prop.id}: ${item.value}`} checked={isChecked}
                                        disabled={!item.selected && (!ready || item.disabled)}
                                        onChange={() => handleValueToggle(prop.id, item.value)} />
                                    <div className="tandem-cb-wrap" aria-hidden="true">
                                        <div className={`tandem-cb-box ${isChecked ? 'checked' : ''} ${selectedValues.length > 0 ? 'active' : ''}`}>
                                            <svg viewBox="0 0 24 24" preserveAspectRatio="xMidYMid meet" className="tandem-cb-icon">
                                                <path fill="none" stroke={isChecked ? '#fff' : 'transparent'} strokeWidth="3" d="M6,11.3 L10.3,16 L18,6.2" />
                                            </svg>
                                        </div>
                                    </div>
                                </span>
                                <span className="tandem-item-text" title={String(item.value)}>{String(item.value) || '(vacío)'}</span>
                            </label>
                            <div className="tandem-item-right">
                                <span className="tandem-count-badge">
                                    {ready ? item.count : '—'}
                                    {ready && typeof item.totalCount === 'number' && item.totalCount !== item.count && (
                                        <span className="tandem-count-total"> ({item.totalCount})</span>
                                    )}
                                </span>
                                <div 
                                    className="tandem-color-box" 
                                    style={{ ...colorStyle, cursor: isColorActive ? 'pointer' : 'default', transition: 'all 0.2s' }}
                                    onClick={(e) => {
                                        if (!isColorActive) return;
                                        e.stopPropagation();
                                        const rect = e.currentTarget.getBoundingClientRect();
                                        setColorPickerTarget(prev => 
                                            prev?.value === item.value ? null : { value: item.value, anchorRect: rect }
                                        );
                                    }}
                                    title={isColorActive ? 'Click to change color' : ''}
                                />
                            </div>
                        </li>
                    );
                })}

                {/* INLINE COLOR PICKER POPOVER */}
                {colorPickerTarget && isColorActive && (
                    <li style={{ padding: '8px 16px 8px 36px', background: '#ffffff', borderTop: '1px solid #e8e6dc', borderBottom: '1px solid #e8e6dc' }}>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                <span style={{ fontSize: '12px', color: '#72706b', fontWeight: 600 }}>
                                    Color: {colorPickerTarget.value}
                                </span>
                                <button 
                                    onClick={() => setColorPickerTarget(null)} 
                                    style={{ background: 'none', border: 'none', color: '#72706b', cursor: 'pointer', fontSize: '14px', padding: '0 4px' }}
                                >×</button>
                            </div>
                            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px' }}>
                                {/* ✕ No pintar: excluye este valor del coloreo (queda con su material natural) */}
                                <div
                                    onClick={() => {
                                        handleCustomColorChange(prop.id, colorPickerTarget.value, 'none');
                                        setColorPickerTarget(null);
                                    }}
                                    title="No pintar este valor (excluir del coloreo)"
                                    style={{
                                        width: '18px', height: '18px', borderRadius: '3px', cursor: 'pointer',
                                        border: customValueColors[`${prop.id}::${colorPickerTarget.value}`] === 'none' ? '2px solid #fff' : '1px solid rgba(255,255,255,0.3)',
                                        background: 'repeating-linear-gradient(45deg,#e8e6dc 0 3px,#ffffff 3px 6px)',
                                        display: 'flex', alignItems: 'center', justifyContent: 'center',
                                        color: '#b93535', fontWeight: 900, fontSize: '12px', lineHeight: 1,
                                    }}
                                >✕</div>
                                {PRESET_COLORS.map(c => {
                                    const isSelected = customValueColors[`${prop.id}::${colorPickerTarget.value}`] === c;
                                    return (
                                        <div
                                            key={c}
                                            onClick={() => {
                                                handleCustomColorChange(prop.id, colorPickerTarget.value, c);
                                                setColorPickerTarget(null);
                                            }}
                                            style={{
                                                width: '18px', height: '18px', borderRadius: '3px',
                                                backgroundColor: c, cursor: 'pointer',
                                                border: isSelected ? '2px solid #fff' : '1px solid rgba(20, 20, 19,0.2)',
                                                boxShadow: isSelected ? `0 0 8px ${c}` : 'none',
                                                transition: 'all 0.15s'
                                            }}
                                            title={c}
                                        />
                                    );
                                })}
                                {/* Native color input for full custom */}
                                <label style={{ 
                                    width: '18px', height: '18px', borderRadius: '3px', 
                                    background: 'linear-gradient(135deg, #ff0000, #00ff00, #cccac0)', 
                                    cursor: 'pointer', border: '1px solid rgba(20, 20, 19,0.3)',
                                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                                    overflow: 'hidden', position: 'relative'
                                }} title="Custom color...">
                                    <input 
                                        type="color" 
                                        style={{ position: 'absolute', opacity: 0, width: '100%', height: '100%', cursor: 'pointer' }}
                                        onChange={(e) => {
                                            handleCustomColorChange(prop.id, colorPickerTarget.value, e.target.value);
                                            setColorPickerTarget(null);
                                        }}
                                    />
                                </label>
                            </div>
                        </div>
                    </li>
                )}

                {hasMore && <li className="tandem-item"><button style={{ marginLeft: 'auto', fontSize: '12px', color: '#8a8880', background: 'none', border: 'none', cursor: 'pointer' }} onClick={() => {
                    if (!expanded) setExpandedFilters(prev => ({ ...prev, [prop.id]: true }));
                    else setRenderLimit(n => n + 100);
                }}>Mostrar más ({filteredVisibleItems.length} de {searchedItems.length})</button></li>}
            </ul>
        </div>
    );
});

// GANCHO GLOBAL anti-parpadeo: varios flujos del visor hacen
// clearThemingColors masivo (reset de filtros, fin de aislamiento). Llamándolo
// INMEDIATAMENTE después de ese borrado, los tintes de fuente se restauran en
// el MISMO frame — sin ventana visible sin color. Lee el mapa persistido
// window.__ecdSourceAssigned (urn normalizado → color efectivo).
window.__ecdReapplySourceTints = (viewer, onlyModel) => {
    // Reentrada: cuando NOSOTROS pintamos, el clear interno no debe repintar
    if (window.__ecdTintApplying) return;
    try {
        const assigned = window.__ecdSourceAssigned || {};
        const THREE = window.THREE;
        if (!viewer || !THREE || !Object.keys(assigned).length) return;
        const norm = (u) => String(u || '').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
        const list = onlyModel ? [onlyModel] : (viewer.getAllModels ? viewer.getAllModels() : []);
        window.__ecdTintApplying = true;
        list.forEach(lmv => {
            try {
                const hex = assigned[norm(lmv.getData()?.urn)];
                if (!hex) return;
                const it = lmv.getInstanceTree && lmv.getInstanceTree();
                if (!it) return;
                const c = new THREE.Color(hex);
                const v = new THREE.Vector4(c.r, c.g, c.b, 0.85);
                // Pintar a nivel de MODELO: viewer.setThemingColor invalida el
                // render en CADA llamada y con varios modelos eso reinicia el
                // sombreado ambiental una y otra vez (el "fondo parpadea").
                if (typeof lmv.setThemingColor === 'function') lmv.setThemingColor(it.getRootId(), v, true);
                else viewer.setThemingColor(it.getRootId(), v, lmv, true);
            } catch { /* noop */ }
        });
        // UNA sola invalidación ligera para todo el lote (sin clear ni AO)
        try { viewer.impl && viewer.impl.invalidate(false, true, false); } catch { /* noop */ }
    } catch { /* noop */ } finally {
        window.__ecdTintApplying = false;
    }
};

// Paleta estable de tintes por fuente (estilo Tandem): el modelo i-ésimo de la
// lista siempre recibe el mismo color — el punto del panel y el 3D coinciden.
const SOURCE_TINT_PALETTE = ['#4fc3f7', '#ab7df6', '#ffb300', '#66bb6a', '#ef5350', '#26c6da', '#ff7043', '#d4e157'];
// Normalizacion de URN: base64 url-safe con y sin relleno se refieren al mismo
// modelo. Vive a nivel de MODULO porque la usan tanto el componente como
// restoreSourceTints() — que corre con el panel cerrado.
const normUrn = (u) => String(u || '').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

// Presets del picker de fuentes (mismos del picker de propiedades)
const SOURCE_PRESET_COLORS = [
    '#10B981', '#059669', '#34D399',
    '#7e9bbd', '#5f7fa3', '#6366F1',
    '#F97316', '#EAB308', '#F59E0B',
    '#EF4444', '#F43F5E', '#EC4899',
    '#A855F7', '#8B5CF6', '#14B8A6',
    '#84CC16', '#22D3EE', '#FB923C',
];

// RESTAURAR EL COLOREO POR SOURCE DESDE UNA VISTA GUARDADA.
//
// Vive a nivel de MODULO, no dentro del componente, y ese es justo el punto:
// el panel de Filtros solo se monta cuando esta abierto (TandemSidebar lo
// renderiza bajo `activePanel === 'filters'`), pero una vista se carga desde el
// panel de VISTAS. Si la restauracion dependiera del componente, nadie estaria
// escuchando y los modelos volvian en gris — que es exactamente lo que pasaba.
//
// El modulo se importa siempre, asi que esta funcion existe desde el arranque.
export function restoreSourceTints(viewer, models, on, customColors) {
    const colores = customColors || {};
    const lista = models || [];
    // Mismo criterio que sourceTintOf: color propio si lo hay; si no, el de la
    // paleta segun la POSICION del modelo — el punto del panel y el 3D deben
    // coincidir, y por eso la regla tiene que ser una sola.
    const asignado = {};
    if (on) {
        lista.forEach((m, i) => {
            const k = normUrn(m.urn);
            const propio = colores[k];
            if (propio === 'none') return;              // excluido a proposito
            asignado[k] = propio || SOURCE_TINT_PALETTE[i % SOURCE_TINT_PALETTE.length];
        });
    }
    window.__ecdSourceColorOn = !!on;
    window.__ecdSourceCustomColors = colores;
    window.__ecdSourceAssigned = asignado;

    if (!viewer) return;
    try {
        if (!on) {
            // La vista se guardo sin coloreo: quitar el que hubiera.
            window.__ecdTintApplying = true;
            (viewer.getAllModels ? viewer.getAllModels() : []).forEach(lmv => {
                try { viewer.clearThemingColors(lmv); } catch { /* noop */ }
            });
            window.__ecdTintApplying = false;
            if (viewer.impl) viewer.impl.invalidate(false, true, false);
            return;
        }
        window.__ecdReapplySourceTints(viewer);
    } catch { /* noop */ }
}

const TandemFilterPanel = ({
    filterResult, filterProgress, filterScopeId, allPropertyObjects = [],
    models,
    hiddenModelUrns,
    dynamicFilterBuckets,
    filterSelections,
    filterColors,
    expandedFilters,
    facetSearch,
    visiblePropertyObjects,
    hasMoreProperties,
    handleToggleModelVisibility,
    togglePropertyAll,
    handleValueToggle,
    toggleColor,
    setFilterConfiguratorOpen,
    setFilterSelections,
    setHiddenModelUrns,
    setExpandedFilters,
    setFacetSearch,
    setVisiblePropertiesCount,
    PALETTE,
    DEFAULT_VISIBLE_VALUES
}) => {
    const feedback = filterFeedback(filterResult, filterProgress, filterScopeId);
    const [propertyLimit, setPropertyLimit] = useState(5);
    const panelProperties = allPropertyObjects.slice(0, propertyLimit);
    // Nombres cortos que se repiten entre las propiedades configuradas. Sólo
    // esos se muestran cualificados: el resto luce su nombre corto, como antes
    // del B4. Se mira TODA la lista, no sólo el bloque visible, para que la
    // ambigüedad no aparezca y desaparezca al paginar.
    // «Sources» va sembrado: el bloque de modelos de arriba se llama así y no es
    // una propiedad configurada, así que el recuento no lo vería. Sin esto,
    // añadir `Standard::Sources` por ⚙ deja dos grupos titulados «Sources».
    // POSICIONES FIJAS (decisión del propietario, 24-oct-2026: «hago clic en una información y
    // se mueve la ubicación de los parámetros»). El motor de Filters (CLOSED) no envía los
    // valores que se quedan en 0 al marcar otro filtro, y cada lista se acortaba: todo lo de
    // debajo subía. El panel RECUERDA los valores que ya vio de cada propiedad y los vuelve a
    // poner, con 0, en su sitio (FilterCategory los pinta en gris). Es presentación: el motor y
    // su resultado no cambian.
    const valoresVistos = useRef(new Map());
    const bucketsEstables = useMemo(() => {
        const out = {};
        for (const [propId, bucket] of Object.entries(dynamicFilterBuckets || {})) {
            if (!valoresVistos.current.has(propId)) valoresVistos.current.set(propId, new Map());
            const vistos = valoresVistos.current.get(propId);
            const valores = bucket?.values || [];
            for (const v of valores) vistos.set(v.value, Math.max(vistos.get(v.value) || 0, v.totalCount || v.count || 0));
            const presentes = new Set(valores.map(v => v.value));
            const ausentes = [...vistos].filter(([valor]) => !presentes.has(valor))
                .map(([value, totalCount]) => ({ value, count: 0, totalCount }));
            out[propId] = ausentes.length ? { ...bucket, values: [...valores, ...ausentes] } : bucket;
        }
        return out;
    }, [dynamicFilterBuckets]);

    const nombresRepetidos = useMemo(() => {
        const cuenta = new Map();
        for (const p of allPropertyObjects) {
            const n = p.name || p.id;
            cuenta.set(n, (cuenta.get(n) || 0) + 1);
        }
        const ambiguos = new Set([...cuenta].filter(([, veces]) => veces > 1).map(([n]) => n));
        ambiguos.add('Sources');
        return ambiguos;
    }, [allPropertyObjects]);
    // Shared URN normalizer for consistent comparisons
    const isUrnHidden = (urn) => hiddenModelUrns.some(u => normUrn(u) === normUrn(urn));

    // SOURCES COMO EL PANEL DE MODELOS (2-dic-2026, docs/visor/84). El número de cada fuente era un «1» fijo; ahora son
    // sus elementos en el inventario (se recuenta con cada inventario nuevo). Desde dos modelos, agrupados por
    // especialidad (del nombre ISO 19650) con una casilla por grupo, y el nombre recortado por el medio.
    const [revisionInventario, setRevisionInventario] = useState(0);
    // Al cerrar el panel no queda nada resaltado aunque el ratón estuviera sobre un valor (8-dic-2026).
    useEffect(() => () => window.dispatchEvent(new CustomEvent('filtros-resaltar-valor', { detail: null })), []);
    useEffect(() => {
        const alLlegar = () => setRevisionInventario(v => v + 1);
        window.addEventListener('inventory-ready', alLlegar);
        return () => window.removeEventListener('inventory-ready', alLlegar);
    }, []);
    const elementosPorFuente = useMemo(() => {
        const cuenta = new Map();
        for (const f of window.postgresInventory || []) {
            const u = normUrn(f.source_urn || f.model_urn);
            cuenta.set(u, (cuenta.get(u) || 0) + 1);
        }
        return cuenta;
        // El inventario es global (window.postgresInventory): se recuenta cuando llega uno nuevo o cambian los modelos.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [revisionInventario, models]);
    const gruposDeFuentes = useMemo(() => agruparModelos(models, m => m.name || m.label), [models]);
    const agruparFuentes = debeAgrupar(gruposDeFuentes, models.length);
    const alternarGrupoDeFuentes = (g) => {
        const urns = g.modelos.map(m => normUrn(m.urn));
        const todosVisibles = g.modelos.every(m => !isUrnHidden(m.urn));
        setHiddenModelUrns(prev => (todosVisibles
            ? [...new Set([...prev.map(normUrn), ...urns])]
            : prev.filter(u => !urns.includes(normUrn(u)))));
    };
    const visibleCount = models.filter(m => !isUrnHidden(m.urn)).length;

    // ── Coloreo por FUENTE (paridad Tandem, MISMO patrón que "color by
    // property"): la paleta del header lo activa/desactiva para TODOS los
    // modelos; el punto de cada fila abre el picker (presets, color custom o
    // "no pintar"). El tinte es setThemingColor del LMV — capa aditiva y
    // reversible: no toca materiales, visibilidad, filtros ni overlays.
    // Estado a nivel de window para sobrevivir a cerrar/abrir el panel.
    const [sourcesColorOn, setSourcesColorOn] = useState(() => !!window.__ecdSourceColorOn);
    const [sourceCustomColors, setSourceCustomColors] = useState(() => ({ ...(window.__ecdSourceCustomColors || {}) }));
    const [sourcePickerUrn, setSourcePickerUrn] = useState(null);
    const sourceTintOf = (urn) => {
        const k = normUrn(urn);
        const custom = sourceCustomColors[k];
        if (custom) return custom; // puede ser 'none' (excluido del coloreo)
        const idx = models.findIndex(m => normUrn(m.urn) === k);
        return SOURCE_TINT_PALETTE[(idx < 0 ? 0 : idx) % SOURCE_TINT_PALETTE.length];
    };
    // Tinte del modelo con EXACTAMENTE el mismo mecanismo que el "color by
    // property" (Vector4 alpha 0.6, THEME_COLOR_ALPHA de Viewer.jsx): 60%
    // color + 40% del material sombreado — conserva relieve y contraste, y
    // el usuario ve UN solo lenguaje visual en todo el panel.
    const _applySourceTint = (urn, color) => {
        const viewer = window.__mainViewer || window.NOP_VIEWER;
        const THREE = window.THREE;
        if (!viewer || !THREE) return;
        const target = normUrn(urn);
        let lmv = null;
        try {
            lmv = (viewer.getAllModels ? viewer.getAllModels() : []).find(m => {
                try { return normUrn(m.getData()?.urn) === target; } catch { return false; }
            }) || null;
        } catch { /* noop */ }
        if (!lmv) return;
        try {
            // el mapa se actualiza ANTES del clear: el choke-point del visor
            // re-aplica dentro del propio clearThemingColors leyendo este mapa
            const assigned = (window.__ecdSourceAssigned = window.__ecdSourceAssigned || {});
            if (color && color !== 'none') {
                assigned[target] = color;
            } else {
                delete assigned[target];
            }
            window.__ecdTintApplying = true;   // el clear no debe repintar aquí
            viewer.clearThemingColors(lmv);
            if (color && color !== 'none') {
                const it = lmv.getInstanceTree && lmv.getInstanceTree();
                if (it) {
                    const c = new THREE.Color(color);
                    // 0.85: en fuentes conviven materiales de colores fuertes
                    // (bordes naranjas, remates amarillos) — con 0.6 el color
                    // original contaminaba el tinte y "las sombras salían de
                    // otro color". 0.85 impone el matiz de la fuente y deja
                    // 15% del sombreado original para el relieve.
                    const v = new THREE.Vector4(c.r, c.g, c.b, 0.85);
                    if (typeof lmv.setThemingColor === 'function') lmv.setThemingColor(it.getRootId(), v, true);
                    else viewer.setThemingColor(it.getRootId(), v, lmv, true);
                }
            }
            // invalidación LIGERA: (true,true,…) fuerza clear+AO y hace
            // "parpadear el fondo" en cada clic de visibilidad
            if (viewer.impl) viewer.impl.invalidate(false, true, false);
        } catch { /* noop */ } finally {
            window.__ecdTintApplying = false;
        }
    };
    // Cambio de FRENTE (App limpia los globales): sincronizar el panel — la
    // config de colores de un frente jamás se arrastra al siguiente.
    useEffect(() => {
        const onReset = () => {
            setSourcesColorOn(false);
            setSourceCustomColors({});
            setSourcePickerUrn(null);
        };
        window.addEventListener('ecd-source-tints-reset', onReset);
        return () => window.removeEventListener('ecd-source-tints-reset', onReset);
    }, []);

    // VISTA GUARDADA: el coloreo por Source vuelve tal cual se guardó.
    // Sin esto, una vista guardada con los modelos coloreados se restauraba
    // en gris: el color por Source vive en `window`, y nadie lo estaba
    // guardando ni devolviendo.
    useEffect(() => {
        const onRestore = (e) => {
            const d = e.detail || {};
            const colores = d.customColors || {};
            window.__ecdSourceCustomColors = colores;
            window.__ecdSourceColorOn = !!d.on;
            setSourceCustomColors({ ...colores });
            setSourcesColorOn(!!d.on);
            setSourcePickerUrn(null);
            // Pintar de verdad. Los modelos pueden seguir cargando cuando
            // llega la vista, así que se da un margen y el efecto de
            // _modelsKey cubre a los que lleguen después.
            setTimeout(() => {
                models.forEach(m => {
                    if (!isUrnHidden(m.urn)) {
                        _applySourceTint(m.urn, d.on ? sourceTintOf(m.urn) : null);
                    }
                });
            }, 700);
        };
        window.addEventListener('ecd-source-tints-restore', onRestore);
        return () => window.removeEventListener('ecd-source-tints-restore', onRestore);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [models]);
    // La restauración de tintes vive en UN solo lugar: el choke-point sobre
    // clearThemingColors (Viewer.jsx) — restaura dentro de la misma llamada
    // de borrado. Aquí NO hay timers ni listeners de respaldo: cada
    // re-aplicación extra reiniciaba el render progresivo (AO/sombras) y el
    // fondo pestañeaba varias veces por gesto. Un modelo que se RECARGA al
    // re-mostrarse pasa por clearThemingColors en su init → cubierto.
    // Solo un caso queda fuera: modelo cargado por primera vez con el coloreo
    // ya activo — una pasada única al cambiar la lista de modelos lo cubre.
    const _modelsKey = models.map(m => normUrn(m.urn)).join('|');
    useEffect(() => {
        if (!sourcesColorOn) return undefined;
        const t = setTimeout(() => {
            models.forEach(m => {
                if (!isUrnHidden(m.urn)) _applySourceTint(m.urn, sourceTintOf(m.urn));
            });
        }, 600);
        return () => clearTimeout(t);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [_modelsKey, sourcesColorOn]);
    const toggleSourcesColor = () => {
        const next = !sourcesColorOn;
        setSourcesColorOn(next);
        window.__ecdSourceColorOn = next;
        setSourcePickerUrn(null);
        models.forEach(m => _applySourceTint(m.urn, next ? sourceTintOf(m.urn) : null));
    };
    const setSourceColor = (urn, color) => {
        const k = normUrn(urn);
        setSourceCustomColors(prev => {
            const next = { ...prev, [k]: color };
            window.__ecdSourceCustomColors = next;
            return next;
        });
        _applySourceTint(urn, color);
        setSourcePickerUrn(null);
    };

    const [heatmapConfig, setHeatmapConfig] = useState(null);
    const [isProcessing, setIsProcessing] = useState(false);
    // Propiedades cuyos valores aún están bajando (inventario estrecho, lib/filterRuntimeBridge.js): solo ellas dicen
    // «cargando…»; las demás se ven con sus números.
    const [columnasPendientes, setColumnasPendientes] = useState(() => new Set(window.__columnasPendientes || []));
    useEffect(() => {
        const alCambiar = e => setColumnasPendientes(new Set(e.detail?.claves || []));
        window.addEventListener('filtros-columnas-pendientes', alCambiar);
        return () => window.removeEventListener('filtros-columnas-pendientes', alCambiar);
    }, []);

    // Escuchar cuando el nativo termine para apagar el spinner
    useEffect(() => {
        console.log(`[REACT] ⏱️ ${performance.now().toFixed(2)}ms - Montaje: TandemFilterPanel (Filtros) montado.`);
        const onCalculated = () => setIsProcessing(false);
        window.addEventListener('filters-calculated', onCalculated);
        return () => window.removeEventListener('filters-calculated', onCalculated);
    }, []);

    // Delegación estricta de eventos: Semantic Payloads

    const handleColorToggle = useCallback((propId, selectedValues, isActive, propName) => {
        // Tandem no usa popup para seleccionar colores; aplica un espectro automático (Heatmap o Classic) a los properties del bucket
        toggleColor(propId); // Marca activo/inactivo localmente
        console.log(`[PUENTE] ⏱️ ${performance.now().toFixed(2)}ms - Disparando: theme-property-bucket con la propiedad ${propId} y active=${isActive}`);
        window.dispatchEvent(new CustomEvent('theme-property-bucket', {
            detail: {
                propId,
                values: selectedValues.length > 0 ? selectedValues : null,
                active: isActive,
                paletteName: 'Classic Tandem',
                customColors: window._customValueColors || {} // Pass custom overrides
            }
        }));
    }, [toggleColor]);

    // CUSTOM COLOR PER VALUE
    const [customValueColors, setCustomValueColors] = useState(() => window._customValueColors || {});

    // Al cargar una VISTA guardada/compartida, App restaura window._customValueColors
    // (colores por valor + exclusiones "no pintar") — sincronizamos los puntitos.
    useEffect(() => {
        const onRestored = (e) => setCustomValueColors({ ...(e.detail || window._customValueColors || {}) });
        window.addEventListener('custom-colors-restored', onRestored);
        return () => window.removeEventListener('custom-colors-restored', onRestored);
    }, []);

    const handleCustomColorChange = useCallback((propId, value, color) => {
        const key = `${propId}::${value}`;
        setCustomValueColors(prev => {
            const next = { ...prev, [key]: color };
            window._customValueColors = next; // Global store for Viewer access
            return next;
        });
        // Re-dispatch theming event to repaint 3D instantly with new color
        if (filterColors[propId]) {
            const selectedVals = filterSelections[propId] || [];
            window.dispatchEvent(new CustomEvent('theme-property-bucket', {
                detail: {
                    propId,
                    values: selectedVals.length > 0 ? selectedVals : null,
                    active: true,
                    paletteName: 'Classic Tandem',
                    customColors: { ...window._customValueColors, [key]: color }
                }
            }));
        }
    }, [filterColors, filterSelections]);

    const handleResetAll = useCallback(() => {
        // Emitir un evento de reset nativo, el Viewer se encargará de soltar clusters y theaming
        window.dispatchEvent(new CustomEvent('filters-reset-all'));
    }, []);

    return (
        <div className="filters-shell"
            onMouseLeave={() => window.dispatchEvent(new CustomEvent('filtros-resaltar-valor', { detail: null }))}
            style={{
            display: 'flex', flexDirection: 'column', position: 'absolute', inset: 0,
            height: '100%', background: 'transparent', color: '#72706b', fontSize: '13px',
            zIndex: 20, overflow: 'hidden'
        }}>
            <style>
                {`
          .progressbg { position: absolute; inset: 0; background: rgba(0,0,0,0.5); z-index: 50; display: flex; align-items: center; justify-content: center; backdrop-filter: blur(2px); }
          .spinner { margin: 100px auto 0; width: 70px; text-align: center; }
          .spinner > div { width: 14px; height: 14px; background-color: #507294; border-radius: 100%; display: inline-block; animation: sk-bouncedelay 1.4s infinite ease-in-out both; margin: 0 2px; }
          .spinner .bounce1 { animation-delay: -0.32s; }
          .spinner .bounce2 { animation-delay: -0.16s; }
          @keyframes sk-bouncedelay { 0%, 80%, 100% { transform: scale(0); } 40% { transform: scale(1); } }
          
          .tandem-header { padding: 14px 16px 10px; border-bottom: none; display: flex; justify-content: space-between; align-items: center; background: transparent; }
          .tandem-title { font-weight: 600; font-size: 13px; letter-spacing: 0.6px; text-transform: uppercase; color: #141413; }
          .tandem-scroll { flex: 1; overflow-y: auto; padding-bottom: 20px; }
          .tandem-scroll::-webkit-scrollbar { width: 6px; height: 6px; }
          .tandem-scroll::-webkit-scrollbar-track { background: transparent; }
          .tandem-scroll::-webkit-scrollbar-thumb { background: #cccac0; border-radius: 3px; }
          .tandem-scroll::-webkit-scrollbar-thumb:hover { background: #b0aea5; }
          .tandem-group { margin: 0 0 14px 0; }
          .tandem-item.sin-coincidencias { opacity: 0.45; }
          .tandem-group-header { display: flex; align-items: center; padding: 6px 12px; margin: 0 4px 4px; border-bottom: 1px solid #e8e6dc; cursor: pointer; }
          .tandem-group-header .tandem-cb-container { margin-right: 10px; }
          .tandem-cb-container { display: inline-flex; cursor: pointer; flex-shrink: 0; margin-right: 0; position: relative; }
          .tandem-cb-wrap { position: relative; display: flex; align-items: center; justify-content: center; }
          .tandem-cb-box { width: 15px; height: 15px; display: flex; align-items: center; justify-content: center; transition: background 0.15s, border-color 0.15s; border: 1.25px solid #b0aea5; background: #ffffff; border-radius: 2px; }
          .tandem-cb-box path, .tandem-cb-box line { stroke-width: 2.2px; }
          .tandem-cb-container:hover .tandem-cb-box { border-color: #52524d; background: #ffffff; }
          /* Marcada sin filtro activo: contorno fino y visto gris, como Tandem. El relleno azul queda para «aquí hay un filtro puesto». */
          .tandem-cb-box.checked { background: #ffffff; border-color: #b0aea5; }
          .tandem-cb-box.checked:not(.active) path, .tandem-cb-box.checked:not(.active) line { stroke: #52524d; }
          .tandem-cb-container:hover .tandem-cb-box.checked { border-color: #52524d; }
          .tandem-cb-box.checked.active { background: #507294; border-color: #507294; }
          .tandem-cb-container:hover .tandem-cb-box.checked.active { background: #507294; border-color: #141413; }
          .tandem-cb-container:hover input:disabled ~ .tandem-cb-wrap .tandem-cb-box { border-color: #cccac0; background: #f1f0e8; }
          .tandem-cb-icon { width: 15px; height: 15px; }
          .facet-search-input { width: 100%; background: #ffffff; border: 1px solid #cccac0; color: #333330; padding: 5px 8px; font-size: 13px; border-radius: 2px; outline: none; }
          .tandem-group-info { flex: 1; display: flex; align-items: baseline; gap: 8px; overflow: hidden; }
          .tandem-group-title { font-weight: 600; color: #141413; white-space: nowrap; font-size: 13px; }
          .tandem-group-count { color: #8a8880; font-size: 12px; }
          .tandem-actions { display: flex; gap: 2px; }
          .tandem-action-btn { background: none; border: none; color: #8a8880; cursor: pointer; padding: 3px; display: flex; align-items: center; justify-content: center; border-radius: 4px; }
          .tandem-action-btn:hover { color: #141413; background: #f1f0e8; }
          .tandem-action-btn.active { color: #507294; background: rgba(80, 114, 148, 0.10); }
          .tandem-list { list-style: none; padding: 0; margin: 0; display: none; }
          .tandem-list.open { display: block; }
          .tandem-item { display: flex; align-items: center; padding: 0 12px 0 16px; min-height: 26px; transition: background 0.1s; }
          .tandem-item:hover { background: #f6f5f0; }
          .tandem-item-label { flex: 1; cursor: pointer; display: flex; align-items: center; overflow: hidden; }
          .tandem-item-text { margin-left: 10px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; color: #30302e; font-weight: 400; font-size: 13px; }
          .tandem-item-right { display: flex; align-items: center; gap: 10px; margin-left: auto; }
          .tandem-count-badge { color: #8a8880; font-size: 12px; min-width: 52px; text-align: right; font-variant-numeric: tabular-nums; }
          .tandem-count-total { color: #b0aea5; font-size: 12px; }
          .tandem-color-box { width: 11px; height: 11px; border-radius: 50%; box-shadow: 0 0 0 1.25px #b0aea5; cursor: pointer; }
          .tandem-color-box.default { background: transparent; }
        `}
            </style>

            <header className="tandem-header">
                <div>
                    <h2 className="tandem-title">Filters</h2>
                </div>
                <div className="tandem-actions" style={{ opacity: 1, display: 'flex', alignItems: 'center', gap: '4px' }}>
                    <button className="tandem-action-btn" onClick={() => setFilterConfiguratorOpen(true)} title="Configure">
                        <GearIcon />
                    </button>
                    <div style={{ width: '1px', height: '16px', background: 'rgba(20, 20, 19,0.1)', margin: '0 4px' }}></div>
                    <button className="tandem-action-btn" title="Limpiar filtros y su color; conservar Sources y ocultos manuales" aria-label="Limpiar filtros" onClick={handleResetAll}>
                        <RevertIcon />
                    </button>
                </div>
            </header>
            {/* LINEA MINIMA DE ESTADO. Sólo cuando hay algo que el usuario no
                puede deducir de la lista: los filtros aún no están calculados, o
                fallaron. En el caso normal --resultado listo-- el panel se ve
                como en baseline: sin banda, sin buscador de propiedades y sin
                explicación de prioridad de color. `data-filter-*` se conserva
                porque es el anclaje del banco de pruebas, y no dibuja nada. */}
            {!feedback.ready && (
                <div style={{ padding: '8px 16px', borderBottom: '1px solid #cccac0' }}>
                    <div role="status" aria-live="polite" data-filter-state={feedback.state} data-filter-revision={feedback.revision}>
                        {feedback.text}
                    </div>
                    {feedback.state === 'error' && <button className="tandem-action-btn" onClick={() => window.dispatchEvent(new CustomEvent('recalculate-filters'))}>Reintentar</button>}
                </div>
            )}

            <div className="tandem-scroll">
                {/* 1. SOURCES GROUP (Modelos) */}
                <div className="tandem-group">
                    <div className="tandem-group-header">
                        <label className="tandem-cb-container" title="Toggle all models" onClick={e => { e.stopPropagation(); if (visibleCount === models.length) { setHiddenModelUrns(models.map(m => normUrn(m.urn))); } else { setHiddenModelUrns([]); } }}>
                            <div className="tandem-cb-wrap">
                                <div className={`tandem-cb-box ${visibleCount === models.length ? 'checked' : (visibleCount > 0 && visibleCount < models.length ? 'checked' : '')} ${visibleCount < models.length ? 'active' : ''}`}>
                                    <svg viewBox="0 0 24 24" preserveAspectRatio="xMidYMid meet" className="tandem-cb-icon">
                                        {visibleCount > 0 && visibleCount < models.length
                                            ? <line x1="6" y1="12" x2="18" y2="12" stroke="#fff" strokeWidth="3" />
                                            : <path fill="none" stroke={visibleCount === models.length ? '#fff' : 'transparent'} strokeWidth="3" d="M6,11.3 L10.3,16 L18,6.2" />
                                        }
                                    </svg>
                                </div>
                            </div>
                        </label>
                        <div className="tandem-group-info" onClick={() => setExpandedFilters(prev => ({ ...prev, 'sources': !prev['sources'] }))}>
                            <span className="tandem-group-title">Sources</span>
                            <span className="tandem-group-count">({visibleCount} of {models.length})</span>
                        </div>
                        <div className="tandem-actions" style={{ gap: '4px', alignItems: 'center' }}>
                            <button className={`tandem-action-btn ${facetSearch['sources']?.open ? 'active' : ''}`} title="Search" onClick={() => setFacetSearch(prev => ({ ...prev, sources: { open: !prev.sources?.open, query: '' } }))}><SearchIconTandem /></button>
                            <button
                                className={`tandem-action-btn ${sourcesColorOn ? 'active' : ''}`}
                                title="Color by source"
                                onClick={(e) => { e.stopPropagation(); toggleSourcesColor(); }}
                            >
                                <PaletteIconTandem />
                            </button>
                        </div>
                        <button className="tandem-action-btn" onClick={() => setExpandedFilters(prev => ({ ...prev, 'sources': !prev['sources'] }))}>
                            {expandedFilters['sources'] !== false ? (
                                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><polyline points="6 9 12 15 18 9" /></svg>
                            ) : (
                                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><polyline points="9 18 15 12 9 6" /></svg>
                            )}
                        </button>
                    </div>

                    {facetSearch['sources']?.open && (
                        <div style={{ padding: '4px 16px 4px 36px' }}>
                            <input
                                type="search"
                                className="facet-search-input"
                                placeholder="Search sources..."
                                autoFocus
                                value={facetSearch['sources']?.query || ''}
                                onChange={e => setFacetSearch(prev => ({ ...prev, sources: { ...prev.sources, query: e.target.value } }))}
                            />
                        </div>
                    )}

                    <ul className={`tandem-list ${expandedFilters['sources'] !== false ? 'open' : ''}`}>
                        {(() => {
                            const sq = (facetSearch['sources']?.query || '').toLowerCase();
                            const coincide = model => !sq || model.label.toLowerCase().includes(sq) || String(model.name || '').toLowerCase().includes(sq);
                            const filaDeFuente = (model, dentro = false) => {
                                const effColor = sourceTintOf(model.urn);
                                const isNone = effColor === 'none';
                                const dotStyle = !sourcesColorOn ? {} : (isNone
                                    ? { background: 'repeating-linear-gradient(45deg,#e8e6dc 0 3px,#ffffff 3px 6px)', border: '1px solid #cccac0' }
                                    : { backgroundColor: effColor, border: `1px solid ${effColor}`, boxShadow: `0 0 6px ${effColor}55` });
                                return (
                                    <React.Fragment key={model.urn}>
                                        <li className="tandem-item" style={dentro ? { paddingLeft: '20px' } : undefined}>
                                            <label className="tandem-item-label">
                                                <span className="tandem-cb-container" onClick={e => { e.preventDefault(); handleToggleModelVisibility(model.urn); }}>
                                                    <div className="tandem-cb-wrap">
                                                        <div className={`tandem-cb-box ${!isUrnHidden(model.urn) ? 'checked' : ''} ${hiddenModelUrns.length > 0 ? 'active' : ''}`}>
                                                            <svg viewBox="0 0 24 24" preserveAspectRatio="xMidYMid meet" className="tandem-cb-icon">
                                                                <path fill="none" stroke={!isUrnHidden(model.urn) ? '#fff' : 'transparent'} strokeWidth="3" d="M6,11.3 L10.3,16 L18,6.2" />
                                                            </svg>
                                                        </div>
                                                    </div>
                                                </span>
                                                {(() => { const n = partesDelNombre((model.name || model.label).replace(' (Gemelo)', '')); return (
                                                    <span className="tandem-item-text" title={model.name || model.label} style={{ display: 'flex', minWidth: 0 }}>
                                                        {n.inicio && <span style={{ flex: '0 1000 auto', minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', color: '#72706b' }}>{n.inicio}</span>}
                                                        <span style={{ flex: '0 1 auto', minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{n.final}</span>
                                                    </span>); })()}
                                                {model.source === 'GEMELO' && (
                                                    <span style={{
                                                        fontSize: '12px', fontWeight: 'bold', background: '#e67e22', color: '#fff',
                                                        padding: '2px 4px', borderRadius: '4px', marginLeft: '6px', whiteSpace: 'nowrap'
                                                    }}>
                                                        GEMELO
                                                    </span>
                                                )}
                                            </label>
                                            <div className="tandem-item-right">
                                                <span className="tandem-count-badge" title="Elementos de este modelo en el inventario">{(elementosPorFuente.get(normUrn(model.urn)) || 0) ? elementosPorFuente.get(normUrn(model.urn)).toLocaleString('es-PE') : '—'}</span>
                                                <div
                                                    className={`tandem-color-box ${sourcesColorOn ? '' : 'default'}`}
                                                    style={{ ...dotStyle, cursor: sourcesColorOn ? 'pointer' : 'default', transition: 'all 0.2s' }}
                                                    title={sourcesColorOn ? 'Click to change color' : ''}
                                                    onClick={(e) => {
                                                        if (!sourcesColorOn) return;
                                                        e.stopPropagation();
                                                        setSourcePickerUrn(prev => (prev === model.urn ? null : model.urn));
                                                    }}
                                                ></div>
                                            </div>
                                        </li>
                                        {sourcesColorOn && sourcePickerUrn === model.urn && (
                                            <li style={{ padding: '8px 16px 8px 36px', background: '#ffffff', borderTop: '1px solid #e8e6dc', borderBottom: '1px solid #e8e6dc' }}>
                                                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                                                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                                        <span style={{ fontSize: '12px', color: '#72706b', fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                                            Color: {model.label.replace(' (Gemelo)', '')}
                                                        </span>
                                                        <button
                                                            onClick={() => setSourcePickerUrn(null)}
                                                            style={{ background: 'none', border: 'none', color: '#72706b', cursor: 'pointer', fontSize: '14px', padding: '0 4px' }}
                                                        >×</button>
                                                    </div>
                                                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px' }}>
                                                        <div
                                                            onClick={() => setSourceColor(model.urn, 'none')}
                                                            title="No pintar este modelo (excluir del coloreo)"
                                                            style={{
                                                                width: '18px', height: '18px', borderRadius: '3px', cursor: 'pointer',
                                                                border: isNone ? '2px solid #fff' : '1px solid rgba(20, 20, 19,0.3)',
                                                                background: 'repeating-linear-gradient(45deg,#e8e6dc 0 3px,#ffffff 3px 6px)',
                                                                display: 'flex', alignItems: 'center', justifyContent: 'center',
                                                                color: '#b93535', fontWeight: 900, fontSize: '12px', lineHeight: 1,
                                                            }}
                                                        >✕</div>
                                                        {SOURCE_PRESET_COLORS.map(c => (
                                                            <div
                                                                key={c}
                                                                onClick={() => setSourceColor(model.urn, c)}
                                                                style={{
                                                                    width: '18px', height: '18px', borderRadius: '3px',
                                                                    backgroundColor: c, cursor: 'pointer',
                                                                    border: effColor === c ? '2px solid #fff' : '1px solid rgba(20, 20, 19,0.2)',
                                                                    boxShadow: effColor === c ? `0 0 8px ${c}` : 'none',
                                                                    transition: 'all 0.15s'
                                                                }}
                                                                title={c}
                                                            />
                                                        ))}
                                                        <label style={{
                                                            width: '18px', height: '18px', borderRadius: '3px',
                                                            background: 'linear-gradient(135deg, #ff0000, #00ff00, #cccac0)',
                                                            cursor: 'pointer', border: '1px solid rgba(20, 20, 19,0.3)',
                                                            display: 'flex', alignItems: 'center', justifyContent: 'center',
                                                            overflow: 'hidden', position: 'relative'
                                                        }} title="Custom color...">
                                                            <input
                                                                type="color"
                                                                style={{ position: 'absolute', opacity: 0, width: '100%', height: '100%', cursor: 'pointer' }}
                                                                onChange={(e) => setSourceColor(model.urn, e.target.value)}
                                                            />
                                                        </label>
                                                    </div>
                                                </div>
                                            </li>
                                        )}
                                    </React.Fragment>
                                );
                            };
                            if (!agruparFuentes) return models.filter(coincide).map(m => filaDeFuente(m));
                            return gruposDeFuentes.map(g => {
                                const enLaBusqueda = g.modelos.filter(coincide);
                                if (sq && !enLaBusqueda.length) return null;
                                const clave = 'sources:' + g.codigo;
                                const abierto = sq ? true : !!expandedFilters[clave];
                                const visibles = g.modelos.filter(m => !isUrnHidden(m.urn)).length;
                                const todos = visibles === g.modelos.length, ninguno = visibles === 0;
                                const elementos = g.modelos.reduce((n, m) => n + (elementosPorFuente.get(normUrn(m.urn)) || 0), 0);
                                return (
                                    <React.Fragment key={clave}>
                                        <li className="tandem-item" onClick={() => setExpandedFilters(prev => ({ ...prev, [clave]: !prev[clave] }))}>
                                            <label className="tandem-item-label">
                                                <span className="tandem-cb-container" title={todos ? 'Ocultar el grupo' : 'Mostrar el grupo'}
                                                    onClick={e => { e.preventDefault(); e.stopPropagation(); alternarGrupoDeFuentes(g); }}>
                                                    <div className="tandem-cb-wrap">
                                                        <div className={`tandem-cb-box ${!ninguno ? 'checked' : ''} ${!todos ? 'active' : ''}`}>
                                                            <svg viewBox="0 0 24 24" preserveAspectRatio="xMidYMid meet" className="tandem-cb-icon">
                                                                {!todos && !ninguno
                                                                    ? <line x1="6" y1="12" x2="18" y2="12" stroke="#fff" strokeWidth="3" />
                                                                    : <path fill="none" stroke={todos ? '#fff' : 'transparent'} strokeWidth="3" d="M6,11.3 L10.3,16 L18,6.2" />}
                                                            </svg>
                                                        </div>
                                                    </div>
                                                </span>
                                                <span className="tandem-item-text" title={g.rotulo}>{g.rotulo}</span>
                                                <span style={{ color: '#b0aea5', fontSize: '12px', flex: 'none', marginLeft: '8px', fontVariantNumeric: 'tabular-nums' }}>{todos ? g.modelos.length : `${visibles}/${g.modelos.length}`}</span>
                                            </label>
                                            <div className="tandem-item-right">
                                                <span className="tandem-count-badge" title={`${elementos.toLocaleString('es-PE')} elementos en el inventario`}>{elementos ? elementos.toLocaleString('es-PE') : '—'}</span>
                                            </div>
                                        </li>
                                        {abierto && (sq ? enLaBusqueda : g.modelos).map(m => filaDeFuente(m, true))}
                                    </React.Fragment>
                                );
                            });
                        })()}
                    </ul>
                </div>

                {/* 2. PROPERTIES GROUPS */}
                {panelProperties.length === 0 && (
                    <div style={{ padding: '20px', textAlign: 'center', color: '#72706b', fontStyle: 'italic' }}>
                        No hay propiedades configuradas. Usa Configurar.
                    </div>
                )}

                {panelProperties.map(prop => (
                    <FilterCategory 
                        key={prop.id}
                        prop={prop}
                        bucket={bucketsEstables[prop.id]}
                        selectedValues={filterSelections[prop.id] || []}
                        expanded={expandedFilters[prop.id]}
                        searchConfig={facetSearch[prop.id]}
                        isColorActive={filterColors[prop.id]}
                        nombreAmbiguo={nombresRepetidos.has(prop.name || prop.id)}
                        cargando={columnasPendientes.has(prop.id)}
                        togglePropertyAll={togglePropertyAll}
                        seleccionarTodos={(id, valores) => setFilterSelections(prev => ({ ...prev, [id]: valores }))}
                        handleValueToggle={handleValueToggle}
                        setExpandedFilters={setExpandedFilters}
                        setFacetSearch={setFacetSearch}
                        handleColorToggle={handleColorToggle}
                        handleCustomColorChange={handleCustomColorChange}
                        customValueColors={customValueColors}
                        DEFAULT_VISIBLE_VALUES={DEFAULT_VISIBLE_VALUES}
                        PALETTE={PALETTE}
                        ready={feedback.ready}
                    />
                ))}

                {allPropertyObjects.length > propertyLimit && (
                    <div style={{ padding: '12px', textAlign: 'center' }}>
                        <button className="tandem-action-btn" style={{ width: '100%', padding: '8px', background: 'rgba(20, 20, 19,0.05)', borderRadius: '4px' }} onClick={() => setPropertyLimit(prev => prev + 5)}>
                            Mostrar más propiedades
                        </button>
                    </div>
                )}
            </div>
        </div>
    );
};

export default TandemFilterPanel;
