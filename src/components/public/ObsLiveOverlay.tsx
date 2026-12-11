import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { isSupabaseConfigured, supabase } from '../../lib/supabase';
import type { LiveOutcome } from '../../utils/liveStandings';
import { liveParts } from '../../utils/livePhases';
import { OBS_JUMP_OFF_PAGE_MS, OBS_JUMP_OFF_PAGE_SIZE, OBS_REFRESH_MS, obsDisplay, obsJumpOffParticipants, type ObsData } from '../../utils/obsLive';

type View = { status: 'loading' | 'hidden' | 'error' } | { status: 'live'; data: ObsData };

async function readLive(classId: string, signal: AbortSignal): Promise<View> {
  const [entry, snapshot, official, officialPdf] = await Promise.all([
    supabase.from('competition_classes').select('name,description,catalog,live_format').eq('id', classId).abortSignal(signal).maybeSingle(),
    supabase.from('live_start_snapshots').select('version_id,entries').eq('class_id', classId).abortSignal(signal).maybeSingle(),
    supabase.from('result_lists').select('version_id').eq('class_id', classId).abortSignal(signal).maybeSingle(),
    supabase.from('documents').select('id').eq('class_id', classId).eq('type', 'RESULT').limit(1).abortSignal(signal),
  ]);
  if (entry.error || snapshot.error || official.error || officialPdf.error) return { status: 'error' };
  if (!entry.data || !snapshot.data || official.data || officialPdf.data?.length) return { status: 'hidden' };

  const versionId = snapshot.data.version_id;
  const obsEntry = { ...entry.data, liveFormat: entry.data.live_format };
  const jumpOff = liveParts(obsEntry).jumpOff;
  const [marks, tracking, manual, manualTracking, qualifiers, limits, outcomes, order] = await Promise.all([
    versionId ? supabase.from('provisional_live_results').select('position,obstacle_faults,time_seconds,phase2_faults,phase2_seconds').eq('class_id', classId).eq('start_version_id', versionId).abortSignal(signal) : { data: [], error: null },
    versionId ? supabase.from('live_tracking').select('no_shows,live_order').eq('class_id', classId).eq('start_version_id', versionId).abortSignal(signal).maybeSingle() : { data: null, error: null },
    supabase.from('manual_live_entries').select('id,rider,horse,category,obstacle_faults,time_seconds,phase2_faults,phase2_seconds').eq('class_id', classId).order('created_at').abortSignal(signal),
    supabase.from('manual_live_tracking').select('no_shows').eq('class_id', classId).abortSignal(signal).maybeSingle(),
    supabase.from('live_second_round_qualifiers').select('entry_key').eq('class_id', classId).abortSignal(signal),
    supabase.from('live_time_limits').select('settings').eq('class_id', classId).abortSignal(signal).maybeSingle(),
    supabase.from('live_result_outcomes').select('entry_key,part,status,known_faults,recorded_order').eq('class_id', classId).abortSignal(signal),
    jumpOff ? versionId
      ? supabase.from('live_combined_order').select('entries').eq('class_id', classId).eq('start_version_id', versionId).abortSignal(signal).maybeSingle()
      : supabase.from('live_manual_only_order').select('entries').eq('class_id', classId).abortSignal(signal).maybeSingle()
      : { data: null, error: null },
  ]);
  if ([marks, tracking, manual, manualTracking, qualifiers, limits, outcomes].some(row => row.error)) return { status: 'error' };
  return { status: 'live', data: {
    entry: obsEntry,
    entries: snapshot.data.entries, versionId, marks: marks.data ?? [], manual: manual.data ?? [],
    liveOrder: tracking.data?.live_order, combinedOrder: order.data?.entries,
    noShows: tracking.data?.no_shows ?? [], manualNoShows: manualTracking.data?.no_shows ?? [],
    qualifiers: (qualifiers.data ?? []).map(row => row.entry_key), limits: limits.data?.settings ?? {}, outcomes: (outcomes.data ?? []) as LiveOutcome[],
  } };
}

const testOrigin = 'https://slophgtrynlfesjonbzf.supabase.co';
type DemoPlace = 0 | 1 | 2 | 3;
type DemoMode = 'changes' | 'build' | 'jump';
const nextDemoPlace = [1, 2, 3, 3] as const;
const demoSteps = ['1.er', '2.º', '3.er'] as const;
const demoTimes = [65, 54, 58, 61] as const;
function demoData(place: DemoPlace): ObsData {
  const pairs = [
    ['Luna Demo', 'Estrella', '3MY'],
    ['Bruno Demo', 'Cometa', '3MY'],
    ['Alma Demo', 'Nube', '3MY'],
    ['Vera Demo', 'Relámpago', '3MY'],
    ['Noa Demo', 'Mora', '3MN'],
    ['Mateo Demo', 'Faro', '3MN'],
    ['Luz Demo', 'Ámbar', '3MN'],
  ];
  const scores = [56, 60, 63, demoTimes[place], 57, 61, 64];
  return {
    entry: { name: '1,00 m · TD' }, versionId: 'demo',
    entries: pairs.map(([rider, horse, category], i) => ({ rider, horse, category, position: i + 1 })),
    marks: scores.map((time_seconds, i) => ({
      position: i + 1, time_seconds, obstacle_faults: 0, phase2_faults: null, phase2_seconds: null,
    })),
    manual: [], noShows: [], manualNoShows: [], qualifiers: [], outcomes: [], limits: {},
  };
}

function progressiveDemoData(completed: DemoPlace): ObsData {
  const demo = demoData(0);
  return {
    ...demo,
    entries: demo.entries.slice(0, 6).map(pair => ({ ...pair, category: '3MY' })),
    marks: [50, 51, 52, 56, 59, 62].slice(0, 3 + completed).map((time_seconds, i) => ({
      position: i + 1, time_seconds, obstacle_faults: 0, phase2_faults: null, phase2_seconds: null,
    })),
    outcomes: [1, 2, 3].map(position => ({
      entry_key: `p:${position}`, part: 1, status: 'eliminated', known_faults: null,
    })),
  };
}

function jumpOffDemoData(tandas: number, finished: boolean): ObsData {
  const previewRows = Array.from({ length: 5 * tandas }, (_, i) => ({
    position: i + 1, rider: `Jinete Demo ${i + 1}`, horse: `Caballo Demo ${i + 1}`,
    category: i < 10 ? '3MY' : '3MN',
  }));
  return { ...demoData(0), entry: { name: '1,30 m · 1D · DEMO' },
    entries: previewRows, qualifiers: previewRows.map(row => `p:demo:${row.position}`),
    marks: previewRows.map(({ position }) => ({
      position, obstacle_faults: 0, time_seconds: 61 + (position % 7),
      phase2_faults: finished && position === 1 ? 0 : null,
      phase2_seconds: finished && position === 1 ? 38.74 : null,
    })),
  };
}

const card = 'rounded-xl bg-[#0c2334]/95 p-3.5 shadow-sm';
export function ObsLiveOverlay({ classId, preview = false }: { classId: string | null; preview?: boolean }) {
  const canSimulate = preview && !!classId && import.meta.env.VITE_SUPABASE_URL?.replace(/\/$/, '') === testOrigin;
  const [demoPlace, setDemoPlace] = useState<DemoPlace | null>(() =>
    canSimulate && new URLSearchParams(window.location.search).has('simular') ? 0 : null
  );
  const [demoMode, setDemoMode] = useState<DemoMode>(() => {
    const mode = new URLSearchParams(window.location.search).get('simular');
    return mode === 'desempate' ? 'jump' : mode === 'progresivo' ? 'build' : 'changes';
  });
  const [demoJumpFinished, setDemoJumpFinished] = useState(false);
  const [nextTanda, setNextTanda] = useState(0);
  const [demoReset, setDemoReset] = useState(0);
  const startDemo = (mode: DemoMode) => {
    setDemoMode(mode);
    setDemoPlace(0);
    setDemoJumpFinished(false);
    setNextTanda(0);
    setDemoReset(value => value + 1);
  };
  const isSimulating = canSimulate && demoPlace !== null;
  const [liveView, setView] = useState<View>({ status: 'loading' });
  useEffect(() => {
    setView({ status: 'loading' });
    if (isSimulating || !classId || !isSupabaseConfigured()) return;
    let active = true;
    let next: ReturnType<typeof setTimeout>;
    let controller: AbortController;
    const refresh = async () => {
      controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 8000);
      try {
        const state = await readLive(classId, controller.signal);
        if (active) setView(state);
      } catch {
        if (active) setView({ status: 'error' });
      } finally {
        clearTimeout(timeout);
        if (active) next = setTimeout(refresh, OBS_REFRESH_MS);
      }
    };
    void refresh();
    return () => { active = false; controller?.abort(); clearTimeout(next); };
  }, [classId, isSimulating]);

  const view: View = canSimulate && demoPlace !== null
    ? { status: 'live', data: demoMode === 'jump' ? jumpOffDemoData(demoPlace + 1, demoJumpFinished)
      : demoMode === 'build' ? progressiveDemoData(demoPlace) : demoData(demoPlace) }
    : liveView;
  if (!canSimulate) return <ObsScoreboard view={view} classId={classId} preview={preview} />;

  const button = 'rounded-md bg-[#123e59] px-2.5 py-1.5 text-xs font-bold text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f9bad3]';
  return <div className="mx-auto max-h-dvh max-w-[320px] overflow-y-auto">
    <aside aria-label="Simulador de puestos" className={`mx-2 mt-2 space-y-2 text-white ${card}`}>
      {demoPlace === null ? <div className="flex flex-wrap gap-1">
          <button type="button" className={button} onClick={() => startDemo('changes')}>Simular cambio de TOP 3</button>
          <button type="button" className={button} onClick={() => startDemo('build')}>Completar el TOP 3</button>
          <button type="button" className={button} onClick={() => startDemo('jump')}>Simular desempate</button>
        </div> : <>
          <p className="text-xs font-bold text-[#f9bad3]">Modo simulación · Resultados ficticios</p>
          {demoMode === 'jump' ? <>
            <p className="text-xs" role="status">{demoJumpFinished ? 'Primer resultado del desempate guardado.'
              : `${(demoPlace + 1) * 5} participantes del desempate`}</p>
            <div className="flex flex-wrap gap-1">
              {!demoJumpFinished && demoPlace <= 1 && <button type="button" className={button}
                onClick={() => setDemoPlace(nextDemoPlace[demoPlace])}>Agregar 5 participantes</button>}
              {!demoJumpFinished && demoPlace > 0 && <button type="button" className={button}
                onClick={() => setNextTanda(value => value + 1)}>Siguiente tanda</button>}
              {!demoJumpFinished && <button type="button" className={button}
                onClick={() => setDemoJumpFinished(true)}>Simular primer resultado</button>}
              <button type="button" className={button} onClick={() => startDemo('jump')}>Reiniciar</button>
            </div>
          </> : demoMode === 'build' ? <>
            <p className="text-xs" role="status">{demoPlace === 0
              ? 'Tres binomios eliminados. Todavía no hay puestos.'
              : `Tres eliminados · ${demoPlace} ${demoPlace === 1 ? 'resultado válido' : 'resultados válidos'}`}</p>
            <div className="flex flex-wrap gap-1">
              {demoPlace !== 3 && <button type="button" className={button}
                onClick={() => setDemoPlace(nextDemoPlace[demoPlace])}>Agregar {demoSteps[demoPlace]} resultado</button>}
              <button type="button" className={button} onClick={() => setDemoPlace(0)}>Reiniciar</button>
            </div>
          </> : <>
            <p className="text-xs">Elegí en qué puesto entra Vera Demo.</p>
            <div className="flex flex-wrap gap-1">
              {([1, 2, 3] as const).map(place => <button key={place} type="button" className={`${button} aria-pressed:bg-[#a61e4d]`}
                aria-pressed={demoPlace === place} onClick={() => setDemoPlace(place)}>{place}.º puesto</button>)}
              <button type="button" className={button} onClick={() => setDemoPlace(0)}>Reiniciar</button>
            </div>
          </>}
          <div className="flex flex-wrap gap-1">
            {demoMode !== 'jump' && <button type="button" className={button} onClick={() => startDemo(demoMode === 'build' ? 'changes' : 'build')}>
              {demoMode === 'build' ? 'Simular cambio de TOP 3' : 'Completar el TOP 3'}
            </button>}
            <button type="button" className={button} onClick={() => setDemoPlace(null)}>Volver al vivo</button>
          </div>
        </>}
    </aside>
    <ObsScoreboard key={isSimulating ? `${demoMode}:${demoReset}` : 'live'} view={view} classId={classId} preview={preview} nextTanda={isSimulating ? nextTanda : 0} />
  </div>;
}

const obsFrame = 'mx-auto w-full max-w-[320px] space-y-1.5 px-2 py-2 text-white';
const obsSurface = 'rounded-lg bg-[#0c2334]/95';
const obsRow = 'grid min-h-11 items-center gap-1.5 px-2 py-1.5';
const obsPill = 'rounded bg-white/10 py-0.5 text-center text-sm font-black text-[#f9bad3]';
const obsCategoryColor = 'bg-[#a61e4d] text-xs font-extrabold';

function ObsHeader({ title, total }: { title: string; total?: number }) {
  const brand = <span className="text-[11px] font-bold text-[#f9bad3]">EquiDate · Resultados en vivo</span>;
  return <header className="rounded-lg bg-[#123e59]/95 px-3 py-2">
    <div className="flex items-center justify-between gap-2">
      <h1 className="min-w-0 break-words text-xl leading-none font-extrabold tracking-tight">{title}</h1>
      {total == null ? brand : <span className={`${obsPill} shrink-0 px-2 tabular-nums`}
        aria-label={`Total de participantes: ${total}`}>{total}</span>}
    </div>
    {total != null && <div className="mt-1 leading-none">{brand}</div>}
  </header>;
}

function ObsPairNames({ rider, horse }: { rider: string; horse: string }) {
  return <div className="min-w-0 leading-tight">
    <p className="line-clamp-2 break-words text-xs font-extrabold" title={rider}>{rider}</p>
    <p className="truncate text-[11px] text-[#d6e3eb]" title={horse}>{horse}</p>
  </div>;
}

function ObsScoreboard({ view, classId, preview, nextTanda = 0 }: { view: View; classId: string | null; preview: boolean; nextTanda?: number }) {

  if (view.status !== 'live') {
    // The OBS source must not cover the picture with stale results or technical errors.
    return preview ? <p role="status" className={`m-2 max-w-[320px] text-sm text-white ${card}`}>
      {!classId ? 'Enlace de prueba inválido.' : !isSupabaseConfigured() || view.status === 'error'
        ? 'No pudimos consultar el marcador.' : view.status === 'loading'
          ? 'Consultando el vivo…' : 'Marcador oculto: no se están compartiendo resultados provisorios.'}
    </p> : null;
  }

  const categories = obsDisplay(view.data);
  if (liveParts(view.data.entry).jumpOff) return <ObsJumpOffScene key={classId} categories={categories}
    participants={categories.length ? [] : obsJumpOffParticipants(view.data)} nextTanda={nextTanda} />;
  return categories.length ? <ObsTopThree categories={categories} /> : null;
}

function ObsTopThree({ categories }: { categories: ReturnType<typeof obsDisplay> }) {
  return <main aria-label="TOP 3 de EquiDate" className={obsFrame}>
    <ObsHeader title="TOP 3" />
    {categories.map(category => <ObsCategory key={category.label} {...category} />)}
  </main>;
}

function ObsJumpOffScene({ categories, participants, nextTanda }: {
  categories: ReturnType<typeof obsDisplay>;
  participants: ReturnType<typeof obsJumpOffParticipants>;
  nextTanda: number;
}) {
  const hasRankings = categories.length > 0;
  const [showRankings, setShowRankings] = useState(hasRankings);
  const wrapper = useRef<HTMLDivElement>(null);
  const lastRoster = useRef(participants);
  const playEntrance = useRef(false);

  useLayoutEffect(() => {
    if (!hasRankings) lastRoster.current = participants;
  }, [hasRankings, participants]);

  useLayoutEffect(() => {
    if (!hasRankings) {
      if (showRankings) setShowRankings(false);
      return;
    }
    if (showRankings) return;
    const scene = wrapper.current?.querySelector('main');
    if (!scene?.animate || !lastRoster.current.length || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setShowRankings(true);
      return;
    }
    const exit = scene.animate(
      [{ opacity: 1, transform: 'translateY(0)' }, { opacity: 0, transform: 'translateY(-8px)' }],
      { duration: 420, easing: 'ease-in-out', fill: 'forwards' },
    );
    exit.onfinish = () => {
      playEntrance.current = true;
      setShowRankings(true);
    };
    return () => { exit.onfinish = null; exit.cancel(); };
  }, [hasRankings, showRankings]);

  useLayoutEffect(() => {
    if (!showRankings || !playEntrance.current) return;
    playEntrance.current = false;
    const scene = wrapper.current?.querySelector('main');
    const ease = { easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'backwards' as const };
    const header = scene?.querySelector('header')?.animate(
      [{ opacity: 0, transform: 'translateX(24px)' }, { opacity: 1, transform: 'translateX(0)' }],
      { ...ease, duration: 500 },
    );
    const tables = Array.from(scene?.querySelectorAll('section') ?? []).map(table => table.animate(
      [{ opacity: 0, transform: 'translateY(10px)' }, { opacity: 1, transform: 'translateY(0)' }],
      { ...ease, duration: 450, delay: 200 },
    ));
    return () => { header?.cancel(); tables.forEach(table => table.cancel()); };
  }, [showRankings]);

  return <div className="overflow-hidden" ref={wrapper}>
    {hasRankings && showRankings ? <ObsTopThree categories={categories} />
      : <ObsJumpOffRoster participants={hasRankings ? lastRoster.current : participants} nextTanda={nextTanda}
          paused={hasRankings} />}
  </div>;
}

function ObsJumpOffRoster({ participants, nextTanda, paused }: {
  participants: ReturnType<typeof obsJumpOffParticipants>; nextTanda: number; paused: boolean;
}) {
  const pageCount = Math.ceil(participants.length / OBS_JUMP_OFF_PAGE_SIZE);
  const [page, setPage] = useState(0);
  const current = Math.max(0, Math.min(page, pageCount - 1));
  const list = useRef<HTMLUListElement>(null);
  const animation = useRef<Animation | null>(null);
  const enterPending = useRef(false);
  const seenTanda = useRef(nextTanda);

  const advance = useCallback(() => {
    if (paused || pageCount < 2 || animation.current?.playState === 'running' || animation.current?.pending) return;
    const showNext = () => setPage(previous => (Math.min(previous, pageCount - 1) + 1) % pageCount);
    if (!list.current?.animate || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      showNext();
      return;
    }
    const exit = list.current.animate(
      [{ opacity: 1, transform: 'translateX(0)' }, { opacity: 0, transform: 'translateX(-36px)' }],
      { duration: 330, easing: 'cubic-bezier(0.4, 0, 0.8, 0.4)', fill: 'forwards' },
    );
    animation.current = exit;
    exit.onfinish = () => {
      enterPending.current = true;
      showNext();
    };
  }, [pageCount, paused]);

  useLayoutEffect(() => () => {
    animation.current?.cancel();
    animation.current = null;
    enterPending.current = false;
  }, [pageCount, paused]);

  useLayoutEffect(() => {
    if (!enterPending.current || !list.current) return;
    enterPending.current = false;
    animation.current?.cancel();
    animation.current = list.current.animate(
      [{ opacity: 0, transform: 'translateX(36px)' }, { opacity: 1, transform: 'translateX(0)' }],
      { duration: 390, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' },
    );
  }, [current]);

  useEffect(() => {
    if (seenTanda.current === nextTanda) return;
    seenTanda.current = nextTanda;
    advance();
  }, [advance, nextTanda]);
  useEffect(() => {
    if (paused || pageCount < 2) return;
    const timer = setInterval(advance, OBS_JUMP_OFF_PAGE_MS);
    return () => clearInterval(timer);
  }, [advance, nextTanda, pageCount, paused]);

  if (!pageCount) return null;
  const start = current * OBS_JUMP_OFF_PAGE_SIZE;
  return <main aria-label="Participantes del desempate" className={obsFrame}>
    <ObsHeader title="Participantes del desempate" total={participants.length} />
    <div className="overflow-hidden rounded-lg">
      <ul ref={list} className={`divide-y divide-white/15 ${obsSurface}`}>
        {participants.slice(start, start + OBS_JUMP_OFF_PAGE_SIZE).map(row => <li key={row.key}
          className={`${obsRow} grid-cols-[minmax(0,1fr)_auto]`}>
          <ObsPairNames rider={row.rider} horse={row.horse} />
          {row.category && <span className={`${obsCategoryColor} max-w-28 rounded px-1.5 py-0.5 text-right leading-tight break-words`}>{row.category}</span>}
        </li>)}
      </ul>
    </div>
  </main>;
}

function ObsCategory({ label, leaders }: ReturnType<typeof obsDisplay>[number]) {
  const list = useRef<HTMLOListElement>(null);
  const previous = useRef<Map<string, { top: number; rank: number; result: string; node: HTMLLIElement }> | null>(null);

  useLayoutEffect(() => {
    const rows = Array.from(list.current?.querySelectorAll<HTMLLIElement>('li[data-row-key]') ?? []);
    const prior = previous.current;
    const current = new Map(rows.map((node, i) => [
      leaders[i].key,
      { top: node.offsetTop, rank: leaders[i].rank, result: JSON.stringify(leaders[i]), node },
    ]));
    previous.current = current;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    if (!prior) return;

    const formerLeaders = [...prior].filter(([, row]) => row.rank === 1);
    const newLeaders = leaders.filter(row => row.rank === 1);
    const oldLeader = formerLeaders[0]?.[0];
    const newLeader = newLeaders[0]?.key;
    const stagedLeader = formerLeaders.length === 1 && newLeaders.length === 1
      && oldLeader !== newLeader && oldLeader && current.get(oldLeader)?.rank === 2
      ? newLeader : undefined;

    const formerThirds = [...prior].filter(([, row]) => row.rank === 3);
    const newThirds = leaders.filter(row => row.rank === 3);
    const formerThird = formerThirds[0];
    const newThird = newThirds[0];
    const stagedThird = !stagedLeader && formerThirds.length === 1 && newThirds.length === 1
      && formerThird && newThird && !current.has(formerThird[0]) && !prior.has(newThird.key)
      ? newThird.key : undefined;

    let clearExit: (() => void) | undefined;
    if (stagedThird && list.current && formerThird) {
      // Keep the displaced third visible only long enough to slide it out.
      const old = formerThird[1];
      const departing = old.node.cloneNode(true) as HTMLLIElement;
      departing.removeAttribute('data-row-key');
      departing.setAttribute('aria-hidden', 'true');
      Object.assign(departing.style, { position: 'absolute', insetInline: '0', top: `${old.top}px`, pointerEvents: 'none' });
      list.current.append(departing);
      const exit = departing.animate(
        [{ opacity: 1, transform: 'translateX(0)' }, { opacity: 0, transform: 'translateX(-16px)' }],
        { duration: 380, easing: 'ease-in-out', fill: 'forwards' },
      );
      exit.onfinish = () => departing.remove();
      clearExit = () => { exit.cancel(); departing.remove(); };
    }

    rows.forEach((node, i) => {
      const key = leaders[i].key;
      const old = prior.get(key);
      const next = current.get(key);
      if (!next) return;
      const delta = old ? old.top - next.top : 0;
      const ease = { duration: 320, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' };
      if (key === stagedLeader || key === stagedThird) {
        // Leave room for the displaced results before revealing the new row.
        node.animate(
          [{ opacity: 0, transform: 'translateX(16px)' }, { opacity: 1, transform: 'translateX(0)' }],
          { ...ease, delay: 480, duration: 360, fill: 'backwards' },
        );
      } else if (!old) {
        node.animate([{ opacity: 0, transform: 'translateX(10px)' }, { opacity: 1, transform: 'translateX(0)' }], ease);
      } else if (delta) {
        const descending = stagedLeader && next.rank > old.rank;
        node.animate(
          [{ transform: `translateY(${delta}px)` }, { transform: 'translateY(0)' }],
          descending ? { ...ease, duration: 450 } : ease,
        );
      } else if (old.result !== next.result) {
        node.animate([{ backgroundColor: 'rgba(249, 186, 211, 0.18)' }, { backgroundColor: 'transparent' }], ease);
      }
    });
    return clearExit;
  }, [leaders]);

  return <section className={`overflow-hidden ${obsSurface}`}>
      <h2 className={`${obsCategoryColor} px-2.5 py-1 break-words`}>{label}</h2>
      <ol ref={list} className="relative divide-y divide-white/15">
        {leaders.map(row => <li key={row.key} data-row-key={row.key} className={`${obsRow} grid-cols-[24px_minmax(0,1fr)_auto]`}>
          <span className={obsPill}>{row.rank}º</span>
          <ObsPairNames rider={row.rider} horse={row.horse} />
          <div className="text-right leading-tight tabular-nums">
            <p className="whitespace-nowrap text-[11px] font-bold">{row.faults} F · {row.seconds.toFixed(2).replace('.', ',')} s</p>
            {row.stage && <p className="text-[9px] text-[#d6e3eb]">{row.stage}</p>}
          </div>
        </li>)}
      </ol>
    </section>;
}
