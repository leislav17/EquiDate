import { projectPublishedRosterNames, type RosterPublicationProjection, type PublishedRiderProfile } from '../utils/rosterPublication';
import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import { EquestrianEvent, DocumentItem, DocumentPage, EventStatus, CompetitionDay, CompetitionClass, CompetitionArena, CompetitionStream, SponsorItem, SponsorCategory } from '../types/equestrian';
import { supabase, isSupabaseConfigured, BUCKET_NAME, getStorageFileUrl } from '../lib/supabase';
import { sessionDataScope } from '../utils/navigationSession';
import { Session } from '@supabase/supabase-js';
import { documentAssociation, documentLabel, documentMovePath, isGeneralDocumentType } from '../utils/documents';
import { DEFAULT_TIME_ZONE, getYouTubeId } from '../utils/schedule';
import { getArgentinaDate } from '../utils/dateUtils';
import { StartHead, StartVersion, StartImport, reviewStartImport } from '../utils/startLists';
import { ResultVersion, ResultImport, reviewResultImport } from '../utils/results';
import { eventDiscipline } from '../utils/disciplines';
import { eventPath, eventReference, isAdminRoute, isCatalogRoute, navigate, navigateHash, readLocation, resolveEvent, resourceHash, resourceSuffix, subscribeNavigation } from '../utils/navigation';
import { normalizeSponsorCategoryName, safeSponsorUrl, sortSponsorCategories } from '../utils/sponsors';

export interface DocumentPageInput {
  file?: File | Blob;
  dataUrl: string;
  name: string;
  mimeType: string;
}

interface EquestrianContextType {
  routeNotFound: boolean;
  routeLocation: ReturnType<typeof readLocation>;
  resultHeads: StartHead[];
  resultVersions: ResultVersion[];
  resultsError: string | null;
  importResults: (batch: ResultImport[]) => Promise<void>;
  unpublishResults: (classId: string, revision: string) => Promise<void>;
  startHeads: StartHead[];
  startVersions: StartVersion[];
  rosterTrackedVersions: ReadonlySet<string> | null;
  publishedRiderProfiles: PublishedRiderProfile[];
  startListsError: string | null;
  importStartLists: (batch: StartImport[]) => Promise<void>;
  unpublishStartList: (classId: string, revision: string) => Promise<void>;
  events: EquestrianEvent[];
  days: CompetitionDay[];
  arenas: CompetitionArena[];
  streams: CompetitionStream[];
  arenaError: string | null;
  saveArena: (eventId: string, name: string, id?: string) => Promise<void>;
  deleteArena: (id: string) => Promise<void>;
  saveStream: (eventId: string, date: string, arenaId: string, url: string, timeZone: string) => Promise<void>;
  classes: CompetitionClass[];
  dataError: string | null;
  scheduleError: string | null;
  saveClass: (entry: Omit<CompetitionClass, 'id'> & { id?: string }) => Promise<void>;
  saveClasses: (entries: Array<Omit<CompetitionClass, 'id'>>) => Promise<void>;
  deleteClass: (id: string) => Promise<void>;
  reorderClasses: (orderedClasses: Array<{ id: string; order: number }>) => Promise<void>;
  reorderArenas: (orderedArenas: Array<{ id: string; order: number }>) => Promise<void>;
  documents: DocumentItem[];
  activeYear: number;
  setActiveYear: (year: number) => void;
  selectedMonth: number; // -2 for upcoming (default), -1 for all months, 0 to 11 for specific months
  setSelectedMonth: (month: number) => void;
  selectedEventId: string | null;
  setSelectedEventId: (id: string | null) => void;
  activeView: 'public' | 'admin';
  setActiveView: (view: 'public' | 'admin') => void;

  // Supabase Auth state
  session: Session | null;
  isAdmin: boolean;
  loginAdmin: (email: string, password: string) => Promise<{ success: boolean; error?: string }>;
  logoutAdmin: (destination?: 'public' | 'admin') => Promise<void>;

  // Loading & sync state
  isLoading: boolean;
  isCatalogLoading: boolean;
  refreshError: string | null;
  isAuthLoading: boolean;
  isBackendConnected: boolean;
  refreshData: () => Promise<void>;

  // Viewer state
  activeViewerDoc: DocumentItem | null;
  setActiveViewerDoc: (doc: DocumentItem | null) => void;
  viewingDocumentId: string | null;
  setViewingDocumentId: (id: string | null) => void;

  // Event actions
  addEvent: (eventData: Omit<EquestrianEvent, 'id' | 'createdAt' | 'updatedAt'>) => Promise<string>;
  updateEvent: (id: string, updates: Partial<EquestrianEvent>) => Promise<void>;
  deleteEvent: (id: string) => Promise<void>;
  toggleEventStatus: (id: string) => Promise<void>;
  uploadEventImage: (file: File) => Promise<string>;

  // Document actions
  addDocument: (
    docData: Omit<DocumentItem, 'id' | 'createdAt' | 'updatedAt' | 'order'>,
    file?: File | Blob,
    pages?: DocumentPageInput[]
  ) => Promise<void>;
  updateDocument: (
    id: string,
    updates: Partial<DocumentItem>,
    newFile?: File | Blob,
    newPages?: DocumentPageInput[]
  ) => Promise<void>;
  deleteDocument: (id: string) => Promise<{ success: boolean; storageError?: string }>;
  reorderDocument: (id: string, direction: 'up' | 'down') => Promise<void>;
  moveDocument: (id: string, targetId: string) => Promise<void>;

  // Sponsor actions
  sponsors: SponsorItem[];
  sponsorsAvailable: boolean;
  sponsorsError: string | null;
  sponsorCategories: SponsorCategory[];
  sponsorCategoriesAvailable: boolean;
  sponsorCategoriesError: string | null;
  saveSponsor: (entry: Omit<SponsorItem, 'id' | 'createdAt' | 'updatedAt'> & { id?: string }) => Promise<void>;
  deleteSponsor: (id: string) => Promise<void>;
  toggleSponsorActive: (id: string) => Promise<void>;
  uploadSponsorImage: (file: File) => Promise<string>;
  saveSponsorCategory: (entry: { id?: string; name: string; sortOrder?: number }) => Promise<SponsorCategory>;
  deleteSponsorCategory: (id: string) => Promise<void>;

  // Query helpers
  getDocumentsForEvent: (eventId: string) => DocumentItem[];
  getEventById: (id: string) => EquestrianEvent | undefined;
  getDocumentById: (id: string) => DocumentItem | undefined;
}


const EquestrianContext = createContext<EquestrianContextType | undefined>(undefined);
const contestsUnavailableMessage = 'Lo sentimos, no podemos mostrarte la información de los concursos en este momento. Intentá de nuevo más tarde.';
const errorMessage = (error: unknown) => error instanceof Error ? error.message : String((error as { message?: string })?.message || 'No se pudo completar la operación.');

export const EquestrianProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [resultHeads, setResultHeads] = useState<StartHead[]>([]);
  const [resultVersions, setResultVersions] = useState<ResultVersion[]>([]);
  const [resultsError, setResultsError] = useState<string | null>(null);
  const [startHeads, setStartHeads] = useState<StartHead[]>([]);
  const [startVersions, setStartVersions] = useState<StartVersion[]>([]);
  const [rosterTrackedVersions, setRosterTrackedVersions] = useState<ReadonlySet<string>|null>(null);
  const [publishedRiderProfiles, setPublishedRiderProfiles] = useState<PublishedRiderProfile[]>([]);
  const [startListsError, setStartListsError] = useState<string | null>(null);
  const [events, setEvents] = useState<EquestrianEvent[]>([]);
  const [documents, setDocuments] = useState<DocumentItem[]>([]);
  const [arenas, setArenas] = useState<CompetitionArena[]>([]);
  const [streams, setStreams] = useState<CompetitionStream[]>([]);
  const [arenaError, setArenaError] = useState<string | null>(null);
  const [days, setDays] = useState<CompetitionDay[]>([]);
  const [classes, setClasses] = useState<CompetitionClass[]>([]);
  const [sponsors, setSponsors] = useState<SponsorItem[]>([]);
  const [sponsorsAvailable, setSponsorsAvailable] = useState(true);
  const [sponsorsError, setSponsorsError] = useState<string | null>(null);
  const [sponsorCategories, setSponsorCategories] = useState<SponsorCategory[]>([]);
  const [sponsorCategoriesAvailable, setSponsorCategoriesAvailable] = useState(true);
  const [sponsorCategoriesError, setSponsorCategoriesError] = useState<string | null>(null);
  const [dataError, setDataError] = useState<string | null>(null);
  const [scheduleError, setScheduleError] = useState<string | null>(null);
  const [activeYear, setActiveYear] = useState(() => getArgentinaDate().year);
  const [selectedMonth, setSelectedMonth] = useState<number>(-2);
  const [routeLocation, setRouteLocation] = useState(readLocation);
  useEffect(() => subscribeNavigation(() => setRouteLocation(readLocation())), []);
  const selectedEventId = resolveEvent(routeLocation, events, false)?.id || null;
  const routeNotFound = !isAdminRoute(routeLocation) && Boolean(eventReference(routeLocation)) && !selectedEventId;
  const setSelectedEventId = useCallback((id: string | null) => {
    const event = events.find(event => event.id === id);
    const previous = events.find(event => event.id === selectedEventId);
    const section = eventDiscipline(previous);
    navigate(event ? eventPath(event) : section === 'jumping' ? '/' : '/' + section);
    window.scrollTo(0, 0);
  }, [events, selectedEventId]);
  useEffect(() => {
    if (isAdminRoute(routeLocation)) return;
    const resource = resourceHash(routeLocation);
    const ownerId = resource.startsWith('#document-') ? documents.find(doc => doc.id === resource.slice(10))?.eventId
      : resource.startsWith('#start-list/') ? classes.find(entry => entry.id === resource.slice(12))?.eventId
      : resource.startsWith('#live-results/') ? classes.find(entry => entry.id === resource.slice(14))?.eventId
      : resource.startsWith('#championship-live-results/') ? classes.find(entry => entry.id === resource.slice('#championship-live-results/'.length))?.eventId
      : resource.startsWith('#results/') ? classes.find(entry => entry.id === resource.slice(9))?.eventId
      : resource.startsWith('#transmission/') ? days.find(day => day.id === resource.slice(14).split('/')[0])?.eventId : null;
    const event = ownerId ? events.find(event => event.id === ownerId && event.status === 'published') : resolveEvent(routeLocation, events);
    if (!event?.slug || (resource && !ownerId)) return;
    const search = new URLSearchParams(routeLocation.search);
    search.delete('event');
    const query = search.toString();
    navigate(eventPath(event) + resourceSuffix(resource) + (query ? '?' + query : ''), true);
  }, [events, documents, classes, days, routeLocation]);
  const isCurrentRouteAdmin = useCallback((): boolean => {
    if (typeof window === 'undefined') return false;
    const path = window.location.pathname.toLowerCase().replace(/\/+$/, '');
    const hash = window.location.hash.toLowerCase();
    return (
      path === '/admin' ||
      path.startsWith('/admin/') ||
      hash === '#/admin' ||
      hash === '#admin' ||
      hash.startsWith('#/admin/') ||
      hash.startsWith('#admin/')
    );
  }, []);

  const [activeView, setActiveViewState] = useState<'public' | 'admin'>(() => {
    if (typeof window === 'undefined') return 'public';
    const path = window.location.pathname.toLowerCase().replace(/\/+$/, '');
    const hash = window.location.hash.toLowerCase();
    return (
      path === '/admin' ||
      path.startsWith('/admin/') ||
      hash === '#/admin' ||
      hash === '#admin' ||
      hash.startsWith('#/admin/') ||
      hash.startsWith('#admin/')
        ? 'admin'
        : 'public'
    );
  });

  const setActiveView = useCallback((view: 'public' | 'admin') => {
    setActiveViewState(view);
    if (typeof window !== 'undefined') {
      const path = window.location.pathname.toLowerCase().replace(/\/+$/, '');
      const hash = window.location.hash.toLowerCase();
      const isAdminRoute =
        path === '/admin' ||
        path.startsWith('/admin/') ||
        hash === '#/admin' ||
        hash === '#admin' ||
        hash.startsWith('#/admin/') ||
        hash.startsWith('#admin/');

      if (view === 'admin' && !isAdminRoute) {
        navigate('/admin');
      } else if (view === 'public' && isAdminRoute) {
        navigate('/');
      }
    }
  }, []);

  // Listen to popstate and hashchange events so typing /admin or navigating back/forward updates the view
  useEffect(() => {
    const handleLocationChange = () => {
      const shouldBeAdmin = isCurrentRouteAdmin();
      setActiveViewState(prev => {
        const next = shouldBeAdmin ? 'admin' : 'public';
        return prev !== next ? next : prev;
      });
    };

    return subscribeNavigation(handleLocationChange);
  }, [isCurrentRouteAdmin]);

  const [activeViewerDoc, setActiveViewerDoc] = useState<DocumentItem | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [catalogReady, setCatalogReady] = useState(false);
  const catalogOnly = isCatalogRoute(routeLocation);
  const [refreshError, setRefreshError] = useState<string | null>(null);
  const hasLoadedData = useRef(false);
  const hasLoadedCatalog = useRef(false);
  const dataScope = useRef('anonymous');
  const [isAuthLoading, setIsAuthLoading] = useState(true);
  const [session, setSession] = useState<Session | null>(null);
  const [authRevision, setAuthRevision] = useState(0);
  const requestVersion = useRef(0);
  const previousDocumentRoute = useRef('');
  const isBackendConnected = isSupabaseConfigured();
  const [verifiedAdmin, setVerifiedAdmin] = useState(false);
  const [verifiedToken, setVerifiedToken] = useState<string | null>(null);
  const [permissionLoading, setPermissionLoading] = useState(false);
  const isAdmin = isBackendConnected && !!session && verifiedAdmin && verifiedToken === session.access_token;
  useEffect(() => {
    let active = true;
    setVerifiedAdmin(false);
    if (!session) { setPermissionLoading(false); return; }
    setPermissionLoading(true);
    void (async () => {
      const { data, error } = await supabase.rpc('equidate_is_admin');
      if (active) { setVerifiedAdmin(!error && data === true); setVerifiedToken(session.access_token); setPermissionLoading(false); }
    })().catch(() => { if (active) { setVerifiedAdmin(false); setVerifiedToken(session.access_token); setPermissionLoading(false); } });
    return () => { active = false; };
  }, [session?.access_token]);
  const [viewingDocumentId, setViewingDocumentIdState] = useState<string | null>(
    () => resourceHash(readLocation()).startsWith('#document-') ? resourceHash(readLocation()).slice(10) : null
  );
  const setViewingDocumentId = (id: string | null) => {
    setViewingDocumentIdState(id);
    if (id) {
      if (!resourceHash(readLocation()).startsWith('#document-')) previousDocumentRoute.current = window.location.pathname + window.location.search + window.location.hash;
      navigateHash('document-' + id);
    } else if (resourceHash(readLocation()).startsWith('#document-')) {
      if (previousDocumentRoute.current) navigate(previousDocumentRoute.current);
      else {
        const doc = documents.find(doc => doc.id === viewingDocumentId);
        const parent = events.find(event => event.id === doc?.eventId);
        navigate(parent ? eventPath(parent) : '/');
      }
    }
  };
  useEffect(() => {
    const onHash = () => { const resource = resourceHash(readLocation()); setViewingDocumentIdState(resource.startsWith('#document-') ? resource.slice(10) : null); };
    return subscribeNavigation(onHash);
  }, []);
  useEffect(() => {
    if (!isBackendConnected) {
      setIsAuthLoading(false);
      return;
    }
    let active = true;
    supabase.auth.getSession().then(({ data, error }) => {
      if (active) {
        setSession(data.session);
        if (error) {
          console.error('No se pudo recuperar la sesión:', errorMessage(error));
          setDataError(contestsUnavailableMessage);
        }
        setIsAuthLoading(false);
      }
    });
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, currentSession) => {
      const nextScope = sessionDataScope(currentSession);
      if (nextScope !== dataScope.current) {
        dataScope.current = nextScope;
        requestVersion.current += 1;
        hasLoadedData.current = false;
        hasLoadedCatalog.current = false;
        setCatalogReady(false);
        setIsLoading(true); setRefreshError(null);
        setEvents([]); setDocuments([]); setDays([]); setClasses([]); setArenas([]); setStreams([]); setSponsors([]); setSponsorCategories([]);
        setStartHeads([]); setStartVersions([]); setResultHeads([]); setResultVersions([]);
        setAuthRevision(version => version + 1);
      }
      // SIGNED_IN can repeat on focus and TOKEN_REFRESHED must update auth without clearing the UI.
      setSession(currentSession);
      setIsAuthLoading(false);
    });
    return () => { active = false; subscription.unsubscribe(); };
  }, [isBackendConnected]);
  const refreshData = useCallback(async (light = false) => {
    const version = ++requestVersion.current;
    if (!isBackendConnected) {
      setDataError('El servicio de concursos aún no está configurado.');
      setIsLoading(false);
      return;
    }
    setIsLoading(!hasLoadedData.current); setRefreshError(null); setDataError(null); setScheduleError(null); setArenaError(null); setStartListsError(null); setResultsError(null);
    try {
      const [eventResponse, documentResponse, pageResponse] = await Promise.all([
        supabase.from('events').select('*').order('start_date'),
        light ? null : supabase.from('documents').select('*').order('sort_order'),
        light ? null : supabase.from('document_pages').select('*').order('sort_order'),
      ]);
      if (version !== requestVersion.current) return;
      for (const response of [eventResponse, documentResponse, pageResponse]) {
        if (response?.error) throw response.error;
      }
      const dbEvents = eventResponse.data || [];
      const dbDocuments = documentResponse?.data || [];
      const dbPages = pageResponse?.data || [];
      if (dbEvents) {
        const mappedEvents: EquestrianEvent[] = dbEvents.map((e) => ({
          id: String(e.id),
          slug: e.slug || undefined,
          discipline: e.discipline ?? undefined,
          name: e.name,
          venue: e.venue,
          location: e.location || '',
          city: e.location || '',
          imageUrl: e.image_url || undefined,
          startDate: e.start_date,
          endDate: e.end_date,
          status: e.status as EventStatus,
          importantInfo: e.important_info || '',
          hideGlobalSponsors: Boolean(e.hide_global_sponsors),
          createdAt: e.created_at,
          updatedAt: e.updated_at,
        }));
        setEvents(mappedEvents);
        hasLoadedCatalog.current = true;
        setCatalogReady(true);
      }

      if (!light) {
        if (dbDocuments) {
          const mappedDocs: DocumentItem[] = dbDocuments.map((d) => {
            const publicUrl = d.storage_path ? getStorageFileUrl(d.storage_path) : '';
            const isPdf =
              (d.mime_type && d.mime_type.toLowerCase() === 'application/pdf') ||
              (d.storage_path && d.storage_path.toLowerCase().endsWith('.pdf')) ||
              (publicUrl && publicUrl.toLowerCase().includes('.pdf'));

            const mimeType = d.mime_type || (isPdf ? 'application/pdf' : 'image/jpeg');

            // Check if this document has entries in document_pages
            const pagesForDoc = dbPages
              .filter((p) => String(p.document_id) === String(d.id))
              .sort((a, b) => (a.sort_order || 0) - (b.sort_order || 0));

            let structuredPages: DocumentPage[] | undefined = undefined;
            let resolvedPageUrls: string[] | undefined = undefined;
            let finalFileUrl = publicUrl;

            if (pagesForDoc.length > 0) {
              structuredPages = pagesForDoc.map((p) => {
                const pageUrl = getStorageFileUrl(p.storage_path);
                return {
                  id: String(p.id),
                  documentId: String(p.document_id),
                  storagePath: p.storage_path,
                  fileUrl: pageUrl,
                  mimeType: p.mime_type,
                  sortOrder: p.sort_order || 1,
                  createdAt: p.created_at,
                };
              });
              resolvedPageUrls = structuredPages.map((p) => p.fileUrl);
              finalFileUrl = resolvedPageUrls[0] || publicUrl;
            } else if (!isPdf && publicUrl) {
              resolvedPageUrls = [publicUrl];
            }

            return {
              id: String(d.id),
              eventId: String(d.event_id),
              classId: d.class_id || null,
              name: d.name,
              type: d.type,
              eventDate: d.event_date || null,
              storagePath: d.storage_path,
              fileUrl: finalFileUrl,
              pages: isPdf ? undefined : resolvedPageUrls,
              documentPages: structuredPages,
              mimeType,
              order: d.sort_order || 1,
              createdAt: d.created_at,
              updatedAt: d.updated_at,
            };
          });
          setDocuments(mappedDocs);
        }

        const [dayResponse, classResponse] = await Promise.all([
          supabase.from('competition_days').select('*').order('event_date'),
          supabase.from('competition_classes').select('*').order('sort_order'),
        ]);
        if (version !== requestVersion.current) return;
        if (dayResponse.error || classResponse.error) {
          if (!hasLoadedData.current) { setDays([]); setClasses([]); }
          if (hasLoadedData.current) setRefreshError('No pudimos actualizar el cronograma. Se mantiene la información cargada.');
          else setScheduleError('El cronograma no está disponible. Los documentos existentes siguen disponibles.');
        } else {
          setDays((dayResponse.data || []).map(day => ({
            id: day.id, eventId: day.event_id, date: day.event_date,
            youtubeUrl: day.youtube_url || '', timeZone: day.time_zone,
          })));
          setClasses((classResponse.data || []).map(entry => ({
            id: entry.id, dayId: entry.day_id, eventId: entry.event_id, arenaId: entry.arena_id || '',
            date: entry.event_date, time: entry.start_time?.slice(0, 5) || '',
            number: entry.number, name: entry.name, description: entry.description || '', catalog: entry.catalog ?? null, liveFormat: entry.live_format === 'double_round' ? 'double_round' : null, order: entry.sort_order,
            isApproximate: Boolean(entry.is_approximate),
            isContinuous: Boolean(entry.is_continuous),
            participantCount: typeof entry.participant_count === 'number' ? entry.participant_count : null,
          })));
        }
        // One joined query keeps the published pointer and its entries in the same snapshot.
        const loadedHeads: StartHead[] = [], loadedVersions: StartVersion[] = [];
        let startsFailed = false, resultsFailed = false;
        for (let offset = 0; ; offset += 500) {
          const response = await supabase.from('start_lists')
            .select('*,version:start_list_versions!start_lists_class_id_version_id_fkey(*)')
            .order('class_id').range(offset, offset + 499);
          if (version !== requestVersion.current) return;
          if (response.error) {
            startsFailed = true;
            if (hasLoadedData.current) setRefreshError('No pudimos actualizar los listados. Se mantiene la información cargada.');
            else setStartListsError('No pudimos cargar los listados estructurados. ' + response.error.message);
            loadedHeads.length = 0; loadedVersions.length = 0; break;
          }
          for (const row of response.data || []) {
            loadedHeads.push({ class_id: row.class_id, version_id: row.version_id, revision: row.revision });
            const linked = Array.isArray(row.version) ? row.version[0] : row.version;
            if (linked) loadedVersions.push(linked as unknown as StartVersion);
          }
          if ((response.data?.length || 0) < 500) break;
        }
        const resultHeads: StartHead[] = [], resultVersions: ResultVersion[] = [];
        for (let offset = 0; ; offset += 500) {
          const response = await supabase.from('result_lists')
            .select('*,version:result_list_versions!result_lists_class_id_version_id_fkey(*)')
            .order('class_id').range(offset, offset + 499);
          if (version !== requestVersion.current) return;
          if (response.error) {
            resultsFailed = true;
            if (hasLoadedData.current) setRefreshError('No pudimos actualizar los resultados. Se mantiene la información cargada.');
            else setResultsError('No pudimos cargar los resultados estructurados. ' + response.error.message);
            resultHeads.length = 0; resultVersions.length = 0; break;
          }
          for (const row of response.data || []) {
            resultHeads.push({ class_id: row.class_id, version_id: row.version_id, revision: row.revision });
            const linked = Array.isArray(row.version) ? row.version[0] : row.version;
            if (linked) resultVersions.push(linked as unknown as ResultVersion);
          }
          if ((response.data?.length || 0) < 500) break;
        }
        const startIds=loadedVersions.map(v=>v.id), resultIds=resultVersions.map(v=>v.id);
        const requests=[];
        for(let i=0;i<Math.max(startIds.length,resultIds.length);i+=250)
          requests.push(supabase.rpc('equidate_roster_display_names',{
            start_versions:startIds.slice(i,i+250),result_versions:resultIds.slice(i,i+250),
          }));
        const overlays=await Promise.all(requests);
        if (version !== requestVersion.current) return;
        const readable=overlays.every(r=>!r.error);
        const projection=overlays.flatMap(r=>!r.error&&r.data?[r.data as RosterPublicationProjection]:[]);
        const names=projection.flatMap(p=>p.names);
        if (readable) setPublishedRiderProfiles(projection.flatMap(p=>p.rider_profiles??[]));
        setRosterTrackedVersions(readable ? new Set(projection.flatMap(p=>p.tracked.map(v=>v.version_id))) : null);
        if (!startsFailed || !hasLoadedData.current) { setStartHeads(loadedHeads); setStartVersions(projectPublishedRosterNames(loadedVersions,names,'start')); }
        if (!resultsFailed || !hasLoadedData.current) { setResultHeads(resultHeads); setResultVersions(projectPublishedRosterNames(resultVersions,names,'result')); }
        const [arenaResponse, streamResponse] = await Promise.all([
          supabase.from('competition_arenas').select('*').order('is_primary', { ascending: false }).order('name'),
          supabase.from('competition_streams').select('*'),
        ]);
        if (version !== requestVersion.current) return;
        if (arenaResponse.error || streamResponse.error) {
          if (!hasLoadedData.current) { setArenas([]); setStreams([]); }
          if (hasLoadedData.current) setRefreshError('No pudimos actualizar las pistas y transmisiones. Se mantiene la información cargada.');
          else setArenaError('La gestión de pistas y transmisiones no está disponible. Revisá la migración de pistas.');
        } else {
          setArenas((arenaResponse.data || []).map(arena => ({
            id: arena.id, eventId: arena.event_id, name: arena.name, isPrimary: arena.is_primary,
            order: typeof arena.sort_order === 'number' ? arena.sort_order : (arena.is_primary ? 1 : 2),
          })));
          setStreams((streamResponse.data || []).map(stream => ({
            id: stream.id, eventId: stream.event_id, dayId: stream.day_id,
            arenaId: stream.arena_id, youtubeUrl: stream.youtube_url || '',
          })));
        }
      }
      const [sponsorResponse, categoryResponse] = await Promise.all([
        supabase.from('sponsors').select('*').order('sort_order').order('id'),
        supabase.from('sponsor_categories').select('*').order('sort_order').order('name').order('id'),
      ]);
      if (version !== requestVersion.current) return;
      if (sponsorResponse.error) {
        const missingTable =
          sponsorResponse.error.code === '42P01' ||
          sponsorResponse.error.code === 'PGRST205' ||
          sponsorResponse.error.message?.includes('sponsors');
        if (missingTable) {
          setSponsorsAvailable(false);
          setSponsors([]);
          setSponsorsError(null);
        } else {
          setSponsorsAvailable(true);
          setSponsorsError('No pudimos cargar los sponsors. ' + sponsorResponse.error.message);
        }
      } else {
        setSponsorsAvailable(true);
        setSponsorsError(null);
        setSponsors((sponsorResponse.data || []).map(row => ({
          id: String(row.id),
          name: row.name,
          subtitle: row.subtitle || undefined,
          imageUrl: row.image_url,
          mobileImageUrl: row.mobile_image_url || undefined,
          targetUrl: row.target_url || undefined,
          categoryId: row.category_id ? String(row.category_id) : null,
          categoryIds: Array.isArray(row.category_ids) ? row.category_ids : undefined,
          scope: row.scope,
          eventId: row.event_id ? String(row.event_id) : null,
          placement: row.placement,
          variant: row.variant || 'logo_card',
          sortOrder: typeof row.sort_order === 'number' ? row.sort_order : 0,
          active: Boolean(row.active),
          startsAt: row.starts_at || null,
          endsAt: row.ends_at || null,
          createdAt: row.created_at,
          updatedAt: row.updated_at,
        })));
      }
      if (categoryResponse.error) {
        const missingTable =
          categoryResponse.error.code === '42P01' ||
          categoryResponse.error.code === 'PGRST205' ||
          categoryResponse.error.message?.includes('sponsor_categories');
        if (missingTable) {
          setSponsorCategoriesAvailable(false);
          setSponsorCategories([]);
          setSponsorCategoriesError(null);
        } else {
          setSponsorCategoriesAvailable(true);
          setSponsorCategoriesError('No pudimos cargar las categorías de sponsors. ' + categoryResponse.error.message);
        }
      } else {
        setSponsorCategoriesAvailable(true);
        setSponsorCategoriesError(null);
        setSponsorCategories(
          sortSponsorCategories(
            (categoryResponse.data || []).map(row => ({
              id: String(row.id),
              name: row.name,
              sortOrder: typeof row.sort_order === 'number' ? row.sort_order : 0,
              createdAt: row.created_at,
              updatedAt: row.updated_at,
            }))
          )
        );
      }
      if (!light) hasLoadedData.current = true;
    } catch (error) {
      if (version !== requestVersion.current) return;
      console.error('No se pudieron cargar los concursos:', errorMessage(error));
      if (hasLoadedData.current || (light && hasLoadedCatalog.current)) {
        setRefreshError('No pudimos actualizar los concursos en este momento. Seguís viendo la última información cargada. Intentá de nuevo más tarde.');
      } else {
        setEvents([]); setDocuments([]); setDays([]); setClasses([]); setArenas([]); setStreams([]); setSponsors([]); setSponsorCategories([]);
        hasLoadedCatalog.current = false;
        setCatalogReady(false);
        setDataError(contestsUnavailableMessage);
        setStartHeads([]); setStartVersions([]); setResultHeads([]); setResultVersions([]);
      }
    } finally {
      if (version === requestVersion.current) setIsLoading(false);
    }
  }, [isBackendConnected]);
  const refreshVisibleData = useCallback(() => refreshData(catalogOnly), [refreshData, catalogOnly]);
  useEffect(() => { void refreshVisibleData(); }, [refreshVisibleData, authRevision]);
  const requireAdmin = () => {
    if (!isBackendConnected || !isAdmin) throw new Error('Necesitás una sesión de administrador válida.');
  };
  const loginAdmin = async (email: string, password: string) => {
    if (!isBackendConnected) return { success: false, error: 'Supabase no está configurado.' };
    try {
      const { data, error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) throw error;
      const permission = await supabase.rpc('equidate_is_admin');
      const editor = data.user?.app_metadata?.equidate_roster_editor === true
        ? await supabase.rpc('equidate_can_edit_roster') : null;
      if (permission.error || (permission.data !== true && data.user?.app_metadata?.equidate_external !== true && editor?.data !== true)) {
        await supabase.auth.signOut();
        return { success: false, error: 'Esta cuenta no tiene permisos de administración.' };
      }
      setSession(data.session);
      return { success: true };
    } catch (error) { return { success: false, error: errorMessage(error) }; }
  };
  const logoutAdmin = async (destination: 'public' | 'admin' = 'public') => {
    const { error } = await supabase.auth.signOut();
    if (error) throw error;
    setSession(null);
    if (destination === 'admin') navigate('/admin', true);
    setActiveView(destination);
  };
  const eventPayload = (entry: Partial<EquestrianEvent>) => {
    const payload: Record<string, unknown> = {};
    const fields = {
      name: 'name',
      slug: 'slug',
      discipline: 'discipline',
      venue: 'venue',
      startDate: 'start_date',
      endDate: 'end_date',
      imageUrl: 'image_url',
      status: 'status',
    };
    for (const [key, column] of Object.entries(fields)) {
      if (key in entry) payload[column] = entry[key as keyof EquestrianEvent] ?? null;
    }
    if ('importantInfo' in entry) {
      const val = entry.importantInfo;
      payload.important_info = val && typeof val === 'string' && val.trim().length > 0 ? val.trim() : null;
    }
    if ('hideGlobalSponsors' in entry) {
      payload.hide_global_sponsors = Boolean(entry.hideGlobalSponsors);
    }
    if ('city' in entry || 'location' in entry) payload.location = entry.city ?? entry.location ?? '';
    return payload;
  };
  const stripMissingEventColumns = (payload: Record<string, unknown>, message = '') => {
    const fallbackPayload = { ...payload };
    if (message.includes('important_info') || !message) delete fallbackPayload.important_info;
    if (message.includes('hide_global_sponsors') || !message) delete fallbackPayload.hide_global_sponsors;
    return fallbackPayload;
  };
  const addEvent: EquestrianContextType['addEvent'] = async entry => {
    requireAdmin();
    const payload = eventPayload(entry);
    let { data, error } = await supabase.from('events').insert(payload).select('id').single();
    if (error && (error.message?.includes('important_info') || error.message?.includes('hide_global_sponsors') || error.code === '42703')) {
      const fallbackPayload = stripMissingEventColumns(payload, error.message);
      const res = await supabase.from('events').insert(fallbackPayload).select('id').single();
      data = res.data;
      error = res.error;
    }
    if (error) throw error;
    await refreshData();
    return data!.id;
  };
  const updateEvent: EquestrianContextType['updateEvent'] = async (id, entry) => {
    requireAdmin();
    const payload = eventPayload(entry);
    let { error } = await supabase.from('events').update(payload).eq('id', id).select('id').single();
    if (error && (error.message?.includes('important_info') || error.message?.includes('hide_global_sponsors') || error.code === '42703')) {
      const fallbackPayload = stripMissingEventColumns(payload, error.message);
      const res = await supabase.from('events').update(fallbackPayload).eq('id', id).select('id').single();
      error = res.error;
    }
    if (error) throw error;
    await refreshData();
  };
  const deleteEvent = async (id: string) => {
    requireAdmin();
    const { error } = await supabase.from('events').delete().eq('id', id).select('id').single();
    if (error) throw error;
    if (selectedEventId === id) setSelectedEventId(null);
    await refreshData();
  };
  const toggleEventStatus = async (id: string) => {
    const entry = events.find(event => event.id === id);
    if (entry) await updateEvent(id, { status: entry.status === 'published' ? 'draft' : 'published' });
  };

  const uploadFile = async (eventId: string, file: File | Blob, mimeType: string) => {
    if (file.size === 0) {
      throw new Error('El archivo seleccionado está vacío.');
    }
    if (file.size > 25 * 1024 * 1024) {
      throw new Error('El archivo supera el tamaño máximo permitido (25 MB).');
    }

    const fileName = (file instanceof File ? file.name : '').toLowerCase();
    const isPdf =
      fileName.endsWith('.pdf') ||
      mimeType.toLowerCase() === 'application/pdf' ||
      mimeType.toLowerCase().includes('pdf') ||
      (file instanceof File && file.type.toLowerCase().includes('pdf'));

    const effectiveMime = isPdf
      ? 'application/pdf'
      : (mimeType || (file instanceof File ? file.type : '') || 'image/jpeg');
    const extension = isPdf ? 'pdf' : (effectiveMime.split('/')[1]?.replace(/[^a-z0-9]/g, '') || 'jpg');
    const path = `events/${eventId}/${crypto.randomUUID()}.${extension}`;

    const { error } = await supabase.storage.from(BUCKET_NAME).upload(path, file, {
      contentType: effectiveMime,
      upsert: false,
    });
    if (error) {
      throw new Error(`Error al subir archivo a Storage: ${error.message}`);
    }
    return { path, mimeType: effectiveMime };
  };

  const uploadEventImage = async (file: File): Promise<string> => {
    requireAdmin();
    if (!isSupabaseConfigured()) {
      throw new Error('Supabase no está configurado para subir archivos.');
    }
    if (file.size === 0) {
      throw new Error('El archivo seleccionado está vacío.');
    }
    if (file.size > 5 * 1024 * 1024) {
      throw new Error('La imagen supera el tamaño máximo permitido de 5 MB.');
    }

    const allowedMimes = ['image/jpeg', 'image/png', 'image/webp'];
    const allowedExts = ['jpg', 'jpeg', 'png', 'webp'];
    const fileName = (file.name || '').toLowerCase();
    const ext = fileName.split('.').pop() || '';

    if (!allowedExts.includes(ext) || !allowedMimes.includes(file.type.toLowerCase())) {
      throw new Error('Formato no permitido. Solo se aceptan imágenes JPG, JPEG, PNG y WebP.');
    }

    const uniqueId = typeof crypto !== 'undefined' && crypto.randomUUID
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).substring(2, 9)}`;
    const normalizedExt = ext === 'jpeg' ? 'jpg' : ext;
    const path = `competition-images/${uniqueId}.${normalizedExt}`;

    const { error: uploadError } = await supabase.storage.from(BUCKET_NAME).upload(path, file, {
      contentType: file.type || 'image/jpeg',
      cacheControl: '3600',
      upsert: false,
    });

    if (uploadError) {
      throw new Error(`Error al subir la imagen a Storage: ${uploadError.message}`);
    }

    const { data } = supabase.storage.from(BUCKET_NAME).getPublicUrl(path);
    return data.publicUrl;
  };

  const uploadSponsorImage = async (file: File): Promise<string> => {
    requireAdmin();
    if (!isSupabaseConfigured()) {
      throw new Error('Supabase no está configurado para subir archivos.');
    }
    if (file.size === 0) {
      throw new Error('El archivo seleccionado está vacío.');
    }
    if (file.size > 5 * 1024 * 1024) {
      throw new Error('La imagen supera el tamaño máximo permitido de 5 MB.');
    }

    const allowedMimes = ['image/jpeg', 'image/png', 'image/webp'];
    const allowedExts = ['jpg', 'jpeg', 'png', 'webp'];
    const fileName = (file.name || '').toLowerCase();
    const ext = fileName.split('.').pop() || '';

    if (!allowedExts.includes(ext) || !allowedMimes.includes(file.type.toLowerCase())) {
      throw new Error('Formato no permitido. Solo se aceptan imágenes JPG, JPEG, PNG y WebP.');
    }

    const uniqueId = typeof crypto !== 'undefined' && crypto.randomUUID
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).substring(2, 9)}`;
    const normalizedExt = ext === 'jpeg' ? 'jpg' : ext;
    const path = `sponsor-images/${uniqueId}.${normalizedExt}`;

    const { error: uploadError } = await supabase.storage.from(BUCKET_NAME).upload(path, file, {
      contentType: file.type || 'image/jpeg',
      cacheControl: '3600',
      upsert: false,
    });

    if (uploadError) {
      throw new Error(`Error al subir la imagen a Storage: ${uploadError.message}`);
    }

    const { data } = supabase.storage.from(BUCKET_NAME).getPublicUrl(path);
    return data.publicUrl;
  };

  const saveSponsor: EquestrianContextType['saveSponsor'] = async entry => {
    requireAdmin();
    const name = entry.name.trim();
    const subtitle = entry.subtitle?.trim() || null;
    const imageUrl = entry.imageUrl.trim();
    const mobileImageUrl = entry.mobileImageUrl?.trim() || null;
    const targetUrl = entry.targetUrl?.trim() || null;
    const startsAt = entry.startsAt?.trim() || null;
    const endsAt = entry.endsAt?.trim() || null;

    if (!name) throw new Error('Ingresá el nombre del sponsor.');
    if (!safeSponsorUrl(imageUrl)) throw new Error('Ingresá o subí una imagen con URL http o https válida.');
    if (mobileImageUrl && !safeSponsorUrl(mobileImageUrl)) throw new Error('La imagen para celular debe tener una URL http o https válida.');
    if (targetUrl && !safeSponsorUrl(targetUrl)) throw new Error('El enlace de destino debe ser una URL http o https válida.');
    if (startsAt && endsAt && startsAt > endsAt) throw new Error('La fecha de inicio de vigencia no puede ser posterior a la fecha de fin.');
    if (entry.scope === 'event' && !entry.eventId) throw new Error('Falta asociar el concurso para este sponsor.');

    const payload: Record<string, unknown> = {
      name,
      subtitle,
      image_url: imageUrl,
      mobile_image_url: mobileImageUrl,
      target_url: targetUrl,
      scope: entry.scope,
      event_id: entry.scope === 'event' ? entry.eventId : null,
      placement: entry.scope === 'event' ? 'event_detail' : entry.placement,
      variant: entry.variant,
      sort_order: Number.isFinite(entry.sortOrder) ? Math.trunc(entry.sortOrder) : 0,
      active: Boolean(entry.active),
      starts_at: startsAt,
      ends_at: endsAt,
    };

    if (sponsorCategoriesAvailable) {
      payload.category_id = entry.categoryIds ? entry.categoryIds[0] ?? null : entry.categoryId || null;
      if (entry.categoryIds) payload.category_ids = entry.categoryIds;
    }

    let { error } = entry.id
      ? await supabase.from('sponsors').update(payload).eq('id', entry.id).select('id').single()
      : await supabase.from('sponsors').insert(payload).select('id').single();

    if (error && (error.code === '42703' || error.code === 'PGRST204') && error.message?.includes('category_ids')) {
      if ((entry.categoryIds?.length ?? 0) > 1) {
        throw new Error('Este ambiente todavía no permite guardar más de una categoría.');
      }
      delete payload.category_ids;
      const retry = entry.id
        ? await supabase.from('sponsors').update(payload).eq('id', entry.id).select('id').single()
        : await supabase.from('sponsors').insert(payload).select('id').single();
      error = retry.error;
    }

    if (error && (error.code === '42703' || error.code === 'PGRST204') && error.message?.includes('category_id')) {
      const fallbackPayload = { ...payload };
      delete fallbackPayload.category_id;
      const retry = entry.id
        ? await supabase.from('sponsors').update(fallbackPayload).eq('id', entry.id).select('id').single()
        : await supabase.from('sponsors').insert(fallbackPayload).select('id').single();
      error = retry.error;
    }

    if (error) throw error;
    await refreshData();
  };

  const deleteSponsor: EquestrianContextType['deleteSponsor'] = async id => {
    requireAdmin();
    const { error } = await supabase.from('sponsors').delete().eq('id', id).select('id').single();
    if (error) throw error;
    await refreshData();
  };

  const toggleSponsorActive: EquestrianContextType['toggleSponsorActive'] = async id => {
    requireAdmin();
    const target = sponsors.find(s => s.id === id);
    if (!target) return;
    const { error } = await supabase.from('sponsors').update({ active: !target.active }).eq('id', id).select('id').single();
    if (error) throw error;
    await refreshData();
  };

  const saveSponsorCategory: EquestrianContextType['saveSponsorCategory'] = async entry => {
    requireAdmin();
    const name = normalizeSponsorCategoryName(entry.name || '');
    if (!name) throw new Error('Ingresá el nombre de la categoría.');
    if (name.length > 80) throw new Error('El nombre de la categoría no puede superar los 80 caracteres.');

    const duplicate = sponsorCategories.find(
      c => c.id !== entry.id && normalizeSponsorCategoryName(c.name).toLowerCase() === name.toLowerCase()
    );
    if (duplicate) throw new Error('Ya existe una categoría con ese nombre.');

    const nextOrder = Number.isFinite(entry.sortOrder)
      ? Math.trunc(entry.sortOrder as number)
      : (sponsorCategories.reduce((max, item) => Math.max(max, item.sortOrder), 0) + 10);

    const payload = { name, sort_order: nextOrder };
    const { data, error } = entry.id
      ? await supabase.from('sponsor_categories').update(payload).eq('id', entry.id).select('*').single()
      : await supabase.from('sponsor_categories').insert(payload).select('*').single();

    if (error) {
      if (error.code === '23505') throw new Error('Ya existe una categoría con ese nombre.');
      throw error;
    }

    await refreshData();
    return {
      id: String(data.id),
      name: data.name,
      sortOrder: typeof data.sort_order === 'number' ? data.sort_order : 0,
      createdAt: data.created_at,
      updatedAt: data.updated_at,
    };
  };

  const deleteSponsorCategory: EquestrianContextType['deleteSponsorCategory'] = async id => {
    requireAdmin();
    const { error } = await supabase.from('sponsor_categories').delete().eq('id', id).select('id').single();
    if (error) throw error;
    await refreshData();
  };

  const saveDocument = async (entry: DocumentItem, file?: File | Blob, pages?: DocumentPageInput[]) => {
    requireAdmin();
    const association = documentAssociation(entry.type, entry.classId, entry.eventId, classes);
    const computedName = entry.type === 'OTHER'
      ? (entry.name || '').trim()
      : documentLabel({ ...entry, ...association }, classes);

    if (entry.type === 'OTHER' && !computedName) {
      throw new Error('El nombre del documento es obligatorio.');
    }

    entry = { ...entry, ...association, name: computedName };

    let path = entry.storagePath || entry.documentPages?.[0]?.storagePath || null;
    let mimeType = entry.mimeType;
    let pagePayload: { storage_path: string; mime_type: string; sort_order: number }[] | null = null;
    const newlyUploadedPaths: string[] = [];

    try {
      if (pages?.length) {
        pagePayload = [];
        for (const [index, page] of pages.entries()) {
          if (!page.file) throw new Error('Seleccioná un archivo para cada página.');
          const { path: storagePath, mimeType: pageMime } = await uploadFile(entry.eventId, page.file, page.mimeType);
          newlyUploadedPaths.push(storagePath);
          pagePayload.push({ storage_path: storagePath, mime_type: pageMime, sort_order: index + 1 });
        }
        path = pagePayload[0].storage_path;
        mimeType = pagePayload[0].mime_type;
      } else if (file) {
        const isPdf =
          (file instanceof File && file.name.toLowerCase().endsWith('.pdf')) ||
          (entry.mimeType && entry.mimeType.toLowerCase().includes('pdf')) ||
          (file instanceof File && file.type && file.type.toLowerCase().includes('pdf'));
        const targetMime = isPdf
          ? 'application/pdf'
          : (file instanceof File && file.type ? file.type : entry.mimeType || 'application/pdf');
        const uploadResult = await uploadFile(entry.eventId, file, targetMime);
        path = uploadResult.path;
        mimeType = uploadResult.mimeType;
        newlyUploadedPaths.push(path);
        pagePayload = [{ storage_path: path, mime_type: mimeType, sort_order: 1 }];
      }

      if (!path) throw new Error('Seleccioná un archivo.');

      const { error } = await supabase.rpc('equidate_save_document', {
        payload: {
          id: entry.id,
          event_id: entry.eventId,
          name: entry.name,
          type: entry.type,
          event_date: entry.eventDate,
          class_id: entry.classId || null,
          storage_path: path,
          mime_type: mimeType,
          sort_order: entry.order,
        },
        page_payload: pagePayload,
      });

      if (error) {
        throw new Error(`Error al guardar documento en base de datos: ${error.message}`);
      }

      await refreshData();
    } catch (err) {
      // Limpiar ÚNICAMENTE los archivos recién subidos de este intento fallido
      if (newlyUploadedPaths.length > 0) {
        try {
          await supabase.storage.from(BUCKET_NAME).remove(newlyUploadedPaths);
        } catch (cleanupErr) {
          console.warn('Error al limpiar archivos en intento fallido:', cleanupErr);
        }
      }
      throw err;
    }
  };
  const addDocument: EquestrianContextType['addDocument'] = async (entry, file, pages) => {
    const order = Math.max(0, ...documents.filter(doc => doc.eventId === entry.eventId).map(doc => doc.order)) + 1;
    await saveDocument({ ...entry, id: crypto.randomUUID(), order, createdAt: '', updatedAt: '' }, file, pages);
  };
  const updateDocument: EquestrianContextType['updateDocument'] = async (id, updates, file, pages) => {
    requireAdmin();
    const entry = documents.find(doc => doc.id === id);
    if (!entry) throw new Error('Documento no encontrado.');
    if (file || pages) {
      await saveDocument({ ...entry, ...updates }, file, pages);
      return;
    }
    const payload: Record<string, unknown> = {};
    if ('type' in updates || 'classId' in updates || 'eventDate' in updates || 'name' in updates) {
      const merged = { ...entry, ...updates };
      const association = documentAssociation(merged.type, merged.classId, entry.eventId, classes);
      const computedName = merged.type === 'OTHER'
        ? (merged.name || '').trim()
        : documentLabel({ type: merged.type, classId: association.classId }, classes);

      if (merged.type === 'OTHER' && !computedName) {
        throw new Error('El nombre del documento es obligatorio.');
      }
      updates = { ...updates, ...association, name: computedName };
    }
    const fields = { name: 'name', type: 'type', eventDate: 'event_date', classId: 'class_id', order: 'sort_order' };
    for (const [key, column] of Object.entries(fields)) {
      if (key in updates) payload[column] = updates[key as keyof DocumentItem] ?? null;
    }
    const { error } = await supabase.from('documents').update(payload).eq('id', id).select('id').single();
    if (error) throw error;
    await refreshData();
  };
  const deleteDocument: EquestrianContextType['deleteDocument'] = async (id: string) => {
    requireAdmin();
    const docToDelete = documents.find(d => d.id === id);
    if (!docToDelete) throw new Error('Documento no encontrado.');

    // 1. Recopilar candidatos de rutas de almacenamiento exclusivas antes de eliminar
    const docPages = docToDelete.documentPages || [];
    const candidatePaths = new Set<string>();
    if (docToDelete.storagePath) candidatePaths.add(docToDelete.storagePath);
    for (const p of docPages) {
      if (p.storagePath) candidatePaths.add(p.storagePath);
    }

    const otherDocs = documents.filter(d => d.id !== id);
    const otherPaths = new Set<string>();
    for (const od of otherDocs) {
      if (od.storagePath) otherPaths.add(od.storagePath);
      for (const op of od.documentPages || []) {
        if (op.storagePath) otherPaths.add(op.storagePath);
      }
    }

    const fallbackExclusivePaths = Array.from(candidatePaths).filter(p => !otherPaths.has(p));

    let deletedStoragePaths: string[] = fallbackExclusivePaths;
    let rpcSuccess = false;

    // 2. Intentar primero con la función RPC atómica equidate_delete_document
    try {
      const { data, error } = await supabase.rpc('equidate_delete_document', { target_id: id });
      if (!error && data && data.success) {
        rpcSuccess = true;
        if (Array.isArray(data.deleted_storage_paths)) {
          deletedStoragePaths = data.deleted_storage_paths;
        }
      } else if (error) {
        if (error.code === '42501' || error.message?.includes('Permisos')) {
          throw new Error('No tenés permisos de administrador para eliminar este documento.');
        }
        console.warn('RPC equidate_delete_document falló o no existe aún, usando borrado directo:', error.message);
      }
    } catch (rpcErr) {
      if ((rpcErr as Error).message?.includes('permisos') || (rpcErr as Error).message?.includes('Permisos')) {
        throw rpcErr;
      }
    }

    if (!rpcSuccess) {
      // Eliminar páginas asociadas primero para respetar integridad
      await supabase.from('document_pages').delete().eq('document_id', id);
      // Eliminar documento de la base de datos
      const { error: deleteError } = await supabase.from('documents').delete().eq('id', id);
      if (deleteError) {
        throw new Error(`Error al eliminar documento: ${deleteError.message}`);
      }
    }

    // 3. Limpiar ÚNICAMENTE archivos de Storage que no estén compartidos con otros documentos
    let storageErrorMsg: string | undefined = undefined;
    if (deletedStoragePaths.length > 0) {
      try {
        const { error: storageError } = await supabase.storage.from(BUCKET_NAME).remove(deletedStoragePaths);
        if (storageError) {
          storageErrorMsg = storageError.message;
          console.warn('Documento eliminado de la base de datos, pero falló la limpieza de Storage:', storageError.message);
        }
      } catch (stErr) {
        storageErrorMsg = (stErr as Error).message;
        console.warn('Excepción al limpiar archivos de Storage:', stErr);
      }
    }

    // 4. Cerrar visores si estaba abierto este documento
    if (activeViewerDoc?.id === id) setActiveViewerDoc(null);
    if (viewingDocumentId === id) setViewingDocumentId(null);

    // 5. Refrescar estado completo
    await refreshData();

    return { success: true, storageError: storageErrorMsg };
  };
  const reorderDocument: EquestrianContextType['reorderDocument'] = async (id, direction) => {
    requireAdmin();
    const target = documents.find(doc => doc.id === id);
    if (!target) return;
    const siblings = documents.filter(doc => doc.eventId === target.eventId && doc.type === target.type && doc.eventDate === target.eventDate).sort((first, second) => first.order - second.order);
    const index = siblings.findIndex(doc => doc.id === id);
    const other = siblings[index + (direction === 'up' ? -1 : 1)];
    if (!other) return;
    const { error } = await supabase.rpc('equidate_swap_documents', { first_id: id, second_id: other.id });
    if (error) throw error;
    await refreshData();
  };
  const moveDocument: EquestrianContextType['moveDocument'] = async (id, targetId) => {
    requireAdmin();
    const path = documentMovePath(documents, id, targetId);
    if (!path.length) return;
    try {
      for (const other of path) {
        const { error } = await supabase.rpc('equidate_swap_documents', { first_id: id, second_id: other });
        if (error) throw error;
      }
    } finally {
      await refreshData();
    }
  };
  const saveClass: EquestrianContextType['saveClass'] = async entry => {
    requireAdmin();
    if (arenaError) throw new Error(arenaError);
    const arena = arenas.find(item => item.id === entry.arenaId && item.eventId === entry.eventId);
    if (!arena) throw new Error('Seleccioná una pista del concurso.');
    const dayId = await ensureDay(entry.eventId, entry.date);
    const cleanTime = entry.time ? entry.time.trim().slice(0, 5) : null;
    const validParticipantCount = typeof entry.participantCount === 'number' && entry.participantCount >= 0
      ? Math.floor(entry.participantCount)
      : null;
    const basePayload = {
      day_id: dayId,
      arena_id: arena.id,
      event_id: entry.eventId,
      event_date: entry.date,
      start_time: cleanTime || null,
      number: entry.number.trim(),
      name: entry.name.trim(),
      description: entry.description.trim(),
      live_format: entry.liveFormat ?? null,
      ...(entry.catalogSelection ? { catalog: entry.catalogSelection } : {}),
      sort_order: entry.order,
    };
    const payloadWithFlags = {
      ...basePayload,
      is_approximate: Boolean(entry.isApproximate),
      is_continuous: Boolean(entry.isContinuous),
      participant_count: validParticipantCount,
    };
    let response = entry.id
      ? await supabase.from('competition_classes').update(payloadWithFlags).eq('id', entry.id).select('id').single()
      : await supabase.from('competition_classes').insert(payloadWithFlags).select('id').single();

    if (response.error && (response.error.message?.includes('participant_count') || response.error.code === '42703')) {
      const withoutCount = {
        ...basePayload,
        is_approximate: Boolean(entry.isApproximate),
        is_continuous: Boolean(entry.isContinuous),
      };
      response = entry.id
        ? await supabase.from('competition_classes').update(withoutCount).eq('id', entry.id).select('id').single()
        : await supabase.from('competition_classes').insert(withoutCount).select('id').single();
    }
    if (response.error && (response.error.message?.includes('is_approximate') || response.error.message?.includes('is_continuous') || response.error.code === '42703')) {
      response = entry.id
        ? await supabase.from('competition_classes').update(basePayload).eq('id', entry.id).select('id').single()
        : await supabase.from('competition_classes').insert(basePayload).select('id').single();
    }
    if (response.error) throw response.error;
    await refreshData();
  };
  const saveClasses: EquestrianContextType['saveClasses'] = async entries => {
    requireAdmin();
    if (arenaError) throw new Error(arenaError);
    if (!entries.length) return;

    // Validate all items before inserting anything
    for (const entry of entries) {
      if (!entry.number.trim()) throw new Error('Ingresá el número de la prueba.');
      if (!entry.catalogSelection && !entry.name.trim()) throw new Error('Ingresá el nombre de la prueba.');
      const arena = arenas.find(item => item.id === entry.arenaId && item.eventId === entry.eventId);
      if (!arena) throw new Error('Seleccioná una pista válida para cada prueba.');
    }

    // Ensure all target competition days exist
    const dayIdMap = new Map<string, string>();
    for (const entry of entries) {
      const key = `${entry.eventId}_${entry.date}`;
      if (!dayIdMap.has(key)) {
        const dayId = await ensureDay(entry.eventId, entry.date);
        dayIdMap.set(key, dayId);
      }
    }

    // Build payload array for atomic single-statement batch insert
    const payloadArray = entries.map(entry => {
      const dayId = dayIdMap.get(`${entry.eventId}_${entry.date}`);
      const cleanTime = entry.time ? entry.time.trim().slice(0, 5) : null;
      const validParticipantCount = typeof entry.participantCount === 'number' && entry.participantCount >= 0
        ? Math.floor(entry.participantCount)
        : null;
      return {
        day_id: dayId!,
        arena_id: entry.arenaId,
        event_id: entry.eventId,
        event_date: entry.date,
        start_time: cleanTime || null,
        number: entry.number.trim(),
        name: entry.name.trim(),
        description: entry.description.trim(),
        live_format: entry.liveFormat ?? null,
        ...(entry.catalogSelection ? { catalog: entry.catalogSelection } : {}),
        sort_order: entry.order,
        is_approximate: Boolean(entry.isApproximate),
        is_continuous: Boolean(entry.isContinuous),
        participant_count: validParticipantCount,
      };
    });

    let { error } = await supabase.from('competition_classes').insert(payloadArray).select('id');
    if (error && (error.message?.includes('participant_count') || error.code === '42703')) {
      const withoutCount = payloadArray.map(({ participant_count, ...rest }) => rest);
      const res = await supabase.from('competition_classes').insert(withoutCount).select('id');
      error = res.error;
    }
    if (error && (error.message?.includes('is_approximate') || error.message?.includes('is_continuous') || error.code === '42703')) {
      const fallbackArray = payloadArray.map(({ is_approximate, is_continuous, participant_count, ...base }) => base);
      const res = await supabase.from('competition_classes').insert(fallbackArray).select('id');
      error = res.error;
    }
    if (error) throw error;
    await refreshData();
  };
  const deleteClass = async (id: string) => {
    requireAdmin();
    const { error } = await supabase.from('competition_classes').delete().eq('id', id).select('id').single();
    if (error) throw error;
    await refreshData();
  };
  const reorderClasses: EquestrianContextType['reorderClasses'] = async orderedClasses => {
    requireAdmin();
    setClasses(prev => prev.map(cls => {
      const match = orderedClasses.find(o => o.id === cls.id);
      return match ? { ...cls, order: match.order } : cls;
    }));

    const updates = orderedClasses.map(item =>
      supabase.from('competition_classes').update({ sort_order: item.order }).eq('id', item.id)
    );
    const results = await Promise.all(updates);
    const failure = results.find(r => r.error);
    if (failure?.error) throw failure.error;
    await refreshData();
  };
  const reorderArenas: EquestrianContextType['reorderArenas'] = async orderedArenas => {
    requireAdmin();
    setArenas(prev => prev.map(a => {
      const match = orderedArenas.find(o => o.id === a.id);
      return match ? { ...a, order: match.order } : a;
    }));

    try {
      const updates = orderedArenas.map(item =>
        supabase.from('competition_arenas').update({ sort_order: item.order }).eq('id', item.id)
      );
      const results = await Promise.all(updates);
      const failure = results.find(r => r.error);
      if (failure?.error && !failure.error.message?.includes('sort_order') && failure.error.code !== '42703') {
        throw failure.error;
      }
    } catch (err: any) {
      if (!err?.message?.includes('sort_order') && err?.code !== '42703') {
        await refreshData();
        throw err;
      }
    }
    await refreshData();
  };

  const ensureDay = async (eventId: string, date: string) => {
    requireAdmin();
    const { error: insertError } = await supabase.from('competition_days')
      .upsert({ event_id: eventId, event_date: date }, { onConflict: 'event_id,event_date', ignoreDuplicates: true });
    if (insertError) throw insertError;
    const { data, error } = await supabase.from('competition_days').select('id').eq('event_id', eventId).eq('event_date', date).single();
    if (error) throw error;
    return data.id as string;
  };
  const saveArena: EquestrianContextType['saveArena'] = async (eventId, name, id) => {
    requireAdmin();
    if (!name.trim()) throw new Error('Ingresá el nombre de la pista.');
    const response = id
      ? await supabase.from('competition_arenas').update({ name: name.trim() }).eq('id', id).eq('event_id', eventId).select('id').single()
      : await supabase.from('competition_arenas').insert({ event_id: eventId, name: name.trim() }).select('id').single();
    if (response.error) throw response.error;
    await refreshData();
  };
  const deleteArena = async (id: string) => {
    requireAdmin();
    const { error } = await supabase.from('competition_arenas').delete().eq('id', id).select('id').single();
    if (error) throw new Error('No se puede eliminar una pista con pruebas o transmisiones asignadas.');
    await refreshData();
  };
  const saveStream: EquestrianContextType['saveStream'] = async (eventId, date, arenaId, url, timeZone) => {
    requireAdmin();
    if (arenaError) throw new Error(arenaError);
    const trimmedUrl = url.trim();
    if (trimmedUrl && !getYouTubeId(trimmedUrl)) throw new Error('Ingresá un enlace válido de un video de YouTube.');
    if (!arenas.some(arena => arena.id === arenaId && arena.eventId === eventId)) throw new Error('Seleccioná una pista del concurso.');
    const dayId = await ensureDay(eventId, date);
    const { error } = await supabase.rpc('equidate_save_stream', {
      target_day: dayId, target_arena: arenaId, video_url: trimmedUrl || null, zone: timeZone || DEFAULT_TIME_ZONE,
    });
    if (error) throw error;
    await refreshData();
  };
  const namedDocuments = documents.map(doc => ({ ...doc, name: documentLabel(doc, classes) }));

  const importStartLists = async (batch: StartImport[]) => {
    requireAdmin();
    if (startListsError) throw new Error(startListsError);
    if (!batch.length) throw new Error('Lote vacío.');
    const reviewed = reviewStartImport(batch, classes, startHeads, batch[0].eventId);
    const { error } = await supabase.rpc('equidate_import_start_lists', { batch: reviewed });
    if (error) throw error;
    await refreshData();
  };
  const unpublishStartList = async (classId: string, revision: string) => {
    requireAdmin();
    const { error } = await supabase.rpc('equidate_unpublish_start_list', { target: classId, expected_revision: revision });
    if (error) throw error;
    await refreshData();
  };

  const importResults = async (batch: ResultImport[]) => {
    requireAdmin();
    if (resultsError) throw new Error(resultsError);
    if (!batch.length) throw new Error('Lote vacío.');
    const reviewed = reviewResultImport(batch, classes, resultHeads, batch[0].eventId, eventDiscipline(events.find(event => event.id === batch[0].eventId)));
    const { error } = await supabase.rpc('equidate_import_result_lists', { batch: reviewed });
    if (error) throw error;
    await refreshData();
  };
  const unpublishResults = async (classId: string, revision: string) => {
    requireAdmin();
    const { error } = await supabase.rpc('equidate_unpublish_result_list', { target: classId, expected_revision: revision });
    if (error) throw error;
    await refreshData();
  };

  return <EquestrianContext.Provider value={{
    resultHeads, resultVersions, resultsError, importResults, unpublishResults,
    startHeads, startVersions, rosterTrackedVersions, publishedRiderProfiles, startListsError, importStartLists, unpublishStartList,
    events, documents: namedDocuments, days, classes, arenas, streams, arenaError, saveArena, deleteArena, saveStream, dataError, scheduleError, saveClass, saveClasses, deleteClass, reorderClasses, reorderArenas,
    routeNotFound, routeLocation,
    activeYear, setActiveYear, selectedMonth, setSelectedMonth, selectedEventId, setSelectedEventId,
    activeView, setActiveView, session, isAdmin, loginAdmin, logoutAdmin,
    isLoading: isLoading || (!catalogOnly && isBackendConnected && !hasLoadedData.current && !dataError),
    isCatalogLoading: !catalogReady && !dataError, refreshError, isAuthLoading: isAuthLoading || permissionLoading || (!!session && verifiedToken !== session.access_token),
    isBackendConnected, refreshData: refreshVisibleData, activeViewerDoc, setActiveViewerDoc, viewingDocumentId,
    setViewingDocumentId, addEvent, updateEvent, deleteEvent, toggleEventStatus, uploadEventImage,
    addDocument, updateDocument, deleteDocument, reorderDocument, moveDocument,
    sponsors, sponsorsAvailable, sponsorsError, sponsorCategories, sponsorCategoriesAvailable, sponsorCategoriesError,
    saveSponsor, deleteSponsor, toggleSponsorActive, uploadSponsorImage, saveSponsorCategory, deleteSponsorCategory,
    getDocumentsForEvent: id => namedDocuments.filter(doc => doc.eventId === id).sort((first, second) => first.order - second.order),
    getEventById: id => events.find(event => event.id === id),
    getDocumentById: id => namedDocuments.find(doc => doc.id === id),
  }}>{children}</EquestrianContext.Provider>;
};
export const useEquestrian = () => {
  const context = useContext(EquestrianContext);
  if (!context) throw new Error('EquestrianProvider no disponible.');
  return context;
};
