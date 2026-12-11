// PREGUNTAR · pestaña «Referencias» (10-dic-2026, docs/visor/91; diseño en docs/visor/88). Lo que el frente sabe y
// se edita sin programar:
//   · el ESTÁNDAR de parámetros: se sube un Excel (Categoría · Parámetro · Obligatorio · Valores admitidos), se ve
//     regla a regla, se quitan o añaden reglas aquí, y se baja otra vez a Excel para editarlo allí;
//   · los SINÓNIMOS de obra («zapatas» → Cimentación estructural), del Excel o a mano;
//   · las frases que acabaron en «no entendí», para enseñarlas; y las APRENDIDAS («frase → ficha»), para borrarlas o
//     cambiarlas.
// Se guarda para el equipo del frente si el servidor tiene la migración 55 (lib/preguntar/servidorDelFrente.js, doc 91
// §4): entonces solo el administrador de la obra lo cambia y el estándar tiene versiones que se pueden restaurar. Si no,
// en este navegador (lib/preguntar/almacenDelFrente.js).

import React, { useMemo, useRef, useState } from 'react';
import { leerLibroDeEstandar, plantillaDeEstandar, resolverSinonimos, VERSION_DE_ESTANDAR } from '../lib/preguntar/estandar.js';

const fecha = iso => (iso ? new Date(iso).toLocaleDateString('es-PE', { day: 'numeric', month: 'short', year: 'numeric' }) : '');
const nombreCorto = k => String(k).split('::').pop();

async function leerExcel(archivo) {
    const XLSX = await import('xlsx');
    const libro = XLSX.read(await archivo.arrayBuffer());
    return Object.fromEntries(libro.SheetNames.map(n => [n, XLSX.utils.sheet_to_json(libro.Sheets[n], { header: 1, defval: '', raw: false })]));
}
async function bajarExcel(hojas, nombre) {
    const XLSX = await import('xlsx');
    const libro = XLSX.utils.book_new();
    for (const [n, filas] of Object.entries(hojas)) XLSX.utils.book_append_sheet(libro, XLSX.utils.aoa_to_sheet(filas), n.slice(0, 31));
    XLSX.writeFile(libro, nombre);
}

/**
 * @param {object} p
 * @param {string} p.frente
 * @param {string[]} p.categorias          categorías del frente (para los sinónimos y la lista de ayuda)
 * @param {string[]} p.columnas            columnas del frente («Grupo::Nombre»)
 * @param {object|null} p.estandar         { version, reglas, archivo, fecha }
 * @param {Object<string,string[]>} p.sinonimos
 * @param {object[]} p.noEntendidas        [{ frase, veces, ultima, dudas }]
 * @param {object} p.aprendidas            { clave: { frase, ficha, entendi, como?, fecha } }
 * @param {Function} p.alCambiar           (tipo, valor) → guarda
 * @param {Function} p.ensenar             (frase, comoSeDice) → { ok, motivo? }
 * @param {Function} p.preguntar           (frase) → la pregunta en la conversación
 */
const NOMBRE_DEL_TIPO = { estandar: 'el estándar', sinonimos: 'los sinónimos', aprendidas: 'las frases aprendidas' };

export default function PreguntarReferencias({ frente, categorias, columnas, estandar, sinonimos, noEntendidas, aprendidas, alCambiar, ensenar, preguntar,
    claude = null, cambiarClaude = null,
    equipo = { modo: 'navegador', aviso: '', puedeEditar: true, versiones: {}, error: '', pendientes: [] } }) {
    const delEquipo = equipo.modo === 'equipo';
    const dondeSeGuarda = delEquipo ? 'guardado para el equipo' : 'guardado en este navegador';
    const versionesDelEstandar = (equipo.versiones?.estandar || []).filter(v => !v.vigente);
    const [lectura, setLectura] = useState(null);   // { archivo, avisos, motivo } de la última subida
    const [nueva, setNueva] = useState({ categoria: '', parametro: '', obligatorio: true, admitidos: '' });
    const [sin, setSin] = useState({ palabra: '', categoria: '' });
    const [ensenando, setEnsenando] = useState(null);   // { frase, como, motivo }
    const [cambiando, setCambiando] = useState(null);   // { frase, nueva }
    const archivo = useRef(null);
    const reglas = estandar?.reglas || [];
    const nombresDeColumna = useMemo(() => [...new Set(columnas.map(nombreCorto))].sort((a, b) => a.localeCompare(b, 'es')), [columnas]);

    const subir = async (f) => {
        if (!f) return;
        try {
            const r = leerLibroDeEstandar(await leerExcel(f), { frente: [frente] });
            const avisos = [...(r.estandar?.avisos || [])];
            if (r.estandar?.rotulos) avisos.unshift(`Hoja «${r.hojaDeEstandar}»: ${Object.values(r.estandar.rotulos).join(', ')}.`);
            if (r.estandar?.ok) alCambiar('estandar', { version: VERSION_DE_ESTANDAR, reglas: r.estandar.reglas, archivo: f.name, hoja: r.hojaDeEstandar, fecha: new Date().toISOString() });
            if (r.sinonimos?.ok) {
                const { sinonimos: nuevos, sinResolver } = resolverSinonimos(r.sinonimos.sinonimos, categorias);
                const juntos = { ...sinonimos };
                for (const [k, v] of Object.entries(nuevos)) juntos[k] = [...new Set([...(juntos[k] || []), ...v])];
                alCambiar('sinonimos', juntos);
                const n = Object.keys(nuevos).length;
                avisos.push(`Hoja «${r.hojaDeSinonimos}»: ${n} ${n === 1 ? 'sinónimo' : 'sinónimos'}.`, ...r.sinonimos.avisos);
                if (sinResolver.length) avisos.push(`Sinónimos con una categoría que este frente no tiene: ${sinResolver.join('; ')}.`);
            }
            setLectura({ archivo: f.name, avisos, motivo: r.estandar?.ok ? null : r.estandar?.motivo || 'El libro no tiene una hoja de estándar.' });
        } catch (e) {
            setLectura({ archivo: f.name, avisos: [], motivo: `No pude leer el Excel: ${e?.message || e}` });
        }
    };
    const actuales = () => ({
        'Estándar': [['Frente', 'Categoría', 'Parámetro', 'Obligatorio', 'Valores admitidos o patrón'],
            ...reglas.map(r => [frente || '', r.categoria, r.parametro, r.obligatorio ? 'Sí' : 'No', r.patron ?? (r.admitidos || []).join('; ')])],
        'Sinónimos': [['Palabra', 'Categoría'], ...Object.entries(sinonimos).flatMap(([p, vs]) => vs.map(v => [p, v]))],
    });
    const quitarRegla = i => alCambiar('estandar', reglas.length > 1 ? { ...estandar, reglas: reglas.filter((_, j) => j !== i), fecha: new Date().toISOString() } : null);
    const anadirRegla = () => {
        if (!nueva.parametro.trim()) return;
        const t = nueva.admitidos.trim();
        const patron = t && (t.startsWith('^') || t.endsWith('$')) ? t : null;
        if (patron) { try { new RegExp(patron); } catch { setLectura({ archivo: null, avisos: [], motivo: `El patrón «${t}» no es válido.` }); return; } }
        const regla = { fila: null, categoria: nueva.categoria.trim() || 'Todas', parametro: nueva.parametro.trim(), obligatorio: nueva.obligatorio,
            admitidos: t && !patron ? t.split(t.includes(';') ? ';' : ',').map(s => s.trim()).filter(Boolean) : null, patron };
        alCambiar('estandar', { version: VERSION_DE_ESTANDAR, archivo: estandar?.archivo ?? null, hoja: estandar?.hoja ?? null, ...estandar,
            reglas: [...reglas, regla], fecha: new Date().toISOString() });
        setNueva({ categoria: '', parametro: '', obligatorio: true, admitidos: '' });
    };
    const quitarSinonimo = (p, v) => {
        const resto = (sinonimos[p] || []).filter(x => x !== v);
        const { [p]: _fuera, ...otros } = sinonimos;
        alCambiar('sinonimos', resto.length ? { ...otros, [p]: resto } : otros);
    };
    const anadirSinonimo = () => {
        const p = sin.palabra.trim().toLowerCase();
        if (!p || !sin.categoria) return;
        alCambiar('sinonimos', { ...sinonimos, [p]: [...new Set([...(sinonimos[p] || []), sin.categoria])] });
        setSin({ palabra: '', categoria: '' });
    };
    const listaDeAprendidas = Object.values(aprendidas || {}).sort((a, b) => String(b.fecha).localeCompare(String(a.fecha)));

    return (
        <div className={`preguntar-lista preguntar-referencias${equipo.puedeEditar ? '' : ' pref-solo-lectura'}`}>
            <style>{CSS}</style>
            {(equipo.aviso || equipo.error) && (
                <div className={`pref-lectura${equipo.error ? ' pref-error' : ''}`}>
                    {equipo.aviso && <p>{equipo.aviso}</p>}
                    {equipo.error && <p>{equipo.error}</p>}
                </div>
            )}
            {delEquipo && equipo.puedeEditar && equipo.pendientes?.length > 0 && (
                <div className="pref-lectura">
                    <p>En este navegador hay {equipo.pendientes.map(t => NOMBRE_DEL_TIPO[t]).join(', ')} que el equipo aún no tiene.</p>
                    <div className="pref-botones"><button className="preguntar-boton" onClick={() => alCambiar('subirLocal')}>Compartirlo con el equipo</button></div>
                </div>
            )}
            <p className="preguntar-ref-titulo">Estándar de parámetros del frente</p>
            <p className="preguntar-tenue">Qué parámetros debe tener cada categoría y con qué valores. Pregunta «elementos sin los parámetros completos», «qué le falta a las columnas» o «qué porcentaje de muros no cumple el estándar».</p>
            <div className="pref-botones">
                <button className="preguntar-boton pref-editar" onClick={() => archivo.current?.click()}>Subir Excel</button>
                <input ref={archivo} type="file" accept=".xlsx,.xls,.csv" hidden onChange={e => { subir(e.target.files?.[0]); e.target.value = ''; }} />
                <button className="preguntar-boton" onClick={() => bajarExcel(plantillaDeEstandar(), 'Plantilla estándar de parámetros.xlsx')}>Bajar plantilla</button>
                {reglas.length > 0 && <button className="preguntar-boton" onClick={() => bajarExcel(actuales(), `Estándar ${frente || ''}.xlsx`.trim())}>Bajar este estándar</button>}
                {reglas.length > 0 && <button className="preguntar-boton" onClick={() => preguntar('elementos sin los parámetros completos')}>Revisar ahora</button>}
            </div>
            {lectura && (
                <div className={`pref-lectura${lectura.motivo ? ' pref-error' : ''}`}>
                    {lectura.motivo ? <p>{lectura.archivo ? `«${lectura.archivo}»: ` : ''}{lectura.motivo}</p> : <p>«{lectura.archivo}» leído.</p>}
                    {lectura.avisos.length > 0 && <ul>{lectura.avisos.map((a, i) => <li key={i}>{a}</li>)}</ul>}
                </div>
            )}
            {reglas.length > 0 ? (
                <>
                    <p className="preguntar-tenue">{reglas.length} {reglas.length === 1 ? 'regla' : 'reglas'}{estandar.archivo ? ` · ${estandar.archivo}` : ''} · {fecha(estandar.fecha)} · {dondeSeGuarda}</p>
                    <div className="preguntar-tabla-caja">
                        <table className="preguntar-tabla">
                            <thead><tr><th>Categoría</th><th>Parámetro</th><th>Obligatorio</th><th>Valores admitidos</th><th aria-label="Quitar" /></tr></thead>
                            <tbody>{reglas.map((r, i) => (
                                <tr key={i}>
                                    <td>{r.categoria}</td><td>{r.parametro}</td><td>{r.obligatorio ? 'Sí' : 'No'}</td>
                                    <td>{r.patron ? <code>{r.patron}</code> : (r.admitidos || []).join('; ') || (r.itemizado ? 'del itemizado' : '—')}</td>
                                    <td><button className="pref-quitar" title="Quitar esta regla" aria-label="Quitar esta regla" onClick={() => quitarRegla(i)}>×</button></td>
                                </tr>
                            ))}</tbody>
                        </table>
                    </div>
                </>
            ) : <p className="preguntar-tenue">Este frente aún no tiene estándar.</p>}
            {delEquipo && equipo.puedeEditar && versionesDelEstandar.length > 0 && (
                <details className="pref-versiones">
                    <summary>Versiones anteriores del estándar</summary>
                    <ul>{versionesDelEstandar.map(v => (
                        <li key={v.version}>v{v.version} · {v.n} {v.n === 1 ? 'regla' : 'reglas'} · {fecha(v.creado_en)}{v.creado_por ? ` · ${v.creado_por}` : ''}
                            <button className="preguntar-boton" onClick={() => alCambiar('restaurar', { tipo: 'estandar', version: v.version })}>Restaurar</button></li>
                    ))}</ul>
                </details>
            )}
            <div className="pref-alta">
                <input list="pref-categorias" placeholder="Categoría (o Todas)" value={nueva.categoria} onChange={e => setNueva({ ...nueva, categoria: e.target.value })} />
                <input list="pref-parametros" placeholder="Parámetro" value={nueva.parametro} onChange={e => setNueva({ ...nueva, parametro: e.target.value })} />
                <label><input type="checkbox" checked={nueva.obligatorio} onChange={e => setNueva({ ...nueva, obligatorio: e.target.checked })} /> Obligatorio</label>
                <input placeholder="Valores admitidos (opcional; «;» entre valores, o ^patrón$)" value={nueva.admitidos} onChange={e => setNueva({ ...nueva, admitidos: e.target.value })} />
                <button className="preguntar-boton" onClick={anadirRegla} disabled={!nueva.parametro.trim()}>Añadir regla</button>
                <datalist id="pref-categorias">{['Todas', ...categorias].map(c => <option key={c} value={c} />)}</datalist>
                <datalist id="pref-parametros">{nombresDeColumna.map(c => <option key={c} value={c} />)}</datalist>
            </div>

            <p className="preguntar-ref-titulo">Sinónimos de obra</p>
            <p className="preguntar-tenue">Palabras de la obra que son una categoría del modelo. También se crean al responder «¿qué es esta palabra?» en la conversación.</p>
            {Object.keys(sinonimos).length > 0 && (
                <div className="preguntar-tabla-caja">
                    <table className="preguntar-tabla">
                        <thead><tr><th>Palabra</th><th>Categoría</th><th aria-label="Quitar" /></tr></thead>
                        <tbody>{Object.entries(sinonimos).flatMap(([p, vs]) => vs.map(v => (
                            <tr key={p + v}><td>{p}</td><td>{v}</td>
                                <td><button className="pref-quitar" title="Quitar" aria-label="Quitar este sinónimo" onClick={() => quitarSinonimo(p, v)}>×</button></td></tr>
                        )))}</tbody>
                    </table>
                </div>
            )}
            <div className="pref-alta">
                <input placeholder="Palabra («zapatas»)" value={sin.palabra} onChange={e => setSin({ ...sin, palabra: e.target.value })} />
                <select className="preguntar-select" value={sin.categoria} onChange={e => setSin({ ...sin, categoria: e.target.value })}>
                    <option value="">Categoría del modelo…</option>
                    {[...categorias].sort((a, b) => a.localeCompare(b)).map(c => <option key={c} value={c}>{c}</option>)}
                </select>
                <button className="preguntar-boton" onClick={anadirSinonimo} disabled={!sin.palabra.trim() || !sin.categoria}>Añadir sinónimo</button>
            </div>

            <p className="preguntar-ref-titulo">Frases no entendidas</p>
            {noEntendidas.length ? (
                <ul className="pref-frases">{noEntendidas.map(x => (
                    <li key={x.frase}>
                        <div className="pref-frase"><span>«{x.frase}»</span><span className="preguntar-tenue">{x.veces} {x.veces === 1 ? 'vez' : 'veces'} · {fecha(x.ultima)}{x.dudas?.length ? ` · no entendí ${x.dudas.map(d => `«${d}»`).join(' ')}` : ''}</span></div>
                        {ensenando?.frase === x.frase ? (
                            <div className="pref-alta">
                                <input autoFocus placeholder="Cómo lo preguntarías con palabras que entiende" value={ensenando.como} onChange={e => setEnsenando({ ...ensenando, como: e.target.value, motivo: null })}
                                    onKeyDown={e => e.key === 'Enter' && document.getElementById('pref-ensenar')?.click()} />
                                <button id="pref-ensenar" className="preguntar-boton" disabled={!ensenando.como.trim()} onClick={() => {
                                    const r = ensenar(x.frase, ensenando.como);
                                    if (r.ok) setEnsenando(null); else setEnsenando({ ...ensenando, motivo: r.motivo });
                                }}>Enseñar</button>
                                <button className="preguntar-boton" onClick={() => setEnsenando(null)}>Cancelar</button>
                                {ensenando.motivo && <p className="pref-error">{ensenando.motivo}</p>}
                            </div>
                        ) : (
                            <div className="pref-botones">
                                <button className="preguntar-boton pref-editar" onClick={() => setEnsenando({ frase: x.frase, como: '', motivo: null })}>Enseñar</button>
                                <button className="preguntar-boton" onClick={() => preguntar(x.frase)}>Preguntar de nuevo</button>
                                <button className="pref-quitar" title="Borrar" aria-label="Borrar esta frase" onClick={() => alCambiar('noEntendidas', noEntendidas.filter(y => y !== x))}>×</button>
                            </div>
                        )}
                    </li>
                ))}</ul>
            ) : <p className="preguntar-tenue">Ninguna. Las preguntas que acaban en «no entendí» se anotan aquí para enseñarlas.</p>}

            <p className="preguntar-ref-titulo">Frases aprendidas</p>
            {listaDeAprendidas.length ? (
                <ul className="pref-frases">{listaDeAprendidas.map(a => (
                    <li key={a.frase}>
                        {cambiando?.frase === a.frase ? (
                            <div className="pref-alta">
                                <input autoFocus value={cambiando.nueva} onChange={e => setCambiando({ ...cambiando, nueva: e.target.value })} />
                                <button className="preguntar-boton" disabled={!cambiando.nueva.trim()} onClick={() => { alCambiar('cambiarFrase', { frase: a.frase, nueva: cambiando.nueva }); setCambiando(null); }}>Guardar</button>
                                <button className="preguntar-boton" onClick={() => setCambiando(null)}>Cancelar</button>
                            </div>
                        ) : (
                            <div className="pref-frase"><span>«{a.frase}»</span><span className="preguntar-tenue">= {a.entendi || a.ficha?.accion}{a.como ? ` (como «${a.como}»)` : ''} · {fecha(a.fecha)}</span></div>
                        )}
                        <div className="pref-botones">
                            <button className="preguntar-boton" onClick={() => preguntar(a.frase)}>Probar</button>
                            <button className="preguntar-boton pref-editar" onClick={() => setCambiando({ frase: a.frase, nueva: a.frase })}>Cambiar la frase</button>
                            <button className="preguntar-boton pref-editar" onClick={() => setEnsenando({ frase: a.frase, como: a.como || '', motivo: null })}>Enseñar otra vez</button>
                            <button className="pref-quitar" title="Olvidar" aria-label="Olvidar esta frase" onClick={() => alCambiar('olvidar', a.frase)}>×</button>
                        </div>
                        {ensenando?.frase === a.frase && (
                            <div className="pref-alta">
                                <input autoFocus placeholder="Cómo lo preguntarías con palabras que entiende" value={ensenando.como} onChange={e => setEnsenando({ ...ensenando, como: e.target.value, motivo: null })} />
                                <button className="preguntar-boton" disabled={!ensenando.como.trim()} onClick={() => {
                                    const r = ensenar(a.frase, ensenando.como);
                                    if (r.ok) setEnsenando(null); else setEnsenando({ ...ensenando, motivo: r.motivo });
                                }}>Enseñar</button>
                                <button className="preguntar-boton" onClick={() => setEnsenando(null)}>Cancelar</button>
                                {ensenando.motivo && <p className="pref-error">{ensenando.motivo}</p>}
                            </div>
                        )}
                    </li>
                ))}</ul>
            ) : <p className="preguntar-tenue">Ninguna. Una frase se aprende al enseñarla, o con «Recordar» en una respuesta que necesitó ayuda.</p>}

            {claude?.admin && <ClaudeDelFrente claude={claude} cambiar={cambiarClaude} />}

            <p className="preguntar-tenue pref-pie">{delEquipo
                ? (equipo.puedeEditar ? 'Todo esto se guarda para el equipo del frente; el estándar guarda sus versiones.' : 'Todo esto es del equipo del frente; solo el administrador de la obra lo cambia.')
                : 'Todo esto se guarda en este navegador, por frente.'}</p>
        </div>
    );
}

/**
 * CLAUDE en este frente (docs/visor/92, migración 56). Solo lo ve el administrador de la obra: el interruptor (apaga al
 * instante, sin tocar Render), el effort, el gasto de hoy y del mes contra sus topes, y las últimas preguntas.
 */
const usd = n => `${Number(n || 0).toFixed(2).replace('.', ',')} US$`;
const seg = ms => `${(Number(ms || 0) / 1000).toFixed(1).replace('.', ',')} s`;
function ClaudeDelFrente({ claude, cambiar }) {
    const a = claude.ajustes;
    const ESTADO = { respondida: 'respondida', rechazada: 'Claude no respondió', cortada: 'cortada', error: 'error', en_curso: 'sin terminar' };
    return (
        <>
            <p className="preguntar-ref-titulo">Claude</p>
            {!a ? <p className="preguntar-tenue">{claude.motivo}</p> : <>
                <p className="preguntar-tenue">Solo el administrador de la obra. Si la gramática no entiende una frase, o es abierta («qué está mal»), se pregunta a {claude.modelo}. Claude no calcula: pide fichas que se ejecutan en el visor.</p>
                {!claude.servidor && <p className="pref-error">{claude.motivo}</p>}
                <div className="pref-alta">
                    <label><input type="checkbox" checked={a.encendido} onChange={e => cambiar?.({ encendido: e.target.checked })} /> Encendido en este frente</label>
                    <label>Effort <select value={a.effort} onChange={e => cambiar?.({ effort: e.target.value })}>
                        <option value="low">low</option><option value="medium">medium</option><option value="high">high</option>
                    </select></label>
                </div>
                {claude.error && <p className="pref-error">{claude.error}</p>}
                <p className="preguntar-tenue">Hoy: {usd(claude.hoy?.usd)} de {usd(a.tope_dia_usd)} · {claude.hoy?.preguntas ?? 0} de {a.tope_preguntas_dia} preguntas. Este mes: {usd(claude.mes?.usd)} en {claude.mes?.preguntas ?? 0} preguntas.</p>
                <p className="preguntar-tenue">Por pregunta: hasta {usd(a.tope_pregunta_usd)}, {claude.topes_fijos?.vueltas} consultas y {claude.topes_fijos?.segundos} s.</p>
                {claude.ultimas?.length > 0 && (
                    <details className="pref-versiones">
                        <summary>Últimas preguntas ({claude.ultimas.length})</summary>
                        <ul>{claude.ultimas.map(u => (
                            <li key={u.id}><span>«{u.frase}» · {u.quien || '—'} · {ESTADO[u.estado] || u.estado}{u.motivo ? ` (${u.motivo})` : ''}</span>
                                <span className="preguntar-tenue">{u.effort} · {u.vueltas} {u.vueltas === 1 ? 'llamada' : 'llamadas'} · {usd(u.costo_usd)} · Claude {seg(u.ms_claude)} + fichas {seg(u.ms_fichas)}</span></li>
                        ))}</ul>
                    </details>
                )}
            </>}
        </>
    );
}

const CSS = `
.pref-botones { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; margin: 6px 0; }
.pref-alta { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; margin: 8px 0 14px; }
.pref-alta input:not([type=checkbox]) { flex: 1 1 150px; min-width: 0; font: inherit; font-size: 12px; padding: 5px 8px; border: 1px solid #d9d7cc; border-radius: 4px; }
.pref-alta label { font-size: 12px; display: inline-flex; gap: 4px; align-items: center; }
.pref-alta select { font: inherit; font-size: 12px; height: 26px; padding: 0 4px; border: 1px solid #d9d7cc; border-radius: 4px; background: #ffffff; color: #30302e; }
.pref-quitar { background: none; border: none; color: #8a8880; cursor: pointer; font-size: 15px; line-height: 1; padding: 2px 6px; border-radius: 3px; }
.pref-quitar:hover { color: #141413; background: #f1f0e8; }
.pref-lectura { font-size: 12px; border: 1px solid #e8e6dc; border-radius: 6px; padding: 6px 10px; margin: 6px 0; }
.pref-lectura ul { margin: 4px 0 0; padding-left: 18px; }
.pref-error { color: #b42318; }
.pref-frases { list-style: none; padding: 0; margin: 4px 0 12px; }
.pref-frases li { border-bottom: 1px solid #f1f0e8; padding: 6px 0; }
.pref-frase { display: flex; flex-direction: column; gap: 2px; font-size: 12px; }
.pref-pie { margin-top: 16px; }
.pref-solo-lectura .pref-quitar, .pref-solo-lectura .pref-alta, .pref-solo-lectura .pref-editar { display: none; }
.pref-versiones { font-size: 12px; margin: 4px 0 12px; }
.pref-versiones summary { cursor: pointer; color: #5e5d59; }
.pref-versiones ul { list-style: none; padding: 0; margin: 4px 0 0; }
.pref-versiones li { display: flex; gap: 8px; align-items: center; justify-content: space-between; padding: 3px 0; border-bottom: 1px solid #f1f0e8; }
`;
