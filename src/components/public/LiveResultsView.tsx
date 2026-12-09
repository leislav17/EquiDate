import React, { useEffect, useState } from 'react';
import { ArrowLeft, Link2 } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { useEquestrian } from '../../context/EquestrianContext';
import type { StartEntry } from '../../utils/startLists';
import type { ManualEntry } from '../../utils/liveMatches';
import type { LiveTimeLimits } from '../../utils/liveTimeLimits';
import { liveStandings, liveStatusLabels, type LiveOutcome, type LiveScore, type StandingsEntry } from '../../utils/liveStandings';
import { SponsorSection } from './SponsorSection';

type Snapshot = {
  entries: StandingsEntry[];
  current?: StandingsEntry;
  outcomes: LiveOutcome[];
  limits: LiveTimeLimits;
};
type State = { status: 'loading' | 'closed' | 'official' | 'error' } | { status: 'live'; snapshot: Snapshot };

async function readSnapshot(classId: string, signal: AbortSignal): Promise<State> {
  const [snap, official, pdf] = await Promise.all([
    supabase.from('live_start_snapshots').select('version_id,entries').eq('class_id',classId).abortSignal(signal).maybeSingle(),
    supabase.from('result_lists').select('version_id').eq('class_id',classId).abortSignal(signal).maybeSingle(),
    supabase.from('documents').select('id').eq('class_id',classId).eq('type','RESULT').limit(1).abortSignal(signal),
  ]);
  if (snap.error || official.error || pdf.error) return { status: 'error' };
  if (official.data || pdf.data?.length) return { status: 'official' };
  if (!snap.data) return { status: 'closed' };
  const id = snap.data.version_id;
  const [marks, tracking, manual, manualTracking, qualifiers, limit, outcomes] = await Promise.all([
    id ? supabase.from('provisional_live_results').select('position,obstacle_faults,time_seconds,phase2_faults,phase2_seconds').eq('class_id',classId).eq('start_version_id',id).abortSignal(signal) : {data:[],error:null},
    id ? supabase.from('live_tracking').select('current_position,no_shows').eq('class_id',classId).eq('start_version_id',id).abortSignal(signal).maybeSingle() : {data:null,error:null},
    supabase.from('manual_live_entries').select('id,rider,horse,category,obstacle_faults,time_seconds,phase2_faults,phase2_seconds').eq('class_id',classId).order('created_at').abortSignal(signal),
    supabase.from('manual_live_tracking').select('current_manual_id,no_shows').eq('class_id',classId).abortSignal(signal).maybeSingle(),
    supabase.from('live_second_round_qualifiers').select('entry_key').eq('class_id',classId).abortSignal(signal),
    supabase.from('live_time_limits').select('settings').eq('class_id',classId).abortSignal(signal).maybeSingle(),
    supabase.from('live_result_outcomes').select('entry_key,part,status,known_faults,recorded_order').eq('class_id',classId).abortSignal(signal),
  ]);
  if ([marks,tracking,manual,manualTracking,qualifiers,limit,outcomes].some(value=>value.error)) return { status: 'error' };
  const byPosition = new Map((marks.data ?? []).map(mark => [mark.position,mark]));
  const qualified = new Set((qualifiers.data ?? []).map(row => row.entry_key));
  const entries: StandingsEntry[] = [
    ...(snap.data.entries as StartEntry[]).map(row => ({...row,key:'p:'+row.position,mark:byPosition.get(row.position),
      qualified:qualified.has(`p:${id}:${row.position}`),absent:tracking.data?.no_shows?.includes(row.position)})),
    ...((manual.data ?? []) as ManualEntry[]).map(row => ({...row,key:'m:'+row.id,mark:row,qualified:qualified.has('m:'+row.id),
      absent:manualTracking.data?.no_shows?.includes(row.id)})),
  ];
  const currentKey = manualTracking.data?.current_manual_id ? 'm:'+manualTracking.data.current_manual_id
    : tracking.data?.current_position != null ? 'p:'+tracking.data.current_position : null;
  return { status: 'live', snapshot: { entries, current:entries.find(row=>row.key===currentKey && !row.absent),
    outcomes:(outcomes.data ?? []) as LiveOutcome[], limits:limit.data?.settings ?? {} } };
}

function Mark({ score, label }: {score:LiveScore;label:string}) {
  if (!score.status && score.faults == null && score.seconds == null) return null;
  return <div className="text-sm tabular-nums"><span className="font-semibold">{label}: </span>
    {score.status ? <>{liveStatusLabels[score.status]}{score.faults != null ? ` · ${score.faults} faltas de obstáculos` : ''}</>
      : <>{score.faults != null ? `${score.faults} faltas` : ''}{score.seconds != null ? ` · ${score.seconds.toFixed(2).replace('.',',')} s` : ''}</>}
  </div>;
}

function ResultsRows({ rows, labels }: {rows:(StandingsEntry&{first:LiveScore;second:LiveScore;rank?:number;reason?:string})[]; labels:{first:string;second:string}}) {
  return <ul className="mt-2 divide-y divide-neutral-200">
    {rows.map(row => <li key={row.key} className="flex flex-wrap items-start gap-x-3 gap-y-1 py-2.5">
      {row.rank != null && <span className="min-w-8 font-extrabold tabular-nums text-[#A61E4D]">{row.rank}°</span>}
      <div className="min-w-40 flex-1 break-words"><p className="font-bold text-[#123E59]">{row.rider}</p><p className="text-sm text-neutral-700">{row.horse}</p>
        {row.reason && <p className="text-sm font-semibold text-[#A61E4D]">{row.reason}</p>}</div>
      <div className="min-w-32"><Mark score={row.first} label={labels.first}/><Mark score={row.second} label={labels.second}/></div>
    </li>)}
  </ul>;
}

export const LiveResultsView: React.FC<{classId:string;embedded?:boolean;onBack?:()=>void}> = ({classId,embedded=false,onBack}) => {
  const {classes,events,setSelectedEventId}=useEquestrian();
  const entry=classes.find(c=>c.id===classId);
  const [state,setState] = useState<State>({status:'loading'});
  const [copiedClass, setCopiedClass] = useState<string | null>(null);
  const copyLiveLink = async () => {
    const url = new URL(window.location.href);
    const event = events.find(item => item.id === entry?.eventId);
    if (event?.slug) {
      url.pathname = `/${encodeURIComponent(event.slug)}/live-results/${classId}`;
      url.search = '';
      url.hash = '';
    } else {
      url.hash = `live-results/${classId}`;
    }
    try {
      await navigator.clipboard.writeText(url.href);
      setCopiedClass(classId);
    } catch {
      window.prompt('Copiá el enlace al vivo', url.href);
    }
  };
  useEffect(()=>{
    let active=true;
    let controller:AbortController;
    let next:ReturnType<typeof setTimeout>;
    setState({status:'loading'});
    const refresh=async()=>{
      controller=new AbortController();
      const abort=setTimeout(()=>controller.abort(),10000);
      try { const update=await readSnapshot(classId,controller.signal); if(active)setState(update); }
      catch { if (active) setState({status:'error'}); }
      finally { clearTimeout(abort); if(active)next=setTimeout(refresh,15000); }
    };
    void refresh();
    return()=>{active=false;controller?.abort();clearTimeout(next);};
  },[classId]);

  const snap=state.status==='live' ? state.snapshot : null;
  const results=snap ? liveStandings(entry ?? {},snap.entries,snap.outcomes,snap.limits) : null;
  const card='rounded-xl border border-neutral-200 px-3 py-4 sm:px-5';
  const heading='font-display text-lg font-extrabold text-[#123E59]';
  return <section className={embedded ? 'bg-white rounded-2xl border border-neutral-200 p-4 sm:p-6' : 'min-h-[calc(100vh-64px)] bg-[#f4f6f8] py-5'}>
    <div className={embedded ? '' : 'equidate-container'}>
      <button onClick={()=>onBack?onBack():setSelectedEventId(entry?.eventId||null)} className="inline-flex items-center gap-2 min-h-11 text-sm font-semibold text-[#123E59]"><ArrowLeft size={18}/>{embedded?'Volver a las pruebas de la jornada':'Volver al concurso'}</button>
      <div className={embedded ? 'mt-4' : 'mt-4 rounded-2xl border border-neutral-200 bg-white p-4 sm:p-6'}>
        <p className="text-xs font-bold uppercase tracking-wider text-[#A61E4D]">Prueba {entry?.number}</p>
        <h1 className="font-display text-2xl font-bold text-[#123E59] break-words">{entry?.name || 'Resultados en vivo'}</h1>
        <p className="mt-2 text-sm font-bold text-[#A61E4D]">Resultados provisorios · No oficiales</p>
        {results && snap ? <div className="mt-5 space-y-4">
          <button type="button" onClick={copyLiveLink} className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-neutral-200 px-3 text-sm font-bold text-[#123E59]">
            <Link2 size={16} aria-hidden="true"/>Copiar enlace al vivo
          </button>
          <span className="ml-2 text-sm text-neutral-700" role="status">{copiedClass === classId ? 'Enlace copiado' : ''}</span>
          <section className={card+' bg-rose-50'}><h2 className={heading}>En pista</h2>{snap.current ? <p className="mt-1 font-bold text-[#123E59]">{snap.current.rider} · {snap.current.horse}</p>:<p className="text-sm text-neutral-600">Sin binomio en pista.</p>}</section>
          <section className={card}><h2 className={heading}>Clasificación provisoria</h2>
            {results.byFaultsOnly && <p className="text-sm text-neutral-600">Orden provisorio por faltas, sin desempatar por tiempo.</p>}
            {!results.configured && <p className="text-sm text-neutral-600">Marcas sin puesto: la clasificación automática todavía no está definida para este formato.</p>}
            {!results.groups.length && !results.withoutPlace.length && <p className="text-sm text-neutral-600">Todavía no hay resultados para mostrar.</p>}
            {results.groups.map(group=><div className="mt-4" key={group.label}>
              <h3 className="font-bold text-[#123E59]">{group.label}</h3>
              {group.jumping && <p className="text-sm font-semibold text-[#A61E4D]">Desempate</p>}
              <ResultsRows rows={group.ranked} labels={results.labels}/>
              {!!group.waiting.length && <><p className="mt-2 text-sm font-semibold">Por correr el desempate</p><ResultsRows rows={group.waiting} labels={results.labels}/></>}
              {!!group.initial.length && <><p className="mt-2 text-sm font-semibold">No clasificados al desempate</p><ResultsRows rows={group.initial} labels={results.labels}/></>}
            </div>)}
            {!!results.withoutPlace.length && <div className="mt-4"><h3 className="font-bold text-[#123E59]">Sin puesto</h3><ResultsRows rows={results.withoutPlace} labels={results.labels}/></div>}
          </section>
          <section className={card}><h2 className={heading}>Resultados pendientes</h2>
            {results.pending.length ? <ResultsRows rows={results.pending} labels={results.labels}/> : <p className="text-sm text-neutral-600">No hay resultados pendientes.</p>}
          </section>
        </div> : <p className="py-6 text-sm text-neutral-600" role={state.status==='error'?'alert':'status'}>{
          state.status==='loading'?'Consultando resultados…':state.status==='official'?'Los resultados oficiales ya están disponibles en el programa del concurso.':
          state.status==='error'?'No se pudieron consultar las marcas. Reintentando…':'Los resultados en vivo no están disponibles para esta prueba.'
        }</p>}
      </div>
      {!embedded && <SponsorSection slot="listings_footer" eventId={entry?.eventId} hideGlobalSponsors={events.find(e=>e.id===entry?.eventId)?.hideGlobalSponsors} />}
    </div>
  </section>;
};
