import assert from 'node:assert/strict';
import {test} from 'node:test';
import {previewObsFaults} from '../src/utils/obsEntryFaultPreview.ts';

test('OBS partial marks are hidden at the start, including in round two',()=>{
  assert.equal(previewObsFaults(null,null,65,0),null);
  assert.equal(previewObsFaults(null,null,65,4),null);
  assert.equal(previewObsFaults(0,null,65,4),null);
});
test('OBS adds time penalties and carry-over without exposing time',()=>{
  assert.equal(previewObsFaults(4,null,65,0),4);
  assert.equal(previewObsFaults(8,null,65,0),8);
  assert.equal(previewObsFaults(8,67,65,0),10);
  assert.equal(previewObsFaults(4,null,65,4),8);
  assert.equal(previewObsFaults(0,66.01,65,4),6);
});
