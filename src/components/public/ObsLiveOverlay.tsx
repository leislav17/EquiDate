import { useEffect, useState } from 'react';
import { isSupabaseConfigured, supabase } from '../../lib/supabase';
import type { LiveOutcome } from '../../utils/liveStandings';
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
  const [marks, tracking, manual, manualTracking, qualifiers, limits, outcomes] = await Promise.all([
    versionId ? supabase.from('provisional_live_results').select('position,obstacle_faults,time_seconds,phase2_faults,phase2_seconds').eq('class_id', classId).eq('start_version_id', versionId).abortSignal(signal) : { data: [], error: null },
    versionId ? supabase.from('live_tracking').select('no_shows').eq('class_id', classId).eq('start_version_id', versionId).abortSignal(signal).maybeSingle() : { data: null, error: null },
    supabase.from('manual_live_entries').select('id,rider,horse,category,obstacle_faults,time_seconds,phase2_faults,phase2_seconds').eq('class_id', classId).order('created_at').abortSignal(signal),
    supabase.from('manual_live_tracking').select('no_shows').eq('class_id', classId).abortSignal(signal).maybeSingle(),
    supabase.from('live_second_round_qualifiers').select('entry_key').eq('class_id', classId).abortSignal(signal),
    supabase.from('live_time_limits').select('settings').eq('class_id', classId).abortSignal(signal).maybeSingle(),
    supabase.from('live_result_outcomes').select('entry_key,part,status,known_faults,recorded_order').eq('class_id', classId).abortSignal(signal),
  ]);
  if ([marks, tracking, manual, manualTracking, qualifiers, limits, outcomes].some(row => row.error)) return { status: 'error' };
  return { status: 'live', data: {
    entry: { ...entry.data, liveFormat: entry.data.live_format },
    entries: snapshot.data.entries, versionId, marks: marks.data ?? [], manual: manual.data ?? [],
    noShows: tracking.data?.no_shows ?? [], manualNoShows: manualTracking.data?.no_shows ?? [],
    qualifiers: (qualifiers.data ?? []).map(row => row.entry_key), limits: limits.data?.settings ?? {}, outcomes: (outcomes.data ?? []) as LiveOutcome[],
  } };
}

const card = 'rounded-xl bg-[#0c2334]/95 p-3.5 shadow-sm';
export function ObsLiveOverlay({ classId, preview = false }: { classId: string | null; preview?: boolean }) {
  const [view, setView] = useState<View>({ status: 'loading' });
  useEffect(() => {
    setView({ status: 'loading' });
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

  const categories = obsDisplay(view.data);
  return <main aria-label="TOP 3 de EquiDate" className="mx-auto w-full max-w-[320px] space-y-1.5 px-2 py-2 text-white">
    <header className="rounded-lg bg-[#123e59]/95 px-3 py-2">
      <div className="flex items-center justify-between gap-2">
        <h1 className="text-xl leading-none font-extrabold tracking-tight">TOP 3</h1>
        <span className="text-[11px] font-bold text-[#f9bad3]">EquiDate · En vivo</span>
      </div>
      <p className="mt-1 truncate text-xs font-bold">Prueba {view.data.entry.number} · {view.data.entry.name}</p>
      <p className="text-[10px] text-[#d6e3eb]">Clasificación provisoria</p>
    </header>
    {categories.map(({ label, leaders }) => <section key={label} className="overflow-hidden rounded-lg bg-[#0c2334]/95">
      <h2 className="bg-[#a61e4d] px-2.5 py-1 text-xs font-extrabold break-words">{label}</h2>
      {leaders.length ? <ol className="divide-y divide-white/15">
        {leaders.map(row => <li key={row.key} className="grid min-h-11 grid-cols-[24px_minmax(0,1fr)_auto] items-center gap-1.5 px-2 py-1.5">
          <span className="rounded bg-white/10 py-0.5 text-center text-sm font-black text-[#f9bad3]">{row.rank}º</span>
          <div className="min-w-0 leading-tight">
            <p className="line-clamp-2 break-words text-xs font-extrabold" title={row.rider}>{row.rider}</p>
            <p className="truncate text-[11px] text-[#d6e3eb]" title={row.horse}>{row.horse}</p>
          </div>
          <div className="text-right leading-tight tabular-nums">
            <p className="whitespace-nowrap text-[11px] font-bold">{row.faults} F · {row.seconds.toFixed(2).replace('.', ',')} s</p>
            {row.stage && <p className="text-[9px] text-[#d6e3eb]">{row.stage}</p>}
          </div>
        </li>)}
      </ol> : <p className="px-2.5 py-2 text-xs text-[#d6e3eb]">Sin puestos calculados todavía</p>}
    </section>)}
    {!categories.length && <p className={`${card} text-xs text-[#d6e3eb]`}>Sin puestos calculados todavía</p>}
  </main>;
}
