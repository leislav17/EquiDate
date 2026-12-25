import { liveViewPolling } from '../../utils/liveViewPolling';
import { useEffect, useMemo, useState } from 'react';
import { Trophy, ArrowLeft } from 'lucide-react';
import { useEquestrian } from '../../context/EquestrianContext';
import { publicReadClient } from '../../lib/supabase';
import { publishedStartList } from '../../utils/startLists';
import { publishedResults, type ResultVersion } from '../../utils/results';
import { liveStandings, type StandingsEntry, type LiveOutcome } from '../../utils/liveStandings';
import { summerSeries, summerSeriesFor, summerChampionship, mergeSummerOfficial, scoreSummerStage, summerLiveRanks, summerCategory, SUMMER_EVENT_ID, type SummerStage, type SummerStageEntry, type TiePolicy } from '../../utils/summerChampionship';
import { ClassViewSelector, type OpenClassView } from './ClassViewSelector';
import { ClassShareButton } from './ClassShareButton';
import type { LiveTimeLimits } from '../../utils/liveTimeLimits';
import { PUBLIC_REFRESH_EVENT } from '../../utils/publicRefresh';

type Feeds={snapshots:any[];marks:any[];manual:any[];qualifiers:any[];outcomes:any[];limits:any[];orders:any[];tracking:any[];manualTracking:any[];official:any[];rules:{final_multiplier:number;tie_policy:TiePolicy}};
async function probeFeeds(ids:string[],signal:AbortSignal){
 const client=publicReadClient();
 const checks=await Promise.all([client.from('live_view_revisions').select('class_id,revision').in('class_id',ids).order('class_id').abortSignal(signal),client.from('championship_stage_points').select('class_id,updated_at').in('class_id',ids).eq('published',true).order('class_id').abortSignal(signal),client.from('championship_point_rules').select('final_multiplier,tie_policy').eq('event_id',SUMMER_EVENT_ID).abortSignal(signal)]);
 return {ok:!checks.some(c=>c.error),revision:JSON.stringify(checks.map(c=>c.data))};
}
const defaultRules={final_multiplier:1,tie_policy:'shared' as const};
const empty:Feeds={snapshots:[],marks:[],manual:[],qualifiers:[],outcomes:[],limits:[],orders:[],tracking:[],manualTracking:[],official:[],rules:defaultRules};
async function loadFeeds(ids:string[],signal:AbortSignal):Promise<Feeds>{
  const client=publicReadClient();
  const queries=[
    client.from('live_start_snapshots').select('class_id,version_id,entries,finished_at').in('class_id',ids),
    client.from('provisional_live_results').select('class_id,start_version_id,position,obstacle_faults,time_seconds,phase2_faults,phase2_seconds').in('class_id',ids),
    client.from('manual_live_entries').select('class_id,id,rider,horse,category,club,obstacle_faults,time_seconds,phase2_faults,phase2_seconds').in('class_id',ids),
    client.from('live_second_round_qualifiers').select('class_id,entry_key').in('class_id',ids),
    client.from('live_result_outcomes').select('class_id,entry_key,part,status,known_faults,recorded_order').in('class_id',ids),
    client.from('live_time_limits').select('class_id,settings').in('class_id',ids),
    client.from('live_double_round_order').select('class_id,entries').in('class_id',ids),
    client.from('live_tracking').select('class_id,start_version_id,no_shows').in('class_id',ids),
    client.from('manual_live_tracking').select('class_id,no_shows').in('class_id',ids),
    client.from('championship_stage_points').select('class_id,entries').in('class_id',ids).eq('published',true),
    client.from('championship_point_rules').select('final_multiplier,tie_policy').eq('event_id',SUMMER_EVENT_ID),
  ];
  const results=await Promise.all(queries.map(q=>q.abortSignal(signal)));
  if(results.some(r=>r.error))throw new Error('No se pudieron consultar los campeonatos.');
  const [snapshots,marks,manual,qualifiers,outcomes,limits,orders,tracking,manualTracking,official,rules]=results.map(r=>r.data??[]);
  return {snapshots,marks,manual,qualifiers,outcomes,limits,orders,tracking,manualTracking,official,rules:(rules[0] as Feeds['rules'])??defaultRules};
}
function rankText(v:string|undefined){const text=v?.trim()??'';return /^[1-9]\d*\s*[°º.]?$/.test(text)?parseInt(text,10):undefined;}
function officialResultRows(result:ResultVersion) {
 return result.entries.map(r=>{const status=/^(E|EL|ELIM)$/i.test(r.rank??'')?'eliminated':/^RET$/i.test(r.rank??'')?'retired':/^NSP$/i.test(r.rank??'')?'no_show':undefined;return {...r,category:summerCategory(r.category),rank:rankText(r.rank),status:status as SummerStageEntry['status']};});
}
function displayCategory(series:string,value:string|undefined){
 return /^ECN\d$/.test(series)?series:summerCategory(value);
}
export function SummerChampionshipView({classId,embedded=false,hideBack=false,hideHeading=false,availableSeries,onBack,onOpenClassView}:{classId?:string;embedded?:boolean;hideBack?:boolean;hideHeading?:boolean;availableSeries?:ReadonlySet<string>;onBack?:()=>void;onOpenClassView?:OpenClassView}){
  const {classes,events,startHeads,startVersions,resultHeads,resultVersions,setSelectedEventId}=useEquestrian();
  const entry=classes.find(c=>c.id===classId);
  const initial=entry?summerSeriesFor(entry.eventId,entry.number)?.[0]:'';
  const [chosenSeries,setSelection]=useState<string>('');
  const selection=classId?(initial??''):(availableSeries?.has(chosenSeries)?chosenSeries:'');
  const series=summerSeries.find(([label])=>label===selection);
  const stageClasses=useMemo(()=>series?series[1].map(number=>classes.find(c=>c.eventId===SUMMER_EVENT_ID&&c.number===number)):[],[series,classes]);
  const ids=stageClasses.flatMap(c=>c?[c.id]:[]).join(',');
  const [feed,setFeed]=useState<{ids:string;data:Feeds}>({ids:'',data:empty});
  const [error,setError]=useState(false);
  useEffect(()=>{
    if(!ids)return;
    const readChanged=liveViewPolling();
    let active=true;let controller:AbortController|undefined;let timer:ReturnType<typeof setTimeout>;
    const refresh=async()=>{
      clearTimeout(timer);if(!active||controller||document.hidden||navigator.onLine===false)return;
      controller=new AbortController();const timeout=setTimeout(()=>controller?.abort(),10000);
      try{const activeIds=ids.split(',');const signal=controller.signal;const data=await readChanged(()=>probeFeeds(activeIds,signal),()=>loadFeeds(activeIds,signal),()=>true);if(active){if(data)setFeed({ids,data});setError(false);}}
      catch{if(active)setError(true);}
      finally{clearTimeout(timeout);controller=undefined;if(active&&!document.hidden)timer=setTimeout(refresh,15000);}
    };
    document.addEventListener('visibilitychange',refresh);window.addEventListener(PUBLIC_REFRESH_EVENT,refresh);void refresh();
    return ()=>{active=false;clearTimeout(timer);controller?.abort();document.removeEventListener('visibilitychange',refresh);window.removeEventListener(PUBLIC_REFRESH_EVENT,refresh);}
  },[ids]);
  const data=feed.ids===ids?feed.data:empty;
  const stages:SummerStage[]=stageClasses.map((c,index)=>{
    if(!c)return {entries:[],finished:false,official:false};
    const saved=data.official.find(r=>r.class_id===c.id);
    const officialRows:SummerStageEntry[]=(saved?.entries??[]).map((r:SummerStageEntry)=>({...r,category:displayCategory(selection,r.category),official:true}));
    const result=publishedResults(c.id,resultHeads,resultVersions);
    const mult=index===3?data.rules.final_multiplier:1;
    if(result)return mergeSummerOfficial({entries:scoreSummerStage(officialResultRows(result).map(r=>({...r,category:displayCategory(selection,r.category)})),mult,data.rules.tie_policy),finished:true,official:false},officialRows);
    const snap=data.snapshots.find(r=>r.class_id===c.id);
    const start=publishedStartList(c.id,startHeads,startVersions);
    const rows=snap?.entries??start?.entries??[];
    const displayed=new Map((!snap||snap.version_id===start?.id?start?.entries??[]:[]).map(r=>[r.position,r]));
    const marks=new Map(data.marks.filter(r=>r.class_id===c.id&&r.start_version_id===snap?.version_id).map(r=>[r.position,r]));
    const qualified=new Set(data.qualifiers.filter(r=>r.class_id===c.id).map(r=>r.entry_key));
    const outcomes=data.outcomes.filter(r=>r.class_id===c.id) as LiveOutcome[];
    const noShows=new Set(data.tracking.find(r=>r.class_id===c.id&&r.start_version_id===snap?.version_id)?.no_shows??[]);
    const manualNoShows=new Set(data.manualTracking.find(r=>r.class_id===c.id)?.no_shows??[]);
    const current:StandingsEntry[]=[...rows.map((r:any)=>({...r,...(displayed.get(r.position)?{rider:displayed.get(r.position)!.rider,horse:displayed.get(r.position)!.horse}:{}),category:displayCategory(selection,r.category),key:'p:'+r.position,mark:marks.get(r.position),absent:noShows.has(r.position),qualified:qualified.has('p:'+snap?.version_id+':'+r.position)})),
      ...data.manual.filter(r=>r.class_id===c.id).map(r=>({...r,category:displayCategory(selection,r.category),key:'m:'+r.id,mark:r,absent:manualNoShows.has(r.id),qualified:qualified.has('m:'+r.id)}))];
    const limits=(data.limits.find(r=>r.class_id===c.id)?.settings??{}) as LiveTimeLimits;
    const standings=liveStandings(c,current,outcomes,limits,{rankOptimal:true,rankDoubleRound:true,doubleRoundOrder:data.orders.find(r=>r.class_id===c.id)?.entries});
    const calculated=summerLiveRanks(current,standings);
    return mergeSummerOfficial({entries:scoreSummerStage(calculated,mult,data.rules.tie_policy),finished:!!snap?.finished_at,official:false,pendingOptimal:standings.isTod&&!standings.todUsesOptimal&&!!snap},officialRows);
  });
  const groups=summerChampionship(stages);
  const event=events.find(e=>e.id===SUMMER_EVENT_ID);
  const content=<section className={hideHeading?"space-y-3":"rounded-2xl border border-neutral-200 bg-white p-3 sm:p-5 space-y-3"} aria-label="Campeonato Copa de Verano">
    {!hideHeading&&<div>{entry&&<p className="text-xs font-bold uppercase tracking-wider text-[#A61E4D]">Prueba {entry.number}</p>}<div className="flex items-center gap-2 text-[#123E59]"><Trophy size={23}/><h2 className="font-display text-lg font-bold">{entry?entry.name:"Campeonatos"}</h2></div></div>}
    {entry&&<div className="flex flex-wrap items-center gap-2"><ClassViewSelector classId={entry.id} current="championship-live-results" onOpen={onOpenClassView}/><ClassShareButton view="championship-live-results" classId={entry.id} event={event}/></div>}
    {classId?<h3 className="text-base font-bold text-[#123E59]">Campeonato · {selection}</h3>:<label className="block text-sm font-bold text-[#123E59]">Seleccioná el campeonato
      <select className="block mt-1 w-full max-w-md min-h-11 rounded-lg border border-neutral-300 bg-white px-3" value={selection} onChange={e=>setSelection(e.target.value)}><option value="">Elegir serie</option>{summerSeries.filter(([label])=>availableSeries?.has(label)).map(([label])=><option key={label}>{label}</option>)}</select>
    </label>}
    {series&&<>{!stages.every(s=>s.official)&&<p className="text-xs font-bold text-[#A61E4D]">Puntos provisorios</p>}
      {stages.some(s=>s.pendingOptimal)&&<p className="text-xs text-neutral-600">Los puntos de tiempo óptimo se calculan al conocer el tiempo óptimo.</p>}
      {stages.some(s=>s.entries.some(r=>r.status==='tie'))&&<p className="text-xs text-neutral-600">Puntaje de binomios empatados pendiente de definición.</p>}
      {error&&<p className="text-xs text-neutral-600" role="status">No se pudo actualizar. Se conservan los últimos datos disponibles.</p>}
      {feed.ids!==ids&&!error&&<p className="text-sm text-neutral-500">Consultando clasificación…</p>}
      {!groups.length&&feed.ids===ids&&<p className="text-sm text-neutral-600">Todavía no hay binomios cargados para esta serie.</p>}
      {groups.map(g=><div key={g.category} className="space-y-1"><h3 className="text-sm font-bold uppercase text-[#123E59]">{g.category}</h3>
        <div className="w-full min-w-0 overflow-hidden rounded-xl border border-neutral-200 bg-white">
          <table className="w-full table-fixed border-collapse text-[clamp(8px,2.6vw,12px)] sm:text-sm">
            <colgroup><col className="w-[9%]"/><col className="w-[39%]"/>{series[1].map(n=><col key={n} className="w-[10%]"/>)}<col className="w-[12%]"/></colgroup>
            <thead className="bg-[#123E59] text-white">
              <tr>
                <th scope="col" aria-label="Puesto" className="px-0.5 py-2 text-center sm:px-2"><span className="sm:hidden">Pto.</span><span className="hidden sm:inline">Puesto</span></th>
                <th scope="col" className="px-1 py-2 text-left sm:px-2">Jinete / Caballo</th>
                {series[1].map(n=><th scope="col" key={n} className="px-0.5 py-2 text-center break-words sm:px-2">P{n}</th>)}
                <th scope="col" className="px-0.5 py-2 sm:px-2">Total</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-200">
              {g.rows.map(row=><tr key={row.key}>
                <td className="px-0.5 py-2 text-center font-bold text-[#A61E4D] sm:px-2">{row.rank!=null?row.rank+'°':'–'}</td>
                <td className="px-1 py-2 text-[10px] leading-snug [overflow-wrap:anywhere] sm:px-2 sm:text-sm"><span className="block font-bold text-[#123E59]">{row.rider}</span><span className="block italic">{row.horse}</span></td>
                {row.stages.map((s,i)=><td key={i} title={s?.points!=null?s.official?'Puntos del club':'Puntos en vivo':undefined} className={'px-px py-2 text-center font-semibold tabular-nums whitespace-nowrap sm:px-2 '+(s?.official?'text-[#123E59]':s?.points!=null||s?.status&&s.status!=='pending'?'text-[#A61E4D]':'text-neutral-400')+(i===row.discarded?' line-through opacity-50':'')}>{s?.points!=null?s.points.toLocaleString('es-AR'):s?.status==='eliminated'?'E':s?.status==='retired'?'RET':s?.status==='no_show'?'NSP':'–'}</td>)}
                <td className="px-px py-2 text-center font-bold tabular-nums whitespace-nowrap text-[#123E59] sm:px-2">{row.eligible&&row.total!=null?row.total.toLocaleString('es-AR'):'–'}</td>
              </tr>)}
            </tbody>
          </table>
        </div>
        {!g.minimumMet&&stages.every(s=>s.finished)&&<p className="text-xs text-neutral-600">No se alcanzó el mínimo de cinco binomios.</p>}</div>)}
    </>}
  </section>;
  if(!classId||embedded)return content;
  return <div className="equidate-container py-5 space-y-3">{!hideBack&&<button onClick={()=>onBack?onBack():setSelectedEventId(SUMMER_EVENT_ID)} className="flex min-h-11 items-center gap-2 text-sm font-semibold text-[#123E59]"><ArrowLeft size={18}/>Volver al concurso</button>}{content}</div>;
}
