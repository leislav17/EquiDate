import {test} from 'node:test';
import assert from 'node:assert/strict';
import {championshipPlacementPoints} from '../src/utils/championshipScoring.ts';
import {tiedChampionshipGroups,seedTieEntries,rankChampionshipTieBreak,applyChampionshipTieBreak} from '../src/utils/championshipTieBreak.ts';
test('N+1/N-1 uses the first field size for the entire championship',()=>{
 assert.deepEqual([1,2,3,80].map(p=>championshipPlacementPoints(p,'participants',80)),[81,79,78,1]);
 // Even if only 60 compete on day two, the initial base remains 80.
 assert.equal(championshipPlacementPoints(1,'participants',80),81);
 assert.equal(championshipPlacementPoints(1,'participants',undefined),null);
 assert.equal(championshipPlacementPoints(2,'base100'),98);
});
const standings=[{position:1,rider:'A',horse:'H1'},{position:1,rider:'B',horse:'H2'},{position:1,rider:'C',horse:'H3'},{position:4,rider:'D',horse:'H4'}];
test('additional tie-break only selects tied pairs and uses faults then time, not entry order',()=>{
 const groups=tiedChampionshipGroups(standings);
 assert.equal(groups.length,1);assert.equal(groups[0][0],1);
 const entries=seedTieEntries(groups[0][1]);
 entries[0]={...entries[0],status:'scored',faults:4,seconds:32};
 entries[1]={...entries[1],status:'scored',faults:0,seconds:35};
 entries[2]={...entries[2],status:'scored',faults:0,seconds:33};
 assert.deepEqual(rankChampionshipTieBreak(1,entries).map(r=>[r.rider,r.rank]),[['C',1],['B',2],['A',3]]);
 assert.equal(applyChampionshipTieBreak(standings,{tied_place:1,entries,finished:false}),null);
 assert.deepEqual(applyChampionshipTieBreak(standings,{tied_place:1,entries,finished:true})?.map(r=>[r.rider,r.position]),[['C',1],['B',2],['A',3],['D',4]]);
 entries[1].seconds=33;
 assert.equal(applyChampionshipTieBreak(standings,{tied_place:1,entries,finished:true}),null);
 entries[1].status='eliminated';entries[1].seconds=null;entries[1].faults=null;
 assert.equal(rankChampionshipTieBreak(1,entries).at(-1)?.rank,undefined);
});
