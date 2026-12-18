import { makeDisplayCatalog } from './displayCatalog.ts';
import { parseLiveEntryLabel } from './liveEntryPosition.ts';
import { competitionCategoryLabel } from './competitionCategories.ts';
import { obsConfirmedDoubleRoundOrder, type ObsData } from './obsLive.ts';

export const OBS_FULL_RESULTS_PATH = '/obs/resultados/';
export const OBS_START_PATH = '/obs/orden/';
export const OBS_START_SIZE = { width: 1920, height: 1080 };
export const OBS_START_PAGE_SIZE = 10;
export const OBS_START_PAGE_MS = 12000;

export type ObsStartRow = { position: number; entry_label?: string; rider: string; horse: string; category: string; club: string };

export function obsStartRows(value: unknown): ObsStartRow[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<number>();
  const clean = (field: unknown) => typeof field === 'string' ? field.trim() : '';
  return value.flatMap<ObsStartRow>(row => {
    if (!row || typeof row !== 'object') return [];
    const { position, rider, horse, category, club, entry_label } = row;
    if (!Number.isSafeInteger(position) || position < 1 || !clean(rider) || seen.has(position)) return [];
    seen.add(position);
    let label:string|null=null;
    try { if(typeof entry_label==='string')label=parseLiveEntryLabel(entry_label); } catch { /* Legacy data still has its internal position. */ }
    return [{ position, ...(label?{entry_label:label}:{}), rider: clean(rider), horse: clean(horse), category: competitionCategoryLabel(clean(category)), club: clean(club) }];
  }).sort((a, b) => a.position - b.position);
}

export function obsSecondRoundStartRows(data: ObsData): ObsStartRow[] {
  return obsStartRows(obsConfirmedDoubleRoundOrder(data).map((row,index)=>({
    position:index+1, rider:row.rider, horse:row.horse, category:row.category, club:row.club,
  })));
}

export function obsStartPage<T>(rows: T[], page: number): T[] {
  const start = page * OBS_START_PAGE_SIZE;
  return rows.slice(start, start + OBS_START_PAGE_SIZE);
}

export function obsStartHeading(value: { number?: string | number | null; name?: string | null } | null | undefined): string {
  const number = String(value?.number ?? '').trim();
  const name = value?.name?.trim() ?? '';
  if (!number && !name) return '';
  return ['Prueba' + (number ? ' ' + number : ''), name].filter(Boolean).join(' · ');
}


export function obsStartCategoryShort(category:string):string {
 return makeDisplayCatalog().category(category).short.toLocaleUpperCase('es-AR');
}

/** The art fits within a bounded box, in hundredths of the board width. */
export function obsOrderLogoBox(ratio: number) {
  const aspect = Number.isFinite(ratio) && ratio > 0 ? ratio : 1.25;
  const artHeight = Math.min(14.2, 30 / aspect);
  return {
    width: artHeight * aspect + 2.2,
    height: Math.max(10.6, artHeight + 2.2),
  };
}
