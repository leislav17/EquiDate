import type { ClassCatalog } from './competitionCatalog.ts';
import { categoryKey } from './competitionCatalog.ts';
import { combinedLiveKeys, orderLiveEntries } from './liveOrder.ts';
import { publicLiveRiderName } from './publicLiveNames.ts';
import { liveParts } from './livePhases.ts';
import { liveStandings, type LiveOutcome, type StandingsEntry } from './liveStandings.ts';
import { liveQualifiedKeys, type QualificationLimits } from './liveQualificationLimits.ts';
import type { LiveTimeLimits } from './liveTimeLimits.ts';

export const OBS_PATH = '/obs/prueba/';
export const OBS_SIZE = { width: 480, height: 460 };
export const OBS_REFRESH_MS = 5000;
export const OBS_JUMP_OFF_SIZE = { width: OBS_SIZE.width, height: 560 };
export const OBS_JUMP_OFF_PAGE_SIZE = 15;
export const OBS_DOUBLE_ROUND_PAGE_SIZE = 5;
export function obsSecondRoundPages<T>(rows: readonly T[], jumpOff: boolean): T[][] {
  const size=jumpOff?OBS_JUMP_OFF_PAGE_SIZE:OBS_DOUBLE_ROUND_PAGE_SIZE;
  return Array.from({length:Math.ceil(rows.length/size)},(_,i)=>rows.slice(i*size,(i+1)*size));
}
/** Keep each jump-off category together, without changing entry order within it. */
export function obsJumpOffCategoryPages<T extends {category: string}>(rows: readonly T[]): T[][] {
  const groups = new Map<string,T[]>();
  for (const row of rows) {
    const key = categoryKey(row.category);
    const group = groups.get(key);
    if (group) group.push(row);
    else groups.set(key, [row]);
  }
  return [...groups.values()].flatMap(group => obsSecondRoundPages(group, true));
}
export const OBS_JUMP_OFF_PAGE_MS = 6000;
const classIdPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export function obsClassId(path: string, prefix = OBS_PATH): string | null {
  const id = path.replace(/\/$/, '').slice(prefix.length);
  return path.startsWith(prefix) && classIdPattern.test(id) ? id : null;
}

export type ObsClass = {
  name: string; description?: string; catalog?: ClassCatalog | null; liveFormat?: string | null;
};
type Pair = { rider: string; horse: string; category?: string; club?: string };
type Mark = NonNullable<StandingsEntry['mark']>;
export type ObsData = {
  entry: ObsClass;
  versionId: string | null;
  entries: (Pair & { position: number })[];
  marks: (Mark & { position: number })[];
  manual: (Pair & Mark & { id: string })[];
  noShows: number[];
  manualNoShows: string[];
  qualifiers: string[];
  liveOrder?: number[] | null;
  combinedOrder?: string[] | null;
  doubleRoundOrder?: string[] | null;
  outcomes: LiveOutcome[];
  limits: LiveTimeLimits;
  finishedAt?: string | null;
  qualificationLimits?: QualificationLimits;
};

type TopRow = Pair & { key: string; rank: number; faults: number; seconds: number; stage?: string; timeOnly?: boolean };

export function standingsEntriesForObs(data: ObsData): StandingsEntry[] {
  const { versionId, entries, marks, manual } = data;
  const qualifierKeys = new Set(data.qualifiers);
  const byPosition = new Map(marks.map(mark => [mark.position, mark]));
  return [
    ...entries.map(pair => ({
      ...pair, rider: publicLiveRiderName(pair.rider), key: `p:${pair.position}`, mark: byPosition.get(pair.position),
      qualified: qualifierKeys.has(`p:${versionId}:${pair.position}`),
      absent: data.noShows.includes(pair.position),
    })),
    ...manual.map(pair => ({
      ...pair, rider: publicLiveRiderName(pair.rider), key: `m:${pair.id}`, mark: pair,
      qualified: qualifierKeys.has(`m:${pair.id}`), absent: data.manualNoShows.includes(pair.id),
    })),
  ];
}

export function obsJumpOffParticipants(data: ObsData) {
  if (!liveParts(data.entry).jumpOff) return [];
  const standings = liveStandings(data.entry, standingsEntriesForObs(data), data.outcomes, data.limits);
  const clear = new Map<string, Pair & { category: string }>();
  for (const group of standings.groups) {
    if (!categoryKey(group.label) || group.label === 'Sin categoría') continue;
    const rows = [...group.ranked, ...group.waiting, ...group.initial, ...group.terminal,
      ...standings.pending.filter(row => categoryKey(row.category ?? '') === categoryKey(group.label))];
    const clearRows = rows.filter(row => !row.first.status && row.first.faults === 0 && row.first.seconds != null);
    // A single clear is still the provisional winner, not a jump-off field.
    if (clearRows.length < 2 && !group.jumping) continue;
    for (const row of clearRows) {
      if (row.qualified) clear.set(row.key, { rider: row.rider, horse: row.horse, category: group.label });
    }
  }
  const order = combinedLiveKeys(orderLiveEntries(data.entries, data.liveOrder).map(row => row.position),
    data.manual.map(row => row.id), data.combinedOrder);
  return order.flatMap(key => {
    const pair = clear.get(key);
    return pair ? [{ ...pair, key }] : [];
  });
}

/** Completed clear first rounds, not the qualified second-round starting order. */
export function obsDoubleRoundFirstClears(data: ObsData) {
  const { jumpOff, qualifiedSecond } = liveParts(data.entry);
  if (jumpOff || !qualifiedSecond || data.finishedAt) return [];
  const { doubleRoundCandidates } = liveStandings(data.entry, standingsEntriesForObs(data), data.outcomes, data.limits);
  const clears = new Map(doubleRoundCandidates.flatMap(({ key, rider, horse, category, first }) =>
    first.faults === 0 && category && categoryKey(category) ? [[key, { key, rider, horse, category }] as const] : []));
  const order = combinedLiveKeys(orderLiveEntries(data.entries, data.liveOrder).map(row => row.position),
    data.manual.map(row => row.id), data.combinedOrder);
  return order.flatMap(key => {
    const pair = clears.get(key);
    return pair ? [pair] : [];
  });
}

export function obsConfirmedDoubleRoundOrder(data: ObsData) {
  const { jumpOff, qualifiedSecond } = liveParts(data.entry);
  if (jumpOff || !qualifiedSecond) return [];
  const entries = standingsEntriesForObs(data);
  const byKey = new Map(entries.map(row => [row.key, row]));
  const r1Order = combinedLiveKeys(orderLiveEntries(data.entries, data.liveOrder).map(row => row.position),
    data.manual.map(row => row.id), data.combinedOrder);
  const orderedEntries = data.limits.doubleRoundMode === 'faults_only'
    ? r1Order.flatMap(key => { const row = byKey.get(key); return row ? [row] : []; })
    : entries;
  const { secondRoundOrder, secondRoundPublished } = liveStandings(data.entry, orderedEntries, data.outcomes, data.limits, {
    doubleRoundOrder: data.doubleRoundOrder ?? undefined,
  });
  return secondRoundPublished ? secondRoundOrder : [];
}

export function obsSecondRoundParticipants(data: ObsData) {
  if (liveParts(data.entry).jumpOff) return obsJumpOffParticipants(data);
  return obsConfirmedDoubleRoundOrder(data).flatMap(({ key, rider, horse, category }) =>
    category && categoryKey(category) ? [{ key, rider, horse, category }] : []);
}

/** Select the OBS roster that precedes the actual Top 3. */
export function obsPreTopThreeRoster(data: ObsData) {
  const { jumpOff } = liveParts(data.entry);
  const confirmed = obsSecondRoundParticipants(data);
  if (jumpOff) return { title: 'Participantes del desempate', participants: confirmed, byCategory: true };
  if (confirmed.length) return { title: 'Participantes del segundo recorrido', participants: confirmed, byCategory: false };
  return { title: 'SIN FALTAS 1° RECORRIDO', participants: obsDoubleRoundFirstClears(data), byCategory: true };
}

export function obsDisplay(data: ObsData) {
  const { entry } = data;
  const { jumpOff: isJumpOff, qualifiedSecond, regularPhases, specialPhases } = liveParts(entry);
  const doubleRound = qualifiedSecond && !isJumpOff;
  const standings = liveStandings(entry, standingsEntriesForObs(data), data.outcomes, data.limits, {
    rankOptimal: true, rankDoubleRound: doubleRound, doubleRoundOrder: data.doubleRoundOrder ?? undefined,
  });
  const categories = new Map<string, { label: string; leaders: TopRow[] }>();
  if (doubleRound && !standings.secondRoundStarted) return [];
  for (const { label, ranked, jumping } of standings.groups) {
    const key = categoryKey(label);
    if (!key || label === 'Sin categoría') continue;
    if (isJumpOff && !jumping) continue;
    // Keep only clear combinations with a completed jump-off; re-rank after filtering.
    const rows = isJumpOff ? ranked.filter(row => row.qualified && row.first.faults === 0) : ranked;
    let jumpOffRank = 0;
    const leaders = rows.flatMap((row, index) => {
      const score = qualifiedSecond || regularPhases || specialPhases ? row.second : row.first;
      const faults = (specialPhases || doubleRound) && row.first.faults != null && score.faults != null
        ? row.first.faults + score.faults : score.faults;
      if (score.status || score.seconds == null || faults == null) return [];
      if (isJumpOff) {
        const previous = rows[index - 1]?.second;
        if (!previous || previous.faults !== score.faults || previous.seconds !== score.seconds) jumpOffRank = index + 1;
      }
      const rank = isJumpOff ? jumpOffRank : row.rank;
      if (rank == null || rank > 3) return [];
      const stage = isJumpOff ? 'Desempate' : doubleRound ? 'Total · Recorrido 2' : specialPhases ? 'Total · Fase 2' : regularPhases ? 'Fase 2' : undefined;
      return [{ key: row.key, rider: row.rider, horse: row.horse, rank, faults, seconds: score.seconds, stage, ...(standings.tableC ? { timeOnly: true } : {}) }];
    });
    if (leaders.length) categories.set(key, { label, leaders });
  }
  return [...categories.values()].sort((a, b) => a.label.localeCompare(b.label, 'es-AR', { numeric: true }));
}

export const OBS_CLASSIFICATION_PAGE_SIZE = 4;

export function obsShowsClassification(data: ObsData) {
  return !!data.finishedAt && Object.values(data.qualificationLimits ?? {}).some(count => count > 0);
}

export function obsClassificationPages(data: ObsData): {label: string; leaders: TopRow[]}[][] {
  if (!obsShowsClassification(data)) return [];
  const { jumpOff, qualifiedSecond, regularPhases, specialPhases } = liveParts(data.entry);
  const doubleRound = qualifiedSecond && !jumpOff;
  const standings = liveStandings(data.entry, standingsEntriesForObs(data), data.outcomes, data.limits, {
    rankOptimal: true, rankDoubleRound: doubleRound, doubleRoundOrder: data.doubleRoundOrder ?? undefined,
  });
  const qualified = liveQualifiedKeys(standings.groups, data.qualificationLimits ?? {});
  const pages: {label: string; leaders: TopRow[]}[][] = [];
  let remaining = 0;
  for (const group of [...standings.groups].sort((a, b) => a.label.localeCompare(b.label, 'es-AR', { numeric: true }))) {
    const rows = [...group.ranked.map(row => ({row, initial: false})), ...group.initial.map(row => ({row, initial: true}))];
    const leaders = rows.flatMap(({row, initial}): TopRow[] => {
      if (!qualified.has(row.key) || row.rank == null) return [];
      const second = !initial && (regularPhases || specialPhases ||
        (jumpOff && group.jumping) || (doubleRound && standings.secondRoundStarted));
      const score = second ? row.second : row.first;
      if (score.status || score.faults == null || score.seconds == null) return [];
      const total = second && (specialPhases || doubleRound);
      const faults = total ? (row.first.faults ?? 0) + score.faults : score.faults;
      const stage = second
        ? jumpOff ? 'Desempate' : doubleRound ? 'Total · Recorrido 2' : specialPhases ? 'Total · Fase 2' : 'Fase 2'
        : qualifiedSecond ? 'Recorrido inicial' : undefined;
      return [{key: row.key, rider: row.rider, horse: row.horse, rank: row.rank, faults, seconds: score.seconds, stage,
        ...(standings.tableC ? {timeOnly: true} : {})}];
    }).sort((a,b) => a.rank-b.rank);
    // Fill the free slots with the next category without changing the original ranks.
    for (let start = 0; start < leaders.length;) {
      if (remaining === 0) {
        pages.push([]);
        remaining = OBS_CLASSIFICATION_PAGE_SIZE;
      }
      const part = leaders.slice(start, start + remaining);
      pages[pages.length - 1].push({ label: group.label, leaders: part });
      start += part.length;
      remaining -= part.length;
    }
  }
  return pages;
}
