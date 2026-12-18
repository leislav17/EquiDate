import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';

export function useObsRotation<T extends HTMLElement>(pageCount: number, nextTanda: number, paused: boolean, intervalMs: number, resetKey?: string) {
  const [page, setPage] = useState(0);
  const current = Math.max(0, Math.min(page, pageCount - 1));
  const list = useRef<T>(null);
  const animation = useRef<Animation | null>(null);
  const enterPending = useRef(false);
  const seenTanda = useRef(nextTanda);

  useLayoutEffect(() => { setPage(0); }, [resetKey]);

  const advance = useCallback(() => {
    if (paused || pageCount < 2 || animation.current?.playState === 'running' || animation.current?.pending) return;
    const showNext = () => setPage(previous => (Math.min(previous, pageCount - 1) + 1) % pageCount);
    if (!list.current?.animate || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      showNext();
      return;
    }
    const exit = list.current.animate(
      [{ opacity: 1, transform: 'translateX(0)' }, { opacity: 0, transform: 'translateX(-36px)' }],
      { duration: 330, easing: 'cubic-bezier(0.4, 0, 0.8, 0.4)', fill: 'forwards' },
    );
    animation.current = exit;
    exit.onfinish = () => {
      enterPending.current = true;
      showNext();
    };
  }, [pageCount, paused]);

  useLayoutEffect(() => () => {
    animation.current?.cancel();
    animation.current = null;
    enterPending.current = false;
  }, [pageCount, paused, resetKey]);

  useLayoutEffect(() => {
    if (!enterPending.current || !list.current) return;
    enterPending.current = false;
    animation.current?.cancel();
    animation.current = list.current.animate(
      [{ opacity: 0, transform: 'translateX(36px)' }, { opacity: 1, transform: 'translateX(0)' }],
      { duration: 390, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' },
    );
  }, [current]);

  useEffect(() => {
    if (seenTanda.current === nextTanda) return;
    seenTanda.current = nextTanda;
    advance();
  }, [advance, nextTanda]);
  useEffect(() => {
    if (paused || pageCount < 2) return;
    const timer = setInterval(advance, intervalMs);
    return () => clearInterval(timer);
  }, [advance, nextTanda, pageCount, paused, intervalMs, resetKey]);

  return { list, current };
}
