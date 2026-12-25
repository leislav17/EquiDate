import { useSummerChampionshipAvailability } from '../../hooks/useSummerChampionshipAvailability';
import { summerSeriesFor } from '../../utils/summerChampionship';
import { PUBLIC_REFRESH_EVENT } from '../../utils/publicRefresh';
import { CompactLabel, useCompetitionLabels } from '../CompetitionLabels';
import { entryFeeLabel } from '../../utils/competitionCatalog';
import { Bell, Award, Trophy } from 'lucide-react';
import { useEquestrian } from '../../context/EquestrianContext';
import { sortClasses, sortArenas, formatClassSchedule, getYouTubeId } from '../../utils/schedule';
import { documentTypeLabel, isGeneralDocumentType } from '../../utils/documents';
import { CompetitionDay, DocumentItem } from '../../types/equestrian';
import { publishedStartList, startParticipantCount } from '../../utils/startLists';
import { publishedResults } from '../../utils/results';
import { useContext, useEffect, useState } from 'react';
import { TransmissionShareContext } from './TransmissionShareContext';
import { transmissionPath, type TransmissionView } from '../../utils/transmissionNavigation';
import { supabase } from '../../lib/supabase';
import { TransmissionButton } from './TransmissionButton';
import { CHA_FINAL_CLASS } from '../../utils/accumulatedChampionship';

export function DayProgram({ eventId, date, arenaId, transmissionDay, onOpenStartList, onOpenListDocument, onOpenLiveResults, onOpenChampionshipResults, onOpenResults, showResults = true, showLiveResults = showResults, availableSummerSeries }: {
  eventId: string; date: string; arenaId?: string;
  transmissionDay?: CompetitionDay;
  onOpenStartList?: (classId: string) => void;
  onOpenListDocument?: (document: DocumentItem) => void;
  onOpenLiveResults?: (classId: string) => void;
  onOpenChampionshipResults?: (classId: string) => void;
  onOpenResults?: (classId: string) => void;
  availableSummerSeries?: ReadonlySet<string>;
  showResults?: boolean;
  showLiveResults?: boolean;
}) {
  const queriedSummerSeries=useSummerChampionshipAvailability(eventId,undefined,showLiveResults&&!availableSummerSeries);
  const startedSummer=availableSummerSeries??queriedSummerSeries;
  const labels=useCompetitionLabels();
  const { classes, arenas, streams, events, documents, setViewingDocumentId, startHeads, startVersions, resultHeads, resultVersions } = useEquestrian();
  const transmission = useContext(TransmissionShareContext);
  const event = events.find(item=>item.id===eventId);
  const listHref = (kind:TransmissionView,id:string) => transmission && event
    ? transmissionPath(event,{...transmission,selection:{kind,id}})
    : kind==='document' ? '#document-'+id : `#${kind}/${id}`;
  const [liveClasses, setLiveClasses] = useState(new Map<string, 'live' | 'finished'>());
  const allDayClasses = classes.filter(entry => entry.eventId === eventId && entry.date === date);
  const publishedClassIds = new Set(allDayClasses.filter(entry => publishedResults(entry.id, resultHeads, resultVersions)).map(entry => entry.id));
  for (const doc of documents) {
    if (doc.eventId === eventId && doc.eventDate === date && doc.type === 'RESULT' && doc.classId) publishedClassIds.add(doc.classId);
  }
  const supportsLive = (events.find(event => event.id === eventId)?.discipline || 'jumping') === 'jumping';
  const classIds = supportsLive ? allDayClasses.filter(entry => (!arenaId || entry.arenaId === arenaId)
    && !publishedClassIds.has(entry.id)).map(entry => entry.id).sort().join(',') : '';
  useEffect(() => {
    setLiveClasses(new Map());
    if (!showLiveResults || !classIds) return;
    let active = true;
    let refreshing = false;
    const refresh = async () => {
      if (refreshing || document.hidden) return;
      refreshing = true;
      try {
        const { data, error } = await supabase.from('live_result_starts')
          .select('class_id,live_start_snapshots(finished_at)')
          .eq('public_visible', true)
          .in('class_id', classIds.split(','))
          .overrideTypes<Array<{ class_id: string; live_start_snapshots: { finished_at: string | null } | null }>, { merge: false }>();
        if (active && !error) setLiveClasses(new Map((data ?? []).map(row => [
          row.class_id, row.live_start_snapshots?.finished_at ? 'finished' : 'live',
        ])));
      } finally {
        refreshing = false;
      }
    };
    void refresh();
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener(PUBLIC_REFRESH_EVENT, refresh);
    const timer = window.setInterval(() => void refresh(), 15000);
    return () => {
      active = false;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener(PUBLIC_REFRESH_EVENT, refresh);
    };
  }, [classIds, showLiveResults]);

  const dayDocuments = documents.filter(doc => doc.eventId === eventId && doc.eventDate === date && !isGeneralDocumentType(doc.type) && (showResults || doc.type !== 'RESULT'));
  const unassigned = arenaId ? [] : dayDocuments.filter(doc => !doc.classId);

  // If specific arenaId requested (e.g. in transmission editor), filter by it, else sort all event arenas
  const targetArenas = arenaId
    ? arenas.filter(arena => arena.id === arenaId && arena.eventId === eventId)
    : sortArenas(arenas.filter(arena => arena.eventId === eventId));

  const streamArenaIds = new Set(transmissionDay
    ? streams.filter(stream => stream.dayId === transmissionDay.id && getYouTubeId(stream.youtubeUrl)).map(stream => stream.arenaId)
    : []);

  // Include a track with a stream even before entries are published.
  const activeArenas = targetArenas.filter(arena =>
    streamArenaIds.has(arena.id) || allDayClasses.some(entry => entry.arenaId === arena.id)
  );

  // Handle any classes assigned to an unknown or missing arena
  const knownArenaIds = new Set(targetArenas.map(a => a.id));
  const unmappedClasses = arenaId ? [] : allDayClasses.filter(c => !knownArenaIds.has(c.arenaId));

  const totalClassesCount = allDayClasses.length;

  const action = (doc: DocumentItem) => {
    const label = documentTypeLabel(doc.type);
    const icon = doc.type === 'RESULT' ? <Award className="w-4 h-4 shrink-0" /> : <Bell className="w-4 h-4 shrink-0" />;
    const className = "inline-flex items-center gap-2 min-h-11 max-w-full px-3 py-2 rounded-lg border border-neutral-200 bg-white hover:bg-neutral-100 text-xs font-bold text-[#123E59] text-left cursor-pointer";
    if (doc.classId && (doc.type === 'START_LIST' || doc.type === 'RESULT')) return <a
      key={doc.id} title={doc.name} href={listHref(doc.type === 'RESULT' ? 'results' : 'start-list',doc.classId)}
      className={className}
      onClick={e => {
        if (onOpenListDocument && !e.ctrlKey && !e.metaKey && !e.shiftKey && !e.altKey) { e.preventDefault(); onOpenListDocument(doc); }
      }}
    >{icon}<span className="break-words">{label}</span></a>;
    if (transmission && onOpenListDocument) return <a key={doc.id} title={doc.name}
      href={listHref('document',doc.id)} className={className} onClick={e=>{
        if (!e.ctrlKey && !e.metaKey && !e.shiftKey && !e.altKey) { e.preventDefault(); onOpenListDocument(doc); }
      }}>{icon}<span className="break-words">{label}</span></a>;
    return <button
      key={doc.id}
      title={doc.name}
      onClick={() => setViewingDocumentId(doc.id)}
      className={className}
    >{icon}<span className="break-words">{label}</span></button>;
  };

  const renderClassCard = (entry: typeof classes[0]) => {
    const attached = dayDocuments.filter(doc => doc.classId === entry.id);
    const scheduleLabel = formatClassSchedule(entry);
    const ident = (entry.number || '').trim();
    const identLabel = !ident ? 'Prueba' : ident.toLowerCase().startsWith('prueba') ? ident : `Prueba ${ident}`;
    const list = publishedStartList(entry.id, startHeads, startVersions);
    const results = showResults ? publishedResults(entry.id, resultHeads, resultVersions) : undefined;
    const participantCount = startParticipantCount(list, entry.participantCount);
    const hasParticipants = typeof participantCount === 'number';
    const liveStatus = liveClasses.get(entry.id);
    const liveLabel = liveStatus === 'finished' ? 'Resultados provisorios' : 'En vivo';

    return (
      <article key={entry.id} className="rounded-xl border border-neutral-200 bg-white p-4 sm:p-5 shadow-2xs">
        <div className="flex gap-3 sm:gap-5 justify-between items-start">
          <div className="flex gap-3 sm:gap-5 min-w-0 flex-1">
            {scheduleLabel ? (
              <div className="text-[#123E59] text-sm font-bold shrink-0 pt-0.5">{scheduleLabel}</div>
            ) : null}
            <div className="min-w-0 flex-1">
              <p className="text-xs uppercase font-bold tracking-wider text-[#A61E4D] break-words">{identLabel}</p>
              <h3 className="font-display font-bold text-lg text-[#123E59] break-words">{entry.name}</h3>
              {entry.catalog && <div className="mt-1 space-y-0.5 text-sm text-neutral-600">
                <p>Categorías: {entry.catalog.categories.map((category,index)=><span className="uppercase" key={category.id}>{index>0?', ':''}<CompactLabel label={labels.category(category.name)}/></span>)}</p>
                {entry.catalog.entryFee != null && <p>Costo de inscripción: {entryFeeLabel(entry.catalog.entryFee)}</p>}
              </div>}
              {entry.description && <p className="text-sm text-neutral-500 mt-1 break-words">{entry.description}</p>}
            </div>
          </div>

        </div>
        <div className="mt-4 flex items-start justify-between gap-2">
          <div className="flex min-w-0 flex-1 flex-wrap gap-2">
            {list && <a href={listHref('start-list',entry.id)} onClick={e => {
              if (onOpenStartList && !e.ctrlKey && !e.metaKey && !e.shiftKey && !e.altKey) { e.preventDefault(); onOpenStartList(entry.id); }
            }} className="inline-flex items-center gap-2 min-h-11 px-3 py-2 rounded-lg border border-neutral-200 bg-white hover:bg-neutral-100 text-xs font-bold text-[#123E59]"><Bell className="w-4 h-4" />Listado</a>}
            {showLiveResults && liveStatus && !publishedResults(entry.id, resultHeads, resultVersions) && !documents.some(doc => doc.eventId === eventId && doc.eventDate === date && doc.classId === entry.id && doc.type === 'RESULT') && (events.find(event => event.id === eventId)?.discipline || 'jumping') === 'jumping' && (
              <a href={listHref('live-results',entry.id)} onClick={e => {
                if (onOpenLiveResults && !e.ctrlKey && !e.metaKey && !e.shiftKey && !e.altKey) { e.preventDefault(); onOpenLiveResults(entry.id); }
              }} aria-label={liveStatus === 'finished' ? liveLabel : 'Resultados en vivo'}
                className="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg px-3 py-2 text-xs font-bold bg-[#A61E4D] text-white hover:bg-[#85163c]">
                <Award aria-hidden="true" className="size-5 shrink-0" />{liveLabel}
              </a>
            )}
            {showLiveResults && supportsLive && (entry.id === CHA_FINAL_CLASS && !publishedClassIds.has(entry.id) || startedSummer.has(summerSeriesFor(entry.eventId,entry.number)?.[0]??'')) && <a href={listHref('championship-live-results',entry.id)} onClick={e=>{
              if (onOpenChampionshipResults && !e.ctrlKey && !e.metaKey && !e.shiftKey && !e.altKey) { e.preventDefault(); onOpenChampionshipResults(entry.id); }
            }} className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-[#A61E4D] bg-white px-3 py-2 text-xs font-bold text-[#A61E4D] hover:bg-rose-50"><Trophy className="size-5 shrink-0" aria-hidden="true"/>Resultados campeonato en vivo</a>}
            {results && <a href={listHref('results',entry.id)} onClick={e => {
              if (onOpenResults && !e.ctrlKey && !e.metaKey && !e.shiftKey && !e.altKey) { e.preventDefault(); onOpenResults(entry.id); }
            }} className="inline-flex items-center gap-2 min-h-11 px-3 py-2 rounded-lg border border-neutral-200 bg-white hover:bg-neutral-100 text-xs font-bold text-[#123E59]"><Award className="w-4 h-4" />Resultados</a>}
            {attached.filter(doc => (!list || doc.type !== 'START_LIST') && (!results || doc.type !== 'RESULT')).map(action)}
          </div>
          {hasParticipants && (
            <div
              className="shrink-0 rounded-lg bg-neutral-100 px-2.5 py-1 text-center text-xs font-semibold text-neutral-700 select-none"
              title={`Cantidad de participantes: ${participantCount}${list ? ' (listado publicado)' : ''}`}
            >
              <span className="block">Participantes:</span>
              <span className="block">{participantCount}</span>
            </div>
          )}
        </div>
      </article>
    );
  };

  if (totalClassesCount === 0) {
    return <p className="text-sm text-neutral-500 py-3">Pruebas aún no publicadas.</p>;
  }

  const showArenaHeaders = !arenaId && (activeArenas.length > 1 || arenas.filter(a => a.eventId === eventId).length > 1 || activeArenas.length === 1);

  return (
    <div className="space-y-6">
      {transmissionDay && <TransmissionButton day={transmissionDay} />}
      {activeArenas.map(arena => {
        const arenaClasses = sortClasses(allDayClasses.filter(entry => entry.arenaId === arena.id));

        return (
          <section key={arena.id} className="space-y-3">
            {showArenaHeaders && (
              <div className="flex items-center justify-between pb-2 border-b border-neutral-200">
                <div className="flex items-center gap-2">
                  <span className="w-2.5 h-2.5 rounded-full bg-[#123E59]" />
                  <h4 className="font-display font-black text-sm sm:text-base text-[#123E59] tracking-tight uppercase">
                    {arena.name}
                  </h4>
                </div>
              </div>
            )}
            {transmissionDay && streamArenaIds.has(arena.id) && <TransmissionButton day={transmissionDay} arenaId={arena.id} />}
            {arenaClasses.length > 0 ? <div className="space-y-3">
              {arenaClasses.map(renderClassCard)}
            </div> : <p className="text-sm text-neutral-500 py-2">Pruebas aún no publicadas.</p>}
          </section>
        );
      })}

      {unmappedClasses.length > 0 && (
        <section className="space-y-3">
          <div className="flex items-center gap-2 pb-2 border-b border-neutral-200">
            <span className="w-2.5 h-2.5 rounded-full bg-neutral-400" />
            <h4 className="font-display font-bold text-sm text-neutral-700 uppercase">Otras pruebas</h4>
          </div>
          <div className="space-y-3">
            {sortClasses(unmappedClasses).map(renderClassCard)}
          </div>
        </section>
      )}

      {unassigned.length > 0 && (
        <section className="space-y-2 pt-2">
          <h3 className="text-xs font-bold uppercase tracking-wide text-neutral-600">Documentos de la jornada</h3>
          <div className="flex flex-col gap-2">{unassigned.map(action)}</div>
        </section>
      )}
    </div>
  );
}
