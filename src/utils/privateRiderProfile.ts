export const PRIVATE_RIDER_SLUG = 'matias-albarracin';
export const PRIVATE_RIDER_PORTAL = '/jinetes';
export const PRIVATE_RIDER_PATH = '/' + PRIVATE_RIDER_SLUG;

const privateRiderSlugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export function privateRiderPath(slug: string) {
  if (slug.length > 100 || !privateRiderSlugPattern.test(slug)) return undefined;
  return slug === PRIVATE_RIDER_SLUG ? PRIVATE_RIDER_PATH : '/perfil/' + slug;
}

export function privateRiderSlugFromPath(path: string) {
  if (path === PRIVATE_RIDER_PATH || path === PRIVATE_RIDER_PATH + '/') return PRIVATE_RIDER_SLUG;
  const slug = path.match(/^\/perfil\/([^/]+)\/?$/)?.[1];
  return slug && privateRiderPath(slug) ? slug : undefined;
}

export function isPrivateRiderPortal(path: string) {
  return path === PRIVATE_RIDER_PORTAL || path === PRIVATE_RIDER_PORTAL+'/';
}

export function isPrivateRiderPath(path: string) {
  return Boolean(privateRiderSlugFromPath(path));
}

export type PrivateRiderRow = {
  date: string;
  event: string;
  arena: string;
  class_name: string;
  class_number: string;
  horse: string;
  path?: string;
};
export type PrivateUpcoming = PrivateRiderRow & { entry_number: string; scheduled_time?: string; schedule_status?: string };
export type PrivateMark = { label: string; faults?: string; time?: string };
export type PrivateResult = PrivateRiderRow & { rank: string; marks?: PrivateMark[]; total_faults?: string };
export type PrivateResultSort = 'date' | 'rank' | 'horse';
export type PrivateRiderData = { name: string; upcoming: PrivateUpcoming[]; results: PrivateResult[] };

export function privateRiderDate(input: string) {
  const match = input.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return match ? `${match[3]}/${match[2]}/${match[1]}` : input;
}

export function privateRiderRank(rank: string) {
  return /^\d+$/.test(rank) ? rank + '°' : rank || '—';
}

const markTime = (time?: string) => time?.replace('.', ',') || '–';
const markPair = (mark: PrivateMark) => [mark.faults ?? '–', markTime(mark.time)];
const isPhase = (label: string) => /^fase\s*[12]$/i.test(label.trim());

export function privateRiderMarks(result: Pick<PrivateResult, 'marks' | 'total_faults'>) {
  const marks = result.marks ?? [];
  const [first, second] = marks;
  const label = marks.map(m => [m.label, m.faults == null ? '' : `Faltas: ${m.faults}`, m.time == null ? '' : `Tiempo: ${markTime(m.time)} segundos`].filter(Boolean).join(', '));
  if (!first) return { text: '–', label: 'Sin faltas ni tiempo registrados' };
  if (marks.length === 1 && first.faults == null && first.time != null)
    return { text: markTime(first.time), label: label.join('; ') };
  if (marks.length === 2 && /^desempate$/i.test(second.label.trim()))
    return { text: [first.faults ?? '–', ...markPair(second)].join(' / '), label: label.join('; ') };
  if (marks.length === 2 && marks.every(m => isPhase(m.label)) && second.time != null) {
    const total = result.total_faults ?? (
      first.faults != null && second.faults != null && /^\d+$/.test(first.faults) && /^\d+$/.test(second.faults)
        ? String(Number(first.faults) + Number(second.faults)) : undefined);
    if (total != null) return { text: [total, markTime(second.time)].join(' / '), label: `Faltas totales: ${total}; tiempo de la segunda fase: ${markTime(second.time)} segundos` };
  }
  return { text: marks.flatMap(markPair).join(' / '), label: label.join('; ') };
}

export function filterPrivateResults(rows: PrivateResult[], horse: string, year: string) {
  return rows.filter(row => (!horse || row.horse === horse) && (!year || row.date.startsWith(year + '-')));
}

export function sortPrivateResults(rows: PrivateResult[], sort: PrivateResultSort) {
  const rank = (value: string) => /^\d+$/.test(value.trim()) ? Number(value) : Infinity;
  return [...rows].sort((a,b) => {
    const byDate = b.date.localeCompare(a.date);
    if (sort === 'rank') {
      const x = rank(a.rank), y = rank(b.rank);
      return (x === y ? 0 : x < y ? -1 : 1) || byDate;
    }
    if (sort === 'horse') return Number(!a.horse?.trim()) - Number(!b.horse?.trim()) ||
      (a.horse || '').localeCompare(b.horse || '', 'es', {sensitivity:'base',numeric:true}) || byDate;
    return byDate;
  });
}

export function groupPrivateUpcoming(rows: PrivateUpcoming[]) {
  const groups = new Map<string, PrivateUpcoming[]>();
  for (const row of rows) {
    const key = JSON.stringify([row.date,row.event,row.arena,row.class_number,row.class_name]);
    const group = groups.get(key) || [];
    group.push(row);
    groups.set(key, group);
  }
  return [...groups.values()];
}

export function privateRiderTime(time?: string, status?: string) {
  const match = time?.match(/^([01]\d|2[0-3]):[0-5]\d/);
  if (!match) return '';
  const label = status === 'estimated' ? 'aprox.' : status === 'official' ? 'oficial' : '';
  return [match[0],label].filter(Boolean).join(' ');
}

export function privateRiderStartList(path?: string) {
  return path && /^\/[a-z0-9]+(?:-[a-z0-9]+)*\/start-list\/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(path) ? path : undefined;
}

export function privateRiderResultsPath(path?: string) {
  return path && /^\/[a-z0-9]+(?:-[a-z0-9]+)*\/results\/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(path) ? path : undefined;
}

type RiderSessionStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
const tokenPattern = /^[a-f0-9]{64}$/;
const sessionKey = (slug: string) => 'equidate:private-rider-session:' + slug;

// The server remains authoritative for expiry, revocation, and which profile this token can read.
export function readPrivateRiderSession(slug: string, storage?: RiderSessionStorage): string {
  try {
    const token = (storage ?? window.sessionStorage).getItem(sessionKey(slug));
    return token && tokenPattern.test(token) ? token : '';
  } catch { return ''; }
}

export function savePrivateRiderSession(slug: string, token: string, storage?: RiderSessionStorage): void {
  try {
    const session = storage ?? window.sessionStorage;
    if (tokenPattern.test(token)) session.setItem(sessionKey(slug),token);
    else session.removeItem(sessionKey(slug));
  } catch { /* A restricted tab can still use the in-memory session. */ }
}
