import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { COLLECTIONS } from '../admin/schema.js';
import { diffChanges, sentence, revertChange, derivedDescription } from '../admin/changes.js';

const REAL = Object.fromEntries(COLLECTIONS.map((c) => [c.name,
  JSON.parse(readFileSync(new URL(`../${c.file}`, import.meta.url), 'utf8'))]));
const edit = (fn, from = REAL) => { const next = structuredClone(from); fn(next); return next; };
const said = (base, data) => diffChanges(base, data).map(sentence);
/** One change, which reverts to exactly the base. */
function single(fn, base = REAL) {
  const data = edit(fn, base);
  const changes = diffChanges(base, data);
  assert.equal(changes.length, 1, JSON.stringify(changes.map(sentence)));
  assert.deepEqual(revertChange(base, data, changes[0]), base);
  return changes[0];
}

test('nothing changed is no changes', () => {
  assert.deepEqual(diffChanges(REAL, structuredClone(REAL)), []);
});

test('the App Store example reads as the spec writes it', () => {
  const c = single((d) => { d.profile.nowBuilding.linkLabel = 'Get it on the App Store'; });
  assert.equal(sentence(c), 'Banner link label: "See it on GitHub" → "Get it on the App Store"');
  assert.equal(c.section, 'Banner');
  assert.equal(c.address, 'profile.nowBuilding.linkLabel');
  assert.equal(c.kind, 'edited');
});

test('an empty word is not the same as a missing one, except where the file cannot tell', () => {
  assert.equal(sentence(single((d) => { d.profile.nowBuilding.leadIn = ''; })), 'Banner words before the name: "Now building:" → nothing');
  assert.deepEqual(diffChanges(REAL, edit((d) => { d.profile.fields[0].lang = ''; d.projects.items[0].hidden = false; })), []);
});

test('on and off read as hidden and shown', () => {
  assert.equal(sentence(single((d) => { d.profile.nowBuilding.enabled = false; })), 'Banner: hidden');
  const c = single((d) => { d.settings.sections.skills.enabled = false; });
  assert.equal(sentence(c), 'Skills section: hidden');
  assert.equal(c.section, 'Skills');
  const title = REAL.projects.items[1].title;
  const hidden = single((d) => { d.projects.items[1].hidden = true; });
  assert.equal(sentence(hidden), `Project "${title}": hidden`);
  assert.equal(hidden.address, 'projects.items[1]');
  assert.equal(sentence(single((d) => { delete d.projects.items[1].hidden; }, edit((d) => { d.projects.items[1].hidden = true; }))),
    `Project "${title}": shown`);
  assert.equal(sentence(single((d) => { d.settings.cv = { ...d.settings.cv, updatedHidden: true }; })), '"Updated" date: hidden');
});

test('an entry added at the top is one change, not a rewrite of the rest', () => {
  const c = single((d) => { d.projects.items.unshift({ id: 'new', title: 'New' }); });
  assert.equal(sentence(c), 'Project "New": added');
  assert.equal(c.address, 'projects.items[0]');
});

test('an entry deleted from the middle comes back in its place', () => {
  const c = single((d) => { d.projects.items.splice(1, 1); });
  assert.equal(c.kind, 'deleted');
  assert.equal(c.before.id, REAL.projects.items[1].id);
});

test('two neighbours deleted come back in order, whichever is taken back first', () => {
  for (const order of [[0, 1], [1, 0]]) {
    let data = edit((d) => { d.projects.items.splice(0, 2); });
    const changes = diffChanges(REAL, data);
    assert.equal(changes.length, 2);
    for (const i of order) data = revertChange(REAL, data, changes[i]);
    assert.deepEqual(data, REAL);
  }
});

test('one entry moved is one change', () => {
  const c = single((d) => { d.projects.items.push(d.projects.items.shift()); });
  assert.equal(sentence(c), `Project "${REAL.projects.items[0].title}": moved`);
  assert.equal(c.address, `projects.items[${REAL.projects.items.length - 1}]`);
  single((d) => { d.projects.items.unshift(d.projects.items.pop()); });
  single((d) => { d.profile.tools.unshift(d.profile.tools.pop()); });
});

test('an entry both moved and edited is two changes, each taken back alone', () => {
  const data = edit((d) => { d.projects.items[0].title = 'Renamed'; d.projects.items.push(d.projects.items.shift()); });
  const changes = diffChanges(REAL, data);
  assert.deepEqual(changes.map((c) => c.kind).sort(), ['edited', 'moved']);
  const moved = revertChange(REAL, data, changes.find((c) => c.kind === 'moved'));
  assert.equal(moved.projects.items[0].title, 'Renamed');
  assert.deepEqual(diffChanges(REAL, moved).map((c) => c.kind), ['edited']);
});

test('taking one change back leaves the others', () => {
  const data = edit((d) => {
    d.profile.location = 'Elsewhere';
    d.projects.items.splice(1, 1);
    d.projects.items.unshift({ id: 'new', title: 'New' });
    d.profile.tools.push('Zig');
  });
  const changes = diffChanges(REAL, data);
  assert.equal(changes.length, 4);
  for (const c of changes) {
    const rest = diffChanges(REAL, revertChange(REAL, data, c));
    assert.deepEqual(rest.map((x) => x.id).sort(), changes.filter((x) => x.id !== c.id).map((x) => x.id).sort());
  }
});

test('a change read before later edits still takes back the right thing', () => {
  const data = edit((d) => { d.projects.items[2].title = 'X'; });
  const [c] = diffChanges(REAL, data);
  const later = edit((d) => { d.projects.items.unshift({ id: 'new', title: 'New' }); }, data);
  const back = revertChange(REAL, later, c);
  assert.equal(back.projects.items[3].title, REAL.projects.items[2].title);
  assert.equal(back.projects.items[0].id, 'new');
});

test('a role is named with its company', () => {
  const { company, roles } = REAL.experience.items[0];
  const c = single((d) => { d.experience.items[0].roles[0].displayDate = 'Later'; });
  assert.ok(c.label.startsWith(`${company}, ${roles[0].title}: Display date`), c.label);
  assert.equal(c.section, 'The path so far');
});

test('a link that was null goes back to null, not to an empty record', () => {
  const i = REAL.milestones.items.findIndex((m) => m.link === null);
  assert.ok(i >= 0, 'expected a milestone with "link": null');
  single((d) => { d.milestones.items[i].link = { url: 'https://x.y' }; });
});

test('new settings holders vanish when their only change is taken back', () => {
  assert.equal(sentence(single((d) => { d.settings.topBar = { name: 'Ahmed' }; })), 'Top bar: Name beside the logo: nothing → "Ahmed"');
  assert.match(sentence(single((d) => { d.settings.sections.work.heading = 'Work'; })), /^Selected work heading: .* → "Work"$/);
  single((d) => { d.settings.labels = { readMore: 'More' }; });
  assert.equal(single((d) => { d.settings.sectionOrder = ['work', 'about']; }).kind, 'moved');
});

test('a block and a bullet are edited one at a time', () => {
  const p = REAL.projects.items.findIndex((x) => x.blocks?.some((b) => b.content));
  const b = REAL.projects.items[p].blocks.findIndex((x) => x.content);
  const c = single((d) => { d.projects.items[p].blocks[b].content += ' More.'; });
  assert.equal(c.address, `projects.items[${p}].blocks[${b}].content`);
  assert.match(sentence(c), / More\."$/);
  const base = edit((d) => { d.experience.items[0].roles[0].bullets = ['one', 'two', 'three']; });
  assert.match(sentence(single((d) => { d.experience.items[0].roles[0].bullets[1] = '2'; }, base)), /: Bullet: "two" → "2"$/);
  single((d) => { d.experience.items[0].roles[0].bullets.splice(0, 1); }, base);
});

test('a description that only follows the role is not listed twice', () => {
  const follow = edit((d) => { d.profile.tagline = 'New tagline.'; d.settings.meta.description = derivedDescription(d.profile); });
  assert.deepEqual(diffChanges(REAL, follow).map((c) => c.address), ['profile.tagline']);
  const c = single((d) => { d.settings.meta.description = 'Mine'; d.settings.meta.descriptionOwn = true; });
  assert.equal(c.section, 'Search and sharing');
});

test('sentences never print a record as [object Object]', () => {
  const data = edit((d) => {
    d.profile.photoBack = { src: 'a.png', alt: 'A', width: 1, height: 1 };
    d.profile.links = [{ label: 'X', url: 'https://x.y' }];
    d.education.items[0].linkItems = [{ label: 'X', url: 'https://x.y' }];
    d.projects.items[0].links = { apps: [{ label: 'A' }] };
  });
  for (const line of said(REAL, data)) assert.doesNotMatch(line, /\[object|undefined/);
});

// The lists the page works out for itself come from js/render.js.
const page = await import('../js/render.js');
test('the first edit of a link list is one change, and taking it back leaves no list', { skip: !page.profileLinks }, () => {
  const derived = page.profileLinks(REAL.profile);
  assert.ok(derived.length > 1);
  assert.deepEqual(diffChanges(REAL, edit((d) => { d.profile.links = structuredClone(derived); })), []);
  const c = single((d) => { d.profile.links = structuredClone(derived); d.profile.links[0].url = 'https://x.y'; });
  assert.equal(c.kind, 'edited');
  assert.equal(c.section, 'Contact');
  assert.equal(single((d) => { d.profile.links = structuredClone(derived).slice(1); }).kind, 'deleted');
  assert.equal(single((d) => { d.profile.links = structuredClone(derived).reverse().slice(0, 1).concat(structuredClone(derived).slice(0, -1)); }).kind, 'moved');
});
test('a project\'s and an app\'s first link edit is one change', { skip: !page.projectLinks || !page.appLinks }, () => {
  const i = REAL.projects.items.findIndex((p) => page.projectLinks(p).length);
  single((d) => { const p = d.projects.items[i]; const list = structuredClone(page.projectLinks(p)); list[0].label = 'New words'; p.links = { ...p.links, items: list }; });
  const a = REAL.projects.items.findIndex((p) => p.links?.apps?.length);
  if (a !== -1) single((d) => { const app = d.projects.items[a].links.apps[0]; app.links = structuredClone(page.appLinks(app)); app.links[0].label = 'New words'; });
  single((d) => { d.experience.items[0].roles[0].linkItems = [{ label: 'X', url: 'https://x.y' }]; });
});

test('a new picture is one change: its sizes come with it and go back with it', () => {
  const picture = { src: 'assets/new-1600.jpg', srcSmall: 'assets/new-800.jpg', width: 1600, height: 900, widthSmall: 800 };
  const c = single((d) => { Object.assign(d.profile.portrait, picture); });
  assert.equal(c.address, 'profile.portrait.src');
  const both = edit((d) => { Object.assign(d.profile.portrait, picture, { alt: 'Another photo' }); });
  const [photo, alt] = diffChanges(REAL, both);
  assert.equal(diffChanges(REAL, both).length, 2);
  assert.equal(alt.address, 'profile.portrait.alt');
  assert.equal(revertChange(REAL, both, photo).profile.portrait.alt, 'Another photo');
  // A size changed on its own is still said.
  assert.equal(single((d) => { d.profile.portrait.width = 5; }).address, 'profile.portrait.width');
});
