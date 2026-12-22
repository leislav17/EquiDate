import { test } from 'node:test';
import assert from 'node:assert/strict';
import { competitionPage } from '../src/utils/competitionPagination.ts';

test('a filtered competition list displays no more than five contests per page', () => {
  const rows = Array.from({ length: 51 }, (_, i) => i + 1);
  assert.deepEqual(competitionPage(rows, 1), { page: 1, pageCount: 11, items: [1,2,3,4,5] });
  assert.deepEqual(competitionPage(rows, 2).items, [6,7,8,9,10]);
  assert.deepEqual(competitionPage(rows, 10).items, [46,47,48,49,50]);
  assert.deepEqual(competitionPage(rows, 11).items, [51]);
});

test('empty filters, exactly five, shrinking lists and invalid page numbers remain safe', () => {
  assert.deepEqual(competitionPage([], 10), { page: 1, pageCount: 1, items: [] });
  assert.deepEqual(competitionPage([1,2,3,4,5], 1), { page: 1, pageCount: 1, items: [1,2,3,4,5] });
  assert.equal(competitionPage([1,2,3,4,5,6], 10).page, 2);
  assert.equal(competitionPage([1,2,3,4,5,6], 0).page, 1);
  assert.equal(competitionPage([1,2,3,4,5,6], Number.NaN).page, 1);
});

import { competitionPageNumbers } from '../src/utils/competitionPagination.ts';
test('numbered navigation preserves the current page and ends on desktop and mobile', () => {
  assert.deepEqual(competitionPageNumbers(5, 20, 9), [1,2,3,4,5,6,7,'…',20]);
  assert.deepEqual(competitionPageNumbers(10, 20, 9), [1,'…',8,9,10,11,12,'…',20]);
  assert.deepEqual(competitionPageNumbers(10, 20, 5), [1,'…',10,'…',20]);
  assert.deepEqual(competitionPageNumbers(2, 3, 5), [1,2,3]);
  for (const max of [5,9] as const) {
    for (let count = 1; count <= 60; count++) {
      for (let page = 1; page <= count; page++) {
        const controls = competitionPageNumbers(page, count, max);
        assert.ok(controls.includes(page));
        assert.equal(controls[0], 1);
        assert.equal(controls.at(-1), count);
        assert.ok(controls.length <= max);
        const numbers = controls.filter((x): x is number => typeof x === 'number');
        assert.deepEqual(numbers, [...new Set(numbers)].sort((a,b)=>a-b));
      }
    }
  }
});
