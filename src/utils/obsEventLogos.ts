import { normalizeObsEntryOptions, type ObsEntryOptions } from './obsEntry.ts';

// A reserved non-sponsor choice accepted by the existing per-class logo settings.
export const OBS_EXPLICIT_NO_LOGO = '00000000-0000-0000-0000-000000000000';
export function effectiveObsLogo(override:string|undefined|null, fallback:string):string {
  return override===OBS_EXPLICIT_NO_LOGO?'':override||fallback;
}

export const OBS_EVENT_LOGO_FIELDS = 'start_order,lower_left,lower_right';
export type ObsEventLogos = {start_order:string;lower_left:string;lower_right:string};
export function normalizeObsEventLogos(data:unknown):ObsEventLogos {
  const value=(data && typeof data==='object' ? data : {}) as Partial<ObsEventLogos>;
  const entry=normalizeObsEntryOptions({broadcaster:value.lower_left,club:value.lower_right});
  return {start_order:normalizeObsEntryOptions({club:value.start_order}).club,
    lower_left:entry.broadcaster,lower_right:entry.club};
}
export function applyObsEventLogoDefaults(options:ObsEntryOptions, defaults:ObsEventLogos):ObsEntryOptions {
  return {...options,broadcaster:effectiveObsLogo(options.broadcaster,defaults.lower_left),club:effectiveObsLogo(options.club,defaults.lower_right)};
}
