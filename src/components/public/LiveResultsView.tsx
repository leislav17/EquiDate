import { SummerChampionshipView } from './SummerChampionshipView';
import { summerSeriesFor } from '../../utils/summerChampionship';
import { PUBLIC_REFRESH_EVENT } from '../../utils/publicRefresh';
import { LiveMetricHeading, LiveStageHeading } from '../LiveMetricHeading';
import { ClubCategoryLine, CompactLabel, useCompetitionLabels } from '../CompetitionLabels';
import { ClassShareButton } from './ClassShareButton';
import { PublicListZoom } from './PublicListZoom';
import { liveViewReader } from '../../lib/liveViewRevision';
import React, { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, Award } from 'lucide-react';
import { publicReadClient, supabase } from '../../lib/supabase';
import { useEquestrian } from '../../context/EquestrianContext';
import { publishedStartList, type StartEntry } from '../../utils/startLists';
import { combinedLiveKeys, orderLiveEntries } from '../../utils/liveOrder';
import { publicLiveRiderName } from '../../utils/publicLiveNames';
import { liveParts } from '../../utils/livePhases';
import type { ManualEntry } from '../../utils/liveMatches';
import { liveQualifiedKeys, readQualificationLimits, type QualificationLimits } from '../../utils/liveQualificationLimits';
import type { LiveTimeLimits } from '../../utils/liveTimeLimits';
import { liveStandings, liveStatusLabels, type LiveOutcome, type LiveScore, type StandingsEntry } from '../../utils/liveStandings';
import { ClassViewSelector, type OpenClassView } from './ClassViewSelector';
import { LiveTrackStatus } from './LiveTrackStatus';
import { publishedResults } from '../../utils/results';
import { SponsorSection } from './SponsorSection';
import { BinomialWithSponsors, RotatingBinomialSponsor } from './BinomialSponsorLogos';
import { useBinomialSponsors } from '../../hooks/useBinomialSponsors';
import { liveSponsorIdentity, type BinomialSponsorRows } from '../../utils/binomialSponsors';
import { accumulatedChampionship, championshipEntryOrder, chaFinalBaseline, CHA_FINAL_CLASS } from '../../utils/accumulatedChampionship';

type Snapshot = {
  classId: string;
  version: string | null;
  finishedAt: string | null;
  maintenance: boolean;
  stopped?: boolean;
  entries: StandingsEntry[];
  current?: StandingsEntry;
  outcomes: LiveOutcome[];
  limits: LiveTimeLimits;
  qualificationLimits: QualificationLimits;
  doubleRoundOrder?: string[];
};
type State = { status: 'loading' | 'closed' | 'official' | 'error' } | { status: 'live'; snapshot: Snapshot };

async function readSnapshot(classId: string, signal: AbortSignal, qualifiedSecond: boolean, doubleRound: boolean, client: typeof supabase): Promise<State> {
  const [snap, official, pdf] = await Promise.all([
    client.from('live_start_snapshots').select('version_id,entries,finished_at').eq('class_id',classId).abortSignal(signal).maybeSingle(),
    client.from('result_lists').select('version_id').eq('class_id',classId).abortSignal(signal).maybeSingle(),
    client.from('documents').select('id').eq('class_id',classId).eq('type','RESULT').limit(1).abortSignal(signal),
  ]);
  if (snap.error || official.error || pdf.error) return { status: 'error' };
  if (official.data || pdf.data?.length) return { status: 'official' };
  if (!snap.data) return { status: 'closed' };
  const id = snap.data.version_id;
  const [marks, tracking, manual, manualTracking, qualifiers, limit, outcomes, maintenance, order, qualificationLimits, secondOrder] = await Promise.all([
    id ? client.from('provisional_live_results').select('position,obstacle_faults,time_seconds,phase2_faults,phase2_seconds').eq('class_id',classId).eq('start_version_id',id).abortSignal(signal) : {data:[],error:null},
    id ? client.from('live_tracking').select('current_position,no_shows,live_order').eq('class_id',classId).eq('start_version_id',id).abortSignal(signal).maybeSingle() : {data:null,error:null},
    client.from('manual_live_entries').select('id,rider,horse,category,club,obstacle_faults,time_seconds,phase2_faults,phase2_seconds').eq('class_id',classId).order('created_at').abortSignal(signal),
    client.from('manual_live_tracking').select('current_manual_id,no_shows').eq('class_id',classId).abortSignal(signal).maybeSingle(),
    client.from('live_second_round_qualifiers').select('entry_key').eq('class_id',classId).abortSignal(signal),
    client.from('live_time_limits').select('settings').eq('class_id',classId).abortSignal(signal).maybeSingle(),
    client.from('live_result_outcomes').select('entry_key,part,status,known_faults,recorded_order').eq('class_id',classId).abortSignal(signal),
    client.from('live_track_maintenance').select('mode').eq('class_id',classId).abortSignal(signal).maybeSingle(),
    qualifiedSecond ? id
      ? client.from('live_combined_order').select('entries').eq('class_id',classId).eq('start_version_id',id).abortSignal(signal).maybeSingle()
      : client.from('live_manual_only_order').select('entries').eq('class_id',classId).abortSignal(signal).maybeSingle()
      : {data:null,error:null},
    client.from('live_qualification_limits').select('limits').eq('class_id',classId).abortSignal(signal).maybeSingle(),
    doubleRound ? client.from('live_double_round_order').select('entries').eq('class_id',classId).abortSignal(signal).maybeSingle() : {data:null,error:null},
  ]);
  if ([marks,tracking,manual,manualTracking,qualifiers,limit,outcomes,maintenance,order,qualificationLimits,secondOrder].some(value=>value.error)) return { status: 'error' };
  const byPosition = new Map((marks.data ?? []).map(mark => [mark.position,mark]));
  const qualified = new Set((qualifiers.data ?? []).map(row => row.entry_key));
  const start = snap.data.entries as StartEntry[];
  const manualRows = (manual.data ?? []) as ManualEntry[];
  const unsortedEntries: StandingsEntry[] = [
    ...start.map(row => ({...row,rider:publicLiveRiderName(row.rider),key:'p:'+row.position,mark:byPosition.get(row.position),
      qualified:qualified.has(`p:${id}:${row.position}`),absent:tracking.data?.no_shows?.includes(row.position)})),
    ...manualRows.map(row => ({...row,rider:publicLiveRiderName(row.rider),key:'m:'+row.id,mark:row,qualified:qualified.has('m:'+row.id),
      absent:manualTracking.data?.no_shows?.includes(row.id)})),
  ];
  const byKey = new Map(unsortedEntries.map(row => [row.key, row]));
  const entries = qualifiedSecond ? combinedLiveKeys(
    orderLiveEntries(start, tracking.data?.live_order).map(row => row.position), manualRows.map(row => row.id), order.data?.entries,
  ).flatMap(key => { const row = byKey.get(key); return row ? [row] : []; }) : unsortedEntries;
  const currentKey = manualTracking.data?.current_manual_id ? 'm:'+manualTracking.data.current_manual_id
    : tracking.data?.current_position != null ? 'p:'+tracking.data.current_position : null;
  return { status: 'live', snapshot: { classId, version: id, maintenance:!!maintenance.data, stopped:maintenance.data?.mode==='stopped', finishedAt:snap.data.finished_at ?? null, entries, current:entries.find(row=>row.key===currentKey && !row.absent),
    outcomes:(outcomes.data ?? []) as LiveOutcome[], limits:limit.data?.settings ?? {},
    doubleRoundOrder: secondOrder.data?.entries,
    qualificationLimits: readQualificationLimits(qualificationLimits.data?.limits) } };
}

function CurrentPairCard({ pair, sponsors }: { pair: StandingsEntry; sponsors: BinomialSponsorRows }) {
  const category=pair.category;
  const club=pair.club;
  return <LiveTrackStatus title="En pista"
    trailing={<RotatingBinomialSponsor key={pair.key} logos={sponsors.get(pair.key)}
      className="size-16 max-w-[30%] sm:size-[4.5rem]" />}>
    <div className="mt-2.5">
    <p className="text-base leading-tight font-extrabold uppercase text-[#123E59] sm:text-lg">{pair.rider}</p>
    <p className="mt-1 text-sm leading-snug font-bold uppercase italic text-neutral-600 sm:text-base">{pair.horse}</p>
    </div>
    {(category || club) && <p className="mt-1.5 text-xs leading-snug uppercase tracking-wide text-neutral-600 sm:text-sm">
      <ClubCategoryLine category={category} club={club} fullCategory/>
    </p>}
  </LiveTrackStatus>;
}

const valueCell = 'px-0.5 py-5 border-b border-neutral-200 align-top text-center tabular-nums text-xs sm:text-sm break-words';

function ScoreCells({ score, timeOnly }: { score: LiveScore; timeOnly?: boolean }) {
  const status = score.status ? liveStatusLabels[score.status] : null;
  const seconds = score.seconds != null ? <span className="public-live-time-width @container block">
    <span className="public-live-time-number">{score.seconds.toFixed(2).replace('.', ',')}</span>
  </span> : null;
  if (timeOnly) return <td className={valueCell}>{seconds ?? status ?? ''}</td>;
  return <>
    <td className={valueCell}>{score.faults ?? status ?? ''}</td>
    <td className={valueCell}>{seconds ?? (score.faults != null ? status : '')}</td>
  </>;
}

function ResultsRows({ rows, labels, twoPhases, qualifiedKeys, timeOnly, showTotal, sponsors }: {
  rows: (StandingsEntry & { first: LiveScore; second: LiveScore; rank?: number; reason?: string; section?: string; awaitingSecondRound?: boolean })[];
  labels: { first: string; second: string };
  twoPhases: boolean;
  timeOnly?: boolean;
  showTotal?: boolean;
  qualifiedKeys?: Set<string>;
  sponsors: BinomialSponsorRows;
}) {
  const catalogLabels=useCompetitionLabels();
  return <div className="mt-2 w-full min-w-0 overflow-x-auto">
    <table data-two-phases={twoPhases||undefined} className="public-live-marks w-full table-fixed border-separate border-spacing-0 text-left text-sm">
      <colgroup>
        <col className={timeOnly ? 'w-[68%]' : twoPhases ? 'w-[42%]' : 'w-[56%]'} />
        {timeOnly ? <col /> : <>
          <col className={twoPhases ? (showTotal ? 'w-[8%]' : 'w-[9%]') : 'w-[16%]'} />
          <col />
          {twoPhases && <><col className={showTotal ? 'w-[8%]' : 'w-[9%]'} /><col /></>}
          {showTotal && <col className="w-[8%]" />}
        </>}
      </colgroup>
      <thead className="bg-[#123E59] text-white text-[9px] sm:text-xs uppercase font-semibold">
        {timeOnly ? <tr>
          <th scope="col" className="px-2 py-3 rounded-l-lg break-words">Jinete / Caballo / Categoría</th>
          <th scope="col" className="px-2 py-3 text-center rounded-r-lg"><LiveMetricHeading metric="time" /></th>
        </tr> : <><tr>
          <th rowSpan={2} scope="col" className="px-2 py-3 rounded-l-lg break-words">Jinete / Caballo / Categoría</th>
          <th colSpan={2} scope="colgroup" className={twoPhases ? 'px-0.5 pt-3 text-center' : 'px-0.5 pt-3 text-center rounded-tr-lg'}><LiveStageHeading label={labels.first} /></th>
          {twoPhases && <th colSpan={2} scope="colgroup" className={`px-0.5 pt-3 text-center ${showTotal ? '' : 'rounded-tr-lg'}`}><LiveStageHeading label={labels.second} /></th>}
          {showTotal && <th rowSpan={2} scope="col" className="px-0.5 text-center rounded-r-lg"><LiveMetricHeading metric="total" /></th>}
        </tr>
        <tr>
          <th scope="col" className="px-0.5 pb-3 text-center"><LiveMetricHeading metric="faults" /></th>
          <th scope="col" className={twoPhases ? 'px-0.5 pb-3 text-center' : 'px-0.5 pb-3 text-center rounded-br-lg'}><LiveMetricHeading metric="time" /></th>
          {twoPhases && <><th scope="col" className="px-0.5 pb-3 text-center"><LiveMetricHeading metric="faults" /></th><th scope="col" className={`px-0.5 pb-3 text-center ${showTotal ? '' : 'rounded-br-lg'}`}><LiveMetricHeading metric="time" /></th></>}
        </tr></>}
      </thead>
      <tbody>{rows.map(row => <React.Fragment key={row.key}>
        {row.section && <tr><th colSpan={timeOnly ? 2 : twoPhases ? (showTotal ? 6 : 5) : 3} className="bg-neutral-100 px-2 py-2 text-xs text-[#123E59]">{row.section}</th></tr>}
        <tr className={row.awaitingSecondRound ? 'bg-neutral-100' : ''}>
        <td className="px-2 py-5 border-b border-neutral-200 align-top text-sm sm:text-base leading-snug break-words [overflow-wrap:anywhere]">
          <BinomialWithSponsors logos={sponsors.get(row.key)}>
          <span className="block uppercase font-bold text-[#123E59]">
            {(qualifiedKeys?.has(row.key) || row.rank != null) && <span className="mr-1 inline-flex items-center gap-1 align-middle text-[#A61E4D]">
              {qualifiedKeys?.has(row.key) && <span role="img" aria-label="Clasificado" title="Clasificado" className="inline-flex">
                <Award size={15} aria-hidden="true" />
              </span>}
              {row.rank != null && <span>{row.rank}°</span>}
            </span>}
            {row.rider}
          </span>
          <span className="uppercase block mt-1 font-bold italic text-neutral-600">{row.horse}</span>
          </BinomialWithSponsors>
          {row.category && <span className="uppercase block mt-1 text-xs sm:text-sm text-neutral-500">{catalogLabels.category(row.category).name.toLocaleUpperCase('es-AR')}</span>}
          {row.club?.trim() && <span className="uppercase block mt-1 text-xs sm:text-sm text-neutral-500"><CompactLabel label={catalogLabels.club(row.club)}/></span>}
          {row.reason && row.reason !== row.category && row.reason !== 'Sin resultado' && <span className="block mt-1 text-xs font-semibold text-[#A61E4D]">{row.reason}</span>}
        </td>
        <ScoreCells score={row.first} timeOnly={timeOnly}/>
        {twoPhases && <ScoreCells score={row.second}/>}
        {showTotal && <td className={valueCell}>{row.first.faults != null && row.second.faults != null && !row.first.status && !row.second.status
          ? row.first.faults + row.second.faults : ''}</td>}
      </tr></React.Fragment>)}</tbody>
    </table>
  </div>;
}

const championshipNumber = (value: number) => value.toFixed(2).replace('.', ',');
const championshipOutcome = (status: LiveScore['status'], faults: number | null) =>
  status === 'eliminated' ? 'E' : status ? liveStatusLabels[status] : faults ?? '–';
function ChampionshipStandings({ rows, activeKeys, round=1, sponsors, startListKeys=false }: {
  rows: ReturnType<typeof accumulatedChampionship>; activeKeys: readonly string[];
  round?: 1 | 2; sponsors?: BinomialSponsorRows; startListKeys?: boolean;
}) {
  const ordered=championshipEntryOrder(rows,activeKeys,true);
  const cell='border-b border-neutral-200 px-1 py-3 text-center text-xs sm:text-sm whitespace-nowrap';
  return <section className="rounded-xl border border-neutral-200 px-3 py-4 sm:px-5">
    <h2 className="font-display text-lg font-extrabold text-[#123E59]">Clasificación provisoria del campeonato</h2>
    <div className="mt-3 overflow-x-auto">
      <table className="w-full border-separate border-spacing-0 text-left tabular-nums">
        <thead className="bg-[#123E59] text-white text-[10px] uppercase sm:text-xs">
          <tr>
            <th rowSpan={2} className="rounded-l-lg px-1 py-3 text-center" scope="col" title="Puesto provisorio">Pos.</th>
            <th rowSpan={2} className="px-2 py-3 min-w-[8rem]" scope="col">Jinete / Caballo</th>
            <th rowSpan={2} className="px-1 pt-3 align-top text-center" scope="col">P16</th>
            <th colSpan={2} className="px-1 pt-3 text-center" scope="colgroup">P27</th>
            <th colSpan={2} className="px-1 pt-3 text-center bg-[#A61E4D]" scope="colgroup">P41</th>
            <th rowSpan={2} className="rounded-r-lg px-2 py-3 text-center" scope="col">Total</th>
          </tr>
          <tr>
            <th className="px-1 pb-3 text-center" scope="col">R1</th>
            <th className="px-1 pb-3 text-center" scope="col">R2</th>
            <th className="px-1 pb-3 text-center bg-[#A61E4D]" scope="col">R1</th>
            <th className="px-1 pb-3 text-center bg-[#A61E4D]" scope="col">R2</th>
          </tr>
        </thead>
        <tbody>{ordered.map(row=><tr key={row.key}>
          <td className={cell+' font-bold text-[#A61E4D]'}>{row.rank != null ? row.rank+'°' : '–'}</td>
          <td className="border-b border-neutral-200 px-2 py-3 text-xs leading-snug uppercase sm:text-sm">
            <BinomialWithSponsors logos={sponsors?.get(startListKeys ? row.key.replace(/^p:/, '') : row.key)}>
              <span className="block font-bold text-[#123E59]">{row.rider}</span>
              <span className="block mt-1 font-bold italic text-neutral-600">{row.horse}</span>
            </BinomialWithSponsors>
            {!row.linked ? <span className="text-[#A61E4D] normal-case">Sin vincular</span> : row.terminal ? null : row.noSecondRound ? <span className="text-[10px] text-neutral-500 normal-case">No pasa a R2</span> : row.pending ? <span className="text-[10px] text-neutral-500 normal-case">Pendiente</span> : null}
          </td>
          <td className={cell}>{row.p16 != null ? championshipNumber(row.p16) : '–'}</td>
          <td className={cell}>{row.p27r1 ?? '–'}</td>
          <td className={cell}>{row.p27r2 ?? '–'}</td>
          <td className={cell+' text-[#A61E4D]'}>{championshipOutcome(row.r1Status,row.r1)}</td>
          <td className={cell+' text-[#A61E4D]'}>{championshipOutcome(row.r2Status,row.r2)}</td>
          <td className={cell+' font-extrabold text-[#123E59]'}>{row.terminal || row.noSecondRound ? '–' : championshipNumber(row.total/100)}</td>
        </tr>)}</tbody>
      </table>
    </div>
  </section>;
}

const LegacyLiveResultsView: React.FC<{classId:string;championshipOnly?:boolean;embedded?:boolean;operatorPreview?:boolean;onBack?:()=>void;hideBack?:boolean;onOpenClassView?:OpenClassView}> = ({classId,championshipOnly=false,embedded=false,operatorPreview=false,onBack,hideBack=false,onOpenClassView}) => {
  const {classes,events,documents,startHeads,startVersions,resultHeads,resultVersions,refreshData,setSelectedEventId}=useEquestrian();
  const entry=classes.find(c=>c.id===classId);
  const event = events.find(item => item.id === entry?.eventId);
  const { jumpOff, qualifiedSecond } = liveParts(entry ?? {});
  const doubleRound = qualifiedSecond && !jumpOff;
  const [state,setState] = useState<State>({status:'loading'});
  const [refreshFailed, setRefreshFailed] = useState(false);
  const hasAccumulatedChampionship = classId === CHA_FINAL_CLASS && doubleRound;
  const championshipSelected = championshipOnly && hasAccumulatedChampionship;

  useEffect(() => {
    let active = true;
    const client = operatorPreview ? publicReadClient() : supabase;
    const readChanged = liveViewReader<State>(classId, value => value.status !== 'error', client);
    let controller: AbortController | undefined;
    let next: ReturnType<typeof setTimeout> | undefined;
    setState({status: 'loading'});
    setRefreshFailed(false);
    const schedule = () => {
      if (active && !document.hidden) next = setTimeout(() => void refresh(), 8000);
    };
    const refresh = async () => {
      clearTimeout(next);
      if (!active || controller || document.hidden || navigator.onLine === false) return;
      const request = new AbortController();
      controller = request;
      const timeout = setTimeout(() => request.abort(), 10000);
      const onError = () => {
        if (!active) return;
        setRefreshFailed(true);
        setState(previous => previous.status === 'live' ? previous : {status: 'error'});
      };
      try {
        const update = await readChanged(request.signal, () => readSnapshot(classId, request.signal, qualifiedSecond, doubleRound, client));
        if (active && update) {
          if (update.status === 'error') onError();
          else {
            setState(update);
            setRefreshFailed(false);
          }
        }
      } catch {
        onError();
      } finally {
        clearTimeout(timeout);
        controller = undefined;
        schedule();
      }
    };
    const resume = () => { if (!document.hidden) void refresh(); };
    document.addEventListener('visibilitychange', resume);
    window.addEventListener('focus', resume);
    window.addEventListener('online', resume);
    window.addEventListener('pageshow', resume);
    window.addEventListener(PUBLIC_REFRESH_EVENT, resume);
    void refresh();
    return () => {
      active = false;
      controller?.abort();
      clearTimeout(next);
      document.removeEventListener('visibilitychange', resume);
      window.removeEventListener('focus', resume);
      window.removeEventListener('online', resume);
      window.removeEventListener('pageshow', resume);
      window.removeEventListener(PUBLIC_REFRESH_EVENT, resume);
    };
  }, [classId, qualifiedSecond, doubleRound, operatorPreview]);

  const officialInCatalog = !!publishedResults(classId, resultHeads, resultVersions)
    || documents.some(doc => doc.classId === classId && doc.type === 'RESULT');
  const needsOfficialRefresh = !embedded && state.status === 'official' && !officialInCatalog;
  useEffect(() => {
    if (needsOfficialRefresh) void refreshData();
  }, [needsOfficialRefresh, refreshData]);

  const showOfficial = (!operatorPreview && officialInCatalog) || ((!embedded || operatorPreview) && state.status === 'official');
  const awaitingOfficial = embedded && !operatorPreview && !officialInCatalog && state.status === 'official';
  const snap=state.status==='live' && state.snapshot.classId===classId && !showOfficial ? state.snapshot : null;
  const sponsorIdentity = useMemo(() => liveSponsorIdentity(snap?.entries ?? []), [snap?.entries]);
  // Until the live load opens, the championship standings use the published start list.
  // Read sponsor associations from that same version, without adding another RPC.
  const championshipStartList = championshipSelected && state.status === 'closed' && !showOfficial
    ? publishedStartList(classId,startHeads,startVersions) : undefined;
  const sponsors = useBinomialSponsors(classId, championshipStartList ? 'start' : 'live',
    !!(championshipStartList?.entries.length || snap?.entries.length),
    championshipStartList?.id ?? snap?.version ?? null, sponsorIdentity);
  const results=snap ? liveStandings(entry ?? {},snap.entries,snap.outcomes,snap.limits,{rankDoubleRound:true,doubleRoundOrder:snap.doubleRoundOrder}) : null;
  const secondOutcomes = new Set(snap?.outcomes.filter(row => row.part === 2).map(row => row.entry_key));
  const showSecond = !!results?.twoPhases && (doubleRound ? results.secondRoundStarted : !qualifiedSecond || !!snap?.entries.some(row =>
    row.qualified && !row.absent && (row.mark?.phase2_faults != null || row.mark?.phase2_seconds != null || secondOutcomes.has(row.key))));
  const qualificationResults = results?.isTod && snap && Object.keys(snap.qualificationLimits).length
    ? liveStandings(entry ?? {},snap.entries,snap.outcomes,snap.limits,{rankOptimal:true})
    : results;
  const waitingSecond = !results?.secondRoundPublished ? []
    : results.secondRoundStarted ? results.secondRoundWaiting : results.secondRoundOrder;
  const waitingKeys = new Set(waitingSecond.map(row=>row.key));
  const otherPending = results?.pending.filter(row=>!waitingKeys.has(row.key)) ?? [];
  const separateRounds = doubleRound && waitingSecond.length > 0;
  const beforeSecondRound = separateRounds && !results?.secondRoundStarted;
  const remainderExists = separateRounds && !!results?.groups.some(group=>
    (beforeSecondRound ? group.ranked.length : group.initial.length) || group.terminal.length);
  const qualifiedKeys = liveQualifiedKeys(qualificationResults?.groups ?? [], snap?.qualificationLimits ?? {});
  const hasResults = !!results && (results.secondRoundOrder.length > 0 || results.groups.some(group =>
    group.ranked.length + group.waiting.length + (group.secondTerminal?.length ?? 0) + group.initial.length + group.terminal.length > 0));
  const trackStatus = snap?.finishedAt ? 'Prueba terminada' : snap?.stopped ? 'Prueba detenida'
    : snap?.maintenance ? 'Acondicionamiento de pista' : null;
  const card='rounded-xl border border-neutral-200 px-3 py-4 sm:px-5';
  const heading='font-display text-lg font-extrabold text-[#123E59]';
  if (championshipOnly && !hasAccumulatedChampionship) return <p className="equidate-container py-6 text-sm text-neutral-600">No hay clasificación acumulada disponible para esta prueba.</p>;
  return <section className={embedded ? 'bg-white rounded-2xl border border-neutral-200 p-4 sm:p-6' : 'min-h-[calc(100vh-64px)] bg-[#f4f6f8] py-5'}>
    <div className={embedded ? '' : 'equidate-container'}>
      {!hideBack && <button onClick={()=>onBack?onBack():setSelectedEventId(entry?.eventId||null)} className="inline-flex items-center gap-2 min-h-11 text-sm font-semibold text-[#123E59]"><ArrowLeft size={18}/>{embedded?'Volver a las pruebas de la jornada':'Volver al concurso'}</button>}
      <div className={embedded ? (hideBack ? '' : 'mt-4') : 'mt-4 rounded-2xl border border-neutral-200 bg-white p-4 sm:p-6'}>
        <div className="flex items-start justify-between gap-3 mt-2">
          <div className="min-w-0">
            <p className="text-xs font-bold uppercase tracking-wider text-[#A61E4D]">Prueba {entry?.number}</p>
            <h1 className="font-display text-2xl font-bold text-[#123E59] break-words">{championshipSelected ? 'Resultados campeonato en vivo' : (entry?.name || 'Resultados en vivo')}</h1>
            {championshipSelected && <p className="mt-1 text-sm font-semibold text-[#123E59]">{entry?.name}</p>}
          </div>
        </div>
        {!operatorPreview && (snap || showOfficial || championshipSelected) && <div className="mt-4 flex flex-wrap items-center gap-2">
          <ClassViewSelector classId={classId} current={championshipSelected ? 'championship-live-results' : 'live-results'}
            live={showOfficial ? 'official' : snap?.finishedAt ? 'finished' : snap ? 'live' : 'closed'} onOpen={onOpenClassView} />
          {(snap || championshipSelected) && <ClassShareButton view={championshipSelected ? 'championship-live-results' : 'live-results'} classId={classId} event={event} />}
        </div>}
        {!showOfficial && !awaitingOfficial && <p className="mt-2 text-sm font-bold text-[#A61E4D]">Resultados provisorios · No oficiales</p>}
        {refreshFailed && snap && <p className="mt-2 text-sm text-neutral-600" role="status">No se pudo actualizar. Mostrando los últimos resultados recibidos.</p>}
        {!!results?.optimalTimes.length && <p className="mt-1 text-sm font-semibold text-[#123E59]">
          Tiempo óptimo: {results.optimalTimes.map(({group, seconds}) =>
            (results.optimalTimes.length > 1 ? (({school:'Escuela', third:'Tercera', shared:'General'} as Record<string,string>)[group] + ' ') : '')
            + new Intl.NumberFormat('es-AR', { maximumFractionDigits: 2 }).format(seconds) + ' s'
          ).join(' · ')}
        </p>}
        {results && snap ? <PublicListZoom><div className="mt-4 space-y-4">
          {trackStatus ? hasResults && <LiveTrackStatus title={trackStatus} />
            : snap.current && <CurrentPairCard pair={snap.current} sponsors={sponsors} />}
          {championshipSelected ? <ChampionshipStandings rows={accumulatedChampionship(chaFinalBaseline,snap.entries,results.scoreFor,
            results.secondRoundPublished ? results.secondRoundOrder.map(row=>row.key) : undefined)} sponsors={sponsors}
            round={results.secondRoundPublished ? 2 : 1} activeKeys={(results.secondRoundPublished ? results.secondRoundOrder : snap.entries).map(row=>row.key)} /> : <>
          {!beforeSecondRound && <section className={card}><h2 className={heading}>{doubleRound && !results.secondRoundStarted ? 'Resultados del primer recorrido' : 'Clasificación provisoria'}</h2>
            {results.isTod && !results.todUsesOptimal && <p className="text-sm text-neutral-600">La clasificación por puestos se calculará al cargar el tiempo óptimo.</p>}
            {results.tableC && results.knockdownSeconds == null && <p className="text-sm text-neutral-600">La clasificación se verá cuando se configuren los segundos por derribo.</p>}
            {!results.configured && !results.isTod && <p className="text-sm text-neutral-600">Marcas sin puesto: la clasificación automática todavía no está definida para este formato.</p>}
            {!results.groups.length && <p className="text-sm text-neutral-600">Todavía no hay resultados para mostrar.</p>}
            {results.groups.map(group=>{
              const rows = [
                ...group.ranked,
                ...group.waiting.map((row, i) => ({ ...row, awaitingSecondRound: true, section: i === 0 ? 'Pasan al desempate' : undefined })),
                ...(group.secondTerminal ?? []),
                ...(separateRounds ? [] : [...group.initial, ...group.terminal]),
              ];
              return rows.length ? <div className="mt-4" key={group.label}>
                <h3 className="uppercase font-bold text-[#123E59]">{group.label}</h3>
                {group.jumping && <p className="text-sm font-semibold text-[#A61E4D]">Desempate</p>}
                <ResultsRows sponsors={sponsors} rows={rows} labels={results.labels} twoPhases={showSecond} timeOnly={results.tableC} qualifiedKeys={qualifiedKeys} showTotal={doubleRound && showSecond}/>
              </div> : null;
            })}
          </section>}
          {separateRounds && <section className={card}><h2 className={heading}>Pendientes del segundo recorrido</h2>
            <ResultsRows sponsors={sponsors} rows={waitingSecond.map((row,i)=>({...row,awaitingSecondRound:true,
              section: beforeSecondRound && i===0 ? 'Pasan al segundo recorrido' : undefined}))} labels={results.labels} twoPhases={false}/>
          </section>}
          {remainderExists && <section className={card}><h2 className={heading}>Resto de la clasificación</h2>
            {results.groups.map(group=>{
              const rows=[...(beforeSecondRound ? group.ranked : group.initial),...group.terminal];
              return rows.length ? <div className="mt-4" key={group.label}>
                <h3 className="uppercase font-bold text-[#123E59]">{group.label}</h3>
                <ResultsRows sponsors={sponsors} rows={rows} labels={results.labels} twoPhases={group.terminal.some(row=>!!row.second.status)} qualifiedKeys={qualifiedKeys}/>
              </div> : null;
            })}
          </section>}
          {otherPending.length > 0 && <section className={card}><h2 className={heading}>Resultados pendientes</h2>
            <ResultsRows sponsors={sponsors} rows={otherPending} labels={results.labels} twoPhases={showSecond} timeOnly={results.tableC}/>
          </section>}
          </>}
        </div></PublicListZoom> : championshipSelected && state.status==='closed' && !showOfficial ? <PublicListZoom><div className="mt-4">
          <p className="mb-3 text-sm text-neutral-600">Todavía no comenzó la última prueba; se muestran los acumulados anteriores.</p>
          <ChampionshipStandings rows={accumulatedChampionship(chaFinalBaseline,
            (championshipStartList?.entries ?? []).map(row=>({...row,key:'p:'+row.position})),
            ()=>({faults:null,seconds:null}))} activeKeys={(championshipStartList?.entries ?? []).map(row=>'p:'+row.position)}
            sponsors={sponsors} startListKeys/>
        </div></PublicListZoom> : <p className="py-6 text-sm text-neutral-600" role={state.status==='error'?'alert':'status'}>{
          showOfficial?'Ya se publicaron los resultados oficiales.':awaitingOfficial?'Cargando resultados oficiales…':state.status==='loading'?'Consultando resultados…':
          state.status==='error'?'No se pudieron consultar las marcas. Reintentando…':'Los resultados en vivo no están disponibles para esta prueba.'
        }</p>}
      </div>
      {!embedded && <SponsorSection slot="listings_footer" eventId={entry?.eventId} hideGlobalSponsors={events.find(e=>e.id===entry?.eventId)?.hideGlobalSponsors} />}
    </div>
  </section>;
};

export const LiveResultsView: typeof LegacyLiveResultsView = props => {
  const {classes}=useEquestrian();
  const entry=classes.find(c=>c.id===props.classId);
  return props.championshipOnly&&entry&&summerSeriesFor(entry.eventId,entry.number) ? <SummerChampionshipView {...props}/> : <LegacyLiveResultsView {...props}/>;
};
