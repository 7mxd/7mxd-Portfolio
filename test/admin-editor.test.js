import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createDocument } from './fixtures/mini-dom.js';
import { normalizeSiteImages } from '../js/data.js';
import { buildTimeline } from '../js/timeline.js';
import { renderAll } from '../js/render.js';
import { createStore } from '../admin/store.js';
import { describe, valueAt, hiddenList } from '../admin/describe.js';
import {
  edit, insert, remove, moveBy, hide, show, setBold, matchMenu, addTo, createTextSession, cleanText, loose,
  lettersOutside, fontWarning, FONT_LETTERS, forPage,
} from '../admin/edits.js';
import { placePanel } from '../admin/overlay.js';
import { swapHeld } from '../admin/preview.js';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const LIVE = JSON.parse(read('./fixtures/render-baseline-data.json'));
const REGISTRY = JSON.parse(read('../data/blocks-registry.json'));
const { registry: _, ...FILES } = LIVE;
const open = (change) => { const d = structuredClone(FILES); change?.(d); return createStore(d); };

function draw(data) {
  const doc = createDocument(read('../index.html'));
  const seen = new Set();
  const mark = (address) => { seen.add(address); return ` data-edit="${address}"`; };
  mark.el = (el, address) => { seen.add(address); el.setAttribute('data-edit', address); };
  const site = normalizeSiteImages(structuredClone(forPage({ ...data, registry: REGISTRY })));
  renderAll(doc, site, buildTimeline(site), { mark });
  return { doc, seen };
}

test('the first change to a worked-out list writes the whole list, as one undo', () => {
  const s = open();
  const before = s.data;
  const count = valueAt('profile.links', before).length;
  assert.equal(s.get('profile.links'), undefined);
  edit(s, 'profile.links[0].label', 'Write to me', { step: 'a' });
  edit(s, 'profile.links[0].label', 'Write to me now', { step: 'a' });
  assert.equal(s.get('profile.links').length, count);
  assert.equal(s.get('profile.links[0].label'), 'Write to me now');
  s.undo();
  assert.deepEqual(s.data, before);
  assert.equal(s.canUndo, false);

  const project = s.data.projects.items.findIndex((p, i) => valueAt(`projects.items[${i}].links.items`, s.data).length > 1);
  const list = `projects.items[${project}].links.items`;
  const was = valueAt(list, s.data).map((l) => l.url);
  remove(s, `${list}[0]`);
  assert.deepEqual(s.get(list).map((l) => l.url), was.slice(1));
  s.undo();
  const at = moveBy(s, `${list}[0]`, 1);
  assert.equal(at, `${list}[1]`);
  assert.deepEqual(s.get(list).map((l) => l.url), [was[1], was[0], ...was.slice(2)]);
  s.undo();
  const added = insert(s, list, 0, { label: 'X' });
  assert.equal(added, `${list}[0]`);
  assert.equal(s.get(list).length, was.length + 1);
});

test('typed text: new lines become spaces, the rest is kept as typed and drawn escaped', () => {
  const typed = 'Work\nand  play 🎉 <b>bold</b>\u200f מה\tأهلا';
  assert.equal(cleanText(typed), 'Work and  play 🎉 <b>bold</b>\u200f מה أهلا');
  const s = open();
  const session = createTextSession(s, describe('settings.sections.path.heading', s.data).text);
  session.input(typed);
  session.commit();
  assert.equal(s.get('settings.sections.path.heading'), 'Work and  play 🎉 <b>bold</b>\u200f מה أهلا');
  const html = draw(s.data).doc.getElementById('path').innerHTML;
  assert.ok(html.includes('&lt;b&gt;bold&lt;/b&gt;') && !html.includes('<b>bold'));
  s.undo();
  assert.equal(s.canUndo, false, 'one spell of typing is one undo');
});

test('undo and publish in the middle of typing keep the typed text as a step of its own', () => {
  const s = open();
  const session = createTextSession(s, describe('profile.tagline', s.data).text);
  session.input('A');
  session.input('A new tagline');
  assert.equal(s.get('profile.tagline'), 'A new tagline', 'the draft is never behind the typing');
  session.commit();
  hide(s, 'profile.nowBuilding');
  s.undo();
  assert.equal(s.get('profile.tagline'), 'A new tagline');
  s.undo();
  assert.equal(s.get('profile.tagline'), FILES.profile.tagline);
  s.redo();
  assert.equal(s.get('profile.tagline'), 'A new tagline');
});

test('what an emptied text means depends on what it is', () => {
  const type = (address, text, change) => {
    const s = open(change);
    const session = createTextSession(s, describe(address, s.data).text);
    session.input(text);
    return [s, session.commit()];
  };
  let [s, result] = type('profile.name', '  ');
  assert.deepEqual(result, { refused: true });
  assert.equal(s.get('profile.name'), FILES.profile.name);
  assert.equal(s.canUndo, false);

  [s] = type('settings.labels.coinHint', '');
  assert.equal(s.get('settings.labels.coinHint'), '', 'chosen to be empty');
  [s] = type('profile.status', '');
  assert.equal(s.get('profile.status'), undefined);

  [s, result] = type('profile.tools[1]', '');
  assert.equal(result.removed, true);
  assert.equal(s.get('profile.tools').length, FILES.profile.tools.length - 1);
  s.undo();
  assert.deepEqual(s.get('profile.tools'), FILES.profile.tools);
  assert.equal(s.canUndo, false);

  // Emptied and typed again: the paragraph under it must not be touched.
  s = open((d) => { d.summary.content = 'One.\n\nTwo.'; });
  const session = createTextSession(s, describe('summary.content#0', s.data).text);
  for (const text of ['O', '', 'N', 'New.']) session.input(text);
  session.commit();
  assert.equal(s.get('summary.content'), 'New.\n\nTwo.');
});

test('typing the words that were there, or pressing Escape, changes nothing', () => {
  const s = open();
  const before = s.data;
  let session = createTextSession(s, describe('settings.labels.downloadCv', s.data).text);
  session.input('Download');
  session.input('Download CV');
  assert.deepEqual(session.commit(), { changed: false });
  assert.deepEqual(s.data, before);
  session = createTextSession(s, describe('profile.links[0].label', s.data).text);
  session.input('zzz');
  session.cancel();
  assert.deepEqual(s.data, before);
  assert.equal(s.canUndo, false);
});

test('hide and show put everything back as it was', () => {
  for (const address of ['settings.topBar', 'settings.topBar.logo', 'settings.topBar.name', 'profile.nowBuilding', 'profile.nowBuilding.url', 'profile.portrait',
    'settings.cv', 'settings.labels.cvUpdated', 'settings.labels.coinHint', 'settings.sections.numbers', 'projects.items[0]',
    'metrics.items[0]', 'settings.nav[0]', 'skills.categories[0]', 'profile.links[1]', 'milestones.items[0]']) {
    const s = open();
    if (address !== 'settings.topBar.name') assert.ok(draw(s.data).seen.has(address), `${address} is on the page`);
    const count = hiddenList(s.data).length;
    hide(s, address);
    assert.equal(hiddenList(s.data).length, count + 1, `${address} is in the hidden list`);
    if (address !== 'settings.topBar.name') {
      const el = draw(s.data).doc.querySelector(`[data-edit="${address}"]`);
      assert.ok(!el || el.hidden, `${address} is off the page`);
    }
    show(s, address);
    assert.equal(hiddenList(s.data).length, count, `${address} came back`);
    s.undo(); s.undo();
    assert.equal(s.canUndo, false, `${address} is one step each way`);
  }
});

test('moves: sections, same-date entries, and past what is hidden', () => {
  let s = open();
  moveBy(s, 'settings.sections.path', -1);
  assert.deepEqual(s.get('settings.sectionOrder').slice(0, 2), ['path', 'about']);
  assert.ok(describe('settings.sections.path', s.data).actions.some((a) => a.matchMenu));
  matchMenu(s);
  assert.equal(describe('settings.sections.path', s.data).actions.length, 0);

  s = open((d) => { d.metrics.items = [{ value: '1', label: 'a' }, { value: '2', label: 'b', hidden: true }, { value: '3', label: 'c' }]; });
  assert.equal(moveBy(s, 'metrics.items[0]', 1), 'metrics.items[2]');

  s = open((d) => { d.milestones.items[0].date = d.milestones.items[1].date = '2019-01'; });
  const order = () => describe('milestones.items[0]', s.data).before;
  const first = order();
  moveBy(s, 'milestones.items[0]', first ? -1 : 1);
  assert.equal(order(), !first);
  s.undo();
  assert.equal(order(), first);
  assert.equal(moveBy(s, 'experience.items[0].roles[0]', 1), 'experience.items[0].roles[0]');
  assert.equal(s.canUndo, false);
});

test('a skill turned bold joins the bold ones at the front', () => {
  const s = open((d) => { d.skills.categories[0].items = [{ name: 'x', primary: true }, { name: 'y' }, { name: 'z' }]; });
  assert.equal(setBold(s, 'skills.categories[0].items[2]', true), 'skills.categories[0].items[1]');
  assert.deepEqual(s.get('skills.categories[0].items').map((i) => i.name), ['x', 'z', 'y']);
  assert.equal(setBold(s, 'skills.categories[0].items[0]', false), 'skills.categories[0].items[1]');
});

test('everything the page offers to add is drawn, selected by its address, and one undo', () => {
  const now = new Date('2026-12-30T10:00:00Z');
  const photo = { src: 'assets/new.jpg', width: 4, height: 3 };
  const { seen } = draw(FILES);
  const offers = new Map();
  for (const address of [...seen, ...Object.keys(FILES).flatMap((c) => (c === 'milestones' ? ['milestones.items[0]'] : []))]) {
    for (const offer of describe(address, FILES).adds) offers.set(`${offer.list} ${offer.make} ${offer.kindKey ?? ''}`, offer);
  }
  assert.ok(offers.size > 40, `${offers.size} offers`);
  for (const [name, offer] of offers) {
    const types = offer.make === 'block' ? Object.keys(REGISTRY).filter((t) => REGISTRY[t].scope?.includes(offer.scope)) : [undefined];
    for (const type of types) {
      const s = open();
      const address = addTo(s, offer, { type, registry: REGISTRY, photo, now });
      const after = draw(s.data).seen;
      // A year, a menu item for a hidden section and an empty block have no box.
      assert.ok(describe(address, s.data), `${name}: ${address}`);
      assert.ok(after.has(address) || after.has(`${address}.label`), `${name} ${type ?? ''}: ${address} is not drawn`);
      s.undo();
      assert.deepEqual(s.data, FILES, name);
    }
  }
});

test('words nobody changed and links without an address are pointed out', () => {
  const s = open();
  assert.deepEqual(loose(s.data), []);
  const link = addTo(s, { list: 'profile.links', make: 'link' });
  addTo(s, { list: 'profile.tools', make: 'tool' });
  const found = loose(s.data);
  assert.ok(found.some((f) => f.address === link && /no address/.test(f.message)));
  assert.ok(found.some((f) => f.address.startsWith('profile.tools') && /New tool/.test(f.message)));
});

test('the letters of the name fonts are the ones index.html asks for', () => {
  const asked = [...read('../index.html').matchAll(/[?&]text=([^&"]+)/g)].map((m) => [...new Set(decodeURIComponent(m[1].replace(/\+/g, ' ')))].sort().join(''));
  const ours = Object.fromEntries(Object.entries(FONT_LETTERS).map(([k, v]) => [k, [...new Set(v)].sort().join('')]));
  assert.ok(asked.length >= 3);
  assert.deepEqual([...new Set(asked)].map((a) => a.trim()).sort(), Object.values(ours).map((a) => a.trim()).sort());
  assert.deepEqual(lettersOutside('Ahmed Alawi Radhi', 'latin'), []);
  assert.deepEqual(lettersOutside('Zahmed Zo', 'latin'), ['Z', 'o']);
  assert.deepEqual(lettersOutside('أحمد غ', 'arabic'), ['غ']);
  assert.deepEqual(lettersOutside('Zo', undefined), []);
  assert.equal(fontWarning('Ahmed', 'latin'), '');
  assert.equal(fontWarning('Zahmed', 'latin'), '"Z" is not in the font used here, so it will look different.');
  assert.match(fontWarning('Zo', 'latin'), /^"Z", "o" are not .* they will/);
});

// --- Where the panel goes ---------------------------------------------------------

const STAGE = { width: 1280, height: 720 };
const PANEL = { width: 352, height: 400 };
const overlaps = (at, element) => at.x < element.x + element.width && at.x + PANEL.width > element.x
  && at.y < element.y + element.height && at.y + PANEL.height > element.y;

test('the panel stands beside an element, on whichever side has the room', () => {
  const at = (x, y, width, height, side) => placePanel({ element: { x, y, width, height }, panel: PANEL, stage: STAGE, side });
  assert.equal(at(300, 100, 200, 30).side, 'right');
  assert.equal(at(1000, 100, 200, 30).side, 'left');
  assert.equal(at(300, 40, 700, 30).side, 'below');
  assert.equal(at(300, 650, 700, 30).side, 'above');
  for (const [x, y] of [[300, 100], [1000, 100], [300, 690], [20, 20], [900, 600]]) {
    const element = { x, y, width: 220, height: 30 };
    const placed = placePanel({ element, panel: PANEL, stage: STAGE });
    assert.equal(overlaps(placed, element), false, `${x},${y}`);
    assert.ok(placed.x >= 0 && placed.y >= 0 && placed.x + PANEL.width <= STAGE.width && placed.y + PANEL.height <= STAGE.height);
  }
});

test('the panel keeps its side while the page scrolls, and stays on screen when nothing fits', () => {
  const element = { x: 500, y: 200, width: 200, height: 30 };
  assert.equal(placePanel({ element, panel: PANEL, stage: STAGE, side: 'left' }).side, 'left');
  assert.equal(placePanel({ element: { ...element, x: 100 }, panel: PANEL, stage: STAGE, side: 'left' }).side, 'right');
  const docked = placePanel({ element: { x: 200, y: -300, width: 900, height: 700 }, panel: PANEL, stage: STAGE });
  assert.equal(docked.side, 'dock');
  assert.equal(docked.y, STAGE.height - PANEL.height - 8, 'the corner that covers less of it');
  // Off the screen altogether: the panel does not follow it out.
  const gone = placePanel({ element: { ...element, y: -900 }, panel: PANEL, stage: STAGE });
  assert.ok(gone.y >= 0 && gone.y + PANEL.height <= STAGE.height);
});

// --- Files that are not on the server yet -----------------------------------------------

test('held uploads are shown from this browser, wherever the page names them', () => {
  const doc = createDocument('<html><body>'
    + '<img id="a" src="/assets/photos/derived/x-1600.jpg" srcset="/assets/photos/derived/x-800.jpg 800w, /assets/photos/derived/x-1600.jpg 1600w">'
    + '<img id="b" src="assets/other.png"><img id="c" src="../assets/icons/star.svg"><a id="d" href="/assets/cv.pdf">CV</a></body></html>');
  const uploads = { 'assets/photos/derived/x-1600.jpg': {}, 'assets/photos/derived/x-800.jpg': {}, 'assets/icons/star.svg': {}, 'assets/cv.pdf': {} };
  swapHeld(doc, uploads, (path) => `blob:${path.split('/').pop()}`);
  const get = (id, name) => doc.querySelector(`#${id}`).getAttribute(name);
  assert.equal(get('a', 'src'), 'blob:x-1600.jpg');
  assert.equal(get('a', 'srcset'), 'blob:x-800.jpg 800w, blob:x-1600.jpg 1600w');
  assert.equal(get('b', 'src'), 'assets/other.png');
  assert.equal(get('c', 'src'), 'blob:star.svg');
  assert.equal(get('d', 'href'), 'blob:cv.pdf');
});
