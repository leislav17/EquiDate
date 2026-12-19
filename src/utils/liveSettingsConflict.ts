// A stale browser draft is a business conflict (HTTP 409), not a PostgreSQL
// serialization failure. Also understand old server versions during rollout.
export const isLiveSettingsConflict = (code?: string) => code === 'PT409' || code === '40001';

const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

/** Keep only the operator's local edits and adopt fresh values for untouched fields. */
export function rebaseLiveSettings<T extends object>(base: T, draft: T, current: T): T {
  const merge = (before: Record<string, unknown>, edited: Record<string, unknown>, fresh: Record<string, unknown>) => {
    const result = { ...fresh };
    for (const key of new Set([...Object.keys(before), ...Object.keys(edited)])) {
      const old = before[key], local = edited[key];
      if (Object.is(old, local)) continue;
      if (isRecord(old) || isRecord(local)) {
        const remote = fresh[key];
        const changed = merge(isRecord(old) ? old : {}, isRecord(local) ? local : {}, isRecord(remote) ? remote : {});
        if (!(key in edited) && Object.keys(changed).length === 0) delete result[key];
        else result[key] = changed;
      } else if (!(key in edited)) delete result[key];
      else result[key] = local;
    }
    return result;
  };
  return merge(base as Record<string,unknown>, draft as Record<string,unknown>, current as Record<string,unknown>) as T;
}
