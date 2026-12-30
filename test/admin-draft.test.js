import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDrafts, createHeldClient } from '../admin/draft.js';
import { pickAndUpload } from '../admin/media.js';
import { resolvePaths, attachPhoto } from '../admin/photos.js';
import { fakeIndexedDB } from './fixtures/fake-indexeddb.js';

const draft = (name = 'A') => ({ base: { profile: { name: 'live' } }, data: { profile: { name } },
  shas: { 'data/profile.json': 's1' }, uploads: { 'assets/a.png': { base64: 'AA==', sha: null } } });

test('a draft and its uploads are there when the page is opened again', async () => {
  const indexedDB = fakeIndexedDB();
  assert.equal(await openDrafts({ indexedDB }).load(), null);
  const saved = await openDrafts({ indexedDB, now: () => 5 }).save(Object.freeze(draft()));
  assert.equal(saved.savedAt, 5);
  assert.deepEqual(await openDrafts({ indexedDB }).load(), { ...draft(), rev: saved.rev, savedAt: 5 });
  assert.equal(await openDrafts({ indexedDB, key: 'other' }).load(), null);
});

test('a second tab never writes over the first one\'s draft, and is handed it', async () => {
  const indexedDB = fakeIndexedDB();
  const [one, two] = [openDrafts({ indexedDB }), openDrafts({ indexedDB })];
  await one.load();
  await two.load();
  await one.save(draft('one'));
  await one.save(draft('one more'));
  await assert.rejects(two.save(draft('two')), (e) => e.stale === true && e.draft.data.profile.name === 'one more');
  assert.equal((await openDrafts({ indexedDB }).load()).data.profile.name, 'one more');
  await two.load();
  await two.save(draft('two'));
  await assert.rejects(one.save(draft('one')), (e) => e.stale);
  await one.save(draft('one wins'), { force: true });
  assert.equal((await two.load()).data.profile.name, 'one wins');
});

test('a draft published in one tab does not come back from another', async () => {
  const indexedDB = fakeIndexedDB();
  const one = openDrafts({ indexedDB });
  await one.save(draft());
  const two = openDrafts({ indexedDB });
  await two.load();
  await one.clear();
  assert.equal(await openDrafts({ indexedDB }).load(), null);
  await one.save(draft('next'));
  await assert.rejects(two.save(draft('old')), (e) => e.stale);
  await assert.rejects(two.clear(), (e) => e.stale);
  await two.clear({ force: true });
  assert.equal(await two.load(), null);
});

test('saves made without waiting land in order', async () => {
  const drafts = openDrafts({ indexedDB: fakeIndexedDB() });
  await Promise.all([drafts.save(draft('1')), drafts.save(draft('2')), drafts.save(draft('3'))]);
  assert.equal((await drafts.load()).data.profile.name, '3');
});

test('a browser that cannot store says so, and saving works once it can', async () => {
  await assert.rejects(openDrafts({ indexedDB: undefined }).load(), (e) => e.unavailable === true);
  await assert.rejects(openDrafts({ indexedDB: { open() { throw new Error('SecurityError'); } } }).save(draft()), (e) => e.unavailable);
  const indexedDB = fakeIndexedDB();
  const drafts = openDrafts({ indexedDB });
  indexedDB.fail = 'open';
  await assert.rejects(drafts.save(draft()), (e) => e.unavailable);
  indexedDB.fail = null;
  await drafts.save(draft('kept'));
  indexedDB.fail = 'write';
  await assert.rejects(drafts.save(draft('lost')), (e) => e.unavailable && !e.stale);
  indexedDB.fail = null;
  assert.equal((await drafts.load()).data.profile.name, 'kept');
  await drafts.save(draft('after'));
});

// --- Held uploads --------------------------------------------------------------

const repo = (files) => ({ getFile: async (path) => ({ content: null, sha: files[path] ?? null }),
  putBinary() { throw new Error('reached GitHub'); }, putFile() { throw new Error('reached GitHub'); } });

function withBrowser(fn) {
  const names = ['FileReader', 'createImageBitmap', 'OffscreenCanvas'];
  const old = names.map((n) => globalThis[n]);
  globalThis.FileReader = class { readAsDataURL(f) { this.result = `data:${f.type};base64,${f.base64}`; setTimeout(() => this.onload(), 0); } };
  globalThis.createImageBitmap = async () => ({ width: 3200, height: 2400 });
  globalThis.OffscreenCanvas = class { getContext() { return { drawImage() {} }; } async convertToBlob() { return { arrayBuffer: async () => Uint8Array.from([1, 2, 3]).buffer }; } };
  return fn().finally(() => names.forEach((n, i) => { if (old[i] === undefined) delete globalThis[n]; else globalThis[n] = old[i]; }));
}

test('a held upload is kept here, and seen by whoever asks for the file', async () => {
  const uploads = {};
  const client = createHeldClient(repo({ 'cv.pdf': 'live' }), uploads);
  assert.equal((await client.getFile('cv.pdf')).sha, 'live');
  await client.putBinary('cv.pdf', 'AA\n==', 'live', 'm');
  assert.deepEqual(uploads, { 'cv.pdf': { base64: 'AA==', sha: 'live' } });
  const { sha } = await client.getFile('cv.pdf');
  assert.ok(sha && sha !== 'live');
  await client.putBinary('cv.pdf', 'AQ==', sha, 'm');
  assert.deepEqual(uploads['cv.pdf'], { base64: 'AQ==', sha: 'live' }, 'still compared with the live version');
  await client.putBinary('new.png', 'AA==', null, 'm');
  await client.putBinary('new.png', 'AQ==', (await client.getFile('new.png')).sha, 'm');
  assert.equal(uploads['new.png'].sha, null);
  assert.throws(() => client.putFile(), /./);
});

test('a photograph avoids a name taken on the site or by another held one', () => withBrowser(async () => {
  const uploads = {};
  const client = createHeldClient(repo({ 'assets/photos/derived/img-1600.jpg': 'x' }), uploads);
  const file = { name: 'IMG.jpg', type: 'image/jpeg' };
  const [first, second] = [{}, {}];
  await attachPhoto(file, first, null, client);
  await attachPhoto(file, second, null, client);
  assert.equal(first.src, 'assets/photos/derived/img-2-1600.jpg');
  assert.equal(second.src, 'assets/photos/derived/img-3-1600.jpg');
  assert.equal(first.width, 1600);
  assert.equal(Object.keys(uploads).length, 4);
  assert.equal(uploads[first.srcSmall].base64, 'AQID');
  assert.equal((await resolvePaths(file, client)).slug, 'img-4', 'a replacement gets a name of its own too');
}));

test('an icon goes to its own folder, small, and never over another', () => withBrowser(async () => {
  const uploads = {};
  const client = createHeldClient(repo({ 'assets/icons/app.png': 'x' }), uploads);
  const icon = (over) => ({ name: 'App.png', type: 'image/png', size: 1000, base64: 'AA==', ...over });
  assert.equal(await pickAndUpload(client, icon(), 'icon'), 'assets/icons/app-2.png');
  assert.equal(await pickAndUpload(client, icon(), 'icon'), 'assets/icons/app-3.png');
  for (const [name, type] of [['a.svg', 'image/svg+xml'], ['a.webp', 'image/webp'], ['a.jpg', 'image/jpeg']]) {
    assert.equal(await pickAndUpload(client, icon({ name, type }), 'icon'), `assets/icons/${name}`);
  }
  assert.equal(uploads['assets/icons/app-2.png'].sha, null);
  await assert.rejects(pickAndUpload(client, icon({ size: 200 * 1024 + 1 }), 'icon'), /200/);
  await assert.rejects(pickAndUpload(client, icon({ type: 'image/gif' }), 'icon'));
  await assert.rejects(pickAndUpload(client, icon({ type: 'application/pdf' }), 'icon'));
}));
