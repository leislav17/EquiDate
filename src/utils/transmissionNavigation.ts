export type TransmissionView = 'start-list' | 'live-results' | 'championship-live-results' | 'results' | 'document';
export type TransmissionSelection = { kind: TransmissionView; id: string };
export type TransmissionDestination = { dayId: string; arenaId?: string; selection?: TransmissionSelection };

const views = new Set<TransmissionView>(['start-list','live-results','championship-live-results','results','document']);
const isView = (value: string): value is TransmissionView => views.has(value as TransmissionView);
const isId = (value: string | undefined): value is string => !!value && /^[a-z0-9_-]{1,150}$/i.test(value);

/** Supports the original day[/arena] route and a nested, portable list selection. */
export function parseTransmissionRoute(route: string): TransmissionDestination {
  const parts = route.replace(/\/+$/, '').split('/');
  const [dayId, next] = parts;
  if (!next) return { dayId };
  const hasArena = !isView(next);
  const arenaId = hasArena ? next : undefined;
  const offset = hasArena ? 2 : 1;
  const [kind, id] = parts.slice(offset);
  const selection = parts.length === offset + 2 && isView(kind) && isId(id) ? {kind,id} : undefined;
  return {dayId,arenaId,selection};
}

export function transmissionPath(event: {id: string; slug?: string}, destination: TransmissionDestination): string {
  const {dayId, arenaId, selection} = destination;
  const parts = [event.slug || event.id, 'transmission', dayId];
  if (arenaId) parts.push(arenaId);
  if (selection) parts.push(selection.kind, selection.id);
  return '/' + parts.map(encodeURIComponent).join('/');
}

type Track = {eventId:string; date:string; arenaId?:string};
type ClassRecord = {id:string;eventId:string;date:string;arenaId?:string|null};
type DocumentRecord = {id:string;eventId:string;eventDate:string|null;classId?:string|null};

/** Never open a class from a different event, date or track through a shared link. */
export function transmissionSelectionAvailable(selection: TransmissionSelection, track: Track,
  classes: ClassRecord[], documents: DocumentRecord[]): boolean {
  const matches = (entry: ClassRecord) => entry.eventId === track.eventId &&
    entry.date === track.date && (!track.arenaId || entry.arenaId === track.arenaId);
  if (selection.kind !== 'document') return classes.some(entry => entry.id === selection.id && matches(entry));
  return documents.some(doc => doc.id === selection.id && doc.eventId === track.eventId &&
    doc.eventDate === track.date && (!doc.classId || classes.some(entry=>entry.id===doc.classId && matches(entry))));
}
