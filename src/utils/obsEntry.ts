import { competitionCategoryLabel } from './competitionCategories.ts';

export const OBS_ENTRY_PATH = '/obs/zocalo/';
export const OBS_ENTRY_SIZE = { width: 1920, height: 1080 };
export const OBS_ENTRY_REFRESH_MS = 3000;
export const OBS_ENTRY_TEXT_MAX = 80;
export const OBS_LOGO_BUCKET = 'obs-logos';
export const OBS_LOGO_MAX_BYTES = 2 * 1024 * 1024;

export type ObsEntryOptions = { title: string; categories: string; broadcaster: string; club: string };
export type ObsEntryPair = { rider: string; horse: string; category?: string | null };
export type ObsEntryLogo = { id: string; name: string; image_url: string };

const empty = (): ObsEntryOptions => ({ title: '', categories: '', broadcaster: '', club: '' });
const text = (x: unknown) => typeof x==='string' ? Array.from(x.replace(/\s+/g,' ').trim()).slice(0, OBS_ENTRY_TEXT_MAX).join('') : '';
const id = (x: unknown) => typeof x==='string' && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(x) ? x.toLowerCase() : '';

const uploadPrefix = 'archivo:';
const filenamePattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}--[a-z0-9-]{1,48}\.png$/;
function parseObsLogoObject(path: string) {
  const [folder, file, extra] = path.split('/');
  return folder && id(folder) === folder && file && filenamePattern.test(file) && extra === undefined
    ? { folder, file } : null;
}
export function obsUploadedLogoFilename(choice: string): string {
  const value = choice.startsWith(uploadPrefix) ? choice.slice(uploadPrefix.length) : '';
  return filenamePattern.test(value) ? value : parseObsLogoObject(value)?.file ?? '';
}
export function obsUploadedLogoChoice(filename: string): string {
  return filenamePattern.test(filename)?uploadPrefix+filename:'';
}
export function obsCatalogLogoChoice(eventId: string, objectPath: string): string {
  const item = parseObsLogoObject(objectPath);
  if (!item || !id(eventId)) return '';
  return item.folder === id(eventId) ? obsUploadedLogoChoice(item.file) : uploadPrefix + objectPath;
}
export function obsUploadedLogoPath(eventId: string, choice: string): string {
  const folder = id(eventId);
  const value = choice.startsWith(uploadPrefix) ? choice.slice(uploadPrefix.length) : '';
  if (!folder) return '';
  if (filenamePattern.test(value)) return folder + '/' + value;
  return parseObsLogoObject(value) ? value : '';
}
export function obsLogoFilename(fileName: string, nonce: string): string {
  const stem=fileName.replace(/\.[^.]+$/,'').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'')
    .replace(/[^a-z0-9]+/g,'-').slice(0,48).replace(/^-+|-+$/g,'')||'logo';
  return id(nonce)?id(nonce)+'--'+stem+'.png':'';
}
export function obsUploadedLogoName(filename:string):string {
  return filenamePattern.test(filename)?filename.split('--')[1].slice(0,-4).replace(/-/g,' '):'';
}
const logoChoice = (x:unknown) => typeof x==='string'&&obsUploadedLogoFilename(x)?x:id(x);

export function normalizeObsEntryOptions(input: unknown): ObsEntryOptions {
  if (!input || typeof input !== 'object') return empty();
  const {title,categories,broadcaster,club} = input as Partial<ObsEntryOptions>;
  return {title:text(title),categories:text(categories),broadcaster:logoChoice(broadcaster),club:logoChoice(club)};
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

export function obsEntrySourceUrl(origin:string,classId:string,preview=false):URL {
  return obsEntryUrl(origin,classId,empty(),preview);
}

export function sameObsEntryOptions(a:ObsEntryOptions,b:ObsEntryOptions):boolean {
  return a.title===b.title&&a.categories===b.categories&&a.broadcaster===b.broadcaster&&a.club===b.club;
}

export function effectiveObsEntryOptions(saved:unknown,legacy:ObsEntryOptions):ObsEntryOptions {
  return saved==null?legacy:normalizeObsEntryOptions(saved);
}

export function obsEntryLabels(opts: ObsEntryOptions, className: string, category: string,
  formatAutomaticCategory = (value: string) => value.toLocaleUpperCase('es-AR')) {
  return { title: opts.title || className.trim(), categories: opts.categories || formatAutomaticCategory(category) };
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

/** A suggested caption only: the real category stays unchanged. */
export function obsEntryCategoryHint(values:Iterable<string|null|undefined>) {
  const compact:Record<string,string>={Primera:'1RA',Segunda:'2DA',Tercera:'3RA',
    'Tercera Mayor':'3RA MY','Tercera Menor':'3RA MN',Escuela:'ESC','Escuela Mayor':'ESC MY','Escuela Menor':'ESC MN',
    Iniciados:'INIC','Iniciados Mayor':'INIC MY','Iniciados Menor':'INIC MN'};
  const labels=[...values].map(competitionCategoryLabel).filter(Boolean)
    .map(label=>compact[label]??label.toLocaleUpperCase('es-AR'));
  return [...new Set(labels)].join(' · ');
}
