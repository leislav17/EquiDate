import React, { useState, useCallback } from 'react';
import { EquestrianEvent } from '../../types/equestrian';
import { useEquestrian } from '../../context/EquestrianContext';
import { formatDateRange } from '../../utils/dateUtils';
import { GeneralInfoSection } from './sections/GeneralInfoSection';
import { ScheduleSection } from './sections/ScheduleSection';
import { ExternalLiveResults } from './ExternalLiveResults';
import { ChampionshipResultsAdmin } from './ChampionshipResultsAdmin';
import { DocumentWorkspace } from './DocumentWorkspace';
import { TransmissionSection } from './sections/TransmissionSection';
import { ImportantInfoSection } from './sections/ImportantInfoSection';
import { EventSponsorsSection } from './sections/EventSponsorsSection';
import {
  ArrowLeft,
  ExternalLink,
  AlertCircle,
  Award,
  CalendarDays,
  FileText,
  Info,
  Handshake,
  Radio,
  Settings,
  Trophy,
  type LucideIcon,
} from 'lucide-react';

export type AdminTab = 'general' | 'schedule' | 'documents' | 'transmission' | 'live' | 'info' | 'sponsors' | 'championships';

interface AdminEventEditorProps {
  eventId: string | 'new';
  onBack: () => void;
  onSelectEvent: (id: string) => void;
}

export const AdminEventEditor: React.FC<AdminEventEditorProps> = ({
  eventId,
  onBack,
  onSelectEvent,
}) => {
  const {
    getEventById,
    updateEvent,
    deleteEvent,
    setSelectedEventId,
    setActiveView,
    isLoading
  } = useEquestrian();

  const isNew = eventId === 'new';
  const event = !isNew ? getEventById(eventId) || null : null;

  // Active Tab: read from URL if available, default to 'general'
  const [activeTab, setActiveTabState] = useState<AdminTab | null>(() => {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      if (eventId === 'new') return 'general';
      const legacy = params.get('tab');
      const tabParam = (legacy === 'start-lists' || legacy === 'results' ? 'documents' : legacy) as AdminTab | null;
      if (tabParam && ['general', 'schedule', 'documents', 'transmission', 'live', 'info', 'sponsors', 'championships'].includes(tabParam)) {
        return tabParam;
      }
    }
    return isNew ? 'general' : null;
  });

  const [isDirty, setIsDirty] = useState(false);
  const [isWorking, setIsWorking] = useState(false);
  const [showUnsavedPrompt, setShowUnsavedPrompt] = useState(false);
  const [pendingAction, setPendingAction] = useState<(() => void) | null>(null);
  const [statusBusy, setStatusBusy] = useState(false);

  // Set active tab with URL sync
  const setActiveTab = useCallback(
    (tab: AdminTab | null) => {
      const doSwitch = () => {
        setActiveTabState(tab);
        setIsDirty(false);
        if (typeof window !== 'undefined' && eventId !== 'new') {
          const params = new URLSearchParams(window.location.search);
          if (tab) params.set('tab', tab);
          else params.delete('tab');
          const search = params.toString();
          window.history.replaceState({}, '', `${window.location.pathname}${search ? '?' + search : ''}${window.location.hash}`);
        }
      };

      if (isDirty) {
        setPendingAction(() => doSwitch);
        setShowUnsavedPrompt(true);
      } else {
        doSwitch();
      }
    },
    [isDirty, eventId]
  );

  const handleBack = useCallback(() => {
    if (isDirty) {
      setPendingAction(() => onBack);
      setShowUnsavedPrompt(true);
    } else {
      onBack();
    }
  }, [isDirty, onBack]);

  const handlePreviewPublic = () => {
    if (!event) return;
    setSelectedEventId(event.id);
    setActiveView('public');
  };

  const handlePublicationChange = async (status: EquestrianEvent['status']) => {
    if (!event || status === event.status || isDirty || isWorking || statusBusy) return;
    setStatusBusy(true);
    try {
      await updateEvent(event.id, { status });
    } catch (err) {
      window.alert((err as Error).message || 'No se pudo cambiar el estado.');
    } finally {
      setStatusBusy(false);
    }
  };

  const handleDeleteEvent = async (id: string) => {
    await deleteEvent(id);
    onBack();
  };

  const handleSavedEvent = (savedId: string) => {
    setIsDirty(false);
    if (isNew) {
      onSelectEvent(savedId);
    }
  };

  if (!isNew && !event && isLoading) return <p role="status" className="p-6">Cargando concurso…</p>;

  if (!isNew && !event && !isLoading) {
    return (
      <div className="equidate-container py-12 text-center">
        <p className="text-neutral-600 font-semibold mb-4">
          Concurso no encontrado o eliminado.
        </p>
        <button
          type="button"
          onClick={onBack}
          className="px-4 py-2 bg-[#123E59] text-white rounded-xl text-xs sm:text-sm font-bold cursor-pointer"
        >
          ← Volver al listado
        </button>
      </div>
    );
  }

  const isPublished = event?.status === 'published';
  const supportsLive = !!event && (!event.discipline || event.discipline === 'jumping');
  const visibleTab = (activeTab === 'live' || activeTab === 'championships') && !supportsLive ? null : activeTab;

  const sections: Array<{ id: AdminTab; label: string; icon: LucideIcon }> = [
    { id: 'general', label: 'Información general', icon: Settings },
    { id: 'info', label: 'Información importante', icon: Info },
    { id: 'schedule', label: 'Jornadas y pruebas', icon: CalendarDays },
    { id: 'documents', label: 'Documentos', icon: FileText },
    ...(supportsLive ? [{ id: 'live', label: 'Resultados en vivo', icon: Award } as const, { id: 'championships', label: 'Campeonatos', icon: Trophy } as const] : []),
    { id: 'transmission', label: 'Transmisión', icon: Radio },
    { id: 'sponsors', label: 'Sponsors', icon: Handshake },
  ];

  return (
    <div className="w-full bg-[#f8fafc] min-h-[calc(100vh-64px)] pb-16">
      <div className={`equidate-container py-5 sm:py-6 space-y-4${visibleTab === 'live' ? ' equidate-live-workspace' : ''}`}>
        {/* ======================================================== */}
        {/* ENCABEZADO DEDICADO DEL CONCURSO                         */}
        {/* ======================================================== */}
        <div className="bg-white border border-neutral-200/90 rounded-2xl p-4 shadow-xs space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <button
              type="button"
              disabled={isWorking} onClick={handleBack}
              className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-bold text-[#123E59] hover:underline cursor-pointer group"
            >
              <ArrowLeft className="w-4 h-4 group-hover:-translate-x-0.5 transition-transform" />
              <span>Volver a concursos</span>
            </button>

            {event && (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={isWorking || statusBusy || isDirty} onClick={handlePreviewPublic}
                  className="inline-flex items-center gap-1.5 px-3 min-h-11 text-xs font-bold text-neutral-700 hover:text-neutral-900 bg-neutral-100 hover:bg-neutral-200 rounded-xl transition-colors cursor-pointer"
                  title="Ver en la vista pública"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>Ver público</span>
                </button>

                <div
                  role="group"
                  aria-label="Estado de publicación"
                  title={isDirty ? 'Guardá los cambios antes de cambiar la publicación' : undefined}
                  className="flex shrink-0 items-center rounded-lg bg-neutral-200/90 p-0.5 font-bold"
                >
                  {([
                    ['published', 'Publicado'],
                    ['draft', 'Borrador'],
                  ] as const).map(([status, label]) => {
                    const selected = status === (isPublished ? 'published' : 'draft');
                    return (
                      <button
                        key={status}
                        type="button"
                        aria-pressed={selected}
                        disabled={statusBusy || isDirty || isWorking}
                        onClick={() => void handlePublicationChange(status)}
                        className={`flex items-center min-h-10 gap-1.5 px-2 sm:px-3 rounded-md transition-colors whitespace-nowrap text-sm uppercase cursor-pointer disabled:cursor-not-allowed disabled:opacity-60 ${
                          selected ? 'bg-[#123E59] text-white shadow-xs' : 'text-neutral-600 hover:text-neutral-900'
                        }`}
                      >
                        {label}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          <div>
            {isNew && (
              <span className="inline-block mb-1 text-[10px] font-black uppercase px-2 py-0.5 rounded tracking-wider bg-neutral-200 text-neutral-700">
                NUEVO
              </span>
            )}

            <h1 className="font-display text-xl sm:text-2xl font-black text-neutral-900 tracking-tight leading-tight break-words">
              {event ? event.name : 'Crear Nuevo Concurso'}
            </h1>

            <p className="text-xs sm:text-sm text-neutral-500 font-medium mt-1">
              {event
                ? `${formatDateRange(event.startDate, event.endDate)} · ${event.venue}${
                    event.city ? ` · ${event.city}` : ''
                  }`
                : 'Completá los datos principales para crear el concurso y luego podrás cargar pruebas, documentos y transmisión.'}
            </p>
          </div>
        </div>

        <div className="space-y-4">
          {!isNew && !visibleTab && (
            <section aria-labelledby="competition-sections-title">
              <h2 id="competition-sections-title" className="mb-3 font-bold text-[#123E59]">Secciones del concurso</h2>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {sections.map(({ id, label, icon: Icon }) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setActiveTab(id)}
                    className="bg-white border border-neutral-200 rounded-xl p-5 text-left flex items-center gap-3 hover:border-[#123E59] min-h-20 text-[#123E59] font-bold"
                  >
                    <Icon aria-hidden="true" className="w-6 h-6 shrink-0" />
                    <span className="min-w-0 break-words">{label}</span>
                  </button>
                ))}
              </div>
            </section>
          )}
          {!isNew && visibleTab && (
            <button
              type="button"
              disabled={isWorking}
              onClick={() => setActiveTab(null)}
              className="inline-flex min-h-11 items-center gap-1.5 text-xs sm:text-sm font-bold text-[#123E59] hover:underline disabled:opacity-60 cursor-pointer"
            >
              <ArrowLeft aria-hidden="true" className="w-4 h-4" />
              Volver a las secciones
            </button>
          )}
          {visibleTab && <div className="min-w-0">
          {visibleTab === 'general' && (
            <GeneralInfoSection
              event={event}
              onSaved={handleSavedEvent}
              onDeleteEvent={event ? handleDeleteEvent : undefined}
              onDirtyChange={setIsDirty}
            />
          )}

          {activeTab === 'schedule' && event && (
            <ScheduleSection event={event} />
          )}

          {activeTab === 'documents' && event && (
            <DocumentWorkspace key={event.id} event={event} onDirtyChange={setIsDirty} onBusyChange={setIsWorking} />
          )}

          {visibleTab === 'championships' && event && (
            <ChampionshipResultsAdmin key={event.id} eventId={event.id} onDirtyChange={setIsDirty} onBusyChange={setIsWorking} />
          )}

          {visibleTab === 'live' && event && (
            <ExternalLiveResults key={event.id} eventId={event.id} eventName={event.name}
              onBack={() => setActiveTab(null)} />
          )}

          {activeTab === 'transmission' && event && (
            <TransmissionSection event={event} />
          )}

          {activeTab === 'info' && event && (
            <ImportantInfoSection event={event} onDirtyChange={setIsDirty} />
          )}

          {activeTab === 'sponsors' && event && (
            <EventSponsorsSection event={event} onDirtyChange={setIsDirty} />
          )}

          </div>}
        </div>
      </div>

      {/* Modal para advertir sobre cambios sin guardar */}
      {showUnsavedPrompt && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white rounded-2xl max-w-sm w-full p-5 shadow-2xl border border-neutral-200 space-y-4">
            <div className="flex items-center gap-2.5 text-amber-600">
              <AlertCircle className="w-5 h-5 text-amber-600 shrink-0" />
              <h3 className="font-display font-black text-base text-neutral-900">
                Cambios sin guardar
              </h3>
            </div>
            <p className="text-xs text-neutral-600">
              Tenés modificaciones sin guardar en esta sección. ¿Querés descartar los cambios y continuar?
            </p>
            <div className="flex items-center justify-end gap-2 pt-2 border-t border-neutral-100">
              <button
                type="button"
                onClick={() => {
                  setShowUnsavedPrompt(false);
                  setPendingAction(null);
                }}
                className="px-3 min-h-11 text-xs font-bold text-neutral-600 hover:text-neutral-900 cursor-pointer"
              >
                Seguir editando
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowUnsavedPrompt(false);
                  setIsDirty(false);
                  if (pendingAction) {
                    pendingAction();
                    setPendingAction(null);
                  }
                }}
                className="px-3.5 py-1.5 bg-red-600 hover:bg-red-700 text-white text-xs font-bold rounded-lg transition-colors cursor-pointer"
              >
                Descartar cambios
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
