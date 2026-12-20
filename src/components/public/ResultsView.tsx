import { ClubCategoryLine, useCompetitionLabels } from '../CompetitionLabels';
import { ClassShareButton } from './ClassShareButton';
import { ClassViewSelector, type OpenClassView } from './ClassViewSelector';
import { DocumentViewer } from '../viewer/DocumentViewer';
import { PublicListZoom } from './PublicListZoom';
import { competitionCategoryLabel } from '../../utils/competitionCategories';
import { Fragment, useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { ArrowLeft, Award, Download, Pencil, Search } from 'lucide-react';
import { useCanonicalRiderNames } from '../../hooks/useCanonicalRiderNames';
import { useEquestrian } from '../../context/EquestrianContext';
import { dressageFinalKey, publishedResults, resultPdf, resultColumnGroups, type ResultEntry, type ResultColumn, type ResultDetails } from '../../utils/results';
import { resultDisplayColumns, resultDisplayValue } from '../../utils/resultDisplay';
import { DressageResultRows } from './DressageResultRows';
import { SponsorSection } from './SponsorSection';
import { BinomialWithSponsors, RotatingBinomialSponsor } from './BinomialSponsorLogos';
import type { BinomialSponsor, BinomialSponsorRows } from '../../utils/binomialSponsors';
import { useBinomialSponsors } from '../../hooks/useBinomialSponsors';
import { resultPlaqueData, type ResultPlaque, type ResultPlaqueContext } from '../../utils/resultPlaque';

export function PlaqueDownload({ plaque, standalone=false }: { plaque: ResultPlaque; standalone?:boolean }) {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  async function download() {
    if (busy) return;
    setBusy(true);
    setFailed(false);
    try {
      const { downloadResultPlaque } = await import('../../utils/renderResultPlaque');
      await downloadResultPlaque(plaque);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }
  return <>
    <button type="button" aria-label={`Descargar placa PNG de ${plaque.rider} y ${plaque.horse}`} title="Descargar placa PNG"
      aria-busy={busy} disabled={busy} onClick={() => void download()}
      className={`${standalone ? '' : 'absolute -right-2.5 -top-3.5'} inline-flex h-11 w-11 items-center justify-center rounded-md text-neutral-500 hover:text-[#123E59] focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-[#123E59] disabled:opacity-50`}>
      <Download size={13} aria-hidden="true" />
    </button>
    {failed && <p role="alert" className="text-xs font-medium text-[#A61E4D]">No se pudo descargar. Probá de nuevo.</p>}
  </>;
}

export function ResultDetailsPanel({ details = {} }: { details?: ResultDetails }) {
  if (!details.definition && !details.height && !details.allowedTime && !details.optimalTime && !details.rounds?.length) return null;
  const field = (label: string, value?: string) => value ? <div className="min-w-0"><dt className="block text-xs text-neutral-500">{label}</dt><dd className="block font-semibold break-words">{value}</dd></div> : null;
  return <div className="mt-4 flex flex-col sm:flex-row sm:flex-wrap items-start gap-x-6 gap-y-3 text-sm text-neutral-700" aria-label="Condiciones de la prueba">
    {(details.definition || details.height) && <dl className="grid grid-cols-2 gap-x-6 gap-y-3 w-full sm:w-auto sm:flex sm:flex-wrap">{field('Definición', details.definition)}{field('Altura', details.height)}</dl>}
    {(details.allowedTime || details.optimalTime) && <dl className="grid grid-cols-2 gap-x-6 gap-y-3 w-full sm:w-auto sm:flex sm:flex-wrap">{field('Tiempo acordado', details.allowedTime)}{field('Tiempo óptimo', details.optimalTime)}</dl>}
    {details.rounds?.map((round,i) => <div key={i} className="w-full sm:w-auto"><p className="font-semibold text-[#123E59]">{round.label}</p><dl className="grid grid-cols-2 gap-x-6 gap-y-1 sm:flex sm:flex-wrap">{field('Tiempo acordado', round.allowedTime)}{field('Tiempo óptimo', round.optimalTime)}</dl></div>)}
  </div>;
}

export type ResultRowsEdit = { position?: number; editor?: ReactNode; onEdit: (position: number) => void; disabled?: boolean };
export function ResultRowPencil({ row, edit }: { row: ResultEntry; edit?: ResultRowsEdit }) {
  if (!edit) return null;
  return <button type="button" className="mt-1 inline-flex items-center gap-1 rounded border border-neutral-300 px-2 py-1 text-xs text-[#123E59] disabled:opacity-50" aria-label={`Editar resultado de ${row.rider}`} disabled={edit.disabled} onClick={() => edit.onEdit(row.position)}>
    <Pencil size={13} aria-hidden="true" /> Editar
  </button>;
}

export function ResultRows({ entries, columns, plaqueContext, edit, sponsors }: { entries: ResultEntry[]; columns: ResultColumn[]; plaqueContext?: ResultPlaqueContext; edit?: ResultRowsEdit; sponsors?: BinomialSponsorRows }) {
  if (columns.some(col => col.key === dressageFinalKey)) return <DressageResultRows entries={entries} columns={columns} edit={edit} sponsors={sponsors} pencil={row => <ResultRowPencil row={row} edit={edit} />} />;
  return <JumpingResultRows entries={entries} columns={columns} plaqueContext={plaqueContext} edit={edit} sponsors={sponsors} />;
}

function JumpingResultIdentity({ row, plaque, logos, edit }: {
  row: ResultEntry; plaque: ResultPlaque | null; logos?: readonly BinomialSponsor[]; edit?: ResultRowsEdit;
}) {
  const rider = <p className="uppercase font-bold text-[#123E59] [overflow-wrap:anywhere]">{row.rider}</p>;
  const horse = <p className="uppercase text-neutral-700 [overflow-wrap:anywhere]">{row.horse}</p>;
  const club = (row.club || row.category) && <p className="uppercase mt-0.5 text-[10px] sm:text-[11px] text-neutral-500 [overflow-wrap:anywhere]"><ClubCategoryLine club={row.club} category={row.category} clubFirst/></p>;
  return <div className="grid gap-y-0.5">
    <div className={logos?.length ? 'hidden sm:contents' : 'contents'}>
      <BinomialWithSponsors logos={logos}><div className={`relative ${plaque ? 'pr-8' : ''}`}>{rider}{plaque && <PlaqueDownload plaque={plaque} />}</div>{horse}</BinomialWithSponsors>
      {club}
    </div>
    {!!logos?.length && <div className="relative grid gap-y-0.5 sm:hidden">
      <div className={plaque ? 'me-[calc(1.625rem+min(24%,3rem)+0.375rem)] grid min-w-0 gap-y-0.5' : 'me-[calc(min(24%,3rem)+0.375rem)] grid min-w-0 gap-y-0.5'}>{rider}{horse}{club}</div>
      <RotatingBinomialSponsor logos={logos} className={`absolute top-1/2 aspect-square w-[min(24%,3rem)] -translate-y-1/2 ${plaque ? 'end-[1.625rem]' : 'end-0'}`}/>
      {plaque && <PlaqueDownload plaque={plaque}/>}
    </div>}
    <ResultRowPencil row={row} edit={edit} />
  </div>;
}

function JumpingResultRows({ entries, columns: sourceColumns, plaqueContext, edit, sponsors }: { entries: ResultEntry[]; columns: ResultColumn[]; plaqueContext?: ResultPlaqueContext; edit?: ResultRowsEdit; sponsors?: BinomialSponsorRows }) {
  const columns = resultDisplayColumns(sourceColumns.filter(col => col.key !== 'award'));
  const awards = entries.flatMap(row => {
    const award = row.values?.award?.trim();
    return award ? [{ row, award }] : [];
  });
  const scrollRef = useRef<HTMLDivElement>(null);
  const [scrollable, setScrollable] = useState(false);
  useEffect(() => {
    const region = scrollRef.current;
    if (!region) return;
    const measure = () => setScrollable(region.scrollWidth > region.clientWidth + 1);
    const observer = new ResizeObserver(measure);
    observer.observe(region);
    if (region.firstElementChild) observer.observe(region.firstElementChild);
    measure();
    return () => observer.disconnect();
  }, [sourceColumns]);
  const groups = resultColumnGroups(columns);
  const grouped = groups.some(g => g.label);
  const value = (row: ResultEntry, key: string) => resultDisplayValue(row, columns.find(c => c.key === key)!);
  const metric = (col: ResultColumn) => {
    const label = col.label.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    if (label === 'faltas obstaculos') return { label: 'Obs.', width: 'var(--result-score-width)' };
    if (label === 'faltas tiempo') return { label: 'Tpo.', width: 'var(--result-score-width)' };
    if (label === 'total faltas') return { label: 'Tot.', width: 'var(--result-score-width)' };
    if (label === 'faltas') return { label: 'Faltas', width: 'var(--result-score-width)' };
    if (label === 'tiempo') return { label: 'Tpo.', width: 'var(--result-time-width)' };
    if (label === 'diferencia al optimo') return { label: 'Dif.', width: 'var(--result-time-width)' };
    if (label === 'total faltas de la prueba') return { label: 'Total', width: 'var(--result-total-width)' };
    return { label: col.label, width: 'var(--result-extra-width)' };
  };
  const header = (col: ResultColumn, rowSpan = 1) => <th key={col.key} scope="col" rowSpan={rowSpan} className="result-metric-heading" aria-label={col.label}><abbr title={col.label} className={`no-underline ${metric(col).label.length <= 7 ? 'whitespace-nowrap' : ''}`}>{metric(col).label}</abbr></th>;
  const style = { '--result-metrics-width': columns.length ? `calc(${columns.map(c => metric(c).width).join(' + ')})` : '0px' } as CSSProperties;
  return <div className="results-table-shell w-full max-w-full min-w-0" style={style}>
    {scrollable && <p className="sm:hidden text-[11px] text-neutral-500 mb-2 text-right">Deslizá la tabla para ver todas las marcas →</p>}
    <div ref={scrollRef} className={`overflow-x-auto border border-neutral-200 ${awards.length ? 'rounded-t-xl' : 'rounded-xl'}`} role="region" aria-label="Resultados de la prueba: tabla desplazable" tabIndex={scrollable ? 0 : undefined}>
      <table className="results-table text-left">
        <caption className="sr-only">Puesto, jinete, caballo, club, categoría y resultados. Faltas: número informado o, cuando existe desglose, obstáculos más penalizaciones por tiempo entre paréntesis. Tpo.: tiempo del recorrido. Total: faltas finales. Dif.: diferencia al tiempo óptimo.</caption>
        <colgroup><col style={{ width: 'var(--result-place-width)' }} /><col />{columns.map(col => <col key={col.key} style={{ width: metric(col).width }} />)}</colgroup>
        <thead className="bg-[#123E59] text-white"><tr>
          <th scope="col" rowSpan={grouped ? 2 : 1} className="result-place result-frozen-heading" aria-label="Puesto"><Award size={18} className="text-white" aria-hidden="true" /></th>
          <th scope="col" rowSpan={grouped ? 2 : 1} className="result-person result-frozen-heading"><span>Jinete / Caballo</span><span className="block text-[9px] sm:text-[10px] font-normal text-white/75 mt-0.5">Club · Categoría</span></th>
          {groups.map((group,i) => group.label ? <th key={i} scope="colgroup" colSpan={group.columns.length} className="result-group-heading">{group.label}</th> : <Fragment key={i}>{group.columns.map(col => header(col, grouped ? 2 : 1))}</Fragment>)}
        </tr>{grouped && <tr>{groups.filter(g => g.label).flatMap(g => g.columns).map(col => header(col))}</tr>}</thead>
        <tbody>{entries.map((row, index) => {
          if (edit?.position === row.position) return <tr key={row.position}><td colSpan={columns.length + 2} className="border-b border-neutral-200 p-2">{edit.editor}</td></tr>;
          const plaque = plaqueContext ? resultPlaqueData(plaqueContext, row) : null;
          return <tr key={row.position} className={`group ${index > 0 && competitionCategoryLabel(row.category).toLocaleLowerCase() !== competitionCategoryLabel(entries[index - 1].category).toLocaleLowerCase() ? 'result-category-start' : ''}`}>
          <td className={`result-place result-frozen-cell tabular-nums ${row.qualified === true ? 'text-[#A61E4D] font-bold' : 'text-neutral-500'}`} aria-label={row.qualified === true ? `Puesto ${row.rank || ''}, clasificado` : undefined}>{row.rank || ''}</td>
          <td className="result-person result-frozen-cell"><JumpingResultIdentity row={row} plaque={plaque} logos={sponsors?.get(String(row.position))} edit={edit}/></td>
          {columns.map(col => <td key={col.key} className="result-metric-cell tabular-nums" title={col.label}>{value(row, col.key)}</td>)}
        </tr>; })}</tbody>
      </table>
    </div>
    {awards.length > 0 && <div className="rounded-b-xl border-x border-b border-neutral-200 px-4 py-3">
      <p className="flex items-center gap-2 text-sm font-semibold text-[#123E59]">
        <Award size={16} aria-hidden="true" /> Premios especiales
      </p>
      <ul className="mt-2 grid gap-2 text-sm">
        {awards.map(({ row, award }) => <li key={row.position} className="grid gap-x-4 [overflow-wrap:anywhere] sm:grid-cols-[minmax(0,12rem)_1fr]">
          <strong className="font-semibold text-[#123E59]">{award}</strong>
          <span className="uppercase text-neutral-700">{row.rider}{row.horse && ` · ${row.horse}`}</span>
        </li>)}
      </ul>
    </div>}
  </div>;
}
export function ResultsView({ classId, embedded = false, onOpenClassView }: { classId: string; embedded?: boolean; onOpenClassView?: OpenClassView }) {
  const { classes, arenas, events, resultHeads, resultVersions, documents, resultsError, rosterTrackedVersions, refreshData, setSelectedEventId } = useEquestrian();
  const [search, setSearch] = useState('');
  const labels=useCompetitionLabels();
  const canonicalNames = useCanonicalRiderNames();
  const entry = classes.find(c => c.id === classId);
  const event = events.find(item => item.id === entry?.eventId);
  const eventName = event?.name;
  const result = publishedResults(classId, resultHeads, resultVersions);
  const sponsors = useBinomialSponsors(classId, 'results', !!entry && !!result?.entries.length && !resultsError, result?.id ?? null);
  const pdf = resultPdf(documents, classId);
  const resultDoc = documents.find(doc => doc.classId === classId && doc.type === 'RESULT');
  const query = search.trim().toLocaleLowerCase();
  const rows = result?.entries.flatMap(row => {
    const rider = rosterTrackedVersions?.has(result.id) ? row.rider : (canonicalNames.get(`result:${result.id}:${row.position}`) ?? row.rider);
    const matches = `${row.rider} ${rider} ${row.horse} ${row.club || ''} ${row.rank || ''} ${row.category || ''} ${labels.category(row.category).name} ${labels.category(row.category).short} ${labels.club(row.club).name} ${labels.club(row.club).short}`.toLocaleLowerCase().includes(query);
    return matches ? [{ ...row, rider }] : [];
  }) || [];
  const close = () => setSelectedEventId(entry?.eventId || null);
  const downloadUrl = pdf ? `${pdf.fileUrl}${pdf.fileUrl.includes('?') ? '&' : '?'}download=${encodeURIComponent(`Resultados-${entry?.number || classId}.pdf`)}` : '';
  return <section aria-label="Resultados de la prueba" className={embedded ? 'rounded-2xl border border-neutral-200 bg-white p-4 sm:p-6' : 'min-h-[calc(100vh-64px)] bg-white py-5 sm:py-6'}><div className={embedded ? 'min-w-0' : 'equidate-container'}>
    {!embedded && <button onClick={close} className="inline-flex items-center gap-2 min-h-11 text-sm font-semibold text-[#123E59]"><ArrowLeft size={18} />Volver al concurso</button>}
    {resultsError ? <div role="alert" className="py-8">{resultsError}<button onClick={() => void refreshData()} className="ml-2 underline min-h-11">Reintentar</button></div> : !entry || (!result && !resultDoc) ? <p className="py-8">Estos resultados no están publicados.</p> : !result && resultDoc ? <>
      <div className="my-4 flex flex-wrap items-center gap-2">
        <ClassViewSelector classId={classId} current="results" onOpen={onOpenClassView} />
        <ClassShareButton view="results" classId={classId} event={event} />
      </div>
      <DocumentViewer document={resultDoc} mode="inline" />
    </> : result && <PublicListZoom>
      {!embedded && <p className="text-sm text-neutral-500 mt-6 break-words">{event?.name} · {entry.date.split('-').reverse().join('/')} · {arenas.find(a => a.id === entry.arenaId)?.name}</p>}
      <div className="flex items-start justify-between gap-3 mt-2"><div className="min-w-0"><p className="text-xs font-bold uppercase tracking-wider text-[#A61E4D]">Prueba {entry.number}</p><h1 className="font-display text-2xl font-bold text-[#123E59] break-words">{entry.name}</h1></div>
        {pdf && <a href={downloadUrl} download aria-label="Descargar resultados en PDF" title="Descargar resultados en PDF" className="min-w-11 min-h-11 shrink-0 flex items-center justify-center rounded-lg border text-[#123E59]"><Download size={20} /></a>}
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <ClassViewSelector classId={classId} current="results" onOpen={onOpenClassView} />
        <ClassShareButton view="results" classId={classId} event={event} />
      </div>
      <ResultDetailsPanel details={result.details} />
      <h2 className="font-semibold mt-5">Resultados <span className="font-normal text-neutral-500">· {result.entries.length} participantes</span></h2>
      <label className="flex items-center gap-2 border border-neutral-200 rounded-lg px-3 mt-5 mb-3"><Search size={18} className="text-neutral-400" /><input aria-label="Buscar en resultados" placeholder="Buscar jinete, caballo o club" className="min-h-11 w-full min-w-0 bg-transparent text-sm" value={search} onChange={e => setSearch(e.target.value)} /></label>
      <ResultRows entries={rows} columns={result.columns} sponsors={sponsors} plaqueContext={eventName ? { eventName, className: entry.name, classNumber: entry.number } : undefined} />
      {!result.entries.length && <p className="py-8 text-neutral-500">Resultados publicados sin participantes.</p>}
      {!!result.entries.length && !rows.length && <p className="py-8 text-neutral-500">No hay coincidencias.</p>}
    </PublicListZoom>}
    {!embedded && <SponsorSection
      slot="listings_footer"
      eventId={entry?.eventId}
      hideGlobalSponsors={events.find(e => e.id === entry?.eventId)?.hideGlobalSponsors}
    />}
  </div></section>;
}
