import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { COLLECTIONS } from '../admin/schema.js';
import { createStore } from '../admin/store.js';
import { datesText } from '../admin/shown-dates.js';
import { describe } from '../admin/describe.js';
import { addTo, edit } from '../admin/edits.js';

// "Dates as shown" follows the start and end until he writes it himself.

const real = () => Object.fromEntries(COLLECTIONS.map((c) => [c.name, JSON.parse(readFileSync(new URL(`../${c.file}`, import.meta.url), 'utf8'))]));
const AT = { job: 'experience.items[0].roles[0]', education: 'education.items[0]', project: 'projects.items[0]' };
function open(kind, dates) {
  const files = real();
  const record = { job: files.experience.items[0].roles[0], education: files.education.items[0], project: files.projects.items[0] }[kind];
  for (const key of ['startDate', 'endDate', 'displayDate']) delete record[key];
  Object.assign(record, dates);
  const store = createStore(files);
  return { store, set: (key, value, options) => store.set(`${AT[kind]}.${key}`, value, options), shown: () => store.get(`${AT[kind]}.displayDate`) };
}
const job = { startDate: '2026-04', endDate: 'Present', displayDate: 'Apr 2026 — present' };

test('the shown dates follow the end, the start and "Still going"', () => {
  const { set, shown } = open('job', job);
  set('endDate', '2026-12');
  assert.equal(shown(), 'Apr 2026 — Dec 2026');
  set('startDate', '2025-01');
  assert.equal(shown(), 'Jan 2025 — Dec 2026');
  set('endDate', 'Present');
  assert.equal(shown(), 'Jan 2025 — present');
});

test('one undo takes back the date and its words', () => {
  const { store, set, shown } = open('job', job);
  set('endDate', '2026-12');
  store.undo();
  assert.deepEqual([store.get(`${AT.job}.endDate`), shown()], ['Present', 'Apr 2026 — present']);
  store.redo();
  assert.equal(shown(), 'Apr 2026 — Dec 2026');
});

test('his own words stay, and so does a text he emptied', () => {
  for (const words of ['Spring 2026', '2026, part time', undefined]) {
    const { set, shown } = open('job', { ...job, displayDate: words });
    set('endDate', '2026-12');
    assert.equal(shown(), words);
  }
  const { set, shown } = open('job', job);
  set('displayDate', 'Since spring');
  set('startDate', '2026-03');
  assert.equal(shown(), 'Since spring');
});

test('years alone stay years alone', () => {
  const { set, shown } = open('education', { startDate: '2018-08', endDate: '2023-05', displayDate: '2018 — 2023' });
  set('endDate', '2024-06');
  assert.equal(shown(), '2018 — 2024');
});

test('a project follows its start and keeps the end he wrote', () => {
  const { set, shown } = open('project', { startDate: '2024-09', displayDate: 'Sep 2024 — Sep 2026' });
  set('startDate', '2024-10');
  assert.equal(shown(), 'Oct 2024 — Sep 2026');
  const other = open('project', { startDate: '2023-05', displayDate: 'Sep 2022 — May 2023' });
  other.set('startDate', '2023-06');
  assert.equal(other.shown(), 'Sep 2022 — May 2023');
});

test('a date typed letter by letter is read when it is whole', () => {
  const { store, set, shown } = open('job', job);
  for (const text of ['', '2', '20', '202', '2026', '2026-', '2026-1', '2026-12']) set('endDate', text, { step: 'end' });
  assert.equal(shown(), 'Apr 2026 — Dec 2026');
  store.undo();
  assert.equal(shown(), 'Apr 2026 — present');
});

test('moving or adding an entry rewrites no dates', () => {
  const { store } = open('job', job);
  const before = store.data.projects.items.map((p) => p.displayDate).sort();
  store.move('projects.items', 0, 1);
  assert.deepEqual(store.data.projects.items.map((p) => p.displayDate).sort(), before);
});

test('a new entry shows its dates from the start', () => {
  const store = createStore(real());
  const at = addTo(store, { list: 'experience.items[0].roles', make: 'role' }, { index: 0, now: new Date(2026, 11, 5) });
  assert.equal(store.get(`${at}.displayDate`), 'Dec 2026 — present');
  edit(store, `${at}.startDate`, '2026-10');
  assert.equal(store.get(`${at}.displayDate`), 'Oct 2026 — present');
});

test('the panel says which it is and offers the way back', () => {
  const field = (dates) => describe(`${AT.job}.displayDate`, open('job', dates).store.data).fields[0];
  assert.match(field(job).hint, /^Follows/);
  assert.equal(field(job).usual, undefined);
  const stale = field({ ...job, endDate: '2026-12' });
  assert.match(stale.hint, /^Your own words/);
  assert.equal(stale.usual, 'Apr 2026 — Dec 2026');
});

test('every form of the text', () => {
  assert.equal(datesText('job', { startDate: '2026-04' }), 'Apr 2026 — present');
  assert.equal(datesText('job', { startDate: '2015', endDate: '2018' }), '2015 — 2018');
  assert.equal(datesText('education', { startDate: '2026-04', endDate: '2026-04' }), 'Apr 2026');
  assert.equal(datesText('education', { endDate: '2023-05' }), 'May 2023');
  assert.equal(datesText('job', {}), '');
});
