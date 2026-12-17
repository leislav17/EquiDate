import { liveEntryMatches } from "./liveEntryPosition.ts";

type Pair = { rider: string; horse: string };
type SavedMark = { obstacle_faults: number | null; time_seconds: number | null; phase2_faults: number | null; phase2_seconds: number | null };
type JumpOffClass = {
  versionId: string;
  entries: (Pair & { position: number; entry_label?: string | null })[];
  marks: (SavedMark & { position: number })[];
  manual?: (Pair & SavedMark & { id: string; position: number | null; entry_label?: string | null })[];
  roundQualifiers: string[];
  tracking: { no_shows: number[] } | null;
  manualTracking: { no_shows: string[] } | null;
};

export type JumpOffEntry = Pair & {
  key: string; label: string | null; completedFirst: boolean; absent: boolean;
  mark: SavedMark | null;
};

export function liveJumpOffEntries(source: JumpOffClass, order: string[]): JumpOffEntry[] {
  const qualified = new Set(source.roundQualifiers);
  const byPosition = new Map(source.entries.map(row => [`p:${row.position}`, row]));
  const byId = new Map((source.manual ?? []).map(row => [`m:${row.id}`, row]));
  const marks = new Map(source.marks.map(mark => [mark.position, mark]));
  return order.flatMap<JumpOffEntry>(key => {
    const manual = byId.get(key);
    const row = byPosition.get(key);
    if (manual && qualified.has(key)) {
      return [{
        key, label: manual.entry_label ?? manual.position?.toString() ?? null,
        rider: manual.rider, horse: manual.horse, mark: manual,
        completedFirst: manual.time_seconds != null && manual.obstacle_faults != null,
        absent: source.manualTracking?.no_shows.includes(manual.id) ?? false,
      }];
    }
    if (row && qualified.has(`p:${source.versionId}:${row.position}`)) {
      const mark = marks.get(row.position) ?? null;
      return [{
        key, label: row.entry_label ?? String(row.position), rider: row.rider, horse: row.horse, mark,
        completedFirst: mark?.time_seconds != null && mark?.obstacle_faults != null,
        absent: source.tracking?.no_shows.includes(row.position) ?? false,
      }];
    }
    return [];
  });
}

export function parseJumpOffMark(faults: string, seconds: string) {
  const f = faults.trim();
  const s = seconds.trim().replace(',', '.');
  return /^\d+$/.test(f) && Number(f) <= 999 && /^\d+(?:\.\d{1,2})?$/.test(s) && Number(s) <= 9999999
    ? { faults: Number(f), seconds: Number(s) }
    : null;
}

/** Number from the full second-round order, never the filtered row index. */
export function liveSecondStageRows(rows: JumpOffEntry[], query: string, doubleRound: boolean) {
  return rows.map((row, index) => {
    const roundNumber = doubleRound ? index + 1 : undefined;
    return {
      row,
      roundNumber,
      matches: liveEntryMatches(query, row.rider, row.horse, row.label ?? '')
        || (roundNumber !== undefined && liveEntryMatches(query, '', '', String(roundNumber))),
    };
  });
}
