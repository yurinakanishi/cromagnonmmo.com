import test from 'node:test';
import assert from 'node:assert/strict';
import { ScreenWakeLock, WAKE_LOCK_RETRY_MS } from '../dist/src/motion-wake-lock.js';

/** A Wake Lock API double: what was asked, and the sentinels it gave. */
function fakeLock({ refuse = false } = {}) {
  const lock = {
    requests: 0,
    sentinels: [],
    refuse,
    async request(type) {
      assert.equal(type, 'screen');
      lock.requests++;
      if (lock.refuse) throw new DOMException('battery saver', 'NotAllowedError');
      const listeners = [];
      const sentinel = {
        released: false,
        async release() {
          if (sentinel.released) return;
          sentinel.released = true;
          for (const listener of listeners) listener();
        },
        addEventListener(name, listener) {
          if (name === 'release') listeners.push(listener);
        },
      };
      lock.sentinels.push(sentinel);
      return sentinel;
    },
  };
  return lock;
}
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

test('the screen stays on while the camera runs and is let go when it stops', async () => {
  const lock = fakeLock();
  const awake = new ScreenWakeLock(lock, () => false);
  awake.set(false);
  assert.equal(lock.requests, 0);
  awake.set(true);
  // Every render asks again; one request is in flight, then one lock is held.
  awake.set(true);
  await settle();
  awake.set(true);
  assert.equal(lock.requests, 1);
  assert.equal(awake.held, true);
  awake.set(false);
  assert.equal(lock.sentinels[0].released, true);
  assert.equal(awake.held, false);
});

test('a lock the browser dropped while the page was hidden is asked for again on return', async () => {
  const lock = fakeLock();
  let hidden = false;
  const awake = new ScreenWakeLock(lock, () => hidden);
  awake.set(true);
  await settle();
  hidden = true;
  await lock.sentinels[0].release();
  assert.equal(awake.held, false);
  awake.set(true);
  assert.equal(lock.requests, 1, 'nothing is asked while hidden');
  hidden = false;
  awake.set(true);
  await settle();
  assert.equal(lock.requests, 2);
  assert.equal(awake.held, true);
});

test('a refusal is asked again only after a while, or on the next start', async () => {
  const lock = fakeLock({ refuse: true });
  let now = 0;
  const awake = new ScreenWakeLock(
    lock,
    () => false,
    () => now,
  );
  awake.set(true);
  await settle();
  for (let i = 0; i < 20; i++) awake.set(true);
  assert.equal(lock.requests, 1, 'no loop of refused requests');
  now += WAKE_LOCK_RETRY_MS;
  awake.set(true);
  await settle();
  assert.equal(lock.requests, 2);
  awake.set(false);
  awake.set(true);
  assert.equal(lock.requests, 3, 'a new start asks at once');
});

test('a lock granted after the camera stopped is let go at once', async () => {
  const lock = fakeLock();
  const awake = new ScreenWakeLock(lock, () => false);
  awake.set(true);
  awake.set(false);
  await settle();
  assert.equal(lock.sentinels[0].released, true);
  assert.equal(awake.held, false);
});

test('without the Wake Lock API nothing is asked', () => {
  const awake = new ScreenWakeLock(undefined, () => false);
  awake.set(true);
  assert.equal(awake.held, false);
});
