import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createDocument } from './fixtures/mini-dom.js';
import { normalizeSiteImages } from '../js/data.js';
import { buildTimeline, heroOrgs } from '../js/timeline.js';
import {
  renderAll, fillCvDate, sectionOrder, profileLinks, projectLinks, appLinks, entryLinks,
  automaticIcon, iconMarkup, ICON_NAMES, DEFAULT_LABELS, DEFAULT_HEADINGS, SECTION_IDS,
} from '../js/render.js';
import { initBanner } from '../js/banner.js';
import { parseAddress, fieldAt, getIn } from '../admin/address.js';

// Everything the visual editor can set, drawn into the real index.html. That
// the page is unchanged while none of it is set is render-unchanged.test.js.

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const INDEX = read('../index.html');
const FIXTURE = read('./fixtures/render-baseline-data.json');

const newDoc = () => createDocument(INDEX);
/** The data with `change` made to it. */
function dataWith(change = () => {}) {
  const data = JSON.parse(FIXTURE);
  change(data);
  return data;
}
function drawInto(doc, data, options) {
  const site = normalizeSiteImages(data);
  renderAll(doc, site, buildTimeline(site), options);
  return doc;
}
const draw = (change, options) => drawInto(newDoc(), dataWith(change), options);

const texts = (root, selector) => root.querySelectorAll(selector).map((el) => el.textContent);
const byId = (doc, id) => doc.getElementById(id);
const project = (data, id) => data.projects.items.find((p) => p.id === id);
/** Everything a reader gets, for comparing two renders. An element that moved
 *  away and back leaves its white space behind, which nobody sees. */
const page = (doc) => doc.title + doc.body.outerHTML.replace(/>\s+</g, '><').replace(/\s+(?=<\/)/g, '');

/* ---- The banner ---- */

const banner = (now) => draw((d) => Object.assign(d.profile.nowBuilding, now)).querySelector('[data-now-building]');

test('the banner can do without its title, but not without any words', () => {
  const words = (now) => banner(now).querySelector('.now-text').textContent.replace(/\s+/g, ' ').trim();
  assert.match(words({ title: undefined, text: 'an agent', textShort: '' }), /^Now building: an agent /);
  assert.match(words({ title: 'Mote', text: '', textShort: '' }), /^Now building: Mote /);
  assert.equal(banner({ title: '', text: '', textShort: '' }).hidden, true);
});

test('the banner lead-in reads as today, as written, or not at all', () => {
  assert.match(banner({}).textContent, /^\s*Now building: Mote,/);
  const own = banner({ leadIn: 'On the bench:' });
  assert.match(own.textContent, /^\s*On the bench: Mote,/);
  assert.equal(own.getAttribute('aria-label'), 'On the bench');
  const none = banner({ leadIn: '' });
  assert.match(none.textContent, /^\s*Mote,/);
  assert.equal(none.getAttribute('aria-label'), 'Now building');
});

test('the banner link label reads as today, as written, or leaves a named icon', () => {
  assert.equal(banner({}).querySelector('a').textContent, 'See it on GitHub');
  assert.equal(banner({ url: 'https://example.com' }).querySelector('a').textContent, 'See it');
  assert.equal(banner({ linkLabel: 'Read the code' }).querySelector('a').textContent, 'Read the code');
  const bare = banner({ linkLabel: '' }).querySelector('a');
  assert.equal(bare.textContent, '');
  assert.equal(bare.getAttribute('aria-label'), 'See it on GitHub');
  assert.equal(banner({ linkLabel: '', icon: 'none' }).querySelector('a'), null);
});

test('an icon is Automatic, none, a known name, or an uploaded file', () => {
  const icon = (value) => banner({ icon: value }).querySelector('a').innerHTML.replace(/<span>.*/, '');
  assert.equal(icon(undefined), iconMarkup('github'));
  assert.equal(icon('none'), '');
  assert.equal(icon('globe'), iconMarkup('globe'));
  assert.equal(icon('no-such-icon'), iconMarkup('github'));
  assert.equal(icon('constructor'), iconMarkup('github'));
  assert.match(icon('assets/icons/mine.svg'), /^<img class="link-icon" src="assets\/icons\/mine\.svg" alt=""/);
});

test('an uploaded icon can only be a file from the icons folder', () => {
  for (const bad of ['https://example.com/a.svg', 'assets/icons/../../x.svg', 'javascript:x', 'assets/logos/a.svg', '', null, '<svg onload=x>']) {
    assert.equal(iconMarkup(bad), '', String(bad));
  }
  assert.equal(iconMarkup('assets/icons/a"onload="x.svg').includes('"onload="'), false);
});

test('Automatic goes by the address, or by what the data already knows', () => {
  const cases = [
    ['https://www.linkedin.com/in/x', undefined, 'linkedin'], ['https://github.com/x', undefined, 'github'],
    ['mailto:a@example.com', undefined, 'mail'], ['https://apps.apple.com/x', undefined, 'apple'],
    ['https://play.google.com/x', undefined, 'android'], ['assets/a.pdf', undefined, 'doc'], ['#work', undefined, 'down'],
    ['https://example.com', undefined, 'external'], ['https://example.com', 'project', 'window'],
    ['https://example.com', 'globe', 'globe'], ['assets/a.txt', undefined, ''],
  ];
  for (const [url, kind, name] of cases) {
    assert.equal(automaticIcon(url, kind), name, url);
    if (name) assert.ok(ICON_NAMES.includes(name));
  }
});

/* ---- The top bar, the menu and the scroll menu ---- */

test('a hidden top bar keeps the skip link and moves the theme switch to the footer', () => {
  const doc = draw((d) => { d.settings.topBar = { hidden: true }; });
  assert.equal(doc.querySelector('.site-nav-wrap').hidden, true);
  assert.equal(doc.querySelector('.skip-link').textContent, DEFAULT_LABELS.skipLink);
  assert.equal(doc.querySelectorAll('.theme-toggle').length, 1);
  assert.ok(doc.querySelector('.site-footer .theme-toggle'));
  drawInto(doc, dataWith());
  assert.equal(page(doc), page(draw()));
});

test('the bar can have its own name and logo, or neither', () => {
  const doc = draw((d) => { d.settings.topBar = { name: 'A. Radhi', logo: 'assets/logos/own.svg' }; });
  assert.equal(doc.querySelector('[data-nav-name]').textContent, 'A. Radhi');
  assert.equal(doc.querySelector('[data-footer-name]').textContent, dataWith().profile.name);
  const logo = doc.querySelector('.nav-mark-icon');
  assert.equal(logo.getAttribute('src'), 'assets/logos/own.svg');
  assert.equal(logo.getAttribute('srcset'), null);

  // A second choice, then none: the site's own logo returns with both sizes.
  drawInto(doc, dataWith((d) => { d.settings.topBar = { logo: 'assets/logos/other.svg' }; }));
  assert.equal(logo.getAttribute('src'), 'assets/logos/other.svg');
  drawInto(doc, dataWith());
  const today = draw().querySelector('.nav-mark-icon');
  for (const name of ['src', 'srcset', 'sizes']) assert.equal(logo.getAttribute(name), today.getAttribute(name));

  const unnamed = draw((d) => { d.settings.topBar = { name: '' }; }).querySelector('.nav-mark');
  assert.equal(unnamed.getAttribute('aria-label'), dataWith().profile.name);
  assert.equal(draw((d) => { d.settings.topBar = { name: '', logo: '' }; }).querySelector('.nav-mark').hidden, true);
  const unsafe = draw((d) => { d.settings.topBar = { logo: 'javascript:x' }; }).querySelector('.nav-mark-icon');
  assert.equal(unsafe.getAttribute('src'), today.getAttribute('src'));
});

test('a hidden menu item leaves the bar and the scroll menu, and its section stays', () => {
  const doc = draw((d) => { d.settings.nav.find((n) => n.id === 'work').hidden = true; });
  assert.deepEqual(texts(doc, '[data-nav-links] a'), ['About', 'Path', 'Skills', 'Contact']);
  assert.deepEqual(texts(doc, '[data-rail-links] .rail-name'), ['About', 'Path', 'Skills', 'Contact']);
  assert.equal(byId(doc, 'work').hidden, false);
});

test('a menu with nothing in it has no phone button', () => {
  const doc = draw((d) => { d.settings.nav.forEach((n) => { n.hidden = true; }); });
  assert.equal(doc.querySelector('.nav-menu-toggle').hidden, true);
  assert.equal(drawInto(doc, dataWith()).querySelector('.nav-menu-toggle').hidden, false);
});

/* ---- Fixed words and headings ---- */

test('every fixed word can be changed, and each is drawn', () => {
  const own = Object.fromEntries(Object.keys(DEFAULT_LABELS).map((key) => [key, `own-${key}`]));
  const html = page(draw((d) => {
    d.settings.labels = own;
    d.education.items[0].blocks = [{ type: 'thesis', title: 'T', link: 'https://example.com' }, { type: 'benchmark', unit: 'ms', rows: [] }];
    d.projects.items[0].showOnTimeline = true;
  }));
  for (const [key, text] of Object.entries(own)) {
    if (key === 'kindProject' && !html.includes('is-project')) continue;
    assert.ok(html.includes(text), key);
  }
});

test('an emptied fixed word is not shown, except where a control would lose its only name', () => {
  const doc = draw((d) => { d.settings.labels = Object.fromEntries(Object.keys(DEFAULT_LABELS).map((key) => [key, ''])); });
  assert.equal(doc.querySelector('.skip-link').textContent, DEFAULT_LABELS.skipLink);
  assert.equal(doc.querySelector('.nav-menu-toggle .sr-only').textContent, DEFAULT_LABELS.menuButton);
  assert.equal(doc.querySelector('.theme-toggle .sr-only').textContent, DEFAULT_LABELS.themeSwitch);
  assert.equal(doc.querySelector('.now-close').getAttribute('aria-label'), DEFAULT_LABELS.bannerClose);
  assert.equal(doc.querySelector('.coin-flip').getAttribute('aria-label'), DEFAULT_LABELS.coinFlip);
  assert.equal(doc.querySelector('.cv-button').textContent, '');
  assert.equal(doc.querySelector('.cv-button').getAttribute('aria-label'), DEFAULT_LABELS.downloadCv);
  assert.equal(doc.querySelector('.coin-hint'), null);
  assert.equal(doc.querySelector('.entry-kind'), null);
  assert.equal(doc.querySelector('#skills .section-note'), null);
});

test('a heading can be changed; an emptied one still names its section', () => {
  const doc = draw((d) => { d.settings.sections.work.heading = 'Things I built'; d.settings.sections.about.heading = ''; });
  assert.equal(byId(doc, 'work-heading').textContent, 'Things I built');
  const about = byId(doc, 'about-heading');
  assert.equal(about.className, 'sr-only');
  assert.equal(about.textContent, DEFAULT_HEADINGS.about);
  for (const id of SECTION_IDS) assert.equal(byId(doc, id).getAttribute('aria-labelledby'), `${id}-heading`);
});

/* ---- Section order ---- */

const drawnOrder = (doc) => byId(doc, 'main').children.map((el) => el.id).filter(Boolean);

test('sections follow the saved order; unknown ids drop out and missing ones follow', () => {
  assert.deepEqual(sectionOrder({}), SECTION_IDS);
  assert.deepEqual(sectionOrder({ sectionOrder: ['work', 'nope', 'work', 'hero'] }), ['work', 'about', 'path', 'numbers', 'skills', 'contact']);
  const doc = draw((d) => { d.settings.sectionOrder = ['work', 'skills', 'nope']; });
  assert.deepEqual(drawnOrder(doc), ['hero', 'work', 'skills', 'about', 'path', 'numbers', 'contact']);
  assert.deepEqual(texts(doc, '[data-rail-links] .rail-name'), ['Work', 'Skills', 'About', 'Path', 'Contact']);
  assert.deepEqual(drawnOrder(drawInto(doc, dataWith())), ['hero', ...SECTION_IDS]);
});

/* ---- Links ---- */

test('the starting link lists hold what the page draws today, in the new shape', () => {
  const data = dataWith();
  assert.deepEqual(profileLinks(data.profile).map((l) => l.label), ['Email', 'LinkedIn', 'GitHub']);
  assert.equal(profileLinks(data.profile)[0].heroText, data.profile.contact.email);
  assert.deepEqual(projectLinks(project(data, 'hisalon')).map((l) => [l.label, l.workOnly]), [['Website', undefined], ['Web app', true]]);
  assert.deepEqual(appLinks(project(data, 'hisalon').links.apps[0]).map((l) => l.label), ['App Store', 'Google Play']);
  assert.deepEqual(entryLinks(data.milestones.items[0], 'certification'), [data.milestones.items[0].link]);
  assert.deepEqual(entryLinks({ link: { label: 'x', url: 'y' }, workRef: 'p' }, 'award'), []);
  assert.deepEqual(entryLinks({}, 'role'), []);
  assert.deepEqual(entryLinks(project(data, 'stmnt'), 'project'), projectLinks(project(data, 'stmnt')));
});

test('a starting list, once saved, draws the page it came from', () => {
  const saved = draw((d) => {
    d.profile.links = profileLinks(d.profile);
    for (const p of d.projects.items) {
      p.links = { ...p.links, items: projectLinks(p) };
      for (const app of p.links.apps ?? []) app.links = appLinks(app);
    }
    for (const m of d.milestones.items) m.linkItems = entryLinks(m, m.kind);
  });
  assert.equal(page(saved), page(draw()));
});

test('a starting list is a copy, saved or not', () => {
  const data = dataWith((d) => { d.profile.links = [{ label: 'A', url: 'https://example.com' }]; });
  profileLinks(data.profile)[0].label = 'changed';
  assert.equal(data.profile.links[0].label, 'A');
});

test('the hero and Contact draw one list, each with its own words', () => {
  const doc = draw((d) => {
    d.profile.links = [
      { label: 'Blog', url: 'https://www.example.com/blog/', text: 'example blog' },
      { label: 'Email', url: 'mailto:a@example.com', heroText: 'Write to me' },
      { label: 'Secret', url: 'https://example.com/s', hidden: true },
      { label: 'Site', url: 'https://www.example.com/' },
    ];
  });
  assert.deepEqual(texts(doc, '.hero-links a'), ['Blog', 'Write to me', 'Site']);
  assert.deepEqual(texts(doc, '.contact-label'), ['Blog', 'Email', 'Site']);
  assert.deepEqual(texts(doc, '.contact-row a'), ['example blog', 'a@example.com', 'example.com']);
  assert.equal(draw((d) => { d.profile.links = []; }).querySelector('.hero-links'), null);
});

test('a project link kept for Selected Work stays off the timeline', () => {
  const doc = draw((d) => {
    const p = project(d, 'stmnt');
    p.links.items = [
      { label: 'Everywhere', url: 'https://example.com/a' },
      { label: 'Work only', url: 'https://example.com/b', workOnly: true },
      { label: 'Nowhere', url: 'https://example.com/c', hidden: true },
    ];
  });
  assert.deepEqual(texts(byId(doc, 'work-stmnt'), '.work-links a'), ['Everywhere', 'Work only']);
  const path = byId(doc, 'path').innerHTML;
  assert.ok(path.includes('example.com/a'));
  assert.ok(!path.includes('example.com/b') && !path.includes('example.com/c'));
});

test('an app pill draws its own list of stores', () => {
  const doc = draw((d) => {
    project(d, 'hisalon').links.apps = [{ label: 'App', links: [{ label: 'Google Play', url: 'https://play.google.com/x' }, { label: 'Beta', url: 'https://example.com', icon: 'none' }] }];
  });
  const links = byId(doc, 'work-hisalon').querySelectorAll('.app-pill a');
  assert.deepEqual(links.map((a) => a.getAttribute('aria-label')), ['App on Google Play', 'App on Beta']);
  assert.deepEqual(links.map((a) => a.textContent), ['', 'Beta']);
});

const entryTitled = (doc, title) => byId(doc, 'path').querySelectorAll('.entry').find((li) => li.querySelector('.entry-title').textContent.startsWith(title));

test('roles, education and milestones draw their own links', () => {
  const linkItems = [{ label: 'One', url: 'https://example.com/1' }, { label: 'Two', url: 'https://example.com/2', hidden: true }];
  const doc = draw((d) => {
    d.experience.items[2].roles[0].linkItems = linkItems;
    d.education.items[0].linkItems = linkItems;
    d.milestones.items[0].linkItems = linkItems;
  });
  const { experience, education, milestones } = dataWith();
  for (const title of [experience.items[2].roles[0].title, education.items[0].degree, milestones.items[0].title]) {
    assert.deepEqual(texts(entryTitled(doc, title), '.entry-more a'), ['One'], title);
  }
});

test('"Read more" takes its own label and icon, and can be hidden', () => {
  const { title } = dataWith().experience.items[0].roles[0];
  const more = (readMore) => entryTitled(draw((d) => { d.experience.items[0].roles[0].readMore = readMore; }), title).querySelector('.entry-more a');
  assert.match(more(undefined).textContent, /^Read more: /);
  assert.equal(more({ label: 'The project' }).textContent, 'The project');
  assert.equal(more({ label: 'The project' }).getAttribute('href'), '#work-saal-audit-platform');
  assert.ok(more({ icon: 'globe' }).innerHTML.startsWith(iconMarkup('globe')));
  assert.match(more({ label: '' }).getAttribute('aria-label'), /^Read more: /);
  assert.equal(more({ hidden: true }), null);
});

test('an unsafe address draws its words and no link, wherever a link can stand', () => {
  const url = 'java\tscript:alert(1)';
  const bad = (label) => ({ label, url });
  const doc = draw((d) => {
    d.profile.links = [{ ...bad('BadProfile'), text: 'BadText' }];
    d.profile.nowBuilding.url = url;
    d.profile.nowBuilding.linkLabel = 'BadBanner';
    d.settings.cv.path = url;
    const p = project(d, 'hisalon');
    p.links = { items: [bad('BadWork')], apps: [{ label: 'App', links: [bad('BadStore')] }] };
    p.blocks = [{ type: 'linked-artifact', ...bad('BadBlock') }, { type: 'thesis', title: 'BadThesis', link: url }, { type: 'image', src: url, alt: 'BadImage' }];
    d.experience.items[0].roles[0].linkItems = [bad('BadRole')];
    d.education.items[0].linkItems = [bad('BadSchool')];
    d.milestones.items[0].linkItems = [bad('BadMilestone')];
    d.milestones.items[1].link = bad('BadOldLink');
    d.education.items[0].logo = { default: url };
    d.profile.portrait = { src: url, alt: 'x' };
  });
  const text = doc.body.textContent;
  for (const word of ['BadProfile', 'BadText', 'BadBanner', 'BadWork', 'BadStore', 'BadBlock', 'BadThesis', 'BadRole', 'BadSchool', 'BadMilestone', 'BadOldLink']) {
    assert.ok(text.includes(word), word);
    assert.ok(!doc.querySelectorAll('a').some((a) => a.textContent.includes(word)), `${word} is a link`);
  }
  for (const el of [...doc.querySelectorAll('a'), ...doc.querySelectorAll('img')]) {
    assert.doesNotMatch(`${el.getAttribute('href')}${el.getAttribute('src')}`, /script:/i);
  }
  assert.equal(doc.querySelector('.cv-button'), null);
});

test('a block link takes an icon', () => {
  const doc = draw((d) => {
    project(d, 'stmnt').blocks = [
      { type: 'linked-artifact', label: 'Paper', url: 'assets/a.pdf' },
      { type: 'thesis', title: 'Thesis title', link: 'https://example.com', icon: 'none' },
    ];
  });
  assert.equal(doc.querySelector('.block-link').innerHTML, `<a href="assets/a.pdf">${iconMarkup('doc')}Paper</a>`);
  assert.equal(doc.querySelector('.block-thesis a').innerHTML, 'Thesis title');
});

test('an html block draws its text, never its markup', () => {
  const doc = draw((d) => { project(d, 'stmnt').blocks = [{ type: 'html', content: '<img src=x onerror=alert(1)>' }]; });
  assert.ok(byId(doc, 'work-stmnt').innerHTML.includes('<p class="block-text">&lt;img src=x onerror=alert(1)&gt;</p>'));
});

/* ---- Hiding ---- */

const HIDDEN = {
  'a company': [(d) => d.experience.items[0], 'Graduate Trainee'],
  'a role': [(d) => d.experience.items[2].roles[0], 'Data Analyst Intern'],
  education: [(d) => d.education.items[0], dataWith().education.items[0].degree],
  'a project': [(d) => project(d, 'stmnt'), project(dataWith(), 'stmnt').title],
  'a milestone': [(d) => d.milestones.items[1], 'Dataiku ML Practitioner'],
  'a number': [(d) => d.metrics.items[0], dataWith().metrics.items[0].label],
  'a skill group': [(d) => d.skills.categories[2], 'Databases'],
};
for (const [name, [record, words]] of Object.entries(HIDDEN)) {
  test(`${name} can be hidden and shown again`, () => {
    const doc = draw();
    const main = byId(doc, 'main');
    const headings = () => texts(main, 'h3').concat(texts(main, '.metric-label')).filter((t) => t.startsWith(words)).length;
    assert.ok(headings() > 0, 'the fixture has no such words');
    drawInto(doc, dataWith((d) => { record(d).hidden = true; }));
    assert.equal(headings(), 0);
    drawInto(doc, dataWith());
    assert.equal(page(doc), page(draw()));
  });
}

test('a hidden company leaves the hero pills too', () => {
  const names = (doc) => texts(doc, '.org-name');
  const before = names(draw());
  const after = names(draw((d) => { d.experience.items[0].hidden = true; }));
  assert.equal(after.length, before.length - 1);
  assert.ok(!after.includes('Saal.ai'));
});

test('a hidden project leaves the timeline and Selected Work, and nothing points at it', () => {
  const doc = draw((d) => { project(d, 'saal-audit-platform').hidden = true; });
  assert.equal(byId(doc, 'work-saal-audit-platform'), null);
  assert.ok(!page(doc).includes('#work-saal-audit-platform'));
});

test('education has a short name for its hero pill', () => {
  const doc = draw((d) => { d.education.items[0].shortName = 'KU'; });
  assert.ok(texts(doc, '.org-name').includes('KU'));
  assert.ok(byId(doc, 'path').textContent.includes(dataWith().education.items[0].institution));
});

test('the CV, its date, the portrait and the drawing can each be hidden', () => {
  assert.equal(draw((d) => { d.settings.cv.hidden = true; }).querySelector('.hero-cv'), null);
  const undated = draw((d) => { d.settings.cv.updatedHidden = true; });
  assert.ok(undated.querySelector('.cv-button'));
  assert.equal(undated.querySelector('[data-cv-updated]'), null);
  assert.equal(draw((d) => { d.profile.portrait.hidden = true; }).querySelector('.hero-coin'), null);
  const still = draw((d) => { d.profile.photoBack = { hidden: true }; });
  assert.ok(still.querySelector('.hero-portrait'));
  assert.equal(still.querySelector('.coin-flip'), null);
});

test('the drawing on the back can be replaced, and brings its own words', () => {
  const back = draw((d) => { d.profile.photoBack = { src: 'assets/photos/b.webp', alt: 'A sketch', width: 900, height: 900 }; }).querySelector('.coin-back');
  assert.deepEqual(['src', 'alt', 'width'].map((n) => back.getAttribute(n)), ['assets/photos/b.webp', 'A sketch', '900']);
});

test('a section switched off comes back when it is switched on', () => {
  const doc = draw((d) => { d.settings.sections.work.enabled = false; d.profile.nowBuilding.enabled = false; });
  assert.equal(byId(doc, 'work').hidden, true);
  assert.equal(doc.querySelector('[data-now-building]').hidden, true);
  drawInto(doc, dataWith());
  assert.equal(page(doc), page(draw()));
});

/* ---- Drawing again ---- */

test('drawing twice gives the page that drawing once gives', () => {
  const change = (d) => {
    d.settings.topBar = { hidden: true, logo: 'assets/logos/own.svg', name: '' };
    d.settings.sectionOrder = ['contact', 'work'];
    d.settings.labels = { skipLink: 'Skip' };
  };
  const doc = draw(change);
  const once = page(doc);
  drawInto(doc, dataWith(change));
  assert.equal(page(doc), once);
});

test('the CV date survives a redraw, and does not move to another CV', () => {
  const doc = draw();
  const hero = byId(doc, 'hero');
  hero.dataset.cvDate = '2026-12-01T10:00:00Z';
  hero.dataset.cvFile = dataWith().settings.cv.path;
  fillCvDate(doc);
  const slot = () => doc.querySelector('[data-cv-updated]');
  assert.equal(slot().hidden, false);
  assert.equal(slot().textContent, 'Updated 01 Dec 2026');
  drawInto(doc, dataWith());
  assert.equal(slot().textContent, 'Updated 01 Dec 2026');
  assert.equal(slot().querySelector('time').getAttribute('datetime'), '2026-12-01');
  drawInto(doc, dataWith((d) => { d.settings.cv.path = 'assets/other.pdf'; }));
  assert.equal(slot().hidden, true);
});

/* ---- Marks ---- */

const MARK = Object.assign((address) => ` data-e="${address}"`, { el: (el, address) => el.setAttribute('data-e', address) });
const marks = (doc) => doc.querySelectorAll('[data-e]').map((el) => el.getAttribute('data-e'));

/** Every block type once, and every optional field that draws something. */
function rich(d) {
  d.profile.nowBuilding.icon = 'globe';
  d.profile.links = [...profileLinks(d.profile), { label: 'X', heroText: 'Y', text: 'Z', url: 'https://example.com' }];
  const p = project(d, 'stmnt');
  p.blocks = [
    { type: 'description', content: 'a' }, { type: 'responsibility', content: 'b' }, { type: 'callout', content: 'c' },
    { type: 'metric', value: '1', label: 'd' }, { type: 'linked-artifact', label: 'e', url: '#x' }, { type: 'honor', content: 'f' },
    { type: 'thesis', title: 'g', link: '#x' }, { type: 'coursework', items: ['h'] }, { type: 'code', content: 'i' },
    { type: 'html', content: 'j' }, { type: 'image', src: 'assets/k.webp', alt: 'k', caption: 'l' },
    { type: 'benchmark', caption: 'm', unit: 'n', rows: [{ label: 'o', value: 'p' }] },
  ];
  d.education.items[0].linkItems = [{ label: 'q', url: '#x' }];
}

test('marking adds attributes and bare spans, and nothing a reader would see', () => {
  const plain = draw(rich);
  const marked = draw(rich, { mark: MARK });
  assert.equal(marked.body.textContent, plain.body.textContent);
  const bare = (doc) => doc.body.outerHTML.replace(/ data-e="[^"]*"/g, '').replace(/<span>([^<]*)<\/span>/g, '$1');
  const [a, b] = [bare(marked), bare(plain)];
  const at = [...a].findIndex((c, i) => c !== b[i]);
  assert.ok(a === b, `differs by more than marks at: ${a.slice(at - 80, at + 80)} | ${b.slice(at - 80, at + 80)}`);
});

test('the marker is gone after the call, even one that threw', () => {
  assert.throws(() => draw(rich, { mark: Object.assign(() => { throw new Error('stop'); }, { el() {} }) }), /stop/);
  assert.deepEqual(marks(draw(rich)), []);
});

test('every mark names a value in the data, or a field the schema declares', () => {
  for (const change of [undefined, rich]) {
    const data = dataWith(change);
    const site = normalizeSiteImages(structuredClone(data));
    const found = marks(draw(change, { mark: MARK }));
    assert.ok(found.length > 200, `only ${found.length}`);
    for (const address of new Set(found)) {
      const { collection, path, part } = parseAddress(address);
      if (part !== null) {
        assert.equal(typeof getIn(data[collection], path), 'string', address);
        continue;
      }
      const known = getIn(data[collection], path) !== undefined || getIn(site[collection], path) !== undefined || fieldAt(collection, path);
      const field = /\.blocks\[\d+\]\.icon$/.test(address);
      assert.ok(known || field, address);
    }
  }
});

test('marks cover the elements the editor offers', () => {
  const found = new Set(marks(draw(rich, { mark: MARK })));
  const wanted = [
    'settings.labels.skipLink', 'settings.topBar', 'settings.topBar.logo', 'profile.name', 'settings.nav', 'settings.nav[0]', 'settings.nav[0].label',
    'settings.labels.menuButton', 'settings.labels.themeSwitch', 'settings.labels.bannerClose', 'settings.labels.coinFlip', 'settings.labels.coinHint',
    'profile.nowBuilding', 'profile.nowBuilding.leadIn', 'profile.nowBuilding.title', 'profile.nowBuilding.text', 'profile.nowBuilding.textShort',
    'profile.nowBuilding.url', 'profile.nowBuilding.linkLabel', 'profile.nowBuilding.icon',
    'profile', 'profile.portrait', 'profile.photoBack', 'profile.nameArabic', 'profile.role', 'profile.tagline', 'profile.status', 'profile.location',
    'settings.cv', 'settings.cv.icon', 'settings.cv.path', 'settings.labels.downloadCv', 'settings.labels.cvUpdated', 'settings.labels.skillsLegend',
    'experience.items[0]', 'experience.items[0].shortName', 'experience.items[0].logo', 'experience.items[0].company', 'education.items[0].shortName',
    'profile.fields', 'profile.fields[0]', 'profile.fields[0].label', 'profile.tools', 'profile.tools[0]',
    'profile.links', 'profile.links[0]', 'profile.links[0].label', 'profile.links[0].heroText', 'profile.links[0].text', 'profile.links[0].icon',
    'summary.content#0', 'summary.content#1', ...SECTION_IDS.flatMap((id) => [`settings.sections.${id}`, `settings.sections.${id}.heading`]),
    'experience.items[0].roles[1]', 'experience.items[0].roles[1].title', 'experience.items[0].roles[1].startDate', 'experience.items[0].roles[1].displayDate',
    'experience.items[0].roles[0].bullets', 'experience.items[0].roles[0].bullets[0]', 'experience.items[0].roles[0].readMore',
    'experience.items[0].roles[0].readMore.label', 'experience.items[0].roles[0].readMore.icon', 'settings.labels.kindRole', 'settings.labels.kindEducation',
    'settings.labels.kindCertification', 'education.items[0].degree', 'education.items[0].institution', 'education.items[0].endDate', 'education.items[0].grade',
    'education.items[0].logo', 'education.items[0].images', 'education.items[0].images[0]', 'education.items[0].linkItems', 'education.items[0].linkItems[0].label',
    'milestones.items[0]', 'milestones.items[0].title', 'milestones.items[0].date', 'milestones.items[0].linkItems[0].label',
    'metrics.items', 'metrics.items[0]', 'metrics.items[0].value', 'metrics.items[0].label',
    'projects.items[0]', 'projects.items[0].title', 'projects.items[0].org', 'projects.items[0].displayDate', 'projects.items[0].tags', 'projects.items[0].tags[0]',
    'projects.items[0].links.items', 'projects.items[0].links.items[1]', 'projects.items[0].links.items[1].label', 'projects.items[0].links.items[1].icon',
    'projects.items[0].links.apps[1]', 'projects.items[0].links.apps[1].label', 'projects.items[0].links.apps[1].links[0]', 'projects.items[0].links.apps[1].links[0].icon',
    'projects.items[1].blocks[0]', 'projects.items[1].blocks[0].content', 'projects.items[1].blocks[1].content', 'projects.items[1].blocks[3].value',
    'projects.items[1].blocks[4].label', 'projects.items[1].blocks[4].icon', 'projects.items[1].blocks[6].title', 'settings.labels.thesis', 'settings.labels.method',
    'projects.items[1].blocks[7].items[0]', 'projects.items[1].blocks[10]', 'projects.items[1].blocks[10].caption',
    'projects.items[1].blocks[11].caption', 'projects.items[1].blocks[11].unit', 'projects.items[1].blocks[11].rows[0].value',
    'skills.categories[0]', 'skills.categories[0].name', 'skills.categories[0].items', 'skills.categories[0].items[1]', 'skills.categories[0].items[1].name', 'skills.categories[6].items[0].level',
  ];
  assert.deepEqual(wanted.filter((address) => !found.has(address)), []);
});

test('marks count places in the file, past what is hidden', () => {
  const found = marks(draw((d) => {
    d.projects.items[0].hidden = true;
    d.metrics.items[0].hidden = true;
    d.settings.nav[0].hidden = true;
    d.skills.categories[0].hidden = true;
  }, { mark: MARK }));
  for (const list of ['projects.items', 'metrics.items', 'settings.nav', 'skills.categories']) {
    assert.ok(!found.some((a) => a.startsWith(`${list}[0]`)), list);
    assert.ok(found.includes(`${list}[1]`), list);
  }
});

test('timeline entries and hero pills carry the address of their record', () => {
  const data = dataWith();
  const raw = { ...data };
  for (const entry of buildTimeline(data).flatMap((g) => g.entries)) {
    const { collection, path } = parseAddress(entry.address);
    const record = getIn(raw[collection], path);
    assert.ok([record.title, record.degree].includes(entry.title), entry.address);
  }
  for (const org of heroOrgs(data)) assert.ok(getIn(raw[parseAddress(org.address).collection], parseAddress(org.address).path));
});

/* ---- Boot scripts and headers ---- */

test('closing the banner by keyboard puts focus where the page still starts', () => {
  const close = (change) => {
    const doc = draw(change);
    const host = doc.querySelector('[data-now-building]');
    let click;
    host.addEventListener = (type, fn) => { click = fn; };
    doc.defaultView = { scrollY: 0, addEventListener() {} };
    host.querySelector('.now-card').getAnimations = () => [];
    initBanner(doc);
    click({ detail: 0, target: host.querySelector('.now-close') });
    return doc.activeElement;
  };
  assert.equal(close().className, 'nav-mark');
  assert.equal(close((d) => { d.settings.topBar = { hidden: true }; }).id, 'main');
  assert.equal(close((d) => { d.settings.topBar = { name: '', logo: '' }; }).id, 'main');
});

test('nothing under /assets/ may run a script, so an uploaded SVG opened by itself is inert', () => {
  const { headers } = JSON.parse(read('../vercel.json'));
  const rule = headers.find((h) => h.source === '/assets/(.*)\\.svg');
  assert.deepEqual(rule.headers, [{ key: 'Content-Security-Policy', value: "script-src 'none'; object-src 'none'" }]);
});
