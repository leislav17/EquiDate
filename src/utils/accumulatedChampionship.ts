import { isTerminalLiveStatus, type LiveScore, type StandingsEntry } from './liveStandings.ts';

// CHA 20/12/2026, Prueba 41. Official starting sheet supplied by the organizer
// contains the penalties carried over from P16 and both rounds of P27.
// A future championship can use the same ranking function with its own baseline.
export const CHA_FINAL_CLASS = '4f8663a5-0717-4568-8f21-95bc2f2f23ed';
type Baseline = { rider: string; horse: string; prior: number };
export const chaFinalBaseline: readonly Baseline[] = [
  { rider: 'LIHUEL GONZALEZ', horse: 'CAMELIA Z', prior: 34.28 },
  { rider: 'JOSEFINA RICO', horse: 'CORNET DE SEMILLY', prior: 21.36 },
  { rider: 'VICTOR MANUEL RICO ACQUARONE', horse: 'SANTA ANA CARAMELO', prior: 18.36 },
  { rider: 'LUCRECIA CESARONI', horse: 'MALACARA CAMILO', prior: 16.40 },
  { rider: 'JOAQUIN SOMOZA', horse: 'HENRY JOTA LOHO', prior: 16.00 },
  { rider: 'CARLOS ESTANISLAO CREMONA', horse: 'KAPERO R', prior: 14.78 },
  { rider: 'AUGUSTO CAPIZZI', horse: 'ELEVAGE CARIOCA', prior: 14.77 },
  { rider: 'DAMIAN ANCIC', horse: 'MILENARIO SOLAGUAYRE', prior: 14.65 },
  { rider: 'NICOLAS ROBERTS', horse: 'MAYO VAN DE HERKKANT', prior: 12.24 },
  { rider: 'LUCAS MESA', horse: 'ICEMAN S V G', prior: 6.63 },
  { rider: 'TOMAS GALILEA GALVARINI', horse: 'VERTIGO WAF', prior: 5.62 },
  { rider: 'NAHUEL PEREZ SALGADO', horse: 'C Q POLENSKY V D MESSIDOR', prior: 1.81 },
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
    scoreFor: (entry: StandingsEntry, part: 1 | 2) => LiveScore) {
  const rows = baseline.map((base, index) => {
    const matchesForPair = entries.filter(entry=>matches(base,entry));
    const entry = matchesForPair.length === 1 ? matchesForPair[0] : undefined;
    const first = entry && scoreFor(entry,1), second = entry && scoreFor(entry,2);
    const r1 = usableFaults(first), r2 = usableFaults(second);
    const terminal = entry?.absent ? 'no_show' : isTerminalLiveStatus(first?.status) ? first?.status :
      isTerminalLiveStatus(second?.status) ? second?.status : undefined;
    const total = cents(base.prior) + cents(r1 ?? 0) + cents(r2 ?? 0);
    return { ...base, key: entry?.key ?? 'base:'+index, rider: entry?.rider ?? base.rider,
      horse: entry?.horse ?? base.horse, linked: !!entry, terminal,
      r1, r2, total, rank: undefined as number | undefined,
      pending: !entry || first?.seconds == null || second?.seconds == null || first?.status === 'pending' || second?.status === 'pending' };
  }).sort((a,b)=>Number(!a.linked || !!a.terminal)-Number(!b.linked || !!b.terminal) || a.total-b.total);
  let last: number | undefined, rank = 0, index = 0;
  for (const row of rows) {
    if (!row.linked || row.terminal) continue;
    index++;
    if (last !== row.total) { rank=index; last=row.total; }
    row.rank=rank;
  }
  return rows;
}
