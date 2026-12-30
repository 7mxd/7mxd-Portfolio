// The fields the visual editor writes. admin/forms-model.js rebuilds every file
// from the schema alone, so a field missing here is deleted on the next save.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getCollection } from '../admin/schema.js';
import { buildFormModel, modelToData } from '../admin/forms-model.js';

const roundTrip = (name, data) => {
  const collection = getCollection(name);
  return modelToData(collection, buildFormModel(collection, data));
};
const same = (name, data) => assert.deepEqual(roundTrip(name, data), data);

const linkItems = [{ label: 'Site', url: 'https://x.y', icon: 'globe', hidden: true }];
const readMore = { label: 'See it', icon: 'none', hidden: true };

test('every new profile field survives a save', () => {
  same('profile', {
    name: 'A',
    nowBuilding: { enabled: true, leadIn: 'Now shipping:', title: 'T', linkLabel: 'Get it', icon: 'apple', url: 'https://x.y' },
    links: [{ label: 'Email', text: 'a@b.c', heroText: 'a@b.c', url: 'mailto:a@b.c', icon: 'mail', hidden: true }],
    portrait: { src: 'a.jpg', alt: 'A', width: 1, height: 2, hidden: true },
    photoBack: { src: 'b.png', srcSmall: 'c.png', alt: 'B', caption: 'C', width: 1, height: 2, widthSmall: 1, hidden: true },
  });
});

test('every new settings field survives a save', () => {
  const ids = ['about', 'path', 'numbers', 'work', 'skills', 'contact'];
  const keys = ['skipLink', 'menuButton', 'themeSwitch', 'bannerClose', 'coinHint', 'coinFlip',
    'downloadCv', 'cvUpdated', 'skillsLegend', 'readMore', 'kindRole', 'kindEducation', 'kindProject',
    'kindCertification', 'kindAward', 'kindVolunteering', 'thesis', 'method'];
  same('settings', {
    cv: { path: 'a.pdf', downloadName: 'b.pdf', icon: 'none', hidden: true, updatedHidden: true },
    siteTitle: 'S',
    meta: { title: 'T', description: 'D', url: 'https://x.y', descriptionOwn: true },
    topBar: { hidden: true, name: 'N', logo: 'assets/l.png' },
    nav: [{ id: 'work', label: 'Work', hidden: true }],
    sectionOrder: ids.slice().reverse(),
    sections: Object.fromEntries(ids.map((id) => [id, { enabled: true, heading: `H ${id}` }])),
    labels: Object.fromEntries(keys.map((key) => [key, `L ${key}`])),
  });
});

test('every new record field survives a save', () => {
  same('education', { items: [{ id: 'e', institution: 'I', shortName: 'S', linkItems, hidden: true }] });
  same('experience', { items: [{ company: 'C', hidden: true,
    roles: [{ id: 'r', title: 'T', linkItems, readMore, hidden: true }] }] });
  same('projects', { items: [{ id: 'p', title: 'T', readMore, hidden: true, links: {
    items: [{ label: 'L', url: 'https://x.y', icon: 'globe', hidden: true, workOnly: true }],
    apps: [{ label: 'A', links: [{ label: 'App Store', url: 'https://x.y', icon: 'apple' }] }] } }] });
  same('milestones', { items: [{ id: 'm', date: '2026-01', title: 'T', linkItems, readMore, hidden: true }] });
  same('metrics', { items: [{ value: '1', label: 'L', hidden: true }] });
  same('skills', { categories: [{ name: 'N', items: [{ name: 'I' }], hidden: true }] });
});

test('a missing value stays missing, and an empty one is kept as "show nothing"', () => {
  same('profile', { name: 'A', nowBuilding: { title: 'T' } });
  same('profile', { name: 'A', nowBuilding: { leadIn: '', title: 'T', linkLabel: '' } });
  same('settings', { siteTitle: 'S', topBar: { name: '', logo: '' }, sections: { about: { heading: '' } }, labels: { readMore: '' } });
});

test('an emptied link list is kept, so today\'s links do not come back', () => {
  same('profile', { name: 'A', links: [] });
  same('projects', { items: [{ id: 'p', title: 'T', links: { github: 'https://x.y', items: [] } }] });
  same('education', { items: [{ id: 'e', institution: 'I', linkItems: [] }] });
  assert.ok(!('links' in roundTrip('profile', { name: 'A' })));
});

test('hidden is written only when it is true', () => {
  same('metrics', { items: [{ value: '1', label: 'L' }] });
  assert.deepEqual(roundTrip('metrics', { items: [{ value: '1', label: 'L', hidden: false }] }),
    { items: [{ value: '1', label: 'L' }] });
});

test('a yes/no the file never had is not written, and one it has stays as it was', () => {
  same('profile', { name: 'A', nowBuilding: { title: 'T' } });
  same('profile', { name: 'A', nowBuilding: { enabled: false, title: 'T' } });
  same('projects', { items: [{ id: 'p', title: 'T' }] });
  same('projects', { items: [{ id: 'p', title: 'T', timeline: false }] });
});

test('building a form model never shares blocks with the data it came from', () => {
  const data = { items: [{ id: 'p', title: 'T', blocks: [{ type: 'description', content: 'x' }] }] };
  buildFormModel(getCollection('projects'), data).items[0].blocks[0].content = 'y';
  assert.equal(data.items[0].blocks[0].content, 'x');
});

test('old link fields say what replaced them', () => {
  const find = (fields, name) => fields.find((f) => f.name === name);
  const contact = find(getCollection('profile').fields, 'contact').fields;
  for (const f of contact) assert.equal(f.replacedBy, 'links', f.name);
  const links = find(getCollection('projects').itemFields, 'links').fields;
  for (const name of ['ios', 'webapp', 'github', 'extra']) assert.equal(find(links, name).replacedBy, 'links', name);
  for (const name of ['ios', 'android']) assert.equal(find(find(links, 'apps').fields, name).replacedBy, 'links', name);
  assert.equal(find(getCollection('milestones').itemFields, 'link').replacedBy, 'links');
});
