import assert from 'node:assert/strict';
import { test } from 'node:test';
import { liveJumpOffEntries, liveSecondStageRows, parseJumpOffMark } from '../src/utils/liveJumpOffEntry.ts';

const mark = { obstacle_faults: 0, time_seconds: 51, phase2_faults: null, phase2_seconds: null };

test('only explicitly marked numbered and manual entries appear, in combined order', () => {
  const source = {
    versionId: 'v',
    entries: [{ position: 1, rider: 'Unmarked', horse: 'A' }, { position: 2, rider: 'Marked', horse: 'B' }, { position: 3, rider: 'Awaiting', horse: 'C' }],
    marks: [{ position: 1, ...mark }, { position: 2, ...mark }],
    manual: [{ id: 'manual', rider: 'Manual', horse: 'D', position: null, entry_label: '2 bis', ...mark }],
    roundQualifiers: ['p:old:1', 'p:v:2', 'p:v:3', 'm:manual'],
    tracking: null,
    manualTracking: { no_shows: ['manual'] },
  };
  const order = ['p:1', 'm:manual', 'p:2', 'p:3', 'm:missing'];
  const rows = liveJumpOffEntries(source, order);
  assert.deepEqual(rows.map(({key,label,completedFirst,absent}) => [key,label,completedFirst,absent]), [
    ['m:manual','2 bis',true,true], ['p:2','2',true,false], ['p:3','3',false,false],
  ]);
  assert.deepEqual(liveJumpOffEntries({...source,roundQualifiers:[]},order),[]);
});

test('second-stage marks require an integer fault count and a complete time', () => {
  assert.deepEqual(parseJumpOffMark(' 4 ','31,25'), {faults: 4, seconds: 31.25});
  assert.deepEqual(parseJumpOffMark('0','0'), {faults: 0, seconds: 0});
  assert.equal(parseJumpOffMark('4',''),null);
  assert.equal(parseJumpOffMark('0.5','31.25'),null);
  assert.equal(parseJumpOffMark('1000','31.25'),null);
  assert.equal(parseJumpOffMark('0','31.255'),null);
});

test('second round search keeps the full order number and accepts the original label', () => {
  const rows = [
    { key: 'p:18', label: '18', rider: 'José Pérez', horse: 'Chispa', completedFirst: true, absent: false, mark },
    { key: 'm:a', label: '7 bis', rider: 'Ana Montes', horse: 'Juana del Sol', completedFirst: true, absent: false, mark },
  ];
  const found = (query: string, dr = true) => liveSecondStageRows(rows, query, dr)
    .filter(item => item.matches).map(({row,roundNumber}) => [row.key,roundNumber]);
  assert.deepEqual(found('perez'), [['p:18',1]]);
  assert.deepEqual(found('del sol'), [['m:a',2]]);
  assert.deepEqual(found('#2'), [['m:a',2]]);
  assert.deepEqual(found('7 bi'), [['m:a',2]]);
  assert.deepEqual(found('18',false), [['p:18',undefined]]);
  assert.deepEqual(found('2',false), []);
  assert.deepEqual(found('no existe'), []);
  assert.equal(liveSecondStageRows([...rows].reverse(), 'Ana', true)[0].roundNumber, 1);
});
