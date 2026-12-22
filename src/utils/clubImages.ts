import { displayCatalogKey, type DisplayRecord } from './displayCatalog.ts';

export type ClubWithImage = DisplayRecord & { id?: string; image_path?: string | null };

export function clubImageFileType(file: {name:string;type:string;size:number}): string {
  const extension = file.name.split('.').pop()?.toLowerCase();
  const expected = extension === 'jpg' || extension === 'jpeg' ? 'image/jpeg'
    : extension === 'png' ? 'image/png' : extension === 'webp' ? 'image/webp' : '';
  if (!expected || file.type.toLowerCase() !== expected)
    throw new Error('Seleccioná una imagen JPG, PNG o WebP.');
  if (file.size <= 0 || file.size > 5 * 1024 * 1024)
    throw new Error('La imagen debe pesar entre 1 byte y 5 MB.');
  return extension === 'jpeg' ? 'jpg' : extension!;
}

/** Only an unambiguous catalog name, abbreviation or alias selects a default logo. */
export function clubForVenue<T extends ClubWithImage>(clubs: readonly T[], venue: string): T | undefined {
  const key = displayCatalogKey(venue);
  if (!key) return undefined;
  const canonical = clubs.filter(c => displayCatalogKey(c.name) === key);
  if (canonical.length === 1) return canonical[0];
  if (canonical.length > 1) return undefined;
  const matches = clubs.filter(c => [c.code ?? '', ...c.aliases].some(a => displayCatalogKey(a) === key));
  return matches.length === 1 ? matches[0] : undefined;
}

export function eventImageForVenue(defaultClubImage: string, customImage: string | null): string {
  // A null override represents automatic selection; empty string intentionally means no image.
  return customImage === null ? defaultClubImage : customImage;
}
