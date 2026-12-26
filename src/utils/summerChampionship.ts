import { championshipPlacementPoints } from './championshipScoring.ts';
import { competitionCategoryLabel } from './competitionCategories.ts';
import type { StandingsEntry } from './liveStandings.ts';

export const SUMMER_EVENT_SLUG = 'copa-de-verano-2027';
export const SUMMER_EVENT_ID = '8e2f8931-1b6c-4991-8dae-a31e3a1311b5';
export const summerSeries = [
  ['0,40 m',['10','19','34','42']],['0,60 m',['1','20','25','35']],
  ['0,70 m',['2','11','26','36']],['0,80 m',['12','21','27','43']],
  ['0,90 m · Escuela',['13','22','28','44']],['0,90 m · Tercera y Amateur',['3','23','37','45']],
  ['1,00 m',['4','14','29','46']],['1,10 m',['5','15','30','38']],
  ['1,20 m',['7','16','31','47']],['ECN0',['12CN','21CN','27CN','43CN']],
  ['ECN1',['4CN','14CN','29CN','46CN']],['ECN2',['5CN','15CN','30CN','38CN']],
  ['ECN3',['7CN','16CN','31CN','47CN']],['Amateurs HBC',['6','17','33','39']],
  ['Silver Tour',['8','18','32','40']],['Gold Tour',['9','24','41','48']],
] as const;
export function summerSeriesFor(eventId:string, number:string) {
  return eventId===SUMMER_EVENT_ID ? summerSeries.find(([,numbers])=>(numbers as readonly string[]).includes(number)) : undefined;
}
const norm=(v:string)=>v.normalize('NFD').replace(/\p{M}/gu,'').toUpperCase().trim().replace(/[^A-Z0-9]+/g,'');
const catAliases:Record<string,string>={IMY:'Iniciados Mayor',IME:'Iniciados Menor',EMY:'Escuela Mayor',EME:'Escuela Menor','3ME':'Tercera Menor'};
export function summerCategory(value:string|undefined) {
  return catAliases[norm(value ?? '')] ?? competitionCategoryLabel(value);
}
export type SummerPair={rider:string;horse:string;category?:string;club?:string|null};
export type SummerStageEntry=SummerPair & {rank?:number;points:number|null;status?:'pending'|'eliminated'|'retired'|'no_show'|'tie';official?:boolean};
export type SummerStage={entries:SummerStageEntry[];official:boolean;finished:boolean;pendingOptimal?:boolean};
export type TiePolicy='shared'|'average'|'pending';
export type LiveChampionshipDefinition={id:string;title:string;category:string;linked_class_ids:string[];scoring_mode:'base100'|'participants';initial_participants:number|null;final_multiplier:number;stage_tie_policy:TiePolicy;discard_count:number;final_mandatory:boolean;minimum_participants:number;combine_categories:boolean;tie_break_rule:'shared'|'last_result'|'additional'};
export type PointRules={discard_count:number;final_mandatory:boolean;minimum_participants:number;tie_break_rule:'shared'|'last_result'|'additional'};
const defaultPointRules:PointRules={discard_count:1,final_mandatory:true,minimum_participants:5,tie_break_rule:'last_result'};

export const summerPairKey=(p:SummerPair)=>JSON.stringify([norm(p.rider),norm(p.horse),norm(summerCategory(p.category))]);
export const base100=(rank:number)=>championshipPlacementPoints(rank,'base100');
const rounded=(n:number)=>Math.round(n*100)/100;
export function scoreSummerStage(rows:(SummerPair&{rank?:number;status?:SummerStageEntry['status']})[],multiplier:number,ties:TiePolicy,mode:'base100'|'participants'='base100',initialParticipants?:number):SummerStageEntry[]{
  const pointsFor=(rank:number)=>championshipPlacementPoints(rank,mode,initialParticipants);
  const counts=new Map<string,number>();
  for(const row of rows) if(row.rank!=null&&!row.status){const key=norm(summerCategory(row.category))+':'+row.rank;counts.set(key,(counts.get(key)??0)+1);}
  return rows.map(row=>{
    const category=summerCategory(row.category);
    if(row.status || row.rank==null)return {...row,category,points:null,status:row.status??'pending'};
    const count=counts.get(norm(category)+':'+row.rank)??1;
    if(count>1&&ties==='pending')return {...row,category,points:null,status:'tie'};
    const points=ties==='average'&&count>1 ? Array.from({length:count},(_,i)=>pointsFor(row.rank!+i)??0).reduce((a,b)=>a+b,0)/count : pointsFor(row.rank);
    return {...row,category,points:points==null?null:rounded(points*multiplier)};
  });
}
type ScoredStanding=StandingsEntry&{rank?:number;first?:{status?:string};second?:{status?:string}};
export function summerLiveRanks(entries:readonly StandingsEntry[],standings:{groups:readonly {ranked:readonly ScoredStanding[];initial:readonly ScoredStanding[];terminal:readonly ScoredStanding[];secondTerminal?:readonly ScoredStanding[]}[];configured:boolean;isTod:boolean}){
  const placed=new Map<string,number>();
  const outcomes=new Map<string,SummerStageEntry['status']>();
  for(const group of standings.groups){
    for(const row of [...group.ranked,...group.initial]) if(row.rank!=null&&(standings.configured||standings.isTod)) placed.set(row.key,row.rank);
    for(const row of [...group.terminal,...(group.secondTerminal??[])]) {
      const status=row.first?.status??row.second?.status;
      if(status==='eliminated'||status==='retired'||status==='no_show')outcomes.set(row.key,status);
    }
  }
  return entries.map(row=>({...row,category:summerCategory(row.category),rank:placed.get(row.key),status:row.absent?'no_show' as const:outcomes.get(row.key)}));
}
export function summerChampionship(stages:readonly SummerStage[],rules:PointRules=defaultPointRules){
  const last=stages.length-1;
  const rows=new Map<string,SummerPair&{key:string;stages:(SummerStageEntry|null)[]}>();
  stages.forEach((stage,i)=>{
    for(const row of stage.entries){
      const key=summerPairKey(row);
      const existing=rows.get(key)??{key,rider:row.rider,horse:row.horse,club:row.club,category:summerCategory(row.category),stages:Array(stages.length).fill(null)};
      // A repeated binomial in one stage is ambiguous: never silently count it twice.
      if(existing.stages[i])existing.stages[i]={...row,points:null,status:'pending'};
      else existing.stages[i]=row;
      rows.set(key,existing);
    }
  });
  const finalFinished=stages[last]?.finished===true;
  const finished=stages.every(s=>s.finished);
  const result=[...rows.values()].map(row=>{
    const previous=row.stages.slice(0,rules.final_mandatory?last:stages.length).map((entry,index)=>({entry,index})).filter(x=>x.entry?.points!=null).sort((a,b)=>b.entry!.points!-a.entry!.points!||a.index-b.index);
    const count=Math.max(0,(rules.final_mandatory?last:stages.length)-rules.discard_count);
    const counted=previous.slice(0,count);
    const final=rules.final_mandatory?row.stages[last]:null;
    const total=rounded(counted.reduce((sum,x)=>sum+x.entry!.points!,0)+(final?.points??0));
    const scored=counted.length+(final?.points!=null?1:0);
    const eligible=!finalFinished||(scored===stages.length-rules.discard_count&&(!rules.final_mandatory||final?.points!=null&&!final.status));
    const discardedIndices=previous.slice(count).map(x=>x.index);
    return {...row,counted:counted.map(x=>x.index),discarded:discardedIndices[0],discardedIndices,total:scored?total:null,eligible,rank:undefined as number|undefined};
  });
  // Separate categories; do not claim a final classification in categories with <5 pairs.
  const groups=new Map<string,typeof result>();
  for(const row of result){const category=row.category || 'Sin categoría';const list=groups.get(category)??[];list.push(row);groups.set(category,list);}
  return [...groups].map(([category,rows])=>{
    const finalRank=(r:typeof rows[number])=>rules.tie_break_rule==='last_result'?(r.stages[last]?.rank??Infinity):0;
    rows.sort((a,b)=>Number(b.eligible)-Number(a.eligible)||(b.total??-1)-(a.total??-1)||(finalRank(a)===finalRank(b)?0:finalRank(a)-finalRank(b))||a.rider.localeCompare(b.rider,'es'));
    let rank=0;let previous:typeof rows[number]|undefined;let classified=0;
    for(const row of rows){
      if(!row.eligible||row.total==null||category==='Sin categoría'||(finished&&rows.length<rules.minimum_participants))continue;
      classified++;
      if(!previous||previous.total!==row.total||finalRank(previous)!==finalRank(row))rank=classified;
      row.rank=rank;previous=row;
    }
    return {category,rows,minimumMet:rows.length>=rules.minimum_participants};
  });
}

export function mergeSummerOfficial(provisional:SummerStage,official:readonly SummerStageEntry[]):SummerStage {
 if(!official.length)return provisional;
 const supplied=new Set(official.map(r=>norm(summerCategory(r.category))));
 const remaining=provisional.entries.filter(r=>!supplied.has(norm(summerCategory(r.category))));
 return {...provisional,entries:[...remaining,...official.map(r=>({...r,official:true}))],official:remaining.length===0,finished:provisional.finished||remaining.length===0};
}

/** A planned or entered class alone does not start its championship. */
export function startedSummerSeries(classes:readonly {id:string;eventId:string;number:string}[],started:ReadonlySet<string>):Set<string> {
 const result=new Set<string>();
 for(const c of classes)if(started.has(c.id)){const series=summerSeriesFor(c.eventId,c.number);if(series)result.add(series[0]);}
 return result;
}
