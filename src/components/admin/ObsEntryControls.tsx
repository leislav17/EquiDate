import { useEffect, useState } from 'react';
import { Copy, ExternalLink } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { isObsEntryLogo, normalizeObsEntryOptions, obsEntryUrl, OBS_ENTRY_SIZE, OBS_ENTRY_TEXT_MAX, type ObsEntryLogo, type ObsEntryOptions } from '../../utils/obsEntry';

const outline='inline-flex min-h-11 items-center gap-2 rounded-lg border border-[#123E59] px-3 text-sm font-bold text-[#123E59] hover:bg-slate-50';
const field='block w-full min-w-0 rounded-lg border border-neutral-300 bg-white px-3 py-2 text-sm text-[#123E59]';
export function ObsEntryControls({classId,className}: {classId:string; className:string}) {
  const storageKey='equidate:obs-entry:'+classId;
  const [draft,setDraft]=useState<ObsEntryOptions>(()=>{
    try { return normalizeObsEntryOptions(JSON.parse(localStorage.getItem(storageKey)??'null')); }
    catch { return normalizeObsEntryOptions(null); }
  });
  const [logos,setLogos]=useState<ObsEntryLogo[]>([]);
  const [logoError,setLogoError]=useState(false);
  const [copied,setCopied]=useState(false);

  useEffect(()=>{
    const controller=new AbortController();
    void supabase.from('sponsors').select('id,name,image_url').eq('active',true).order('name')
      .abortSignal(controller.signal).then(({data,error})=>{
        if(controller.signal.aborted)return;
        if(error){setLogoError(true);return;}
        setLogos((data??[]).filter(isObsEntryLogo));
      });
    return ()=>controller.abort();
  },[]);
  function update(key:keyof ObsEntryOptions,value:string) {
    const next={...draft,[key]:value};
    setDraft(next);setCopied(false);
    try { localStorage.setItem(storageKey,JSON.stringify(normalizeObsEntryOptions(next))); } catch { /* link works without local storage */ }
  }
  const url=obsEntryUrl(window.location.origin,classId,draft);
  const logoSelect=(key:'broadcaster'|'club',label:string)=><label className="block min-w-0 space-y-1 text-xs font-bold text-[#123E59]">
    <span>{label}</span>
    <select value={draft[key]} onChange={e=>update(key,e.target.value)} className={field}>
      <option value="">Sin logo</option>
      {draft[key]&&!logos.some(row=>row.id===draft[key])&&<option value={draft[key]}>Logo no disponible</option>}
      {logos.map(row=><option key={row.id} value={row.id}>{row.name}</option>)}
    </select>
  </label>;
  return <section aria-label="Zócalo de ingreso" className="rounded-lg border border-neutral-200 p-3">
    <h2 className="text-sm font-bold text-[#123E59]">Zócalo de ingreso</h2>
    <p className="mt-1 text-xs text-neutral-600">Estos ajustes solo cambian lo que se muestra en OBS.</p>
    <div className="mt-3 grid gap-3 sm:grid-cols-2">
      <label className="block min-w-0 space-y-1 text-xs font-bold text-[#123E59]"><span>Nombre de la prueba (opcional)</span>
        <input value={draft.title} placeholder={className} maxLength={OBS_ENTRY_TEXT_MAX} onChange={e=>update('title',e.target.value)} className={field}/>
      </label>
      <label className="block min-w-0 space-y-1 text-xs font-bold text-[#123E59]"><span>Categorías (opcional)</span>
        <input value={draft.categories} placeholder="Categoría del binomio" maxLength={OBS_ENTRY_TEXT_MAX} onChange={e=>update('categories',e.target.value)} className={field}/>
      </label>
      {logoSelect('broadcaster','Logo de la transmisión (izquierda)')}
      {logoSelect('club','Logo del club (derecha)')}
    </div>
    <p className="mt-2 text-xs text-neutral-600">{logoError?'No se pudieron consultar los logos.':'Podés elegir logos del catálogo de Sponsors del admin.'}</p>
    <div className="mt-3 flex flex-wrap items-center gap-2">
      <button type="button" className={outline} onClick={async()=>{
        try {await navigator.clipboard.writeText(url.href);setCopied(true);}
        catch {window.prompt('Copiá este enlace para OBS',url.href);}
      }}><Copy size={16} aria-hidden="true"/>Copiar enlace</button>
      <button type="button" className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-[#123E59] px-3 text-sm font-bold text-white hover:bg-[#0d324a]"
        onClick={()=>window.open(obsEntryUrl(window.location.origin,classId,draft,true).href,'_blank','noopener,noreferrer')}>
        <ExternalLink size={16} aria-hidden="true"/>Ver zócalo
      </button>
      <span role="status" className="text-xs font-semibold text-green-700">{copied?'Enlace copiado':''}</span>
    </div>
    <p className="mt-2 text-xs text-neutral-600">Fuente de navegador: {OBS_ENTRY_SIZE.width} × {OBS_ENTRY_SIZE.height} px. Cambia con el binomio en pista mientras el vivo está compartido. Si cambiás estas opciones, copiá de nuevo el enlace.</p>
  </section>;
}
