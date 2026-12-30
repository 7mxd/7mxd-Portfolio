import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { COLLECTIONS } from '../admin/schema.js';
import { createStore } from '../admin/store.js';
import { createClient } from '../admin/github.js';
import { openDrafts } from '../admin/draft.js';
import { planPublish, publish } from '../admin/publish.js';
import { fakeGitHub } from './fixtures/fake-github.js';
import { fakeIndexedDB } from './fixtures/fake-indexeddb.js';

const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');
const PATHS = [...COLLECTIONS.map((c) => c.file), 'index.html', 'manifest.json'];

function start() {
  const gh = fakeGitHub(Object.fromEntries(PATHS.map((p) => [p, read(p)])));
  const store = createStore(Object.fromEntries(COLLECTIONS.map((c) => [c.name, JSON.parse(read(c.file))])));
  const uploads = {};
  const shas = gh.shas();
  const client = createClient({ token: 't', fetchFn: gh.fetch });
  const plan = () => planPublish({ store, uploads, shas, indexHtml: read('index.html'), manifest: read('manifest.json') });
  return { gh, store, uploads, shas, client, plan };
}
const paths = (plan) => plan.files.map((f) => f.path).sort();

test('nothing changed is no files and no call at all', async () => {
  const { gh, store, client, plan } = start();
  assert.deepEqual(plan().files, []);
  store.set('profile.location', 'X');
  store.set('profile.location', store.base.profile.location);
  store.set('projects.items[0].hidden', false);
  assert.deepEqual(plan().files, [], 'a file whose contents come out the same is not written');
  assert.deepEqual(await publish(plan(), { commitFiles() { throw new Error('called'); } }), { commit: null, shas: {} });
  await publish(plan(), client);
  assert.equal(gh.calls.length, 0);
});

test('one edit is one file, written as a save writes it', async () => {
  const { gh, store, client, plan } = start();
  store.set('profile.nowBuilding.linkLabel', 'Get it on the App Store');
  const p = plan();
  assert.deepEqual(paths(p), ['data/profile.json']);
  assert.deepEqual(p.problems, []);
  assert.match(p.message, /^admin: Banner link label: "See it on GitHub" → "Get it on the App Store"/);
  await publish(p, client);
  assert.equal(gh.text('data/profile.json'), `${JSON.stringify(JSON.parse(gh.text('data/profile.json')), null, 2)}\n`);
  const before = read('data/profile.json').split('\n');
  assert.deepEqual(gh.text('data/profile.json').split('\n').filter((l) => !before.includes(l)).map((l) => l.trim().replace(/,$/, '')),
    ['"linkLabel": "Get it on the App Store"']);
});

test('a link, an upload and a changed title are one commit of three files', async () => {
  const { gh, store, uploads, client, plan } = start();
  const cv = Object.keys(store.data.settings.cv).find((k) => /\.pdf$/.test(store.data.settings.cv[k]));
  uploads['assets/new-cv.pdf'] = { base64: 'JVBERg==', sha: null };
  store.set(`settings.cv.${cv}`, 'assets/new-cv.pdf');
  store.set('settings.siteTitle', 'New title');
  const p = plan();
  assert.deepEqual(paths(p), ['assets/new-cv.pdf', 'data/settings.json', 'index.html']);
  const out = await publish(p, client);
  assert.equal(gh.count(), 2);
  assert.equal(gh.bytes('assets/new-cv.pdf').toString(), '%PDF');
  assert.match(gh.text('index.html'), /<title>New title<\/title>/);
  assert.equal(out.commit, gh.head().sha);
  assert.deepEqual(Object.keys(out.shas).sort(), paths(p));
  store.rebase(p.data, { prefer: 'mine' });
  assert.deepEqual(store.changes(), []);
});

test('a new tagline takes the search description with it, everywhere it is repeated', () => {
  const { store, plan } = start();
  store.set('profile.tagline', 'I build things.');
  const p = plan();
  assert.deepEqual(paths(p), ['data/profile.json', 'data/settings.json', 'index.html', 'manifest.json']);
  const description = `${store.data.profile.role}. I build things.`;
  assert.equal(JSON.parse(p.files.find((f) => f.path === 'manifest.json').text).description, description);
  assert.match(p.message, /^admin: Tagline: edited\n\nTagline: "[^\n]*$/, 'one change in words');
});

test('an upload nothing uses any more is left behind', () => {
  const { store, uploads, plan } = start();
  uploads['assets/icons/x.svg'] = { base64: 'AA==', sha: null };
  store.set('profile.nowBuilding.icon', 'assets/icons/x.svg');
  assert.deepEqual(paths(plan()), ['assets/icons/x.svg', 'data/profile.json']);
  store.undo();
  store.set('profile.location', 'X');
  assert.deepEqual(paths(plan()), ['data/profile.json']);
});

test('a replaced file at the same address is published even with no data change', () => {
  const { store, uploads, plan } = start();
  const src = store.data.profile.portrait.src;
  uploads[src] = { base64: 'AA==', sha: 'live' };
  const p = plan();
  assert.deepEqual(p.files, [{ path: src, base64: 'AA==', sha: 'live' }]);
  assert.ok(p.message.includes(src.split('/').pop()));
});

test('problems name the element and stop the publish; advice does not', async () => {
  const { store, client, plan } = start();
  store.set('projects.items[1].title', ' ');
  const p = plan();
  assert.deepEqual(p.problems.map((x) => x.address), ['projects.items[1].title']);
  await assert.rejects(publish(p, client), (e) => e.problems.length === 1);
  store.undo();
  store.set('settings.meta.description', 'x'.repeat(200));
  assert.deepEqual(plan().problems, []);
  assert.deepEqual(plan().warnings.map((x) => x.address), ['settings.meta.description']);
});

test('a page that cannot be brought up to date stops the publish', () => {
  const { store, shas } = start();
  store.set('settings.siteTitle', 'New');
  const p = planPublish({ store, uploads: {}, shas, indexHtml: '<html></html>', manifest: '{}' });
  assert.equal(p.problems[0].address, 'settings.siteTitle');
  assert.match(planPublish({ store, uploads: {}, shas }).problems[0].message, /index\.html/);
});

test('a file changed on the live site is named, and the draft is untouched', async () => {
  const { gh, store, client, plan } = start();
  store.set('profile.location', 'Mine');
  gh.push('data/profile.json', '{"location":"Theirs"}');
  await assert.rejects(publish(plan(), client), (e) => e.conflict && e.paths.join() === 'data/profile.json');
  assert.equal(store.get('profile.location'), 'Mine');
  assert.equal(gh.text('data/profile.json'), '{"location":"Theirs"}');
});

test('an expired sign-in loses nothing', async () => {
  const { gh, store, shas, client, plan } = start();
  const indexedDB = fakeIndexedDB();
  store.set('profile.location', 'Mine');
  await openDrafts({ indexedDB }).save({ base: store.base, data: store.data, shas, uploads: {} });
  gh.status = 401;
  await assert.rejects(publish(plan(), client), (e) => e.unauthorized && /sign in again/i.test(e.message));
  const back = await openDrafts({ indexedDB }).load();
  const again = createStore(back.base, { data: back.data });
  assert.deepEqual(again.changes().map((c) => c.address), ['profile.location']);
  gh.status = null;
  await publish(planPublish({ store: again, uploads: back.uploads, shas: back.shas }), client);
  assert.equal(JSON.parse(gh.text('data/profile.json')).location, 'Mine');
});

test('several changes are one summary line and a list', () => {
  const { store, plan } = start();
  store.set('profile.location', 'X');
  store.remove('projects.items[0]');
  const [first, blank, ...rest] = plan().message.split('\n');
  assert.equal(first, 'admin: update Header and Selected work');
  assert.equal(blank, '');
  assert.equal(rest.length, 2);
  assert.ok(rest.every((l) => l.startsWith('- ')));
});
