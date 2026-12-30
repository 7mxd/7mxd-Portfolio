import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createClient, contentsUrl } from '../admin/github.js';
import { toBase64 } from '../admin/lib.js';
import { fakeGitHub } from './fixtures/fake-github.js';

const start = () => {
  const gh = fakeGitHub({ 'a.json': 'a', 'b.json': 'b', 'keep.txt': 'k' });
  return { gh, client: createClient({ token: 't', fetchFn: gh.fetch }), shas: gh.shas() };
};
const writes = (gh) => gh.calls.filter((c) => !c.step.startsWith('GET'));

test('paths are encoded, slashes kept', () => {
  assert.ok(contentsUrl('assets/a b#1?ü.png').endsWith('/contents/assets/a%20b%231%3F%C3%BC.png'));
});

test('several files go in one commit on top of main', async () => {
  const { gh, client, shas } = start();
  const from = gh.head().sha;
  const out = await client.commitFiles({ message: 'two', files: [
    { path: 'a.json', text: 'A é', sha: shas['a.json'] },
    { path: 'assets/new b.png', base64: 'AP8Q\n', sha: null }] });
  assert.equal(gh.count(), 2);
  assert.equal(gh.head().message, 'two');
  assert.deepEqual(gh.head().parents, [from]);
  assert.equal(out.commit, gh.head().sha);
  assert.equal(gh.text('a.json'), 'A é');
  assert.deepEqual([...gh.bytes('assets/new b.png')], [0, 255, 16]);
  assert.equal(gh.text('keep.txt'), 'k');
  assert.deepEqual(out.shas, { 'a.json': gh.shas()['a.json'], 'assets/new b.png': gh.shas()['assets/new b.png'] });
  const patch = gh.calls.find((c) => c.step.startsWith('PATCH'));
  assert.equal(patch.body.force, false);
  assert.ok(gh.calls.filter((c) => c.step.startsWith('GET')).every((c) => c.cache === 'no-store'));
});

test('a file changed since the draft began is a conflict, even with the branch where it was', async () => {
  const { gh, client, shas } = start();
  gh.push('a.json', 'theirs');
  await assert.rejects(client.commitFiles({ message: 'm', files: [
    { path: 'a.json', text: 'mine', sha: shas['a.json'] }, { path: 'b.json', text: 'mine', sha: shas['b.json'] }] }),
  (e) => e.conflict === true && e.paths.join() === 'a.json');
  assert.equal(writes(gh).length, 0);
  assert.equal(gh.text('b.json'), 'b');
});

test('a new file where one already is, and a file that has gone, are conflicts', async () => {
  const { gh, client } = start();
  const rejects = (file) => assert.rejects(client.commitFiles({ message: 'm', files: [file] }), (e) => e.conflict && e.paths[0] === file.path);
  await rejects({ path: 'a.json', text: 'x', sha: null });
  await rejects({ path: 'gone.json', text: 'x', sha: gh.shas()['a.json'] });
});

test('main moving with none of our files changed is tried again on top of it', async () => {
  const { gh, client, shas } = start();
  let once = true;
  gh.before['PATCH git/refs/heads/main'] = () => { if (once) { once = false; gh.push('keep.txt', 'k2'); } };
  await client.commitFiles({ message: 'm', files: [{ path: 'a.json', text: 'A', sha: shas['a.json'] }] });
  assert.equal(gh.text('a.json'), 'A');
  assert.equal(gh.text('keep.txt'), 'k2');
  assert.equal(gh.count(), 3);
  assert.equal(gh.calls.filter((c) => c.step === 'POST git/blobs').length, 1, 'the file is sent once');
});

test('main moving with our file changed is a conflict, not an overwrite', async () => {
  const { gh, client, shas } = start();
  gh.before['PATCH git/refs/heads/main'] = () => gh.push('a.json', 'theirs');
  await assert.rejects(client.commitFiles({ message: 'm', files: [{ path: 'a.json', text: 'A', sha: shas['a.json'] }] }),
    (e) => e.conflict && e.paths[0] === 'a.json');
  assert.equal(gh.text('a.json'), 'theirs');
});

test('it stops after three tries', async () => {
  const { gh, client, shas } = start();
  let n = 0;
  gh.before['PATCH git/refs/heads/main'] = () => gh.push('keep.txt', `k${n += 1}`);
  await assert.rejects(client.commitFiles({ message: 'm', files: [{ path: 'a.json', text: 'A', sha: shas['a.json'] }] }), /again/);
  assert.equal(n, 3);
});

test('a refusal that is not about a moved branch shows what GitHub said', async () => {
  const { gh, client, shas } = start();
  gh.refuse = 'Changes must be made through a pull request.';
  await assert.rejects(client.commitFiles({ message: 'm', files: [{ path: 'a.json', text: 'A', sha: shas['a.json'] }] }), /pull request/);
  assert.equal(gh.calls.filter((c) => c.step.startsWith('PATCH')).length, 1);
});

test('publishing again after an answer was lost finds the work done', async () => {
  const { gh, client, shas } = start();
  const files = [{ path: 'a.json', text: 'A', sha: shas['a.json'] }];
  await client.commitFiles({ message: 'm', files });
  const again = await client.commitFiles({ message: 'm', files });
  assert.equal(gh.count(), 2);
  assert.equal(again.shas['a.json'], gh.shas()['a.json']);
});

test('a tree too big to list is checked file by file', async () => {
  const { gh, client, shas } = start();
  gh.truncated = true;
  await client.commitFiles({ message: 'm', files: [{ path: 'b.json', text: 'B', sha: shas['b.json'] }, { path: 'n.json', text: 'N', sha: null }] });
  assert.equal(gh.text('b.json'), 'B');
  await assert.rejects(client.commitFiles({ message: 'm', files: [{ path: 'b.json', text: 'C', sha: shas['b.json'] }] }), (e) => e.conflict);
});

test('an expired sign-in and a missing permission are told apart', async () => {
  const { gh, client, shas } = start();
  const files = [{ path: 'a.json', text: 'A', sha: shas['a.json'] }];
  gh.status = 401;
  await assert.rejects(client.commitFiles({ message: 'm', files }), (e) => e.unauthorized && /sign in again/i.test(e.message));
  await assert.rejects(client.getFile('a.json'), (e) => e.unauthorized);
  await assert.rejects(client.putFile('a.json', 'x', null, 'm'), (e) => e.unauthorized);
  gh.status = 403;
  await assert.rejects(client.commitFiles({ message: 'm', files }), (e) => e.forbidden);
});

test('no files is no commit', async () => {
  const { gh, client } = start();
  assert.deepEqual(await client.commitFiles({ message: 'm', files: [] }), { commit: null, shas: {} });
  assert.equal(gh.calls.length, 0);
});
