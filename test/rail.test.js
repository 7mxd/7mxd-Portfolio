// test/rail.test.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { currentSection } from '../js/rail.js';

// "By the numbers" sits between Path and Work and is not a menu item, so it is
// not in this list, and scrolling through it must still read as Path.
const sections = [
  { id: 'about', top: 900 }, { id: 'path', top: 1400 },
  { id: 'work', top: 5200 }, { id: 'skills', top: 8000 }, { id: 'contact', top: 8900 },
];

test('nothing is current while the hero is still on the reading line', () => {
  assert.equal(currentSection(sections, 300), null);
});

test('the last section whose top has passed the line is current', () => {
  assert.equal(currentSection(sections, 900), 'about');
  assert.equal(currentSection(sections, 1399), 'about');
  assert.equal(currentSection(sections, 4900), 'path');
  assert.equal(currentSection(sections, 8500), 'skills');
});

test('at the end of the page the last section wins, however short it is', () => {
  assert.equal(currentSection(sections, 8700, true), 'contact');
});

test('a page with no menu items has no current section', () => {
  assert.equal(currentSection([], 500, true), null);
});
