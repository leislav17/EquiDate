import { useEffect, useState } from 'react';
import { isSupabaseConfigured, supabase } from '../../lib/supabase';
import { OBS_START_PAGE_MS, OBS_START_PAGE_SIZE, obsStartPage, obsStartRows, obsStartHeading, type ObsStartRow } from '../../utils/obsStartOrder';
import { ObsHeader, ObsPairNames, obsCategoryColor, obsFrame, obsPill, obsSurface } from './ObsPresentation';
import { useObsRotation } from './useObsRotation';

type State = { status: 'loading' | 'hidden' | 'error' } | { status: 'ready'; entries: ObsStartRow[]; detail: string };

export function ObsStartOrderOverlay({ classId, preview }: { classId: string | null; preview: boolean }) {
  const [state, setState] = useState<State>({ status: 'loading' });
  const [nextPage, setNextPage] = useState(0);
  useEffect(() => {
    if (!classId || !isSupabaseConfigured()) return;
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    let controller: AbortController;
    const refresh = async () => {
      controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 8000);
      try {
        const [result, competitionClass] = await Promise.all([
          supabase.from('start_lists').select('version:start_list_versions!start_lists_class_id_version_id_fkey(entries)')
            .eq('class_id', classId).abortSignal(controller.signal).maybeSingle(),
          supabase.from('competition_classes').select('number,name').eq('id', classId).abortSignal(controller.signal).maybeSingle(),
        ]);
        if (!active) return;
        if (result.error) { setState({ status: 'error' }); return; }
        const joined = result.data?.version;
        const entries = obsStartRows((Array.isArray(joined) ? joined[0] : joined)?.entries);
        setState(entries.length ? { status: 'ready', entries, detail: obsStartHeading(competitionClass.data) } : { status: 'hidden' });
      } catch {
        if (active) setState({ status: 'error' });
      } finally {
        clearTimeout(timeout);
        if (active) timer = setTimeout(refresh, 5000);
      }
    };
    void refresh();
    return () => { active = false; controller?.abort(); clearTimeout(timer); };
  }, [classId]);

  const entries = state.status === 'ready' ? state.entries : [];
  const pageCount = Math.ceil(entries.length / OBS_START_PAGE_SIZE);
  const { list, current } = useObsRotation<HTMLOListElement>(pageCount, nextPage, false, OBS_START_PAGE_MS);
  if (!entries.length) return preview ? <p role="status" className={`${obsFrame} ${obsSurface} text-sm`}>
    {!classId ? 'Enlace de prueba inválido.' : !isSupabaseConfigured() || state.status === 'error' ? 'No pudimos consultar el orden de ingreso.'
      : state.status === 'loading' ? 'Consultando el orden de ingreso…' : 'Todavía no hay un orden de ingreso publicado para esta prueba.'}
  </p> : null;

  return <div className={preview ? 'mx-auto max-h-dvh max-w-[320px] overflow-y-auto' : undefined}>
    {preview && pageCount > 1 && <button type="button" onClick={() => setNextPage(page => page + 1)}
      className="mx-2 mt-2 rounded-md bg-[#123e59] px-3 py-2 text-xs font-bold text-white">Siguientes {OBS_START_PAGE_SIZE}</button>}
    <main aria-label="Orden de ingreso" className={obsFrame}>
      <ObsHeader title="Orden de ingreso" detail={state.status === 'ready' ? state.detail : ''} />
      <div className="overflow-hidden rounded-lg">
        <ol ref={list} className={`divide-y divide-white/15 ${obsSurface}`}>
          {obsStartPage(entries, current).map(row => <li key={row.position} className="grid min-h-[3.25rem] grid-cols-[28px_minmax(0,1fr)_auto] items-center gap-1.5 px-2 py-1">
            <span className={obsPill}>{row.position}</span>
            <ObsPairNames rider={row.rider} horse={row.horse} roomy />
            {(row.category || row.club) && <div className="max-w-24 min-w-0 text-right leading-tight">
              {row.category && <span className={`${obsCategoryColor} block truncate rounded px-1.5 py-0.5`} title={row.category}>{row.category}</span>}
              {row.club && <p className="truncate text-[11px] text-[#d6e3eb]" title={row.club}>{row.club}</p>}
            </div>}
          </li>)}
        </ol>
      </div>
    </main>
  </div>;
}
