import { supabase } from './supabase';
import type { ObsData } from '../utils/obsLive';
import type { LiveOutcome } from '../utils/liveStandings';
import { liveParts } from '../utils/livePhases';
import { readQualificationLimits } from '../utils/liveQualificationLimits';

export type ObsLiveView = { status: 'loading' | 'hidden' | 'error' } | { status: 'live'; data: ObsData };

// The full-results scene is sourced exclusively from the completed live scoring session.
export async function readLive(classId: string, signal: AbortSignal, mode: 'scoreboard' | 'finished-live' | 'start-order' = 'scoreboard'): Promise<ObsLiveView> {
  const useOfficialGate = mode === 'scoreboard';
  const [entry, snapshot, official, officialPdf] = await Promise.all([
    supabase.from('competition_classes').select('name,description,catalog,live_format').eq('id', classId).abortSignal(signal).maybeSingle(),
    supabase.from('live_start_snapshots').select('version_id,entries,finished_at').eq('class_id', classId).abortSignal(signal).maybeSingle(),
    useOfficialGate ? supabase.from('result_lists').select('version_id').eq('class_id', classId).abortSignal(signal).maybeSingle() : { data: null, error: null },
    useOfficialGate ? supabase.from('documents').select('id').eq('class_id', classId).eq('type', 'RESULT').limit(1).abortSignal(signal) : { data: null, error: null },
  ]);
  if (entry.error || snapshot.error || official.error || officialPdf.error) return { status: 'error' };
  if (!entry.data || !snapshot.data || (mode === 'finished-live' && !snapshot.data.finished_at) || official.data || officialPdf.data?.length) return { status: 'hidden' };

  const versionId = snapshot.data.version_id;
  const obsEntry = { ...entry.data, liveFormat: entry.data.live_format };
  const { jumpOff, qualifiedSecond } = liveParts(obsEntry);
  const [marks, tracking, manual, manualTracking, qualifiers, limits, outcomes, order, secondOrder, qualificationLimits] = await Promise.all([
    versionId ? supabase.from('provisional_live_results').select('position,obstacle_faults,time_seconds,phase2_faults,phase2_seconds').eq('class_id', classId).eq('start_version_id', versionId).abortSignal(signal) : { data: [], error: null },
    versionId ? supabase.from('live_tracking').select('no_shows,live_order').eq('class_id', classId).eq('start_version_id', versionId).abortSignal(signal).maybeSingle() : { data: null, error: null },
    supabase.from('manual_live_entries').select('id,rider,horse,category,club,obstacle_faults,time_seconds,phase2_faults,phase2_seconds').eq('class_id', classId).order('created_at').abortSignal(signal),
    supabase.from('manual_live_tracking').select('no_shows').eq('class_id', classId).abortSignal(signal).maybeSingle(),
    supabase.from('live_second_round_qualifiers').select('entry_key').eq('class_id', classId).abortSignal(signal),
    supabase.from('live_time_limits').select('settings').eq('class_id', classId).abortSignal(signal).maybeSingle(),
    supabase.from('live_result_outcomes').select('entry_key,part,status,known_faults,recorded_order').eq('class_id', classId).abortSignal(signal),
    (jumpOff || (qualifiedSecond && mode !== 'finished-live')) ? versionId
      ? supabase.from('live_combined_order').select('entries').eq('class_id', classId).eq('start_version_id', versionId).abortSignal(signal).maybeSingle()
      : supabase.from('live_manual_only_order').select('entries').eq('class_id', classId).abortSignal(signal).maybeSingle()
      : { data: null, error: null },
    qualifiedSecond && !jumpOff
      ? supabase.from('live_double_round_order').select('entries').eq('class_id', classId).abortSignal(signal).maybeSingle()
      : { data: null, error: null },
    snapshot.data.finished_at
      ? supabase.from('live_qualification_limits').select('limits').eq('class_id', classId).abortSignal(signal).maybeSingle()
      : { data: null, error: null },
  ]);
  if ([marks, tracking, manual, manualTracking, qualifiers, limits, outcomes, order, secondOrder, qualificationLimits].some(row => row.error)) return { status: 'error' };
  return { status: 'live', data: {
    entry: obsEntry,
    entries: snapshot.data.entries, finishedAt: snapshot.data.finished_at,
    qualificationLimits: readQualificationLimits(qualificationLimits.data?.limits), versionId, marks: marks.data ?? [], manual: manual.data ?? [],
    liveOrder: tracking.data?.live_order, combinedOrder: order.data?.entries, doubleRoundOrder: secondOrder.data?.entries,
    noShows: tracking.data?.no_shows ?? [], manualNoShows: manualTracking.data?.no_shows ?? [],
    qualifiers: (qualifiers.data ?? []).map(row => row.entry_key), limits: limits.data?.settings ?? {}, outcomes: (outcomes.data ?? []) as LiveOutcome[],
  } };
}

