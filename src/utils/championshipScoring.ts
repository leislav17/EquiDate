export type ChampionshipScoringMode='base100'|'participants'|'penalties'|'world_cup'|'continental';
export const championshipScoringLabels:Record<ChampionshipScoringMode,string>={base100:'+1/−1 · Base 100',participants:'+1/−1 · Cantidad de participantes',penalties:'Faltas acumuladas',world_cup:'World Cup · Final',continental:'Fórmula Continental (Tabla C + faltas)'};
/** Points use the championship's original participant count, never the count on a later day. */
export function championshipPlacementPoints(rank:number,mode:'base100'|'participants',initialParticipants?:number){
 if(!Number.isInteger(rank)||rank<1)return null;
 if(mode==='participants'){
   if(initialParticipants==null||!Number.isInteger(initialParticipants)||initialParticipants<rank||initialParticipants<1)return null;
   return rank===1?initialParticipants+1:initialParticipants-rank+1;
 }
 return Math.max(0,rank===1?100:100-rank);
}
