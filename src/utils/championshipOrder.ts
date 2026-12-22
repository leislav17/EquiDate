type ChampionshipOrderFields = { height_label: string | null; title: string; category: string };

/** Order championships by the initial height of their published label (including ranges). */
export function championshipHeight(label: string | null): number {
  const match = label?.match(/\d+(?:[.,]\d+)?/);
  if (!match) return Infinity;
  const height = Number(match[0].replace(',', '.'));
  return /\bcm\b/i.test(label!) ? height / 100 : height;
}

export function compareChampionships(a: ChampionshipOrderFields, b: ChampionshipOrderFields): number {
  const aHeight = championshipHeight(a.height_label);
  const bHeight = championshipHeight(b.height_label);
  if (aHeight !== bHeight) return aHeight < bHeight ? -1 : 1;
  return a.title.localeCompare(b.title, 'es') || a.category.localeCompare(b.category, 'es');
}
