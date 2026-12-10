import type { ClassCatalog } from './competitionCatalog.ts';
import { liveTimingCategory } from './competitionCatalog.ts';
import { liveParts } from './livePhases.ts';
import { liveClassHeight, resolvePartTimes, timeGroup, totalLiveFaults, type LiveTimeLimits } from './liveTimeLimits.ts';

export const OBS_PATH = '/obs/prueba/';
export const OBS_SIZE = { width: 320, height: 460 };
export const OBS_REFRESH_MS = 5000;
const classIdPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export function obsClassId(path: string): string | null {
  const id = path.replace(/\/$/, '').slice(OBS_PATH.length);
  return path.startsWith(OBS_PATH) && classIdPattern.test(id) ? id : null;
}

export type ObsClass = {
  number: string; name: string; description?: string; catalog?: ClassCatalog | null; liveFormat?: string | null;
};
type Pair = { rider: string; horse: string; category?: string };
type Mark = {
  obstacle_faults: number | null; time_seconds: number | null;
  phase2_faults: number | null; phase2_seconds: number | null; updated_at: string | null;
};
export type ObsData = {
  entry: ObsClass;
  versionId: string | null;
  entries: (Pair & { position: number })[];
  marks: (Mark & { position: number })[];
  manual: (Pair & Mark & { id: string })[];
  currentPosition: number | null;
  currentManualId: string | null;
  noShows: number[];
  manualNoShows: string[];
  qualifiers: string[];
  limits: LiveTimeLimits;
};

const visible = (pair: Pair) => !!pair.category?.trim();
export function obsDisplay(data: ObsData) {
  const { entry, versionId, entries, marks, manual, qualifiers } = data;
  const { jumpOff, qualifiedSecond, twoPhases } = liveParts(entry);
  const height = entry.catalog?.heightCm ?? liveClassHeight(entry.name, entry.description);
  const secondHeight = entry.catalog?.secondHeightCm ?? height;
  const category = (pair: Pair) => liveTimingCategory(entry.catalog, pair.category);
  const allowed = (part: '1' | '2', partHeight = height) => {
    const times = resolvePartTimes(data.limits[part], partHeight);
    const groups = new Set([...entries, ...manual].map(pair => timeGroup(category(pair), partHeight)));
    if (times.sharedAllowed == null && groups.has('school') !== groups.has('third')) {
      times.sharedAllowed = groups.has('school') ? times.schoolAllowed : times.thirdAllowed;
    }
    return (pair: Pair) => times[`${timeGroup(category(pair), partHeight)}Allowed`];
  };

  const isManualInPista = data.currentManualId !== null;
  const current = isManualInPista
    ? manual.find(row => row.id === data.currentManualId && !data.manualNoShows.includes(row.id))
    : entries.find(row => row.position === data.currentPosition && !data.noShows.includes(row.position));

  const byPosition = new Map(marks.map(mark => [mark.position, mark]));
  const recorded = [
    ...entries.filter(pair => visible(pair) && !data.noShows.includes(pair.position))
      .flatMap(pair => {
        const mark = byPosition.get(pair.position);
        return mark ? [{ pair, mark, key: `p:${versionId}:${pair.position}` }] : [];
      }),
    ...manual.filter(pair => visible(pair) && !data.manualNoShows.includes(pair.id))
      .map(pair => ({ pair, mark: pair, key: `m:${pair.id}` })),
  ];
  const latest = recorded
    .filter(({ mark }) => mark.updated_at && mark.obstacle_faults != null && mark.time_seconds != null)
    .sort((a, b) => Date.parse(b.mark.updated_at!) - Date.parse(a.mark.updated_at!))[0];
  const result = latest ? {
    ...latest.pair, marks: [
      { label: qualifiedSecond ? (jumpOff ? 'Recorrido' : 'Recorrido 1') : (twoPhases ? 'Fase 1' : 'Resultado'),
        faults: totalLiveFaults(latest.mark.obstacle_faults, latest.mark.time_seconds, allowed('1')(latest.pair)), seconds: latest.mark.time_seconds! },
      ...(twoPhases && latest.mark.phase2_faults != null && latest.mark.phase2_seconds != null
        && (!qualifiedSecond || qualifiers.includes(latest.key)) ? [{
          label: jumpOff ? 'Desempate' : qualifiedSecond ? 'Recorrido 2' : 'Fase 2',
          faults: totalLiveFaults(latest.mark.phase2_faults, latest.mark.phase2_seconds, allowed('2', secondHeight)(latest.pair)), seconds: latest.mark.phase2_seconds,
        }] : []),
    ],
  } : null;
  return { current: current && visible(current) ? current : null, result };
}
