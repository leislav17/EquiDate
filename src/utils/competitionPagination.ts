export const COMPETITIONS_PER_PAGE = 5;

export function competitionPage<T>(events: readonly T[], requestedPage: number) {
  const pageCount = Math.max(1, Math.ceil(events.length / COMPETITIONS_PER_PAGE));
  const page = Number.isFinite(requestedPage)
    ? Math.min(pageCount, Math.max(1, Math.trunc(requestedPage)))
    : 1;
  const start = (page - 1) * COMPETITIONS_PER_PAGE;
  return { page, pageCount, items: events.slice(start, start + COMPETITIONS_PER_PAGE) };
}

/** Keep first/last and current page visible without rendering an unbounded list. */
export function competitionPageNumbers(page: number, pageCount: number, maxVisible: 5 | 9): Array<number | '…'> {
  const range = (start: number, end: number) => Array.from({ length: end - start + 1 }, (_, i) => start + i);
  if (pageCount <= maxVisible) return range(1, pageCount);
  const nearEdge = maxVisible - 2;
  const interior = maxVisible - 4;
  const radius = Math.floor(interior / 2);
  if (page <= nearEdge - radius) return [...range(1, nearEdge), '…', pageCount];
  if (page >= pageCount - nearEdge + radius + 1) return [1, '…', ...range(pageCount - nearEdge + 1, pageCount)];
  return [1, '…', ...range(page - radius, page + radius), '…', pageCount];
}
