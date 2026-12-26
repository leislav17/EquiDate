import {useEffect,useState} from 'react';
import {Trophy} from 'lucide-react';
import {publicReadClient} from '../../lib/supabase';
import {useEquestrian} from '../../context/EquestrianContext';
import {getEventTemporalStatus} from '../../utils/dateUtils';
import {rankChampionshipTieBreak,type ChampionshipTieBreak} from '../../utils/championshipTieBreak';
import {championshipPosition} from '../../utils/resultPlaque';
const statusNames={pending:'Pendiente',scored:'',eliminated:'E',retired:'RET',no_show:'NSP'};
export function ChampionshipTieBreakPublic({eventId}:{eventId:string}){
 const {events}=useEquestrian();const event=events.find(e=>e.id===eventId);
 const actual=event?getEventTemporalStatus(event.startDate,event.endDate)==='ACTUAL':false;
 const [data,setData]=useState<ChampionshipTieBreak[]>([]);
 useEffect(()=>{
   let active=true;let controller:AbortController|undefined;let timer:ReturnType<typeof setTimeout>;
   const refresh=async()=>{
     clearTimeout(timer);if(!active||controller||document.hidden)return;
     controller=new AbortController();const timeout=setTimeout(()=>controller?.abort(),8000);
     let poll=actual;
     try{const {data,error}=await publicReadClient().from('championship_tiebreaks').select('championship_id,tied_place,event_id,title,category,height_label,entries,visible,finished,revision').eq('event_id',eventId).eq('visible',true).abortSignal(controller.signal);if(!error&&active){const rows=(data??[]) as ChampionshipTieBreak[];setData(rows);poll=poll||rows.some(r=>!r.finished);}}
     catch{/* keep last confirmed results */}
     finally{clearTimeout(timeout);controller=undefined;if(active&&poll&&!document.hidden)timer=setTimeout(refresh,15000);}
   };
   setData([]);void refresh();document.addEventListener('visibilitychange',refresh);
   return()=>{active=false;controller?.abort();clearTimeout(timer);document.removeEventListener('visibilitychange',refresh);};
 },[eventId,actual]);
 if(!data.length)return null;
 return <section aria-label="Desempates de campeonatos" className="my-5 space-y-3">
  {data.map(t=><div key={t.championship_id+':'+t.tied_place} className="rounded-2xl border border-neutral-200 bg-white p-3 sm:p-5 space-y-2">
    <h2 className="flex items-center gap-2 font-display text-lg font-bold text-[#123E59]"><Trophy size={22}/>Desempate campeonato</h2>
    <p className="text-sm font-semibold text-[#123E59]">{[t.title,t.height_label,t.category].filter(Boolean).join(' · ')}</p>
    <p className="text-xs font-bold text-[#A61E4D]">{t.finished?'Resultados provisorios':'En vivo'} · Por el {t.tied_place}° puesto</p>
    <div className="rounded-xl overflow-hidden border border-neutral-200"><table className="w-full table-fixed text-xs sm:text-sm"><colgroup><col className="w-[25%]"/><col className="w-[43%]"/><col className="w-[14%]"/><col className="w-[18%]"/></colgroup><thead className="bg-[#123E59] text-white"><tr><th className="p-2">Puesto</th><th className="p-2 text-left">Jinete / Caballo</th><th className="py-2">Faltas</th><th className="py-2">Tiempo</th></tr></thead><tbody className="divide-y divide-neutral-200">{rankChampionshipTieBreak(t.tied_place,t.entries).map(r=><tr key={r.order}><td className="p-2 font-bold text-[#A61E4D] break-words">{r.rank!=null?championshipPosition(r.rank):'–'}</td><td className="p-2 [overflow-wrap:anywhere]"><p className="font-bold text-[#123E59]">{r.rider}</p><p className="italic">{r.horse}</p></td><td className="text-center tabular-nums">{r.faults??(statusNames[r.status]||'–')}</td><td className="text-center tabular-nums">{r.seconds?.toLocaleString('es-AR',{minimumFractionDigits:2,maximumFractionDigits:2})??'–'}</td></tr>)}</tbody></table></div>
  </div>)}
 </section>;
}
