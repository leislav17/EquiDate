export const COMPETITIONS_PER_PAGE = 5;

export function competitionPage<T>(events: readonly T[], requestedPage: number) {
  const pageCount = Math.max(1, Math.ceil(events.length / COMPETITIONS_PER_PAGE));
  const page = Number.isFinite(requestedPage)
    ? Math.min(pageCount, Math.max(1, Math.trunc(requestedPage)))
    : 1;
  const start = (page - 1) * COMPETITIONS_PER_PAGE;
  return { page, pageCount, items: events.slice(start, start + COMPETITIONS_PER_PAGE) };
}
