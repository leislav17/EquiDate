import {test} from 'node:test';
import assert from 'node:assert/strict';
import {base100,scoreSummerStage,summerChampionship,summerSeries,SUMMER_EVENT_ID,summerSeriesFor,summerLiveRanks,mergeSummerOfficial,startedSummerSeries} from '../src/utils/summerChampionship.ts';
import {liveStandings} from '../src/utils/liveStandings.ts';
const pair=(rider:string,category='Primera')=>({rider,horse:'HORSE '+rider,category});
test('64 competition classes belong to exactly one four-stage series',()=>{
 const codes=summerSeries.flatMap(([,codes])=>[...codes]);assert.equal(codes.length,64);assert.equal(new Set(codes).size,64);assert.equal(summerSeriesFor(SUMMER_EVENT_ID,'48')?.[0],'Gold Tour');assert.equal(summerSeriesFor('other','48'),undefined);
});
test('base 100 positions, empty and ties policy, final multiplier',()=>{
 assert.deepEqual([1,2,3,4,101].map(base100),[100,98,97,96,0]);
 const rows=[{...pair('A'),rank:1},{...pair('B'),rank:1},{...pair('C'),rank:3}];
 assert.deepEqual(scoreSummerStage(rows,1,'pending').map(x=>x.points),[null,null,97]);
 assert.deepEqual(scoreSummerStage(rows,1,'average').map(x=>x.points),[99,99,97]);
 assert.deepEqual(scoreSummerStage(rows,1,'shared').map(x=>x.points),[100,100,97]);
 assert.deepEqual(scoreSummerStage(rows,1.5,'shared').map(x=>x.points),[150,150,145.5]);
 assert.deepEqual(scoreSummerStage(rows,1.25,'shared').map(x=>x.points),[125,125,121.25]);
});
test('TOD has no points before known optimum, then ranks both entries',()=>{
 const entries=[{...pair('A','Escuela Mayor'),key:'p:1',mark:{obstacle_faults:0,time_seconds:60,phase2_faults:null,phase2_seconds:null}},{...pair('B','Escuela Mayor'),key:'p:2',mark:{obstacle_faults:0,time_seconds:62,phase2_faults:null,phase2_seconds:null}}];
 const rank=(limits:any)=>scoreSummerStage(summerLiveRanks(entries,liveStandings({name:'0,80 m · TOD'},entries,[],limits,{rankOptimal:true,rankDoubleRound:true})),1,'shared');
 assert.deepEqual(rank({}).map(x=>x.points),[null,null]);assert.deepEqual(rank({1:{sharedOptimal:61}}).map(x=>x.points),[100,98]);
});
test('two best first three plus mandatory final, official points never weighted again',()=>{
 const s=(pts:number[],finished=true)=>({entries:pts.map((points,i)=>({...pair('A'+i),points,rank:i+1,official:true})),finished,official:true});
 const results=summerChampionship([s([98,100,90,87,86]),s([100,97,90,96,95]),s([80,98,90,89,88]),s([150,145,120,100,99])]);
 const row=results[0].rows[0];assert.equal(row.rider,'A0');assert.equal(row.total,348);assert.equal(row.discarded,2);assert.equal(row.rank,1);
 const partial=summerChampionship([s([100,98]),s([98,100]),s([97,97]),s([150],true)]);assert.equal(partial[0].rows.find(r=>r.rider==='A1')?.eligible,false);
});

test('official points replace only published categories and preserve other provisional scores',()=>{
 const provisional={entries:[{...pair('A'),points:100,rank:1},{...pair('B','Segunda'),points:100,rank:1}],finished:false,official:false};
 const merged=mergeSummerOfficial(provisional,[{...pair('A'),points:148,rank:2}]);
 assert.equal(merged.official,false);assert.equal(merged.entries.find(r=>r.rider==='A')?.points,148);assert.equal(merged.entries.find(r=>r.rider==='B')?.points,100);assert.equal(merged.entries.find(r=>r.rider==='A')?.official,true);
});

test('only championships with a confirmed live or official class are selectable',()=>{
 const classes=[{id:'a',eventId:SUMMER_EVENT_ID,number:'1'},{id:'b',eventId:SUMMER_EVENT_ID,number:'9'},{id:'c',eventId:SUMMER_EVENT_ID,number:'10'},{id:'d',eventId:'other',number:'1'}];
 assert.deepEqual([...startedSummerSeries(classes,new Set())],[]);
 assert.deepEqual([...startedSummerSeries(classes,new Set(['a','b','d']))],['0,60 m','Gold Tour']);
});

test('generic points rules support original N, configurable discard and a mandatory final',()=>{
 const scored=scoreSummerStage([{rider:'A',horse:'H',category:'Primera',rank:1},{rider:'B',horse:'J',category:'Primera',rank:2}],1,'shared','participants',80);
 assert.deepEqual(scored.map(r=>r.points),[81,79]);
 const stages=[100,95,80,60,150].map(points=>({entries:[{rider:'A',horse:'H',category:'Primera',rank:1,points}],official:false,finished:true}));
 const result=summerChampionship(stages,{discard_count:2,final_mandatory:true,minimum_participants:1,tie_break_rule:'shared'})[0].rows[0];
 assert.equal(result.total,345);assert.deepEqual(result.discardedIndices,[2,3]);
});
