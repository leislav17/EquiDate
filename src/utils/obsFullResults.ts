import { liveStandings, liveStatusLabels } from './liveStandings.ts';
import { standingsEntriesForObs, type ObsData } from './obsLive.ts';
import { obsStartRows, type ObsStartRow } from './obsStartOrder.ts';

export type ObsFullRow = ObsStartRow & { place: string };

export function obsResultPlace(value: unknown): string {
  if (typeof value !== 'string' && typeof value !== 'number') return '–';
  const text = String(value).trim();
  const ordinal = text.match(/^([1-9]\d*)\s*(?:\.?[°ºª.]|\.?(?:er|ro|do|to))?$/i);
  return ordinal ? ordinal[1] + '°' : !text || /^[-–—]+$/.test(text) ? '–' : text;
}

export function obsOfficialRows(value: unknown): ObsFullRow[] {
  if (!Array.isArray(value)) return [];
  const ranks = new Map(value.filter(row => row && typeof row === 'object').map(row => [row.position, row.rank]));
  return obsStartRows(value).map(row => ({ ...row, place: obsResultPlace(ranks.get(row.position)) }));
}

export function obsFinishedLiveRows(data: ObsData): ObsFullRow[] {
  if (!data.finishedAt) return [];
  const entries = standingsEntriesForObs(data);
  const options = { rankOptimal: true, rankDoubleRound: true, doubleRoundOrder: data.doubleRoundOrder ?? undefined };
  const standings = liveStandings(data.entry, entries, data.outcomes, data.limits, options);
  const provisional = standings.isTod
    ? liveStandings(data.entry, entries, data.outcomes, data.limits, { ...options, rankOptimal: false })
    : standings;
  const rows = standings.groups.flatMap(group => {
    const rest = provisional.groups.find(other => other.label === group.label)?.ranked
      .filter(row => !group.ranked.some(ranked => ranked.key === row.key)) ?? [];
    return [
      ...group.ranked.map(row => ({ ...row, place: obsResultPlace(row.rank) })),
      ...group.initial.map(row => ({ ...row, place: obsResultPlace(row.rank) })),
      ...rest.map(row => ({ ...row, place: '–' })),
      ...group.terminal.map(row => ({ ...row, place: obsResultPlace(
        row.second.status ? liveStatusLabels[row.second.status] : row.first.status ? liveStatusLabels[row.first.status] : null,
      ) })),
    ];
  });
  return [...rows, ...entries.filter(row => row.absent).map(row => ({ ...row, place: 'NP' }))].map((row, index) => ({
    position: index + 1, rider: row.rider, horse: row.horse, category: row.category ?? '', club: row.club ?? '', place: row.place,
  }));
}
