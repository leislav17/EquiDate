import assert from 'node:assert/strict';
import { test } from 'node:test';
import { obsClassId, obsDisplay, type ObsData } from '../src/utils/obsLive.ts';

const date = (n: number) => `2026-12-04T10:00:0${n}Z`;
const data: ObsData = {
  entry: { number: '12', name: '1,45 m · 1D' },
  versionId: 'version', qualifiers: [], limits: { '1': {sharedAllowed: 77} },
  currentPosition: 2, currentManualId: null, noShows: [], manualNoShows: [],
  entries: [{position: 1, rider: 'Ada', horse: 'Brío', category: 'Primera'}, {position: 2, rider: 'Elena', horse: 'Eco', category: 'Primera'}],
  manual: [{id: 'manual-1', rider: 'Manu', horse: 'Estrella', category: 'Primera', obstacle_faults: 0, time_seconds: 79.21, phase2_faults: null, phase2_seconds: null, updated_at: null}],
  marks: [{position: 1, obstacle_faults: 0, time_seconds: 77.21, phase2_faults: 4, phase2_seconds: 33, updated_at: date(3)}],
};

test('OBS links accept one UUID and no extra segments', () => {
  const id = 'f6c60411-38a6-40b6-8d03-8f97ca0a31cf';
  assert.equal(obsClassId('/obs/prueba/' + id + '/'), id);
  assert.equal(obsClassId('/obs/prueba/' + id + '/otro'), null);
  assert.equal(obsClassId('/otra/prueba/' + id), null);
});

test('uses save time, applies time faults and only shows eligible second rounds', () => {
  const before = obsDisplay(data);
  assert.equal(before.current?.rider, 'Elena');
  assert.equal(before.result?.rider, 'Ada');
  assert.deepEqual(before.result?.marks, [{label: 'Recorrido', faults: 1, seconds: 77.21}]);
  const qualified = obsDisplay({...data, qualifiers: ['p:version:1']});
  assert.deepEqual(qualified.result?.marks[1], {label: 'Desempate', faults: 4, seconds: 33});
  const later = obsDisplay({...data, manual: [{...data.manual[0], updated_at: date(4)}]});
  assert.equal(later.result?.rider, 'Manu');
});

test('does not expose uncategorized or absent entries and gives manual tracking precedence', () => {
  assert.equal(obsDisplay({...data, currentManualId: 'manual-1'}).current?.rider, 'Manu');
  assert.equal(obsDisplay({...data, currentManualId: 'manual-1', manualNoShows: ['manual-1']}).current, null);
  assert.equal(obsDisplay({...data, noShows: [1, 2]}).result, null);
  const entries = data.entries.map(row => ({...row, category: ''}));
  assert.equal(obsDisplay({...data, entries}).current, null);
  assert.equal(obsDisplay({...data, entries}).result, null);
});
