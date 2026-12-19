import { useEffect, useId, useRef, useState } from 'react';
import { Asterisk, Check, X } from 'lucide-react';
import { supabase } from '../../lib/supabase';

type Candidate = {id:string;name:string;club?:string|null;category?:string|null};
export type Suggestion = {entry_key:string;kind:'rider'|'horse';name:string;linked:boolean;suggestions:Candidate[]};
type Context = {eventId:string;classId:string;versionId:string;sourceSignature:string};

export function useLiveRosterSuggestions({eventId,classId,versionId,sourceSignature}:Context) {
  const scope=JSON.stringify([eventId,classId,versionId,sourceSignature]);
  const rpcArgs={target_event:eventId,target_class:classId,start_version:versionId||null};
  const [state,setState]=useState<{scope:string;rows:Suggestion[]}|null>(null);
  const generation=useRef(0);
  useEffect(()=>{
    if(!classId)return;
    const token=++generation.current;
    const abort=new AbortController();
    void supabase.rpc('equidate_live_roster_suggestions',rpcArgs).abortSignal(abort.signal).then(({data,error})=>{
      if(!abort.signal.aborted&&generation.current===token&&!error&&Array.isArray(data))setState({scope,rows:data});
    },()=>{});
    return ()=>abort.abort();
  },[eventId,classId,versionId,scope]);
  return {
    rows:state?.scope===scope?state.rows:[],
    decide:async(row:Suggestion,profile:string|null)=>{
      const token=++generation.current;
      const {data,error}=await supabase.rpc('equidate_live_roster_suggestions',{
        ...rpcArgs,action:profile===null?'reject':'accept',target_key:row.entry_key,
        target_kind:row.kind,target_profile:profile,expected_name:row.name,
      });
      if(error||!Array.isArray(data))return false;
      if(generation.current===token)setState({scope,rows:data});
      return true;
    }
  };
}

export function LiveRosterSuggestion({row,disabled,decide}:{row:Suggestion;disabled:boolean;decide:(profile:string|null)=>Promise<boolean>}) {
  const id=useId();
  const [hovered,setHovered]=useState(false);
  const [pinned,setPinned]=useState(false);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const lock=useRef(false);
  const open=hovered||pinned;
  const field=row.kind==='rider'?'jinete':'caballo';
  const submit=async(profile:string|null)=>{
    if(lock.current||disabled)return;
    lock.current=true;setBusy(true);setError('');
    try {if(!await decide(profile))throw new Error();}
    catch {setError('No se pudo guardar la decisión. Revisá el binomio y volvé a intentar.');}
    finally {lock.current=false;setBusy(false);}
  };
  return <div className="mt-1 text-xs" onPointerLeave={()=>setHovered(false)}
    onKeyDown={event=>{if(event.key==='Escape'){setHovered(false);setPinned(false);}}}>
    <button type="button" aria-label={`Sugerencia de ${field} para ${row.name}`} title={`Sugerencia del padrón: ${field}`}
      aria-expanded={open} aria-controls={id} className="min-h-9 rounded px-1 text-[#8d1943] hover:bg-rose-50 focus-visible:outline focus-visible:outline-2"
      onPointerEnter={event=>{if(event.pointerType==='mouse')setHovered(true);}}
      onClick={()=>{if(open && pinned){setPinned(false);setHovered(false);}else setPinned(true);}}><Asterisk aria-hidden="true" size={20}/></button>
    <div id={id} hidden={!open} className="max-w-sm rounded-lg border border-rose-200 bg-white p-2 shadow-sm">
      <p className="mb-1 font-bold text-[#123E59]">Sugerencia del padrón · {field}</p>
      <ul className="divide-y divide-neutral-100">
        {row.suggestions.map(candidate=><li key={candidate.id} className="flex items-center justify-between gap-2 py-1">
          <div className="min-w-0 break-words"><span className="font-semibold">{candidate.name}</span>
            {(candidate.club||candidate.category)&&<span className="block text-neutral-600">{[candidate.club,candidate.category].filter(Boolean).join(' · ')}</span>}
          </div>
          <button type="button" disabled={disabled||busy} onClick={()=>void submit(candidate.id)} title="Vincular al padrón"
            aria-label={`Vincular con ${candidate.name}`} className="min-h-9 min-w-9 rounded text-green-800 hover:bg-green-50 disabled:opacity-50"><Check className="mx-auto" size={18} aria-hidden="true"/></button>
        </li>)}
      </ul>
      <button type="button" disabled={disabled||busy} onClick={()=>void submit(null)} className="mt-1 inline-flex min-h-9 items-center gap-1 rounded px-1 font-semibold text-[#8d1943] hover:bg-rose-50 disabled:opacity-50"><X size={16} aria-hidden="true"/>Dejar como está</button>
      {error&&<p role="alert" className="mt-1 text-red-700">{error}</p>}
    </div>
  </div>;
}
