// test/banner.test.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isLifted } from '../js/banner.js';

test('the banner lifts once the page moves and returns only at the top', () => {
  assert.equal(isLifted(0, false), false);
  assert.equal(isLifted(20, false), false);
  assert.equal(isLifted(25, false), true);
  assert.equal(isLifted(20, true), true);
  assert.equal(isLifted(8, true), false);
});
