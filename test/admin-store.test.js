import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { COLLECTIONS } from '../admin/schema.js';
import { createStore } from '../admin/store.js';
import { parseAddress, formatAddress } from '../admin/address.js';
import { derivedDescription } from '../admin/changes.js';

const real = () => Object.fromEntries(COLLECTIONS.map((c) => [c.name,
  JSON.parse(readFileSync(new URL(`../${c.file}`, import.meta.url), 'utf8'))]));
const small = () => ({
  profile: { name: 'A', location: 'A', role: 'R', tagline: 'T.', tools: ['x', 'y', 'z'] },
  summary: { content: 'one\n\ntwo\n \nthree' },
  milestones: { items: [{ id: 'm', link: null }] },
  settings: { meta: { description: 'R. T.' } },
});

test('an address goes to its parts and back', () => {
  for (const a of ['profile', 'profile.nowBuilding.linkLabel', 'experience.items[0].roles[1].bullets[2]', 'summary.content#1']) {
    const { collection, path, part } = parseAddress(a);
    assert.equal(formatAddress(collection, path, part), a);
  }
  for (const bad of ['', '.a', 'a..b', 'a[x]', 'a[-1]', 'a#', 'profile.__proto__.x', 'constructor.a']) {
    assert.throws(() => parseAddress(bad), /Not an address/, bad);
  }
});

test('get reads any value, and missing is undefined', () => {
  const s = createStore(real());
  assert.equal(s.get('experience.items[0].roles[0].title'), real().experience.items[0].roles[0].title);
  assert.equal(s.get('profile.nope.deeper[3]'), undefined);
  assert.equal(s.get('profile.toString'), undefined);
});

test('set makes missing parents, and undefined takes the value out', () => {
  const s = createStore(small());
  s.set('settings.topBar.name', 'Ahmed');
  assert.deepEqual(s.get('settings.topBar'), { name: 'Ahmed' });
  s.set('milestones.items[0].link.url', 'https://x.y');
  assert.deepEqual(s.get('milestones.items[0].link'), { url: 'https://x.y' });
  s.set('settings.topBar.name', undefined);
  assert.equal(s.get('settings.topBar.name'), undefined);
  assert.throws(() => s.set('profile.tools[9]', 'far'), RangeError);
  assert.throws(() => s.set('nope.a', 1), /nope/);
});

test('the store keeps its own copy of what it is given', () => {
  const files = small();
  const s = createStore(files);
  files.profile.name = 'changed outside';
  const pill = { label: 'P' };
  s.insert('profile.fields', 0, pill);
  pill.label = 'changed outside';
  assert.equal(s.get('profile.name'), 'A');
  assert.equal(s.get('profile.fields[0].label'), 'P');
  assert.throws(() => { s.data.profile.name = 'direct'; }, TypeError);
});

test('undo and redo every kind of edit, and say where to look', () => {
  const edits = [
    [(s) => s.set('profile.name', 'B'), 'profile.name', 'profile.name'],
    [(s) => s.insert('profile.tools', 1, 'new'), 'profile.tools', 'profile.tools[1]'],
    [(s) => s.remove('profile.tools[1]'), 'profile.tools[1]', 'profile.tools'],
    [(s) => s.move('profile.tools', 0, 2), 'profile.tools[0]', 'profile.tools[2]'],
    [(s) => s.replace('profile', { name: 'C' }), 'profile', 'profile'],
    [(s) => s.batch('Two', () => { s.set('profile.name', 'D'); s.remove('profile.tools[0]'); }), 'profile.name', 'profile.name'],
  ];
  for (const [edit, undone, redone] of edits) {
    const s = createStore(small());
    edit(s);
    const after = s.data;
    assert.notDeepEqual(after, small());
    assert.equal(s.canUndo, true);
    assert.equal(s.undo(), undone);
    assert.deepEqual(s.data, small());
    assert.equal(s.canUndo, false);
    assert.equal(s.redo(), redone);
    assert.deepEqual(s.data, after);
    assert.equal(s.canRedo, false);
  }
  const s = createStore(small());
  assert.equal(s.undo(), null);
  assert.equal(s.redo(), null);
});

test('typing in one field is one step until it ends', () => {
  const s = createStore(small());
  for (const v of ['B', 'Be', 'Bee']) s.set('profile.name', v, { step: 'k' });
  s.endStep();
  s.set('profile.name', 'Bees', { step: 'k' });
  s.undo();
  assert.equal(s.get('profile.name'), 'Bee');
  s.undo();
  assert.equal(s.get('profile.name'), 'A');
  s.redo();
  s.set('profile.name', 'Bee!', { step: 'k' });
  s.undo();
  assert.equal(s.get('profile.name'), 'Bee', 'an undo or redo ends the step too');
});

test('an edit that changes nothing leaves no step', () => {
  const s = createStore(small());
  s.set('profile.name', 'A');
  s.move('profile.tools', 1, 1);
  s.set('profile.nope', undefined);
  assert.equal(s.canUndo, false);
  s.set('profile.name', 'AB', { step: 'k' });
  s.set('profile.name', 'A', { step: 'k' });
  s.endStep();
  assert.equal(s.canUndo, false);
});

test('the 101st step drops the first', () => {
  const s = createStore(small());
  for (let i = 1; i <= 101; i++) s.set('profile.name', `n${i}`);
  let steps = 0;
  while (s.canUndo) { s.undo(); steps++; }
  assert.equal(steps, 100);
  assert.equal(s.get('profile.name'), 'n1');
});

test('a new edit clears what could be redone', () => {
  const s = createStore(small());
  s.set('profile.name', 'B');
  s.undo();
  s.set('profile.name', 'C');
  assert.equal(s.canRedo, false);
});

test('a batch that fails leaves nothing behind', () => {
  const s = createStore(small());
  assert.throws(() => s.batch('Bad', () => { s.set('profile.name', 'B'); throw new Error('stop'); }), /stop/);
  assert.deepEqual(s.data, small());
  assert.equal(s.canUndo, false);
  s.set('profile.name', 'after');
  assert.equal(s.canUndo, true);
});

test('subscribers hear one event per edit, with what it touched', () => {
  const s = createStore(small());
  const heard = [];
  const stop = s.subscribe((e) => heard.push([e.type, e.address, e.collections.join()]));
  s.set('profile.name', 'B');
  s.batch('Two', () => { s.set('profile.name', 'C'); s.set('summary.content', 'x'); });
  s.undo();
  stop();
  s.redo();
  assert.deepEqual(heard, [['set', 'profile.name', 'profile'], ['batch', 'profile.name', 'profile,summary'], ['undo', 'profile.name', 'profile,summary']]);
});

test('paragraphs of one string can be read, edited, added, removed and moved', () => {
  const fresh = () => createStore(small());
  const text = (s) => s.get('summary.content');
  let s = fresh();
  assert.equal(s.get('summary.content#1'), 'two');
  assert.equal(s.get('summary.content#3'), undefined);
  s.set('summary.content#1', 'TWO');
  assert.equal(text(s), 'one\n\nTWO\n \nthree', 'the rest is left exactly as it was');
  s = fresh(); s.set('summary.content#3', 'four'); assert.equal(text(s), 'one\n\ntwo\n \nthree\n\nfour');
  assert.throws(() => s.set('summary.content#9', 'x'), RangeError);
  s = fresh(); assert.equal(s.insert('summary.content', 0, 'zero'), 'summary.content#0'); assert.equal(text(s), 'zero\n\none\n\ntwo\n \nthree');
  s = fresh(); s.remove('summary.content#0'); assert.equal(text(s), 'two\n \nthree');
  assert.equal(s.undo(), 'summary.content#0');
  s = fresh(); s.remove('summary.content#2'); assert.equal(text(s), 'one\n\ntwo');
  s = fresh(); s.move('summary.content', 2, 0); assert.equal(text(s), 'three\n\none\n \ntwo');
  assert.equal(s.undo(), 'summary.content#2');
  s = createStore({ ...small(), summary: {} }); s.insert('summary.content', 0, 'first'); assert.equal(text(s), 'first');
});

test('clearing a paragraph and typing again does not eat the next one', () => {
  const s = createStore(small());
  s.set('summary.content#1', 'tw', { step: 'k' });
  s.set('summary.content#1', '', { step: 'k' });
  s.set('summary.content#1', 'new', { step: 'k' });
  assert.equal(s.get('summary.content'), 'one\n\nnew\n \nthree');
  s.undo();
  assert.equal(s.get('summary.content'), small().summary.content);
});

test('the search description follows the role and tagline until it is written by hand', () => {
  const s = createStore(small());
  s.set('profile.tagline', 'New.', { step: 'k' });
  assert.equal(s.get('settings.meta.description'), 'R. New.');
  s.undo();
  assert.equal(s.get('settings.meta.description'), 'R. T.');
  s.set('settings.meta.description', 'Mine');
  assert.equal(s.get('settings.meta.descriptionOwn'), true);
  s.set('profile.role', 'Q');
  assert.equal(s.get('settings.meta.description'), 'Mine');
  s.set('settings.meta.descriptionOwn', undefined);
  assert.equal(s.get('settings.meta.description'), 'Q. T.');
  s.set('settings.meta.description', 'Mine');
  s.set('settings.meta.description', derivedDescription(s.data.profile));
  assert.equal(s.get('settings.meta.descriptionOwn'), undefined);
});

test('taking back one change leaves the others, and can itself be undone', () => {
  const s = createStore(real());
  s.set('profile.location', 'Elsewhere');
  s.set('profile.tagline', 'New.');
  const change = s.changes().find((c) => c.address === 'profile.tagline');
  s.revert(change);
  assert.deepEqual(s.changes().map((c) => c.address), ['profile.location']);
  assert.deepEqual(s.data.settings, real().settings);
  s.undo();
  assert.equal(s.changes().length, 2);
});

test('a draft starts from its own data, with its changes still listed', () => {
  const data = real();
  data.profile.location = 'Elsewhere';
  const s = createStore(real(), { data });
  assert.equal(s.canUndo, false);
  assert.deepEqual(s.changes().map((c) => c.address), ['profile.location']);
});

test('a new live version is taken where the draft did not touch it', () => {
  const s = createStore(small());
  s.set('profile.location', 'Mine');
  s.set('summary.content', 'typed');
  s.set('summary.content', small().summary.content);
  const live = { ...small(), summary: { content: 'live' } };
  assert.deepEqual(s.rebase(live), { updated: ['summary'], conflicts: [] });
  assert.equal(s.get('summary.content'), 'live');
  assert.equal(s.get('profile.location'), 'Mine');
  assert.deepEqual(s.changes().map((c) => c.address), ['profile.location']);
  while (s.canUndo) s.undo();
  assert.equal(s.get('summary.content'), 'live', 'undo never brings back a file that was replaced');
  assert.equal(s.get('profile.location'), 'A');
});

test('a file both sides changed is named, and nothing is replaced until told', () => {
  const live = { ...small(), profile: { ...small().profile, location: 'Live' } };
  const start = () => { const s = createStore(small()); s.set('profile.location', 'Mine'); return s; };
  let s = start();
  assert.deepEqual(s.rebase(live), { updated: [], conflicts: ['profile'] });
  assert.equal(s.get('profile.location'), 'Mine');
  assert.equal(s.base.profile.location, 'A');
  s.rebase(live, { prefer: 'mine' });
  assert.equal(s.get('profile.location'), 'Mine');
  assert.equal(s.changes()[0].before, 'Live');
  s = start();
  s.rebase(live, { prefer: { profile: 'live' } });
  assert.equal(s.get('profile.location'), 'Live');
  assert.deepEqual(s.changes(), []);
});

test('settings changed only by a following description are not a conflict', () => {
  const s = createStore(small());
  s.set('profile.tagline', 'New.');
  const live = { ...small(), settings: { siteTitle: 'Live', meta: { description: 'R. T.' } } };
  assert.deepEqual(s.rebase(live).conflicts, []);
  assert.deepEqual(s.get('settings'), { siteTitle: 'Live', meta: { description: 'R. New.' } });
});

test('after a publish, what was published is the new start', () => {
  const s = createStore(small());
  s.set('profile.location', 'B');
  const published = structuredClone(s.data);
  s.set('summary.content', 'typed while publishing');
  s.rebase(published, { prefer: 'mine' });
  assert.deepEqual(s.changes().map((c) => c.address), ['summary.content']);
  s.undo();
  s.undo();
  assert.equal(s.changes()[0].after, 'A', 'a published edit can still be undone, as a new change');
});
