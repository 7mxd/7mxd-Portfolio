// test/rail.test.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { currentSection, readingProgress } from '../js/rail.js';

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

test('the line fills steadily through a section, not in one step at its end', () => {
  assert.equal(readingProgress(sections, 300), 0);
  assert.equal(readingProgress(sections, 1400), 0.25);
  assert.equal(readingProgress(sections, 3300), 0.375);   // halfway through Path
  assert.equal(readingProgress(sections, 5200), 0.5);
});

test('the line is full at the last section and at the end of the page', () => {
  assert.equal(readingProgress(sections, 8900), 1);
  assert.equal(readingProgress(sections, 8700, true), 1);
});

test('two sections that share a top do not divide by zero', () => {
  const tied = [{ id: 'a', top: 0 }, { id: 'b', top: 500 }, { id: 'c', top: 500 }];
  assert.equal(readingProgress(tied, 500), 1);
  assert.equal(readingProgress([], 500), 0);
});
