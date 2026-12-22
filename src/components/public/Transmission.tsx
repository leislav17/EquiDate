import React, { useEffect, useMemo, useRef } from 'react';
import { ArrowLeft } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { CompetitionDay } from '../../types/equestrian';
import { useEquestrian } from '../../context/EquestrianContext';
import { formatDayHeader } from '../../utils/dateUtils';
import { getYouTubeId, sortArenas } from '../../utils/schedule';
import { navigate } from '../../utils/navigation';
import { parseTransmissionRoute, transmissionPath, transmissionSelectionAvailable, type TransmissionSelection } from '../../utils/transmissionNavigation';
import { TransmissionShareContext } from './TransmissionShareContext';
import { DayProgram } from './DayProgram';
import { StartListView } from './StartListView';
import { ResultsView } from './ResultsView';
import type { ClassView } from './ClassViewSelector';
import { LiveResultsView } from './LiveResultsView';
import { DocumentViewer } from '../viewer/DocumentViewer';
import { useTransmissionLabel } from './TransmissionButton';
import { StreamSponsorStrip } from './StreamSponsorStrip';
import { resolveSponsorsForSlot } from '../../utils/sponsors';

const signature = (ids: string[]) => ids.sort().join(',');

// An open player already has the catalog. Check only publication pointers for
// this track, and refresh the catalog only after an actual publication change.
function useTrackResultPublications(eventId: string, date: string, arenaId?: string) {
  const { classes, documents, resultHeads, refreshData } = useEquestrian();
  const ids = classes.filter(entry => entry.eventId === eventId && entry.date === date &&
    (!arenaId || entry.arenaId === arenaId)).map(entry => entry.id).sort().join(',');
  const classIds = new Set(ids.split(','));
  const versions = signature(resultHeads.flatMap(row => classIds.has(row.class_id) && row.version_id
    ? [row.version_id] : []));
  const resultDocs = signature(documents.filter(doc => doc.type === 'RESULT' && doc.classId &&
    classIds.has(doc.classId)).map(doc => doc.id));
  const current = useRef({ versions, resultDocs });
  useEffect(() => { current.current = { versions, resultDocs }; }, [versions, resultDocs]);

  useEffect(() => {
    if (!ids) return;
    const trackClasses = ids.split(',');
    let active = true;
    let timer: number | undefined;
    let pending: AbortController | undefined;
    async function check() {
      window.clearTimeout(timer);
      if (!active || pending || document.hidden) return;
      const request = new AbortController();
      pending = request;
      const timeout = window.setTimeout(() => request.abort(), 9000);
      try {
        const [heads, docs] = await Promise.all([
          supabase.from('result_lists').select('version_id').in('class_id', trackClasses)
            .not('version_id', 'is', null).abortSignal(request.signal),
          supabase.from('documents').select('id').eq('type', 'RESULT').in('class_id', trackClasses)
            .abortSignal(request.signal),
        ]);
        if (active && !heads.error && !docs.error &&
          (signature((heads.data ?? []).map(head => head.version_id)) !== current.current.versions ||
            signature((docs.data ?? []).map(doc => doc.id)) !== current.current.resultDocs)) {
          await refreshData();
        }
      } catch {
        // Keep what spectators can already see and try again on the next tick.
      } finally {
        window.clearTimeout(timeout);
        pending = undefined;
        if (active && !document.hidden) timer = window.setTimeout(() => void check(), 15000);
      }
    }
    const resume = () => { if (!document.hidden) void check(); };
    document.addEventListener('visibilitychange', resume);
    window.addEventListener('online', resume);
    void check();
    return () => {
      active = false;
      pending?.abort();
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', resume);
      window.removeEventListener('online', resume);
    };
  }, [ids, refreshData]);
}

function Player({ day, arenaId, youtubeUrl, requestedSelection }: { day: CompetitionDay; arenaId?: string; youtubeUrl: string; requestedSelection?: TransmissionSelection }) {
  const { arenas, streams, classes, documents, sponsors, sponsorsAvailable, getEventById, setSelectedEventId, setActiveView, routeLocation } = useEquestrian();
  useTrackResultPublications(day.eventId, day.date, arenaId);
  const event = getEventById(day.eventId);
  const selectedList = requestedSelection && transmissionSelectionAvailable(requestedSelection,
    {eventId:day.eventId,date:day.date,arenaId},classes,documents) ? requestedSelection : null;
  const setSelectedList = (selection: TransmissionSelection|null) => {
    navigate(transmissionPath(event ?? {id:day.eventId},{dayId:day.id,arenaId,selection:selection ?? undefined}) + routeLocation.search);
  };
  const restoredSelection = useRef(true);
  const videoRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const listsRef = useRef<HTMLElement>(null);
  useEffect(() => {
    if (restoredSelection.current) { restoredSelection.current = false; return; }
    if (window.matchMedia('(min-width: 1024px)').matches) {
      if (panelRef.current) panelRef.current.scrollTop = 0;
      return;
    }
    if (selectedList && listsRef.current) {
      const pinnedHeight = videoRef.current?.getBoundingClientRect().height || 0;
      window.scrollTo({ top: window.scrollY + listsRef.current.getBoundingClientRect().top - pinnedHeight - 8,
        behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
    }
  }, [selectedList]);
  const openClassView = (view: ClassView) => {
    if (selectedList && selectedList.kind !== 'document')
      setSelectedList({ kind: view, id: selectedList.id });
  };
  const selectedDocument = selectedList?.kind === 'document' ? documents.find(doc => doc.id === selectedList.id && doc.eventId === day.eventId && doc.eventDate === day.date) : undefined;
  const label = useTransmissionLabel(day);
  const videoId = getYouTubeId(youtubeUrl);
  const streamSponsors = sponsorsAvailable ? resolveSponsorsForSlot(sponsors, {
    slot: 'event_detail', eventId: day.eventId, hideGlobalSponsors: event?.hideGlobalSponsors,
  }) : [];
  const hasStreamSponsors = streamSponsors.length > 0;
  const arena = arenas.find(item => item.id === arenaId);
  const eventArenas = arenas.filter(item => item.eventId === day.eventId);
  const multiple = eventArenas.length > 1;
  const streamArenaIds = new Set(streams.filter(stream => stream.dayId === day.id && getYouTubeId(stream.youtubeUrl)).map(stream => stream.arenaId));
  const streamArenas = sortArenas(eventArenas.filter(item => streamArenaIds.has(item.id)));
  const agendaTitle = 'Pruebas de la jornada' + (multiple && arena ? ' · ' + arena.name : '');

  return <div className="w-full mx-auto lg:max-w-[94rem] lg:px-8 lg:pt-4 lg:pb-5 lg:flex-1 lg:min-h-0 lg:grid lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)] lg:grid-rows-[auto_minmax(0,1fr)] lg:gap-x-6 lg:gap-y-4 xl:grid-cols-[minmax(0,1.75fr)_minmax(0,1fr)] xl:gap-x-7">
    <div className="px-4 sm:px-6 lg:px-0 pt-3 pb-4 lg:py-0 lg:col-start-1 lg:row-start-1 min-w-0">
      <button onClick={() => { setSelectedEventId(day.eventId); setActiveView('public'); }}
        className="flex items-center gap-2 min-h-11 text-sm font-bold text-[#123E59] mb-1">
        <ArrowLeft className="size-4 shrink-0" aria-hidden="true" />Volver al concurso
      </button>
      {streamArenas.length > 1 && (
        <nav aria-label="Cambiar de pista" className="mb-3 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-[#123E59]">
          {streamArenas.map((item, index) => (
            <React.Fragment key={item.id}>
              {index > 0 && <span aria-hidden="true">·</span>}
              {item.id === arenaId
                ? <span aria-current="page" className="font-bold">{item.name}</span>
                : <a href={`#transmission/${day.id}/${item.id}`} className="font-semibold text-[#A61E4D] underline underline-offset-2 hover:text-[#85163c]">{item.name}</a>}
            </React.Fragment>
          ))}
        </nav>
      )}
      <p className="text-xs font-bold text-[#A61E4D]">{formatDayHeader(day.date).fullFormatted}</p>
      <h1 className="font-display text-2xl font-black text-[#123E59] mt-1 break-words">{event?.name}</h1>
      <p className="mt-2 text-sm font-semibold text-[#123E59] break-words">
        {label === 'VER EN VIVO' && <><span className="font-extrabold text-[#A61E4D]">EN VIVO</span> · </>}
        Transmisión de la jornada{arena && <> · {arena.name}</>}
      </p>
    </div>
    {videoId ? <div ref={videoRef} className="sticky top-0 z-30 bg-black lg:static lg:z-auto lg:bg-transparent lg:col-start-1 lg:row-start-2 lg:min-h-0 lg:[container-type:size]">
      <div className={hasStreamSponsors ? 'w-full lg:w-[min(100%,max(0px,calc(177.777cqh-180px)))]' : 'w-full lg:w-[min(100%,177.777cqh)]'}>
        <div className="aspect-video max-h-[50svh] w-full overflow-hidden bg-black lg:max-h-none">
        <iframe key={videoId} src={'https://www.youtube-nocookie.com/embed/' + videoId + '?playsinline=1'}
          title={'Transmisión de ' + event?.name + ' · ' + day.date + (arena ? ' · ' + arena.name : '')}
          className="w-full h-full border-0" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
          referrerPolicy="strict-origin-when-cross-origin" allowFullScreen />
        </div>
        {hasStreamSponsors && <StreamSponsorStrip items={streamSponsors}/>}
      </div>
    </div> : <p className="px-4 sm:px-6 lg:px-0 py-4 lg:col-start-1 lg:row-start-2">Transmisión aún no disponible.</p>}
    <section ref={listsRef} className="px-4 sm:px-6 py-4 min-w-0 lg:p-0 lg:col-start-2 lg:row-start-1 lg:row-span-2 lg:flex lg:min-h-0 lg:flex-col" aria-label={agendaTitle}>
      {selectedList
        ? <button type="button" onClick={() => setSelectedList(null)} className="mb-2 flex w-full shrink-0 items-center gap-2 min-h-11 text-left text-sm font-semibold text-[#123E59]">
            <ArrowLeft size={18} className="shrink-0" aria-hidden="true" />
            <span>Volver a pruebas de la jornada{multiple && arena && <span className="block font-normal">{arena.name}</span>}</span>
          </button>
        : <h2 className="mb-3 shrink-0 font-display text-xl font-bold text-[#123E59] break-words">{agendaTitle}</h2>}
      <TransmissionShareContext.Provider value={{dayId:day.id,arenaId}}>
      <div ref={panelRef} role="region" aria-label={selectedList ? 'Detalle de la prueba' : agendaTitle} tabIndex={0}
        className="min-w-0 lg:min-h-0 lg:overflow-y-auto lg:overscroll-y-contain lg:[scrollbar-gutter:stable]">
        {selectedList?.kind === 'start-list' ? <StartListView key={selectedList.id} classId={selectedList.id} embedded hideBack onOpenClassView={openClassView} />
          : selectedList?.kind === 'live-results' ? <LiveResultsView key={selectedList.id} classId={selectedList.id} embedded hideBack onOpenClassView={openClassView} />
          : selectedList?.kind === 'championship-live-results' ? <LiveResultsView key={selectedList.id+':championship'} classId={selectedList.id} championshipOnly embedded hideBack onOpenClassView={openClassView} />
          : selectedList?.kind === 'results' ? <ResultsView key={selectedList.id} classId={selectedList.id} embedded onOpenClassView={openClassView} />
          : selectedList?.kind === 'document' ? <section aria-label="Listado de la prueba" className="space-y-3">
            {selectedDocument ? <DocumentViewer document={selectedDocument} mode="inline" /> : <p>Este listado ya no está disponible.</p>}
          </section> : <DayProgram eventId={day.eventId} date={day.date} arenaId={arenaId} showLiveResults
              onOpenStartList={id => setSelectedList({ kind: 'start-list', id })}
              onOpenLiveResults={id => setSelectedList({kind:'live-results',id})}
              onOpenChampionshipResults={id=>setSelectedList({kind:'championship-live-results',id})}
              onOpenResults={id => setSelectedList({ kind: 'results', id })}
              onOpenListDocument={doc => setSelectedList(doc.classId && doc.type === 'START_LIST' ? { kind: 'start-list', id: doc.classId }
                : doc.classId && doc.type === 'RESULT' ? { kind: 'results', id: doc.classId } : { kind: 'document', id: doc.id })} />}
      </div>
      </TransmissionShareContext.Provider>
    </section>
  </div>;
}

export function TransmissionPage({ dayId: route }: { dayId: string }) {
  const { days, arenas, streams, arenaError, isLoading } = useEquestrian();
  const {dayId,arenaId:requestedArena,selection} = useMemo(() => parseTransmissionRoute(route), [route]);
  const day = days.find(entry => entry.id === dayId);
  const arena = arenas.find(item => item.eventId === day?.eventId && (requestedArena ? item.id === requestedArena : item.isPrimary));
  const stream = streams.find(item => item.dayId === dayId && item.arenaId === arena?.id);
  if (isLoading) return <p role="status" className="equidate-container py-6 text-center">Cargando transmisión…</p>;
  if (!day || (requestedArena && !arena)) return <div className="equidate-container py-6 text-center"><p>Jornada o pista no disponible.</p><a href="#" className="underline">Volver a concursos</a></div>;
  const youtubeUrl = arenaError && !requestedArena ? day.youtubeUrl : stream?.youtubeUrl || '';
  return <Player key={`${day.id}/${arena?.id || ''}`} day={day} arenaId={arena?.id} youtubeUrl={youtubeUrl} requestedSelection={selection} />;
}
