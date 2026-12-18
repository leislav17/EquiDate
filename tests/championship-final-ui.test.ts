import assert from 'node:assert/strict';
import {test} from 'node:test';
import {podiumReady,togglePodiumPlace} from '../src/utils/championshipFinal.ts';

test('podium controls can move a pair, replacing the previous pick without duplicates',()=>{
  const draft={champion:'p:1',runner_up:'p:2',third:'m:uno'} as const;
  assert.ok(podiumReady(draft));
  assert.deepEqual(togglePodiumPlace(draft,'runner_up','p:1',true),{runner_up:'p:1',third:'m:uno'});
  assert.deepEqual(togglePodiumPlace(draft,'third','p:9',false),draft);
  assert.equal(podiumReady(togglePodiumPlace(draft,'third','m:uno',false)),false);
  assert.equal(podiumReady({champion:'p:1',runner_up:'p:1',third:'p:3'}),false);
});
