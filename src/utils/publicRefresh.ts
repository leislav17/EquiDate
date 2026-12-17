export const PUBLIC_REFRESH_EVENT = 'equidate:refresh-public';
const AUTO_INTERVAL_MS = 20_000;

export function createPublicRefresh(
  refresh: () => Promise<void>,
  isAvailable: () => boolean,
  notifyManual: () => void,
  now = Date.now,
) {
  let pending: Promise<void> | undefined;
  let lastRefresh = -Infinity;
  return (manual = false) => {
    if (pending) return pending;
    if (!isAvailable() || (!manual && now() - lastRefresh < AUTO_INTERVAL_MS)) return;
    if (manual) notifyManual();
    lastRefresh = now();
    pending = Promise.resolve().then(refresh).finally(() => { pending = undefined; });
    return pending;
  };
}

export function watchPublicAppReturn(
  page: EventTarget & { hidden: boolean },
  browser: EventTarget,
  refresh: () => void,
  isStandalone: () => boolean,
) {
  let wasHidden = page.hidden;
  const onVisibility = () => {
    const returning = wasHidden && !page.hidden;
    wasHidden = page.hidden;
    if (returning && isStandalone()) refresh();
  };
  const onPageShow = (event: Event) => {
    if ((event as PageTransitionEvent).persisted && !page.hidden && isStandalone()) refresh();
  };
  page.addEventListener('visibilitychange', onVisibility);
  browser.addEventListener('pageshow', onPageShow);
  return () => {
    page.removeEventListener('visibilitychange', onVisibility);
    browser.removeEventListener('pageshow', onPageShow);
  };
}
