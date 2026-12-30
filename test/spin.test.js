// test/spin.test.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nearestSide, showsBack, swipeTurn } from '../js/spin.js';

test('a coin let go settles on the side it is closest to', () => {
  assert.equal(nearestSide(20), 0);
  assert.equal(nearestSide(89), 0);
  assert.equal(nearestSide(91), 180);
  assert.equal(nearestSide(-100), -180);
  assert.equal(nearestSide(350), 360);
});

test('a flick carries it on to the next side, in the direction of the flick', () => {
  assert.equal(nearestSide(40, 0.6), 180);
  assert.equal(nearestSide(-40, -0.6), -180);
  assert.equal(nearestSide(40, 0.05), 0);
});

test('a violent flick still moves on by one side at most', () => {
  assert.equal(nearestSide(10, 50), 180);
  assert.equal(nearestSide(0, -50), -180);
});

test('no negative zero, which would reach aria and the transform', () => {
  assert.ok(Object.is(nearestSide(-20), 0));
});

test('the back shows on odd half turns only, either way round', () => {
  assert.deepEqual([0, 180, 360, -180, -360, 540].map(showsBack), [false, true, false, true, false, true]);
});

test('a swipe turns the coin the way the finger goes, and back again', () => {
  assert.equal(swipeTurn(0, -60), 60);    // finger right: the page would scroll left
  assert.equal(swipeTurn(60, 40), 20);
});

test('the momentum after a swipe stops at the next side', () => {
  assert.equal(swipeTurn(170, -400), 180);
  assert.equal(swipeTurn(-170, 400), -180);
});
