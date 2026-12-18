import { totalLiveFaults } from './liveTimeLimits.ts';

/** Preview-only: no result writes or classification. */
export function previewObsFaults(
  savedFaults: number | null, seconds: number | null, allowed: number, previousFaults: number,
): number | null {
  const current = totalLiveFaults(savedFaults, seconds, allowed);
  // Don't reveal even the carry-over until this round has a penalty.
  return typeof current === 'number' && current > 0 ? previousFaults + current : null;
}
