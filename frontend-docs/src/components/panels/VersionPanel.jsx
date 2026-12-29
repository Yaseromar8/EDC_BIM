/**
 * VersionPanel.jsx — Panel lateral de historial de versiones
 * Refactorización Fase 2: Capa de Modales
 * Extraído de App.jsx líneas 2300-2466
 */
import React, { useState } from 'react';
import toast from 'react-hot-toast';
import { renderFileIconSop } from '../../utils/fileIcons';
import { API, formatSizeDetailed as formatSize, formatDate, getInitialsDetailed as getInitials } from '../../utils/helpers';
import { apiFetch } from '../../utils/apiFetch';
import PdfCompareView from '../PdfCompareView';
import DocQuickView from '../DocQuickView';

export default function VersionPanel({
  isOpen,
  versionTarget,
  versionHistory,
  loadingVersions,
  versionPanelWidth,
  startVersionResize,
  selectedVersions, setSelectedVersions,
  versionRowMenu, setVersionRowMenu,
  projectPrefix,
  isAdmin = false,
  onClose,
  onPromote,
}) {
  const [compareOpen, setCompareOpen] = useState(false);
  // Ver UNA versión concreta en el lector propio (no descarga, no otra pestaña)
  const [quickView, setQuickView] = useState(null);
  if (!isOpen || !versionTarget) return null;

  const abrirVersion = async (v) => {
    if (!v.gcs_urn) return;
    // URL firmada, no token en la dirección (mismo criterio que la descarga).
    let url = '';
    try {
      const r = await apiFetch(`${API}/api/docs/signed-url?urn=${encodeURIComponent(v.gcs_urn)}&model_urn=${encodeURIComponent(projectPrefix)}`);
      const d = await r.json().catch(() => ({}));
      if (!r.ok || !d.success || !d.url) throw new Error(d.error || 'No se pudo abrir esta versión.');
      url = d.url;
    } catch (e) {
      toast.error(e.message || 'No se pudo abrir esta versión.');
      return;
    }
    setQuickView({
      file: {
        url,
        name: versionTarget.name,
        nodeId: null, // versión histórica: solo lectura, sin herramientas de anotación
        versionId: v.id, // la imagen de espera y los mosaicos de ESTA versión
      },
      versionLabel: `V${v.version_number || 1}`,
      versionInfo: `Cargado por ${v.updated_by || '—'}${v.updated ? ` · ${formatDate(v.updated)}` : ''}`,
    });
  };

  // Comparar 2 versiones de un PDF (overlay rojo/azul)
  const isPdf = (versionTarget.name || '').toLowerCase().endsWith('.pdf');
  const selectedVerObjs = versionHistory.filter(v => selectedVersions.has(v.id) && v.gcs_urn);
  const canCompare = isPdf && selectedVerObjs.length === 2;
  // Orden cronológico: A = versión menor (anterior), B = mayor (nueva)
  const [verA, verB] = [...selectedVerObjs].sort((x, y) => (x.version_number || 0) - (y.version_number || 0));

  return (
    <>
      <div className="side-panel-overlay" onClick={onClose} style={{ position: 'fixed', inset: 0, zIndex: 10000, display: 'flex', justifyContent: 'flex-end', background: 'rgba(0,0,0,0.1)' }}>
        <div className="right-side-panel" onClick={e => e.stopPropagation()} style={{ position: 'relative', width: versionPanelWidth, height: '100%', background: '#fff', borderLeft: '1px solid #e8e6dc', display: 'flex', flexDirection: 'column', animation: 'slideRight 0.3s ease-out' }}>
          {/* Resize Handle */}
          <div 
            onMouseDown={startVersionResize}
            style={{ position: 'absolute', left: -2, top: 0, bottom: 0, width: 6, cursor: 'col-resize', zIndex: 100 }}
          />
          <div className="right-panel-header" style={{ height: 48, borderBottom: '1px solid #e8e6dc', padding: '0 16px', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <h1 style={{ fontSize: 16, fontWeight: 500, margin: 0, color: '#333330' }}>Historial de versiones</h1>
            <button onClick={onClose} style={{ background: 'none', border: 'none', fontSize: 24, cursor: 'pointer', color: '#72706b' }}>×</button>
          </div>
          
          <div className="panel-version-table-container" style={{ flex: 1, overflowX: 'auto', overflowY: 'auto', background: '#fff' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: 640 }}>
              <thead>
                <tr style={{ background: '#f1f0e8', borderBottom: '1px solid #e8e6dc', height: 36 }}>
                  <th style={{ width: 40, padding: '0 12px', position: 'sticky', left: 0, top: 0, background: '#f1f0e8', zIndex: 20, borderBottom: '1px solid #e8e6dc', whiteSpace: 'nowrap' }}>
                    <input 
                      type="checkbox" 
                      checked={selectedVersions.size === versionHistory.length && versionHistory.length > 0} 
                      onChange={() => {
                        if (selectedVersions.size === versionHistory.length) setSelectedVersions(new Set());
                        else setSelectedVersions(new Set(versionHistory.map(v => v.id)));
                      }}
                    />
                  </th>
                  <th style={{ width: 80, padding: '0 12px', fontSize: 14, color: '#72706b', fontWeight: 600, textAlign: 'left', position: 'sticky', left: 40, top: 0, background: '#f1f0e8', zIndex: 20, borderBottom: '1px solid #e8e6dc', whiteSpace: 'nowrap' }}>Versión</th>
                  <th style={{ minWidth: 300, padding: '0 12px', fontSize: 14, color: '#72706b', fontWeight: 600, textAlign: 'left', whiteSpace: 'nowrap' }}>Nombre</th>
                  <th style={{ width: 100, padding: '0 12px', fontSize: 14, color: '#72706b', fontWeight: 600, textAlign: 'left', whiteSpace: 'nowrap' }}>Tamaño</th>
                  <th style={{ width: 150, padding: '0 12px', fontSize: 14, color: '#72706b', fontWeight: 600, textAlign: 'left', whiteSpace: 'nowrap' }}>Fecha de versión</th>
                  <th style={{ width: 220, padding: '0 12px', fontSize: 14, color: '#72706b', fontWeight: 600, textAlign: 'left', whiteSpace: 'nowrap' }}>Versión añadida por</th>
                  <th style={{ width: 40, padding: '0 12px' }}></th>
                </tr>
              </thead>
              <tbody>
                {loadingVersions ? (
                  <tr><td colSpan="7" style={{ textAlign: 'center', padding: 40 }}><div className="adsk-spinner" /></td></tr>
                ) : versionHistory.map((v, i) => {
                  const isSelected = selectedVersions.has(v.id);
                  return (
                    <tr key={i} style={{ borderBottom: '1px solid #f1f0e8', verticalAlign: 'top', background: isSelected ? '#f1f0e8' : '#fff' }}>
                      <td style={{ padding: '16px 12px', position: 'sticky', left: 0, background: isSelected ? '#f1f0e8' : '#fff', zIndex: 5 }}>
                        <input 
                          type="checkbox" 
                          checked={isSelected} 
                          onChange={() => {
                            const next = new Set(selectedVersions);
                            if (isSelected) next.delete(v.id); else next.add(v.id);
                            setSelectedVersions(next);
                          }} 
                        />
                      </td>
                      <td style={{ padding: '16px 12px', position: 'sticky', left: 40, background: isSelected ? '#f1f0e8' : '#fff', zIndex: 5 }}>
                         <span className="version-link-acc">{v.version_number ? `V${v.version_number}` : 'V1'}</span>
                      </td>
                      <td style={{ padding: '16px 12px', whiteSpace: 'nowrap' }}>
                        <div style={{ display: 'flex', gap: 12 }}>
                          {renderFileIconSop(versionTarget.name, 22)}
                          <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                            <span style={{ fontSize: 14, fontWeight: 500, color: '#333330' }}>{versionTarget.name}</span>
                            {v.updated_by && <span style={{ fontSize: 12, color: '#72706b' }}>Cargado por <span style={{ textTransform: 'uppercase' }}>{v.updated_by}</span></span>}
                          </div>
                        </div>
                      </td>
                      <td style={{ padding: '16px 12px', fontSize: 14, color: '#333330', whiteSpace: 'nowrap' }}>{formatSize(v.size || 0)}</td>
                      <td style={{ padding: '16px 12px', fontSize: 14, color: '#333330', whiteSpace: 'nowrap' }}>{formatDate(v.updated)}</td>
                      <td style={{ padding: '16px 12px', whiteSpace: 'nowrap' }}>
                        {v.updated_by ? (
                          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                             <div className="user-avatar-acc" style={{ width: 24, height: 24, fontSize: 12, flexShrink: 0 }}>{getInitials(v.updated_by)}</div>
                             <span style={{ fontSize: 14, color: '#333330', textOverflow: 'ellipsis', overflow: 'hidden' }}>{v.updated_by}</span>
                          </div>
                        ) : (
                          <span style={{ fontSize: 14, color: '#72706b' }}>—</span>
                        )}
                      </td>
                      <td style={{ padding: '16px 12px', whiteSpace: 'nowrap' }}>
                        <button 
                          className="row-menu-btn" 
                          onClick={(e) => {
                            e.stopPropagation();
                            const rect = e.currentTarget.getBoundingClientRect();
                            setVersionRowMenu({ v, x: rect.left - 180, y: rect.bottom + 5, isSelected });
                          }}
                        >
                          <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
                            <path d="M12 8c1.1 0 2-.9 2-2s-.9-2-2-2-2 .9-2 2 .9 2 2 2zm0 2c-1.1 0-2 .9-2 2s.9 2 2 2 2-.9 2-2-.9-2-2-2zm0 6c-1.1 0-2 .9-2 2s.9 2 2 2 2-.9 2-2-.9-2-2-2z" />
                          </svg>
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          
          <footer style={{ height: 40, borderTop: '1px solid #e8e6dc', padding: '0 16px', display: 'flex', alignItems: 'center', fontSize: 13, color: '#72706b', background: '#fff' }}>
             <span>{selectedVersions.size > 0 ? `${selectedVersions.size} de ${versionHistory.length} seleccionadas` : `Se están mostrando ${versionHistory.length} versiones`}</span>
             {isPdf && (
               <button
                 onClick={() => canCompare && setCompareOpen(true)}
                 disabled={!canCompare}
                 title={canCompare ? 'Comparar' : 'Marca 2 versiones'}
                 style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 6, padding: '5px 12px', background: canCompare ? 'var(--accent)' : '#f1f0e8', color: canCompare ? '#fff' : '#b0aea5', border: 'none', borderRadius: 4, fontSize: 13, fontWeight: 600, cursor: canCompare ? 'pointer' : 'default' }}>
                 <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="2" y="4" width="9" height="16" rx="1"/><rect x="13" y="4" width="9" height="16" rx="1"/></svg>
                 Comparar versiones
               </button>
             )}
          </footer>
        </div>
      </div>

      {quickView && (
        <DocQuickView
          file={quickView.file}
          projectPrefix={projectPrefix}
          versionLabel={quickView.versionLabel}
          versionInfo={quickView.versionInfo}
          onClose={() => setQuickView(null)}
        />
      )}

      {compareOpen && canCompare && (
        <PdfCompareView
          fileName={versionTarget.name}
          versionA={verA}
          versionB={verB}
          projectPrefix={projectPrefix}
          onClose={() => setCompareOpen(false)}
        />
      )}

      {/* VERSION ROW CONTEXT MENU */}
      {versionRowMenu && (
        <div 
          className="modal-overlay" 
          onClick={() => setVersionRowMenu(null)}
          style={{ background: 'transparent', zIndex: 11000 }}
        >
          <div 
            className="row-context-menu" 
            style={{ position: 'fixed', left: versionRowMenu.x, top: versionRowMenu.y, width: 220 }}
            onClick={e => e.stopPropagation()}
          >
            <button onClick={() => { abrirVersion(versionRowMenu.v); setVersionRowMenu(null); }}>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>
              Ver esta versión
            </button>
            <button onClick={async () => {
              // Mismo criterio que el menú de la tabla: la llave de la sesión
              // no viaja en una URL. Se pide una URL firmada y se abre esa.
              const v = versionRowMenu.v;
              setVersionRowMenu(null);
              if (!v.gcs_urn) return;
              const ventana = window.open('', '_blank', 'noopener');
              try {
                const r = await apiFetch(`${API}/api/docs/signed-url?urn=${encodeURIComponent(v.gcs_urn)}&model_urn=${encodeURIComponent(projectPrefix)}`);
                const d = await r.json().catch(() => ({}));
                if (!r.ok || !d.success || !d.url) throw new Error(d.error || 'No se pudo preparar la descarga.');
                if (ventana) ventana.location = d.url; else window.open(d.url, '_blank', 'noopener');
              } catch (e) {
                if (ventana) ventana.close();
                toast.error(e.message || 'No se pudo descargar esta versión.');
              }
            }}>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path><polyline points="7 10 12 15 17 10"></polyline><line x1="12" y1="15" x2="12" y2="3"></line></svg>
              Descargar archivo de origen
            </button>
            
            {isAdmin && versionRowMenu.v.version_number !== versionHistory[0]?.version_number && (
              <>
                <div className="menu-divider" />
                <button
                  onClick={() => { onPromote(versionRowMenu.v); setVersionRowMenu(null); }}
                  style={{ fontWeight: 600 }}
                >
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M17 1l4 4-4 4"></path><path d="M3 11V9a4 4 0 0 1 4-4h14"></path><path d="M7 23l-4-4 4-4"></path><path d="M21 13v2a4 4 0 0 1-4 4H3"></path></svg>
                  Establecer como actual
                </button>
              </>
            )}
          </div>
        </div>
      )}
    </>
  );
}
