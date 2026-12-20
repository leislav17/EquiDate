import { ClubCategoryLine, useCompetitionLabels } from '../CompetitionLabels';
import { ClassShareButton } from './ClassShareButton';
import { ClassViewSelector, type OpenClassView } from './ClassViewSelector';
import { DocumentViewer } from '../viewer/DocumentViewer';
import { PublicListZoom } from './PublicListZoom';
import { useState, type CSSProperties, type ReactNode } from 'react';
import { ArrowLeft, Bell, Download, Search } from 'lucide-react';
import { useCanonicalRiderNames } from '../../hooks/useCanonicalRiderNames';
import { useEquestrian } from '../../context/EquestrianContext';
import { publishedStartList, startEntryLabel, startPdf, StartEntry } from '../../utils/startLists';
import { SponsorSection } from './SponsorSection';
import { BinomialWithSponsors } from './BinomialSponsorLogos';
import type { BinomialSponsorRows } from '../../utils/binomialSponsors';
import { useBinomialSponsors } from '../../hooks/useBinomialSponsors';

const startGrid = (showTime: boolean) => showTime
  ? 'grid-cols-[4rem_minmax(0,1fr)] @min-[36rem]:grid-cols-[4.5rem_minmax(0,1fr)_minmax(0,1fr)_minmax(0,0.7fr)_minmax(0,0.6fr)]'
  : 'grid-cols-[2.5rem_minmax(0,1fr)] @min-[36rem]:grid-cols-[3rem_minmax(0,1fr)_minmax(0,1fr)_minmax(0,0.7fr)_minmax(0,0.6fr)]';

export function StartListHeader({ showTime }: { showTime: boolean }) {
  return <div className={`grid ${startGrid(showTime)} gap-3 rounded-lg bg-[#123E59] px-2 py-3 text-xs uppercase font-semibold text-white`}><span className="flex items-center justify-start"><Bell size={18} className="text-white shrink-0" aria-hidden="true" /><span className="sr-only">Orden de ingreso</span>{showTime && <span className="ml-1">Hora</span>}</span><span className="@min-[36rem]:hidden min-w-0 break-words">Jinete / Caballo / Categoría · Club</span><span className="hidden @min-[36rem]:block">Jinete</span><span className="hidden @min-[36rem]:block">Caballo</span><span className="hidden @min-[36rem]:block">Categoría</span><span className="hidden @min-[36rem]:block">Club</span></div>;
}

export type StartListEditableField = 'rider' | 'horse' | 'category' | 'club';
export function StartListRows({ entries, showTime = entries.some(row => row.scheduledTime), isEditing, renderField, renderActions, sponsors }: {
  entries: StartEntry[]; showTime?: boolean; sponsors?: BinomialSponsorRows;
  isEditing?: (row: StartEntry) => boolean;
  renderField?: (row: StartEntry, field: StartListEditableField) => ReactNode;
  renderActions?: (row: StartEntry) => ReactNode;
}) {
  const labels=useCompetitionLabels();
  return <ol className="divide-y divide-neutral-200" aria-label="Orden de ingreso">
    {entries.map(row => {
      const editing = !!renderField && !!isEditing?.(row);
      const rowSponsors = sponsors?.get(String(row.position));
      const hasSponsors = !!rowSponsors?.length;
      return <li key={row.position} className={`grid ${startGrid(showTime)} gap-x-3 gap-y-1 py-5`}>
      <span className="row-span-3 @min-[36rem]:row-span-1 text-neutral-500 tabular-nums">
        {startEntryLabel(row)}.
        {showTime && row.scheduledTime && <time dateTime={row.scheduledTime} className="block text-sm font-semibold text-[#123E59]">{row.scheduledTime}</time>}
      </span>
      {editing ? <>
        <span className="uppercase col-start-2 row-start-1 font-bold text-[#123E59] [overflow-wrap:anywhere]">{renderField?.(row, 'rider')}</span>
        <span className="uppercase col-start-2 row-start-2 @min-[36rem]:col-start-3 @min-[36rem]:row-start-1 font-bold italic text-neutral-600 [overflow-wrap:anywhere]">{renderField?.(row, 'horse')}</span>
      </> : <>
        <span className="col-start-2 row-start-1 row-span-2 min-w-0 @min-[36rem]:hidden">
          <BinomialWithSponsors logos={rowSponsors}>
            <span className="block uppercase font-bold text-[#123E59] [overflow-wrap:anywhere]">{row.rider}</span>
            <span className="mt-1 block uppercase font-bold italic text-neutral-600 [overflow-wrap:anywhere]">{row.horse}</span>
          </BinomialWithSponsors>
        </span>
        <span className="relative hidden col-start-2 row-start-1 min-w-0 @min-[36rem]:block"
          style={hasSponsors ? { '--start-sponsor-width': `min(48%, ${(rowSponsors?.length ?? 0) * 3.75 + 1.75}rem)` } as CSSProperties : undefined}>
          <span className="block min-w-0 uppercase font-bold text-[#123E59] [overflow-wrap:anywhere]"
            style={hasSponsors ? { marginInlineEnd: 'var(--start-sponsor-width)' } : undefined}>{row.rider}</span>
          {hasSponsors && <span role="group" aria-label="Sponsors del binomio"
            className="absolute end-1 top-1/2 flex h-14 @min-[52rem]:end-6 max-w-[48%] -translate-y-1/2 items-center gap-1 overflow-x-auto overscroll-x-contain [scrollbar-width:thin]">
            {rowSponsors?.map(logo => <span key={logo.id} title={logo.name}
              className="flex size-11 shrink-0 items-center justify-center rounded-md border border-neutral-200 bg-white p-0.5 @min-[52rem]:size-14">
              <img src={logo.image_url} alt={logo.name} loading="lazy" decoding="async"
                referrerPolicy="no-referrer" className="size-full object-contain"/>
            </span>)}
          </span>}
        </span>
        <span className="hidden col-start-3 row-start-1 min-w-0 uppercase font-bold italic text-neutral-600 [overflow-wrap:anywhere] @min-[36rem]:block">{row.horse}</span>
      </>}
      {!editing && (row.category || row.club) && <span className="uppercase col-start-2 row-start-3 @min-[36rem]:hidden text-sm text-neutral-500 break-words [overflow-wrap:anywhere]">{<ClubCategoryLine category={row.category} club={row.club} container/>}</span>}
      <span className={`uppercase text-sm text-neutral-500 break-words [overflow-wrap:anywhere] ${editing ? 'col-start-2 row-start-3 @min-[36rem]:col-start-4 @min-[36rem]:row-start-1' : 'hidden @min-[36rem]:block col-start-4 row-start-1'}`}>{editing ? renderField?.(row, 'category') : labels.category(row.category).name}</span>
      <span className={`uppercase text-sm text-neutral-500 break-words [overflow-wrap:anywhere] ${editing ? 'col-start-2 row-start-4 @min-[36rem]:col-start-5 @min-[36rem]:row-start-1' : 'hidden @min-[36rem]:block col-start-5 row-start-1'}`}>{editing ? renderField?.(row, 'club') : labels.club(row.club).name}</span>
      {renderActions && <div className={`col-span-full mt-2 flex flex-wrap items-center gap-2 ${editing ? 'row-start-5 @min-[36rem]:row-start-2' : 'row-start-4 @min-[36rem]:row-start-2'}`}>{renderActions(row)}</div>}
    </li>; })}
  </ol>;
}
export function StartListView({ classId, onBack, embedded = false, hideBack = false, onOpenClassView }: { classId: string; onBack?: () => void; embedded?: boolean; hideBack?: boolean; onOpenClassView?: OpenClassView }) {
  const { classes, arenas, events, startHeads, startVersions, documents, startListsError, rosterTrackedVersions, refreshData, setSelectedEventId } = useEquestrian();
  const [search, setSearch] = useState('');
  const labels=useCompetitionLabels();
  const canonicalNames = useCanonicalRiderNames();
  const entry = classes.find(c => c.id === classId);
  const event = events.find(item => item.id === entry?.eventId);
  const list = publishedStartList(classId, startHeads, startVersions);
  const sponsors = useBinomialSponsors(classId, 'start', !!entry && !!list?.entries.length && !startListsError, list?.id ?? null);
  const showTime = list?.entries.some(row => row.scheduledTime) ?? false;
  const pdf = startPdf(documents, classId);
  const orderDoc = documents.find(doc => doc.classId === classId && doc.type === 'START_LIST');
  const close = () => { if (onBack) { onBack(); return; } setSelectedEventId(entry?.eventId || null); };
  const Heading = embedded ? 'h3' : 'h1';
  const query = search.trim().toLocaleLowerCase();
  const rows = list?.entries.flatMap(row => {
    const rider = rosterTrackedVersions?.has(list.id) ? row.rider : (canonicalNames.get(`start:${list.id}:${row.position}`) ?? row.rider);
    const matches = `${row.horse} ${row.rider} ${rider} ${row.category || ''} ${labels.category(row.category).name} ${labels.category(row.category).short} ${row.club || ''} ${labels.club(row.club).name} ${labels.club(row.club).short} ${startEntryLabel(row)} ${row.scheduledTime || ''}`.toLocaleLowerCase().includes(query);
    return matches ? [{ ...row, rider }] : [];
  }) || [];
  const downloadUrl = pdf ? `${pdf.fileUrl}${pdf.fileUrl.includes('?') ? '&' : '?'}download=${encodeURIComponent(`Listado-${entry?.number || classId}.pdf`)}` : '';
  return <section className={embedded ? '@container bg-white text-neutral-900 rounded-2xl border border-neutral-200/80 shadow-xs p-4 sm:p-6' : 'min-h-[calc(100vh-64px)] bg-[#f4f6f8] text-neutral-900 py-5 sm:py-6'} aria-label="Listado de la prueba">
    <div className={embedded ? '@container' : 'equidate-container @container'}>
      {!hideBack && <button onClick={close} className="inline-flex items-center gap-2 min-h-11 text-sm font-semibold text-[#123E59]"><ArrowLeft size={18} />{embedded ? 'Volver a las pruebas de la jornada' : 'Volver al concurso'}</button>}
      <div className={embedded ? '' : 'mt-4 bg-white border border-neutral-200/80 rounded-2xl p-4 sm:p-6 shadow-xs'}>
      {startListsError ? <div role="alert" className="py-8">{startListsError}<button className="underline ml-2 min-h-11" onClick={() => void refreshData()}>Reintentar</button></div> : !entry || (!list && !orderDoc) ? <p className="py-8">Este listado no está publicado.</p> : !list && orderDoc ? <>
        <div className="my-4 flex flex-wrap items-center gap-2">
          <ClassViewSelector classId={classId} current="start-list" onOpen={onOpenClassView} />
          <ClassShareButton view="start-list" classId={classId} event={event} />
        </div>
        <DocumentViewer document={orderDoc} mode="inline" />
      </> : list && <PublicListZoom>
        {!embedded && <p className="text-sm text-neutral-500 mt-6 break-words">{event?.name} · {entry.date.split('-').reverse().join('/')} · {arenas.find(a => a.id === entry.arenaId)?.name}</p>}
        <div className="flex items-start justify-between gap-3 mt-2">
          <div className="min-w-0"><p className="text-xs font-bold uppercase tracking-wider text-[#A61E4D]">Prueba {entry.number}</p><Heading className="font-display text-2xl font-bold text-[#123E59] break-words">{entry.name}</Heading></div>
          {pdf && <a href={downloadUrl} download aria-label="Descargar listado en PDF" title="Descargar listado en PDF" className="shrink-0 min-w-11 min-h-11 inline-flex items-center justify-center rounded-lg border border-neutral-200 text-[#123E59]"><Download size={20} /></a>}
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <ClassViewSelector classId={classId} current="start-list" onOpen={onOpenClassView} />
          <ClassShareButton view="start-list" classId={classId} event={event} />
        </div>
        <h2 className="font-semibold mt-5">Orden de ingreso <span className="text-neutral-500 font-normal">· {list.entries.length} participantes</span></h2>
        <label className="flex items-center gap-2 border border-neutral-200 rounded-lg px-3 mt-5 mb-3"><Search size={18} className="text-neutral-400" /><input aria-label="Buscar jinete, caballo, categoría, club u horario" value={search} onChange={e => setSearch(e.target.value)} placeholder="Buscar jinete, caballo, categoría o club" className="min-h-11 w-full min-w-0 bg-transparent text-sm outline-none" /></label>
        <StartListHeader showTime={showTime} />
        <StartListRows entries={rows} showTime={showTime} sponsors={sponsors} />
        {!list.entries.length && <p className="py-8 text-neutral-500">Listado publicado sin participantes.</p>}
        {!!list.entries.length && !rows.length && <p className="py-8 text-neutral-500">No hay coincidencias.</p>}
      </PublicListZoom>}
      </div>
      {!embedded && (
        <SponsorSection
          slot="listings_footer"
          eventId={entry?.eventId}
          hideGlobalSponsors={events.find(e => e.id === entry?.eventId)?.hideGlobalSponsors}
        />
      )}
    </div>
  </section>;
}
