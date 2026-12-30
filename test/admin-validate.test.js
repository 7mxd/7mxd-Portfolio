import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getCollection } from '../admin/schema.js';
import { buildFormModel } from '../admin/forms-model.js';
import { validateModel } from '../admin/validate.js';

const FULL_PROFILE = {
  name: 'A', nameArabic: 'ب', role: 'R',
  portrait: { src: 'p.jpg', alt: 'A portrait photograph', width: 10, height: 20 },
};

test('flags missing required fields', () => {
  const c = getCollection('profile');
  const errs = validateModel(c, buildFormModel(c, { name: '' }));
  assert.ok(errs.some(e => e.path === 'name'));
  assert.ok(!errs.some(e => ['nameArabic', 'role'].includes(e.path)), 'both can be taken off the page');
});

test('a half-filled portrait is refused, since the site cannot render one', () => {
  const c = getCollection('profile');
  const errs = validateModel(c, buildFormModel(c, { ...FULL_PROFILE, portrait: { src: 'p.jpg' } }));
  assert.ok(errs.some(e => e.path === 'portrait.alt'), 'an image with no alt text must not save');
  assert.ok(errs.some(e => e.path === 'portrait.width'), 'a missing width ships width="0" and shifts layout');
});

test('valid profile yields no errors', () => {
  const c = getCollection('profile');
  assert.deepEqual(validateModel(c, buildFormModel(c, FULL_PROFILE)), []);
});

test('required inside list items is checked', () => {
  const c = getCollection('projects');
  const errs = validateModel(c, buildFormModel(c, { items:[{ title:'' }] }));
  assert.ok(errs.some(e => e.path.includes('items[0].title')));
});

test('a required scalar missing from a list of scalars is reported with its index', () => {
  const collection = { kind: 'list', listKey: 'items', itemFields: [
    { name: 'tags', label: 'Tags', type: 'list',
      itemField: { name: 'tag', label: 'Tag', type: 'string', required: true } } ] };
  const errs = validateModel(collection, { items: [{ tags: ['ok', ''] }] });
  assert.equal(errs.length, 1);
  assert.equal(errs[0].path, 'items[0].tags[1]');
});

// --- Addresses ---------------------------------------------------------------
import { checkUrl } from '../admin/validate.js';

test('checkUrl refuses what the page would not draw as a link', () => {
  for (const bad of ['javascript:alert(1)', 'java\tscript:alert(1)', ' JaVaScRiPt:x', 'data:text/html,x',
    'vbscript:x', '//evil.com', '/\\evil.com', '\\\\evil.com', '\\/evil.com', '/\t/evil.com',
    'java\u200bscript:alert(1)', '\u0001javascript:x', 'jav\u00adascript:x', '\u2028javascript:x', '/\u200b/evil.com', 'file:///etc/passwd', 'blob:https://x.y/1']) {
    const result = checkUrl(bad);
    assert.equal(result.ok, false, JSON.stringify(bad));
    assert.ok(result.message.length > 5);
  }
});

test('checkUrl accepts web, email and phone addresses and pages of this site', () => {
  for (const good of ['https://x.y', 'http://x.y/a?b=c:d', 'mailto:a@b.c', 'tel:+971', '#work', 'assets/x.pdf',
    '/assets/x.pdf', './x', '../x', '?a=b', 'HTTPS://X.Y', ' https://x.y ']) {
    assert.deepEqual(checkUrl(good), { ok: true, message: '' }, good);
  }
});

test('an empty address is the author\'s "no link", not a bad one', () => {
  assert.equal(checkUrl('').ok, true);
  assert.equal(checkUrl(undefined).ok, true);
});

const problems = (name, data) => {
  const c = getCollection(name);
  return validateModel(c, buildFormModel(c, data));
};

test('an unsafe address anywhere in a file is an error', () => {
  const bad = 'javascript:alert(1)';
  assert.deepEqual(problems('profile', { ...FULL_PROFILE, links: [{ label: 'L', url: bad }] }).map((e) => e.path), ['links[0].url']);
  assert.deepEqual(problems('projects', { items: [{ id: 'p', title: 'T', links: { github: bad, apps: [{ label: 'A', links: [{ url: bad }] }] } }] })
    .map((e) => e.path), ['items[0].links.github', 'items[0].links.apps[0].links[0].url']);
  assert.deepEqual(problems('projects', { items: [{ id: 'p', title: 'T', blocks: [{ type: 'linked-artifact', label: 'L', url: bad }] }] })
    .map((e) => e.path), ['items[0].blocks[0].url']);
});

test('an empty name is an error', () => {
  assert.deepEqual(problems('profile', { ...FULL_PROFILE, name: '' }).map((e) => e.path), ['name']);
  assert.deepEqual(problems('profile', { ...FULL_PROFILE, name: '   ' }).map((e) => e.path), ['name']);
});

test('a description over 165 characters is a warning, not an error', () => {
  const at = (n) => problems('settings', { siteTitle: 'S', cv: { path: 'assets/cv.pdf' }, meta: { description: 'x'.repeat(n) } });
  assert.deepEqual(at(165), []);
  const [w, ...rest] = at(166);
  assert.equal(rest.length, 0);
  assert.equal(w.path, 'meta.description');
  assert.equal(w.level, 'warning');
  assert.match(w.message, /165/);
});

test('an image that is not there is fine; a half-filled one is not', () => {
  assert.deepEqual(problems('profile', FULL_PROFILE), []);
  assert.deepEqual(problems('profile', { ...FULL_PROFILE, photoBack: { hidden: true } }), []);
  assert.deepEqual(problems('profile', { ...FULL_PROFILE, photoBack: { src: 'b.png' } }).map((e) => e.path),
    ['photoBack.alt', 'photoBack.width', 'photoBack.height']);
});

const page = await import('../js/render.js');
test('an address is accepted here exactly when the page would link it', { skip: !page.safeUrl }, () => {
  for (const url of ['https://x.y', 'http://x.y/a b', 'mailto:a@b.c', 'tel:+971', '#work', 'assets/x.pdf', '/x', './x', '?a=b', 'a/b:c',
    'javascript:alert(1)', 'java\tscript:alert(1)', ' JaVaScRiPt:x', 'java\u200Bscript:x', '\u0001javascript:x', 'data:text/html,x', 'vbscript:x',
    '//evil.com', '/\t/evil.com', '\\\\evil.com', '/\\evil.com', 'https:\\\\evil.com', 'blob:x', 'file:///x', '\u202Ehttps://x.y']) {
    assert.equal(checkUrl(url).ok, page.safeUrl(url) !== null, JSON.stringify(url));
  }
});
