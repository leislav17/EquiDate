import {useEffect,useRef,useState} from 'react';
import {Trophy,ArrowUp,ArrowDown} from 'lucide-react';
import {supabase} from '../../lib/supabase';
import {applyChampionshipTieBreak,rankChampionshipTieBreak,seedTieEntries,tiedChampionshipGroups,type ChampionshipPair,type ChampionshipTieBreak,type TieEntry} from '../../utils/championshipTieBreak';
const button='inline-flex items-center justify-center gap-1 rounded-lg border border-neutral-200 px-3 min-h-10 text-sm font-bold text-[#123E59] disabled:opacity-50';
const primary='inline-flex items-center justify-center gap-1 rounded-lg bg-[#123E59] px-3 min-h-10 text-sm font-bold text-white disabled:opacity-50';
const input='w-full min-h-10 rounded-lg border border-neutral-300 bg-white px-2 text-sm';
type Parent={id:string;entries:ChampionshipPair[];published:boolean};
const fields='championship_id,tied_place,event_id,title,category,height_label,entries,visible,finished,revision';
function TieMark({
 entry,disabled,onSave,
}:{entry:TieEntry;disabled:boolean;onSave:(next:TieEntry)=>void}){
 const [faults,setFaults]=useState(entry.faults==null?'':String(entry.faults));
 const [time,setTime]=useState(entry.seconds==null?'':String(entry.seconds).replace('.',','));
 const [status,setStatus]=useState<TieEntry['status']>(entry.status);
 useEffect(()=>{setFaults(entry.faults==null?'':String(entry.faults));setTime(entry.seconds==null?'':String(entry.seconds).replace('.',','));setStatus(entry.status);},[entry.faults,entry.seconds,entry.status]);
 const f=Number(faults.replace(',','.')),t=Number(time.replace(',','.'));
 const terminal=status==='eliminated'||status==='retired'||status==='no_show';
 const scored=!terminal&&faults.trim()!==''&&time.trim()!==''&&Number.isFinite(f)&&f>=0&&f<=999&&Number.isFinite(t)&&t>0&&t<=9999;
 const save=()=>onSave({...entry,status:terminal?status:scored?'scored':'pending',faults:scored?f:null,seconds:scored?t:null});
 return <div className="grid grid-cols-2 sm:grid-cols-[1fr_7rem_7rem_7rem_auto] gap-2 items-end border-b border-neutral-100 py-2">
  <div className="col-span-2 sm:col-span-1"><p className="font-bold text-sm text-[#123E59]">{entry.order}. {entry.rider}</p><p className="text-sm italic">{entry.horse}</p></div>
  <label className="text-xs font-bold">Faltas<input className={input} inputMode="decimal" value={faults} disabled={disabled||terminal} onChange={e=>{setStatus('pending');setFaults(e.target.value);}}/></label>
  <label className="text-xs font-bold">Tiempo<input className={input} inputMode="decimal" value={time} disabled={disabled||terminal} onChange={e=>{setStatus('pending');setTime(e.target.value);}}/></label>
  <label className="text-xs font-bold">Estado<select className={input} value={terminal?status:scored?'scored':'pending'} disabled={disabled} onChange={e=>{const next=e.target.value as TieEntry['status'];setStatus(next);if(next==='pending'){setFaults('');setTime('');}}}><option value="pending">Pendiente</option><option value="scored">Resultado</option><option value="eliminated">ELIM</option><option value="retired">RET</option><option value="no_show">NSP</option></select></label>
  <button type="button" className={button} disabled={disabled||(!terminal&&!scored&&(faults.trim()!==''||time.trim()!==''))} onClick={save}>Guardar</button>
 </div>;
}
export function ChampionshipTieBreakAdmin({championship,onApply,onBusyChange}:{championship:Parent;onApply:(entries:ChampionshipPair[])=>void;onBusyChange:(busy:boolean)=>void}){
 const [saved,setSaved]=useState<ChampionshipTieBreak[]>([]);const [loaded,setLoaded]=useState(false);const [busy,setBusy]=useState(false);const [error,setError]=useState('');const [message,setMessage]=useState('');const lock=useRef(false);
 const groups=tiedChampionshipGroups(championship.entries);
 useEffect(()=>{const abort=new AbortController();setLoaded(false);void supabase.from('championship_tiebreaks').select(fields).eq('championship_id',championship.id).abortSignal(abort.signal).then(({data,error})=>{if(abort.signal.aborted)return;if(error)setError('No se pudieron cargar los desempates.');else setSaved((data??[]) as ChampionshipTieBreak[]);setLoaded(true);});return()=>abort.abort();},[championship.id]);
 async function persist(place:number,entries:TieEntry[],visible:boolean,finished:boolean,old?:ChampionshipTieBreak){
  if(lock.current)return;lock.current=true;setBusy(true);onBusyChange(true);setError('');setMessage('');
  try{const payload={entries,visible,finished};const q=old?supabase.from('championship_tiebreaks').update(payload).eq('championship_id',championship.id).eq('tied_place',place).eq('revision',old.revision):supabase.from('championship_tiebreaks').insert({championship_id:championship.id,tied_place:place,...payload});
   const {data,error}=await q.select(fields).maybeSingle();if(error||!data)throw Error();
   const updated=data as ChampionshipTieBreak;setSaved(rows=>[...rows.filter(r=>r.tied_place!==place),updated]);setMessage(finished?'Desempate finalizado.':visible?'Desempate actualizado en vivo.':'Orden de desempate guardado.');
  }catch{setError('No se pudo guardar. Recargá si otra persona modificó el desempate.');}
  finally{lock.current=false;setBusy(false);onBusyChange(false);}
 }
 const places=[...new Set([...groups.map(([place])=>place),...saved.map(s=>s.tied_place)])].sort((a,b)=>a-b);
 return <section className="space-y-3 rounded-xl border border-neutral-200 p-3" aria-label="Desempate adicional del campeonato">
  <h3 className="flex items-center gap-2 font-bold text-[#123E59]"><Trophy size={20}/>Desempate adicional</h3>
  <p className="text-sm text-neutral-600">Guardá los binomios empatados con el mismo puesto en la clasificación del campeonato. Podés cargar sus resultados aquí sin crear otra prueba.</p>
  {!loaded&&<p className="text-sm">Consultando desempates…</p>}
  {loaded&&!places.length&&<p className="text-sm">Todavía no hay binomios empatados guardados.</p>}
  {loaded&&places.map(place=>{
    const old=saved.find(r=>r.tied_place===place);const candidates=groups.find(([p])=>p===place)?.[1]??[];
    if(!old)return <div key={place} className="space-y-2"><h4 className="font-bold">Desempate por el {place}° puesto</h4>{candidates.map(r=><p className="text-sm" key={r.rider+r.horse}>{r.rider} · {r.horse}</p>)}<button className={primary} type="button" disabled={busy||championship.published} onClick={()=>void persist(place,seedTieEntries(candidates),false,false)}>Preparar desempate</button></div>;
    const entries=[...old.entries].sort((a,b)=>a.order-b.order);const ranked=rankChampionshipTieBreak(place,entries);
    const move=(index:number,delta:number)=>{const reordered=[...entries];const target=index+delta;if(target<0||target>=reordered.length)return;[reordered[index],reordered[target]]=[reordered[target],reordered[index]];void persist(place,reordered.map((r,i)=>({...r,order:i+1})),old.visible,old.finished,old);};
    const apply=applyChampionshipTieBreak(championship.entries,old);
    return <div key={place} className="rounded-xl border border-neutral-100 p-3 space-y-2"><h4 className="font-bold text-[#123E59]">Desempate por el {place}° puesto</h4>
     {!old.visible&&entries.map((r,i)=><div key={r.order} className="flex items-center justify-between gap-2 text-sm"><span>{r.order}. {r.rider} · {r.horse}</span><div className="flex gap-1"><button type="button" className={button} disabled={busy||i===0} aria-label="Subir binomio" onClick={()=>move(i,-1)}><ArrowUp size={15}/></button><button type="button" className={button} disabled={busy||i===entries.length-1} aria-label="Bajar binomio" onClick={()=>move(i,1)}><ArrowDown size={15}/></button></div></div>)}
     {!old.visible?<button type="button" className={primary} disabled={busy} onClick={()=>void persist(place,entries,true,false,old)}>Iniciar resultados en vivo</button>:<>
      {entries.map(r=><TieMark key={r.order} entry={r} disabled={busy||old.finished} onSave={next=>void persist(place,entries.map(e=>e.order===next.order?next:e),true,false,old)}/>)}
      <div className="text-sm"><p className="font-bold text-[#123E59]">Clasificación del desempate</p>{ranked.map(r=><div key={r.order} className="py-1">{r.rank!=null?r.rank+'°':'–'} · {r.rider} · {r.horse}{r.status==='scored'?(' · '+r.faults+' / '+r.seconds?.toLocaleString('es-AR')):''}</div>)}</div>
      {!old.finished?<button className={primary} type="button" disabled={busy||entries.some(r=>r.status==='pending')} onClick={()=>void persist(place,entries,true,true,old)}>Finalizar desempate</button>:<div className="flex flex-wrap gap-2"><button type="button" className={button} disabled={busy||championship.published} onClick={()=>void persist(place,entries,true,false,old)}>Reabrir desempate</button><button type="button" className={primary} disabled={!apply||busy||championship.published} onClick={()=>apply&&onApply(apply)}>Aplicar puestos al borrador</button></div>}
      {old.finished&&!apply&&<p className="text-xs text-neutral-600">Si persiste un empate o hay eliminados, confirmá los puestos oficiales manualmente.</p>}
     </>}
    </div>;
  })}
  {error&&<p className="text-sm text-red-700" role="alert">{error}</p>}{message&&<p className="text-sm text-green-700" role="status">{message}</p>}
 </section>;
}
