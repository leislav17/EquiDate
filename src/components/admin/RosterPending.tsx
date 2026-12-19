import { useEffect, useMemo, useState } from 'react';
import { supabase } from '../../lib/supabase';
import { useEquestrian } from '../../context/EquestrianContext';
import { findProfiles, profileLabel, rosterNormalize, type Profile } from '../../utils/numberedRegistry';
import type { RosterPendingRow } from '../../utils/rosterPublication';
import { rosterButton, rosterInput, rosterPrimary } from './RosterControls';

export function RosterPending({records,refreshRoster}:{records:Profile[];refreshRoster:()=>void}) {
 const {refreshData}=useEquestrian();
 const [rows,setRows]=useState<RosterPendingRow[]>([]);
 const [total,setTotal]=useState(0);
 const [page,setPage]=useState(0);
 const [epoch,setEpoch]=useState(0);
 const [reading,setReading]=useState(true);
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState('');
 const [notice,setNotice]=useState('');
 const [row,setRow]=useState<RosterPendingRow|null>(null);
 const [query,setQuery]=useState('');
 const [name,setName]=useState('');
 const [selected,setSelected]=useState<number|null>(null);
 const [create,setCreate]=useState(false);
 const [remember,setRemember]=useState(false);
 useEffect(()=>{
   const abort=new AbortController();
   setReading(true);setError('');
   void supabase.rpc('equidate_roster_pending',{page_offset:page*40}).abortSignal(abort.signal).then(({data,error})=>{
    if(abort.signal.aborted)return;
    setReading(false);
    if(error){setError(error.message);return;}
    setRows(data?.items??[]);setTotal(data?.total??0);
    if(page>0 && page*40>=data?.total)setPage(Math.max(0,Math.ceil(data.total/40)-1));
   });
   return ()=>abort.abort();
 },[epoch,page]);
 const options=useMemo(()=>{
   if(!row)return [];
   if(!query.trim())return findProfiles(records,[row.imported_name],row.kind).map(i=>i.profile);
   const terms=rosterNormalize(query).split(' ').filter(Boolean);
   if(!terms.length)return [];
   return records.filter(r=>r.kind===row.kind&&r.merged_into==null
     &&terms.every(term=>rosterNormalize([r.name,r.club,r.category,...(r.extra_categories??[]),String(r.number)].filter(Boolean).join(' ')).includes(term))).slice(0,12);
 },[records,row,query]);
 function begin(next:RosterPendingRow) {
   setRow(next);setSelected(null);setCreate(false);setName(next.imported_name);setQuery('');setRemember(false);setError('');setNotice('');
 }
 async function resolve() {
  if(!row||busy||(create?!name.trim():selected==null))return;
  setBusy(true);setError('');
  try{
    const {data,error}=await supabase.rpc('equidate_resolve_roster_pending',{
     list_source:row.source,list_version:row.version_id,list_position:row.position,entity_kind:row.kind,
     selected_profile:create?null:selected,new_name:create?name.trim():null,remember_variant:remember,
    });
    if(error)throw error;
    setNotice(data===1?'Vínculo guardado.':data+' vínculos guardados.');
    setRow(null);setEpoch(x=>x+1);refreshRoster();
    void refreshData().catch(()=>{});
  }catch(e){setError((e as Error).message||'No se pudo guardar.');}
  finally{setBusy(false);}
 }
 return <section aria-label="Pendientes de vincular" className="space-y-4 rounded-xl border border-slate-200 bg-white p-4">
  <header><h2 className="text-lg font-bold text-[#123E59]">Pendientes de vincular {reading?'':`(${total})`}</h2>
  <p className="text-sm text-slate-600">Los listados ya están publicados. Vincular una ficha actualiza el nombre público sin cambiar los datos de la prueba.</p></header>
  {error&&<p role="alert" className="text-red-700">{error} <button className={rosterButton} onClick={()=>setEpoch(x=>x+1)}>Actualizar</button></p>}
  {notice&&<p role="status">{notice}</p>}
  {reading&&<p role="status">Cargando pendientes…</p>}
  {!reading&&!error&&!total&&<p>No hay pendientes de las cargas nuevas.</p>}
  {row&&<div className="space-y-3 rounded-xl border border-[#123E59]/35 p-3">
    <div className="flex flex-wrap justify-between gap-2">
     <p className="font-semibold">{row.kind==='rider'?'Jinete':'Caballo'}: {row.imported_name||'(sin nombre)'}</p>
     <button className={rosterButton} disabled={busy} onClick={()=>setRow(null)}>Cerrar revisión</button>
    </div>
    <p className="text-sm">{row.event_name} · {row.event_date} · P{row.number} · {row.class_name}</p>
    {row.kind==='rider'&&(row.imported_club||row.imported_category)&&<p className="text-sm">En el listado: {[row.imported_club,row.imported_category].filter(Boolean).join(' · ')}</p>}
    {create?<label>Nombre nuevo<input className={rosterInput} value={name} maxLength={300} disabled={busy} onChange={e=>setName(e.target.value)}/></label>:<>
      <label>Buscar ficha por nombre, número, club o categoría<input className={rosterInput} type="search" value={query} disabled={busy} onChange={e=>setQuery(e.target.value)}/></label>
      {!options.length&&<p className="text-sm">No hay sugerencias con esa búsqueda.</p>}
      <fieldset className="space-y-1"><legend className="sr-only">Fichas del padrón</legend>
       {options.map(p=><label key={p.number} className="flex min-h-10 items-center gap-2">
        <input type="radio" name="pending-roster-profile" checked={selected===p.number} disabled={busy} onChange={()=>setSelected(p.number)}/>
        <span>{profileLabel(p)}{p.club?' · '+p.club:''}{p.kind==='rider'&&[p.category,...(p.extra_categories??[])].filter(Boolean).length>0?' · '+[p.category,...(p.extra_categories??[])].filter(Boolean).join(' / '):''}</span>
       </label>)}
      </fieldset>
      {selected!=null&&<p className="text-sm font-semibold">Ficha seleccionada: {records.find(p=>p.number===selected)?.name??'#'+selected}</p>}
    </>}
    {row.imported_name&&<label className="flex items-start gap-2 text-sm">
      <input type="checkbox" className="mt-1" checked={remember} disabled={busy} onChange={e=>setRemember(e.target.checked)}/>
      Recordar este nombre y resolver otras apariciones idénticas si no hay ambigüedad.
    </label>}
    <div className="flex flex-wrap gap-2">
      <button className={rosterPrimary} disabled={busy||(create?!name.trim():selected==null)} onClick={()=>void resolve()}>{busy?'Guardando…':create?'Crear ficha y vincular':'Vincular ficha'}</button>
      <button className={rosterButton} disabled={busy} onClick={()=>{setCreate(!create);setSelected(null);}}>{create?'Volver a buscar':'Crear una ficha nueva'}</button>
    </div>
  </div>}
  <ul className="divide-y divide-slate-100">{rows.map(item=><li className="flex flex-wrap items-center justify-between gap-2 py-2" key={`${item.source}:${item.version_id}:${item.position}:${item.kind}`}>
    <div><p className="font-semibold">{item.kind==='rider'?'Jinete':'Caballo'} · {item.imported_name||'(sin nombre)'}</p>
    <p className="text-sm text-slate-600">{item.source==='start'?'Orden de ingreso':'Resultado oficial'} · {item.event_name} · {item.event_date} · P{item.number} · fila {item.position}</p></div>
    <button className={rosterButton} disabled={busy||reading} onClick={()=>begin(item)}>Revisar</button>
  </li>)}</ul>
  {total>40&&<nav className="flex justify-between" aria-label="Páginas de pendientes"><button className={rosterButton} disabled={page===0||reading||busy} onClick={()=>setPage(p=>p-1)}>Anterior</button><button className={rosterButton} disabled={(page+1)*40>=total||reading||busy} onClick={()=>setPage(p=>p+1)}>Siguiente</button></nav>}
 </section>;
}
