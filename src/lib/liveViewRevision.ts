import { supabase } from './supabase';
import { liveViewPolling } from '../utils/liveViewPolling';

export function liveViewReader<T>(classId: string, isValid: (state: T) => boolean, client = supabase) {
  const refresh = liveViewPolling();
  // Missing migration, lost permissions and temporary probe errors must not
  // strand an OBS overlay on its last result. Use the original read on failure.
  return (signal: AbortSignal, read: () => Promise<T>) => refresh(async () => {
    try {
      const { data, error } = await client.from('live_view_revisions').select('revision')
        .eq('class_id', classId).abortSignal(signal).maybeSingle();
      return { ok: !error, revision: data?.revision ?? null };
    } catch {
      return { ok: false, revision: null };
    }
  }, read, isValid);
}
