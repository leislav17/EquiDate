export const OBS_ENTRY_PATH = '/obs/zocalo/';
export const OBS_ENTRY_SIZE = { width: 1920, height: 1080 };
export const OBS_ENTRY_REFRESH_MS = 3000;
export const OBS_ENTRY_TEXT_MAX = 80;

export type ObsEntryOptions = { title: string; categories: string; broadcaster: string; club: string };
export type ObsEntryPair = { rider: string; horse: string; category?: string | null };
export type ObsEntryLogo = { id: string; name: string; image_url: string };

const empty = (): ObsEntryOptions => ({ title: '', categories: '', broadcaster: '', club: '' });
const text = (x: unknown) => typeof x==='string' ? Array.from(x.replace(/\s+/g,' ').trim()).slice(0, OBS_ENTRY_TEXT_MAX).join('') : '';
const id = (x: unknown) => typeof x==='string' && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(x) ? x.toLowerCase() : '';

export function normalizeObsEntryOptions(input: unknown): ObsEntryOptions {
  if (!input || typeof input !== 'object') return empty();
  const {title,categories,broadcaster,club} = input as Partial<ObsEntryOptions>;
  return {title:text(title),categories:text(categories),broadcaster:id(broadcaster),club:id(club)};
}

export function readObsEntryOptions(params: URLSearchParams): ObsEntryOptions {
  return normalizeObsEntryOptions({
    title:params.get('prueba'),categories:params.get('categorias'),broadcaster:params.get('transmision'),club:params.get('club'),
  });
}

export function obsEntryUrl(origin: string, classId: string, draft: ObsEntryOptions, preview = false): URL {
  const url = new URL(OBS_ENTRY_PATH+classId, origin);
  const {title,categories,broadcaster,club}=normalizeObsEntryOptions(draft);
  for (const [key,value] of [['prueba',title],['categorias',categories],['transmision',broadcaster],['club',club]]) {
    if (value) url.searchParams.set(key,value);
  }
  if (preview) url.searchParams.set('vista','');
  return url;
}

export function obsEntryLabels(opts: ObsEntryOptions, className: string, category: string) {
  return { title: opts.title || className.trim(), categories: (opts.categories || category).toLocaleUpperCase('es-AR') };
}

export function obsEntryActivePair<T extends ObsEntryPair, U extends ObsEntryPair>(
  entries: (T & {position:number})[], manual: (U & {id:string})[],
  tracking: {current_position?:number|null;no_shows?:number[]|null} | null,
  manualTracking: {current_manual_id?:string|null;no_shows?:string[]|null} | null,
): T | U | null {
  const mid=manualTracking?.current_manual_id;
  if (mid) return manualTracking?.no_shows?.includes(mid) ? null : manual.find(row=>row.id===mid)??null;
  const pos=tracking?.current_position;
  return pos==null || tracking?.no_shows?.includes(pos) ? null : entries.find(row=>row.position===pos)??null;
}

export function isObsEntryLogo(row: ObsEntryLogo): boolean {
  if (!id(row.id)) return false;
  try {
    const url=new URL(row.image_url);
    return url.protocol==='https:' && !url.username && !url.password;
  } catch { return false; }
}
