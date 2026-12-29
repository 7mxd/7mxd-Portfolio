// test/banner.test.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isDismissed, dismiss, isLifted } from '../js/banner.js';

const fakeStorage = () => {
  const map = new Map();
  return { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => map.set(k, String(v)) };
};
const blocked = {
  getItem() { throw new Error('SecurityError'); },
  setItem() { throw new Error('SecurityError'); },
};

test('a closed banner stays closed for that project and opens for the next', () => {
  const storage = fakeStorage();
  assert.equal(isDismissed(storage, 'mote'), false);
  dismiss(storage, 'mote');
  assert.equal(isDismissed(storage, 'mote'), true);
  assert.equal(isDismissed(storage, 'next-thing'), false);
});

test('blocked storage shows the banner and does not throw', () => {
  assert.equal(isDismissed(blocked, 'mote'), false);
  assert.doesNotThrow(() => dismiss(blocked, 'mote'));
});

test('the banner lifts once the page moves and returns only at the top', () => {
  assert.equal(isLifted(0, false), false);
  assert.equal(isLifted(20, false), false);
  assert.equal(isLifted(25, false), true);
  assert.equal(isLifted(20, true), true);
  assert.equal(isLifted(8, true), false);
});
