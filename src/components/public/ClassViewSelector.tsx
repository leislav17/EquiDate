import { useSummerChampionshipAvailability } from '../../hooks/useSummerChampionshipAvailability';
import { summerSeriesFor } from '../../utils/summerChampionship';
import { PUBLIC_REFRESH_EVENT } from '../../utils/publicRefresh';
import { useContext, useEffect, useState } from 'react';
import { TransmissionShareContext } from './TransmissionShareContext';
import { transmissionPath } from '../../utils/transmissionNavigation';
import { useEquestrian } from '../../context/EquestrianContext';
import { supabase } from '../../lib/supabase';
import { publishedResults } from '../../utils/results';
import { publishedStartList } from '../../utils/startLists';
import { CHA_FINAL_CLASS } from '../../utils/accumulatedChampionship';

export type ClassView = 'start-list' | 'live-results' | 'championship-live-results' | 'results';
export type OpenClassView = (view: ClassView) => void;
type LiveAvailability = 'live' | 'finished' | 'closed' | 'official';

function useLiveAvailability(classId: string, enabled: boolean) {
  const [read, setRead] = useState<{ classId: string; value: LiveAvailability }>();
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    let timer: number;
    let request: AbortController | undefined;
    async function refresh() {
      if (!active || request || document.hidden) return;
      window.clearTimeout(timer);
      request = new AbortController();
      try {
        const { data, error } = await supabase.from('live_result_starts')
          .select('live_start_snapshots(finished_at)')
          .eq('class_id', classId).eq('public_visible', true)
          .abortSignal(request.signal)
          .overrideTypes<Array<{ live_start_snapshots: { finished_at: string | null } | null }>, { merge: false }>();
        if (active && !error) {
          const snapshot = data?.[0]?.live_start_snapshots;
          setRead({ classId, value: !snapshot ? 'closed' : snapshot.finished_at ? 'finished' : 'live' });
        }
      } catch {
        // Keep the last confirmed state if the connection drops.
      } finally {
        request = undefined;
        if (active && !document.hidden) timer = window.setTimeout(() => void refresh(), 15000);
      }
    }
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener(PUBLIC_REFRESH_EVENT, refresh);
    void refresh();
    return () => {
      active = false;
      window.clearTimeout(timer);
      request?.abort();
      document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener(PUBLIC_REFRESH_EVENT, refresh);
    };
  }, [classId, enabled]);
  return enabled && read?.classId === classId ? read.value : undefined;
}

export function ClassViewSelector({ classId, current, live, onOpen }: {
  classId: string; current: ClassView; live?: LiveAvailability; onOpen?: OpenClassView;
}) {
  const { classes, events, startHeads, startVersions, resultHeads, resultVersions, documents } = useEquestrian();
  const entry = classes.find(item => item.id === classId);
  const transmission = useContext(TransmissionShareContext);
  const event = events.find(item => item.id === entry?.eventId);
  const hasOrder = current === 'start-list' || !!publishedStartList(classId, startHeads, startVersions)
    || documents.some(doc => doc.classId === classId && doc.type === 'START_LIST');
  const official = current === 'results' || live === 'official' || !!publishedResults(classId, resultHeads, resultVersions)
    || documents.some(doc => doc.classId === classId && doc.type === 'RESULT');
  const supportsLive = (events.find(event => event.id === entry?.eventId)?.discipline || 'jumping') === 'jumping';
  const queried = useLiveAvailability(classId, (current === 'start-list' || current === 'championship-live-results') && live == null && !official && supportsLive && !!entry);
  const availability = live ?? queried;
  const startedSummer=useSummerChampionshipAvailability(entry?.eventId,entry?.number);
  const hasChampionship = supportsLive && (classId === CHA_FINAL_CLASS && !official || !!(entry && startedSummer.has(summerSeriesFor(entry.eventId,entry.number)?.[0]??'')));
  if (!entry || (!hasOrder && !hasChampionship && !(official && current === 'live-results')) || (!official && !hasChampionship && availability !== 'live' && availability !== 'finished')) return null;

  const resultView = official ? 'results' : 'live-results';
  const choices: [ClassView, string][] = [];
  if (hasOrder) choices.push(['start-list', 'Orden de ingreso']);
  if (official || availability === 'live' || availability === 'finished') choices.push([resultView, official || availability === 'finished' ? 'Resultados' : 'En vivo']);
  if (hasChampionship) choices.push(['championship-live-results', 'Campeonato']);
  const selected = current === 'live-results' && official ? undefined : current;
  return <nav aria-label="Vista de la prueba" className={`inline-flex max-w-full rounded-lg border border-neutral-200 bg-neutral-50 p-0.5 ${choices.length===3?"w-full flex-nowrap sm:w-auto":"flex-wrap"}`}>
    {choices.map(([view, label]) => <a
      key={view}
      href={transmission && event ? transmissionPath(event,{...transmission,selection:{kind:view,id:classId}}) : `#${view}/${classId}`}
      aria-current={selected === view ? 'page' : undefined}
      onClick={event => {
        if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
        if (view === selected || onOpen) event.preventDefault();
        if (view !== selected) onOpen?.(view);
      }}
      className={`inline-flex min-h-10 min-w-0 items-center justify-center rounded-md px-2 py-1 text-center text-xs font-bold sm:px-3 sm:text-sm ${choices.length===3?"flex-1 px-1 text-[11px] sm:flex-none sm:px-3 sm:text-sm":""} ${selected === view
        ? 'bg-[#123E59] text-white' : 'text-[#123E59] hover:bg-neutral-200'}`}
    >{label}</a>)}
  </nav>;
}
