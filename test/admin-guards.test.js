import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createDocument } from './fixtures/mini-dom.js';
import { normalizeSiteImages, validateSiteData } from '../js/data.js';
import { buildTimeline } from '../js/timeline.js';
import { renderAll } from '../js/render.js';
import { COLLECTIONS, getCollection } from '../admin/schema.js';
import { buildFormModel } from '../admin/forms-model.js';
import { validateModel } from '../admin/validate.js';
import { createStore } from '../admin/store.js';
import { planPublish, replacedFiles } from '../admin/publish.js';
import { pickAndUpload } from '../admin/media.js';
import { edit, remove, insert, moveBy, forPage, keepPlace } from '../admin/edits.js';
import { iconButton } from '../admin/ui.js';

// What must not happen: a publish that takes the site down, an edit that lands
// on the wrong item, and a file that is lost without a word.

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const REGISTRY = JSON.parse(read('data/blocks-registry.json'));
const files = () => Object.fromEntries(COLLECTIONS.map((c) => [c.name, JSON.parse(read(c.file))]));
const open = (options, change) => { const f = files(); change?.(f); return createStore(f, options); };
const plan = (store, more) => planPublish({ store, indexHtml: read('index.html'), manifest: read('manifest.json'), ...more });
const written = (p, path) => { const f = p.files.find((x) => x.path === path); return f && JSON.parse(f.text); };
const draw = (data) => {
  const doc = createDocument(read('index.html'));
  const seen = [];
  const mark = (address) => { seen.push(address); return ` data-edit="${address}"`; };
  mark.el = (el, address) => { seen.push(address); el.setAttribute('data-edit', address); };
  const site = normalizeSiteImages(structuredClone(forPage({ ...data, registry: REGISTRY })));
  renderAll(doc, site, buildTimeline(site), { mark });
  return { doc, seen, site };
};

// --- A publish the site can load -------------------------------------------------

test('a menu with nothing left in it is saved as an empty menu, which the site loads', () => {
  const s = open();
  while (s.get('settings.nav').length) remove(s, 'settings.nav[0]');
  const p = plan(s);
  assert.deepEqual(p.problems, []);
  const settings = written(p, 'data/settings.json');
  assert.deepEqual(settings.nav, []);
  assert.deepEqual(validateSiteData({ ...files(), registry: REGISTRY, settings }).errors, []);
});

test('a CV with no file holds Publish', () => {
  const s = open();
  s.set('settings.cv.path', '');
  assert.ok(plan(s).problems.some((x) => x.address.startsWith('settings')));
});

test('a skill group with no skills left still draws', () => {
  const s = open();
  const list = s.data.skills.categories ? 'skills.categories' : 'skills.items';
  while (s.get(`${list}[0].items`)?.length) remove(s, `${list}[0].items[0]`);
  const skills = written(plan(s), 'data/skills.json');
  const site = normalizeSiteImages({ ...files(), registry: REGISTRY, skills });
  assert.doesNotThrow(() => renderAll(createDocument(read('index.html')), site, buildTimeline(site)));
});

test('a file that could not be read is neither edited nor published', () => {
  const blank = open({ locked: ['projects', 'profile'] }, (f) => { f.projects = { items: [] }; f.profile = {}; });
  const events = [];
  blank.subscribe((event) => events.push(event));
  const before = blank.data;
  blank.set('projects.items', [{ id: 'x', title: 'X' }]);
  assert.equal(blank.data, before);
  assert.equal(events.at(-1).type, 'refused');
  assert.deepEqual(events.at(-1).collections, ['projects']);
  blank.set('settings.cv.label', 'My CV');
  assert.equal(blank.get('settings.cv.label'), 'My CV', 'the other files stay open');
  assert.equal(blank.get('settings.meta.description'), before.settings.meta.description, 'not written from a blank profile');

  const s = open();
  s.set('projects.items[0].title', 'Changed');
  const p = plan(s, { errors: { projects: '500' } });
  assert.ok(!p.files.some((f) => f.path === 'data/projects.json'));
  assert.ok(p.problems.some((x) => x.address === 'projects'));
});

// --- Uploads ---------------------------------------------------------------------

test('a PDF keeps its name and counts as a change, a picture gets a name of its own', async () => {
  const old = globalThis.FileReader;
  globalThis.FileReader = class { readAsDataURL(f) { this.result = `data:${f.type};base64,AA==`; setTimeout(() => this.onload(), 0); } };
  try {
    const store = open({}, (f) => { f.settings.cv.path = 'assets/cv.pdf'; });
    const uploads = {};
    const client = {
      getFile: async (path) => ({ sha: ['assets/cv.pdf', 'assets/logo.png'].includes(path) ? 'live' : null }),
      putBinary: async (path, base64, sha) => { uploads[path] = { base64, sha }; },
    };
    const pdf = { name: 'cv.pdf', type: 'application/pdf', size: 10 };
    assert.equal(await pickAndUpload(client, pdf, '.pdf'), 'assets/cv.pdf');
    assert.equal(uploads['assets/cv.pdf'].sha, 'live');
    assert.deepEqual(store.changes(), []);
    assert.deepEqual(replacedFiles({ store, uploads }), ['assets/cv.pdf']);
    assert.deepEqual(plan(store, { uploads }).files.map((f) => f.path), ['assets/cv.pdf']);

    const failing = { ...client, getFile: async () => { throw new Error('502'); }, putBinary: () => assert.fail('held without its version') };
    await assert.rejects(pickAndUpload(failing, pdf, '.pdf'), /502/);
  } finally { if (old === undefined) delete globalThis.FileReader; else globalThis.FileReader = old; }
});

test('a file on its way keeps to its item, or is known to have lost it', () => {
  const photos = 'projects.items[0].images';
  const start = () => open({}, (f) => {
    f.projects.items[0].images = ['a', 'b', 'c'].map((n) => ({ src: `assets/${n}.png`, alt: n, width: 1, height: 1 }));
  });
  const kept = (change) => { const s = start(); const place = keepPlace(s, `${photos}[1].src`); change(s); place.stop(); return place.kept(); };
  assert.equal(kept(() => {}), true);
  assert.equal(kept((s) => edit(s, `${photos}[1].alt`, 'Another')), true, 'edited where it is');
  assert.equal(kept((s) => edit(s, `${photos}[0].alt`, 'Another')), true, 'another one edited');
  assert.equal(kept((s) => edit(s, 'profile.role', 'Another')), true);
  assert.equal(kept((s) => remove(s, `${photos}[0]`)), false);
  assert.equal(kept((s) => remove(s, `${photos}[1]`)), false);
  assert.equal(kept((s) => moveBy(s, `${photos}[1]`, 1)), false);
  assert.equal(kept((s) => remove(s, 'projects.items[0]')), false, 'the item around it is gone');
  assert.equal(kept((s) => { remove(s, `${photos}[0]`); s.undo(); }), false, 'said again, never guessed');
});

// --- What is on the page -----------------------------------------------------------

test('text in a list button is text', () => {
  const doc = { createElement: (tag) => ({ tag, kids: [], append(...kids) { this.kids.push(...kids); }, setAttribute() {}, addEventListener() {} }) };
  const label = '<img src=x onerror=alert(1)>';
  const button = iconButton(doc, 'next', label);
  assert.ok(!button.innerHTML.includes('<img'));
  const word = button.kids.at(-1);
  assert.equal(word.textContent, label);
  assert.equal(word.innerHTML, undefined);
});

test('the date that places an entry cannot be emptied', () => {
  for (const [name, empty] of [
    ['experience', (d) => { delete d.items[0].roles[0].startDate; }],
    ['education', (d) => { delete d.items[0].endDate; }],
  ]) {
    const collection = getCollection(name);
    const data = files()[name];
    const dates = () => validateModel(collection, buildFormModel(collection, data)).filter((e) => /Date$/.test(e.path) && e.level !== 'warning');
    assert.deepEqual(dates(), []);
    empty(data);
    assert.equal(dates().length, 1, name);
  }
});

test('"Read more" goes with the project it opens', () => {
  const linked = (change) => {
    const f = files();
    change?.(f);
    return buildTimeline(f).flatMap((g) => g.items ?? g.entries).filter((i) => i.workRef && !i.readMore?.hidden);
  };
  const all = linked();
  assert.ok(all.length);
  assert.deepEqual(linked((f) => { f.settings.sections.work = { ...f.settings.sections.work, enabled: false }; }), []);
  const id = all[0].workRef;
  assert.ok(!linked((f) => { f.projects.items = f.projects.items.filter((p) => p.id !== id); }).some((i) => i.workRef === id));
});

test('a photo without a file does not shift the ones after it', () => {
  const s = open();
  const at = s.data.projects.items.findIndex((p) => p.images?.length);
  const photos = `projects.items[${at}].images`;
  const count = s.get(photos).length;
  insert(s, photos, 0, { src: '', alt: '' });
  const drawn = draw(s.data).seen.filter((a) => a.startsWith(`${photos}[`) && /\]$/.test(a));
  assert.ok(!drawn.includes(`${photos}[0]`));
  assert.ok(drawn.includes(`${photos}[1]`) && drawn.includes(`${photos}[${count}]`));

  s.set(photos, [{ src: '', alt: '' }]);
  assert.doesNotThrow(() => draw(s.data));
});

test('only an SVG is sent with the policy that stops scripts and objects', () => {
  const rules = JSON.parse(read('vercel.json')).headers.filter((r) => r.headers.some((h) => /object-src 'none'/.test(h.value)) && r.source.startsWith('/assets'));
  assert.equal(rules.length, 1);
  const pattern = new RegExp(`^${rules[0].source}$`);
  assert.ok(pattern.test('/assets/icons/mine.svg'));
  assert.ok(!pattern.test('/assets/cv.pdf'));
});
