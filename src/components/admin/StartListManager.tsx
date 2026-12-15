import { CompactLabel, useCompetitionLabels } from '../CompetitionLabels';
import { Pencil } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { eventDiscipline } from '../../utils/disciplines';
import { useEquestrian } from '../../context/EquestrianContext';
import { supabase } from '../../lib/supabase';
import { StartEntry, StartImport, StartVersion, publishedStartList, reviewStartImport, startEntryLabel, startPdf } from '../../utils/startLists';
import { StartListRows } from '../public/StartListView';
import { useNumberedRegistry } from '../../hooks/useNumberedRegistry';
import { compareRegistryFields, mainProfile, rosterNormalize, type StartRegistryLink } from '../../utils/numberedRegistry';
import { type RegistryKind } from '../../utils/registry';
import { RosterDialog, rosterButton } from './RosterControls';
import { StartRosterDialog, type LinkRequest } from './StartRosterDialog';

export function StartListManager({ eventId, classId, mode = 'all', onDirtyChange, onBusyChange }: { eventId: string; classId?: string; mode?: 'all' | 'import' | 'manage'; onDirtyChange?: (dirty: boolean) => void; onBusyChange?: (busy: boolean) => void }) {
  const labels=useCompetitionLabels();
  const { events, classes, arenas, documents, addDocument, updateDocument, setViewingDocumentId, startHeads, startVersions, startListsError, importStartLists, unpublishStartList, refreshData } = useEquestrian();
  const [text, setText] = useState('');
  const [preview, setPreview] = useState<StartImport[] | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [history, setHistory] = useState<StartVersion[]>([]);
  const [historyClass, setHistoryClass] = useState('');
  const [editingClass, setEditingClass] = useState(mode==='manage' ? classId ?? '' : '');
  const [editing, setEditing] = useState<{ entry: StartEntry; revision: string } | null>(null);
  const [matching,setMatching]=useState<{entry:StartEntry;kind:RegistryKind;revision:string}|null>(null);
  const [links,setLinks]=useState<StartRegistryLink[]>([]);
  const [linksError,setLinksError]=useState('');
  const [epoch,setEpoch]=useState(0);
  const roster=useNumberedRegistry(Boolean(editingClass));
  const byNumber=useMemo(()=>new Map(roster.records.map(r=>[r.number,r])),[roster.records]);
  const namesByKind=useMemo(()=>{
    const map=new Map<string,Set<number>>();
    for(const r of roster.records){const root=mainProfile(byNumber,r.number);if(!root)continue;const key=r.kind+':'+rosterNormalize(r.name);const set=map.get(key)??new Set<number>();set.add(root.number);map.set(key,set);}
    return map;
  },[roster.records,byNumber]);
  const openVersion=startHeads.find(h=>h.class_id===editingClass)?.version_id;
  useEffect(()=>{
    setLinks([]);setLinksError('');
    if(!openVersion)return;
    const ctrl=new AbortController();
    void (async()=>{
      const links:StartRegistryLink[]=[];
      for(let offset=0;!ctrl.signal.aborted;offset+=500) {
        const {data,error}=await supabase.rpc('equidate_roster_start_identity',{list_version:openVersion})
          .order('position').order('kind').range(offset,offset+499).abortSignal(ctrl.signal);
        if(error)throw error;
        links.push(...(data??[]));
        if(!data||data.length<500)break;
      }
      if(!ctrl.signal.aborted)setLinks(links);
    })().catch(e=>{if(!ctrl.signal.aborted)setLinksError(e.message);});
    return ()=>ctrl.abort();
  },[openVersion,epoch]);
  const linkByRow=useMemo(()=>new Map(links.map(l=>[l.position+':'+l.kind,l.profile])),[links]);
  const linked=(entry:StartEntry,kind:RegistryKind)=>mainProfile(byNumber,linkByRow.get(entry.position+':'+kind)??0);
  useEffect(() => { onDirtyChange?.(Boolean(text.trim()) || Boolean(editing) || Boolean(matching)); }, [text, editing, matching, onDirtyChange]);
  useEffect(() => { onBusyChange?.(busy); }, [busy, onBusyChange]);
  const dressage = eventDiscipline(events.find(event => event.id === eventId)) === 'dressage';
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
    const { data, error } = await supabase.from('start_list_versions').select('*').eq('class_id', classId).order('created_at', { ascending: false }).limit(100);
    if (error) throw error;
    setHistory(data as StartVersion[]); setHistoryClass(classId);
  }
  async function saveEntry(targetClass: string, edit: { entry: StartEntry; revision: string }, request?:LinkRequest) {
    const { entry, revision } = edit;
    const save = (confirmScored: boolean) => supabase.rpc('equidate_save_start_roster', {
      target_class: targetClass, expected_revision: revision, target_position: entry.position,
      rider_name: entry.rider, horse_name: entry.horse, club_name: entry.club || null,
      category_name: entry.category || null, confirm_scored: confirmScored,
      ...(request?{link_kind:request.kind,profile_number:request.profile?.number??null,expected_profile_revision:request.profile?.revision??null,
        profile_changes:request.profileChanges??null,add_profile:request.add??null}:{}),
    });
    let { error } = await save(false);
    if (error?.code === 'P4201') {
      if (!window.confirm('Este binomio ya tiene resultado en vivo. ¿Aplicar la corrección al orden y al vivo, conservando los tiempos y faltas cargados?')) return;
      ({ error } = await save(true));
    }
    if (error) throw error;
    setEditing(null);setMatching(null);setEpoch(n=>n+1);if(request)roster.refresh();
    await refreshData();
    setMessage('Orden actualizado. Se conservaron los resultados y el PDF de origen.');
  }
  function rosterActions(entry:StartEntry,revision:string) {
    return (['rider','horse'] as const).map(kind=>{
      const p=linked(entry,kind);
      const exact=namesByKind.get(kind+':'+rosterNormalize(entry[kind]));
      const different=p&&compareRegistryFields({name:entry[kind],club:kind==='rider'?entry.club??null:null,category:kind==='rider'?entry.category??null:null},p).some(k=>kind==='rider'||k==='name');
      const status=roster.busy?'Cargando…':roster.error||linksError?'No disponible':p?(different?'Con diferencias':'Vinculado'):exact?.size?'Revisar':'Buscar en padrón';
      return <button key={kind} type="button" className={rosterButton+' text-xs'} disabled={busy||roster.busy||!!roster.error||!!linksError||!!editing||!!matching} onClick={()=>{setMessage('');setMatching({entry,kind,revision});}}>{kind==='rider'?'Jinete':'Caballo'} · {status}</button>;
    });
  }
  function editButton(entry:StartEntry,revision:string,withText=false) {
    return <button type="button" aria-label={`Editar binomio ${startEntryLabel(entry)}`} className={rosterButton} disabled={busy||!!editing||!!matching} onClick={()=>{setEditing({entry:{...entry},revision});setMessage('');}}><Pencil size={16} aria-hidden="true"/>{withText&&'Editar binomio'}</button>;
  }
  function exportTemplate() {
    const template = targets.map(c => ({ id: crypto.randomUUID(), classId: c.id, eventId, date: c.date, arenaId: c.arenaId, number: c.number,
      expectedRevision: startHeads.find(h => h.class_id === c.id)?.revision ?? null,
      sourceName: '', reviewed: false, uncertainties: [dressage ? 'Conservar position y copiar la hora del binomio en scheduledTime (HH:mm). Omitirla si no figura. Revisar contra el original.' : 'Copiar el orden impreso: position numérico (1, 2) o texto con letra o bis (A, B, 1 bis). No inventar números. Revisar contra el PDF original.'], entries: [] }));
    const url = URL.createObjectURL(new Blob([JSON.stringify(template, null, 2)], { type: 'application/json' }));
    const link = document.createElement('a'); link.href = url; link.download = `pruebas-${eventId}.json`; link.click(); URL.revokeObjectURL(url);
  }
  return <section className="bg-white rounded-xl border border-neutral-200 p-4 sm:p-6 space-y-4 min-w-0 max-w-full">
    <h2 className="text-xl font-bold text-[#123E59]">Órdenes de ingreso</h2>
    {mode !== 'manage' && <>
    <p className="text-sm text-neutral-600">Pasá el PDF y la plantilla de pruebas por ChatGPT. Revisá la extracción y resolvé los datos inciertos antes de importar el lote. No hace falta cargar los participantes uno por uno.</p>
    <p className="text-sm text-neutral-600">La cantidad pública será automática mientras haya un listado publicado. La cantidad manual de la prueba se conserva. Cada reemplazo guarda una versión anterior y no modifica ningún PDF.</p>
    <p className="text-sm text-neutral-600">También podés agregar un PDF por prueba. Si hay listado estructurado, el PDF queda disponible para descargar; si solo hay PDF, se abre como siempre.</p>
    </>}
    {startListsError && <p role="alert" className="text-red-700">{startListsError}</p>}
    {mode !== 'import' && <div className="divide-y divide-neutral-100">{targets.filter(c => !classId || c.id === classId).map(c => {
      const list = publishedStartList(c.id, startHeads, startVersions);
      const head = startHeads.find(h => h.class_id === c.id);
      const pdf = startPdf(documents, c.id);
      return <div key={c.id} className="py-3 flex flex-wrap justify-between gap-2 text-sm">
        <div className="min-w-0 break-words"><p className="font-semibold">{label(c.id)}</p><p className="text-neutral-500">{list ? `${list.entries.length} participantes · ${list.source_name}` : 'Sin listado estructurado publicado'} · Manual: {c.participantCount ?? 'sin definir'}</p></div>
        {list && <details className="w-full min-w-0 max-w-full order-3 border rounded-lg p-3"><summary className="min-h-11 cursor-pointer text-[#123E59] font-semibold">Ver datos publicados</summary><div className="max-h-96 overflow-auto mt-2 min-w-0"><StartListRows entries={list.entries} /></div></details>}
        <div className="flex flex-wrap gap-3">
          <label className={`relative inline-flex items-center min-h-11 text-[#123E59] underline rounded focus-within:ring-2 focus-within:ring-[#123E59] ${busy ? 'opacity-50' : 'cursor-pointer'}`}>
            {pdf ? 'Reemplazar PDF' : 'Agregar PDF'}
            <input type="file" accept=".pdf,application/pdf" aria-label={`${pdf ? 'Reemplazar' : 'Agregar'} PDF de Prueba ${c.number}`} disabled={busy} className="absolute inset-0 w-full h-full opacity-0 cursor-pointer disabled:cursor-default" onChange={e => {
              const file = e.target.files?.[0]; e.target.value = '';
              if (!file) return;
              if (!file.name.toLowerCase().endsWith('.pdf') && file.type.toLowerCase() !== 'application/pdf') { setMessage('Seleccioná un archivo PDF.'); return; }
              if (!file.size || file.size > 25 * 1024 * 1024) { setMessage('El PDF debe tener contenido y pesar hasta 25 MB.'); return; }
              if (pdf && !window.confirm(`¿Reemplazar el PDF de Prueba ${c.number}? El listado estructurado no se modifica.`)) return;
              void run(async () => {
                if (pdf) await updateDocument(pdf.id, { mimeType: 'application/pdf' }, file);
                else await addDocument({ eventId, classId: c.id, eventDate: c.date, name: `Listado Prueba ${c.number}`, type: 'START_LIST', fileUrl: '', mimeType: 'application/pdf' }, file);
                setMessage(`PDF de Prueba ${c.number} guardado. El listado estructurado se conserva.`);
              });
            }} />
          </label>
          {list && head && <button type="button" disabled={busy} className={rosterButton} onClick={() => {
            if (editing && !window.confirm('¿Descartar la edición del binomio?')) return;
            setEditing(null); setEditingClass(editingClass === c.id ? '' : c.id); setMessage('');
          }}><Pencil size={16} aria-hidden="true" />{editingClass === c.id ? 'Cerrar editor' : 'Gestionar orden de ingreso'}</button>}
          {pdf && <button disabled={busy} className="min-h-11 underline text-[#123E59]" onClick={() => setViewingDocumentId(pdf.id)}>Ver PDF</button>}
          <button disabled={busy || !!startListsError} className="min-h-11 underline text-[#123E59] disabled:opacity-50" onClick={() => void run(() => loadHistory(c.id))}>Versiones</button>
          {list && head && <button disabled={busy} className="min-h-11 underline text-red-700" onClick={() => {
            if (window.confirm(`¿Retirar el listado de Prueba ${c.number}? Se conservarán las versiones y volverá a mostrarse el documento anterior si existe.`)) void run(async () => { await unpublishStartList(c.id, head.revision); setPreview(null); setConfirmed(false); setMessage('Listado retirado. Versiones conservadas.'); });
          }}>Retirar publicación</button>}
        </div>
        {list && head && editingClass === c.id && <div className="w-full min-w-0 order-4 space-y-3 rounded-lg border border-neutral-200 p-2 sm:p-3">
          <p className="text-sm text-neutral-600">La corrección genera una nueva versión del orden y actualiza el vivo si ya se inició. No cambia el PDF ni los resultados oficiales.</p>
          <ul aria-label="Participantes del orden de ingreso" className="space-y-3 lg:hidden">
            {list.entries.map(entry=><li key={startEntryLabel(entry)} className="min-w-0 rounded-xl border border-neutral-200 bg-white p-3">
              <div className="flex min-w-0 items-start gap-3">
                <span className="shrink-0 rounded-md bg-slate-100 px-2 py-1 font-semibold tabular-nums text-[#123E59]">#{startEntryLabel(entry)}</span>
                <div className="min-w-0 flex-1 break-words">
                  <p className="uppercase font-bold text-[#123E59]">{entry.rider}</p>
                  {entry.horse&&<p className="uppercase">{entry.horse}</p>}
                </div>
              </div>
              {(entry.category||entry.club||entry.scheduledTime)&&<dl className="mt-3 grid grid-cols-1 gap-2 text-sm min-[420px]:grid-cols-2">
                {entry.category&&<div className="min-w-0 break-words"><dt className="text-xs font-medium text-neutral-600">Categoría</dt><dd className="uppercase"><CompactLabel label={labels.category(entry.category)}/></dd></div>}
                {entry.club&&<div className="min-w-0 break-words"><dt className="text-xs font-medium text-neutral-600">Club</dt><dd className="uppercase"><CompactLabel label={labels.club(entry.club)}/></dd></div>}
                {entry.scheduledTime&&<div><dt className="text-xs font-medium text-neutral-600">Horario</dt><dd>{entry.scheduledTime}</dd></div>}
              </dl>}
              <div className="mt-3 grid gap-2 border-t border-neutral-100 pt-3">{rosterActions(entry,head.revision)}{editButton(entry,head.revision,true)}</div>
            </li>)}
          </ul>
          <div className="hidden max-h-[28rem] overflow-auto rounded-lg border border-neutral-200 lg:block">
            <table className="w-full text-left text-sm">
              <thead className="sticky top-0 bg-[#123E59] text-white"><tr>
                {['N.º', 'Jinete y caballo', 'Categoría', 'Club', 'Padrón', 'Editar'].map(name => <th key={name} scope="col" className="px-3 py-2">{name}</th>)}
              </tr></thead>
              <tbody className="divide-y divide-neutral-200">{list.entries.map(entry => <tr key={startEntryLabel(entry)}>
                <td className="px-3 py-2 tabular-nums">{startEntryLabel(entry)}</td>
                <td className="uppercase px-3 py-2"><span className="block font-semibold text-[#123E59]">{entry.rider}</span>{entry.horse}</td>
                <td className="uppercase px-3 py-2">{labels.category(entry.category).name}</td><td className="uppercase px-3 py-2">{labels.club(entry.club).name}</td>
                <td className="min-w-44 px-3 py-2"><div className="flex flex-wrap gap-1">{rosterActions(entry,head.revision)}</div></td>
                <td className="px-3 py-2">{editButton(entry,head.revision)}</td>
              </tr>)}</tbody>
            </table>
          </div>
          {!list.entries.length && <p>El orden está vacío.</p>}
          {(roster.error||linksError)&&<p role="alert" className="text-red-700">{roster.error||linksError} <button className={rosterButton} onClick={()=>{setEpoch(n=>n+1);roster.refresh();}}>Reintentar</button></p>}
          {matching && <StartRosterDialog key={matching.entry.position+':'+matching.kind} entry={matching.entry} kind={matching.kind} records={roster.records} linked={linked(matching.entry,matching.kind)} busy={busy} error={message} close={()=>{setMatching(null);setMessage('');}} save={(entry,request)=>void run(()=>saveEntry(c.id,{entry,revision:matching.revision},request))}/>}
          {editing && <RosterDialog title={`Editar binomio ${startEntryLabel(editing.entry)}`} close={()=>{setEditing(null);setMessage('');}} busy={busy}>
            <div className="grid gap-3 sm:grid-cols-2">
              {([{ key: 'rider', label: 'Jinete' }, { key: 'horse', label: 'Caballo' }, { key: 'category', label: 'Categoría' }, { key: 'club', label: 'Club' }] as const).map(({ key, label }) => <label key={key} className="text-sm font-semibold text-[#123E59]">{label}
                <input className="mt-1 block min-h-11 w-full rounded-lg border border-neutral-300 px-3 text-neutral-900" maxLength={key === 'category' ? 100 : 300} disabled={busy}
                  value={editing.entry[key] ?? ''} onChange={e => setEditing({ ...editing, entry: { ...editing.entry, [key]: e.target.value } })} />
              </label>)}
            </div>
            <div className="flex flex-wrap gap-3"><button type="button" disabled={busy || !editing.entry.rider.trim()} onClick={() => void run(() => saveEntry(c.id, editing))} className="min-h-11 rounded-lg bg-[#123E59] px-4 font-semibold text-white disabled:opacity-50">{busy ? 'Guardando…' : 'Guardar cambios'}</button><button type="button" disabled={busy} onClick={() => { setEditing(null); setMessage(''); }} className={rosterButton}>Cancelar</button></div>
            {message && <p role="alert" className="text-sm font-semibold text-[#A61E4D]">{message}</p>}
          </RosterDialog>}
        </div>}
      </div>;
    })}</div>}
    {historyClass && <div className="border border-neutral-200 rounded-lg p-3 space-y-2"><h3 className="font-semibold">Versiones · {label(historyClass)}</h3><p className="text-xs text-neutral-500">Hasta 100 versiones recientes. Restaurar crea una nueva versión después de revisarla.</p>
      {!history.length && <p className="text-sm">Todavía no hay versiones.</p>}
      {history.map(v => <div key={v.id} className="flex flex-wrap gap-2 justify-between text-sm"><span>{new Date(v.created_at).toLocaleString('es-AR')} · {v.entries.length} participantes · {v.source_name}</span><button disabled={busy} className="underline min-h-11 text-[#123E59]" onClick={() => { const c = targets.find(c => c.id === v.class_id)!; changeText(JSON.stringify([{ id: crypto.randomUUID(), classId: c.id, eventId, date: c.date, arenaId: c.arenaId, number: c.number, expectedRevision: startHeads.find(h => h.class_id === c.id)?.revision ?? null, sourceName: v.source_name, reviewed: true, uncertainties: [], entries: v.entries }], null, 2)); }}>Preparar restauración</button></div>)}
    </div>}
    {(mode !== 'manage' || Boolean(text)) && <>
    <p className="text-sm text-neutral-600">El orden admite números, letras y bises. Por ejemplo: A, B, 1, 1 bis, 2.</p>
    {dressage && <p className="text-sm text-neutral-600">En Adiestramiento, cada fila conserva su orden y admite un horario del binomio. En el JSON usá <code>scheduledTime</code> con formato HH:mm cuando figure en el original.</p>}
    <button className="min-h-11 underline text-[#123E59] font-semibold" onClick={exportTemplate} disabled={!targets.length || busy}>Descargar plantilla de pruebas para ChatGPT</button>
    <label className="block text-sm font-semibold">Lote revisado (JSON)<textarea className="block w-full min-h-48 mt-2 rounded-lg border border-neutral-300 p-3 text-xs font-mono" value={text} disabled={busy} onChange={e => changeText(e.target.value)} placeholder="Pegá el lote extraído y revisado con ChatGPT" /></label>
    <label className="block text-sm">O seleccioná el archivo JSON<input type="file" accept=".json,application/json" disabled={busy} className="block max-w-full my-2" onChange={async e => { const file = e.target.files?.[0]; if (!file) return; if (file.size > 10 * 1024 * 1024) { setMessage('El lote supera 10 MB.'); return; } changeText(await file.text()); e.target.value = ''; }} /></label>
    <button disabled={busy || !!startListsError} className="min-h-11 px-4 rounded-lg border border-neutral-300 font-semibold disabled:opacity-50" onClick={() => { try { setPreview(reviewStartImport(JSON.parse(text), classes, startHeads, eventId)); setConfirmed(false); setMessage(''); } catch (error) { setPreview(null); setMessage((error as Error).message); } }}>Revisar importación</button>
    {preview && <div className="space-y-4">
      {preview.map(item => <div key={item.classId} className="border border-neutral-200 rounded-lg p-3 min-w-0 max-w-full"><h3 className="font-semibold text-[#123E59] break-words">{label(item.classId)}</h3><p className="text-sm text-neutral-600 break-words">{item.sourceName} · {item.entries.length} participantes · {startHeads.find(h => h.class_id === item.classId)?.version_id ? 'Reemplazará el listado publicado; la versión anterior se conserva.' : 'Nueva publicación.'}</p>{!item.entries.length && <p className="text-amber-800">Se publicará un listado vacío con 0 participantes.</p>}<div className="max-h-96 overflow-y-auto min-w-0"><StartListRows entries={item.entries} /></div></div>)}
      <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1" checked={confirmed} disabled={busy} onChange={e => setConfirmed(e.target.checked)} />Verifiqué todas las filas contra el PDF original, la asociación de cada prueba y los reemplazos indicados, incluidos los listados vacíos.</label>
      <button disabled={busy || !confirmed || !!startListsError} className="min-h-11 px-4 rounded-lg bg-[#123E59] text-white font-semibold disabled:opacity-50" onClick={() => void run(async () => { await importStartLists(preview); setPreview(null); setText(''); setConfirmed(false); setHistory([]); setHistoryClass(''); setMessage('Lote publicado. Versiones anteriores y PDFs conservados.'); })}>{busy ? 'Guardando…' : 'Publicar lote revisado'}</button>
    </div>}
    </>}
    {message && !editing && <p role="status" className="text-sm font-semibold break-words">{message}</p>}
  </section>;
}
