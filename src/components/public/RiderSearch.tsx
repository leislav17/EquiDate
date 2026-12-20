import { PUBLIC_REFRESH_EVENT } from '../../utils/publicRefresh';
import { useCompetitionLabels } from '../CompetitionLabels';
import { distinctClubNames } from '../../utils/displayCatalog';
import { competitionCategoryLabel } from '../../utils/competitionCategories';
import { useEffect, useMemo, useState } from 'react';
import { useEquestrian } from '../../context/EquestrianContext';
import { isSupabaseConfigured, publicReadClient, supabase } from '../../lib/supabase';
import { riderDirectory, riderParticipations, searchRiders, suggestRiderAssociations } from '../../utils/riders';
import type { ResultEntry, ResultVersion } from '../../utils/results';
import { ResultDetailsPanel, ResultRows } from './ResultsView';
import { eventDiscipline } from '../../utils/disciplines';
import { eventPath } from '../../utils/navigation';
import { useRiderAssociations } from '../../hooks/useRiderAssociations';
import { sessionDataScope } from '../../utils/navigationSession';
import { RiderHistory } from '../admin/RiderHistory';
import { ChevronDown } from 'lucide-react';
import { SponsorSection } from './SponsorSection';
import { RotatingBinomialSponsor } from './BinomialSponsorLogos';
import { emptySponsorRows, parseSponsorRows, type BinomialSponsorRows } from '../../utils/binomialSponsors';

const RESULTS_PAGE_SIZE = 40;


export function RiderSearch({ admin = false }: { admin?: boolean }) {
  const data = useEquestrian();
  const labels = useCompetitionLabels();
  const associationScope = sessionDataScope(data.session);
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<string | null>(null);
  const [page, setPage] = useState(0);
  const [reload, setReload] = useState(0);
  useEffect(() => {
    if (admin) return;
    const refresh = () => setReload(value => value + 1);
    window.addEventListener(PUBLIC_REFRESH_EVENT, refresh);
    return () => window.removeEventListener(PUBLIC_REFRESH_EVENT, refresh);
  }, [admin]);
  const { associations, loading, error, setError } = useRiderAssociations(associationScope, reload);
  const [checked, setChecked] = useState<string[]>([]);
  const [reviewSources, setReviewSources] = useState<string[]>([]);
  const [reason, setReason] = useState('');
  const [chosenName, setChosenName] = useState('');
  const [preview, setPreview] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => { setChecked([]); setReviewSources([]); }, [associations]);
  const directory = useMemo(() => riderDirectory(admin ? data.events : data.events.filter(event => eventDiscipline(event) !== 'training'), data.classes, data.startHeads, data.startVersions, data.resultHeads, data.resultVersions, associations, data.publishedRiderProfiles), [admin, data.events, data.classes, data.startHeads, data.startVersions, data.resultHeads, data.resultVersions, associations, data.publishedRiderProfiles]);
  const matches = searchRiders(directory, query);
  const suggestions = useMemo(() => admin ? suggestRiderAssociations(directory) : [], [admin, directory]);
  const visibleSuggestions = suggestions.filter(s => !query.trim() || s.candidates.some(c => matches.some(m => m.id === c.id)));
  const reviewRecords = directory.flatMap(c => c.records).filter(r => reviewSources.includes(r.source) || checked.includes(r.source) || matches.some(c => c.records.some(row => row.source === r.source)));
  useEffect(() => { if (reviewSources.length) document.getElementById('rider-association-review')?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, [reviewSources]);
  const candidate = directory.find(c => c.id === selected);
  const lastPage = Math.max(0, Math.ceil(matches.length / RESULTS_PAGE_SIZE) - 1);
  const currentPage = Math.min(page, lastPage);
  const visibleMatches = matches.slice(currentPage * RESULTS_PAGE_SIZE, (currentPage + 1) * RESULTS_PAGE_SIZE);
  const shown = candidate ? [candidate] : visibleMatches;
  const references = !admin && !loading && !data.isLoading && !!query.trim()
    ? JSON.stringify(shown.map(c => [
      ...c.records.filter(r => r.kind === 'result').slice(-4),
      ...c.records.filter(r => r.kind === 'start').slice(-4),
    ].map(r => r.source)))
    : '[]';
  const [sponsorReading, setSponsorReading] = useState<{ references: string; rows: BinomialSponsorRows }>();
  useEffect(() => {
    if (references === '[]' || !isSupabaseConfigured()) return;
    const controller = new AbortController();
    const timer = setTimeout(() => void (async () => {
      try {
        const {data: logos,error: sponsorError} = await publicReadClient()
          .rpc('equidate_public_rider_search_sponsors', { requested: JSON.parse(references) })
          .abortSignal(controller.signal);
        if (!controller.signal.aborted && !sponsorError) setSponsorReading({references,rows:parseSponsorRows(logos)});
      } catch {
        // Optional logos never block the rider search.
      }
    })(), 200);
    return () => {clearTimeout(timer); controller.abort();};
  }, [references, reload]);
  const sponsorRows = sponsorReading?.references === references ? sponsorReading.rows : emptySponsorRows;

  const participations = candidate ? riderParticipations(candidate) : [];
  const events = data.events.filter(e => participations.some(p => data.classes.some(c => c.id === p.classId && c.eventId === e.id))).sort((a,b) => b.startDate.localeCompare(a.startDate));
  const failure = error || data.dataError || data.startListsError || data.resultsError || data.scheduleError;
  const selectedRecords = directory.flatMap(c => c.records).filter(r => checked.includes(r.source));
  const names = [...new Set(selectedRecords.map(r => r.row.rider))];
  const finalName = chosenName.trim() || names[0] || '';
  const previewCandidate = { id: 'preview', name: finalName, records: selectedRecords.map(r => ({ ...r, identity: 'preview' })), horses: [], clubs: [] };
  const previewParticipations = riderParticipations(previewCandidate);
  const toggleGroup = (source: string, selected: boolean) => {
    const group = directory.find(c => c.records.some(r => r.source === source));
    const sources = group?.records.map(r => r.source) || [source];
    setChecked(v => selected ? [...new Set([...v,...sources])] : v.filter(s => !sources.includes(s)));
  };
  useEffect(() => { setPreview(false); }, [checked, chosenName, reason]);
  const correct = async () => {
    if (!data.isAdmin || !checked.length || reason.trim().length < 3 || !finalName || !preview) return;
    setBusy(true);
    try {
      const response = await supabase.rpc('merge_rider_associations', {
        sources: checked, chosen_name: finalName, change_reason: reason.trim(),
        expected_rows: associations.filter(a => checked.includes(a.source)).sort((a,b) => a.source.localeCompare(b.source))
      });
      if (response.error) throw response.error;
      setSelected(null); setReason(''); setChosenName(''); setPreview(false); setReload(n => n + 1);
    } catch (e) { setError(e && typeof e === 'object' && 'message' in e ? String(e.message) : 'No pudimos guardar la corrección. Reintentá.'); }
    finally { setBusy(false); }
  };
  return <section className="equidate-container py-6 sm:py-8" aria-label="Buscador de jinetes">
    <h1 className="text-2xl sm:text-3xl font-bold text-[#123E59]">{admin ? 'Asociaciones de jinetes' : 'Buscar jinetes'}</h1>
    <label className="block mt-6 font-semibold" htmlFor="rider-query">Nombre o apellido</label>
    <input id="rider-query" type="search" autoComplete="off" value={query} onChange={e => { setQuery(e.target.value); setSelected(null); setPage(0); }} placeholder="Escribí un nombre o apellido…" className="mt-2 w-full min-h-12 border border-neutral-300 rounded-xl px-4 bg-white" />
    {failure ? <div role="alert" className="mt-6">{failure}<button className="ml-3 min-h-11 underline" onClick={() => { setReload(n => n + 1); void data.refreshData(); }}>Reintentar</button></div> : loading || data.isLoading ? <p role="status" className="mt-6">Cargando buscador…</p> : <>
      {admin ? <section className="mt-6" aria-label="Sugerencias de asociaciones">
        <h2 className="text-xl font-bold text-[#123E59]">Posibles coincidencias</h2>
        <p className="mt-2 text-sm text-neutral-600">Revisá si estos registros corresponden a la misma persona. Al confirmarlos, sus distintos caballos aparecerán juntos en el buscador.</p>
        <p role="status" className="mt-3 text-sm">{visibleSuggestions.length ? `${visibleSuggestions.length} sugerencias para revisar` : 'No hay sugerencias pendientes con estos datos.'}</p>
        <div className="mt-4 space-y-4">{visibleSuggestions.map(s => <article key={s.id} className="rounded-xl border border-neutral-200 bg-white p-4">
          <p className="font-semibold text-[#A61E4D]">{s.reasons.join(' · ')}</p>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">{s.candidates.map(c => <div key={c.id} className="rounded-lg bg-neutral-50 p-3"><h3 className="uppercase font-bold text-[#123E59]">{c.name}</h3><p className="uppercase text-sm mt-1">{c.horses.join(' · ') || 'Caballo no informado'}</p><p className="uppercase text-sm text-neutral-500">{distinctClubNames(c.clubs, labels).join(' · ') || 'Club no informado'}</p><p className="text-xs mt-1 text-neutral-500">{new Set(c.records.map(r => data.classes.find(cls => cls.id === r.classId)?.eventId)).size} concursos · {c.records.length} registros{c.id.startsWith('manual:') ? ' · Asociación confirmada' : ''}</p></div>)}</div>
          <button disabled={busy} onClick={() => { const sources = s.candidates.flatMap(c => c.records.map(r => r.source)); setReviewSources(sources); setChecked(sources); setChosenName(''); setReason(s.reasons.join(' · ')); }} className="min-h-11 mt-3 px-4 rounded-lg border border-[#123E59] text-[#123E59] font-semibold">Revisar asociación</button>
        </article>)}</div>
      </section> : !query.trim() ? <p className="mt-8 text-neutral-500">Escribí para encontrar jinetes.</p> : !candidate ? <div className="mt-6">
        <p role="status">{matches.length ? `${matches.length} coincidencias. Seleccioná el jinete correcto.` : 'No hay coincidencias en los datos publicados.'}</p>
        <ul className="mt-4 space-y-3">{visibleMatches.map((c,index) => <li key={c.id}><button onClick={() => setSelected(c.id)} className="flex w-full min-w-0 items-center justify-between gap-3 rounded-xl border border-neutral-200 bg-white p-4 min-h-16 text-left hover:border-[#123E59]">
          <span className="block min-w-0"><span className="uppercase block font-bold text-[#123E59] break-words">{c.name}</span><span className="uppercase block text-sm mt-1 break-words">{c.horses.join(' · ') || 'Caballo no informado'}</span><span className="uppercase block text-sm text-neutral-500 break-words">{distinctClubNames(c.clubs, labels).join(' · ') || 'Club no informado'}</span></span>
          <RotatingBinomialSponsor logos={sponsorRows.get(String(index+1))} className="size-16 max-w-[25%] sm:size-20" />
        </button></li>)}</ul>
        {lastPage>0 && <nav aria-label="Páginas de jinetes" className="mt-4 flex items-center justify-between gap-2">
          <button type="button" disabled={currentPage===0} onClick={()=>setPage(currentPage-1)} className="min-h-11 px-2 underline disabled:opacity-40">Anterior</button>
          <span className="text-sm text-neutral-600">Página {currentPage+1} de {lastPage+1}</span>
          <button type="button" disabled={currentPage===lastPage} onClick={()=>setPage(currentPage+1)} className="min-h-11 px-2 underline disabled:opacity-40">Siguiente</button>
        </nav>}
      </div> : <div className="mt-6 min-w-0">
        <button onClick={() => setSelected(null)} className="underline min-h-11 text-[#123E59]">Volver al buscador</button>
        <div className="flex items-center justify-between gap-3">
          <h2 className="min-w-0 uppercase text-xl font-bold text-[#123E59] break-words">{candidate.name}</h2>
          <RotatingBinomialSponsor logos={sponsorRows.get('1')} className="size-16 max-w-[25%] sm:size-20" />
        </div>
        {events.map(event => <details key={`${candidate.id}:${event.id}`} className="group/contest mt-6 min-w-0 max-w-full rounded-2xl border border-neutral-200 bg-white p-4 sm:p-6">
          <summary className="flex items-center justify-between gap-3 min-h-11 cursor-pointer list-none [&::-webkit-details-marker]:hidden">
            <span className="min-w-0"><span className="block font-bold text-lg text-[#123E59] break-words">{event.name}</span><span className="block text-sm text-neutral-500 break-words">{event.venue} · {event.startDate.split('-').reverse().join('/')}</span></span>
            <ChevronDown aria-hidden="true" className="w-5 h-5 shrink-0 text-[#123E59] transition-transform group-open/contest:rotate-180" />
          </summary>
          {participations.filter(p => data.classes.some(c => c.id === p.classId && c.eventId === event.id)).sort((a,b) => { const ca = data.classes.find(c => c.id === a.classId)!; const cb = data.classes.find(c => c.id === b.classId)!; return ca.date.localeCompare(cb.date) || ca.order - cb.order; }).map(p => {
            const entry = data.classes.find(c => c.id === p.classId)!;
            const row = (p.start || p.result)!.row;
            const result = p.result?.version as ResultVersion | undefined;
            return <article key={p.id} className="border-t border-neutral-200 pt-4 mt-4 min-w-0">
              <h4 className="font-semibold break-words">Prueba {entry.number} · {entry.name}</h4>
              <p className="text-sm text-neutral-500 break-words">{entry.date.split('-').reverse().join('/')} · {data.arenas.find(a => a.id === entry.arenaId)?.name}</p>
              <p className="uppercase mt-2 break-words">{row.horse || 'Caballo no informado'}{row.category ? ` · ${competitionCategoryLabel(row.category)}` : ''}</p>
              <p className="font-semibold text-[#123E59]">{p.start ? `Orden de ingreso: ${p.start.row.position}` : 'Sin orden de ingreso asociado'}</p>
              {p.start && <a className="inline-block text-sm underline min-h-11 content-center" href={`${eventPath(event)}/start-list/${entry.id}`}>Ver listado</a>}
              {p.result && result && <details className="mt-2 min-w-0 max-w-full"><summary className="cursor-pointer min-h-11 content-center font-semibold text-[#A61E4D]">Ver actuación</summary><ResultDetailsPanel details={result.details} /><div className="mt-4 min-w-0 max-w-full"><ResultRows entries={[{ ...p.result.row as ResultEntry, rider: candidate.canonicalName ?? p.result.row.rider }]} columns={result.columns} /></div><a className="inline-block min-h-11 content-center text-sm underline" href={`${eventPath(event)}/results/${entry.id}`}>Ver resultados de la prueba</a></details>}
            </article>;
          })}
        </details>)}
      </div>}
      {admin && data.isAdmin && (!!matches.length || !!reviewSources.length || !!checked.length) && <section id="rider-association-review" className="mt-8 border rounded-xl p-4 bg-white scroll-mt-20">
        <h2 className="font-bold">Corregir asociaciones</h2><p className="text-sm mt-2">Seleccioná los grupos que corresponden a la misma persona. Cada selección incluye todos los registros del grupo. Los datos originales se conservan.</p>
        <p role="status" className="mt-3 font-semibold">{checked.length} registros seleccionados</p>
        <div className="max-h-96 overflow-y-auto mt-3">{reviewRecords.map(r => { const cls = data.classes.find(c => c.id === r.classId)!; return <label key={r.source} className="flex gap-3 py-3 border-t text-sm"><input type="checkbox" checked={checked.includes(r.source)} disabled={busy} onChange={e => toggleGroup(r.source, e.target.checked)} /><span><span className="uppercase">{r.row.rider} · {r.row.horse || 'Sin caballo'} · {r.row.club}</span> · {data.events.find(e => e.id === cls.eventId)?.name} · {cls.date} · Prueba {cls.number} · {r.kind === 'start' ? 'Orden' : 'Resultado'} {r.row.position}</span></label>; })}</div>
        <label className="block mt-3">Nombre definitivo<select disabled={busy} value={names.includes(chosenName) ? chosenName : ''} onChange={e => setChosenName(e.target.value)} className="block border rounded-lg min-h-11 px-3 w-full"><option value="">Elegir o escribir un nombre</option>{names.map(name => <option key={name}>{name}</option>)}</select><input disabled={busy} value={chosenName} placeholder={names[0] || 'Nombre corregido'} maxLength={150} onChange={e => setChosenName(e.target.value)} className="block mt-2 border rounded-lg min-h-11 px-3 w-full" /></label>
        <label className="block mt-3">Motivo de la corrección<input value={reason} maxLength={500} onChange={e => setReason(e.target.value)} className="block border rounded-lg px-3 min-h-11 w-full" /></label>
        <button disabled={busy || !checked.length || reason.trim().length < 3} onClick={() => setPreview(true)} className="min-h-11 px-3 mt-3 bg-[#123E59] text-white rounded-lg disabled:opacity-40">Vista previa de la asociación</button>
        {preview && <div role="region" aria-label="Vista previa de la asociación" className="mt-4 p-4 border rounded-xl bg-neutral-50">
          <h3 className="font-bold text-[#123E59]">{finalName}</h3>
          <p>{previewParticipations.length} participaciones · {new Set(selectedRecords.map(r => r.row.horse).filter(Boolean)).size} caballos · {new Set(selectedRecords.map(r => data.classes.find(c => c.id === r.classId)?.eventId)).size} concursos</p>
          <ul className="my-3 space-y-2 max-h-80 overflow-y-auto text-sm">{previewParticipations.map(p => { const cls = data.classes.find(c => c.id === p.classId)!; const row = (p.start || p.result)!.row; return <li key={p.id}>{data.events.find(e => e.id === cls.eventId)?.name} · {cls.date} · Prueba {cls.number} · <span className="uppercase">{row.horse || 'Sin caballo'}</span> · {p.start ? 'Orden de ingreso' : ''}{p.start && p.result ? ' + ' : ''}{p.result ? 'Resultado' : ''}</li>; })}</ul>
          <button disabled={busy} onClick={() => void correct()} className="min-h-11 px-4 bg-[#123E59] text-white rounded-lg disabled:opacity-40">Confirmar unificación</button>
        </div>}
      </section>}
    </>}
    {admin && data.isAdmin && <RiderHistory revision={reload} onChange={() => { setError(''); setReload(n => n + 1); }} />}
    {!admin && <SponsorSection slot="listings_footer" />}
  </section>;
}
