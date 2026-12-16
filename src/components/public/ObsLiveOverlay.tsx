import { useCompetitionLabels } from '../CompetitionLabels';
import { liveViewReader } from '../../lib/liveViewRevision';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { isSupabaseConfigured, supabase } from '../../lib/supabase';
import type { LiveOutcome } from '../../utils/liveStandings';
import { ObsHeader, ObsInlinePairNames, ObsPairNames, obsCategoryColor, obsFrame, obsFrameWidth, obsPill, obsRow, obsSurface } from './ObsPresentation';
import { useObsRotation } from './useObsRotation';
import { readQualificationLimits } from '../../utils/liveQualificationLimits';
import { liveParts } from '../../utils/livePhases';
import { OBS_JUMP_OFF_PAGE_MS, OBS_JUMP_OFF_PAGE_SIZE, OBS_REFRESH_MS, obsClassificationPages, obsDisplay, obsSecondRoundPages, obsSecondRoundParticipants, obsShowsClassification, type ObsData } from '../../utils/obsLive';

type View = { status: 'loading' | 'hidden' | 'error' } | { status: 'live'; data: ObsData };

export async function readLive(classId: string, signal: AbortSignal, finishedOnly = false): Promise<View> {
  const [entry, snapshot, official, officialPdf] = await Promise.all([
    supabase.from('competition_classes').select('name,description,catalog,live_format').eq('id', classId).abortSignal(signal).maybeSingle(),
    supabase.from('live_start_snapshots').select('version_id,entries,finished_at').eq('class_id', classId).abortSignal(signal).maybeSingle(),
    supabase.from('result_lists').select('version_id').eq('class_id', classId).abortSignal(signal).maybeSingle(),
    supabase.from('documents').select('id').eq('class_id', classId).eq('type', 'RESULT').limit(1).abortSignal(signal),
  ]);
  if (entry.error || snapshot.error || official.error || officialPdf.error) return { status: 'error' };
  if (!entry.data || !snapshot.data || (finishedOnly && !snapshot.data.finished_at) || official.data || officialPdf.data?.length) return { status: 'hidden' };

  const versionId = snapshot.data.version_id;
  const obsEntry = { ...entry.data, liveFormat: entry.data.live_format };
  const { jumpOff, qualifiedSecond } = liveParts(obsEntry);
  const [marks, tracking, manual, manualTracking, qualifiers, limits, outcomes, order, secondOrder, qualificationLimits] = await Promise.all([
    versionId ? supabase.from('provisional_live_results').select('position,obstacle_faults,time_seconds,phase2_faults,phase2_seconds').eq('class_id', classId).eq('start_version_id', versionId).abortSignal(signal) : { data: [], error: null },
    versionId ? supabase.from('live_tracking').select('no_shows,live_order').eq('class_id', classId).eq('start_version_id', versionId).abortSignal(signal).maybeSingle() : { data: null, error: null },
    supabase.from('manual_live_entries').select('id,rider,horse,category,club,obstacle_faults,time_seconds,phase2_faults,phase2_seconds').eq('class_id', classId).order('created_at').abortSignal(signal),
    supabase.from('manual_live_tracking').select('no_shows').eq('class_id', classId).abortSignal(signal).maybeSingle(),
    supabase.from('live_second_round_qualifiers').select('entry_key').eq('class_id', classId).abortSignal(signal),
    supabase.from('live_time_limits').select('settings').eq('class_id', classId).abortSignal(signal).maybeSingle(),
    supabase.from('live_result_outcomes').select('entry_key,part,status,known_faults,recorded_order').eq('class_id', classId).abortSignal(signal),
    jumpOff ? versionId
      ? supabase.from('live_combined_order').select('entries').eq('class_id', classId).eq('start_version_id', versionId).abortSignal(signal).maybeSingle()
      : supabase.from('live_manual_only_order').select('entries').eq('class_id', classId).abortSignal(signal).maybeSingle()
      : { data: null, error: null },
    qualifiedSecond && !jumpOff
      ? supabase.from('live_double_round_order').select('entries').eq('class_id', classId).abortSignal(signal).maybeSingle()
      : { data: null, error: null },
    snapshot.data.finished_at
      ? supabase.from('live_qualification_limits').select('limits').eq('class_id', classId).abortSignal(signal).maybeSingle()
      : { data: null, error: null },
  ]);
  if ([marks, tracking, manual, manualTracking, qualifiers, limits, outcomes, order, secondOrder, qualificationLimits].some(row => row.error)) return { status: 'error' };
  return { status: 'live', data: {
    entry: obsEntry,
    entries: snapshot.data.entries, finishedAt: snapshot.data.finished_at,
    qualificationLimits: readQualificationLimits(qualificationLimits.data?.limits), versionId, marks: marks.data ?? [], manual: manual.data ?? [],
    liveOrder: tracking.data?.live_order, combinedOrder: order.data?.entries, doubleRoundOrder: secondOrder.data?.entries,
    noShows: tracking.data?.no_shows ?? [], manualNoShows: manualTracking.data?.no_shows ?? [],
    qualifiers: (qualifiers.data ?? []).map(row => row.entry_key), limits: limits.data?.settings ?? {}, outcomes: (outcomes.data ?? []) as LiveOutcome[],
  } };
}

const testOrigin = 'https://slophgtrynlfesjonbzf.supabase.co';
type DemoPlace = 0 | 1 | 2 | 3;
type DemoMode = 'changes' | 'build' | 'jump' | 'final';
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

const jumpOffDemoCount=(step:DemoPlace)=>OBS_JUMP_OFF_PAGE_SIZE+step*5;
function jumpOffDemoData(step: DemoPlace, finished: boolean): ObsData {
  const previewRows = Array.from({ length: jumpOffDemoCount(step) }, (_, i) => ({
    position: i + 1, rider: i===2?'Martina del Valle Rodríguez de los Santos':`Jinete Demo ${i + 1}`,
    horse: i===2?'Solaguayre Amanecer de la Escondida':`Caballo Demo ${i + 1}`,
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

function classificationDemoData(finished: boolean): ObsData {
  const demo = demoData(0);
  const entries = Array.from({length: 11}, (_, i) => ({
    position: i + 1, rider: i===2?'Martina del Valle Rodríguez de los Santos':`Jinete Demo ${i + 1}`,
    horse: i===2?'Solaguayre Amanecer de la Escondida':`Caballo Demo ${i + 1}`, category: i < 8 ? '3MY' : '3MN',
  }));
  return {...demo, entries,
    marks: entries.map(({position}) => ({
      position, obstacle_faults: 0, time_seconds: position === 7 ? 56 : 50 + position,
      phase2_faults: null, phase2_seconds: null,
    })),
    finishedAt: finished ? '2026-01-01T00:00:00Z' : null,
    qualificationLimits: {terceramayor: 6, terceramenor: 2},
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
    return mode === 'desempate' ? 'jump' : mode === 'progresivo' ? 'build' : mode === 'clasificacion' ? 'final' : 'changes';
  });
  const [demoFinalFinished, setDemoFinalFinished] = useState(false);
  const [demoJumpFinished, setDemoJumpFinished] = useState(false);
  const [nextTanda, setNextTanda] = useState(0);
  const [demoReset, setDemoReset] = useState(0);
  const startDemo = (mode: DemoMode) => {
    setDemoMode(mode);
    setDemoPlace(0);
    setDemoJumpFinished(false);
    setDemoFinalFinished(false);
    setNextTanda(0);
    setDemoReset(value => value + 1);
  };
  const isSimulating = canSimulate && demoPlace !== null;
  const [liveView, setView] = useState<View>({ status: 'loading' });
  useEffect(() => {
    setView({ status: 'loading' });
    if (isSimulating || !classId || !isSupabaseConfigured()) return;
    let active = true;
    const readChanged = liveViewReader<View>(classId, value => value.status !== 'error');
    let next: ReturnType<typeof setTimeout>;
    let controller: AbortController;
    const refresh = async () => {
      controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 8000);
      try {
        const state = await readChanged(controller.signal, () => readLive(classId, controller.signal));
        if (active && state) setView(state);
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
    ? { status: 'live', data: demoMode === 'jump' ? jumpOffDemoData(demoPlace, demoJumpFinished)
      : demoMode === 'build' ? progressiveDemoData(demoPlace)
      : demoMode === 'final' ? classificationDemoData(demoFinalFinished) : demoData(demoPlace) }
    : liveView;
  if (!canSimulate) return <ObsScoreboard view={view} classId={classId} preview={preview} />;

  const button = 'rounded-md bg-[#123e59] px-2.5 py-1.5 text-xs font-bold text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f9bad3]';
  return <div className={`mx-auto max-h-dvh overflow-y-auto ${obsFrameWidth}`}>
    <aside aria-label="Simulador de puestos" className={`mx-2 mt-2 space-y-2 text-white ${card}`}>
      {demoPlace === null ? <div className="flex flex-wrap gap-1">
          <button type="button" className={button} onClick={() => startDemo('changes')}>Simular cambio de TOP 3</button>
          <button type="button" className={button} onClick={() => startDemo('build')}>Completar el TOP 3</button>
          <button type="button" className={button} onClick={() => startDemo('jump')}>Simular desempate</button>
          <button type="button" className={button} onClick={() => startDemo('final')}>Simular clasificación</button>
        </div> : <>
          <p className="text-xs font-bold text-[#f9bad3]">Modo simulación · Resultados ficticios</p>
          {demoMode === 'jump' ? <>
            <p className="text-xs" role="status">{demoJumpFinished ? 'Primer resultado del desempate guardado.'
              : `${jumpOffDemoCount(demoPlace)} participantes del desempate`}</p>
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
          </> : demoMode === 'final' ? <>
            <p className="text-xs" role="status">{demoFinalFinished ? 'Prueba terminada · Clasificación' : 'Prueba en curso · TOP 3'}</p>
            <button type="button" className={button} onClick={() => setDemoFinalFinished(value => !value)}>
              {demoFinalFinished ? 'Volver al TOP 3' : 'Simular prueba terminada'}
            </button>
            {demoFinalFinished && <button type="button" className={button} onClick={() => setNextTanda(value => value + 1)}>Siguiente tanda</button>}
          </> : <>
            <p className="text-xs">Elegí en qué puesto entra Vera Demo.</p>
            <div className="flex flex-wrap gap-1">
              {([1, 2, 3] as const).map(place => <button key={place} type="button" className={`${button} aria-pressed:bg-[#a61e4d]`}
                aria-pressed={demoPlace === place} onClick={() => setDemoPlace(place)}>{place}.º puesto</button>)}
              <button type="button" className={button} onClick={() => setDemoPlace(0)}>Reiniciar</button>
            </div>
          </>}
          <div className="flex flex-wrap gap-1">
            {demoMode !== 'jump' && demoMode !== 'final' && <button type="button" className={button} onClick={() => startDemo(demoMode === 'build' ? 'changes' : 'build')}>
              {demoMode === 'build' ? 'Simular cambio de TOP 3' : 'Completar el TOP 3'}
            </button>}
            <button type="button" className={button} onClick={() => setDemoPlace(null)}>Volver al vivo</button>
          </div>
        </>}
    </aside>
    <ObsScoreboard key={isSimulating ? `${demoMode}:${demoReset}` : 'live'} view={view} classId={classId} preview={preview} nextTanda={isSimulating ? nextTanda : 0} />
  </div>;
}

function ObsScoreboard({ view, classId, preview, nextTanda = 0 }: { view: View; classId: string | null; preview: boolean; nextTanda?: number }) {

  if (view.status !== 'live') {
    // The OBS source must not cover the picture with stale results or technical errors.
    return preview ? <p role="status" className={`mx-auto mt-2 ${obsFrameWidth} text-sm text-white ${card}`}>
      {!classId ? 'Enlace de prueba inválido.' : !isSupabaseConfigured() || view.status === 'error'
        ? 'No pudimos consultar el marcador.' : view.status === 'loading'
          ? 'Consultando el vivo…' : 'Marcador oculto: no se están compartiendo resultados provisorios.'}
    </p> : null;
  }

  if (obsShowsClassification(view.data)) {
    const pages = obsClassificationPages(view.data);
    return pages.length ? <ObsClassification key={classId} pages={pages} nextTanda={nextTanda} /> : preview
      ? <p role="status" className={`mx-auto mt-2 ${obsFrameWidth} text-sm text-white ${card}`}>Todavía no hay puestos premiados para mostrar.</p>
      : null;
  }
  const categories = obsDisplay(view.data);
  const { jumpOff, qualifiedSecond } = liveParts(view.data.entry);
  if (qualifiedSecond) return <ObsSecondRoundScene key={classId} categories={categories}
    participants={categories.length ? [] : obsSecondRoundParticipants(view.data)} nextTanda={nextTanda} jumpOff={jumpOff}
    title={jumpOff ? 'Participantes del desempate' : 'Participantes del segundo recorrido'} />;
  return categories.length ? <ObsTopThree categories={categories} /> : null;
}

function ObsResultsCta() {
  return <aside data-obs-cta className={`${obsSurface} px-3 py-2 text-center text-[13px] leading-[14px] text-[#d6e3eb]`}>
      Ingresá a <strong className="font-extrabold text-[#f9bad3]">www.equidate.com.ar</strong>
      <br />para ver los resultados completos de la prueba.
    </aside>;
}

function ObsTopThree({ categories }: { categories: ReturnType<typeof obsDisplay> }) {
  return <main aria-label="TOP 3 de EquiDate" className={obsFrame}>
    <ObsResultsCta />
    <ObsHeader title="TOP 3" />
    {categories.map(category => <ObsCategory key={category.label} {...category} />)}
  </main>;
}

function ObsClassification({ pages, nextTanda }: { pages: ReturnType<typeof obsClassificationPages>; nextTanda: number }) {
  const { list, current } = useObsRotation<HTMLDivElement>(pages.length, nextTanda, false, OBS_JUMP_OFF_PAGE_MS);
  const page = pages[current];
  return <main aria-label="Clasificación de EquiDate" className={obsFrame}>
    <ObsResultsCta />
    <ObsHeader title="Clasificación" />
    <div className="overflow-hidden" ref={list}>
      <ObsCategory key={current + ':' + page.label} {...page} />
    </div>
  </main>;
}

function ObsSecondRoundScene({ categories, participants, nextTanda, title, jumpOff }: {
  categories: ReturnType<typeof obsDisplay>;
  participants: ReturnType<typeof obsSecondRoundParticipants>;
  nextTanda: number;
  title: string;
  jumpOff: boolean;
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
      : <ObsSecondRoundRoster participants={hasRankings ? lastRoster.current : participants} nextTanda={nextTanda}
          paused={hasRankings} title={title} jumpOff={jumpOff} />}
  </div>;
}

function ObsSecondRoundRoster({ participants, nextTanda, paused, title, jumpOff }: {
  participants: ReturnType<typeof obsSecondRoundParticipants>; nextTanda: number; paused: boolean; title: string; jumpOff: boolean;
}) {
  const labels=useCompetitionLabels();
  const pages=obsSecondRoundPages(participants,jumpOff);
  const pageCount=pages.length;
  const { list, current } = useObsRotation<HTMLDivElement>(pageCount, nextTanda, paused, OBS_JUMP_OFF_PAGE_MS);
  if (!pageCount) return null;
  // Contiguous sections retain the exact entry order even if categories alternate.
  const groups: { category: string; rows: typeof participants }[] = [];
  for (const row of (pages[current]??[])) {
    const category = labels.category(row.category).name.toLocaleUpperCase('es-AR');
    const last = groups.at(-1);
    if (last?.category === category) last.rows.push(row);
    else groups.push({ category, rows: [row] });
  }
  return <main aria-label={title} className={obsFrame}>
    <ObsResultsCta />
    <ObsHeader title={title} total={participants.length} dark />
    <div className="overflow-hidden rounded-lg">
      <div ref={list} className="space-y-1.5">
        {groups.map(({ category, rows }) => <section key={rows[0].key} className={`overflow-hidden ${obsSurface}`}>
          {category && <h2 className={`${obsCategoryColor} px-2.5 ${jumpOff?'py-0.5':'py-1'} break-words`}>{category}</h2>}
          <ul className="divide-y divide-white/15">
            {rows.map(row => <li key={row.key} className={jumpOff?'grid min-h-6 items-center px-2.5 py-0.5':obsRow}>
              {jumpOff?<ObsInlinePairNames rider={row.rider} horse={row.horse}/>:<ObsPairNames rider={row.rider} horse={row.horse}/>}
            </li>)}
          </ul>
        </section>)}
      </div>
    </div>
  </main>;
}

function ObsCategory({ label, leaders }: ReturnType<typeof obsDisplay>[number]) {
  const labels=useCompetitionLabels();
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
      <h2 className={`${obsCategoryColor} px-2.5 py-1 break-words`}>{labels.category(label).name.toLocaleUpperCase('es-AR')}</h2>
      <ol ref={list} className="relative divide-y divide-white/15">
        {leaders.map(row => <li key={row.key} data-row-key={row.key} className={`${obsRow} grid-cols-[24px_minmax(0,1fr)_auto]`}>
          <span className={obsPill}>{row.rank}º</span>
          <ObsPairNames rider={row.rider} horse={row.horse} />
          <div className="text-right leading-tight tabular-nums">
            <p className="whitespace-nowrap text-[11px] font-bold">{!row.timeOnly && <>{row.faults} F · </>}{row.seconds.toFixed(2).replace('.', ',')} s</p>
            {row.stage && <p className="text-[9px] text-[#d6e3eb]">{row.stage}</p>}
          </div>
        </li>)}
      </ol>
    </section>;
}
