export const PRIVATE_RIDER_SLUG = 'matias-albarracin';
export const PRIVATE_RIDER_PATH = '/' + PRIVATE_RIDER_SLUG;

export function isPrivateRiderPath(path: string) {
  return path === PRIVATE_RIDER_PATH || path === PRIVATE_RIDER_PATH + '/';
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
