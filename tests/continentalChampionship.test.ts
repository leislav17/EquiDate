import {test} from 'node:test';
import assert from 'node:assert/strict';
import {calculateContinental,emptyContinentalMark} from '../src/utils/continentalChampionship.ts';
test('continental converts penalized time, rounds before subtraction and accumulates linearly',()=>{
 const marks=[
  {...emptyContinentalMark(),tableC:'60,01',secondR1:'0',secondR2:'4',finalR1:'0',finalR2:'0'},
  {...emptyContinentalMark(),tableC:'65,24',secondR1:'4',secondR2:'0',finalR1:'0',finalR2:'0'},
  {...emptyContinentalMark(),tableC:'65,25',secondR1:'0',secondR2:'0',finalR1:'4',finalR2:'0'},
 ];
 const res=calculateContinental(marks,3);
 assert.equal(res.tableComplete,true);
 assert.deepEqual(res.lines.map(r=>r.carry),[0,2.61,2.62]);
 assert.deepEqual(res.lines.map(r=>r.total),[4,6.61,6.62]);
 assert.deepEqual(res.lines.map(r=>r.position),[1,2,3]);
});
test('elimination and retirement receive worst plus 20 after first competition closes; NSP is not zero',()=>{
 const marks=['60','70','E','RET','NSP'].map(tableC=>({...emptyContinentalMark(),tableC}));
 const res=calculateContinental(marks,5);
 assert.deepEqual(res.lines.map(r=>r.carry),[0,5,25,25,null]);
 assert.equal(calculateContinental(marks,6).lines[2].carry,null);
 assert.equal(calculateContinental(marks,5).finished.length,0);
 assert.equal(calculateContinental(marks.map((m,i)=>i===1?{...m,tableC:''}:m),5).tableComplete,false);
});
test('partial rounds do not assign completed-classification positions; podium ties reserved for jump-off',()=>{
 const marks=[
  {tableC:'60',secondR1:'4',secondR2:'0',finalR1:'0',finalR2:'0',finalTime1:'31',finalTime2:'35'},
  {tableC:'68',secondR1:'0',secondR2:'0',finalR1:'0',finalR2:'0',finalTime1:'35',finalTime2:'36'},
  {...emptyContinentalMark(),tableC:'62',secondR1:'4',finalR1:'4'}
 ];
 const res=calculateContinental(marks,3);
 assert.equal(res.medalTie,true);
 assert.deepEqual(res.lines.map(r=>r.position),[1,1,null]);
 assert.equal(res.lines[2].total,5);
 assert.equal(res.lines[2].completed,1);
});
