import assert from 'node:assert/strict';
import { test } from 'node:test';
import { publicLiveRiderName } from '../src/utils/publicLiveNames.ts';

test('hides an unmistakable bis order prefix without changing the rider name',()=>{
  assert.equal(publicLiveRiderName('(29 bis) Ana Demo'),'Ana Demo');
  assert.equal(publicLiveRiderName('2BIS - Ana Demo'),'Ana Demo');
  assert.equal(publicLiveRiderName('2 bis Ana Demo'),'Ana Demo');
  assert.equal(publicLiveRiderName('Ana Biscarra'),'Ana Biscarra');
  assert.equal(publicLiveRiderName('2 Biscarra'),'2 Biscarra');
  assert.equal(publicLiveRiderName('(2 bis)'),' (2 bis)'.trim());
});
