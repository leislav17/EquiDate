import { useEffect, useState } from 'react';
import { supabase } from '../../lib/supabase';
import { podiumPlaces, podiumReady, togglePodiumPlace, type PodiumPlace, type PodiumSelection } from '../../utils/championshipFinal';

type CupState = { enabled: boolean; visible: boolean; selection: PodiumSelection };
const blank:CupState={enabled:false,visible:false,selection:{}};
const linkButton='inline-flex min-h-10 items-center rounded-lg border border-[#123E59] px-3 text-sm font-bold text-[#123E59] disabled:opacity-50';

function normalize(value: CupState | null | undefined): CupState {
  if(!value)return blank;
  const selection:PodiumSelection={};
  for(const [place] of podiumPlaces)if(typeof value.selection?.[place]==='string')selection[place]=value.selection[place];
  return {enabled:value.enabled===true,visible:value.visible===true,selection};
}

export function ChampionshipFinalCheckbox({classId}:{classId:string}) {
  const [value,setValue]=useState<boolean|null>(null);
  const [working,setWorking]=useState(false);
  const [error,setError]=useState('');
  useEffect(()=>{
    const abort=new AbortController();
    supabase.rpc('equidate_championship_final',{target_class:classId}).abortSignal(abort.signal).then(({data,error})=>{
      if(abort.signal.aborted)return;
      if(error){setError('No se pudo consultar si es una final de campeonato.');return;}
      setValue(normalize(data).enabled);
    });
    return ()=>abort.abort();
  },[classId]);
  const update=async(enabled:boolean)=>{
    setWorking(true);setError('');
    try{
      const {data,error}=await supabase.rpc('equidate_championship_final',{target_class:classId,action:'configure',set_enabled:enabled});
      if(error||!data)throw new Error();
      setValue(normalize(data).enabled);
    }catch{setError('No se pudo guardar la opción de campeonato.');}
    finally{setWorking(false);}
  };
  return <div className="rounded-xl border border-neutral-200 bg-white px-3 py-2">
    <label className="inline-flex min-h-9 items-center gap-2 text-sm font-bold text-[#123E59]"><input className="size-4 accent-[#A61E4D]" type="checkbox"
      checked={value===true} disabled={value===null||working} onChange={e=>void update(e.target.checked)}/>Final de campeonato</label>
    <p className="text-xs text-neutral-600">Habilita la selección manual del podio y su placa para OBS. Se guarda al cambiar la casilla.</p>
    {error&&<p role="alert" className="mt-1 text-xs text-red-700">{error}</p>}
  </div>;
}

export function useLiveChampionship(classId:string) {
  const [saved,setSaved]=useState<{classId:string; state:CupState}|null>(null);
  const [draft,setDraft]=useState<{classId:string; selection:PodiumSelection}|null>(null);
  const [change,setChange]=useState<{classId:string; busy:boolean; message:string; error:boolean}|null>(null);
  const cup=saved?.classId===classId?saved.state:blank;
  const selection=draft?.classId===classId?draft.selection:cup.selection;
  const active=change?.classId===classId?change:null;
  useEffect(()=>{
    if(!classId)return;
    const abort=new AbortController();
    supabase.rpc('equidate_championship_final',{target_class:classId}).abortSignal(abort.signal).then(({data,error})=>{
      if(!abort.signal.aborted&&!error)setSaved({classId,state:normalize(data)});
    });
    return ()=>abort.abort();
  },[classId]);
  const setPlace=(place:PodiumPlace,key:string,checked:boolean)=>{
    if(!cup.enabled||active?.busy)return;
    setDraft(current=>({classId,selection:togglePodiumPlace(current?.classId===classId?current.selection:cup.selection,place,key,checked)}));
    setChange(null);
  };
  const write=async(action:'save'|'publish'|'hide')=>{
    if(!cup.enabled||active?.busy||(action==='publish'&&!podiumReady(selection)))return;
    setChange({classId,busy:true,message:'',error:false});
    try{
      const {data,error}=await supabase.rpc('equidate_championship_final',{
        target_class:classId,action,...(action==='hide'?{}:{selection}),
      });
      if(error||!data)throw new Error();
      setSaved({classId,state:normalize(data)});
      if(action!=='hide')setDraft(current=>current?.classId===classId?null:current);
      setChange({classId,busy:false,message:action==='publish'?'Podio visible en OBS.':action==='hide'?'Podio oculto en OBS.':'Borrador guardado.',error:false});
    }catch{
      setChange({classId,busy:false,message:'No se guardó el podio. Revisá los binomios seleccionados y volvé a intentar.',error:true});
    }
  };
  return {classId,enabled:cup.enabled,visible:cup.visible,selection,setPlace,write,
    busy:active?.busy===true,message:active?.message??'',error:active?.error===true};
}

type ChampionshipController=ReturnType<typeof useLiveChampionship>;

export function PodiumChecks({championship,entryKey,name,blocked=false}:{
  championship:ChampionshipController;entryKey:string;name:string;blocked?:boolean;
}){
  if(!championship.enabled||blocked)return null;
  return <fieldset className="mt-2 flex flex-wrap gap-x-3 border-t border-neutral-200" disabled={championship.busy}>
    <legend className="text-xs font-bold text-[#A61E4D]">Campeonato</legend>
    {podiumPlaces.map(([key,label])=><label key={key} className="inline-flex min-h-9 items-center gap-1.5 text-xs font-semibold text-[#123E59]">
      <input type="checkbox" className="size-4 accent-[#A61E4D]" checked={championship.selection[key]===entryKey}
        aria-label={label+' del campeonato: '+name} onChange={e=>championship.setPlace(key,entryKey,e.target.checked)}/>{label}</label>)}
  </fieldset>;
}

export function ChampionshipPlateControls({championship}:{championship:ChampionshipController}){
  const href='/obs/campeonato/'+championship.classId;
  const [copy,setCopy]=useState(false);
  if(!championship.enabled)return null;
  return <section className="space-y-2 rounded-xl border border-neutral-200 bg-white p-3" aria-label="Resultado del campeonato">
    <h3 className="font-bold text-[#123E59]">Resultado del campeonato</h3>
    <p className="text-xs text-neutral-600">Marcá los tres puestos dentro de los binomios del último recorrido. Esto no cambia los resultados de la prueba.</p>
    <div className="flex flex-wrap gap-2">
      <button type="button" className={linkButton} onClick={async()=>{
        const url=window.location.origin+href;
        try{await navigator.clipboard.writeText(url);setCopy(true);}
        catch{window.prompt('Copiá este enlace para OBS',url);}
      }}>{copy?'Enlace copiado':'Copiar enlace para OBS'}</button>
      <a className={linkButton} href={href+'?vista'} target="_blank" rel="noreferrer">Ver placa</a>
      <button type="button" disabled={championship.busy} className={linkButton} onClick={()=>void championship.write('save')}>Guardar borrador</button>
      <button type="button" disabled={championship.busy||!podiumReady(championship.selection)} className="min-h-10 rounded-lg bg-[#A61E4D] px-3 text-sm font-bold text-white disabled:opacity-50"
        onClick={()=>void championship.write('publish')}>{championship.visible?'Actualizar placa en OBS':'Mostrar en OBS'}</button>
      {championship.visible&&<button type="button" disabled={championship.busy} className={linkButton} onClick={()=>void championship.write('hide')}>Ocultar de OBS</button>}
    </div>
    <p className="text-xs text-neutral-600">Fuente de navegador: 1920 × 1080 px. {championship.visible?'La placa está visible.':'La placa está oculta.'}</p>
    {championship.message&&<p role={championship.error?'alert':'status'} className={championship.error?'text-sm text-red-700':'text-sm text-green-700'}>{championship.message}</p>}
  </section>;
}
