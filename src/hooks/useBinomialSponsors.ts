import { useEffect, useState } from 'react';
import { isSupabaseConfigured, publicReadClient } from '../lib/supabase';
import { emptySponsorRows, parseBinomialSponsors, type BinomialSponsorRows, type BinomialSponsorSurface } from '../utils/binomialSponsors';
import { PUBLIC_REFRESH_EVENT } from '../utils/publicRefresh';

type Reading = { key: string; rows: BinomialSponsorRows };
const LIVE_INTERVAL = 60_000;

export function useBinomialSponsors(
  classId: string, surface: BinomialSponsorSurface, enabled: boolean, version: string | null, entryIdentity = '',
): BinomialSponsorRows {
  const key = JSON.stringify([classId, surface, version, entryIdentity]);
  const [reading, setReading] = useState<Reading>();

  useEffect(() => {
    if (!enabled || !classId || !isSupabaseConfigured()) return;
    let active = true;
    let request: AbortController | undefined;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let lastAttempt = 0;
    const read = async () => {
      if (!active || request || document.hidden) return;
      clearTimeout(retry);
      retry = undefined;
      lastAttempt = Date.now();
      const ctrl = new AbortController();
      request = ctrl;
      const timeout = setTimeout(() => ctrl.abort(), 10_000);
      try {
        const { data, error } = await publicReadClient().rpc('equidate_public_binomial_sponsors', {
          target_class: classId,
        }).abortSignal(ctrl.signal);
        if (active && !error) setReading({ key, rows: parseBinomialSponsors(data, surface, version) });
      } catch {
        // Sponsors are decorative. Never interrupt results or clear a successful read during a retry.
      } finally {
        clearTimeout(timeout);
        request = undefined;
        if (active && surface === 'live' && !document.hidden) retry = setTimeout(() => void read(), LIVE_INTERVAL);
      }
    };
    const resume = () => {
      if (document.hidden) return;
      const remaining = LIVE_INTERVAL - (Date.now() - lastAttempt);
      if (remaining <= 0) void read();
      else if (surface === 'live' && !request) {
        clearTimeout(retry);
        retry = setTimeout(() => void read(), remaining);
      }
    };
    const reload = () => void read();
    document.addEventListener('visibilitychange', resume);
    window.addEventListener(PUBLIC_REFRESH_EVENT, reload);
    void read();
    return () => {
      active = false;
      request?.abort();
      clearTimeout(retry);
      document.removeEventListener('visibilitychange', resume);
      window.removeEventListener(PUBLIC_REFRESH_EVENT, reload);
    };
  }, [classId, surface, enabled, key, version]);

  return enabled && reading?.key === key ? reading.rows : emptySponsorRows;
}
