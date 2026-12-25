import { liveViewPolling } from '../../utils/liveViewPolling';
import { useEffect, useMemo, useState } from 'react';
import { Trophy, ArrowLeft } from 'lucide-react';
import { useEquestrian } from '../../context/EquestrianContext';
import { publicReadClient } from '../../lib/supabase';
import { publishedStartList } from '../../utils/startLists';
import { publishedResults, type ResultVersion } from '../../utils/results';
import { liveStandings, type StandingsEntry, type LiveOutcome } from '../../utils/liveStandings';
import { summerChampionship, mergeSummerOfficial, scoreSummerStage, summerLiveRanks, summerCategory, type SummerStage, type SummerStageEntry, type LiveChampionshipDefinition } from '../../utils/summerChampionship';
import { useLiveChampionshipDefinitions } from '../../hooks/useLiveChampionshipDefinitions';
import { ClassViewSelector, type OpenClassView } from './ClassViewSelector';
import { ClassShareButton } from './ClassShareButton';
import type { LiveTimeLimits } from '../../utils/liveTimeLimits';
import { PUBLIC_REFRESH_EVENT } from '../../utils/publicRefresh';

type Feeds={snapshots:any[];marks:any[];manual:any[];qualifiers:any[];outcomes:any[];limits:any[];orders:any[];tracking:any[];manualTracking:any[];official:any[]};
async function probeFeeds(ids:string[],signal:AbortSignal){
 const client=publicReadClient();
 const checks=await Promise.all([client.from('live_view_revisions').select('class_id,revision').in('class_id',ids).order('class_id').abortSignal(signal),client.from('championship_stage_points').select('class_id,updated_at').in('class_id',ids).eq('published',true).order('class_id').abortSignal(signal)]);
 return {ok:!checks.some(c=>c.error),revision:JSON.stringify(checks.map(c=>c.data))};
}
const empty:Feeds={snapshots:[],marks:[],manual:[],qualifiers:[],outcomes:[],limits:[],orders:[],tracking:[],manualTracking:[],official:[]};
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
  ];
  const results=await Promise.all(queries.map(q=>q.abortSignal(signal)));
  if(results.some(r=>r.error))throw new Error('No se pudieron consultar los campeonatos.');
  const [snapshots,marks,manual,qualifiers,outcomes,limits,orders,tracking,manualTracking,official]=results.map(r=>r.data??[]);
  return {snapshots,marks,manual,qualifiers,outcomes,limits,orders,tracking,manualTracking,official};
}
function rankText(v:string|undefined){const text=v?.trim()??'';return /^[1-9]\d*\s*[°º.]?$/.test(text)?parseInt(text,10):undefined;}
function officialResultRows(result:ResultVersion) {
 return result.entries.map(r=>{const status=/^(E|EL|ELIM)$/i.test(r.rank??'')?'eliminated':/^RET$/i.test(r.rank??'')?'retired':/^NSP$/i.test(r.rank??'')?'no_show':undefined;return {...r,category:summerCategory(r.category),rank:rankText(r.rank),status:status as SummerStageEntry['status']};});
}
function displayCategory(series:LiveChampionshipDefinition|undefined,value:string|undefined){
 return series?.combine_categories?series.category:summerCategory(value);
}
export function SummerChampionshipView({classId,eventId,embedded=false,hideBack=false,hideHeading=false,availableSeries,onBack,onOpenClassView}:{classId?:string;eventId?:string;embedded?:boolean;hideBack?:boolean;hideHeading?:boolean;availableSeries?:ReadonlySet<string>;onBack?:()=>void;onOpenClassView?:OpenClassView}){
  const {classes,events,startHeads,startVersions,resultHeads,resultVersions,setSelectedEventId}=useEquestrian();
  const entry=classes.find(c=>c.id===classId);
  const activeEventId=entry?.eventId??eventId;
  const definitions=useLiveChampionshipDefinitions(activeEventId);
  const [chosenSeries,setSelection]=useState<string>('');
  const available=definitions.filter(d=>classId?d.linked_class_ids.includes(classId):d.linked_class_ids.some(id=>availableSeries?.has(id)));
  const series=available.find(d=>d.id===chosenSeries)??(classId?available[0]:undefined);
  const selection=series?.title??'';
  const stageClasses=useMemo(()=>series?series.linked_class_ids.map(id=>classes.find(c=>c.id===id)):[],[series,classes]);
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
  const categoryIncluded=(row:{category?:string})=>!series||series.combine_categories||series.category.trim().toLowerCase()==='todas'||summerCategory(row.category)===summerCategory(series.category);
  const pointsMode=series?.scoring_mode??'base100';
  const pointsBase=series?.initial_participants??undefined;
  const stages:SummerStage[]=stageClasses.map((c,index)=>{
    if(!c)return {entries:[],finished:false,official:false};
    const saved=data.official.find(r=>r.class_id===c.id);
    const officialRows:SummerStageEntry[]=(saved?.entries??[]).filter(categoryIncluded).map((r:SummerStageEntry)=>({...r,category:displayCategory(series,r.category),official:true}));
    const result=publishedResults(c.id,resultHeads,resultVersions);
    const mult=index===stageClasses.length-1?Number(series?.final_multiplier??1):1;
    if(result)return mergeSummerOfficial({entries:scoreSummerStage(officialResultRows(result).filter(categoryIncluded).map(r=>({...r,category:displayCategory(series,r.category)})),mult,series?.stage_tie_policy??'shared',pointsMode,pointsBase),finished:true,official:false},officialRows);
    const snap=data.snapshots.find(r=>r.class_id===c.id);
    const start=publishedStartList(c.id,startHeads,startVersions);
    const rows=snap?.entries??start?.entries??[];
    const displayed=new Map((!snap||snap.version_id===start?.id?start?.entries??[]:[]).map(r=>[r.position,r]));
    const marks=new Map(data.marks.filter(r=>r.class_id===c.id&&r.start_version_id===snap?.version_id).map(r=>[r.position,r]));
    const qualified=new Set(data.qualifiers.filter(r=>r.class_id===c.id).map(r=>r.entry_key));
    const outcomes=data.outcomes.filter(r=>r.class_id===c.id) as LiveOutcome[];
    const noShows=new Set(data.tracking.find(r=>r.class_id===c.id&&r.start_version_id===snap?.version_id)?.no_shows??[]);
    const manualNoShows=new Set(data.manualTracking.find(r=>r.class_id===c.id)?.no_shows??[]);
    const current:StandingsEntry[]=[...rows.map((r:any)=>({...r,...(displayed.get(r.position)?{rider:displayed.get(r.position)!.rider,horse:displayed.get(r.position)!.horse}:{}),category:displayCategory(series,r.category),key:'p:'+r.position,mark:marks.get(r.position),absent:noShows.has(r.position),qualified:qualified.has('p:'+snap?.version_id+':'+r.position)})),
      ...data.manual.filter(r=>r.class_id===c.id).map(r=>({...r,category:displayCategory(series,r.category),key:'m:'+r.id,mark:r,absent:manualNoShows.has(r.id),qualified:qualified.has('m:'+r.id)}))];
    const limits=(data.limits.find(r=>r.class_id===c.id)?.settings??{}) as LiveTimeLimits;
    const standings=liveStandings(c,current,outcomes,limits,{rankOptimal:true,rankDoubleRound:true,doubleRoundOrder:data.orders.find(r=>r.class_id===c.id)?.entries});
    const calculated=summerLiveRanks(current,standings).filter(categoryIncluded);
    return mergeSummerOfficial({entries:scoreSummerStage(calculated,mult,series?.stage_tie_policy??'shared',pointsMode,pointsBase),finished:!!snap?.finished_at,official:false,pendingOptimal:standings.isTod&&!standings.todUsesOptimal&&!!snap},officialRows);
  });
  const groups=series?summerChampionship(stages,series):[];
  const event=events.find(e=>e.id===activeEventId);
  const content=<section className={hideHeading?"space-y-3":"rounded-2xl border border-neutral-200 bg-white p-3 sm:p-5 space-y-3"} aria-label="Campeonato en vivo">
    {!hideHeading&&<div>{entry&&<p className="text-xs font-bold uppercase tracking-wider text-[#A61E4D]">Prueba {entry.number}</p>}<div className="flex items-center gap-2 text-[#123E59]"><Trophy size={23}/><h2 className="font-display text-lg font-bold">{entry?entry.name:"Campeonatos"}</h2></div></div>}
    {entry&&<div className="flex flex-wrap items-center gap-2"><ClassViewSelector classId={entry.id} current="championship-live-results" onOpen={onOpenClassView}/><ClassShareButton view="championship-live-results" classId={entry.id} event={event}/></div>}
    {classId&&available.length<=1?<h3 className="text-base font-bold text-[#123E59]">Campeonato · {selection}</h3>:<label className="block text-sm font-bold text-[#123E59]">Seleccioná el campeonato
      <select className="block mt-1 w-full max-w-md min-h-11 rounded-lg border border-neutral-300 bg-white px-3" value={series?.id??''} onChange={e=>setSelection(e.target.value)}><option value="">Elegir campeonato</option>{available.map(d=><option key={d.id} value={d.id}>{d.title}</option>)}</select>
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
            <colgroup><col className="w-[9%]"/><col className="w-[39%]"/>{stageClasses.map((c,i)=><col key={c?.id??i} style={{width:40/stageClasses.length+'%'}}/>)}<col className="w-[12%]"/></colgroup>
            <thead className="bg-[#123E59] text-white">
              <tr>
                <th scope="col" aria-label="Puesto" className="px-0.5 py-2 text-center sm:px-2"><span className="sm:hidden">Pto.</span><span className="hidden sm:inline">Puesto</span></th>
                <th scope="col" className="px-1 py-2 text-left sm:px-2">Jinete / Caballo</th>
                {stageClasses.map((c,i)=><th scope="col" key={c?.id??i} className="px-0.5 py-2 text-center break-words sm:px-2">P{c?.number??i+1}</th>)}
                <th scope="col" className="px-0.5 py-2 sm:px-2">Total</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-200">
              {g.rows.map(row=><tr key={row.key}>
                <td className="px-0.5 py-2 text-center font-bold text-[#A61E4D] sm:px-2">{row.rank!=null?row.rank+'°':'–'}</td>
                <td className="px-1 py-2 text-[10px] leading-snug [overflow-wrap:anywhere] sm:px-2 sm:text-sm"><span className="block font-bold text-[#123E59]">{row.rider}</span><span className="block italic">{row.horse}</span></td>
                {row.stages.map((s,i)=><td key={i} title={s?.points!=null?s.official?'Puntos del club':'Puntos en vivo':undefined} className={'px-px py-2 text-center font-semibold tabular-nums whitespace-nowrap sm:px-2 '+(s?.official?'text-[#123E59]':s?.points!=null||s?.status&&s.status!=='pending'?'text-[#A61E4D]':'text-neutral-400')+(row.discardedIndices.includes(i)?' line-through opacity-50':'')}>{s?.points!=null?s.points.toLocaleString('es-AR'):s?.status==='eliminated'?'E':s?.status==='retired'?'RET':s?.status==='no_show'?'NSP':'–'}</td>)}
                <td className="px-px py-2 text-center font-bold tabular-nums whitespace-nowrap text-[#123E59] sm:px-2">{row.eligible&&row.total!=null?row.total.toLocaleString('es-AR'):'–'}</td>
              </tr>)}
            </tbody>
          </table>
        </div>
        {!g.minimumMet&&stages.every(s=>s.finished)&&<p className="text-xs text-neutral-600">No se alcanzó el mínimo de {series.minimum_participants} binomios.</p>}</div>)}
    </>}
  </section>;
  if(!classId||embedded)return content;
  return <div className="equidate-container py-5 space-y-3">{!hideBack&&<button onClick={()=>onBack?onBack():activeEventId&&setSelectedEventId(activeEventId)} className="flex min-h-11 items-center gap-2 text-sm font-semibold text-[#123E59]"><ArrowLeft size={18}/>Volver al concurso</button>}{content}</div>;
}
