import test from 'node:test';
import assert from 'node:assert/strict';
import { createPublicRefresh, watchPublicAppReturn } from '../src/utils/publicRefresh.ts';

test('coalesces refreshes, limits automatic requests, lets the button override the cooldown', async () => {
  let calls = 0, notifications = 0, now = 100;
  let available = false;
  const refresh = createPublicRefresh(async () => { calls += 1; }, () => available, () => notifications++, () => now);
  assert.equal(refresh(true), undefined);
  available = true;
  const first = refresh();
  assert.ok(first);
  assert.equal(refresh(), first);
  await first;
  assert.equal(calls, 1);
  assert.equal(refresh(), undefined);
  await refresh(true);
  assert.equal(calls, 2);
  assert.equal(notifications, 2);
  now += 20_000;
  await refresh();
  assert.equal(calls, 3);
  assert.equal(notifications, 3);
});

test('checks on foreground and restored app views, not on first launch or normal browser tab changes', () => {
  const page = Object.assign(new EventTarget(), { hidden: false });
  const browser = new EventTarget();
  let standalone = true, refreshes = 0;
  const clean = watchPublicAppReturn(page, browser, () => { refreshes++; }, () => standalone);
  const show = (persisted: boolean) => browser.dispatchEvent(Object.assign(new Event('pageshow'), { persisted }));
  const visibility = (hidden: boolean) => {
    page.hidden = hidden;
    page.dispatchEvent(new Event('visibilitychange'));
  };
  show(false);
  visibility(false);
  visibility(true);
  show(true);
  assert.equal(refreshes, 0);
  visibility(false);
  assert.equal(refreshes, 1);
  show(true);
  assert.equal(refreshes, 2);
  standalone = false;
  visibility(true);
  visibility(false);
  assert.equal(refreshes, 2);
  clean();
  standalone = true;
  visibility(true);
  visibility(false);
  show(true);
  assert.equal(refreshes, 2);
});
