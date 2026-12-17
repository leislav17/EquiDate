import { useEffect, useState } from 'react';
import { LiveFinishControl } from './LiveFinishControl';
import { eventDiscipline } from '../../utils/disciplines';
import { useEquestrian } from '../../context/EquestrianContext';
import { supabase } from '../../lib/supabase';
import { ResultImport, ResultVersion, ResultFormat, type ResultEntry, type ResultColumn, publishedResults, reviewResultImport, resultPdf, resultColumnsForFormat } from '../../utils/results';
import { ResultRows, ResultDetailsPanel } from '../public/ResultsView';

function InlineResultEditor({ row, columns, busy, error, onSave, onCancel }: {
  row: ResultEntry; columns: ResultColumn[]; busy: boolean; error: string; onSave: (updated: ResultEntry) => void; onCancel: () => void;
}) {
  const input = 'block w-full min-w-0 rounded border border-neutral-300 px-2 py-1.5 text-sm';
  return <form aria-label={`Editar resultado de ${row.rider}`} className="grid max-w-xl gap-2 rounded-lg bg-neutral-50 p-2 text-sm" onSubmit={event => {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const next = { ...row };
    for (const key of ['rank', 'rider', 'horse', 'club', 'category'] as const) {
      const value = String(fields.get(key) ?? '').trim();
      if (value !== (row[key] ?? '')) next[key] = value;
    }
    const values = { ...row.values };
    for (const column of columns) {
      const value = String(fields.get('metric.' + column.key) ?? '');
      if (value !== (row.values?.[column.key] ?? '')) values[column.key] = value.trim();
    }
    next.values = values;
    const qualified = fields.has('qualified');
    if (qualified !== !!row.qualified) next.qualified = qualified;
    onSave(next);
  }}>
    <fieldset disabled={busy} className="grid grid-cols-2 gap-2 sm:grid-cols-3">
      {([['rank', 'Puesto', 60], ['rider', 'Jinete', 160], ['horse', 'Caballo', 160], ['club', 'Club', 160], ['category', 'Categoría', 100]] as const).map(([key, label, maxLength]) =>
        <label key={key} className="min-w-0">{label}<input name={key} className={input} defaultValue={row[key] ?? ''} required={key === 'rider'} maxLength={maxLength} /></label>)}
      {columns.map(col => <label key={col.key} className="min-w-0">{[col.group, col.label].filter(Boolean).join(' · ')}
        <input name={'metric.' + col.key} className={input} defaultValue={row.values?.[col.key] ?? ''} maxLength={300} />
      </label>)}
      <label className="flex items-center gap-1"><input name="qualified" type="checkbox" defaultChecked={!!row.qualified} /> Clasificado</label>
    </fieldset>
    <p className="text-xs text-neutral-600">Guardar crea una nueva versión. Los vínculos al padrón elegidos manualmente sin guardar la variante pueden quedar pendientes de nuevo.</p>
    {error && <p role="alert" className="break-words text-red-700">{error}</p>}
    <div className="flex flex-wrap gap-2">
      <button type="submit" disabled={busy} className="min-h-10 rounded-lg bg-[#123E59] px-3 font-semibold text-white disabled:opacity-50">{busy ? 'Guardando…' : 'Guardar resultado'}</button>
      <button type="button" disabled={busy} className="min-h-10 rounded-lg border px-3" onClick={onCancel}>Cancelar</button>
    </div>
  </form>;
}

export function ResultsManager({ eventId, classId, mode = 'all', onDirtyChange, onBusyChange }: { eventId: string; classId?: string; mode?: 'all' | 'import' | 'manage'; onDirtyChange?: (dirty: boolean) => void; onBusyChange?: (busy: boolean) => void }) {
  const { events, classes, arenas, documents, addDocument, updateDocument, setViewingDocumentId, resultHeads, resultVersions, resultsError, importResults, unpublishResults } = useEquestrian();
  const [text, setText] = useState('');
  const [format, setFormat] = useState<ResultFormat>('single');
  const [detailedFaults, setDetailedFaults] = useState(true);
  const [preview, setPreview] = useState<ResultImport[] | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [history, setHistory] = useState<ResultVersion[]>([]);
  const [historyClass, setHistoryClass] = useState('');
  const [liveClass, setLiveClass] = useState('');
  const [editError, setEditError] = useState('');
  const [editing, setEditing] = useState<{ classId: string; position: number; revision: string; version: ResultVersion } | null>(null);
  useEffect(() => { onDirtyChange?.(Boolean(text.trim()) || !!editing); }, [text, editing, onDirtyChange]);
  useEffect(() => { onBusyChange?.(busy); }, [busy, onBusyChange]);
  const discipline = eventDiscipline(events.find(event => event.id === eventId));
  const dressage = discipline === 'dressage';
  const targets = classes.filter(c => c.eventId === eventId).sort((a, b) => a.date.localeCompare(b.date) || a.order - b.order);
  const label = (id: string) => {
    const c = targets.find(c => c.id === id);
    return c ? `${c.date} · ${arenas.find(a => a.id === c.arenaId)?.name || 'Pista'} · Prueba ${c.number} · ${c.name}` : id;
  };
  const changeText = (value: string) => { setText(value); setPreview(null); setConfirmed(false); setMessage(''); };
  async function run(action: () => Promise<void>) {
    setBusy(true); setMessage('');
    try { await action(); } catch (error) { setMessage((error as Error).message); }
    finally { setBusy(false); }
  }
  async function loadHistory(classId: string) {
    const { data, error } = await supabase.from('result_list_versions').select('*').eq('class_id', classId).order('created_at', { ascending: false }).limit(100);
    if (error) throw error;
    setHistory(data as ResultVersion[]); setHistoryClass(classId);
  }
  function exportTemplate() {
    const template = targets.map(c => ({ id: crypto.randomUUID(), classId: c.id, eventId, date: c.date, arenaId: c.arenaId, number: c.number,
      expectedRevision: resultHeads.find(h => h.class_id === c.id)?.revision ?? null,
      columns: resultColumnsForFormat(dressage ? 'dressage' : format, detailedFaults), details: dressage ? {} : { definition: '', height: '', allowedTime: '', optimalTime: '', rounds: [] }, sourceName: '', reviewed: false, uncertainties: [dressage ? 'Copiar puesto y porcentaje final en values.total_percentage. Agregar columns con judge_<letra> y el nombre del juez si figura. Usar el mismo key en values. Si hay puesto por juez, agregar judge_<letra>_rank en columns y values. Conservar decimales, puestos, RET y NP. Separar cada jornada y prueba. Omitir acumulados.' : 'Completar y revisar contra el PDF original. Omitir columnas del campeonato. Verificar puestos rojos y tiempos de referencia.'], entries: [] }));
    const url = URL.createObjectURL(new Blob([JSON.stringify(template, null, 2)], { type: 'application/json' }));
    const link = document.createElement('a'); link.href = url; link.download = `pruebas-${eventId}.json`; link.click(); URL.revokeObjectURL(url);
  }
  return <section className="bg-white rounded-xl border border-neutral-200 p-4 sm:p-6 space-y-4 min-w-0 max-w-full">
    <h2 className="text-xl font-bold text-[#123E59]">Resultados</h2>
    {mode !== 'manage' && <>
    <p className="text-sm text-neutral-600">Pasá el PDF y la plantilla de pruebas por ChatGPT. Revisá la extracción y resolvé los datos inciertos antes de importar el lote. No hace falta cargar los participantes uno por uno.</p>
    <p className="text-sm text-neutral-600">Los resultados conservan los puestos y valores del documento, incluidos empates. No modifican el contador del orden de ingreso. Cada reemplazo conserva una versión anterior y no modifica ningún PDF.</p>
    <p className="text-sm text-neutral-600">También podés agregar un PDF por prueba. Si hay resultado estructurado, el PDF queda disponible para descargar; si solo hay PDF, se abre como siempre.</p>
    <p className="text-sm text-neutral-600">Conservá la categoría, la definición, los tiempos permitidos u óptimos y la diferencia al óptimo cuando estén publicados. Los puestos en rojo se marcan como clasificados solo al comprobar el original. Las columnas y tablas del campeonato no se importan.</p>
    </>}
    {mode !== 'import' && discipline === 'jumping' && <details className="rounded-xl border border-neutral-200 p-3">
      <summary className="cursor-pointer py-2 font-semibold text-[#123E59]">Estado de la prueba en vivo</summary>
      {!classId && <label className="block py-2 text-sm">Prueba
        <select value={liveClass} onChange={e => setLiveClass(e.target.value)} className="mt-1 block min-h-11 max-w-full rounded border border-neutral-300 px-2">
          <option value="">Elegí una prueba</option>
          {targets.map(c => <option key={c.id} value={c.id}>{label(c.id)}</option>)}
        </select>
      </label>}
      {(classId || liveClass) && <LiveFinishControl key={classId || liveClass} eventId={eventId} classId={classId || liveClass}/>}
    </details>}
    {resultsError && <p role="alert" className="text-red-700">{resultsError}</p>}
    {mode !== 'import' && <div className="divide-y divide-neutral-100">{targets.filter(c => !classId || c.id === classId).map(c => {
      const list = publishedResults(c.id, resultHeads, resultVersions);
      const head = resultHeads.find(h => h.class_id === c.id);
      const pdf = resultPdf(documents, c.id);
      const PublishedPanel = mode === 'manage' ? 'section' : 'details';
      return <div key={c.id} className="py-3 flex flex-wrap justify-between gap-2 text-sm">
        <div className="min-w-0 break-words"><p className="font-semibold">{label(c.id)}</p><p className="text-neutral-500">{list ? `${list.entries.length} participantes · ${list.source_name}` : 'Sin resultado estructurado publicado'}</p></div>
        {list && <PublishedPanel className="w-full min-w-0 max-w-full order-3 border rounded-lg p-3">{mode === 'manage' ? <h3 className="font-semibold text-[#123E59]">Resultados publicados</h3> : <summary className="min-h-11 cursor-pointer text-[#123E59] font-semibold">Ver datos publicados</summary>}<div className="max-h-96 overflow-auto mt-2 min-w-0"><ResultDetailsPanel details={list.details} /><ResultRows entries={list.entries} columns={list.columns} edit={head ? {
          position: editing?.classId === c.id ? editing.position : undefined,
          disabled: busy || !!editing || !!resultsError,
          onEdit: position => { setMessage(''); setEditError(''); setEditing({ classId: c.id, position, revision: head.revision, version: list }); },
          editor: editing?.classId === c.id ? (() => {
            const row = editing.version.entries.find(entry => entry.position === editing.position);
            return row ? <InlineResultEditor row={row} columns={editing.version.columns} busy={busy} error={editError} onCancel={() => { setEditing(null); setEditError(''); }} onSave={updated => {
              if (busy) return;
              setBusy(true); setEditError('');
              void (async () => {
                if (head.revision !== editing.revision) throw new Error('El resultado cambió mientras lo editabas. Cancelá y volvé a abrir la fila para revisar la versión actual.');
                const version = editing.version;
                await importResults([{ id: crypto.randomUUID(), classId: c.id, eventId, date: c.date, arenaId: c.arenaId, number: c.number,
                  expectedRevision: editing.revision, sourceName: version.source_name, columns: version.columns, details: version.details,
                  reviewed: true, uncertainties: [], entries: version.entries.map(entry => entry.position === updated.position ? updated : entry) }]);
                setEditing(null);
                setHistory([]); setHistoryClass('');
                setMessage('Resultado actualizado. El PDF y las versiones anteriores se conservan.');
              })().catch(error => setEditError(error instanceof Error ? error.message : String(error?.message ?? 'No se pudo guardar el resultado.'))).finally(() => setBusy(false));
            }} /> : null;
          })() : undefined,
        } : undefined} /></div></PublishedPanel>}
        <div className="flex flex-wrap gap-3">
          <label className={`relative inline-flex items-center min-h-11 text-[#123E59] underline rounded focus-within:ring-2 focus-within:ring-[#123E59] ${busy ? 'opacity-50' : 'cursor-pointer'}`}>
            {pdf ? 'Reemplazar PDF' : 'Agregar PDF'}
            <input type="file" accept=".pdf,application/pdf" aria-label={`${pdf ? 'Reemplazar' : 'Agregar'} PDF de Prueba ${c.number}`} disabled={busy} className="absolute inset-0 w-full h-full opacity-0 cursor-pointer disabled:cursor-default" onChange={e => {
              const file = e.target.files?.[0]; e.target.value = '';
              if (!file) return;
              if (!file.name.toLowerCase().endsWith('.pdf') && file.type.toLowerCase() !== 'application/pdf') { setMessage('Seleccioná un archivo PDF.'); return; }
              if (!file.size || file.size > 25 * 1024 * 1024) { setMessage('El PDF debe tener contenido y pesar hasta 25 MB.'); return; }
              if (pdf && !window.confirm(`¿Reemplazar el PDF de Prueba ${c.number}? El resultado estructurado no se modifica.`)) return;
              void run(async () => {
                if (pdf) await updateDocument(pdf.id, { mimeType: 'application/pdf' }, file);
                else await addDocument({ eventId, classId: c.id, eventDate: c.date, name: `Resultados Prueba ${c.number}`, type: 'RESULT', fileUrl: '', mimeType: 'application/pdf' }, file);
                setMessage(`PDF de Prueba ${c.number} guardado. El resultado estructurado se conserva.`);
              });
            }} />
          </label>
          {pdf && <button disabled={busy} className="min-h-11 underline text-[#123E59]" onClick={() => setViewingDocumentId(pdf.id)}>Ver PDF</button>}
          <button disabled={busy || !!resultsError} className="min-h-11 underline text-[#123E59] disabled:opacity-50" onClick={() => void run(() => loadHistory(c.id))}>Versiones</button>
          {list && head && <button disabled={busy} className="min-h-11 underline text-red-700" onClick={() => {
            if (window.confirm(`¿Retirar el listado de Prueba ${c.number}? Se conservarán las versiones y volverá a mostrarse el documento anterior si existe.`)) void run(async () => { await unpublishResults(c.id, head.revision); setPreview(null); setConfirmed(false); setMessage('Resultados retirados. Versiones conservadas.'); });
          }}>Retirar publicación</button>}
        </div>
      </div>;
    })}</div>}
    {historyClass && <div className="border border-neutral-200 rounded-lg p-3 space-y-2"><h3 className="font-semibold">Versiones · {label(historyClass)}</h3><p className="text-xs text-neutral-500">Hasta 100 versiones recientes. Restaurar crea una nueva versión después de revisarla.</p>
      {!history.length && <p className="text-sm">Todavía no hay versiones.</p>}
      {history.map(v => <div key={v.id} className="flex flex-wrap gap-2 justify-between text-sm"><span>{new Date(v.created_at).toLocaleString('es-AR')} · {v.entries.length} participantes · {v.source_name}</span><button disabled={busy} className="underline min-h-11 text-[#123E59]" onClick={() => { const c = targets.find(c => c.id === v.class_id)!; changeText(JSON.stringify([{ id: crypto.randomUUID(), classId: c.id, eventId, date: c.date, arenaId: c.arenaId, number: c.number, expectedRevision: resultHeads.find(h => h.class_id === c.id)?.revision ?? null, sourceName: v.source_name, columns: v.columns, details: v.details ?? {}, reviewed: true, uncertainties: [], entries: v.entries }], null, 2)); }}>Preparar restauración</button></div>)}
    </div>}
    {(mode !== 'manage' || Boolean(text)) && <>
    {dressage ? <p className="text-sm text-neutral-600">La plantilla de Adiestramiento conserva el puesto y el porcentaje final. Podés agregar columnas de porcentajes y puestos por juez según la planilla original.</p> : <>
    <label className="block text-sm font-semibold">Formato de la plantilla<select className="block min-h-11 mt-2 rounded-lg border border-neutral-300 px-3 bg-white max-w-full" value={format} disabled={busy} onChange={e => setFormat(e.target.value as ResultFormat)}><option value="single">Un recorrido · Faltas y tiempo</option><option value="optimum">Tiempo óptimo · Faltas, tiempo y diferencia</option><option value="two_phases">Dos fases · Desglose de faltas y tiempos</option><option value="jump_off">Recorrido y desempate</option><option value="two_rounds">Doble recorrido</option></select></label>
    <label className="flex items-center gap-2 min-h-11 text-sm"><input type="checkbox" checked={detailedFaults} disabled={busy} onChange={e => setDetailedFaults(e.target.checked)} />El documento separa faltas de obstáculos y de tiempo</label>
    <p className="text-sm text-neutral-500">Si no separa las faltas, desmarcá la opción: se mostrará el número informado, sin paréntesis ni suma. Cada prueba conserva las fases y valores de su documento; los datos faltantes quedan en blanco.</p>
    </>}
    <button className="min-h-11 underline text-[#123E59] font-semibold" onClick={exportTemplate} disabled={!targets.length || busy}>Descargar plantilla de pruebas para ChatGPT</button>
    <label className="block text-sm font-semibold">Lote revisado (JSON)<textarea className="block w-full min-h-48 mt-2 rounded-lg border border-neutral-300 p-3 text-xs font-mono" value={text} disabled={busy} onChange={e => changeText(e.target.value)} placeholder="Pegá el lote extraído y revisado con ChatGPT" /></label>
    <label className="block text-sm">O seleccioná el archivo JSON<input type="file" accept=".json,application/json" disabled={busy} className="block max-w-full my-2" onChange={async e => { const file = e.target.files?.[0]; if (!file) return; if (file.size > 10 * 1024 * 1024) { setMessage('El lote supera 10 MB.'); return; } changeText(await file.text()); e.target.value = ''; }} /></label>
    <button disabled={busy || !!resultsError} className="min-h-11 px-4 rounded-lg border border-neutral-300 font-semibold disabled:opacity-50" onClick={() => { try { setPreview(reviewResultImport(JSON.parse(text), classes, resultHeads, eventId, discipline)); setConfirmed(false); setMessage(''); } catch (error) { setPreview(null); setMessage((error as Error).message); } }}>Revisar importación</button>
    {preview && <div className="space-y-4">
      {preview.map(item => <div key={item.classId} className="border border-neutral-200 rounded-lg p-3 min-w-0 max-w-full"><h3 className="font-semibold text-[#123E59] break-words">{label(item.classId)}</h3><p className="text-sm text-neutral-600 break-words">{item.sourceName} · {item.entries.length} participantes · {resultHeads.find(h => h.class_id === item.classId)?.version_id ? 'Reemplazará el resultado publicado; la versión anterior se conserva.' : 'Nueva publicación.'}</p><ResultDetailsPanel details={item.details} />{!item.entries.length && <p className="text-amber-800">Se publicará un resultado vacío con 0 participantes.</p>}<div className="max-h-96 overflow-y-auto mt-3 min-w-0"><ResultRows entries={item.entries} columns={item.columns} /></div></div>)}
      <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1" checked={confirmed} disabled={busy} onChange={e => setConfirmed(e.target.checked)} />Verifiqué todas las filas contra el PDF original, la asociación de cada prueba y los reemplazos indicados, incluidos los listados vacíos.</label>
      <button disabled={busy || !confirmed || !!resultsError} className="min-h-11 px-4 rounded-lg bg-[#123E59] text-white font-semibold disabled:opacity-50" onClick={() => void run(async () => { await importResults(preview); setPreview(null); setText(''); setConfirmed(false); setHistory([]); setHistoryClass(''); setMessage('Lote publicado. Versiones anteriores y PDFs conservados.'); })}>{busy ? 'Guardando…' : 'Publicar lote revisado'}</button>
    </div>}
    </>}
    {message && <p role="status" className="text-sm font-semibold break-words">{message}</p>}
  </section>;
}
