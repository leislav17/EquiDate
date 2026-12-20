import test from 'node:test';
import assert from 'node:assert/strict';
import { liveSponsorIdentity, parseBinomialSponsors } from '../src/utils/binomialSponsors.ts';

const ad = { id: 'ad', name: 'AD Jumping Squad', image_url: 'https://equidate.com.ar/ad.png' };
const haras = { id: 'haras', name: 'Haras Solaguayre', image_url: 'https://equidate.com.ar/haras.png' };
const unsafe = { id: 'bad', name: 'No publicar', image_url: 'javascript:alert(1)' };

test('uses position and live identity independently; dedupes overlapping logos on a binomial', () => {
  const data = {
    versions: { start: 'startA', live: null, results: 'resultB' },
    start: { 1: [ad, ad, haras, unsafe], 7: [haras] },
    live: { 'p:1': [ad, haras], 'm:entry1': [haras] },
    results: { 1: [haras] },
  };
  assert.deepEqual(parseBinomialSponsors(data, 'start', 'startA').get('1'), [ad, haras]);
  assert.deepEqual(parseBinomialSponsors(data, 'live', null).get('m:entry1'), [haras]);
  assert.deepEqual(parseBinomialSponsors(data, 'results', 'resultB').get('1'), [haras]);
  assert.equal(parseBinomialSponsors(data, 'start', 'startA').get('m:entry1'), undefined);
  assert.equal(parseBinomialSponsors(data, 'start', 'wrong-version').size, 0);
  assert.equal(parseBinomialSponsors(null, 'results').size, 0);
});

test('live sponsor refresh ignores ranking and score changes but detects edits/additions', () => {
  const first = { key: 'p:1', rider: 'Matías', horse: 'Cabernet', mark: 0 };
  const second = { key: 'm:1', rider: 'Otro', horse: 'Otro caballo', mark: 4 };
  assert.equal(
    liveSponsorIdentity([first, second]),
    liveSponsorIdentity([second, { ...first, ...{ mark: 4 } }]),
  );
  assert.notEqual(liveSponsorIdentity([first]), liveSponsorIdentity([first, second]));
  assert.notEqual(liveSponsorIdentity([first]), liveSponsorIdentity([{ ...first, horse: 'Cerneja' }]));
});
