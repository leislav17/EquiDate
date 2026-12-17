import { normalizeObsEntryOptions, type ObsEntryOptions } from './obsEntry.ts';

export const OBS_EVENT_LOGO_FIELDS = 'start_order,lower_left,lower_right,full_results';
export type ObsEventLogos = {start_order:string;lower_left:string;lower_right:string;full_results:string};
export function normalizeObsEventLogos(data:unknown):ObsEventLogos {
  const value=(data && typeof data==='object' ? data : {}) as Partial<ObsEventLogos>;
  const entry=normalizeObsEntryOptions({broadcaster:value.lower_left,club:value.lower_right});
  return {start_order:normalizeObsEntryOptions({club:value.start_order}).club,
    lower_left:entry.broadcaster,lower_right:entry.club,
    full_results:normalizeObsEntryOptions({club:value.full_results}).club};
}
export function obsTableLogoSlot(fullResults:boolean):'start_order'|'full_results' {
  return fullResults?'full_results':'start_order';
}
/** Contest assignments are the only logos shown in OBS; class and legacy URL values are ignored. */
export function withContestObsLogos(options:ObsEntryOptions, logos:ObsEventLogos):ObsEntryOptions {
  return {...options,broadcaster:logos.lower_left,club:logos.lower_right};
}
