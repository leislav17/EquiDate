// Never save a revision until its corresponding snapshot finished successfully.
// Reading the revision first also lets the next tick catch concurrent writes.
export function liveViewPolling(now = Date.now, recheckMs = 60000) {
  let last: { revision: string | null; at: number } | undefined;
  return async function refresh<T>(
    probe: () => Promise<{ revision: string | null; ok: boolean }>,
    read: () => Promise<T>,
    isValid: (state: T) => boolean,
  ): Promise<T | undefined> {
    const stamp = await probe();
    if (stamp.ok && last && last.revision === stamp.revision && now() - last.at < recheckMs) return;
    const snapshot = await read();
    if (stamp.ok && isValid(snapshot)) last = { revision: stamp.revision, at: now() };
    else last = undefined;
    return snapshot;
  };
}
