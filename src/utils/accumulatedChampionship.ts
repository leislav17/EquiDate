import { isTerminalLiveStatus, type LiveScore, type StandingsEntry } from './liveStandings.ts';

// CHA 20/12/2026, Prueba 41. Official starting sheet supplied by the organizer
// contains the penalties carried over from P16 and both rounds of P27.
// A future championship can use the same ranking function with its own baseline.
export const CHA_FINAL_CLASS = '4f8663a5-0717-4568-8f21-95bc2f2f23ed';
type Baseline = { rider: string; horse: string; prior: number; p16?: number; p27r1?: number; p27r2?: number };
export const chaFinalBaseline: readonly Baseline[] = [
  { rider: 'LIHUEL GONZALEZ', horse: 'CAMELIA Z', p16: 5.28, p27r1: 21, p27r2: 8, prior: 34.28 },
  { rider: 'JOSEFINA RICO', horse: 'CORNET DE SEMILLY', p16: 5.36, p27r1: 8, p27r2: 8, prior: 21.36 },
  { rider: 'VICTOR MANUEL RICO ACQUARONE', horse: 'SANTA ANA CARAMELO', p16: 2.36, p27r1: 12, p27r2: 4, prior: 18.36 },
  { rider: 'LUCRECIA CESARONI', horse: 'MALACARA CAMILO', p16: 4.40, p27r1: 8, p27r2: 4, prior: 16.40 },
  { rider: 'JOAQUIN SOMOZA', horse: 'HENRY JOTA LOHO', p16: 0.00, p27r1: 12, p27r2: 4, prior: 16.00 },
  { rider: 'CARLOS ESTANISLAO CREMONA', horse: 'KAPERO R', p16: 2.78, p27r1: 0, p27r2: 12, prior: 14.78 },
  { rider: 'AUGUSTO CAPIZZI', horse: 'ELEVAGE CARIOCA', p16: 2.77, p27r1: 4, p27r2: 8, prior: 14.77 },
  { rider: 'DAMIAN ANCIC', horse: 'MILENARIO SOLAGUAYRE', p16: 6.65, p27r1: 8, p27r2: 0, prior: 14.65 },
  { rider: 'NICOLAS ROBERTS', horse: 'MAYO VAN DE HERKKANT', p16: 4.24, p27r1: 0, p27r2: 8, prior: 12.24 },
  { rider: 'LUCAS MESA', horse: 'ICEMAN S V G', p16: 2.63, p27r1: 4, p27r2: 0, prior: 6.63 },
  { rider: 'TOMAS GALILEA GALVARINI', horse: 'VERTIGO WAF', p16: 5.62, p27r1: 0, p27r2: 0, prior: 5.62 },
  { rider: 'NAHUEL PEREZ SALGADO', horse: 'C Q POLENSKY V D MESSIDOR', p16: 1.81, p27r1: 0, p27r2: 0, prior: 1.81 },
];
const words = (value: string): string[] => value.normalize('NFD').replace(/\p{M}/gu,'').toUpperCase().match(/[A-Z0-9]+/g) ?? [];
const horseKey = (value: string) => words(value).join('');
function matches(base: Baseline, entry: StandingsEntry) {
  // Use both rider and horse identities; the start number is not an identifier.
  // Full padrón names may include additional given names.
  const rider = words(entry.rider);
  return horseKey(base.horse) === horseKey(entry.horse) &&
    words(base.rider).every(word => rider.includes(word));
}
const cents = (n: number) => Math.round(n * 100);
const usableFaults = (score: LiveScore | undefined) => score &&
  !isTerminalLiveStatus(score.status) && score.faults != null && Number.isFinite(score.faults)
  ? score.faults : null;
export function accumulatedChampionship(baseline: readonly Baseline[], entries: readonly StandingsEntry[],
    scoreFor: (entry: StandingsEntry, part: 1 | 2) => LiveScore,
    secondRoundKeys?: readonly string[]) {
  const finalists = secondRoundKeys == null ? undefined : new Set(secondRoundKeys);
  const rows = baseline.map((base, index) => {
    const matchesForPair = entries.filter(entry=>matches(base,entry));
    const entry = matchesForPair.length === 1 ? matchesForPair[0] : undefined;
    const first = entry && scoreFor(entry,1), second = entry && scoreFor(entry,2);
    const r1 = usableFaults(first), r2 = usableFaults(second);
    const r1Status = entry?.absent ? 'no_show' : isTerminalLiveStatus(first?.status) ? first?.status : undefined;
    const r2Status = isTerminalLiveStatus(second?.status) ? second?.status : undefined;
    const terminal = r1Status ?? r2Status;
    const priorCents = base.p16 != null && base.p27r1 != null && base.p27r2 != null
      ? cents(base.p16)+cents(base.p27r1)+cents(base.p27r2) : cents(base.prior);
    const total = priorCents + cents(r1 ?? 0) + cents(r2 ?? 0);
    return { ...base, key: entry?.key ?? 'base:'+index, rider: entry?.rider ?? base.rider,
      horse: entry?.horse ?? base.horse, linked: !!entry, terminal,
      r1, r2, r1Status, r2Status, total, rank: undefined as number | undefined,
      noSecondRound: !!entry && !!finalists && !finalists.has(entry.key) && !terminal,
      pending: !entry || first?.seconds == null || second?.seconds == null || first?.status === 'pending' || second?.status === 'pending' };
  });
  // After the official R2 order is known, finalists always precede R1-only pairs.
  // Terminal and unresolved pairs remain visible below classified pairs.
  const group = (row: typeof rows[number]) => !row.linked || row.terminal ? 2 : row.noSecondRound ? 1 : 0;
  rows.sort((a,b)=>group(a)-group(b) || a.total-b.total);
  let last: number | undefined, lastGroup: number | undefined, rank = 0, index = 0;
  for (const row of rows) {
    if (!row.linked || row.terminal) continue;
    index++;
    if (last !== row.total || lastGroup !== group(row)) { rank=index; last=row.total; lastGroup=group(row); }
    row.rank=rank;
  }
  return rows;
}

type ChampionshipRow = ReturnType<typeof accumulatedChampionship>[number];
/** Keep calculated ranks independent of display order; use the actual saved order
 * for the round now being run. Riders not in that round remain visible below. */
export function championshipEntryOrder(rows: readonly ChampionshipRow[], activeKeys: readonly string[], rankOrder=false) {
  const order = new Map(activeKeys.map((key,index)=>[key,index+1]));
  const numbered = rows.map(row=>({...row, entryNumber:order.get(row.key)}));
  return rankOrder ? numbered : numbered.sort((a,b)=>(a.entryNumber ?? Infinity)-(b.entryNumber ?? Infinity));
}
