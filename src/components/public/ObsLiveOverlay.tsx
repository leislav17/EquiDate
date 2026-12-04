import { useEffect, useState } from 'react';
import { isSupabaseConfigured, supabase } from '../../lib/supabase';
import { OBS_REFRESH_MS, obsDisplay, type ObsData } from '../../utils/obsLive';

type View = { status: 'loading' | 'hidden' | 'error' } | { status: 'live'; data: ObsData };

async function readLive(classId: string, signal: AbortSignal): Promise<View> {
  const [entry, snapshot, official, officialPdf] = await Promise.all([
    supabase.from('competition_classes').select('number,name,description,catalog,live_format').eq('id', classId).abortSignal(signal).maybeSingle(),
    supabase.from('live_start_snapshots').select('version_id,entries').eq('class_id', classId).abortSignal(signal).maybeSingle(),
    supabase.from('result_lists').select('version_id').eq('class_id', classId).abortSignal(signal).maybeSingle(),
    supabase.from('documents').select('id').eq('class_id', classId).eq('type', 'RESULT').limit(1).abortSignal(signal),
  ]);
  if (entry.error || snapshot.error || official.error || officialPdf.error) return { status: 'error' };
  if (!entry.data || !snapshot.data || official.data || officialPdf.data?.length) return { status: 'hidden' };

  const versionId = snapshot.data.version_id;
  const [marks, tracking, manual, manualTracking, qualifiers, limits] = await Promise.all([
    versionId ? supabase.from('provisional_live_results').select('position,obstacle_faults,time_seconds,phase2_faults,phase2_seconds,updated_at').eq('class_id', classId).eq('start_version_id', versionId).abortSignal(signal) : { data: [], error: null },
    versionId ? supabase.from('live_tracking').select('current_position,no_shows').eq('class_id', classId).eq('start_version_id', versionId).abortSignal(signal).maybeSingle() : { data: null, error: null },
    supabase.from('manual_live_entries').select('id,rider,horse,category,obstacle_faults,time_seconds,phase2_faults,phase2_seconds,updated_at').eq('class_id', classId).abortSignal(signal),
    supabase.from('manual_live_tracking').select('current_manual_id,no_shows').eq('class_id', classId).abortSignal(signal).maybeSingle(),
    supabase.from('live_second_round_qualifiers').select('entry_key').eq('class_id', classId).abortSignal(signal),
    supabase.from('live_time_limits').select('settings').eq('class_id', classId).abortSignal(signal).maybeSingle(),
  ]);
  if ([marks, tracking, manual, manualTracking, qualifiers, limits].some(row => row.error)) return { status: 'error' };
  return { status: 'live', data: {
    entry: { ...entry.data, liveFormat: entry.data.live_format },
    entries: snapshot.data.entries, versionId, marks: marks.data ?? [], manual: manual.data ?? [],
    currentPosition: tracking.data?.current_position ?? null, currentManualId: manualTracking.data?.current_manual_id ?? null,
    noShows: tracking.data?.no_shows ?? [], manualNoShows: manualTracking.data?.no_shows ?? [],
    qualifiers: (qualifiers.data ?? []).map(row => row.entry_key), limits: limits.data?.settings ?? {},
  } };
}

const card = 'rounded-xl bg-[#0c2334]/95 p-3.5 shadow-sm';
const label = 'text-xs font-extrabold uppercase tracking-[.13em] text-[#f9bad3]';
function Pair({ rider, horse }: { rider: string; horse: string }) {
  return <div className="mt-1.5"><p className="line-clamp-2 text-[19px] leading-tight font-extrabold break-words">{rider}</p><p className="line-clamp-2 text-sm leading-tight text-[#d6e3eb] break-words">{horse}</p></div>;
}

export function ObsLiveOverlay({ classId, preview = false }: { classId: string | null; preview?: boolean }) {
  const [view, setView] = useState<View>({ status: 'loading' });
  useEffect(() => {
    if (!classId || !isSupabaseConfigured()) return;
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
  }, [classId]);

  if (view.status !== 'live') {
    // The OBS source must not cover the picture with stale results or technical errors.
    return preview ? <p role="status" className={`m-2 max-w-[320px] text-sm text-white ${card}`}>
      {!classId ? 'Enlace de prueba inválido.' : !isSupabaseConfigured() || view.status === 'error'
        ? 'No pudimos consultar el marcador.' : view.status === 'loading'
          ? 'Consultando el vivo…' : 'Marcador oculto: no se están compartiendo resultados provisorios.'}
    </p> : null;
  }

  const { current, result } = obsDisplay(view.data);
  return <main aria-label="Marcador de EquiDate" className="mx-auto w-full max-w-[320px] space-y-2 px-2 py-2 text-white">
    <header className="rounded-xl bg-[#123e59]/95 px-3.5 py-3">
      <div className="flex items-center justify-between gap-2 text-xs font-extrabold uppercase tracking-wider">
        <span>EquiDate</span><span className="text-[#f9bad3]">● En vivo</span>
      </div>
      <h1 className="mt-1 line-clamp-2 text-base leading-tight font-extrabold break-words">Prueba {view.data.entry.number} · {view.data.entry.name}</h1>
      <p className="mt-1 text-xs text-[#d6e3eb]">Resultados provisorios</p>
    </header>
    <section className={card}>
      <h2 className={label}>En pista</h2>
      {current ? <Pair {...current} /> : <p className="mt-1.5 text-sm text-[#d6e3eb]">Sin binomio en pista</p>}
    </section>
    <section className={card}>
      <h2 className={label}>Último resultado</h2>
      {result ? <>
        <Pair {...result} />
        <dl className="mt-2 space-y-1.5">
          {result.marks.map(mark => <div key={mark.label} className="flex items-center justify-between gap-2 rounded-md bg-white/10 px-2 py-1.5 text-xs tabular-nums">
            <dt className="font-bold">{mark.label}</dt>
            <dd className="whitespace-nowrap">{mark.faults} faltas · {Number(mark.seconds).toFixed(2).replace('.', ',')} s</dd>
          </div>)}
        </dl>
      </> : <p className="mt-1.5 text-sm text-[#d6e3eb]">Sin resultados cargados</p>}
    </section>
  </main>;
}
