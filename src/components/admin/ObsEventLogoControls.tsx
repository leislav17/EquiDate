import { useEffect, useRef, useState } from 'react';
import { ChevronDown, Save, Upload } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { obsUploadImageTypes, uploadObsEventLogo } from '../../lib/obsLogoUpload';
import { OBS_LOGO_BUCKET, obsUploadedLogoChoice, obsUploadedLogoName, isObsEntryLogo } from '../../utils/obsEntry';
import { OBS_EVENT_LOGO_FIELDS, normalizeObsEventLogos, type ObsEventLogos } from '../../utils/obsEventLogos';

const slots=[['start_order','Orden de ingreso'],['lower_left','Zócalo izquierdo'],['lower_right','Zócalo derecho']] as const;
type Slot=typeof slots[number][0];
type Choice={id:string;name:string};
const outline='inline-flex min-h-11 items-center gap-2 rounded-lg border border-[#123E59] px-3 text-sm font-bold text-[#123E59] disabled:opacity-50';
export function ObsEventLogoControls({eventId,onSaved}:{eventId:string;onSaved:()=>void}) {
  const [shouldLoad,setShouldLoad]=useState(false);
  const [draft,setDraft]=useState(()=>normalizeObsEventLogos(null));
  const [saved,setSaved]=useState(draft);
  const [loaded,setLoaded]=useState(false);
  const [retry,setRetry]=useState(0);
  const [feedback,setFeedback]=useState<{error:boolean;text:string}|null>(null);
  const [catalog,setCatalog]=useState<{uploaded:Choice[];sponsors:Choice[]}>({uploaded:[],sponsors:[]});
  const [uploading,setUploading]=useState<Slot|null>(null);
  const [saving,setSaving]=useState(false);
  const inputs=useRef<Partial<Record<Slot, HTMLInputElement|null>>>({});
  useEffect(()=>{
    if(!shouldLoad)return;
    let active=true;
    const controller=new AbortController();
    void Promise.all([
      supabase.from('obs_event_logo_defaults').select(OBS_EVENT_LOGO_FIELDS).eq('event_id',eventId).abortSignal(controller.signal).maybeSingle(),
      supabase.storage.from(OBS_LOGO_BUCKET).list(eventId,{limit:100,sortBy:{column:'created_at',order:'desc'}}),
      supabase.from('sponsors').select('id,name,image_url').eq('active',true).order('name').abortSignal(controller.signal),
    ]).then(([defaults,uploads,sponsors])=>{
      if(!active)return;
      if(defaults.error){setFeedback({error:true,text:'No se pudo consultar la configuración del concurso.'});return;}
      const next=normalizeObsEventLogos(defaults.data);
      setDraft(next);setSaved(next);setLoaded(true);
      setCatalog({
        uploaded:(uploads.data??[]).flatMap(({name})=>{const id=obsUploadedLogoChoice(name);return id?[{id,name:obsUploadedLogoName(name)}]:[];}),
        sponsors:(sponsors.data??[]).filter(isObsEntryLogo),
      });
      if(uploads.error||sponsors.error)setFeedback({error:true,text:'No se pudo cargar parte del catálogo de logos.'});
    }).catch(()=>{if(active)setFeedback({error:true,text:'No se pudieron cargar los logos del concurso.'});});
    return ()=>{active=false;controller.abort();};
  },[eventId,retry,shouldLoad]);
  const busy=!!uploading||saving;
  const dirty=slots.some(([key])=>draft[key]!==saved[key]);
  const select=(slot:Slot,value:string)=>{setDraft(previous=>({...previous,[slot]:value}));setFeedback(null);};
  async function upload(slot:Slot,file:File) {
    if(busy||!loaded)return;
    setUploading(slot);setFeedback(null);
    try{
      const logo=await uploadObsEventLogo(eventId,file);
      setCatalog(previous=>({...previous,uploaded:[logo,...previous.uploaded]}));
      select(slot,logo.id);
      setFeedback({error:false,text:'Logo adjuntado. Tocá Guardar logos para aplicarlo al concurso.'});
    }catch(error){setFeedback({error:true,text:error instanceof Error?error.message:'No se pudo adjuntar el logo.'});}
    finally{setUploading(null);}
  }
  async function save() {
    if(!loaded||busy||!dirty)return;
    setSaving(true);setFeedback(null);
    try{
      const {data,error}=await supabase.from('obs_event_logo_defaults').upsert({event_id:eventId,...draft},{onConflict:'event_id'}).select(OBS_EVENT_LOGO_FIELDS).single();
      if(error||!data)throw new Error('No se pudieron guardar los logos del concurso. Revisá el acceso e intentá de nuevo.');
      const next=normalizeObsEventLogos(data);setDraft(next);setSaved(next);
      setFeedback({error:false,text:'Logos guardados. Las pruebas sin un logo propio usan los del concurso.'});
      onSaved();
    }catch(error){setFeedback({error:true,text:error instanceof Error?error.message:'No se pudieron guardar los logos.'});}
    finally{setSaving(false);}
  }
  return <details onToggle={e=>{if(e.currentTarget.open)setShouldLoad(true);}} className="group/obs-logos rounded-xl border border-neutral-200 bg-white">
    <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between rounded-xl px-3 py-2 font-bold text-[#123E59] [&::-webkit-details-marker]:hidden">
      Logos para OBS <ChevronDown size={18} aria-hidden="true" className="transition-transform group-open/obs-logos:rotate-180"/>
    </summary>
    <div className="space-y-3 border-t border-neutral-200 p-3">
      <p className="text-xs text-neutral-600">Se usan en todas las pruebas de este concurso, salvo donde elijas otro logo en Transmisión para OBS.</p>
      <div className="grid gap-3 md:grid-cols-3">
        {slots.map(([slot,label])=><div key={slot} className="min-w-0 space-y-2">
          <label className="block space-y-1 text-xs font-bold text-[#123E59]">
            <span>{label}</span>
            <select className="block min-h-11 w-full min-w-0 rounded-lg border border-neutral-300 bg-white px-3 py-2 text-sm" value={draft[slot]} disabled={!loaded||busy} onChange={e=>select(slot,e.target.value)}>
              <option value="">Sin logo predeterminado</option>
              {draft[slot]&&![...catalog.uploaded,...catalog.sponsors].some(x=>x.id===draft[slot])&&<option value={draft[slot]}>Logo guardado</option>}
              {catalog.uploaded.length>0&&<optgroup label="Adjuntos del concurso">{catalog.uploaded.map(x=><option key={x.id} value={x.id}>{x.name}</option>)}</optgroup>}
              {catalog.sponsors.length>0&&<optgroup label="Catálogo de Sponsors">{catalog.sponsors.map(x=><option key={x.id} value={x.id}>{x.name}</option>)}</optgroup>}
            </select>
          </label>
          <input type="file" hidden accept={obsUploadImageTypes.join(',')} ref={el=>{inputs.current[slot]=el;}} onChange={e=>{const file=e.currentTarget.files?.[0];e.currentTarget.value='';if(file)void upload(slot,file);}} />
          <button type="button" aria-label={`Adjuntar logo: ${label}`} className={outline} disabled={!loaded||busy} onClick={()=>inputs.current[slot]?.click()}>
            <Upload size={16} aria-hidden="true"/>{uploading===slot?'Adjuntando…':'Adjuntar logo'}
          </button>
        </div>)}
      </div>
      {!loaded&&!feedback&&<p role="status" className="text-xs text-neutral-600">Cargando logos…</p>}
      {feedback&&<p role={feedback.error?'alert':'status'} className={feedback.error?'text-xs text-red-700':'text-xs text-green-700'}>{feedback.text}</p>}
      {!loaded&&feedback?.error&&<button type="button" className={outline} onClick={()=>{setFeedback(null);setRetry(x=>x+1);}}>Reintentar</button>}
      <button type="button" className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-[#A61E4D] px-3 text-sm font-bold text-white disabled:opacity-50" disabled={!loaded||busy||!dirty} onClick={()=>void save()}>
        <Save size={16} aria-hidden="true"/>{saving?'Guardando…':'Guardar logos'}
      </button>
    </div>
  </details>;
}
