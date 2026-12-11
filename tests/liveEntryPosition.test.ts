import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseLiveEntryLabel,liveInsertionIndex,liveEntryMatches} from '../src/utils/liveEntryPosition.ts';

test('validates entry labels and finds their live position', () => {
  assert.equal(parseLiveEntryLabel('a'), 'A');
  for (const value of ['3 bis','3BIS','3  BiS',' 3bis ']) assert.equal(parseLiveEntryLabel(value), '3 bis');
  assert.equal(parseLiveEntryLabel(''), null);
  for (const invalid of ['AA', '3x', '0', '-1', '3 2']) assert.throws(() => parseLiveEntryLabel(invalid));
  const labels = ['A', 'C', '1', '2', '3', '4'];
  assert.equal(liveInsertionIndex(labels, 3, 'B'), 1);
  assert.equal(liveInsertionIndex(labels, 3, '3 bis'), 5);
  assert.equal(liveInsertionIndex(labels, 3, null), 4);
  assert.equal(liveInsertionIndex(labels, null, null), labels.length);
});

test('search matches normalized rider, horse and exact entry label', () => {
  assert(liveEntryMatches('alvarez','Catalina Álvarez','Salto Alto','12'));
  assert(liveEntryMatches('ALTO','Catalina Álvarez','Salto Alto','12'));
  assert(liveEntryMatches(' #12BIS','Catalina Álvarez','Salto Alto','12 bis'));
  assert(!liveEntryMatches('1','Catalina Álvarez','Salto Alto','12'));
});
