import { useCallback, useEffect, useState } from 'react';
import { ArrowLeft, Award, Bell, ChevronRight, History } from 'lucide-react';
import { useEquestrian } from '../../context/EquestrianContext';
import type { DocumentType, EquestrianEvent } from '../../types/equestrian';
import { getDaysBetween, formatDayHeader } from '../../utils/dateUtils';
import { filterAdminDocuments } from '../../utils/adminDocuments';
import { formatClassSchedule, sortArenas, sortClasses } from '../../utils/schedule';
import { DocumentManagerModal } from './DocumentManagerModal';
import { StartListManager } from './StartListManager';
import { ResultsManager } from './ResultsManager';

type DocumentView = 'files' | 'structured';
type StructuredType = 'START_LIST' | 'RESULT';
const structuredOptions = [
  { type: 'START_LIST', title: 'Órdenes de ingreso', icon: Bell },
  { type: 'RESULT', title: 'Resultados', icon: Award },
] as const;
const emptyFilters = { search: '', type: '' as DocumentType | '', date: '', classId: '' };
const PAGE_SIZE = 12;

export function DocumentWorkspace({ event, onDirtyChange, onBusyChange }: { event: EquestrianEvent; onDirtyChange?: (dirty: boolean) => void; onBusyChange?: (busy: boolean) => void }) {
  const { classes, documents, arenas, startHeads, resultHeads, startListsError, resultsError } = useEquestrian();
  const [view, setView] = useState<DocumentView>('files');
  const [structuredType, setStructuredType] = useState<StructuredType | null>(null);
  const [filters, setFilters] = useState({ files: emptyFilters, structured: emptyFilters });
  const { search, type, date, classId } = filters[view];
  const [upload, setUpload] = useState(false);
  const [page, setPage] = useState(1);
  const updateFilters = (patch: Partial<typeof emptyFilters>) => {
    setFilters(all => ({ ...all, [view]: { ...all[view], ...patch } }));
    setPage(1);
  };
  const openView = (nextView: DocumentView) => {
    setPage(1);
    setView(nextView);
    setStructuredType(null);
  };
  const [action, setAction] = useState<{ type: 'START_LIST' | 'RESULT'; classId?: string; mode: 'import' | 'manage' } | null>(null);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => { onDirtyChange?.(dirty); }, [dirty, onDirtyChange]);
  useEffect(() => { onBusyChange?.(busy); }, [busy, onBusyChange]);
  useEffect(() => () => { onDirtyChange?.(false); onBusyChange?.(false); }, [onDirtyChange, onBusyChange]);
  const dirtyChanged = useCallback((value: boolean) => setDirty(value), []);
  const closeAction = () => {
    if (busy) return;
    if (dirty && !window.confirm('¿Descartar los cambios sin guardar y volver al listado?')) return;
    setDirty(false);
    setAction(null);
  };
  const arenaOrder = new Map(sortArenas(arenas.filter(arena => arena.eventId === event.id)).map((arena, index) => [arena.id, index]));
  const eventClasses = sortClasses(classes.filter(c => c.eventId === event.id)).sort((a, b) =>
    a.date.localeCompare(b.date) || (arenaOrder.get(a.arenaId) ?? Infinity) - (arenaOrder.get(b.arenaId) ?? Infinity));
  const classById = new Map(eventClasses.map(entry => [entry.id, entry]));
  const visibleClasses = eventClasses.filter(c => !date || c.date === date);
  const showStructured = view === 'structured';
  const selectedKind = structuredOptions.find(option => option.type === structuredType);
  const { files, structured } = filterAdminDocuments(event.id, documents, eventClasses, startHeads, resultHeads, { search, type: showStructured ? structuredType ?? '' : type, date, classId });
  const total = showStructured ? structured.length : files.length;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const currentPage = Math.min(page, pages);
  const offset = (currentPage - 1) * PAGE_SIZE;
  const pageFiles = showStructured ? [] : files.slice(offset, offset + PAGE_SIZE);
  const pageStructured = showStructured ? structured.slice(offset, offset + PAGE_SIZE) : [];
  const structuredSections = new Map<string, { title: string; items: typeof pageStructured }>();
  for (const item of pageStructured) {
    const entry = classById.get(item.classId);
    if (!entry) continue;
    const key = `${entry.date}:${entry.arenaId}`;
    const group = structuredSections.get(key) ?? {
      title: `${formatDayHeader(entry.date).fullFormatted} · ${arenas.find(arena => arena.id === entry.arenaId)?.name || 'Pista'}`,
      items: [],
    };
    group.items.push(item);
    structuredSections.set(key, group);
  }
  const card = 'bg-white border border-neutral-200/90 rounded-2xl p-4 sm:p-5 shadow-xs';
  const control = 'block w-full min-w-0 min-h-11 mt-1 px-3 border border-neutral-300 rounded-lg bg-white text-sm';
  const label = (id: string) => {
    const entry = classById.get(id);
    return entry ? `${entry.date} · Prueba ${entry.number} · ${entry.name} · ${arenas.find(a => a.id === entry.arenaId)?.name || 'Pista'}` : id;
  };
  const selectKind = (kind: StructuredType | null) => {
    setStructuredType(kind);
    updateFilters(emptyFilters);
  };
  if (action) return <div className="space-y-3 min-w-0">
    <button className="min-h-11 px-3 border border-neutral-300 rounded-lg text-sm font-semibold text-[#123E59]" disabled={busy} onClick={closeAction}>{showStructured ? 'Volver a datos estructurados e historial' : 'Volver a documentos'}</button>
    {dirty && <p className="text-xs text-neutral-500">Guardá o descartá los cambios antes de volver.</p>}
    {action.type === 'START_LIST' ? <StartListManager key={`${action.mode}:${action.classId || ''}`} eventId={event.id} mode={action.mode} classId={action.classId} onDirtyChange={dirtyChanged} onBusyChange={setBusy} />
      : <ResultsManager key={`${action.mode}:${action.classId || ''}`} eventId={event.id} mode={action.mode} classId={action.classId} onDirtyChange={dirtyChanged} onBusyChange={setBusy} />}
  </div>;
  return <section className="space-y-4 min-w-0">
    {showStructured && <button type="button" className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-[#123E59] hover:underline" onClick={() => structuredType ? selectKind(null) : openView('files')}>
      <ArrowLeft aria-hidden="true" className="size-4" /> {structuredType ? 'Volver a tipos de listado' : 'Volver a documentos'}
    </button>}
    <div className="flex flex-wrap justify-between items-center gap-3">
      <h2 className="text-xl font-bold text-[#123E59]">{showStructured ? selectedKind?.title ?? 'Datos estructurados e historial' : 'Documentos'}</h2>
      {(!showStructured || structuredType) && <div className="flex flex-wrap gap-2">
        {!showStructured && <button type="button" className="min-h-11 px-3 rounded-lg bg-[#123E59] text-white text-sm font-semibold" onClick={() => setUpload(true)}>Cargar archivo</button>}
        {structuredType && showStructured ? (
          <button type="button" className="min-h-11 px-3 border border-neutral-300 rounded-lg bg-white text-sm font-semibold text-[#123E59]" onClick={() => setAction({ type: structuredType, mode: 'import' })}>Importar JSON</button>
        ) : <select aria-label="Importar JSON" className="min-h-11 max-w-full px-3 border border-neutral-300 rounded-lg bg-white text-sm font-semibold text-[#123E59]" value="" onChange={e => {
          const type = e.target.value;
          if (type === 'START_LIST' || type === 'RESULT') setAction({ type, mode: 'import' });
        }}>
          <option value="" disabled>Importar JSON…</option><option value="START_LIST">Órdenes de ingreso</option><option value="RESULT">Resultados</option>
        </select>}
      </div>}
    </div>
    {showStructured && !structuredType ? (
      <div aria-label="Elegí qué querés administrar" className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {structuredOptions.map(({ type, title, icon: Icon }) => <button
          key={type} type="button" onClick={() => selectKind(type)}
          className="bg-white border border-neutral-200 rounded-xl p-5 text-left flex items-center gap-3 hover:border-[#123E59] min-h-20 text-[#123E59] font-bold"
        >
          <Icon aria-hidden="true" className="size-6 shrink-0" /> {title}
        </button>)}
      </div>
    ) : <>
    <div className={card + ' grid sm:grid-cols-2 gap-3'}>
      <label className="text-xs font-semibold sm:col-span-2">{showStructured ? 'Buscar datos estructurados' : 'Buscar documentos'}
        <input type="search" value={search} onChange={e => updateFilters({ search: e.target.value })} className={control} placeholder="Nombre, jornada o prueba" />
      </label>
      {!showStructured && <label className="text-xs font-semibold">Tipo de documento
        <select value={type} onChange={e => updateFilters({ type: e.target.value as DocumentType | '' })} className={control}>
          <option value="">Todos los tipos</option><option value="PROGRAM">Anteprogramas</option><option value="REGULATION">Reglamentos</option><option value="START_LIST">Órdenes de ingreso</option><option value="RESULT">Resultados</option><option value="OTHER">Otros documentos</option>
        </select>
      </label>}
      <label className="text-xs font-semibold">Jornada
        <select value={date} onChange={e => updateFilters({ date: e.target.value, classId: '' })} className={control}>
          <option value="">Todas las jornadas</option>{getDaysBetween(event.startDate, event.endDate).map(day => <option key={day} value={day}>{formatDayHeader(day).fullFormatted}</option>)}
        </select>
      </label>
      <label className="text-xs font-semibold sm:col-span-2">Prueba
        <select value={classId} onChange={e => updateFilters({ classId: e.target.value })} className={control}>
          <option value="">Todas las pruebas</option>{visibleClasses.map(c => <option key={c.id} value={c.id}>{label(c.id)}</option>)}
        </select>
      </label>
      {(search || type || date || classId) && <button className="min-h-11 text-sm text-[#123E59] underline sm:col-span-2" onClick={() => updateFilters(emptyFilters)}>Restablecer filtros</button>}
    </div>
    {showStructured && (startListsError || resultsError) && <p role="alert" className="text-sm text-red-700">{startListsError || resultsError}</p>}
    {showStructured && pageStructured.length > 0 && <div className="space-y-5">
      {[...structuredSections].map(([key, { title, items }]) => <section key={key} className="space-y-3">
        <h3 className="text-sm font-bold text-[#123E59]">{title}</h3>
        {items.map(item => {
          const entry = classById.get(item.classId)!;
          const scheduleLabel = formatClassSchedule(entry);
          const number = entry.number.trim();
          return <article key={item.classId} className="rounded-xl border border-neutral-200 bg-white p-4 sm:p-5 shadow-2xs">
            <div className="flex gap-3 sm:gap-5 min-w-0">
              {scheduleLabel && <span className="text-[#123E59] text-sm font-bold shrink-0 pt-0.5">{scheduleLabel}</span>}
              <div className="min-w-0">
                <p className="text-xs uppercase font-bold tracking-wider text-[#A61E4D] break-words">{!number ? 'Prueba' : /^prueba/i.test(number) ? number : `Prueba ${number}`}</p>
                <h4 className="font-display font-bold text-lg text-[#123E59] break-words">{entry.name}</h4>
                {entry.description && <p className="text-sm text-neutral-500 mt-1 break-words">{entry.description}</p>}
                {!item.published && <p className="text-xs text-neutral-500 mt-1">Sin publicación · historial conservado</p>}
              </div>
            </div>
            <div className="mt-3 flex justify-end">
              <button type="button" aria-label={`Administrar ${entry.name}, prueba ${number}`} className="min-h-11 rounded-lg bg-[#123E59] px-4 text-sm font-semibold text-white" onClick={() => setAction({ type: item.type, classId: item.classId, mode: 'manage' })}>Administrar</button>
            </div>
          </article>;
        })}
      </section>)}
    </div>}
    {!showStructured && pageFiles.length > 0 && <div className={card + ' min-w-0'}>
      <DocumentManagerModal isOpen embedded event={event} onClose={() => {}} visibleIds={pageFiles.map(d => d.id)} />
    </div>}
    {!total && <p className={card + ' text-sm text-neutral-500'}>{showStructured
      ? 'No hay listados de este tipo para los filtros seleccionados.'
      : 'No hay archivos para estos filtros. Podés cargar un archivo o gestionar los datos estructurados.'}</p>}
    {pages > 1 && <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
      <span>Página {currentPage} de {pages} · {total} {showStructured ? 'registros' : 'archivos'}</span><div className="flex gap-2">
        <button disabled={currentPage === 1} onClick={() => setPage(currentPage - 1)} className="min-h-11 px-3 border border-neutral-300 rounded-lg disabled:opacity-40">Anterior</button>
        <button disabled={currentPage === pages} onClick={() => setPage(currentPage + 1)} className="min-h-11 px-3 border border-neutral-300 rounded-lg disabled:opacity-40">Siguiente</button>
      </div></div>}
    </>}
    {!showStructured && <button
      type="button"
      onClick={() => openView('structured')}
      className={card + ' flex w-full items-center gap-3 text-left font-bold text-[#123E59] hover:border-[#123E59]'}
    >
      <History aria-hidden="true" className="size-5 shrink-0" />
      <span className="flex-1">Gestionar datos estructurados e historial</span>
      <ChevronRight aria-hidden="true" className="size-4 shrink-0" />
    </button>}
    {!showStructured && upload && <DocumentManagerModal isOpen uploadOnly event={event} initialDate={date} initialClassId={classId} onClose={() => setUpload(false)} />}
  </section>;
}
