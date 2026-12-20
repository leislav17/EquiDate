import { CompetitionLabelsProvider } from './components/CompetitionLabels';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { TransmissionPage } from './components/public/Transmission';
import { EquestrianProvider, useEquestrian } from './context/EquestrianContext';
import { Header } from './components/common/Header';
import { RefreshCw } from 'lucide-react';
import { CompetitionList } from './components/public/CompetitionList';
import { CompetitionDetail } from './components/public/CompetitionDetail';
import { AdminDashboard } from './components/admin/AdminDashboard';
import { AdminLogin } from './components/admin/AdminLogin';
import { ExternalAccount } from './components/admin/ExternalAccount';
import { DedicatedDocumentView } from './components/viewer/DedicatedDocumentView';
import { StartListView } from './components/public/StartListView';
import { ResultsView } from './components/public/ResultsView';
import { LiveResultsView } from './components/public/LiveResultsView';
import { UsefulInfo } from './components/public/UsefulInfo';
import { RiderSearch } from './components/public/RiderSearch';
import { RosterEditorWorkspace } from './components/admin/RosterEditorWorkspace';
import { RegistryManager } from './components/admin/RegistryManager';
import { SponsorsPage } from './components/public/SponsorsPage';
import { useNavigationScroll } from './hooks/useNavigationSession';
import { trackPage } from './lib/analytics';
import { disciplineLabels, listDiscipline } from './utils/disciplines';
import { eventPath, isCatalogRoute, resourceHash, resourceSuffix } from './utils/navigation';
import { resolveShareTitle } from './utils/shareMetadata';
import { createPublicRefresh, PUBLIC_REFRESH_EVENT, watchPublicPullToRefresh } from './utils/publicRefresh';

const AppContent: React.FC = () => {
  const {
    activeView,
    events,
    documents,
    classes,
    days,
    routeNotFound,
    routeLocation,
    setSelectedEventId,
    selectedEventId,
    viewingDocumentId,
    isAdmin,
    session,
    logoutAdmin,
    isAuthLoading,
    isLoading,
    isCatalogLoading,
    dataError,
    refreshError,
    refreshData: refreshVisibleData,
    isBackendConnected
  } = useEquestrian();

  const hash = resourceHash(routeLocation);
  const catalogPending = isCatalogRoute(routeLocation) ? isCatalogLoading : isLoading;
  const discipline = listDiscipline(routeLocation.pathname);
  const usefulInfo = routeLocation.pathname.replace(/\/+$/, '') === '/informacion-util';
  const usefulAdmin = routeLocation.pathname.replace(/\/+$/, '') === '/admin/informacion-util';
  const riderSearch = routeLocation.pathname.replace(/\/+$/, '') === '/buscar/jinetes';
  const riderAdmin = routeLocation.pathname.replace(/\/+$/, '') === '/admin/jinetes';
  const sponsorsPage = routeLocation.pathname.replace(/\/+$/, '') === '/sponsors';
  const transmissionId = hash.startsWith('#transmission/') ? hash.slice(14) : null;
  const startListId = hash.startsWith('#start-list/') ? hash.slice(12) : null;
  const resultsId = hash.startsWith('#results/') ? hash.slice(9) : null;
  const championshipLiveId = hash.startsWith('#championship-live-results/') ? hash.slice('#championship-live-results/'.length) : null;
  const liveResultsId = hash.startsWith('#live-results/') ? hash.slice(14) : championshipLiveId;

  const publicScreen = activeView === 'public';
  const [isUpdating, setIsUpdating] = useState(false);
  const refreshOptions = useRef({ publicScreen, catalogPending, isBackendConnected, refreshVisibleData });
  useEffect(() => {
    refreshOptions.current = { publicScreen, catalogPending, isBackendConnected, refreshVisibleData };
  }, [publicScreen, catalogPending, isBackendConnected, refreshVisibleData]);
  const canRefresh = useMemo(() => () => {
    const current = refreshOptions.current;
    return current.publicScreen && current.isBackendConnected && !current.catalogPending && !document.hidden;
  }, []);
  const requestRefresh = useMemo(() => createPublicRefresh(
    () => refreshOptions.current.refreshVisibleData(),
    canRefresh,
    () => window.dispatchEvent(new Event(PUBLIC_REFRESH_EVENT)),
  ), [canRefresh]);
  useEffect(() => {
    if (!publicScreen) return;
    return watchPublicPullToRefresh(document, window, () => {
      const pending = requestRefresh();
      if (!pending) return;
      setIsUpdating(true);
      void pending.then(() => setIsUpdating(false), () => setIsUpdating(false));
    }, canRefresh);
  }, [publicScreen, requestRefresh, canRefresh]);

  const validResource = resultsId || startListId || liveResultsId ? classes.some(c => c.id === (resultsId || startListId || liveResultsId) && c.eventId === selectedEventId)
    : viewingDocumentId ? documents.some(d => d.id === viewingDocumentId && d.eventId === selectedEventId)
    : transmissionId ? days.some(d => d.id === transmissionId.split('/')[0] && d.eventId === selectedEventId) : true;
  const scrollKey = selectedEventId && validResource ? `view:${selectedEventId}:${hash || 'overview'}` : null;
  useNavigationScroll(scrollKey, !isLoading && !dataError && activeView === 'public', routeLocation.pathname + routeLocation.hash);

  useEffect(() => {
    // Wait for the route to resolve; loading/auth refreshes are not pageviews.
    if (catalogPending || dataError || isAuthLoading || activeView === 'admin') return;
    const entry = classes.find(entry => entry.id === (startListId || resultsId || liveResultsId));
    const doc = documents.find(doc => doc.id === viewingDocumentId);
    const day = days.find(day => day.id === transmissionId?.split('/')[0]);
    const event = events.find(event => event.id === (entry?.eventId || doc?.eventId || day?.eventId || selectedEventId));
    if (event?.slug && (routeLocation.pathname !== eventPath(event) + resourceSuffix(hash) ||
      routeLocation.hash || new URLSearchParams(routeLocation.search).has('event'))) return;
    const screen = usefulInfo ? 'Información útil' : sponsorsPage ? 'Sponsors EquiDate' : riderSearch ? 'Buscar jinetes' : viewingDocumentId ? doc?.name || 'Documento no encontrado'
      : championshipLiveId ? 'Resultados campeonato en vivo' : liveResultsId ? 'Resultados en vivo' : resultsId ? 'Resultados' : startListId ? 'Orden de ingreso'
      : transmissionId ? 'Transmisión' : routeNotFound ? 'Concurso no encontrado' : discipline && discipline !== 'jumping' && !event ? disciplineLabels[discipline] : 'Concursos';
    const title = event ? `${screen === 'Concursos' ? '' : screen + ' · '}${event.name} · EquiDate` : `${screen} · EquiDate`;
    document.title = title;
    trackPage(window.location.href);
  }, [routeLocation, catalogPending, isAuthLoading, dataError, activeView, events, documents, classes, days, viewingDocumentId, startListId, resultsId, liveResultsId, championshipLiveId, transmissionId, selectedEventId, routeNotFound, hash, riderSearch, usefulInfo, sponsorsPage, discipline]);

  useEffect(() => {
    const ogTitleMeta = document.querySelector('meta[property="og:title"]');
    if (!ogTitleMeta) return;
    ogTitleMeta.setAttribute('content', resolveShareTitle(routeLocation, events));
  }, [routeLocation, events]);

  const refreshStatus = publicScreen && isUpdating ? (
    <div role="status" className="pointer-events-none fixed left-1/2 top-[calc(12px+env(safe-area-inset-top,0px))] z-[60] flex -translate-x-1/2 items-center gap-2 rounded-full border border-neutral-200 bg-white px-3 py-2 text-xs font-semibold text-[#123E59] shadow-sm">
      <RefreshCw size={15} aria-hidden="true" className="motion-safe:animate-spin" />
      Actualizando…
    </div>
  ) : null;

  // If a document is selected to be viewed, render ONLY the dedicated document view:
  // - No header "SALTO ECUESTRE / Concursos / Administración"
  // - No competition detail card
  // - No accordions
  // - 100% viewport space dedicated to the document
  if (viewingDocumentId && !isLoading && !dataError) {
    return <><DedicatedDocumentView documentId={viewingDocumentId} />{refreshStatus}</>;
  }

  return (
    <div className={`min-h-screen bg-neutral-50 text-neutral-900 flex flex-col font-sans selection:bg-neutral-900 selection:text-white overflow-x-clip ${transmissionId ? 'pb-12 lg:h-dvh lg:min-h-0 lg:pb-0' : 'pb-12'}`}>
      {/* Top Navigation Bar */}
      <Header unpinOnMobile={Boolean(transmissionId)} discipline={activeView === 'public' && !selectedEventId && !hash && !routeNotFound ? discipline : undefined} />

      {/* Main Content Router */}
      <main className={`flex-1 w-full min-w-0 ${transmissionId ? 'lg:flex lg:min-h-0 lg:flex-col' : ''}`}>
        {(dataError || refreshError) && (
          <div className="equidate-container pt-4">
            <div role="alert" className="p-4 bg-red-50 rounded-xl text-sm text-red-800">
              <p>{dataError || refreshError}</p>
              <button type="button" onClick={() => void refreshVisibleData()} className="mt-1 underline min-h-11">
                Reintentar
              </button>
            </div>
          </div>
        )}
        {usefulInfo ? <UsefulInfo /> : sponsorsPage ? <SponsorsPage /> : riderSearch ? <RiderSearch /> : liveResultsId ? (
          isLoading ? <p role="status" className="p-8 text-center">Cargando resultados…</p> : dataError ? null : <LiveResultsView key={hash} classId={liveResultsId} championshipOnly={!!championshipLiveId} />
        ) : resultsId ? (
          isLoading ? <p role="status" className="p-8 text-center">Cargando resultados…</p>
            : dataError ? null : <ResultsView key={resultsId} classId={resultsId} />
        ) : startListId ? (
          isLoading ? <p role="status" className="p-8 text-center">Cargando listado…</p>
            : dataError ? null : <StartListView key={startListId} classId={startListId} />
        ) : transmissionId ? (
          <TransmissionPage dayId={transmissionId} />
        ) : activeView === 'admin' ? (
          session?.user?.app_metadata?.equidate_external === true && !isAdmin ? (
            <ExternalAccount key={session.user.id} />
          ) : isAuthLoading ? (
            <div className="w-full min-h-[calc(100vh-64px)] flex items-center justify-center p-8 text-neutral-500 font-medium text-sm">
              <div className="w-5 h-5 border-2 border-[#123E59] border-t-transparent rounded-full animate-spin mr-3" />
              <span>Verificando acceso…</span>
            </div>
          ) : session?.user?.app_metadata?.equidate_roster_editor === true && !isAdmin ? (
            <RosterEditorWorkspace key={session.user.id} />
          ) : isAdmin ? (
            usefulAdmin ? <UsefulInfo admin /> : riderAdmin ? <RegistryManager /> : <AdminDashboard />
          ) : (
            <AdminLogin />
          )
        ) : catalogPending ? (
          <p role="status" className="p-8 text-center">Cargando concursos…</p>
        ) : dataError ? null : selectedEventId ? (
          <CompetitionDetail key={selectedEventId} />
        ) : routeNotFound ? (
          <section className="equidate-container py-12 text-center">
            <h1 className="text-xl font-bold text-[#123E59]">Concurso no encontrado</h1>
            <p className="my-4 text-neutral-600">Este enlace no corresponde a un concurso disponible.</p>
            <button onClick={() => setSelectedEventId(null)} className="min-h-11 px-4 bg-[#123E59] text-white rounded-lg">Volver a Concursos</button>
          </section>
        ) : (
          <CompetitionList key={discipline || 'jumping'} discipline={discipline || 'jumping'} />
        )}
      </main>

      {/* Discreet Minimal Footer */}
      <footer className={`mt-auto py-6 border-t border-neutral-200/80 text-center text-xs text-neutral-400 ${transmissionId ? 'lg:hidden' : ''}`}>
        <div className="equidate-container flex items-center justify-center">
          <p className="font-semibold text-neutral-600">
            EquiDate · Toda la información de tus concursos en un solo lugar
          </p>
        </div>
      </footer>
      {refreshStatus}
    </div>
  );
};

export default function App() {
  return (
    <CompetitionLabelsProvider>
      <EquestrianProvider><AppContent /></EquestrianProvider>
    </CompetitionLabelsProvider>
  );
}
