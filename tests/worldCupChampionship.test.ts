import {test} from 'node:test';
import assert from 'node:assert/strict';
import {calculateWorldCup,worldCupStagePoints,emptyWorldCupMark} from '../src/utils/worldCupChampionship.ts';
test('World Cup keeps first starter count; ties average occupied points with half rounded up',()=>{
 assert.deepEqual(worldCupStagePoints(['1','1','3','RET'],4),[4,4,2,0]);
 assert.deepEqual(worldCupStagePoints(['1','2','3'],80),[81,79,78]);
 assert.deepEqual(worldCupStagePoints(['1','2','2','4'],4),[5,3,3,1]);
});
test('carry is withheld until both full qualifying classifications; differences round down',()=>{
 const marks=[
  {...emptyWorldCupMark(),first:'1',second:'1'},
  {...emptyWorldCupMark(),first:'2',second:'3'},
  {...emptyWorldCupMark(),first:'3',second:'2'},
  {...emptyWorldCupMark(),first:'4',second:'RET'},
 ];
 const result=calculateWorldCup(marks,4);
 assert.equal(result.qualifiersConfirmed,true);
 assert.deepEqual(result.lines.map(x=>x.carry),[0,2,2,4]);
 const incomplete=calculateWorldCup(marks.map((m,i)=>i===3?{...m,second:''}:m),4);
 assert.equal(incomplete.leader,null);
 assert.equal(incomplete.lines[0].carry,null);
 assert.equal(calculateWorldCup(marks.slice(0,3),4).leader,null);
 assert.equal(calculateWorldCup(marks.map((m,i)=>i===2?{...m,second:'3'}:m),4).leader,null);
});
test('final sums both rounds; leaders tie for jump-off, other ties use time in round B',()=>{
 const marks=[
  {first:'1',second:'1',round1:'2',round2:'2',time2:'45'},
  {first:'2',second:'2',round1:'2',round2:'0',time2:'40'},
  {first:'3',second:'3',round1:'4',round2:'1',time2:'42'},
  {first:'4',second:'4',round1:'1',round2:'3',time2:'41'},
 ];
 const result=calculateWorldCup(marks,4);
 assert.equal(result.tiedForFirst,true);
 assert.deepEqual(result.lines.map(x=>x.total),[4,4,8,8]);
 assert.deepEqual(result.lines.map(x=>x.position),[1,1,4,3]);
});
