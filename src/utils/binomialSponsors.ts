import { safeSponsorUrl } from './sponsors.ts';

export type BinomialSponsorSurface = 'start' | 'live' | 'results';
export type BinomialSponsor = { id: string; name: string; image_url: string };
export type BinomialSponsorRows = ReadonlyMap<string, readonly BinomialSponsor[]>;

export const emptySponsorRows: BinomialSponsorRows = new Map();

function record(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
}

export function parseBinomialSponsors(
  value: unknown, surface: BinomialSponsorSurface, expectedVersion?: string | null,
): BinomialSponsorRows {
  const data = record(value);
  const versions = record(data?.versions);
  if (versions && surface in versions && expectedVersion !== undefined && versions[surface] !== expectedVersion) return emptySponsorRows;
  return parseSponsorRows(data?.[surface]);
}

export function parseSponsorRows(value: unknown): BinomialSponsorRows {
  const rows = record(value);
  if (!rows) return emptySponsorRows;
  const out = new Map<string, BinomialSponsor[]>();
  for (const [key, logos] of Object.entries(rows)) {
    if (!Array.isArray(logos)) continue;
    const seen = new Set<string>();
    const valid: BinomialSponsor[] = [];
    for (const raw of logos) {
      const logo = record(raw);
      if (!logo) continue;
      const { id, name, image_url } = logo;
      if (typeof id !== 'string' || !id || seen.has(id) ||
          typeof name !== 'string' || !name.trim() ||
          typeof image_url !== 'string' || !safeSponsorUrl(image_url)) continue;
      seen.add(id);
      valid.push({ id, name, image_url });
    }
    if (valid.length) out.set(key, valid);
  }
  return out;
}

/** Ignore standings order, rank, and marks: refresh only when the participants change. */
export function liveSponsorIdentity(entries: readonly { key: string; rider: string; horse: string }[]): string {
  return JSON.stringify(entries.map(row => JSON.stringify([row.key, row.rider, row.horse])).sort());
}
