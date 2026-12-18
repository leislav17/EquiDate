import { liveStandings, liveStatusLabels, type LiveScore } from './liveStandings.ts';
import { standingsEntriesForObs, type ObsData } from './obsLive.ts';
import type { ObsStartRow } from './obsStartOrder.ts';
import { liveParts } from './livePhases.ts';
import { categoryKey, liveCategoryName } from './competitionCatalog.ts';

export type ObsFullRow = ObsStartRow & { place: string; marks: string };

export function obsResultPlace(value: unknown): string {
  if (typeof value !== 'string' && typeof value !== 'number') return '–';
  const text = String(value).trim();
  const ordinal = text.match(/^([1-9]\d*)\s*(?:\.?[°ºª.]|\.?(?:er|ro|do|to))?$/i);
  return ordinal ? ordinal[1] + '°' : !text || /^[-–—]+$/.test(text) ? '–' : text;
}

const formatObsTime = (time: number | null) => time == null ? '–' : time.toFixed(2).replace('.', ',');
const pair = (score: LiveScore) => `${score.faults ?? '–'} / ${formatObsTime(score.seconds)}`;

export function obsResultMarks(entry: ObsData['entry'], first: LiveScore, second: LiveScore): string {
  if (first.status) return '';
  const parts = liveParts(entry);
  const hasFirst = first.faults != null || first.seconds != null;
  const hasSecond = second.faults != null || second.seconds != null;
  if (parts.tableC) return first.seconds == null ? '' : formatObsTime(first.seconds);
  if (!hasFirst) return '';
  if (parts.qualifiedSecond && !parts.jumpOff) {
    return hasSecond && !second.status ? `${pair(first)} / ${pair(second)}` : pair(first);
  }
  if (parts.jumpOff && hasSecond && !second.status)
    return `${first.faults ?? '–'} / ${pair(second)}`;
  if ((parts.specialPhases || parts.regularPhases) && hasSecond && !second.status)
    return pair({faults:first.faults == null || second.faults == null ? null : first.faults + second.faults,seconds:second.seconds});
  return pair(first);
}

export function obsFinishedLiveRows(data: ObsData): ObsFullRow[] {
  if (!data.finishedAt) return [];
  const entries = standingsEntriesForObs(data);
  const options = { rankOptimal: true, rankDoubleRound: true, doubleRoundOrder: data.doubleRoundOrder ?? undefined };
  const standings = liveStandings(data.entry, entries, data.outcomes, data.limits, options);
  const provisional = standings.isTod
    ? liveStandings(data.entry, entries, data.outcomes, data.limits, { ...options, rankOptimal: false })
    : standings;
  const absentByCategory = new Map<string, ObsFullRow[]>();
  for (const row of entries.filter(row=>row.absent)) {
    const category=liveCategoryName(data.entry.catalog,row.category) || row.category || '';
    const key=categoryKey(category);
    const absent=absentByCategory.get(key) ?? [];
    absent.push({position:0,rider:row.rider,horse:row.horse,category,club:row.club ?? '',place:'NSP',marks:''});
    absentByCategory.set(key,absent);
  }
  const rows = standings.groups.flatMap(group => {
    const rest = provisional.groups.find(other => other.label === group.label)?.ranked
      .filter(row => !group.ranked.some(ranked => ranked.key === row.key)) ?? [];
    const secondTerminalKeys=new Set(group.secondTerminal?.map(row=>row.key));
    const classified = [
      ...group.ranked.map(row => ({ ...row, place: obsResultPlace(row.rank) })),
      ...group.waiting.map(row => ({ ...row, place: '–' })),
      ...(group.secondTerminal ?? []).map(row => ({ ...row, place: obsResultPlace(row.rank) })),
      ...group.initial.map(row => ({ ...row, place: obsResultPlace(row.rank) })),
      ...rest.map(row => ({ ...row, place: '–' })),
      ...group.terminal.map(row => ({ ...row, place: obsResultPlace(
        row.second.status ? liveStatusLabels[row.second.status] : row.first.status ? liveStatusLabels[row.first.status] : null,
      ) })),
    ].map(row=>({position:0,rider:row.rider,horse:row.horse,category:row.category ?? '',club:row.club ?? '',place:row.place,
      marks:[obsResultMarks(data.entry,row.first,row.second),secondTerminalKeys.has(row.key) && row.second.status ? liveStatusLabels[row.second.status] : ''].filter(Boolean).join(' / ')}));
    const key=categoryKey(group.label === 'Sin categoría' ? '' : group.label);
    const absent=absentByCategory.get(key) ?? [];
    absentByCategory.delete(key);
    return [...classified,...absent];
  });
  return [...rows,...[...absentByCategory.values()].flat()].map((row,index)=>({...row,position:index+1}));
}
