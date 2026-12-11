import { competitionCategoryLabel } from './competitionCategories.ts';
import { categoryKey, liveCategoryName, type ClassCatalog } from './competitionCatalog.ts';

export type QualificationLimits = Record<string, number>;
type Ranked = { key: string; rank?: number; first?: { status?: string }; second?: { status?: string } };

export function qualificationCategories(catalog: ClassCatalog | null | undefined, values: (string | undefined)[]) {
  const categories = new Map<string, string>();
  for (const value of values) {
    const label = liveCategoryName(catalog, value) || competitionCategoryLabel(value);
    const key = categoryKey(label);
    if (key && key !== 'sincategoria') categories.set(key, label);
  }
  return [...categories].map(([key, label]) => ({ key, label }));
}

export function readQualificationLimits(value: unknown): QualificationLimits {
  if (value == null || typeof value !== 'object' || Array.isArray(value)) return {};
  return Object.fromEntries(Object.entries(value).filter(([key, count]) =>
    /^[a-z0-9]{1,100}$/.test(key) && typeof count === 'number' && Number.isInteger(count) && count >= 0 && count <= 9999
  ));
}

export function liveQualifiedKeys(groups: { label: string; ranked: Ranked[]; initial: Ranked[] }[], limits: QualificationLimits) {
  const keys = new Set<string>();
  for (const group of groups) {
    const limit = limits[categoryKey(group.label)];
    if (!limit) continue;
    for (const row of [...group.ranked, ...group.initial]) {
      if (row.rank != null && row.rank > 0 && row.rank <= limit && !row.first?.status && !row.second?.status) keys.add(row.key);
    }
  }
  return keys;
}
