import { useEffect, useState } from 'react';
import { ChevronDown, Copy, ExternalLink, Save } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { OBS_START_PATH, OBS_START_SIZE, OBS_START_PAGE_SIZE } from '../../utils/obsStartOrder';
import { normalizeObsEntryOptions, obsEntrySourceUrl, OBS_ENTRY_SIZE, OBS_ENTRY_TEXT_MAX, type ObsEntryOptions } from '../../utils/obsEntry';

const outline='inline-flex min-h-11 items-center gap-2 rounded-lg border border-[#123E59] px-3 text-sm font-bold text-[#123E59] hover:bg-slate-50';
const field='block w-full min-w-0 rounded-lg border border-neutral-300 bg-white px-3 py-2 text-sm text-[#123E59] placeholder:text-neutral-500';
// Map independent order settings to the shared form's three input slots.
function readStartOrderOptions(data:unknown): ObsEntryOptions {
  const settings=data as {logo?:unknown;classTitle?:unknown;eventTitle?:unknown}|null;
  return normalizeObsEntryOptions({club:settings?.logo,title:settings?.classTitle,categories:settings?.eventTitle});
}
export function ObsEntryControls({classId,className,eventName,categoryHint,startOrder=false}: {classId:string; className:string;eventName:string;categoryHint?:string;startOrder?:boolean}) {
  const storageKey='equidate:obs-entry:'+classId;
  const [draft,setDraft]=useState<ObsEntryOptions>(()=>{
    if(startOrder)return normalizeObsEntryOptions(null);
    try { return normalizeObsEntryOptions(JSON.parse(localStorage.getItem(storageKey)??'null')); }
    catch { return normalizeObsEntryOptions(null); }
  });
  const [saved,setSaved]=useState<ObsEntryOptions|null>(null);
  const [settingsStatus,setSettingsStatus]=useState<'loading'|'ready'|'error'>('loading');
  const [settingsReload,setSettingsReload]=useState(0);
  const [saving,setSaving]=useState(false);
  const [saveFeedback,setSaveFeedback]=useState<{error:boolean;text:string}|null>(null);
  const [copied,setCopied]=useState(false);

  useEffect(()=>{
    const controller=new AbortController();
    const request=startOrder?supabase.rpc('equidate_obs_start_order_header',{target_class:classId})
      :supabase.rpc('equidate_obs_entry_settings',{target_class:classId});
    void request
      .abortSignal(controller.signal).then(({data,error})=>{
        if(controller.signal.aborted)return;
        if(error){setSettingsStatus('error');return;}
        const current=startOrder?readStartOrderOptions(data):normalizeObsEntryOptions(data);
        setSaved(current);
        if(data!=null)setDraft(current); // keep a previous local draft only until the first server save
        setSettingsStatus('ready');
      });
    return ()=>controller.abort();
  },[classId,settingsReload,startOrder]);

  function update(key:'title'|'categories',value:string) {
    setSaveFeedback(null);
    setDraft(current=>({...current,[key]:value}));
  }
  // Keep any old logo values intact for backward compatibility; only captions can change here.
  const normalized=normalizeObsEntryOptions({title:draft.title,categories:draft.categories,broadcaster:saved?.broadcaster,club:saved?.club});
  const dirty=!!saved&&(normalized.title!==saved.title||normalized.categories!==saved.categories);
  const canEdit=settingsStatus==='ready'&&!saving;
  async function saveSettings() {
    if(!canEdit||!dirty)return;
    setSaving(true);setSaveFeedback(null);
    try{
      const {data,error}=await (startOrder?supabase.rpc('equidate_obs_start_order_header',{target_class:classId,replacement:{logo:normalized.club,classTitle:normalized.title,eventTitle:normalized.categories}})
        :supabase.rpc('equidate_obs_entry_settings',{target_class:classId,replacement:normalized}));
      if(error||data==null)throw new Error('No se pudieron guardar los cambios. OBS sigue mostrando la versión anterior.');
      const current=startOrder?readStartOrderOptions(data):normalizeObsEntryOptions(data);
      setSaved(current);setDraft(current);
      if(!startOrder)try {localStorage.removeItem(storageKey);}catch{/* legacy local draft is optional */}
      setSaveFeedback({error:false,text:startOrder?'Guardado. El orden de ingreso se actualiza con el mismo enlace.':'Guardado. El zócalo se actualiza con el mismo enlace.'});
    }catch(error){
      setSaveFeedback({error:true,text:error instanceof Error?error.message:'No se pudieron guardar los cambios.'});
    }finally{setSaving(false);}
  }
  const url=startOrder?new URL(OBS_START_PATH+classId,window.location.origin):obsEntrySourceUrl(window.location.origin,classId);
  const previewUrl=new URL(url);previewUrl.searchParams.set('vista','');
  const heading=startOrder?'Orden de ingreso':'Zócalo de ingreso';
  const size=startOrder?OBS_START_SIZE:OBS_ENTRY_SIZE;
  return <details className="group/obs-settings rounded-lg border border-neutral-200">
    <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-lg px-3 py-2 text-sm font-bold text-[#123E59] [&::-webkit-details-marker]:hidden">
      {heading}
      <ChevronDown size={18} aria-hidden="true" className="shrink-0 transition-transform group-open/obs-settings:rotate-180" />
    </summary>
    <div className="border-t border-neutral-200 p-3">
    <p className="mt-1 text-xs text-neutral-600">Estos ajustes solo cambian lo que se muestra en OBS.</p>
    <div className="mt-3 grid gap-3 sm:grid-cols-2">
      {startOrder?<>
      <label className="block min-w-0 space-y-1 text-xs font-bold text-[#123E59]"><span>Nombre del concurso en OBS (opcional)</span>
        <input disabled={!canEdit} value={draft.categories} placeholder={eventName} maxLength={OBS_ENTRY_TEXT_MAX} onChange={e=>update('categories',e.target.value)} className={field}/>
      </label>
      <label className="block min-w-0 space-y-1 text-xs font-bold text-[#123E59]"><span>Datos de la prueba en OBS (opcional)</span>
        <input disabled={!canEdit} value={draft.title} placeholder={className} maxLength={OBS_ENTRY_TEXT_MAX} onChange={e=>update('title',e.target.value)} className={field}/>
      </label>
      </>:<>
      <label className="block min-w-0 space-y-1 text-xs font-bold text-[#123E59]"><span>Nombre de la prueba (opcional)</span>
        <input disabled={!canEdit} value={draft.title} placeholder={className} maxLength={OBS_ENTRY_TEXT_MAX} onChange={e=>update('title',e.target.value)} className={field}/>
      </label>
      <label className="block min-w-0 space-y-1 text-xs font-bold text-[#123E59]"><span>Categorías (opcional)</span>
        <input disabled={!canEdit} value={draft.categories} placeholder={categoryHint||'Ej.: 2DA · 3RA MY'} maxLength={OBS_ENTRY_TEXT_MAX} onChange={e=>update('categories',e.target.value)} className={field}/>
      </label>
      </>}
    </div>
    <p className="mt-2 text-xs text-neutral-600">Si dejás un texto vacío, se muestra el original.</p>
    {settingsStatus==='loading'&&<p role="status" className="mt-2 text-xs text-neutral-600">Cargando ajustes…</p>}
    {settingsStatus==='error'&&<div className="mt-2 flex items-center gap-2 text-xs text-red-700">
      <p role="alert">No se pudieron cargar los ajustes.</p>
      <button type="button" className={outline} onClick={()=>{setSettingsStatus('loading');setSettingsReload(x=>x+1);}}>Reintentar</button>
    </div>}
    {saveFeedback&&<p className={saveFeedback.error?'mt-2 text-xs text-red-700':'mt-2 text-xs text-green-700'} role={saveFeedback.error?'alert':'status'}>{saveFeedback.text}</p>}
    {settingsStatus==='ready'&&dirty&&!saveFeedback&&<p className="mt-2 text-xs font-semibold text-[#A61E4D]">Cambios sin guardar.</p>}
    <div className="mt-3 flex flex-wrap items-center gap-2">
      <button type="button" disabled={!canEdit||!dirty} onClick={()=>void saveSettings()}
        className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-[#A61E4D] px-3 text-sm font-bold text-white hover:bg-[#85163c] disabled:opacity-50">
        <Save size={16} aria-hidden="true"/>{saving?'Guardando…':'Guardar'}
      </button>
      <button type="button" className={outline} onClick={async()=>{
        try {await navigator.clipboard.writeText(url.href);setCopied(true);}
        catch {window.prompt('Copiá este enlace para OBS',url.href);}
      }}><Copy size={16} aria-hidden="true"/>Copiar enlace</button>
      <button type="button" className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-[#123E59] px-3 text-sm font-bold text-white hover:bg-[#0d324a]"
        onClick={()=>window.open(previewUrl.href,'_blank','noopener,noreferrer')}>
        <ExternalLink size={16} aria-hidden="true"/>{startOrder?'Ver orden de ingreso':'Ver zócalo'}
      </button>
      <span role="status" className="text-xs font-semibold text-green-700">{copied?'Enlace copiado':''}</span>
    </div>
    <p className="mt-2 text-xs text-neutral-600">Fuente de navegador: {size.width} × {size.height} px. {startOrder?`Muestra hasta ${OBS_START_PAGE_SIZE} binomios por tanda, aunque todavía no haya empezado el vivo.`: 'Cambia con el binomio en pista mientras el vivo está compartido.'} Los cambios guardados se reflejan en el mismo enlace.</p>
    </div>
  </details>;
}
