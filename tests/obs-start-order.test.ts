import assert from 'node:assert/strict';
import {test} from 'node:test';
import {obsClassId} from '../src/utils/obsLive.ts';
import {OBS_START_PATH,obsStartPage,obsStartRows,obsStartHeading} from '../src/utils/obsStartOrder.ts';

test('the separate OBS path accepts a class ID without colliding with results', () => {
  const id='de96a7ca-0f26-4648-a4c5-81732f13b6ca';
  assert.equal(obsClassId(OBS_START_PATH+id,OBS_START_PATH),id);
  assert.equal(obsClassId(OBS_START_PATH+id),null);
});
test('the OBS start order preserves printed positions and a partial final group', () => {
  const entries=Array.from({length:31},(_,i)=>({position:31-i,rider:'Jinete '+(31-i),horse:'Caballo',category:'3MY'}));
  const rows=obsStartRows(entries);
  assert.equal(rows[0].position,1);
  assert.equal(rows[0].category,'Tercera Mayor');
  assert.deepEqual([0,1,2,3].map(i=>obsStartPage(rows,i).length),[10,10,10,1]);
  assert.equal(obsStartPage(rows,3)[0].position,31);
  assert.deepEqual(obsStartRows(null),[]);
});

test('the order overlay shows only the test number and name in its subtitle', () => {
  assert.equal(obsStartHeading({number:' 12 ',name:' 1,30 m · Un desempate '}),'Prueba 12 · 1,30 m · Un desempate');
  assert.equal(obsStartHeading({name:'Gran Premio'}),'Prueba · Gran Premio');
  assert.equal(obsStartHeading(null),'');
});
