import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyRefreshPull, createPublicRefresh, watchPublicPullToRefresh } from '../src/utils/publicRefresh.ts';

test('refreshes once for overlapping gestures and allows another after settling', async () => {
  let calls = 0, notifications = 0;
  let available = false;
  const refresh = createPublicRefresh(async () => { calls++; }, () => available, () => notifications++);
  assert.equal(refresh(), undefined);
  available = true;
  const first = refresh();
  assert.ok(first);
  assert.equal(refresh(), first);
  await first;
  assert.equal(calls, 1);
  assert.equal(notifications, 1);
  await refresh();
  assert.equal(calls, 2);
  assert.equal(notifications, 2);
});

test('only a deliberate downward pull clears the refresh distance', () => {
  assert.equal(classifyRefreshPull(3, 8), 'undecided');
  assert.equal(classifyRefreshPull(7, -90), 'cancel');
  assert.equal(classifyRefreshPull(90, 75), 'cancel');
  assert.equal(classifyRefreshPull(5, 71), 'pulling');
  assert.equal(classifyRefreshPull(15, 72), 'ready');
});

test('gesture respects standalone mode, nested scroll position, touch cancellation and cleanup', () => {
  class Target extends EventTarget {
    scrollTop = 0;
    parentElement: Target | null = null;
    closest() { return null; }
    override dispatchEvent(event: Event) {
      Object.defineProperty(event, 'target', { value: this });
      return super.dispatchEvent(event);
    }
  }
  const desc = Object.getOwnPropertyDescriptor(globalThis, 'Element');
  Object.defineProperty(globalThis, 'Element', { value: Target, configurable: true });
  try {
    const page = Object.assign(new Target(), { scrollingElement: { scrollTop: 0 } });
    let standalone = true, calls = 0;
    const browser = { navigator: {}, scrollY: 0, matchMedia: () => ({ matches: standalone }) };
    const cleanup = watchPublicPullToRefresh(page as unknown as Document, browser as unknown as Window, () => { calls++; }, () => true);
    const dispatch = (type: string, y: number, count = 1) => {
      const t = { identifier: 1, clientX: 50, clientY: y };
      return page.dispatchEvent(Object.assign(new Event(type, { cancelable: true }), {
        touches: type === 'touchend' ? [] : Array(count).fill(t), changedTouches: [t],
      }));
    };
    const pull = (distance: number) => {
      dispatch('touchstart', 80);
      const allowDefault = dispatch('touchmove', 80 + distance);
      dispatch('touchend', 80 + distance);
      return allowDefault;
    };
    assert.equal(pull(85), false);
    assert.equal(calls, 1);
    pull(45);
    assert.equal(calls, 1);
    page.parentElement = Object.assign(new Target(), { scrollTop: 24 });
    assert.equal(pull(85), true);
    page.parentElement = null;
    standalone = false;
    assert.equal(pull(85), true);
    standalone = true;
    dispatch('touchstart', 80);
    dispatch('touchmove', 155, 2);
    dispatch('touchend', 155);
    dispatch('touchstart', 80);
    dispatch('touchmove', 155);
    dispatch('touchcancel', 155);
    dispatch('touchend', 155);
    cleanup();
    assert.equal(pull(85), true);
    assert.equal(calls, 1);
  } finally {
    if (desc) Object.defineProperty(globalThis, 'Element', desc);
    else Reflect.deleteProperty(globalThis, 'Element');
  }
});
