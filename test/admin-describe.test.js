import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createDocument } from './fixtures/mini-dom.js';
import { normalizeSiteImages } from '../js/data.js';
import { buildTimeline } from '../js/timeline.js';
import { renderAll } from '../js/render.js';
import { describe, holderOf, hiddenList, shownText, viewOf, blockFields, BLOCK_TYPES, DATE_REASON } from '../admin/describe.js';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const LIVE = JSON.parse(read('./fixtures/render-baseline-data.json'));
const REGISTRY = JSON.parse(read('../data/blocks-registry.json'));
const copy = () => structuredClone(LIVE);
const edited = (change) => { const d = copy(); change(d); return d; };

/** Every address the real page stamps for this data. */
function stamps(data) {
  const seen = new Set();
  const mark = (address) => { seen.add(address); return ''; };
  mark.el = (el, address) => seen.add(address);
  const site = normalizeSiteImages(structuredClone(data));
  renderAll(createDocument(read('../index.html')), site, buildTimeline(site), { mark });
  return [...seen];
}

/** One of everything the page can draw and today's data does not have. */
const FULL = edited((d) => {
  const pic = { src: 'assets/a.jpg', alt: 'A thing', width: 10, height: 10, caption: 'Words' };
  Object.assign(d.profile.nowBuilding, { icon: 'github', linkLabel: 'Go' });
  d.profile.photoBack = pic;
  d.profile.links = [{ label: 'Site', heroText: 'My site', url: 'https://x.com', icon: 'globe', text: 'x' }];
  d.settings.topBar = { logo: 'assets/logo.svg', name: 'Bar' };
  d.settings.cv.icon = 'doc';
  const blocks = (scope) => Object.entries(REGISTRY).filter(([, b]) => b.scope?.includes(scope)).map(([type]) => ({
    type, content: 'c', value: '1', label: 'l', title: 't', url: 'https://x.com', link: 'https://x.com', icon: 'doc', caption: 'c', unit: 'u',
    items: ['one'], rows: [{ label: 'r', value: '2' }, { label: 's', value: '3', highlight: true }], ...(type === 'image' ? pic : {}) }));
  const link = { label: 'L', url: 'https://x.com', icon: 'doc' };
  const role = d.experience.items[0].roles[0];
  Object.assign(role, { images: [pic], linkItems: [link], bullets: ['b'], workRef: d.projects.items[0].id, readMore: { icon: 'window' }, blocks: blocks('experience') });
  Object.assign(d.education.items[0], { images: [pic], linkItems: [link], grade: 'g', logo: { default: 'assets/a.svg' }, blocks: blocks('education') });
  Object.assign(d.projects.items[0], { images: [pic], timeline: true, timelineBullets: ['b'], tags: ['t'], displayDate: 'x', org: 'o', blocks: blocks('project'),
    links: { items: [link], apps: [{ label: 'A', links: [link, { label: 'B', url: 'https://y.com', icon: 'none' }] }] } });
  Object.assign(d.milestones.items[0], { images: [pic], linkItems: [link], note: 'n', org: 'o', blocks: blocks('milestone') });
});

test('everything the page marks has a name, a kind and a way to change it', () => {
  for (const [label, data] of [['today', LIVE], ['one of everything', FULL]]) {
    const all = stamps(data);
    assert.ok(all.length > 150, `${label}: ${all.length} marks`);
    for (const address of all) {
      const d = describe(address, data);
      assert.ok(d, `${label}: ${address} has no description`);
      assert.ok(d.name && d.crumb && d.kind, `${label}: ${address} needs a name and a kind`);
      assert.ok(d.parents.every((p) => describe(p, data)), `${label}: ${address} has a parent nobody describes`);
      if (d.kind === 'derived') assert.ok(d.goTo && d.note && describe(d.goTo, data), `${address} must say where it comes from`);
      else assert.ok(d.text || d.fields.length || d.adds.length || d.parts.length || d.canHide, `${label}: ${address} has no control`);
      assert.doesNotMatch(JSON.stringify([d.note, d.adds, d.fields.map((f) => [f.label, f.hint])]).replace(/\\"[^"]*\\"/g, ''), /—|undefined|\[object/, address);
      for (const field of d.fields) assert.ok(field.label && field.type && field.address, `${address}: ${JSON.stringify(field)}`);
    }
  }
});

test('the spec table: what can be typed over, hidden, moved and deleted', () => {
  const can = (address, data = FULL) => {
    const d = describe(address, data);
    return [d.text && 'text', d.fields.some((f) => f.type === 'icon') && 'icon', d.fields.some((f) => ['photo', 'image', 'logo'].includes(f.type)) && 'image',
      d.fields.some((f) => ['url', 'pdf'].includes(f.type)) && 'url', d.canHide && 'hide', d.canDelete && 'delete', d.canMove && 'move'].filter(Boolean).join(' ');
  };
  const expected = {
    'settings.topBar': 'hide', 'settings.topBar.logo': 'image hide', 'settings.topBar.name': 'text hide',
    'settings.nav[0]': 'text hide delete move', 'settings.labels.skipLink': 'text', 'settings.labels.menuButton': 'text',
    'settings.labels.themeSwitch': 'text', 'profile.nowBuilding': 'hide', 'profile.nowBuilding.leadIn': 'text hide',
    'profile.nowBuilding.title': 'text delete', 'profile.nowBuilding.text': 'text delete', 'profile.nowBuilding.url': 'text icon url hide',
    'settings.labels.bannerClose': 'text', 'profile.portrait': 'image hide', 'profile.photoBack': 'image hide',
    'settings.labels.coinHint': 'text hide', 'profile.name': 'text', 'profile.nameArabic': 'text delete', 'profile.role': 'text delete',
    'settings.cv': 'text icon url hide', 'settings.labels.cvUpdated': 'text hide', 'experience.items[0]': 'text image hide',
    'profile.fields[0]': 'text delete move', 'profile.tools[0]': 'text delete move', 'profile.links[0]': 'text icon url hide delete',
    'settings.sections.about': 'hide move', 'settings.sections.about.heading': 'text hide move', 'summary.content#0': 'text delete move',
    'metrics.items[0]': 'hide delete move', 'projects.items[0]': 'hide delete move', 'projects.items[0].links.items[0]': 'text icon url hide delete',
    'projects.items[0].links.apps[0].links[0]': 'text icon url delete move', 'skills.categories[0]': 'hide delete move',
    'settings.labels.skillsLegend': 'text hide', 'profile.location': 'text delete',
    'experience.items[0].roles[0].images[0]': 'image delete', 'experience.items[0].roles[0].readMore': 'text icon hide',
  };
  for (const [address, what] of Object.entries(expected)) assert.equal(can(address), what, address);
});

test('a part of a link selects the link and still says which words were pressed', () => {
  const d = describe('profile.nowBuilding.linkLabel', LIVE);
  assert.equal(d.address, 'profile.nowBuilding.url');
  assert.equal(d.name, 'Banner link');
  assert.equal(d.text.address, 'profile.nowBuilding.linkLabel');
  assert.deepEqual(d.fields.map((f) => f.label), ['Label', 'Address', 'Icon']);
  assert.deepEqual(d.parents, ['profile.nowBuilding']);
  assert.equal(describe('projects.items[0].links.items[0].icon', FULL).address, 'projects.items[0].links.items[0]');
});

test('shared words say everywhere they show', () => {
  assert.deepEqual(describe('profile.name', LIVE).sharedWith, ['top bar', 'footer']);
  assert.deepEqual(describe('profile.name', edited((d) => { d.settings.topBar = { name: 'A.' }; })).sharedWith, ['footer']);
  assert.match(describe('profile.links[0]', LIVE).note, /header and Contact show the same list/);
  assert.deepEqual(describe('profile.role', edited((d) => { delete d.settings.meta.descriptionOwn; })).sharedWith, ['search description']);
});

test('a timeline entry moves only past an entry with the same date', () => {
  const alone = describe('experience.items[0].roles[0]', LIVE);
  assert.equal(alone.canMove, false);
  assert.equal(alone.moveBlockedBecause, 'Sorted by date. Change the date to move it.');
  assert.equal(DATE_REASON, alone.moveBlockedBecause);
  const twin = edited((d) => { d.milestones.items[0].date = d.milestones.items[1].date; });
  const pair = [0, 1].map((i) => describe(`milestones.items[${i}]`, twin));
  assert.ok(pair.every((d) => d.canMove));
  assert.equal(pair.filter((d) => d.before).length, 1, 'one of the two is first');
});

test('worked-out text points to where it comes from', () => {
  const start = describe('experience.items[0].roles[0].startDate', LIVE);
  assert.equal(start.kind, 'derived');
  assert.equal(start.goTo, 'experience.items[0].roles[0]');
  assert.ok(describe(start.goTo, LIVE).fields.some((f) => f.type === 'date'));
  assert.equal(describe('settings.cv.path', LIVE).goTo, 'settings.cv');
});

test('words the file leaves out read as the page shows them', () => {
  assert.equal(shownText('settings.labels.downloadCv', LIVE), 'Download CV');
  assert.equal(shownText('settings.sections.path.heading', LIVE), 'The path so far');
  assert.equal(shownText('profile.nowBuilding.linkLabel', LIVE), 'See it on GitHub');
  assert.equal(shownText('settings.topBar.name', LIVE), LIVE.profile.name);
  assert.equal(shownText('settings.labels.coinHint', edited((d) => { d.settings.labels = { coinHint: '' }; })), '');
  assert.equal(shownText('settings.labels.skipLink', edited((d) => { d.settings.labels = { skipLink: ' ' }; })), 'Skip to main content');
});

test('the hidden list names what is off the page', () => {
  const before = hiddenList(LIVE).length;
  const data = edited((d) => {
    d.profile.nowBuilding.enabled = false;
    d.settings.sections.numbers.enabled = false;
    d.projects.items[0].hidden = true;
    d.settings.nav[1].hidden = true;
    d.settings.topBar = { name: '' };
    d.profile.nowBuilding.linkHidden = true;
    d.experience.items[0].hero = false;
  });
  const list = hiddenList(data);
  assert.equal(list.length, before + 7);
  const names = list.map((item) => item.name);
  assert.ok(names.includes('Banner') && names.includes('By the numbers section') && names.includes('Banner link'), names.join('; '));
  assert.ok(list.some((item) => item.address === 'projects.items[0]' && item.name.length > 3));
});

test('skills move inside their own weight, and hidden items are passed over', () => {
  const data = edited((d) => {
    d.skills.categories = [{ name: 'A', type: 'tags', items: [{ name: 'x', primary: true }, { name: 'y' }, { name: 'z' }] }, { name: 'B', hidden: true, items: [] }];
  });
  assert.equal(describe('skills.categories[0].items[0]', data).canMove, false, 'the only bold one stays first');
  assert.equal(describe('skills.categories[0].items[1]', data).before, false);
  assert.equal(describe('skills.categories[0].items[1]', data).after, true);
  assert.equal(describe('skills.categories[0]', data).canMove, false, 'its only neighbour is off the page');
});

test('every block type has the fields its registry entry declares', () => {
  const types = Object.keys(REGISTRY).filter((t) => REGISTRY[t].scope);
  assert.deepEqual([...BLOCK_TYPES].sort(), types.sort());
  for (const type of types) {
    const ours = blockFields(type, 'a').map((f) => f.address.replace(/^a\.?/, ''));
    const declared = (REGISTRY[type].fields ?? []).map((f) => f.name);
    const elsewhere = { image: ['src', 'srcSmall', 'width', 'height', 'widthSmall'], coursework: ['items'], benchmark: ['rows'] }[type] ?? [];
    for (const name of declared) assert.ok(ours.includes(name) || elsewhere.includes(name), `${type}.${name}`);
  }
});

test('the view never changes the data it reads', () => {
  const data = copy();
  const before = JSON.stringify(data);
  assert.ok(viewOf(data).profile.links.length);
  hiddenList(data);
  assert.equal(JSON.stringify(data), before);
  assert.equal(viewOf(data), viewOf(data));
});

test('a field with no place of its own is found on the part that holds it', () => {
  const data = copy();
  assert.equal(holderOf('profile.portrait.alt', data).address, 'profile.portrait');
  assert.equal(holderOf('profile.nowBuilding.title', data).address, 'profile.nowBuilding.title');
  // A description is not on the page, and a photo's size is not in the panel.
  assert.equal(holderOf('settings.meta.description', data), null);
  assert.equal(holderOf('profile.portrait.width', data), null);
});

test('the pictures the site has without any data are the files it draws', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8') + readFileSync(new URL('../js/render.js', import.meta.url), 'utf8');
  for (const address of ['settings.topBar.logo', 'profile.photoBack']) assert.ok(html.includes(describe(address, {}).builtIn), address);
});
