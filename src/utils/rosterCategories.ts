import { makeDisplayCatalog } from './displayCatalog.ts';

export type RosterCategories = { category: string | null; extra_categories?: string[] };
export const maxExtraRosterCategories = 8;
const fallback = makeDisplayCatalog().category;
type Label = typeof fallback;

export function rosterCategoryValues(row: RosterCategories): string[] {
  return [row.category, ...(row.extra_categories ?? [])].filter((v): v is string => Boolean(v?.trim()));
}
export function rosterCategoryLabels(row: RosterCategories, label: Label = fallback) {
  return normalizeRosterCategories(rosterCategoryValues(row), label).map(label);
}
function normalizeRosterCategories(values: (string | null)[], label: Label): string[] {
  const seen = new Set<string>();
  return values.flatMap(raw => {
    const value = raw?.trim();
    if (!value) return [];
    const key = label(value).name.normalize('NFD').replace(/\p{M}/gu,'').toLocaleUpperCase('es-AR').trim();
    if (!key || seen.has(key)) return [];
    seen.add(key);
    return [value];
  });
}

export function saveRosterCategories(row: RosterCategories, label: Label = fallback): Required<RosterCategories> {
  const [primary, ...extra_categories] = normalizeRosterCategories(rosterCategoryValues(row),label);
  if (extra_categories.length > maxExtraRosterCategories) throw new Error('Una ficha admite hasta nueve categorías.');
  return { category: primary ?? null, extra_categories };
}
export function mergeRosterCategories(kept: RosterCategories, absorbed: RosterCategories, label: Label = fallback) {
  return saveRosterCategories({
    category: kept.category,
    extra_categories: [...(kept.extra_categories ?? []), ...rosterCategoryValues(absorbed)],
  }, label);
}
