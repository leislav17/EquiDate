import { liveParts } from './livePhases.ts';
import { liveStandings, type LiveScore } from './liveStandings.ts';
import { standingsEntriesForObs, type ObsData } from './obsLive.ts';

const positive = (score:LiveScore) =>
  (!score.status || score.status === 'pending') && score.faults != null && score.faults > 0;

/** Same saved scores and time penalties as the public ranking, for the tracked binomio only. */
export function obsEntrySavedFaults(data:ObsData,key:string):number|null {
  const {tableC,qualifiedSecond,jumpOff,regularPhases,specialPhases}=liveParts(data.entry);
  if(tableC)return null; // Table C records knockdowns, not faults.
  const entries=standingsEntriesForObs(data);
  const row=entries.find(item=>item.key===key);
  if(!row||row.absent)return null;
  const ranking=liveStandings(data.entry,entries,data.outcomes,data.limits);
  const first=ranking.scoreFor(row,1),second=ranking.scoreFor(row,2);
  const inSecond=qualifiedSecond
    ? !!row.qualified && !first.status && first.seconds!=null &&
      (jumpOff || ranking.secondRoundPublished)
    : (regularPhases||specialPhases) && (second.faults!=null||second.seconds!=null||!!second.status);
  if(inSecond) {
    // Keep the start of the round clean. Show the carried total only once the
    // second part has incurred a penalty, in cumulative formats.
    if(specialPhases && (!second.status || second.status==='pending')) {
      const total=(first.faults??0)+(second.faults??0);
      return total>0?total:null;
    }
    if(!positive(second))return null;
    return second.faults! + (!jumpOff&&!regularPhases ? first.faults??0 : 0);
  }
  return positive(first)?first.faults:null;
}
