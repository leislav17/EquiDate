import assert from 'node:assert/strict';
import {test} from 'node:test';
import {obsEntrySavedFaults} from '../src/utils/obsEntrySavedFaults.ts';
import {liveStandings} from '../src/utils/liveStandings.ts';
import {standingsEntriesForObs,type ObsData} from '../src/utils/obsLive.ts';
const base=():ObsData=>({entry:{name:'1,00 m TD'},versionId:'v',entries:[{position:1,rider:'A',horse:'A',category:'Primera'},{position:2,rider:'B',horse:'B',category:'Primera'}],marks:[],manual:[],outcomes:[],qualifiers:[],noShows:[],manualNoShows:[],limits:{1:{sharedAllowed:65},2:{sharedAllowed:40}}});
test('Saved pending faults only appear for the tracked binomio, not at the start or for another rider',()=>{
 const d=base();assert.equal(obsEntrySavedFaults(d,'p:1'),null);
 d.outcomes=[{entry_key:'p:1',part:1,status:'pending',known_faults:4}];
 assert.equal(obsEntrySavedFaults(d,'p:1'),4);assert.equal(obsEntrySavedFaults(d,'p:2'),null);
 d.outcomes[0].known_faults=8;assert.equal(obsEntrySavedFaults(d,'p:1'),8);
 d.outcomes[0].known_faults=0;assert.equal(obsEntrySavedFaults(d,'p:1'),null);
 d.outcomes=[];d.marks=[{position:1,obstacle_faults:4,time_seconds:67.01,phase2_faults:null,phase2_seconds:null}];
 assert.equal(obsEntrySavedFaults(d,'p:1'),7);
 d.entry.name='1,00 m TC';assert.equal(obsEntrySavedFaults(d,'p:1'),null);
});
test('DR hides first-round carry-over until second round has faults; 1D shows only jump-off',()=>{
 const d=base();d.entry.name='1,50 m DR';d.qualifiers=['p:v:1'];
 d.marks=[{position:1,obstacle_faults:4,time_seconds:65,phase2_faults:null,phase2_seconds:null},
 {position:2,obstacle_faults:0,time_seconds:60,phase2_faults:null,phase2_seconds:null}];
 assert.equal(obsEntrySavedFaults(d,'p:1'),null);
 d.outcomes=[{entry_key:'p:1',part:2,status:'pending',known_faults:4}];
 assert.equal(obsEntrySavedFaults(d,'p:1'),8);
 d.outcomes=[];d.marks[0].phase2_faults=4;d.marks[0].phase2_seconds=41.5;
 assert.equal(obsEntrySavedFaults(d,'p:1'),10);
 d.entry.name='1,50 m 1D';d.marks[0].obstacle_faults=0;
 assert.equal(obsEntrySavedFaults(d,'p:1'),6);
});
test('Partial TOD never receives an official place; manual entries use the same faults',()=>{
 const d=base();d.entry.name='0,90 m TOD';d.manual=[{id:'m',rider:'M',horse:'M',category:'Primera',obstacle_faults:null,time_seconds:null,phase2_faults:null,phase2_seconds:null}];
 d.outcomes=[{entry_key:'m:m',part:1,status:'pending',known_faults:4}];
 assert.equal(obsEntrySavedFaults(d,'m:m'),4);
 const s=liveStandings(d.entry,standingsEntriesForObs(d),d.outcomes,d.limits,{rankOptimal:true});
 assert.equal(s.groups.flatMap(g=>g.ranked).length,0);
 assert.equal(s.firstScores.get('m:m')?.faults,4);
});
