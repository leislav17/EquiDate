import { competitionCategoryLabel } from "./competitionCategories.ts";
import { categoryKey, liveCategoryName, liveTimingCategory, type ClassCatalog } from './competitionCatalog.ts';
import { mergeSecondRoundOrder } from './liveOrder.ts';
import { liveParts } from './livePhases.ts';
import { liveClassHeight, resolvePartTimes, timeGroup, totalLiveFaults, tableCAdjustedTime, tableCKnockdownSeconds, type LiveTimeLimits } from './liveTimeLimits.ts';

export const liveStatusLabels = { pending: 'Pendiente', retired: 'RET', eliminated: 'ELIM', no_show: 'NSP' } as const;
export type LiveStatus = keyof typeof liveStatusLabels;
export type LiveOutcome = { entry_key: string; part: 1 | 2; status: LiveStatus; known_faults: number | null; recorded_order?: number };
export type StandingsEntry = {
  key: string; rider: string; horse: string; category?: string; club?: string | null; qualified?: boolean; absent?: boolean;
  mark?: { obstacle_faults: number | null; time_seconds: number | null; phase2_faults: number | null; phase2_seconds: number | null } | null;
};
type Rules = { catalog?: ClassCatalog | null; liveFormat?: string | null; name?: string; description?: string };
export type LiveScore = { faults: number | null; seconds: number | null; status?: LiveStatus };
type Row = StandingsEntry & { first: LiveScore; second: LiveScore; rank?: number; reason?: string };
export const isTerminalLiveStatus = (status?: LiveStatus | '') => status === 'retired' || status === 'eliminated' || status === 'no_show';
const complete = (score: LiveScore) => !score.status && score.faults != null && score.seconds != null;
const attempted = (score: LiveScore) => !!score.status || score.faults != null || score.seconds != null;
const clean = (v: string | undefined) => v?.trim() || '';

function rankBy(rows: Row[], compare: (a: Row, b: Row) => number, offset = 0): Row[] {
  const sorted = [...rows].sort(compare);
  let rank = 0;
  return sorted.map((row, i) => {
    const last = sorted[i - 1];
    if (!last || compare(last, row) !== 0) rank = offset + i + 1;
    return { ...row, rank };
  });
}

function sortAndRank(rows: Row[], part: 'first' | 'second', offset = 0): Row[] {
  return rankBy(rows, (a, b) => a[part].faults! - b[part].faults! || a[part].seconds! - b[part].seconds!, offset);
}

const compareSpecialPhases = (a: Row, b: Row) =>
  (a.first.faults! + a.second.faults!) - (b.first.faults! + b.second.faults!) ||
  a.second.seconds! - b.second.seconds!;

export function liveStandings(rules: Rules, entries: StandingsEntry[], outcomes: LiveOutcome[], limits: LiveTimeLimits, { rankOptimal = false, rankDoubleRound = false, doubleRoundOrder }: { rankOptimal?: boolean; rankDoubleRound?: boolean; doubleRoundOrder?: readonly string[] } = {}) {
  const { jumpOff, qualifiedSecond, twoPhases, specialPhases: isSpecialPhases,
    regularPhases: isRegularPhases, tableC, firstTimeOptional } = liveParts(rules);
  const doubleRound = qualifiedSecond && !jumpOff;
  const faultsOnly = doubleRound && limits.doubleRoundMode === 'faults_only';
  const compareFirst = (a: Row, b: Row) => a.first.faults! - b.first.faults! || (faultsOnly ? 0 : a.first.seconds! - b.first.seconds!);
  const publicDoubleRound = doubleRound && rankDoubleRound;
  const behavior = rules.catalog?.definition.behavior;
  const knockdownSeconds = tableC ? tableCKnockdownSeconds(limits) : null;
  // Unknown first time is not a fabricated time or a time penalty.
  const firstComplete = (score: LiveScore) => complete(score) ||
    (firstTimeOptional && !score.status && score.faults != null && score.seconds == null);
  const isTod = behavior === 'TOD' || (!behavior && !twoPhases &&
    /(?:^|[^a-z])(?:tod|tiempo [oó]ptimo directo)(?:$|[^a-z])/i.test(`${rules.name ?? ''} ${rules.description ?? ''}`));
  // Do not guess the judging formula for legacy/other formats.
  const againstClock = behavior === 'TD' || (!behavior && !twoPhases &&
    /(?:^|[^a-z])(?:td|tiempo directo)(?:$|[^a-z])/i.test(`${rules.name ?? ''} ${rules.description ?? ''}`));
  const labels = { first: jumpOff ? 'Recorrido inicial' : qualifiedSecond ? 'Recorrido 1' : (twoPhases || isSpecialPhases) ? 'Fase 1' : 'Resultado',
    second: jumpOff ? 'Desempate' : qualifiedSecond ? 'Recorrido 2' : 'Fase 2' };
  const height = rules.catalog?.heightCm ?? liveClassHeight(rules.name, rules.description);
  const category = (row: StandingsEntry) => clean(liveCategoryName(rules.catalog, row.category)) || competitionCategoryLabel(row.category);
  const timingCategory = (row: StandingsEntry) => clean(liveTimingCategory(rules.catalog, row.category)) || clean(row.category);
  const byOutcome = new Map(outcomes.map(outcome => [`${outcome.entry_key}:${outcome.part}`, outcome]));
  const partTimes = ([1, 2] as const).map(part => {
    const partHeight = part === 2 ? rules.catalog?.secondHeightCm ?? height : height;
    const times = resolvePartTimes(limits[part], partHeight);
    const groups = new Set(entries.map(row => timeGroup(timingCategory(row), partHeight)));
    if (times.sharedAllowed == null && groups.has('school') !== groups.has('third'))
      times.sharedAllowed = groups.has('school') ? times.schoolAllowed : times.thirdAllowed;
    if (times.sharedOptimal == null && groups.has('school') !== groups.has('third'))
      times.sharedOptimal = groups.has('school') ? times.schoolOptimal : times.thirdOptimal;
    return { times, partHeight };
  });
  const optimalFor = (row: StandingsEntry) => {
    const { times, partHeight } = partTimes[0];
    return times[`${timeGroup(timingCategory(row), partHeight)}Optimal`] ?? times.sharedOptimal;
  };
  const hasOptimal = (row: StandingsEntry) => {
    const optimal = optimalFor(row);
    return optimal != null && Number.isFinite(optimal) && optimal > 0;
  };
  const compareTodProvisional = (a: Row, b: Row) => {
    const faults = a.first.faults! - b.first.faults!;
    if (faults) return faults;
    if (a.first.seconds == null) return b.first.seconds == null ? 0 : 1;
    if (b.first.seconds == null) return -1;
    return a.first.seconds - b.first.seconds;
  };
  const compareTod = (a: Row, b: Row) => {
    const faults = a.first.faults! - b.first.faults!;
    if (faults || !hasOptimal(a) || !hasOptimal(b)) return faults;
    if (a.first.seconds == null) return b.first.seconds == null ? 0 : 1;
    if (b.first.seconds == null) return -1;
    // Marks have hundredth-second precision. Integer arithmetic keeps equal distances tied.
    const aTime = Math.round(a.first.seconds * 100), bTime = Math.round(b.first.seconds * 100);
    const aDistance = Math.abs(aTime - Math.round(optimalFor(a)! * 100));
    const bDistance = Math.abs(bTime - Math.round(optimalFor(b)! * 100));
    return aDistance - bDistance || aTime - bTime;
  };
  const optimalByGroup = new Map<string, number>();
  if (isTod) {
    for (const row of entries) {
      if (!row.absent && hasOptimal(row)) optimalByGroup.set(timeGroup(timingCategory(row), height), optimalFor(row)!);
    }
    if (!entries.length && partTimes[0].times.sharedOptimal != null && partTimes[0].times.sharedOptimal! > 0)
      optimalByGroup.set('shared', partTimes[0].times.sharedOptimal!);
  }
  const optimalTimes = [...optimalByGroup].map(([group, seconds]) => ({ group, seconds }));
  const todUsesOptimal = optimalTimes.length > 0;
  const score = (row: StandingsEntry, part: 1 | 2): LiveScore => {
    if (part === 2 && (!(twoPhases || isSpecialPhases) || (qualifiedSecond && !row.qualified))) return { faults: null, seconds: null };
    const exception = byOutcome.get(`${row.key}:${part}`);
    if (exception) return { faults: exception.known_faults, seconds: null, status: exception.status };
    const faults = part === 1 ? row.mark?.obstacle_faults : row.mark?.phase2_faults;
    const seconds = part === 1 ? row.mark?.time_seconds : row.mark?.phase2_seconds;
    if (tableC) return { faults: faults ?? null, seconds: tableCAdjustedTime(seconds, faults, knockdownSeconds) };
    const { times, partHeight } = partTimes[part - 1];
    const total = totalLiveFaults(faults, seconds, times[`${timeGroup(timingCategory(row), partHeight)}Allowed`]);
    return { faults: total === '' ? null : total, seconds: seconds == null ? null : Number(seconds) };
  };
  const firstScores = new Map(entries.map(entry => [entry.key, score(entry, 1)]));
  const firstRoundComplete = doubleRound && entries.length > 0 && entries.every(entry => {
    if (entry.absent) return true;
    const first = firstScores.get(entry.key)!;
    return complete(first) || isTerminalLiveStatus(first.status);
  });
  const pending: Row[] = [];
  const terminal = new Map<string, { label: string; entries: { row: Row; order: number }[] }>();
  const groups = new Map<string, { label: string; rows: Row[] }>();
  for (const entry of entries) {
    if (entry.absent) continue;
    const first = firstScores.get(entry.key)!, second = score(entry, 2);
    const label = category(entry);
    const row: Row = { ...entry, category: label, first, second };
    if (!attempted(first) && !attempted(second)) {
      pending.push({ ...row, reason: 'Sin resultado' });
      continue;
    }
    const terminalPart = (publicDoubleRound && !firstRoundComplete ? [first] : [first, second]).findIndex(s => isTerminalLiveStatus(s.status));
    if (terminalPart !== -1) {
      const key = categoryKey(label) || label;
      const group = terminal.get(key) ?? { label, entries: [] };
      group.entries.push({ row, order: byOutcome.get(`${entry.key}:${terminalPart + 1}`)?.recorded_order ?? Infinity });
      terminal.set(key, group);
      continue;
    }
    const missingMark = first.status === 'pending' || (attempted(first) && !firstComplete(first)) ||
      (!publicDoubleRound && (second.status === 'pending' || (attempted(second) && !complete(second)))) ||
      (isSpecialPhases && (!firstComplete(first) || !complete(second) || second.seconds! <= 0));
    if (!label || (missingMark && !(isTod && first.faults != null))) {
      row.reason = [!label ? 'Sin categoría' : '', missingMark ? 'Pendiente' : ''].filter(Boolean).join(' · ');
      pending.push(row);
      continue;
    }
    const key = categoryKey(label) || label;
    const group = groups.get(key) ?? { label, rows: [] };
    group.rows.push(row);
    groups.set(key, group);
  }
  // A category can have only RET/ELIM; it still belongs in the results.
  for (const [key, group] of terminal) {
    if (!groups.has(key)) groups.set(key, { label: group.label, rows: [] });
  }
  // This is the order of entry for round two, not the overall classification.
  // Sort on the same first-round totals shown publicly (including any time faults).
  const doubleRoundCandidates = doubleRound ? entries.flatMap<Row>(entry => {
    if (entry.absent) return [];
    const first = firstScores.get(entry.key)!;
    if (!complete(first)) return [];
    return [{ ...entry, category: category(entry), first, second: score(entry, 2) }];
  }).sort((a, b) => compareFirst(b, a)) : [];
  const qualifiers = doubleRoundCandidates.filter(row=>row.qualified);
  const secondRoundOrder=mergeSecondRoundOrder(qualifiers,doubleRoundOrder);
  const hasSecondResult = (row: Row) => complete(row.second) || isTerminalLiveStatus(row.second.status);
  const secondRoundPublished = firstRoundComplete && secondRoundOrder.length > 0;
  const secondRoundStarted = publicDoubleRound && secondRoundPublished && secondRoundOrder.some(hasSecondResult);
  const secondRoundWaiting = secondRoundStarted ? secondRoundOrder.filter(row=>!hasSecondResult(row)) : [];
  return { labels, firstScores, scoreFor: score, tableC, knockdownSeconds, doubleRoundCandidates, secondRoundOrder, secondRoundPublished, secondRoundStarted, secondRoundWaiting, twoPhases: twoPhases || isSpecialPhases, isTod, todUsesOptimal, optimalTimes, configured: isSpecialPhases || isRegularPhases || jumpOff || againstClock || publicDoubleRound || tableC, pending, groups: [...groups].map(([key, {label, rows}]) => {
    const jumping = jumpOff && entries.some(row => row.qualified && !row.absent && categoryKey(category(row)) === categoryKey(label) && attempted(score(row, 2)));
    const eligible = rows.filter(row => isTod ? row.first.faults != null : firstComplete(row.first));
    const secondTerminalRows = (lastPlace: number, accepts: (row: Row) => boolean) =>
      (terminal.get(key)?.entries ?? []).filter(({row})=>isTerminalLiveStatus(row.second.status) && !row.first.status && accepts(row))
        .sort((a,b)=>a.order-b.order).map(({row})=>({...row,rank:lastPlace}));
    const lastRows = (count: number, excluded: readonly Row[] = []) => {
      let rank=count;
      const excludedKeys=new Set(excluded.map(row=>row.key));
      return (terminal.get(key)?.entries ?? []).filter(({row})=>!excludedKeys.has(row.key)).sort((a,b) => a.order-b.order).map(({row})=>
        label && (jumpOff || againstClock) && row.first.status!=='no_show' && row.second.status!=='no_show'
          ? { ...row, rank: ++rank } : row);
    };
    if (publicDoubleRound) {
      const terminalRows = lastRows(eligible.length).map(row=>({...row,rank:undefined}));
      if (!secondRoundStarted) {
        const firstOnly = eligible.filter(row=>!secondRoundPublished || !row.qualified);
        const ranked = [...firstOnly].sort(compareFirst);
        return { label: label || 'Sin categoría', jumping: false, ranked,
          waiting: [], initial: [], terminal: terminalRows };
      }
      const finalists = secondRoundOrder.filter(row=>categoryKey(row.category ?? '')===key);
      const ranked = label ? rankBy(finalists.filter(row=>complete(row.second)), faultsOnly
        ? (a,b)=>(a.first.faults!+a.second.faults!)-(b.first.faults!+b.second.faults!) : compareSpecialPhases) : [];
      const finalistKeys=new Set(finalists.map(row=>row.key));
      const secondTerminal = label ? secondTerminalRows(finalists.length,row=>finalistKeys.has(row.key)) : [];
      const secondTerminalKeys=new Set(secondTerminal.map(row=>row.key));
      // Reserve all qualifying places even before every finalist has a second result.
      const initial = rankBy(eligible.filter(row=>!row.qualified), compareFirst, finalists.length);
      return { label: label || 'Sin categoría', jumping: false, ranked, waiting: [], initial, secondTerminal,
        terminal: terminalRows.filter(row=>!secondTerminalKeys.has(row.key)) };
    }
    if (jumpOff) {
      const clearCount = entries.filter(row => {
        if (row.absent || categoryKey(category(row)) !== categoryKey(label)) return false;
        const first = score(row, 1);
        return complete(first) && first.faults === 0;
      }).length;
      // With a unique clear round (or none yet), the initial classification is provisional.
      if (clearCount < 2 && !jumping) {
        return { label: label || 'Sin categoría', jumping, ranked: sortAndRank(eligible, 'first'),
          waiting: [], initial: [], terminal: lastRows(eligible.length) };
      }
      const clear = eligible.filter(row => row.first.faults === 0);
      const remaining = eligible.filter(row => row.first.faults !== 0);
      const secondTerminal = label && jumping
        ? secondTerminalRows(clearCount,row=>!!row.qualified && complete(row.first) && row.first.faults===0) : [];
      return {
        label: label || 'Sin categoría', jumping,
        ranked: sortAndRank(clear.filter(row => row.qualified && complete(row.second)), 'second'),
        waiting: clear.filter(row => !row.qualified || !complete(row.second)),
        initial: sortAndRank(remaining, 'first', clearCount),
        secondTerminal, terminal: lastRows(clearCount + remaining.length,secondTerminal),
      };
    }
    if (isRegularPhases) {
      const finished = eligible.filter(row => row.first.faults === 0 && complete(row.second) && row.second.seconds! > 0);
      const done = new Set(finished.map(row => row.key));
      return { label: label || 'Sin categoría', jumping,
        ranked: [...sortAndRank(finished, 'second'), ...eligible.filter(row => !done.has(row.key))],
        waiting: [], initial: [], terminal: lastRows(eligible.length) };
    }
    return { label: label || 'Sin categoría', jumping, ranked: isTod ? rankOptimal ? rankBy(eligible.filter(row => complete(row.first) && hasOptimal(row)), compareTod) : [...eligible].sort(eligible.every(hasOptimal) ? compareTod : compareTodProvisional)
      : tableC ? rankBy(eligible, (a,b)=>a.first.seconds!-b.first.seconds!)
      : isSpecialPhases ? rankBy(eligible, compareSpecialPhases)
      : againstClock ? sortAndRank(eligible, 'first') : eligible,
      waiting: [], initial: [], terminal: lastRows(eligible.length) };
  }) };
}
