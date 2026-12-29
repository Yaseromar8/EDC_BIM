import { apiFetch } from '../utils/apiFetch';
import toast from 'react-hot-toast';
import React, { useState, useEffect, useRef, useCallback } from 'react';
import * as XLSX from 'xlsx';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import PDFViewer from './PDFViewer';
import useDocPreview from '../hooks/useDocPreview';
import { versionesAbiertas } from '../utils/vistaPrevia';
import { arbolDocumental } from '../utils/arbolDocumental';

const IssueModule = ({ project, API, user, isAdmin, cfg }) => {
  // cfg define QUÉ tipo de incidencia es (endpoint, etiquetas, prefijo de
  // código). Antes esto vivía duplicado en RfiModule y RedLineModule —
  // 1.387 líneas IDÉNTICAS por cabeza, con la única diferencia de 7 strings.
  const modelUrn = arbolDocumental(project);
  const projectPrefix = arbolDocumental(project);
  const [rfis, setRfis] = useState([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [dashFilter, setDashFilter] = useState(null); // { type: 'respuesta'|'estado', value: string }
  const [showExportMenu, setShowExportMenu] = useState(false);
  const exportRef = useRef(null);

  // Inline Edit State
  const [editingId, setEditingId] = useState(null);
  const [editFormData, setEditFormData] = useState({});
  const [saving, setSaving] = useState(false);

  // Preview Modal State
  const [previewFile, setPreviewFile] = useState(null); // { name, url }
  const [loadingAdjuntoKey, setLoadingAdjuntoKey] = useState(null); // "rfiId-idx" while fetching

  // ── Column Resize State ──
  const COL_DEFS = [
    { key: 'codigo',      label: 'Código',      initW: 90 },
    { key: 'titulo',      label: 'Título',      initW: 320 },
    { key: 'estado',      label: 'Estado',      initW: 130 },
    // «Veredicto», no «Respuesta»: la columna guarda Aceptado/Rechazado, no
    // el texto de una respuesta -- eso vive en el PDF adjunto. Llamarla
    // «Respuesta» engañaba a quien leía la tabla.
    ...(cfg.usaDirectorio ? [{ key: 'vence_en', label: 'Vence', initW: 110 }] : []),
    { key: 'respuesta',   label: cfg.etiquetaVeredicto || 'Respuesta', initW: 120 },
    { key: 'responsable', label: 'Responsable', initW: 170 },
    { key: 'fecha',       label: 'Fecha',       initW: 110 },
    { key: 'adjuntos',    label: 'Adjuntos',    initW: 100 },
    { key: 'accion',      label: 'Acción',      initW: 80 },
  ];
  const [colWidths, setColWidths] = useState(() => COL_DEFS.map(c => c.initW));
  const resizingRef = useRef(null); // { colIdx, startX, startW }

  const onResizeStart = useCallback((e, colIdx) => {
    e.preventDefault();
    e.stopPropagation();
    resizingRef.current = { colIdx, startX: e.clientX, startW: colWidths[colIdx] };
    const onMove = (me) => {
      if (!resizingRef.current) return;
      const diff = me.clientX - resizingRef.current.startX;
      const newW = Math.max(50, resizingRef.current.startW + diff);
      setColWidths(prev => { const n = [...prev]; n[resizingRef.current.colIdx] = newW; return n; });
    };
    const onUp = () => {
      resizingRef.current = null;
      document.removeEventListener('mousemove', onMove);
      document.removeEventListener('mouseup', onUp);
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
    };
    document.addEventListener('mousemove', onMove);
    document.addEventListener('mouseup', onUp);
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
  }, [colWidths]);

  // Selector Interno (Modal) State
  const [isSelectorOpen, setIsSelectorOpen] = useState(false);
  const [activeRfiForLink, setActiveRfiForLink] = useState(null);
  const [projectNodes, setProjectNodes] = useState([]);
  const [nodesLoading, setNodesLoading] = useState(false);
  const [selectorPath, setSelectorPath] = useState([]);

  // ── Responsable ────────────────────────────────────────────────────────
  //
  // Con `cfg.usaDirectorio`, sale de los MIEMBROS DE LA OBRA y lo que se manda
  // es un `responsable_id`: una identidad del sistema.
  //
  // Antes salía de una lista en `localStorage` — un autocompletar PERSONAL, por
  // navegador. Otra persona, en otro ordenador, veía otra lista; por eso los 25
  // RFI reales tienen todos el mismo nombre tecleado a mano, y por eso no había
  // ni un solo encargo de RFI: del texto no se deduce a quién le toca.
  //
  // Los módulos que todavía no se han migrado (Observaciones, hasta F1) siguen
  // con la lista local: el interruptor está en su `cfg`, no aquí.
  const [showResponsableDropdown, setShowResponsableDropdown] = useState(false);
  const [newResponsableName, setNewResponsableName] = useState('');
  const [miembros, setMiembros] = useState([]);
  const [responsableOptions, setResponsableOptions] = useState(() => {
    if (cfg.usaDirectorio) return [];
    try {
      const saved = localStorage.getItem(cfg.storageKey);
      if (saved) return JSON.parse(saved);
    } catch(e) {}
    return [user?.name || 'Usuario'];
  });

  useEffect(() => {
    if (!cfg.usaDirectorio) return;
    apiFetch(`${API}/api/projects/${encodeURIComponent(projectPrefix)}/miembros`)
      .then(r => r.json())
      .then(d => setMiembros(d.miembros || []))
      .catch(() => setMiembros([]));
  }, [projectPrefix, cfg.usaDirectorio]);

  // ── Las reglas, espejo exactas de las del backend ──────────────────────
  //
  // Se repiten aquí SOLO para no ofrecer un botón que el servidor va a negar.
  // La autoridad sigue siendo `flujo_de_rfi.py`: si estas se quedaran atrás, lo
  // que pasaría es que la pantalla ofrecería de más y el usuario recibiría un
  // 403 con su motivo — molesto, pero nunca una decisión equivocada.
  const esElAutor = (r) => {
    const a = String(r?.created_by || '').trim().toLowerCase();
    return !!a && (a === String(user?.email || '').trim().toLowerCase()
                || a === String(user?.name || '').trim().toLowerCase());
  };
  const esElResponsable = (r) => !!r?.responsable_id
    && String(r.responsable_id) === String(user?.id || '');
  const estaCerrado = (r) => r?.estado === 'Cerrado';

  // Pasar la pelota es la operación ORDINARIA de un RFI: el autor, quien lo
  // tiene, o un administrador. No lleva las puertas excepcionales de Reviews.
  const puedePasarLaPelota = (r) => !estaCerrado(r)
    && (esElAutor(r) || esElResponsable(r) || isAdmin);
  // El veredicto lo dicta SOLO quien tiene el RFI. Ni el autor ni un admin: un
  // veredicto que puede dictar quien preguntó no prueba nada.
  const puedeDictarVeredicto = (r) => !estaCerrado(r) && esElResponsable(r);
  const puedeCerrar = (r) => !estaCerrado(r) && (esElAutor(r) || isAdmin);
  const necesitaAdopcion = (r) => !!r?.necesita_adopcion;

  const nombreDe = (id) => {
    const m = miembros.find(x => String(x.id) === String(id));
    return m ? (m.name || m.email) : null;
  };

  const addResponsable = () => {
    const name = newResponsableName.trim();
    if (!name || responsableOptions.includes(name)) return;
    const updated = [...responsableOptions, name];
    setResponsableOptions(updated);
    localStorage.setItem(cfg.storageKey, JSON.stringify(updated));
    handleFieldChange('responsable', name);
    setNewResponsableName('');
    setShowResponsableDropdown(false);
  };

  // Cómo se ve el estado del FLUJO, que no es el `estado` del RFI: se calcula
  // en el servidor al mirarlo y dice si alguien puede actuar de verdad.
  const ETIQUETA_EVENTO = {
    created: 'creado',
    ball_in_court_changed: 'cambió de responsable',
    adopted: 'incorporado al flujo',
    estado: 'cambió de estado',
    responded: 'respondido',
    closed: 'cerrado',
  };

  const CHIP_FLUJO = {
    BLOQUEADO:   { texto: 'Bloqueado',   bg: '#fbebeb', color: '#b93535' },
    SIN_ASIGNAR: { texto: 'Sin asignar', bg: '#f9eeda', color: '#734500' },
  };

  const STATES = [
    { value: 'Emitido',      bg: '#f1f0e8', text: '#52524d', icon: '●' },
    { value: 'En revisión',  bg: '#f9eeda', text: '#734500', icon: '◐' },
    { value: 'Respondido',   bg: '#f1f0e8', text: '#6a9bcc', icon: '◉' },
    { value: 'Cerrado',      bg: '#e0e3d7', text: '#64744e', icon: '✓' },
  ];

  useEffect(() => {
    fetchRfis();
  }, [modelUrn]);

  const fetchRfis = async () => {
    setLoading(true);
    try {
      const res = await apiFetch(`${API}/${cfg.endpoint}/${encodeURIComponent(modelUrn)}`, {
      });
      const data = await res.json();
      if (data.results) {
        setRfis(data.results);
      }
    } catch (err) {
      console.error('Error fetching RFIs:', err);
    } finally {
      setLoading(false);
    }
  };

  const createRfi = async () => {
    try {
      const res = await apiFetch(`${API}/${cfg.endpoint}`, {
        method: 'POST',
        body: JSON.stringify({
          model_urn: modelUrn,
          titulo: '',
          created_by: user?.name || 'Usuario'
        })
      });
      const data = await res.json();
      if (data.rfi) {
        const newRfi = data.rfi;
        setRfis(prev => [newRfi, ...prev]);
        setEditingId(newRfi.id);
        setEditFormData({
          titulo: '',
          estado: newRfi.estado || 'Emitido',
          responsable: '',
          adjuntos: [],
          respuesta: '',
          fecha: newRfi.fecha ? new Date(newRfi.fecha).toISOString().slice(0,10) : new Date().toISOString().slice(0,10),
          fecha_respuesta: ''
        });
      }
    } catch (err) {
      console.error('Error creating RFI:', err);
    }
  };

  const saveRfi = async (rfiId) => {
    setSaving(true);
    try {
      // SOLO LO QUE CAMBIÓ.
      //
      // Antes se mandaba el formulario entero en cada guardado. Con las reglas
      // nuevas eso es un problema real: reenviar `respuesta` sin haberla tocado
      // cuenta como dictar el veredicto, y a quien no tiene el RFI le devuelve
      // un 403 por un campo que ni siquiera quería cambiar.
      const original = rfis.find(r => r.id === rfiId) || {};
      const payload = {};
      Object.keys(editFormData).forEach(k => {
        const antes = original[k];
        const ahora = editFormData[k];
        const igual = JSON.stringify(antes ?? null) === JSON.stringify(ahora ?? null);
        if (!igual) payload[k] = ahora;
      });
      if (!Object.keys(payload).length) {
        setEditingId(null); setShowResponsableDropdown(false); return;
      }
      const res = await apiFetch(`${API}/${cfg.endpoint}/${rfiId}`, {
        method: 'PATCH',
        body: JSON.stringify(payload)
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        // El backend explica QUÉ regla se incumplió; enseñarlo tal cual es más
        // útil que un «no se pudo guardar».
        toast.error(data.error || 'No se pudo guardar');
        return;
      }
      await fetchRfis();
      setEditingId(null);
      setShowResponsableDropdown(false);
    } catch (err) {
      toast.error('No se pudo guardar');
    } finally {
      setSaving(false);
    }
  };

  const cancelEditing = () => {
    setEditingId(null);
    setEditFormData({});
    setShowResponsableDropdown(false);
  };

  // --- State Color Helper ---
  const getStateStyle = (estado) => {
    const found = STATES.find(s => s.value === estado);
    return found || STATES[0];
  };

  // --- SLA Helper ---
  // Evita el desfase de zona horaria al crear fechas locales
  const parseLocalDate = (dateStr) => {
    if (!dateStr) return null;
    const parts = dateStr.substring(0, 10).split('-');
    return new Date(parts[0], parts[1] - 1, parts[2]);
  };

  const getSlaInfo = (fecha, fechaRespuesta, estado) => {
    if (!fecha) return null;
    const SLA_DAYS = 2; // Plazo máximo de respuesta para RFI (días calendario)

    const f1 = parseLocalDate(fecha);
    
    // Solo usamos la fecha de respuesta si el estado es final, de lo contrario usamos hoy (reloj corriendo)
    const isResolved = estado === 'Respondido' || estado === 'Cerrado';
    const f2 = (fechaRespuesta && isResolved) ? parseLocalDate(fechaRespuesta) : new Date();
    
    // Nivelamos f2 a la medianoche (00:00:00) para que la resta con f1 (que también es a las 00:00:00) 
    // nos dé días calendario exactos y no fracciones afectadas por la hora actual.
    f2.setHours(0, 0, 0, 0);
    
    const diffTime = f2 - f1;
    const diffDays = Math.round(diffTime / (1000 * 60 * 60 * 24));
    
    if (isResolved) {
      const onTime = diffDays <= SLA_DAYS;
      return { text: `Resuelto en ${diffDays} día(s)`, color: onTime ? '#64744e' : '#d97757' };
    } else {
      if (diffDays > SLA_DAYS) {
        const overdue = diffDays - SLA_DAYS;
        return { text: `Retraso de ${overdue}d (${diffDays}d total)`, color: '#b93535' };
      }
      const remaining = SLA_DAYS - Math.abs(diffDays);
      return { text: `Hace ${Math.abs(diffDays)}d · Quedan ${remaining}d`, color: '#72706b' };
    }
  };

  // Close export menu on outside click
  useEffect(() => {
    const handleClickOutside = (e) => {
      if (exportRef.current && !exportRef.current.contains(e.target)) setShowExportMenu(false);
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // ── Export to Excel ──
  const exportToExcel = () => {
    setShowExportMenu(false);
    const data = filteredRfis.map(r => ({
      'Código': r.codigo,
      'Título': r.titulo || '',
      'Estado': r.estado || 'Emitido',
      'Respuesta': r.respuesta || 'Pendiente',
      'Responsable': r.responsable || '',
      'Fecha': r.fecha || '',
      'Adjuntos': (r.adjuntos || []).map(a => a.name || a).join(', '),
    }));
    const ws = XLSX.utils.json_to_sheet(data);
    // Auto-width columns
    const colKeys = Object.keys(data[0] || {});
    ws['!cols'] = colKeys.map(k => ({ wch: Math.max(k.length, ...data.map(r => String(r[k] || '').length)) + 2 }));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, cfg.plural);
    XLSX.writeFile(wb, `${cfg.singular.replace(/ /g, '_')}_${project.name.replace(/ /g, '_')}_${new Date().toISOString().slice(0,10)}.xlsx`);
  };

  // ── Export to PDF ──
  const exportToPDF = () => {
    setShowExportMenu(false);
    const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
    const pageW = doc.internal.pageSize.getWidth();

    // Header bar
    doc.setFillColor(211, 47, 47);
    doc.rect(0, 0, pageW, 18, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(14);
    doc.setTextColor(255, 255, 255);
    doc.text(`Reporte de ${cfg.plural}`, 14, 12);
    doc.setFontSize(10);
    doc.setFont('helvetica', 'normal');
    doc.text(project.name, pageW - 14, 12, { align: 'right' });

    // Metadata
    doc.setTextColor(100, 100, 100);
    doc.setFontSize(9);
    doc.text(`Fecha de generación: ${new Date().toLocaleDateString('es-PE')}`, 14, 26);
    const aceptados = rfis.filter(r => r.respuesta === 'Aceptado').length;
    const rechazados = rfis.filter(r => r.respuesta === 'Rechazado').length;
    const pendientes = rfis.filter(r => !r.respuesta || r.respuesta === '').length;
    const total = rfis.length;
    if (dashFilter) {
      doc.setTextColor(26, 115, 232);
      doc.text(`Filtro activo: ${dashFilter.type === 'respuesta' ? 'Respuesta' : 'Estado'}: ${dashFilter.value}`, 14, 31);
    }

    // ── DASHBOARD SECTION ──
    const dashY = dashFilter ? 36 : 31;

    // KPI Cards
    const cardW = 42, cardH = 28, cardGap = 6;
    const kpis = [
      { label: 'Aceptados', count: aceptados, rgb: [30, 142, 62], bgRgb: [230, 244, 234] },
      { label: 'Rechazados', count: rechazados, rgb: [217, 48, 37], bgRgb: [252, 232, 230] },
      { label: 'Pendientes', count: pendientes, rgb: [128, 134, 139], bgRgb: [241, 243, 244] },
    ];
    kpis.forEach((kpi, i) => {
      const x = 14 + i * (cardW + cardGap);
      doc.setFillColor(...kpi.bgRgb);
      doc.roundedRect(x, dashY, cardW, cardH, 3, 3, 'F');
      doc.setDrawColor(...kpi.rgb);
      doc.setLineWidth(0.5);
      doc.roundedRect(x, dashY, cardW, cardH, 3, 3, 'S');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(18);
      doc.setTextColor(...kpi.rgb);
      doc.text(String(kpi.count), x + cardW / 2, dashY + 14, { align: 'center' });
      doc.setFontSize(8);
      doc.text(kpi.label, x + cardW / 2, dashY + 21, { align: 'center' });
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7);
      doc.setTextColor(128, 134, 139);
      doc.text(`${total > 0 ? Math.round(kpi.count / total * 100) : 0}%`, x + cardW / 2, dashY + 26, { align: 'center' });
    });

    // Stacked bar
    const barX = 14, barY = dashY + cardH + 4, barW = 3 * cardW + 2 * cardGap, barH = 5;
    doc.setFillColor(241, 243, 244);
    doc.roundedRect(barX, barY, barW, barH, 2, 2, 'F');
    let bOff = 0;
    if (aceptados > 0) { const w = (aceptados / total) * barW; doc.setFillColor(30, 142, 62); doc.rect(barX + bOff, barY, w, barH, 'F'); bOff += w; }
    if (rechazados > 0) { const w = (rechazados / total) * barW; doc.setFillColor(217, 48, 37); doc.rect(barX + bOff, barY, w, barH, 'F'); bOff += w; }

    // Total label
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(100, 100, 100);
    doc.text(`Total ${cfg.singular}: ${total}`, barX + barW + 4, barY + 4);

    // Donut Chart (right side)
    const donutCx = 200, donutCy = dashY + 16, donutR = 14, donutInner = 8;
    const estadoCounts = STATES.map(s => ({ ...s, count: rfis.filter(r => (r.estado || 'Emitido') === s.value).length })).filter(s => s.count > 0);

    // Draw donut arcs
    let angleOff = -Math.PI / 2;
    estadoCounts.forEach(s => {
      const sweep = (s.count / total) * 2 * Math.PI;
      const midAngle = angleOff + sweep / 2;
      // Draw thick arc as a filled wedge
      const steps = Math.max(20, Math.round(sweep * 30));
      const cRgb = s.text;
      // Parse hex color
      const r = parseInt(cRgb.slice(1, 3), 16), g = parseInt(cRgb.slice(3, 5), 16), b = parseInt(cRgb.slice(5, 7), 16);
      doc.setFillColor(r, g, b);
      // Create path points for the arc segment
      const pts = [];
      for (let j = 0; j <= steps; j++) {
        const a = angleOff + (sweep * j) / steps;
        pts.push({ x: donutCx + donutR * Math.cos(a), y: donutCy + donutR * Math.sin(a) });
      }
      for (let j = steps; j >= 0; j--) {
        const a = angleOff + (sweep * j) / steps;
        pts.push({ x: donutCx + donutInner * Math.cos(a), y: donutCy + donutInner * Math.sin(a) });
      }
      // Draw as polygon
      if (pts.length > 2) {
        doc.setFillColor(r, g, b);
        const lines = pts.slice(1).map(p => [p.x, p.y]);
        doc.triangle(pts[0].x, pts[0].y, pts[1].x, pts[1].y, pts[2].x, pts[2].y, 'F');
        // Approximate with small triangles fan
        for (let j = 2; j < pts.length - 1; j++) {
          doc.triangle(pts[0].x, pts[0].y, pts[j].x, pts[j].y, pts[j + 1].x, pts[j + 1].y, 'F');
        }
      }
      angleOff += sweep;
    });

    // Center circle (white)
    doc.setFillColor(255, 255, 255);
    doc.circle(donutCx, donutCy, donutInner - 0.5, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    doc.setTextColor(32, 33, 36);
    doc.text(String(total), donutCx, donutCy + 1.5, { align: 'center' });
    doc.setFontSize(5);
    doc.setTextColor(128, 134, 139);
    doc.text('TOTAL', donutCx, donutCy + 5, { align: 'center' });

    // Legend
    const legX = donutCx + donutR + 6;
    estadoCounts.forEach((s, i) => {
      const ly = dashY + 4 + i * 7;
      const r2 = parseInt(s.text.slice(1, 3), 16), g2 = parseInt(s.text.slice(3, 5), 16), b2 = parseInt(s.text.slice(5, 7), 16);
      doc.setFillColor(r2, g2, b2);
      doc.roundedRect(legX, ly, 4, 4, 1, 1, 'F');
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8);
      doc.setTextColor(80, 80, 80);
      doc.text(`${s.value}: ${s.count} (${Math.round(s.count / total * 100)}%)`, legX + 6, ly + 3.5);
    });

    // Table starts below dashboard
    const startY = barY + barH + 8;
    const tableData = filteredRfis.map(r => [
      r.codigo,
      (r.titulo || '').substring(0, 60),
      r.estado || 'Emitido',
      r.respuesta || 'Pendiente',
      r.responsable || '',
      r.fecha || '',
    ]);

    autoTable(doc, {
      startY,
      head: [['Código', 'Título', 'Estado', 'Respuesta', 'Responsable', 'Fecha']],
      body: tableData,
      theme: 'grid',
      headStyles: { fillColor: [211, 47, 47], textColor: 255, fontStyle: 'bold', fontSize: 9, halign: 'center' },
      bodyStyles: { fontSize: 8, cellPadding: 3 },
      alternateRowStyles: { fillColor: [248, 249, 250] },
      columnStyles: {
        0: { halign: 'center', fontStyle: 'bold', cellWidth: 22 },
        1: { cellWidth: 80 },
        2: { halign: 'center', cellWidth: 28 },
        3: { halign: 'center', cellWidth: 28 },
        4: { cellWidth: 55 },
        5: { halign: 'center', cellWidth: 28 },
      },
      didParseCell: (data) => {
        if (data.section === 'body' && data.column.index === 3) {
          const val = data.cell.raw;
          if (val === 'Aceptado') { data.cell.styles.textColor = [30, 142, 62]; data.cell.styles.fontStyle = 'bold'; }
          else if (val === 'Rechazado') { data.cell.styles.textColor = [217, 48, 37]; data.cell.styles.fontStyle = 'bold'; }
          else { data.cell.styles.textColor = [150, 150, 150]; }
        }
      },
      margin: { left: 14, right: 14 },
    });

    // Footer
    const pageCount = doc.internal.getNumberOfPages();
    for (let i = 1; i <= pageCount; i++) {
      doc.setPage(i);
      doc.setFontSize(8);
      doc.setTextColor(180, 180, 180);
      doc.text(`Página ${i} de ${pageCount}`, pageW - 14, doc.internal.pageSize.getHeight() - 8, { align: 'right' });
      doc.text('VISOR APS — Sistema de Gestión BIM', 14, doc.internal.pageSize.getHeight() - 8);
    }

    doc.save(`${cfg.singular.replace(/ /g, '_')}_${project.name.replace(/ /g, '_')}_${new Date().toISOString().slice(0,10)}.pdf`);
  };

  // SVG icons for file types
  const PdfIcon = () => (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none">
      <rect x="3" y="1" width="18" height="22" rx="2" fill="#B93535" />
      <text x="12" y="15" textAnchor="middle" fill="#fff" fontWeight="bold" fontSize="7" fontFamily="sans-serif">PDF</text>
    </svg>
  );
  const CadIcon = () => (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none">
      <rect x="3" y="1" width="18" height="22" rx="2" fill="#507294" />
      <text x="12" y="15" textAnchor="middle" fill="#fff" fontWeight="bold" fontSize="6" fontFamily="sans-serif">CAD</text>
    </svg>
  );
  const ImgIcon = () => (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none">
      <rect x="3" y="1" width="18" height="22" rx="2" fill="#788C5D" />
      <text x="12" y="15" textAnchor="middle" fill="#fff" fontWeight="bold" fontSize="6" fontFamily="sans-serif">IMG</text>
    </svg>
  );
  const FileIcon = () => (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none">
      <rect x="3" y="1" width="18" height="22" rx="2" fill="#72706b" />
      <text x="12" y="15" textAnchor="middle" fill="#fff" fontWeight="bold" fontSize="6" fontFamily="sans-serif">FILE</text>
    </svg>
  );

  const getMimeIconComponent = (filename) => {
    const ext = filename?.split('.').pop().toLowerCase();
    if (['pdf'].includes(ext)) return <PdfIcon />;
    if (['dwg', 'dxf', 'cad'].includes(ext)) return <CadIcon />;
    if (['jpg', 'png', 'jpeg', 'webp'].includes(ext)) return <ImgIcon />;
    return <FileIcon />;
  };

  const handleAdjuntoClick = async (adj, rfiId, idx) => {
    const key = `${rfiId}-${idx}`;
    setLoadingAdjuntoKey(key);
    // Obtener la URL firmada de Google Cloud segura usando nuestro token
    try {
      // Un adjunto NUEVO abre su versión congelada; uno legacy, lo vivo.
      let url = `${API}/api/docs/signed-url?model_urn=${encodeURIComponent(projectPrefix)}`;
      if (adj.node_id) {
        url += `&id=${adj.node_id}`;
        if (adj.version_id) url += `&version_id=${encodeURIComponent(adj.version_id)}`;
      } else if (adj.id) {
        url += `&id=${adj.id}`;
      } else if (adj.gcs_urn) {
        url += `&urn=${encodeURIComponent(adj.gcs_urn)}`;
      }
      if (adj.node_id || adj.id) url += '&con_version=1';
      
      const res = await apiFetch(url);
      if (res.ok) {
        const data = await res.json();
        if (data.success && data.url) {
          // Abrir ventana flotante en lugar de nueva pestaña
          const etiqueta = adj.version_id
            ? ` · v${adj.version_number || '?'}`
            : (adj.node_id || adj.id ? ' · versión actual' : '');
          // EL NOMBRE VA LIMPIO Y LA ETIQUETA APARTE. Pegar « · versión
          // actual» al nombre rompia la deteccion de tipo, que mira
          // `name.endsWith('.pdf')`: con el sufijo NINGUN pdf de RFI ni de
          // Red Line se previsualizaba -- caian todos en «vista previa no
          // disponible para este tipo de archivo».
          setPreviewFile({ name: (adj.name || ''), etiqueta, url: data.url,
                           nodeId: adj.node_id || adj.id || null,
                           versionId: (adj.node_id && adj.version_id) || null,
                           ...versionesAbiertas(adj.node_id ? adj : null, data) });
        } else {
          toast.error('Error: ' + (data.error || 'No se pudo generar la URL.'));
        }
      } else {
        toast('Permiso denegado o sesión expirada.');
      }
    } catch (err) {
      console.error('Error opening file:', err);
    } finally {
      setLoadingAdjuntoKey(null);
    }
  };

  // --- Handlers ---
  const startEditing = (rfi) => {
    if (!isAdmin) return;
    setEditingId(rfi.id);
    setEditFormData({
      titulo: rfi.titulo || '',
      estado: rfi.estado || 'Emitido',
      responsable: rfi.responsable || '',
      adjuntos: rfi.adjuntos || [],
      respuesta: rfi.respuesta || '',
      fecha: rfi.fecha ? new Date(rfi.fecha).toISOString().slice(0,10) : '',
      fecha_respuesta: rfi.fecha_respuesta ? new Date(rfi.fecha_respuesta).toISOString().slice(0,10) : ''
    });
    setShowResponsableDropdown(false);
  };

  const handleFieldChange = (field, value) => {
    setEditFormData(prev => ({ ...prev, [field]: value }));
  };

  // --- File Linking Modal (usa la API real /api/docs/list) ---
  const openFileSelector = (rfi) => {
    setActiveRfiForLink(rfi);
    setIsSelectorOpen(true);
    setSelectorPath([{ id: null, name: project.name, path: projectPrefix + '/' }]);
    fetchDocsNodes(null, projectPrefix + '/');
  };

  const closeFileSelector = () => {
    setIsSelectorOpen(false);
    setActiveRfiForLink(null);
    setProjectNodes([]);
  };

  const fetchDocsNodes = async (nodeId, path) => {
    setNodesLoading(true);
    try {
      let url = `${API}/api/docs/list?model_urn=${encodeURIComponent(projectPrefix)}`;
      if (nodeId) {
        url += `&id=${nodeId}`;
      }
      if (path) {
        url += `&path=${encodeURIComponent(path)}`;
      }
      const res = await apiFetch(url);
      if (res.ok) {
        const json = await res.json();
        const data = json.data || {};
        const allNodes = [
          ...(data.folders || []).map(f => ({ ...f, _isFolder: true })),
          ...(data.files || []).map(f => ({ ...f, _isFolder: false }))
        ];
        setProjectNodes(allNodes);
      }
    } catch (err) {
      console.error('Error fetching docs nodes:', err);
    }
    setNodesLoading(false);
  };

  const onNodeClick = (node) => {
    if (node._isFolder) {
      const newCrumb = { id: node.id, name: node.name, path: node.fullName || '' };
      setSelectorPath(prev => [...prev, newCrumb]);
      fetchDocsNodes(node.id, node.fullName);
    } else {
      linkSelectedFile(node);
    }
  };

  const navigateBreadcrumb = (idx) => {
    const crumb = selectorPath[idx];
    setSelectorPath(prev => prev.slice(0, idx + 1));
    fetchDocsNodes(crumb.id, crumb.path);
  };

  const linkSelectedFile = async (fileNode) => {
    // SE FIJA LA VERSIÓN, no el documento.
    //
    // Antes se guardaba solo el nodo, o sea «lo que haya hoy en ese fichero»:
    // bastaba con que alguien subiera una revisión para que el RFI —con su
    // número y su veredicto puestos— enseñara otra cosa. Es el mismo defecto
    // que ya se corrigió en las entregas.
    //
    // Los adjuntos legacy (`{id, name, gcs_urn}`) se conservan tal cual y
    // siguen abriendo la versión viva: no se convierten.
    const newAdjunto = cfg.usaDirectorio
      ? { node_id: fileNode.id, version_id: fileNode.current_version_id || null,
          version_number: fileNode.version_number || null,
          name: fileNode.name, rol: 'consulta' }
      : { id: fileNode.id, name: fileNode.name, gcs_urn: fileNode.gcs_urn };

    if (editingId === activeRfiForLink?.id) {
      setEditFormData(prev => ({ ...prev, adjuntos: [...prev.adjuntos, newAdjunto] }));
    } else {
      const newAdjuntosArr = [...(activeRfiForLink.adjuntos || []), newAdjunto];
      setRfis(prev => prev.map(r => r.id === activeRfiForLink.id ? { ...r, adjuntos: newAdjuntosArr } : r));
      try {
        await apiFetch(`${API}/${cfg.endpoint}/${activeRfiForLink.id}`, {
          method: 'PATCH',
          body: JSON.stringify({ adjuntos: newAdjuntosArr })
        });
      } catch (err) { }
    }
    closeFileSelector();
  };

  const removeAdjunto = (idx) => {
    if (editingId) {
      setEditFormData(prev => ({ ...prev, adjuntos: prev.adjuntos.filter((_, i) => i !== idx) }));
    }
  };

  const filteredRfis = rfis.filter(r => {
    const matchesSearch = r.codigo.toLowerCase().includes(searchTerm.toLowerCase()) ||
      (r.titulo || '').toLowerCase().includes(searchTerm.toLowerCase());
    if (!matchesSearch) return false;
    if (!dashFilter) return true;
    if (dashFilter.type === 'respuesta') {
      if (dashFilter.value === 'Pendiente') return !r.respuesta || r.respuesta === '';
      return r.respuesta === dashFilter.value;
    }
    if (dashFilter.type === 'estado') return r.estado === dashFilter.value;
    return true;
  });

  return (
    <div style={{ padding: '0px 24px 16px', flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
      {/* RED LINE ACCENT BAR */}
      <div style={{ height: 3, background: 'linear-gradient(90deg, #b93535, #b93535, #b93535)', borderRadius: '0 0 4px 4px', flexShrink: 0 }} />
      {/* HEADER */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8, paddingTop: 12, backgroundColor: '#fff', paddingBottom: 8, borderBottom: '1px solid #f1f0e8', flexShrink: 0 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <h1 style={{ fontSize: 18, fontWeight: 400, color: '#333330', margin: 0 }}>{`Listado de ${cfg.plural}`}</h1>
          {dashFilter && (
            <span
              onClick={() => setDashFilter(null)}
              style={{ display: 'inline-flex', alignItems: 'center', gap: 6, background: '#f1f0e8', color: '#507294', fontSize: 13, fontWeight: 600, padding: '4px 12px', borderRadius: 6, cursor: 'pointer', transition: 'background 0.15s' }}
              onMouseOver={e => e.currentTarget.style.background = '#c8d8e7'}
              onMouseOut={e => e.currentTarget.style.background = '#f1f0e8'}
            >
              {dashFilter.type === 'respuesta' ? `Respuesta: ${dashFilter.value}` : `Estado: ${dashFilter.value}`}
              <span style={{ fontWeight: 400, fontSize: 14 }}>&times;</span>
            </span>
          )}
        </div>
        <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
          <div style={{ position: 'relative' }}>
            <svg style={{ position: 'absolute', left: 10, top: 8, color: '#72706b' }} width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg>
            <input
              type="text"
              placeholder={`Buscar ${cfg.singular}...`}
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              style={{ padding: '8px 12px 8px 32px', border: '1px solid #e8e6dc', borderRadius: 4, width: 200, fontSize: 14 }}
            />
          </div>
          {isAdmin && (
            <button onClick={createRfi} style={{ background: '#b93535', color: '#fff', border: 'none', padding: '8px 16px', borderRadius: 4, cursor: 'pointer', fontWeight: 500, fontSize: 14, display: 'flex', alignItems: 'center', gap: 6 }}>
              <span>+</span> {`Nuevo ${cfg.singular}`}
            </button>
          )}
          <button onClick={fetchRfis} title="Actualizar" style={{ width: 36, height: 36, background: '#f1f0e8', border: '1px solid #e8e6dc', borderRadius: 4, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#72706b" strokeWidth="2"><path d="M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8" /><path d="M21 3v5h-5" /></svg>
          </button>
          {/* Export Dropdown */}
          <div ref={exportRef} style={{ position: 'relative' }}>
            <button
              onClick={() => setShowExportMenu(!showExportMenu)}
              title="Exportar"
              style={{ width: 36, height: 36, background: '#f1f0e8', border: '1px solid #e8e6dc', borderRadius: 4, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#72706b" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
            </button>
            {showExportMenu && (
              <div style={{ position: 'absolute', right: 0, top: 40, background: '#fff', border: '1px solid #e8e6dc', borderRadius: 8, boxShadow: '0 4px 16px rgba(0,0,0,0.12)', zIndex: 100, minWidth: 180, overflow: 'hidden' }}>
                <button
                  onClick={exportToExcel}
                  style={{ width: '100%', padding: '10px 16px', border: 'none', background: 'none', cursor: 'pointer', fontSize: 14, display: 'flex', alignItems: 'center', gap: 10, color: '#333330', textAlign: 'left' }}
                  onMouseOver={e => e.currentTarget.style.background = '#faf9f5'}
                  onMouseOut={e => e.currentTarget.style.background = 'none'}
                >
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#64744e" strokeWidth="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/></svg>
                  Exportar a Excel
                </button>
                <div style={{ height: 1, background: '#f1f0e8' }} />
                <button
                  onClick={exportToPDF}
                  style={{ width: '100%', padding: '10px 16px', border: 'none', background: 'none', cursor: 'pointer', fontSize: 14, display: 'flex', alignItems: 'center', gap: 10, color: '#333330', textAlign: 'left' }}
                  onMouseOver={e => e.currentTarget.style.background = '#faf9f5'}
                  onMouseOut={e => e.currentTarget.style.background = 'none'}
                >
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#b93535" strokeWidth="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>
                  Exportar a PDF
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* DATA GRID */}
      <div style={{ border: '1px solid #e8e6dc', borderRadius: 8, background: '#fff', overflowX: 'auto', overflowY: 'auto', flex: 1, minHeight: 0 }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: 12, tableLayout: 'fixed' }}>
          <thead style={{ background: '#faf9f5', color: '#52524d', borderBottom: '2px solid #e8e6dc', position: 'sticky', top: 0, zIndex: 2 }}>
            <tr>
              {COL_DEFS.map((col, idx) => (
                <th key={col.key} style={{ padding: '5px 10px', fontWeight: 600, width: colWidths[idx], position: 'relative', textAlign: col.key === 'accion' ? 'center' : 'left', background: '#faf9f5', fontSize: 12 }}>
                  {col.label}
                  <div
                    onMouseDown={(e) => onResizeStart(e, idx)}
                    style={{
                      position: 'absolute', right: 0, top: 0, bottom: 0, width: 6,
                      cursor: 'col-resize', background: 'transparent',
                    }}
                    onMouseOver={e => e.currentTarget.style.background = 'var(--accent)'}
                    onMouseOut={e => e.currentTarget.style.background = 'transparent'}
                  />
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr><td colSpan="8" style={{ textAlign: 'center', padding: 40, color: '#72706b' }}>{`Cargando ${cfg.plural}...`}</td></tr>
            ) : filteredRfis.length === 0 ? (
              <tr><td colSpan="8" style={{ textAlign: 'center', padding: 40, color: '#72706b' }}>{`No se encontraron ${cfg.plural}. Presiona "+ Nuevo ${cfg.singular}" para comenzar.`}</td></tr>
            ) : (
              filteredRfis.map(rfi => {
                const isEditing = editingId === rfi.id;
                const currentEstado = isEditing ? editFormData.estado : rfi.estado;
                const stateStyle = getStateStyle(currentEstado);
                const currentAdjuntos = isEditing ? editFormData.adjuntos : (rfi.adjuntos || []);

                return (
                  // Fragmento: bajo la fila del RFI pueden ir dos filas más --el
                  // aviso del flujo y el historial-- y un `.map` sólo devuelve
                  // un elemento raíz.
                  <React.Fragment key={rfi.id}>
                  <tr style={{ borderBottom: '1px solid #f1f0e8', background: isEditing ? '#f1f0e8' : '#fff', transition: 'background 0.2s' }}>

                    {/* CODIGO */}
                    <td style={{ padding: '3px 10px', fontWeight: 600, color: '#b93535', fontFamily: 'monospace', fontSize: 12 }}>
                      {rfi.codigo}
                    </td>

                    {/* TITULO */}
                    <td style={{ padding: '3px 10px', overflow: 'hidden' }}>
                      {isEditing ? (
                        <input
                          type="text"
                          value={editFormData.titulo}
                          onChange={e => handleFieldChange('titulo', e.target.value)}
                          placeholder={`Escribir título del ${cfg.singular}...`}
                          style={{ width: '100%', padding: '4px 10px', border: '1.5px solid #b93535', borderRadius: 4, outline: 'none', fontSize: 14 }}
                          autoFocus
                        />
                      ) : (
                        <span onClick={() => isAdmin && startEditing(rfi)} style={{ cursor: isAdmin ? 'pointer' : 'default', display: 'block', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          {rfi.titulo || <span style={{ color: '#cccac0', fontStyle: 'italic' }}>Sin título</span>}
                        </span>
                      )}
                    </td>

                    {/* ESTADO — Siempre con badge de color */}
                    <td style={{ padding: '3px 10px' }}>
                      {isEditing ? (
                        <div style={{ position: 'relative' }}>
                          <select
                            value={editFormData.estado}
                            onChange={e => handleFieldChange('estado', e.target.value)}
                            style={{
                              padding: '5px 10px', borderRadius: 6, outline: 'none', cursor: 'pointer', fontWeight: 500, fontSize: 13,
                              border: '1.5px solid #b93535',
                              background: getStateStyle(editFormData.estado).bg,
                              color: getStateStyle(editFormData.estado).text,
                              appearance: 'none', WebkitAppearance: 'none',
                              paddingRight: 24
                            }}
                          >
                            {STATES.map(s => <option key={s.value} value={s.value}>{s.icon} {s.value}</option>)}
                          </select>
                          <span style={{ position: 'absolute', right: 8, top: '50%', transform: 'translateY(-50%)', pointerEvents: 'none', fontSize: 12, color: '#72706b' }}>▼</span>
                        </div>
                      ) : (
                        <div
                          onClick={() => isAdmin && startEditing(rfi)}
                          style={{
                            display: 'inline-flex', alignItems: 'center', gap: 6,
                            background: stateStyle.bg, color: stateStyle.text,
                            padding: '4px 12px', borderRadius: 6, fontWeight: 500, fontSize: 13,
                            cursor: isAdmin ? 'pointer' : 'default', transition: 'all 0.15s'
                          }}
                        >
                          <span style={{ fontSize: 12 }}>{stateStyle.icon}</span>
                          {currentEstado}
                        </div>
                      )}
                    </td>

                    {/* PLAZO — días calendario, y se dice */}
                    {cfg.usaDirectorio && (
                      <td style={{ padding: '3px 10px' }}>
                        {isEditing && puedePasarLaPelota(rfi) ? (
                          <input
                            type="date"
                            value={(editFormData.vence_en || '').slice(0, 10)}
                            onChange={e => handleFieldChange('vence_en', e.target.value || null)}
                            title="Fecha límite"
                            style={{ padding: '4px 6px', border: '1px solid #e8e6dc', borderRadius: 4, fontSize: 13, width: '100%' }}
                          />
                        ) : (
                          // VENCIDO EN ROJO (como en Procore): solo si sigue sin responder. Se
                          // compara el DÍA: lo que vence hoy aún no está vencido.
                          (() => {
                            const resuelto = rfi.estado === 'Respondido' || rfi.estado === 'Cerrado';
                            const dia = (d) => new Date(d).toLocaleDateString('en-CA', { timeZone: 'America/Lima' });
                            const vencido = Boolean(rfi.vence_en) && !resuelto && dia(rfi.vence_en) < dia(Date.now());
                            return (
                              <span style={{ fontSize: 13, color: !rfi.vence_en ? '#cccac0' : vencido ? '#b93535' : '#52524d', fontWeight: vencido ? 600 : 400 }}
                                title={vencido ? 'Vencido' : undefined}>
                                {rfi.vence_en ? new Date(rfi.vence_en).toLocaleDateString() : '—'}
                              </span>
                            );
                          })()
                        )}
                      </td>
                    )}

                    {/* VEREDICTO — sólo lo dicta quien tiene el RFI */}
                    <td style={{ padding: '3px 10px' }}>
                      {isEditing && (!cfg.usaDirectorio || puedeDictarVeredicto(rfi)) ? (
                        <select
                          value={editFormData.respuesta || ''}
                          onChange={e => handleFieldChange('respuesta', e.target.value)}
                          style={{
                            padding: '5px 10px', borderRadius: 4, outline: 'none', cursor: 'pointer', fontSize: 13,
                            border: '1px solid #e8e6dc', width: '100%',
                            background: editFormData.respuesta === 'Aceptado' ? '#e0e3d7' : editFormData.respuesta === 'Rechazado' ? '#fbebeb' : '#fff'
                          }}
                        >
                          <option value="">Pendiente</option>
                          <option value="Aceptado">Aceptado</option>
                          <option value="Rechazado">Rechazado</option>
                        </select>
                      ) : (
                        <span onClick={() => isAdmin && startEditing(rfi)} style={{ 
                          cursor: isAdmin ? 'pointer' : 'default', display: 'inline-block', minHeight: 20, 
                          padding: rfi.respuesta ? '4px 10px' : '0', 
                          borderRadius: 12, fontSize: 13, fontWeight: rfi.respuesta ? 500 : 400,
                          background: rfi.respuesta === 'Aceptado' ? '#e0e3d7' : rfi.respuesta === 'Rechazado' ? '#fbebeb' : 'transparent',
                          color: rfi.respuesta === 'Aceptado' ? '#64744e' : rfi.respuesta === 'Rechazado' ? '#b93535' : '#cccac0',
                        }}>
                          {rfi.respuesta || <span style={{ fontStyle: 'italic' }}>--</span>}
                        </span>
                      )}
                    </td>

                    {/* RESPONSABLE — con dropdown selector */}
                    <td style={{ padding: '3px 10px' }}>
                      {isEditing ? (
                        <div style={{ position: 'relative' }}>
                          <div
                            onClick={() => setShowResponsableDropdown(!showResponsableDropdown)}
                            style={{
                              padding: '5px 10px', border: '1.5px solid #b93535', borderRadius: 4,
                              cursor: 'pointer', fontSize: 14, display: 'flex', alignItems: 'center',
                              justifyContent: 'space-between', minHeight: 30, background: '#fff'
                            }}
                          >
                            <span style={{ color: editFormData.responsable ? '#333330' : '#cccac0' }}>
                              {editFormData.responsable || 'Seleccionar...'}
                            </span>
                            <span style={{ fontSize: 12, color: '#72706b' }}>▼</span>
                          </div>
                          {showResponsableDropdown && (
                            <div style={{
                              position: 'absolute', top: '100%', left: 0, right: 0, zIndex: 100,
                              background: '#fff', border: '1px solid #e8e6dc', borderRadius: 6,
                              boxShadow: '0 4px 12px rgba(0,0,0,0.12)', maxHeight: 220, overflowY: 'auto', marginTop: 4
                            }}>
                              {cfg.usaDirectorio && miembros.map((m) => (
                                <div
                                  key={m.id}
                                  onClick={() => {
                                    // Se manda la IDENTIDAD. El nombre viaja
                                    // sólo como etiqueta visible.
                                    handleFieldChange('responsable_id', m.id);
                                    handleFieldChange('responsable', m.name || m.email);
                                    setShowResponsableDropdown(false);
                                  }}
                                  style={{
                                    padding: '8px 12px', fontSize: 14, cursor: 'pointer',
                                    background: String(editFormData.responsable_id) === String(m.id) ? '#f1f0e8' : '#fff',
                                    borderBottom: '1px solid #f1f0e8'
                                  }}
                                  onMouseOver={e => e.currentTarget.style.background = '#f1f0e8'}
                                  onMouseOut={e => e.currentTarget.style.background = String(editFormData.responsable_id) === String(m.id) ? '#f1f0e8' : '#fff'}
                                >
                                  {m.name || m.email}
                                  {(m.funcion || m.empresa) && (
                                    <span style={{ color: '#72706b', fontSize: 12 }}>
                                      {' · '}{m.funcion || m.empresa}
                                    </span>
                                  )}
                                </div>
                              ))}
                              {cfg.usaDirectorio && !miembros.length && (
                                <div style={{ padding: '10px 12px', fontSize: 13, color: '#72706b' }}>
                                  Esta obra todavía no tiene miembros a los que dirigirlo.
                                </div>
                              )}
                              {!cfg.usaDirectorio && responsableOptions.map((name, i) => (
                                <div
                                  key={i}
                                  onClick={() => { handleFieldChange('responsable', name); setShowResponsableDropdown(false); }}
                                  style={{
                                    padding: '8px 12px', fontSize: 14, cursor: 'pointer',
                                    background: editFormData.responsable === name ? '#f1f0e8' : '#fff',
                                    borderBottom: '1px solid #f1f0e8'
                                  }}
                                  onMouseOver={e => e.currentTarget.style.background = '#f1f0e8'}
                                  onMouseOut={e => e.currentTarget.style.background = editFormData.responsable === name ? '#f1f0e8' : '#fff'}
                                >
                                  {name}
                                </div>
                              ))}
                              {/* ── + Agregar nuevo responsable ──
                                  Sólo sin directorio. Con él, teclear un nombre
                                  suelto es exactamente el defecto que se quita. */}
                              {!cfg.usaDirectorio && (
                              <div style={{ padding: '8px 10px', borderTop: '1px solid #f1f0e8', display: 'flex', gap: 6 }}>
                                <input
                                  type="text"
                                  value={newResponsableName}
                                  onChange={e => setNewResponsableName(e.target.value)}
                                  onKeyDown={e => { if (e.key === 'Enter') addResponsable(); }}
                                  placeholder="Nuevo nombre..."
                                  onClick={e => e.stopPropagation()}
                                  style={{ flex: 1, padding: '4px 8px', border: '1px solid #e8e6dc', borderRadius: 4, fontSize: 13, outline: 'none' }}
                                />
                                <button
                                  onClick={(e) => { e.stopPropagation(); addResponsable(); }}
                                  style={{ background: '#b93535', color: '#fff', border: 'none', borderRadius: 4, padding: '4px 10px', cursor: 'pointer', fontSize: 13, fontWeight: 600 }}
                                >
                                  +
                                </button>
                              </div>
                              )}
                            </div>
                          )}
                        </div>
                      ) : (
                        <span onClick={() => isAdmin && startEditing(rfi)} style={{ cursor: isAdmin ? 'pointer' : 'default', display: 'block', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          {rfi.responsable || <span style={{ color: '#cccac0', fontStyle: 'italic' }}>--</span>}
                        </span>
                      )}
                    </td>

                    {/* FECHA (MINIMALISTA) */}
                    <td style={{ padding: '3px 10px', color: '#333330', fontSize: 12 }}>
                      {isEditing ? (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                          <input 
                            type="date" 
                            title="Fecha de presentación"
                            value={editFormData.fecha || ''} 
                            onChange={e => handleFieldChange('fecha', e.target.value)}
                            style={{ padding: '4px 8px', border: '1px solid #e8e6dc', borderRadius: 4, fontSize: 13, outline: 'none' }}
                          />
                          {(editFormData.estado === 'Respondido' || editFormData.estado === 'Cerrado') && (
                            <input 
                              type="date" 
                              title="Fecha de respuesta"
                              value={editFormData.fecha_respuesta || ''} 
                              onChange={e => handleFieldChange('fecha_respuesta', e.target.value)}
                              style={{ padding: '4px 8px', border: '1px solid #e8e6dc', borderRadius: 4, fontSize: 13, outline: 'none', background: '#f1f0e8' }}
                            />
                          )}
                        </div>
                      ) : (
                        <div>
                          <div style={{ fontWeight: 400 }}>
                            {rfi.fecha ? parseLocalDate(rfi.fecha).toLocaleDateString('es-PE', { day: '2-digit', month: 'short', year: 'numeric' }) : '--'}
                          </div>
                          {rfi.fecha && (
                            <div style={{ fontSize: 12, color: getSlaInfo(rfi.fecha, rfi.fecha_respuesta, rfi.estado)?.color, marginTop: 2 }}>
                              {getSlaInfo(rfi.fecha, rfi.fecha_respuesta, rfi.estado)?.text}
                            </div>
                          )}
                        </div>
                      )}
                    </td>

                    {/* ADJUNTOS (Iconos SVG clickeables para descargar) */}
                    <td style={{ padding: '3px 10px' }}>
                      <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                        {currentAdjuntos.map((aj, idx) => {
                          const adjKey = `${rfi.id}-${idx}`;
                          const isLoadingThis = loadingAdjuntoKey === adjKey;
                          return (
                          <div key={idx} style={{ position: 'relative', cursor: isEditing ? 'default' : 'pointer' }} title={aj.name}>
                            <span 
                              onClick={() => !isEditing && !isLoadingThis && handleAdjuntoClick(aj, rfi.id, idx)}
                              style={{
                                display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                                borderRadius: 4, padding: 2, transition: 'transform 0.15s, box-shadow 0.15s, background 0.15s',
                                transform: isLoadingThis ? 'scale(0.85)' : 'scale(1)',
                                background: isLoadingThis ? '#f1f0e8' : 'transparent',
                                boxShadow: isLoadingThis ? '0 0 0 2px var(--accent)' : 'none',
                                opacity: isLoadingThis ? 0.6 : 1,
                                position: 'relative'
                              }}
                              onMouseOver={e => { if (!isEditing && !isLoadingThis) { e.currentTarget.style.transform = 'scale(1.15)'; e.currentTarget.style.background = '#f1f0e8'; e.currentTarget.style.boxShadow = '0 2px 8px rgba(106, 155, 204,0.25)'; }}}
                              onMouseOut={e => { if (!isLoadingThis) { e.currentTarget.style.transform = 'scale(1)'; e.currentTarget.style.background = 'transparent'; e.currentTarget.style.boxShadow = 'none'; }}}
                              onMouseDown={e => { if (!isEditing) e.currentTarget.style.transform = 'scale(0.85)'; }}
                              onMouseUp={e => { if (!isEditing) e.currentTarget.style.transform = 'scale(1.15)'; }}
                            >
                              {getMimeIconComponent(aj.name)}
                              {isLoadingThis && (
                                <span style={{
                                  position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center',
                                  background: 'rgba(255,255,255,0.7)', borderRadius: 4
                                }}>
                                  <span style={{ width: 14, height: 14, border: '2px solid var(--accent)', borderTop: '2px solid transparent', borderRadius: '50%', animation: 'spin-acc 0.6s linear infinite' }} />
                                </span>
                              )}
                            </span>
                            {isEditing && (
                              <button onClick={() => removeAdjunto(idx)} style={{ position: 'absolute', top: -6, right: -6, background: '#b93535', color: '#fff', borderRadius: '50%', width: 14, height: 14, border: 'none', fontSize: 12, display: 'flex', justifyContent: 'center', alignItems: 'center', cursor: 'pointer' }}>×</button>
                            )}
                          </div>
                          );
                        })}
                        {currentAdjuntos.length === 0 && !isEditing && <span style={{ color: '#cccac0' }}>--</span>}

                        {isEditing && (
                          <button
                            onClick={() => openFileSelector(rfi)}
                            style={{ background: 'none', border: '1px dashed #b93535', color: '#b93535', borderRadius: 4, width: 26, height: 26, display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', fontSize: 16, fontWeight: 300 }}
                            title="Vincular archivo"
                          >
                            +
                          </button>
                        )}
                      </div>
                    </td>

                    {/* ACCIONES */}
                    <td style={{ padding: '3px 10px', textAlign: 'center' }}>
                      {isEditing ? (
                        <div style={{ display: 'flex', gap: 6, justifyContent: 'center' }}>
                          <button onClick={() => saveRfi(rfi.id)} disabled={saving} style={{ background: '#b93535', color: '#fff', border: 'none', padding: '5px 12px', borderRadius: 4, cursor: 'pointer', fontSize: 13, fontWeight: 500 }}>
                            {saving ? '...' : 'Guardar'}
                          </button>
                          <button onClick={cancelEditing} style={{ background: 'none', border: '1px solid #e8e6dc', color: '#72706b', padding: '5px 8px', borderRadius: 4, cursor: 'pointer', fontSize: 13 }}>
                            ✕
                          </button>
                        </div>
                      ) : (
                        isAdmin && (
                          <button onClick={() => startEditing(rfi)} style={{ background: 'none', border: 'none', color: '#72706b', cursor: 'pointer' }} title="Editar">
                            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M12 20h9" /><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z" /></svg>
                          </button>
                        )
                      )}
                    </td>

                  </tr>

                  {/* ── AVISO DEL FLUJO ────────────────────────────────────
                      Una segunda fila bajo el RFI cuando hay algo que decir:
                      que está bloqueado, o que viene del registro anterior y
                      todavía no tiene responsable del sistema. Antes esto no
                      se veía en ninguna parte y el usuario descubría la regla
                      al chocar con un 403. */}
                  {cfg.usaDirectorio && (rfi.flujo === 'BLOQUEADO' || necesitaAdopcion(rfi)) && (
                    <tr>
                      <td colSpan={COL_DEFS.length + 2} style={{ padding: '0 10px 8px' }}>
                        <div role="alert" style={{
                          background: rfi.flujo === 'BLOQUEADO' ? '#fbebeb' : '#faf9f5',
                          border: `1px solid ${rfi.flujo === 'BLOQUEADO' ? '#fbebeb' : '#f9eeda'}`,
                          color: rfi.flujo === 'BLOQUEADO' ? '#993458' : '#9e5943',
                          borderRadius: 6, padding: '8px 11px', fontSize: 13
                        }}>
                          {necesitaAdopcion(rfi) ? (
                            <>
                              <b>Viene del registro anterior.</b> Su responsable es
                              sólo el texto «{rfi.responsable || '—'}». Asigna a un
                              miembro de la obra antes de responderlo o cerrarlo.
                              {rfi.responsable && (
                                <div style={{ marginTop: 4, opacity: .8 }}>
                                  El texto original se conserva en el registro.
                                </div>
                              )}
                            </>
                          ) : (
                            <><b>Este {cfg.singular} no puede avanzar.</b>{rfi.flujo_motivo ? ` ${rfi.flujo_motivo}` : ''}</>
                          )}
                        </div>
                      </td>
                    </tr>
                  )}

                  {/* ── HISTORIAL ──────────────────────────────────────────
                      Quién lo asignó, quién lo respondió y con qué veredicto,
                      quién lo cerró. Se muestra al editar, que es cuando
                      alguien está mirando de cerca. */}
                  {cfg.usaDirectorio && isEditing && (rfi.historial || []).length > 0 && (
                    <tr>
                      <td colSpan={COL_DEFS.length + 2} style={{ padding: '0 10px 10px' }}>
                        <div style={{ background: '#faf9f5', border: '1px solid #f1f0e8', borderRadius: 6, padding: '8px 11px' }}>
                          <div style={{ fontSize: 12, fontWeight: 700, color: '#52524d', letterSpacing: '.3px', textTransform: 'uppercase', marginBottom: 6 }}>
                            Historial
                          </div>
                          {(rfi.historial || []).map((h, i) => (
                            <div key={i} style={{ fontSize: 13, color: '#52524d', padding: '2px 0' }}>
                              <span style={{ color: '#72706b' }}>
                                {h.at ? new Date(h.at).toLocaleString() : ''}
                              </span>
                              {' · '}<b>{h.by || '—'}</b>{' · '}
                              {ETIQUETA_EVENTO[h.event] || h.event}
                              {h.veredicto ? ` (${h.veredicto})` : ''}
                              {h.a_nombre ? ` → ${h.a_nombre}` : ''}
                              {h.responsable_texto ? ` — venía de «${h.responsable_texto}»` : ''}
                            </div>
                          ))}
                        </div>
                      </td>
                    </tr>
                  )}
                  </React.Fragment>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* ── DASHBOARD DE ESTADO RED LINE — Enterprise Edition ── */}
      {!loading && rfis.length > 0 && (() => {
        const aceptados = rfis.filter(r => r.respuesta === 'Aceptado').length;
        const rechazados = rfis.filter(r => r.respuesta === 'Rechazado').length;
        const pendientes = rfis.filter(r => !r.respuesta || r.respuesta === '').length;
        const total = rfis.length;

        const estadoCounts = STATES.map(s => ({
          ...s,
          count: rfis.filter(r => r.estado === s.value).length
        })).filter(s => s.count > 0);

        const radius = 58;
        const circumference = 2 * Math.PI * radius;
        let offset = 0;

        // ── Tendencia de Resolución (datos) ──
        const calcDays = (fechaStr, fechaRespStr, est) => {
          if (!fechaStr) return null;
          const f1 = parseLocalDate(fechaStr);
          const isRes = est === 'Respondido' || est === 'Cerrado';
          const f2 = (fechaRespStr && isRes) ? parseLocalDate(fechaRespStr) : new Date();
          f2.setHours(0, 0, 0, 0);
          return Math.round((f2 - f1) / (1000 * 60 * 60 * 24));
        };
        const MN = ['Ene','Feb','Mar','Abr','May','Jun','Jul','Ago','Sep','Oct','Nov','Dic'];
        const resolvedRfis = rfis.filter(r => (r.estado === 'Respondido' || r.estado === 'Cerrado') && r.fecha);
        const mMap = {};
        resolvedRfis.forEach(r => {
          const d = parseLocalDate(r.fecha);
          const k = `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}`;
          const days = calcDays(r.fecha, r.fecha_respuesta, r.estado);
          if (days !== null && days >= 0) {
            if (!mMap[k]) mMap[k] = { total: 0, count: 0 };
            mMap[k].total += days; mMap[k].count += 1;
          }
        });
        const trendData = Object.keys(mMap).sort().map(k => ({
          month: k, label: MN[parseInt(k.split('-')[1]) - 1] + ' ' + k.split('-')[0].slice(2),
          avg: Math.round(mMap[k].total / mMap[k].count * 10) / 10, count: mMap[k].count,
          projected: false
        }));

        // ── Proyección: agregar 2 meses futuros con regresión lineal ──
        if (trendData.length >= 2) {
          const last3 = trendData.slice(-3);
          const slope = last3.length >= 2
            ? (last3[last3.length-1].avg - last3[0].avg) / (last3.length - 1)
            : 0;
          const lastAvg = trendData[trendData.length - 1].avg;
          const lastKey = trendData[trendData.length - 1].month;
          for (let f = 1; f <= 2; f++) {
            const [ly, lm] = lastKey.split('-').map(Number);
            const nm = lm + f > 12 ? (lm + f - 12) : lm + f;
            const ny = lm + f > 12 ? ly + 1 : ly;
            const projAvg = Math.max(0, Math.round((lastAvg + slope * f) * 10) / 10);
            trendData.push({
              month: `${ny}-${String(nm).padStart(2,'0')}`,
              label: MN[nm - 1] + ' ' + String(ny).slice(2),
              avg: projAvg, count: 0, projected: true
            });
          }
        }

        const tW = 440, tH = 130, tPL = 30, tPR = 10, tPT = 16, tPB = 22;
        const tAW = tW - tPL - tPR, tAH = tH - tPT - tPB;
        const tMax = trendData.length > 0 ? Math.max(...trendData.map(d => d.avg), 1) : 1;
        const tPts = trendData.map((d, i) => ({
          x: tPL + (trendData.length > 1 ? (i / (trendData.length - 1)) * tAW : tAW / 2),
          y: tPT + tAH - (d.avg / tMax) * tAH, ...d
        }));
        const realPts = tPts.filter(p => !p.projected);
        const projPts = tPts.filter(p => p.projected);
        const tLine = realPts.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x},${p.y}`).join(' ');
        const tArea = realPts.length > 0 ? `${tLine} L${realPts[realPts.length-1].x},${tPT+tAH} L${realPts[0].x},${tPT+tAH} Z` : '';
        const projLine = realPts.length > 0 && projPts.length > 0
          ? `M${realPts[realPts.length-1].x},${realPts[realPts.length-1].y} ${projPts.map(p => `L${p.x},${p.y}`).join(' ')}`
          : '';

        const kpiCards = [
          {
            label: 'Aceptados', filterValue: 'Aceptado', count: aceptados, color: '#64744e', bg: 'linear-gradient(135deg, #e0e3d7 0%, #e0e3d7 100%)', border: '#e0e3d7',
            icon: <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#64744e" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>
          },
          {
            label: 'Rechazados', filterValue: 'Rechazado', count: rechazados, color: '#b93535', bg: 'linear-gradient(135deg, #fbebeb 0%, #fbebeb 100%)', border: '#fbebeb',
            icon: <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#b93535" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/></svg>
          },
          {
            label: 'Pendientes', filterValue: 'Pendiente', count: pendientes, color: '#72706b', bg: 'linear-gradient(135deg, #f1f0e8 0%, #f1f0e8 100%)', border: '#e8e6dc',
            icon: <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#72706b" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>
          },
        ];

        return (
          <div style={{ marginTop: 6, display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, alignItems: 'start', flexShrink: 0 }}>

            {/* LEFT: KPI Cards */}
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 4, marginBottom: 4 }}>
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#52524d" strokeWidth="2"><rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="14" y="14" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/></svg>
                <span style={{ fontSize: 12, fontWeight: 600, color: '#52524d', letterSpacing: '0.3px', textTransform: 'uppercase' }}>Respuestas</span>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 4 }}>
                {kpiCards.map(card => {
                  const isActive = dashFilter?.type === 'respuesta' && dashFilter.value === card.filterValue;
                  return (
                    <div
                      key={card.label}
                      onClick={() => setDashFilter(isActive ? null : { type: 'respuesta', value: card.filterValue })}
                      style={{
                        background: card.bg, borderRadius: 6, padding: '5px 4px', textAlign: 'center',
                        border: isActive ? `2.5px solid ${card.color}` : `1px solid ${card.border}`,
                        cursor: 'pointer', userSelect: 'none',
                        boxShadow: isActive ? `0 0 0 3px ${card.color}22` : '0 1px 3px rgba(0,0,0,0.04)',
                        transition: 'box-shadow 0.2s, transform 0.2s, border 0.2s',
                        transform: isActive ? 'translateY(-2px)' : 'none',
                      }}
                      onMouseOver={e => { if (!isActive) { e.currentTarget.style.boxShadow = '0 4px 14px rgba(0,0,0,0.1)'; e.currentTarget.style.transform = 'translateY(-2px)'; } }}
                      onMouseOut={e => { if (!isActive) { e.currentTarget.style.boxShadow = '0 1px 3px rgba(0,0,0,0.04)'; e.currentTarget.style.transform = 'translateY(0)'; } }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'center', marginBottom: 2, opacity: 0.85 }}>{card.icon}</div>
                      <div style={{ fontSize: 18, fontWeight: 800, color: card.color, lineHeight: 1 }}>{card.count}</div>
                      <div style={{ fontSize: 12, color: card.color, fontWeight: 600, marginTop: 2, letterSpacing: '0.3px' }}>{card.label}</div>
                      <div style={{ fontSize: 12, color: '#72706b', marginTop: 0, fontWeight: 500 }}>{total > 0 ? Math.round(card.count/total*100) : 0}%</div>
                    </div>
                  );
                })}
              </div>

              <div style={{ marginTop: 4, background: '#fff', borderRadius: 6, padding: '4px 10px', border: '1px solid #e8e6dc' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 2 }}>
                  <span style={{ fontSize: 12, color: '#72706b', fontWeight: 500, textTransform: 'uppercase', letterSpacing: '0.5px' }}>{`Total ${cfg.singular}`}</span>
                  <span style={{ fontSize: 14, fontWeight: 800, color: '#141413' }}>{total}</span>
                </div>
                <div style={{ display: 'flex', borderRadius: 4, overflow: 'hidden', height: 6, background: '#f1f0e8' }}>
                  {aceptados > 0 && <div title={`Aceptados: ${aceptados}`} style={{ width: `${aceptados/total*100}%`, background: '#64744e', transition: 'width 0.6s ease' }} />}
                  {rechazados > 0 && <div title={`Rechazados: ${rechazados}`} style={{ width: `${rechazados/total*100}%`, background: '#b93535', transition: 'width 0.6s ease' }} />}
                  {pendientes > 0 && <div title={`Pendientes: ${pendientes}`} style={{ width: `${pendientes/total*100}%`, background: '#e8e6dc', transition: 'width 0.6s ease' }} />}
                </div>
              </div>
            </div>

            {/* RIGHT: Tendencia de Resolución */}
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 4, marginBottom: 4 }}>
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#52524d" strokeWidth="2">
                  <polyline points="22 12 18 12 15 21 9 3 6 12 2 12"/>
                </svg>
                <span style={{ fontSize: 12, fontWeight: 600, color: '#52524d', letterSpacing: '0.3px', textTransform: 'uppercase' }}>Tendencia de Resolución</span>
              </div>
              <div style={{ background: '#fff', borderRadius: 6, padding: '4px 6px', border: '1px solid #e8e6dc' }}>
                {trendData.filter(d => !d.projected).length < 2 ? (
                  <div style={{ height: 60, display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#72706b', fontSize: 12, fontStyle: 'italic' }}>
                    Se necesitan al menos 2 meses con datos.
                  </div>
                ) : (
                  <svg width="100%" viewBox={`0 0 ${tW} ${tH}`} style={{ display: 'block' }}>
                    <defs>
                      <linearGradient id="trendGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#b93535" stopOpacity="0.18"/>
                        <stop offset="100%" stopColor="#b93535" stopOpacity="0.01"/>
                      </linearGradient>
                    </defs>
                    {[0, 0.5, 1].map((pct, i) => {
                      const gy = tPT + tAH - pct * tAH;
                      return (
                        <g key={i}>
                          <line x1={tPL} y1={gy} x2={tW - tPR} y2={gy} stroke="#f1f0e8" strokeWidth="1"/>
                          <text x={tPL - 4} y={gy + 3} textAnchor="end" fill="#b0aea5" fontSize="9">{Math.round(tMax * pct)}d</text>
                        </g>
                      );
                    })}
                    {/* Area fill (real data only) */}
                    <path d={tArea} fill="url(#trendGrad)"/>
                    {/* Real line */}
                    <path d={tLine} fill="none" stroke="#b93535" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
                    {/* Projected line (dashed) */}
                    {projLine && <path d={projLine} fill="none" stroke="#f9eeda" strokeWidth="1.5" strokeDasharray="4 3" strokeLinecap="round"/>}
                    {/* Real points */}
                    {realPts.map((p, i) => (
                      <g key={`r${i}`}>
                        <circle cx={p.x} cy={p.y} r="4" fill="#fff" stroke="#b93535" strokeWidth="2"/>
                        <text x={p.x} y={p.y - 8} textAnchor="middle" fill="#b93535" fontSize="9" fontWeight="700">{p.avg}d</text>
                        <text x={p.x} y={tH - 2} textAnchor="middle" fill="#72706b" fontSize="8">{p.label}</text>
                        <rect x={p.x - 16} y={tPT} width="32" height={tAH + tPB} fill="transparent" style={{ cursor: 'pointer' }}>
                          <title>{p.label}: {p.avg} día(s) — {p.count} {cfg.singular}(s)</title>
                        </rect>
                      </g>
                    ))}
                    {/* Projected points */}
                    {projPts.map((p, i) => (
                      <g key={`p${i}`}>
                        <circle cx={p.x} cy={p.y} r="2.5" fill="#fff" stroke="#f9eeda" strokeWidth="1.5" strokeDasharray="2 1"/>
                        <text x={p.x} y={p.y - 8} textAnchor="middle" fill="#f9eeda" fontSize="9" fontWeight="600">{p.avg}d</text>
                        <text x={p.x} y={tH - 2} textAnchor="middle" fill="#b0aea5" fontSize="8" fontStyle="italic">{p.label}</text>
                        <rect x={p.x - 16} y={tPT} width="32" height={tAH + tPB} fill="transparent" style={{ cursor: 'pointer' }}>
                          <title>{p.label}: Proyección {p.avg} día(s)</title>
                        </rect>
                      </g>
                    ))}

                  </svg>
                )}

              </div>
            </div>

          </div>
        );
      })()}


      {/* --- MODAL: PREVIEW ADJUNTO (Ventana Flotante) --- */}
      {previewFile && (() => {
        const lowerName = previewFile.name.toLowerCase();
        const isPdf = lowerName.endsWith('.pdf');
        const isImage = ['.jpg', '.jpeg', '.png', '.gif', '.webp', '.svg'].some(ext => lowerName.endsWith(ext));
        const isVideo = ['.mp4', '.webm', '.ogg'].some(ext => lowerName.endsWith(ext));


        return (
          <div
            style={{
              position: 'fixed', top: 0, left: 0, right: 0, bottom: 0,
              background: 'rgba(0,0,0,0.6)', backdropFilter: 'blur(4px)',
              zIndex: 10000, display: 'flex', alignItems: 'center', justifyContent: 'center',
              animation: 'fadeInOverlay 0.2s ease'
            }}
            onClick={(e) => { if (e.target === e.currentTarget) setPreviewFile(null); }}
          >
            <div style={{
              background: '#fff', borderRadius: 12, width: '85vw', height: '85vh',
              maxWidth: 1200, maxHeight: 900,
              display: 'flex', flexDirection: 'column',
              boxShadow: '0 20px 60px rgba(0,0,0,0.3), 0 0 0 1px rgba(0,0,0,0.05)',
              overflow: 'hidden',
              animation: 'scaleInModal 0.25s ease'
            }}>
              {/* Header */}
              <div style={{
                display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                padding: '12px 20px', background: '#141413', color: '#fff', flexShrink: 0
              }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  {isPdf && <PdfIcon />}
                  {isImage && <ImgIcon />}
                  {isVideo && (
                    <svg width="22" height="22" viewBox="0 0 24 24" fill="none">
                      <rect x="3" y="1" width="18" height="22" rx="2" fill="#507294" />
                      <text x="12" y="15" textAnchor="middle" fill="#fff" fontWeight="bold" fontSize="6" fontFamily="sans-serif">VID</text>
                    </svg>
                  )}
                  {!isPdf && !isImage && !isVideo && <FileIcon />}
                  <span style={{ fontSize: 14, fontWeight: 500, maxWidth: 500, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {previewFile.name}
                    {/* La version se ve, pero NO forma parte del nombre: el
                        tipo de archivo se detecta por la extension. */}
                    {previewFile.etiqueta && (
                      <span style={{ color: '#72706b', fontWeight: 400 }}>{previewFile.etiqueta}</span>
                    )}
                  </span>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <a
                    href={previewFile.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    title="Abrir en pestaña nueva"
                    style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: 32, height: 32, borderRadius: 6, background: '#333330', color: '#e8e6dc', textDecoration: 'none', transition: 'background 0.2s' }}
                    onMouseOver={e => e.currentTarget.style.background = '#52524d'}
                    onMouseOut={e => e.currentTarget.style.background = '#333330'}
                  >
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/></svg>
                  </a>
                  <a
                    href={previewFile.url}
                    download={previewFile.name}
                    title="Descargar"
                    style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: 32, height: 32, borderRadius: 6, background: '#333330', color: '#e8e6dc', textDecoration: 'none', transition: 'background 0.2s' }}
                    onMouseOver={e => e.currentTarget.style.background = '#52524d'}
                    onMouseOut={e => e.currentTarget.style.background = '#333330'}
                  >
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><path d="M19 9h-4V3H9v6H5l7 7 7-7zM5 18v2h14v-2H5z"/></svg>
                  </a>
                  <button
                    onClick={() => setPreviewFile(null)}
                    title="Cerrar"
                    style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: 32, height: 32, borderRadius: 6, background: '#333330', color: '#fff', border: 'none', cursor: 'pointer', fontSize: 18, fontWeight: 300, transition: 'background 0.2s' }}
                    onMouseOver={e => e.currentTarget.style.background = '#b93535'}
                    onMouseOut={e => e.currentTarget.style.background = '#333330'}
                  >
                    ✕
                  </button>
                </div>
              </div>

              {/* Content */}
              <div style={{ flex: 1, position: 'relative', background: '#f1f0e8', overflow: 'hidden' }}>
                {isPdf && (
                  <PDFViewer url={previewFile.url} fileName={previewFile.name}
                    nodeId={previewFile.nodeId || null} versionId={previewFile.versionId || null} projectPrefix={projectPrefix}
                    versionDeLasMarcas={previewFile.version || null} versionVigente={previewFile.vigente || null} />
                )}
                {isImage && (
                  <div style={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 24 }}>
                    <img src={previewFile.url} alt={previewFile.name} style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain', borderRadius: 8, boxShadow: '0 4px 20px rgba(0,0,0,0.15)' }} />
                  </div>
                )}
                {isVideo && (
                  <div style={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#000' }}>
                    <video controls autoPlay style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain' }}>
                      <source src={previewFile.url} type={`video/${lowerName.split('.').pop()}`} />
                    </video>
                  </div>
                )}
                {!isPdf && !isImage && !isVideo && (
                  <div style={{ width: '100%', height: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 16 }}>
                    <svg width="64" height="64" viewBox="0 0 24 24" fill="#cccac0"><path d="M14 2H6c-1.1 0-1.99.9-1.99 2L4 20c0 1.1.89 2 1.99 2h12c1.1 0 2-.9 2-2V8l-6-6zm2 16H8v-2h8v2zm0-4H8v-2h8v2zm-3-5V3.5L18.5 9H13z"/></svg>
                    <p style={{ color: '#72706b', fontSize: 14, margin: 0 }}>Vista previa no disponible para este tipo de archivo.</p>
                    <a href={previewFile.url} target="_blank" rel="noopener noreferrer" style={{ background: '#b93535', color: '#fff', padding: '10px 24px', borderRadius: 8, textDecoration: 'none', fontWeight: 500, fontSize: 14 }}>Descargar Archivo</a>
                  </div>
                )}
              </div>
            </div>
          </div>
        );
      })()}

      {/* --- MODAL: BROWSE FILES FROM DOCS --- */}
      {isSelectorOpen && (
        <div style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(0,0,0,0.5)', zIndex: 9999, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <div style={{ background: '#fff', borderRadius: 12, width: 600, maxHeight: '80vh', display: 'flex', flexDirection: 'column', boxShadow: '0 10px 30px rgba(0,0,0,0.2)' }}>

            <div style={{ padding: '16px 24px', borderBottom: '1px solid #f1f0e8', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3 style={{ margin: 0, fontSize: 16, fontWeight: 500 }}>Vincular Archivo del Proyecto</h3>
              <button onClick={closeFileSelector} style={{ background: 'none', border: 'none', cursor: 'pointer', fontSize: 22, color: '#72706b' }}>&times;</button>
            </div>

            {/* Breadcrumbs */}
            <div style={{ padding: '10px 24px', background: '#faf9f5', borderBottom: '1px solid #f1f0e8', display: 'flex', gap: 6, alignItems: 'center', fontSize: 14, flexWrap: 'wrap' }}>
              {selectorPath.map((crumb, idx) => (
                <React.Fragment key={idx}>
                  <span
                    onClick={() => navigateBreadcrumb(idx)}
                    style={{ cursor: 'pointer', color: idx === selectorPath.length - 1 ? '#333330' : 'var(--accent)', fontWeight: idx === selectorPath.length - 1 ? 600 : 400 }}
                  >
                    {crumb.name}
                  </span>
                  {idx < selectorPath.length - 1 && <span style={{ color: '#cccac0' }}>/</span>}
                </React.Fragment>
              ))}
            </div>

            {/* File List */}
            <div style={{ flex: 1, overflowY: 'auto', padding: 0, minHeight: 200, maxHeight: 400 }}>
              {nodesLoading ? (
                <div style={{ textAlign: 'center', padding: 40, color: '#72706b' }}>Cargando carpetas...</div>
              ) : projectNodes.length === 0 ? (
                <div style={{ textAlign: 'center', padding: 40, color: '#72706b' }}>Carpeta vacía</div>
              ) : (
                <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
                  {projectNodes.map(node => (
                    <li
                      key={node.id}
                      onClick={() => onNodeClick(node)}
                      style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '10px 24px', borderBottom: '1px solid #f1f0e8', cursor: 'pointer', transition: 'background 0.15s' }}
                      onMouseOver={e => e.currentTarget.style.background = '#f1f0e8'}
                      onMouseOut={e => e.currentTarget.style.background = 'none'}
                    >
                      {node._isFolder ? (
                        <svg width="20" height="20" viewBox="0 0 24 24" fill="#f9eeda"><path d="M10 4H4c-1.1 0-1.99.9-1.99 2L2 18c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V8c0-1.1-.9-2-2-2h-8l-2-2z" /></svg>
                      ) : (
                        getMimeIconComponent(node.name)
                      )}
                      <span style={{ fontSize: 14, color: '#333330', flex: 1 }}>{node.name}</span>
                      {!node._isFolder && (
                        <span style={{ fontSize: 12, color: '#b93535', fontWeight: 500 }}>Seleccionar</span>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </div>

          </div>
        </div>
      )}

    </div>
  );
};

export default IssueModule;
