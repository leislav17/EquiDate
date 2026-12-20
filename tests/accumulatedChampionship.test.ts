import assert from 'node:assert/strict';
import { test } from 'node:test';
import { accumulatedChampionship, chaFinalBaseline } from '../src/utils/accumulatedChampionship.ts';
import { liveStandings, type StandingsEntry } from '../src/utils/liveStandings.ts';

const empty=()=>chaFinalBaseline.map((base,i):StandingsEntry=>({key:'p:'+(i+1),rider:base.rider,horse:base.horse,category:'PRIMERA'}));
function classify(entries: StandingsEntry[]) {
  const standings=liveStandings({name:'1,50 m DR'},entries,[],{1:{sharedAllowed:70},2:{sharedAllowed:65}},{rankDoubleRound:true});
  return accumulatedChampionship(chaFinalBaseline,entries,standings.scoreFor);
}
test('The 12 provisional starting scores are sorted ascending, with full padrón name variations',()=>{
  const entries=empty(); entries[11].rider='JORGE NAHUEL PÉREZ SALGADO'; entries[9].horse='ICEMAN SVG';
  const ranked=classify(entries);
  assert.equal(ranked.length,12);
  assert.ok(ranked.every(row=>row.linked));
  assert.deepEqual(ranked.slice(0,3).map(row=>[row.rank,row.total]),[[1,181],[2,562],[3,663]]);
  assert.ok(ranked.every(row=>row.r1===null&&row.r2===null&&row.pending));
});
test('Each completed round adds its penalties, not its time; excess-time faults use the live scorer',()=>{
  const entries=empty();entries[11].mark={obstacle_faults:4,time_seconds:69,phase2_faults:4,phase2_seconds:65.02};entries[11].qualified=true;
  const ranked=classify(entries);
  const row=ranked.find(row=>row.key==='p:12')!;
  assert.equal(row.r1,4);assert.equal(row.r2,5);assert.equal(row.total,1081);
  assert.equal(row.pending,false);
  assert.equal(ranked[0].key,'p:11');
});
test('A provisional tie shares a rank independent of time, and mismatched or absent pairs do not rank',()=>{
  const base=[{rider:'A',horse:'H1',prior:1.5},{rider:'B',horse:'H2',prior:5.5},{rider:'C',horse:'H3',prior:8}];
  const entries:StandingsEntry[]=[{key:'p:2',rider:'A',horse:'H1',category:'PRIMERA'},{key:'p:1',rider:'B',horse:'H2',category:'PRIMERA'},{key:'p:3',rider:'C',horse:'Different horse'}];
  const ranked=accumulatedChampionship(base,entries,(entry,part)=>part===1?{faults:entry.key==='p:2'?4:0,seconds:entry.key==='p:2'?60:65}:{faults:null,seconds:null});
  assert.deepEqual(ranked.slice(0,2).map(row=>row.rank),[1,1]);assert.equal(ranked[2].rank,undefined);
  entries[0].absent=true;
  assert.equal(accumulatedChampionship(base,entries,()=>({faults:null,seconds:null})).find(row=>row.key==='p:2')?.rank,undefined);
});

import { CHA_FINAL_CLASS } from '../src/utils/accumulatedChampionship.ts';
import { resourceHash, resourceSuffix, eventReference } from '../src/utils/navigation.ts';
test('Championship has its own direct URL, distinct from the DR live results',()=>{
  const path = '/nacionales-cha/championship-live-results/'+CHA_FINAL_CLASS;
  const location={pathname:path,search:'',hash:''};
  assert.equal(eventReference(location),'nacionales-cha');
  assert.equal(resourceHash(location),'#championship-live-results/'+CHA_FINAL_CLASS);
  assert.equal(resourceSuffix(resourceHash(location)),'/championship-live-results/'+CHA_FINAL_CLASS);
});

import { championshipEntryOrder } from '../src/utils/accumulatedChampionship.ts';
test('P16 and both P27 rounds reconcile to all twelve reported prior totals',()=>{
  for(const row of chaFinalBaseline) {
    assert.equal(Math.round((row.p16!+row.p27r1!+row.p27r2!)*100),Math.round(row.prior*100));
  }
});
test('Entry order follows the active round and never changes calculated ranks',()=>{
  const entries=empty(), ranks=classify(entries);
  const first=championshipEntryOrder(ranks,entries.map(e=>e.key));
  assert.equal(first[0].key,'p:1');assert.equal(first[0].rank,12);assert.equal(first[0].entryNumber,1);
  assert.equal(first[11].key,'p:12');assert.equal(first[11].rank,1);
  const second=championshipEntryOrder(ranks,['p:8','p:12','p:11']);
  assert.deepEqual(second.slice(0,3).map(row=>[row.key,row.entryNumber,row.rank]),[['p:8',1,5],['p:12',2,1],['p:11',3,2]]);
  assert.equal(second[3].entryNumber,undefined);
  const classification=championshipEntryOrder(ranks,['p:8','p:12','p:11'],true);
  assert.equal(classification[0].key,'p:12');assert.equal(classification[0].entryNumber,2);
});


test('Once R2 is published, qualifiers precede R1-only finishers and terminal pairs in one table',()=>{
  const baseline=[{rider:'A',horse:'HA',prior:1},{rider:'B',horse:'HB',prior:4},{rider:'C',horse:'HC',prior:0},{rider:'D',horse:'HD',prior:0},{rider:'E',horse:'HE',prior:2}];
  const entries:StandingsEntry[]=baseline.map((b,i)=>({key:String(i),rider:b.rider,horse:b.horse}));
  const scoreFor=(entry:StandingsEntry,part:1|2)=>part===2?{faults:null,seconds:null}:entry.key==='3'?{faults:null,seconds:null,status:'eliminated' as const}:{faults:0,seconds:60};
  const rows=accumulatedChampionship(baseline,entries,scoreFor,['1','4']);
  assert.deepEqual(rows.map(r=>r.key),['4','1','2','0','3']);
  assert.deepEqual(rows.map(r=>r.rank),[1,2,3,4,undefined]);
  assert.deepEqual(rows.map(r=>r.noSecondRound),[false,false,true,true,false]);
  assert.equal(rows[0].r2,null);
  assert.equal(rows[0].pending,true);
});

test('Equal total cannot tie across the R2 qualification cut',()=>{
  const entries:StandingsEntry[]=[{key:'a',rider:'A',horse:'HA'},{key:'b',rider:'B',horse:'HB'}];
  const baseline=[{rider:'A',horse:'HA',prior:1},{rider:'B',horse:'HB',prior:1}];
  const rows=accumulatedChampionship(baseline,entries,()=>({faults:0,seconds:60}),['b']);
  assert.deepEqual(rows.map(r=>[r.key,r.rank]),[['b',1],['a',2]]);
});


test('Terminal outcome remains associated with the round in which it occurred',()=>{
  const entries=empty();
  const rows=accumulatedChampionship(chaFinalBaseline,entries,(entry,part)=>{
    if(entry.key==='p:1'&&part===1) return {faults:null,seconds:null,status:'eliminated'};
    if(entry.key==='p:2'&&part===2) return {faults:null,seconds:null,status:'retired'};
    return {faults:0,seconds:60};
  });
  const a=rows.find(r=>r.key==='p:1')!,b=rows.find(r=>r.key==='p:2')!;
  assert.deepEqual([a.r1,a.r1Status,a.r2Status],[null,'eliminated',undefined]);
  assert.deepEqual([b.r1,b.r1Status,b.r2Status],[0,undefined,'retired']);
});
