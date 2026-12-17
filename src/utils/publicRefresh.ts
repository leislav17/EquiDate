export const PUBLIC_REFRESH_EVENT = 'equidate:refresh-public';

export function createPublicRefresh(
  refresh: () => Promise<void>,
  isAvailable: () => boolean,
  notify: () => void,
) {
  let pending: Promise<void> | undefined;
  return () => {
    if (pending) return pending;
    if (!isAvailable()) return;
    pending = Promise.resolve().then(() => {
      notify();
      return refresh();
    }).finally(() => { pending = undefined; });
    return pending;
  };
}

export type PullState = 'undecided' | 'cancel' | 'pulling' | 'ready';
export function classifyRefreshPull(dx: number, dy: number): PullState {
  const horizontal = Math.abs(dx);
  if (Math.max(horizontal, Math.abs(dy)) < 12) return 'undecided';
  if (dy <= 0 || dy < horizontal * 1.35) return 'cancel';
  return dy >= 72 ? 'ready' : 'pulling';
}

export function watchPublicPullToRefresh(
  page: Document,
  browser: Window,
  refresh: () => void,
  canStart: () => boolean,
) {
  let finger: { id: number; x: number; y: number } | undefined;
  let claimed = false;
  const reset = () => { finger = undefined; claimed = false; };
  const isAtTop = (element: Element) => {
    if ((page.scrollingElement?.scrollTop ?? browser.scrollY) > 1) return false;
    for (let parent: Element | null = element; parent; parent = parent.parentElement) {
      if (parent.scrollTop > 1) return false;
    }
    return true;
  };
  const start = (event: TouchEvent) => {
    reset();
    const standalone = browser.matchMedia('(display-mode: standalone)').matches ||
      (browser.navigator as Navigator & { standalone?: boolean }).standalone === true;
    if (!standalone || !canStart() || event.touches.length !== 1) return;
    const target = event.target;
    if (!(target instanceof Element) || target.closest('input, textarea, select, [contenteditable], dialog, video, iframe') ||
      !isAtTop(target)) return;
    const [touch] = Array.from(event.touches);
    finger = { id: touch.identifier, x: touch.clientX, y: touch.clientY };
  };
  const move = (event: TouchEvent) => {
    if (!finger) return;
    const touch = event.touches[0];
    if (event.touches.length !== 1 || touch.identifier !== finger.id) { reset(); return; }
    const state = classifyRefreshPull(touch.clientX - finger.x, touch.clientY - finger.y);
    if (state === 'cancel') { reset(); return; }
    if (state === 'pulling' || state === 'ready') {
      if (event.cancelable) event.preventDefault();
      claimed = true;
    }
  };
  const end = (event: TouchEvent) => {
    if (!finger) return;
    const touch = Array.from(event.changedTouches).find(touch => touch.identifier === finger?.id);
    const ready = claimed && touch && event.touches.length === 0 &&
      classifyRefreshPull(touch.clientX - finger.x, touch.clientY - finger.y) === 'ready';
    reset();
    if (ready && canStart()) refresh();
  };
  page.addEventListener('touchstart', start, { passive: true });
  page.addEventListener('touchmove', move, { passive: false });
  page.addEventListener('touchend', end, { passive: true });
  page.addEventListener('touchcancel', reset, { passive: true });
  return () => {
    page.removeEventListener('touchstart', start);
    page.removeEventListener('touchmove', move);
    page.removeEventListener('touchend', end);
    page.removeEventListener('touchcancel', reset);
  };
}
