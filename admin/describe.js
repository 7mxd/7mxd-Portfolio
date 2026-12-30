/** What every part of the page is, in words and in controls.
 *
 *  js/render.js marks each element it draws with the address of the value it
 *  comes from. `describe(address, data)` says what an address is called, what
 *  can be edited about it, what it sits inside, and what may be done to it. The
 *  panel, the outlines, the hidden list and the publish checks all read this,
 *  so an element behaves the same wherever it is reached from.
 *
 *  Pure: no DOM, no network. The answers follow from the data alone.
 */
import { parseAddress, getIn, paragraphsOf } from './address.js';
import { datesText, followsDates } from './shown-dates.js';
import { TIMELINE_KINDS } from './schema.js';
import { buildTimeline } from '../js/timeline.js';
import {
  DEFAULT_LABELS, DEFAULT_HEADINGS, SECTION_IDS, sectionOrder,
  profileLinks, projectLinks, appLinks, entryLinks,
} from '../js/render.js';

export const DATE_REASON = 'Sorted by date. Change the date to move it.';

/** The words only a screen reader hears. They are never empty. */
const SPOKEN = new Set(['skipLink', 'menuButton', 'themeSwitch', 'bannerClose', 'coinFlip']);

// --- The data as the page reads it --------------------------------------------

const views = new WeakMap();

/** The data with every list of links written out, whether or not it has been
 *  saved yet. Every index an address carries means something in here. */
export function viewOf(data) {
  if (views.has(data)) return views.get(data);
  const links = (record, kind) => ({ ...record, linkItems: entryLinks(record, kind) });
  const list = (file, change) => (file ? { ...file, items: (file.items ?? []).map(change) } : file);
  const view = {
    ...data,
    profile: data.profile && { ...data.profile, links: profileLinks(data.profile) },
    projects: list(data.projects, (p) => ({
      ...p,
      links: { ...p.links, items: projectLinks(p), apps: (p.links?.apps ?? []).map((app) => ({ ...app, links: appLinks(app) })) },
    })),
    experience: list(data.experience, (c) => ({ ...c, roles: (c.roles ?? []).map((r) => links(r, 'role')) })),
    education: list(data.education, (r) => links(r, 'education')),
    milestones: list(data.milestones, (r) => links(r, r.kind)),
  };
  views.set(data, view);
  return view;
}

export function valueAt(address, data) {
  const { collection, path, part } = parseAddress(address);
  const value = getIn(viewOf(data)[collection], path);
  return part === null ? value : paragraphsOf(value)[part];
}

/** An address as a reader sees it. */
export const displayUrl = (url) => String(url ?? '').replace(/^(mailto:|tel:|https?:\/\/(www\.)?)/i, '').replace(/\/+$/, '');

const isGithub = (url) => /^https?:\/\/(www\.)?github\.com\//i.test(url ?? '');

/** The words the page shows for a value the file does not have, or undefined
 *  when it shows nothing. */
export function defaultText(address, data) {
  const at = (a) => valueAt(a, data);
  const parent = address.replace(/\.[^.]+$/, '');
  if (address.startsWith('settings.labels.')) return DEFAULT_LABELS[address.slice(16)];
  const section = /^settings\.sections\.(\w+)\.heading$/.exec(address);
  if (section) return DEFAULT_HEADINGS[section[1]];
  if (address === 'settings.topBar.name') return at('profile.name');
  if (address === 'profile.nowBuilding.leadIn') return 'Now building:';
  if (address === 'profile.nowBuilding.linkLabel') return isGithub(at('profile.nowBuilding.url')) ? 'See it on GitHub' : 'See it';
  if (/^profile\.links\[\d+\]\.heroText$/.test(address)) return at(`${parent}.label`);
  if (/^profile\.links\[\d+\]\.text$/.test(address)) return displayUrl(at(`${parent}.url`));
  if (/^experience\.items\[\d+\]\.shortName$/.test(address)) return at(`${parent}.company`);
  if (/^education\.items\[\d+\]\.shortName$/.test(address)) return at(`${parent}.institution`);
  if (address.endsWith('.readMore.label')) {
    const record = at(address.slice(0, -15));
    const words = at('settings.labels.readMore') ?? DEFAULT_LABELS.readMore;
    if (address.startsWith('projects.')) return words && `${words} about this work`;
    const target = (data.projects?.items ?? []).find((p) => p.id === record?.workRef);
    if (target) return [words, target.title].filter(Boolean).join(': ');
    return words && `${words} about this work`;
  }
  return undefined;
}

/** What the page shows for an address: the saved words, or the usual ones. */
export function shownText(address, data) {
  const own = valueAt(address, data);
  if (own != null && !(address.startsWith('settings.labels.') && SPOKEN.has(address.slice(16)) && !String(own).trim())) {
    return typeof own === 'object' ? '' : String(own);
  }
  return String(defaultText(address, data) ?? '');
}

// --- Timeline order -------------------------------------------------------------

const timelines = new WeakMap();

export function timelineOf(data) {
  if (!timelines.has(data)) timelines.set(data, buildTimeline(viewOf(data)).flatMap((group) => group.entries));
  return timelines.get(data);
}

/** The entries that share this one's date. Only these can change places. */
export function sameDate(address, data) {
  const all = timelineOf(data);
  const own = all.find((e) => e.address === address);
  return own ? all.filter((e) => e.sortDate === own.sortDate).map((e) => e.address) : [];
}

// --- Naming ---------------------------------------------------------------------

const short = (text, max = 40) => {
  const flat = String(text ?? '').replace(/\s+/g, ' ').trim();
  return flat.length > max ? `${flat.slice(0, max - 1).trimEnd()}…` : flat;
};
const linkName = (link) => short(link?.label || link?.heroText || link?.text || displayUrl(link?.url), 30);
const sectionName = (id, data) => String(data.settings?.sections?.[id]?.heading || '').trim() || DEFAULT_HEADINGS[id];
const kindOf = (address, record) => {
  if (address.startsWith('experience.')) return 'job';
  if (address.startsWith('education.')) return 'education';
  if (address.startsWith('projects.')) return 'project';
  return record?.kind;
};
const kindName = (key) => TIMELINE_KINDS.find((k) => k.key === key)?.label ?? 'Entry';

const BLOCK_NAMES = {
  description: 'Text', benchmark: 'Table', image: 'Photo', code: 'Code', callout: 'Callout', html: 'Text',
  responsibility: 'Bullet', metric: 'Number', 'linked-artifact': 'Link', coursework: 'Coursework',
  thesis: 'Thesis', honor: 'Honour',
};

const LABEL_NAMES = {
  skipLink: 'Skip link', menuButton: 'Menu button', themeSwitch: 'Theme switch', bannerClose: 'Close button',
  coinHint: 'Hint under the photo', coinFlip: 'Turn button', downloadCv: 'CV button', cvUpdated: 'CV date',
  skillsLegend: 'Note under Skills', readMore: '"Read more" words', thesis: 'Thesis label', method: 'Method label',
};
const LABEL_KIND = { kindRole: 'Experience', kindEducation: 'Education', kindProject: 'Project',
  kindCertification: 'Certificate', kindAward: 'Award', kindVolunteering: 'Volunteering' };

// --- Pieces the rules share -------------------------------------------------------

const text = (address, label, extra) => ({ address, label, type: 'text', ...extra });
const date = (address, label, extra) => ({ address, label, type: 'date', ...extra });
/** Says whether the text follows the dates, and offers the way back when it does not. */
function shownDates(at, record, kind) {
  const follows = followsDates(kind, record ?? {});
  // A project has no end date to write the whole text from.
  const usual = follows || (kind === 'project' && record?.displayDate) ? '' : datesText(kind, record);
  return text(`${at}.displayDate`, 'Dates as shown', { usual: usual || undefined,
    hint: !follows && !record?.displayDate ? 'Not shown on the page.' : !follows ? 'Your own words. A change of dates leaves them as they are.'
      : kind === 'project' ? 'Follows the start date until you write your own.' : 'Follows the start and end until you write your own.' });
}
const flag = (address) => ({ address, value: true, shown: undefined });
const empty = (address) => ({ address, value: '', shown: undefined });
const photoFields = (at) => [
  { address: at, label: 'Photo', type: 'photo' },
  text(`${at}.alt`, 'Alt text', { hint: 'What the photo shows, for people who cannot see it.' }),
];
/** The label, address and icon of one link. The address is checked as typed. */
const linkFields = (at, { icon = `${at}.icon`, label = `${at}.label`, url = `${at}.url`, iconKind } = {}) => [
  text(label, 'Label', { keepEmpty: true }),
  { address: url, label: 'Address', type: 'url' },
  { address: icon, label: 'Icon', type: 'icon', urlAt: url, iconKind },
];
const add = (list, label, make, extra) => ({ list, label, make, ...extra });

/** Several link lists carry the same item. */
function linkRule(at, list, { data, parents, iconKind, fields = [], canHide = true, note, sharedWith, workOnly }) {
  const link = valueAt(at, data);
  const name = linkName(link);
  return {
    name: name ? `${name} link` : 'Link', crumb: name || 'Link', kind: 'link', parents, list, note, sharedWith,
    text: { address: `${at}.label`, keepEmpty: true },
    fields: [...linkFields(at, { iconKind }), ...fields,
      ...(workOnly ? [{ address: `${at}.workOnly`, label: 'Also show on the timeline', type: 'boolean', invert: true }] : [])],
    hide: canHide ? flag(`${at}.hidden`) : null, canDelete: true,
  };
}

const photosAdd = (at) => add(`${at}.images`, 'Add photo', 'photo');
const linksAdd = (list) => add(list, 'Add link', 'link');
const blocksAdd = (at, scope) => add(`${at}.blocks`, 'Add block', 'block', { scope });

// --- The rules ------------------------------------------------------------------

/** One entry on the timeline, whatever file it is in. */
function entryRule(at, data, { titleKey = 'title' } = {}) {
  const record = valueAt(at, data) ?? {};
  const kind = kindOf(at, record);
  const isRole = kind === 'job';
  const isProject = kind === 'project';
  const company = isRole ? at.replace(/\.roles\[\d+\]$/, '') : null;
  const group = sameDate(at, data);
  const onTimeline = !isProject || record.timeline === true;
  const field = (key, label, extra) => text(`${at}.${key}`, label, extra);
  const works = (data.projects?.items ?? []).map((p) => ({ value: p.id, label: p.title }));
  const dates = {
    job: [date(`${at}.startDate`, 'Start', { required: true }), date(`${at}.endDate`, 'End', { present: true })],
    education: [date(`${at}.startDate`, 'Start'), date(`${at}.endDate`, 'End', { required: true })],
    project: [date(`${at}.startDate`, 'Start', { required: onTimeline })],
  }[kind] ?? [date(`${at}.date`, 'Date', { required: true })];
  const org = isRole ? text(`${company}.company`, 'Company', { required: true })
    : kind === 'education' ? field('institution', 'Institution', { required: true }) : field('org', 'Organisation');
  return {
    name: short(record[titleKey]) || kindName(kind), crumb: short(record[titleKey], 28) || kindName(kind), kind: 'record', noun: isProject ? 'project' : 'entry',
    parents: [`settings.sections.${isProject ? 'work' : 'path'}`],
    fields: [
      field(titleKey, 'Title', { required: titleKey === 'title' }),
      org, ...dates,
      shownDates(at, record, kind),
      ...(kind === 'education' ? [field('grade', 'Note'), { address: `${at}.hero`, label: 'Show in the header', type: 'boolean' }] : []),
      ...(isRole || isProject || kind === 'education' ? [] : [field('note', 'Note', { multiline: true })]),
      ...(isProject ? [{ address: `${at}.timeline`, label: 'Show on the timeline', type: 'boolean' }]
        : kind === 'education' ? []
          : [{ address: `${at}.workRef`, label: '"Read more" goes to', type: 'select', options: [{ value: '', label: 'Nothing' }, ...works] }]),
    ].filter((f) => !(kind !== 'project' && f.address.endsWith('.displayDate') && !['job', 'education'].includes(kind))),
    hide: flag(`${at}.hidden`), canDelete: true,
    list: isProject ? 'projects.items' : null,
    dated: isProject ? null : group,
    note: isProject && onTimeline ? 'On the timeline it stays in date order.' : undefined,
    parts: [
      ...(isRole ? [company, `${company}.logo`] : kind === 'education' ? [`${at}.logo`] : []),
      ...(isRole ? [`${at}.bullets`] : isProject ? [...(onTimeline ? [`${at}.timelineBullets`] : []), `${at}.tags`] : []),
      ...(kind === 'education' ? [] : [`${at}.readMore`]),
      isProject ? `${at}.links.items` : `${at}.linkItems`,
      `${at}.images`,
    ],
    adds: [
      ...(isRole ? [add(`${at}.bullets`, 'Add bullet', 'bullet')] : []),
      ...(isProject && onTimeline ? [add(`${at}.timelineBullets`, 'Add timeline bullet', 'bullet')] : []),
      ...(isProject ? [add(`${at}.tags`, 'Add tag', 'tag')] : []),
      linksAdd(isProject ? `${at}.links.items` : `${at}.linkItems`),
      ...(isProject ? [add(`${at}.links.apps`, 'Add app', 'app')] : []),
      photosAdd(at),
      ...(['job', 'project', 'education'].includes(kind)
        ? [blocksAdd(at, { job: 'experience', project: 'project', education: 'education' }[kind])] : []),
      ...(isRole ? [add(`${company}.roles`, 'Add role here', 'role')] : []),
    ],
  };
}

const LIST_WORDS = {
  bullets: ['Bullets', 'Bullet', 'bullet'], timelineBullets: ['Timeline bullets', 'Bullet', 'bullet'],
  tags: ['Tags', 'Tag', 'tag'], images: ['Photos', 'Photo', 'photo'],
};

/** Each rule is a pattern, with [] for any index, and what it says. `at` is the
 *  address, `n` its indexes in order. */
const RULES = [
  // Top bar
  ['settings.topBar', () => ({ name: 'Top bar', kind: 'toggle', parents: [], fields: [], hide: flag('settings.topBar.hidden'),
    note: 'It stays at the top of the page.',
    parts: ['settings.topBar.logo', 'settings.topBar.name', 'settings.nav', 'settings.labels.skipLink', 'settings.labels.menuButton', 'settings.labels.themeSwitch'] })],
  ['settings.topBar.logo', (at) => ({ name: 'Logo', kind: 'image', parents: ['settings.topBar'],
    builtIn: 'assets/brand/logo-icon-72.png',
    fields: [{ address: at, label: 'Image', type: 'image' }], hide: empty(at),
    note: 'It links to the top of the page.' })],
  ['settings.topBar.name', (at, n, data) => ({ name: 'Name in the top bar', crumb: 'Name', kind: 'text', parents: ['settings.topBar'],
    text: { address: at, keepEmpty: true }, fields: [text(at, 'Name', { keepEmpty: true })], hide: empty(at), font: 'latin',
    actions: getIn(data.settings, ['topBar', 'name']) == null ? [] : [{ label: 'Use the same name everywhere', done: 'The top bar shows the shared name again.', address: at, value: undefined }] })],
  ['settings.nav', (at) => ({ name: 'Menu', kind: 'list', parents: ['settings.topBar'], fields: [],
    note: 'The scroll menu on the right edge shows the same items.', adds: [add(at, 'Add menu item', 'nav')], items: at })],
  ['settings.nav[]', (at, n, data) => ({ name: 'Menu item', crumb: short(valueAt(`${at}.label`, data)) || 'Item', kind: 'link',
    parents: ['settings.nav', 'settings.topBar'], list: 'settings.nav', text: { address: `${at}.label`, required: true },
    fields: [text(`${at}.label`, 'Label', { required: true }),
      { address: `${at}.id`, label: 'Goes to', type: 'select', options: SECTION_IDS.map((id) => ({ value: id, label: sectionName(id, data) })) }],
    hide: flag(`${at}.hidden`), canDelete: true, sharedWith: ['scroll menu'],
    note: data.settings?.sections?.[valueAt(`${at}.id`, data)]?.enabled === false ? 'Its section is hidden, so the page leaves this item out.' : undefined })],
  ['settings.nav[].label', (at) => ({ selectAs: up(at), text: { address: at, required: true } })],
  ['settings.labels.*', (at, n, data, key) => {
    const kind = LABEL_KIND[key];
    const base = { kind: 'text', text: { address: at, keepEmpty: !SPOKEN.has(key), required: SPOKEN.has(key) },
      fields: [text(at, SPOKEN.has(key) ? 'Spoken text' : 'Text', { keepEmpty: !SPOKEN.has(key), required: SPOKEN.has(key) })],
      hide: SPOKEN.has(key) ? null : empty(at), name: LABEL_NAMES[key] ?? key };
    if (kind) return { ...base, name: `"${kind}" label`, crumb: 'Label', parents: ['settings.sections.path'],
      hide: null, note: `This changes every ${kind} entry.` };
    const parents = {
      skipLink: ['settings.topBar'], menuButton: ['settings.topBar'], themeSwitch: ['settings.topBar'],
      bannerClose: ['profile.nowBuilding'], coinHint: ['profile.portrait', 'profile'], coinFlip: ['profile.portrait', 'profile'],
      downloadCv: ['settings.cv', 'profile'], cvUpdated: ['settings.cv', 'profile'], skillsLegend: ['settings.sections.skills'],
      readMore: ['settings.sections.path'], thesis: [], method: [] }[key] ?? [];
    const notes = { skipLink: 'People who use a keyboard need this link, so it cannot be hidden.',
      menuButton: 'Screen readers say this. The button shows an icon.',
      themeSwitch: 'Screen readers say this. The button shows an icon.',
      bannerClose: 'Screen readers say this. Visitors must be able to close the banner.',
      coinFlip: 'Screen readers say this.', readMore: 'This changes every "Read more" link without its own label.',
      thesis: 'This changes every thesis.', method: 'This changes every table.' };
    return { ...base, parents, note: notes[key], inline: !SPOKEN.has(key),
      ...(key === 'cvUpdated' ? { hide: flag('settings.cv.updatedHidden') } : {}),
      ...(key === 'downloadCv' ? { selectAs: 'settings.cv' } : {}) };
  }],

  // Banner
  ['profile.nowBuilding', (at) => ({ name: 'Banner', kind: 'section', parents: [], fields: [],
    hide: { address: `${at}.enabled`, value: false, shown: true }, note: 'It stays under the top bar.',
    parts: ['leadIn', 'title', 'text', 'textShort', 'url'].map((k) => `${at}.${k}`).concat('settings.labels.bannerClose') })],
  ['profile.nowBuilding.leadIn', (at) => ({ name: 'Words before the name', crumb: 'Lead-in', kind: 'text', parents: ['profile.nowBuilding'],
    text: { address: at, keepEmpty: true }, fields: [text(at, 'Text', { keepEmpty: true })], hide: empty(at) })],
  ['profile.nowBuilding.title', (at) => ({ name: 'Banner title', crumb: 'Title', kind: 'text', parents: ['profile.nowBuilding'],
    text: { address: at }, fields: [text(at, 'Text')], canDelete: true })],
  ['profile.nowBuilding.text', (at) => ({ name: 'Banner text', crumb: 'Text', kind: 'text', parents: ['profile.nowBuilding'],
    text: { address: at }, fields: [text(at, 'Text', { multiline: true }), text(`${at}Short`, 'Shorter text for phones', { multiline: true })], canDelete: true })],
  ['profile.nowBuilding.textShort', (at) => ({ name: 'Banner text on phones', crumb: 'Phone text', kind: 'text', parents: ['profile.nowBuilding'],
    text: { address: at }, fields: [text(at, 'Text', { multiline: true })], canDelete: true, note: 'Phones show this in place of the longer text.' })],
  ['profile.nowBuilding.url', (at) => ({ name: 'Banner link', crumb: 'Link', kind: 'link', parents: ['profile.nowBuilding'],
    text: { address: 'profile.nowBuilding.linkLabel', keepEmpty: true },
    fields: linkFields('profile.nowBuilding', { label: 'profile.nowBuilding.linkLabel' }), hide: flag('profile.nowBuilding.linkHidden') })],
  ['profile.nowBuilding.linkLabel', (at) => ({ selectAs: 'profile.nowBuilding.url', text: { address: at, keepEmpty: true } })],
  ['profile.nowBuilding.icon', () => ({ selectAs: 'profile.nowBuilding.url' })],

  // Header
  ['profile', () => ({ name: 'Header', kind: 'section', parents: [], fields: [],
    note: 'It always comes first.',
    parts: ['profile.portrait', 'profile.name', 'profile.nameArabic', 'profile.role', 'profile.tagline', 'profile.status', 'settings.cv',
      'profile.fields', 'profile.tools', 'profile.links'],
    adds: [add('profile.fields', 'Add field', 'pill'), add('profile.tools', 'Add tool', 'tool'), linksAdd('profile.links')] })],
  ['profile.portrait', (at) => ({ name: 'Photo', kind: 'image', parents: ['profile'], fields: photoFields(at), hide: flag(`${at}.hidden`),
    parts: ['profile.photoBack', 'settings.labels.coinHint', 'settings.labels.coinFlip'] })],
  ['profile.photoBack', (at) => ({ name: 'Drawing on the back', crumb: 'Back', kind: 'image', builtIn: 'assets/brand/portrait-back.webp', parents: ['profile.portrait', 'profile'],
    fields: photoFields(at), hide: flag(`${at}.hidden`), note: 'Without it the photo does not turn.' })],
  ['profile.name', (at, n, data) => {
    const own = getIn(data.settings, ['topBar', 'name']) != null;
    return { name: 'Name', kind: 'text', parents: ['profile'], text: { address: at, required: true }, font: 'latin',
      fields: [text(at, 'Name', { required: true })],
      sharedWith: [...(own || data.settings?.topBar?.hidden ? [] : ['top bar']), 'footer'],
      actions: own ? [] : [
        { label: 'Use a different name in the top bar', done: 'The top bar has its own name now.', address: 'settings.topBar.name', value: valueAt('profile.name', data), select: 'settings.topBar.name' },
        { label: 'Hide the name in the top bar', done: 'Name hidden in the top bar.', address: 'settings.topBar.name', value: '' }] };
  }],
  ['profile.nameArabic', (at) => ({ name: 'Arabic name', kind: 'text', parents: ['profile'], font: 'arabic',
    text: { address: at, dir: 'rtl' }, fields: [text(at, 'Arabic name', { dir: 'rtl' })], canDelete: true })],
  ...[['role', 'Role'], ['tagline', 'Tagline'], ['status', 'Availability'], ['location', 'Location']].map(([key, name]) => [`profile.${key}`,
    (at, n, data) => ({ name, kind: 'text', parents: [key === 'location' ? 'settings.sections.contact' : 'profile'],
      text: { address: at }, fields: [text(at, name, { multiline: key !== 'location' })], canDelete: true,
      sharedWith: ['role', 'tagline'].includes(key) && !data.settings?.meta?.descriptionOwn ? ['search description'] : undefined })]),
  ['settings.cv', (at, n, data) => ({ name: 'CV button', crumb: 'CV', kind: 'link', parents: ['profile'],
    text: { address: 'settings.labels.downloadCv', keepEmpty: true },
    fields: [text('settings.labels.downloadCv', 'Label', { keepEmpty: true }), { address: `${at}.path`, label: 'File', type: 'pdf' },
      text(`${at}.downloadName`, 'Name when saved'), { address: `${at}.icon`, label: 'Icon', type: 'icon', urlAt: `${at}.path`, usual: 'Download' }],
    hide: flag(`${at}.hidden`), parts: ['settings.labels.cvUpdated'] })],
  ['settings.cv.icon', () => ({ selectAs: 'settings.cv' })],
  ['settings.cv.path', () => ({ name: 'CV date', noun: 'date', kind: 'derived', parents: ['settings.cv', 'profile'], fields: [],
    note: 'This is when the CV file last changed.', goTo: 'settings.cv', goToLabel: 'Go to the CV',
    parts: ['settings.labels.cvUpdated'], hide: flag('settings.cv.updatedHidden') })],
  ['profile.fields', (at) => ({ name: 'Fields', kind: 'list', parents: ['profile'], fields: [], items: at, adds: [add(at, 'Add field', 'pill')] })],
  ['profile.fields[]', (at, n, data) => {
    const pill = valueAt(at, data);
    const arabic = pill?.lang === 'ar';
    return { name: 'Field', crumb: short(pill?.label ?? pill, 24) || 'Field', kind: 'text', parents: ['profile.fields', 'profile'], list: 'profile.fields',
      text: { address: `${at}.label`, required: true, dir: arabic ? 'rtl' : undefined }, font: arabic ? 'arabic' : undefined,
      fields: [text(`${at}.label`, 'Text', { required: true, dir: arabic ? 'rtl' : undefined }), text(`${at}.caption`, 'Small words above'),
        { address: `${at}.lang`, label: 'Written in Arabic', type: 'boolean', on: 'ar' }], canDelete: true };
  }],
  ['profile.fields[].label', (at) => ({ selectAs: up(at), text: { address: at, required: true } })],
  ['profile.fields[].caption', (at) => ({ selectAs: up(at), text: { address: at } })],
  ['profile.tools', (at) => ({ name: 'Tools', kind: 'list', parents: ['profile'], fields: [], items: at, adds: [add(at, 'Add tool', 'tool')] })],
  ['profile.tools[]', (at, n, data) => ({ name: 'Tool', crumb: short(valueAt(at, data)) || 'Tool', kind: 'text', parents: ['profile.tools', 'profile'], list: 'profile.tools',
    text: { address: at, required: true, item: true }, fields: [text(at, 'Text', { required: true })], canDelete: true })],
  ['profile.links', (at) => ({ name: 'Links', kind: 'list', parents: ['profile'], fields: [], items: at, adds: [linksAdd(at)],
    note: 'The header and Contact show the same list.' })],
  ['profile.links[]', (at, n, data) => {
    const rule = linkRule(at, 'profile.links', { data, parents: ['profile.links', 'profile'], note: 'The header and Contact show the same list.' });
    return { ...rule, fields: [text(`${at}.label`, 'Label', { keepEmpty: true }),
      text(`${at}.heroText`, 'Text in the header', { keepEmpty: true }), text(`${at}.text`, 'Text in Contact', { keepEmpty: true }),
      ...rule.fields.slice(1)] };
  }],
  ['profile.links[].*', (at) => ({ selectAs: up(at), text: /\.icon$/.test(at) ? undefined : { address: at, keepEmpty: true } })],

  // Sections
  ['settings.sections.*', (at, n, data, id) => ({
    name: `${sectionName(id, data)} section`, crumb: sectionName(id, data), kind: 'section', noun: 'section', parents: [],
    fields: [text(`${at}.heading`, 'Heading', { keepEmpty: true })],
    hide: { address: `${at}.enabled`, value: false, shown: true }, section: id,
    actions: menuDiffers(data) ? [{ label: 'Match the menu to this order', matchMenu: true }] : [],
    note: 'The menu keeps its own order.',
    parts: { skills: ['settings.labels.skillsLegend'], contact: ['profile.location', 'profile.links'] }[id] ?? [],
    adds: {
      about: [add('summary.content', 'Add paragraph', 'paragraph')],
      path: TIMELINE_KINDS.map((k) => add(`${k.collection}.items`, `Add ${k.label.toLowerCase()}`, 'entry', { kindKey: k.key })),
      numbers: [add('metrics.items', 'Add number', 'metric')],
      work: [add('projects.items', 'Add project', 'work')],
      skills: [add('skills.categories', 'Add skill group', 'group')],
      contact: [linksAdd('profile.links')],
    }[id],
  })],
  ['settings.sections.*.heading', (at) => ({ name: 'Section heading', crumb: 'Heading', kind: 'text', selectAs: undefined, headingOf: up(at),
    parents: [up(at)], text: { address: at, keepEmpty: true }, fields: [text(at, 'Text', { keepEmpty: true })],
    hide: { address: `${up(at)}.enabled`, value: false, shown: true, word: 'section' }, section: /sections\.(\w+)/.exec(at)[1] })],
  ['summary.content', (at) => ({ name: 'About text', crumb: 'About', kind: 'list', parents: ['settings.sections.about'], fields: [],
    adds: [add(at, 'Add paragraph', 'paragraph')] })],
  ['summary.content#', (at) => ({ name: 'Paragraph', kind: 'text', parents: ['settings.sections.about'], list: 'summary.content',
    text: { address: at, item: true }, fields: [text(at, 'Text', { multiline: true })], canDelete: true,
    adds: [add('summary.content', 'Add paragraph', 'paragraph')] })],

  // Timeline and projects
  ['experience.items[]', (at, n, data) => ({ name: 'Organisation', crumb: short(valueAt(`${at}.shortName`, data) || valueAt(`${at}.company`, data), 24) || 'Organisation',
    kind: 'record', parents: ['profile'], text: { address: `${at}.shortName` },
    fields: [text(`${at}.shortName`, 'Short name'), text(`${at}.company`, 'Full name', { required: true }), { address: `${at}.logo`, label: 'Logo', type: 'logo' }],
    hide: { address: `${at}.hero`, value: false, shown: true, word: 'in the header' },
    note: 'Its dates and its place follow the timeline.', parts: [`${at}.logo`, ...(valueAt(`${at}.roles`, data) ?? []).map((r, i) => `${at}.roles[${i}]`)],
    adds: [add(`${at}.roles`, 'Add role here', 'role')] })],
  ['experience.items[].company', (at) => ({ name: 'Organisation', crumb: 'Organisation', kind: 'text', parents: [up(at)],
    text: { address: at, required: true }, fields: [text(at, 'Name', { required: true })],
    note: 'Every role at this place shows this name.', parts: [`${up(at)}.logo`] })],
  ['experience.items[].shortName', (at) => ({ selectAs: up(at), text: { address: at } })],
  ['education.items[].shortName', (at) => ({ selectAs: up(at), text: { address: at } })],
  ...['experience.items[]', 'education.items[]'].map((record) => [`${record}.logo`, (at) => ({ name: 'Logo', kind: 'image', parents: [up(at)],
    fields: [{ address: at, label: 'Logo', type: 'logo' }], canDelete: true, sharedWith: undefined })]),
  ['experience.items[].roles[]', (at, n, data) => entryRule(at, data)],
  ['education.items[]', (at, n, data) => {
    const rule = entryRule(at, data, { titleKey: 'degree' });
    return { ...rule, fields: [...rule.fields.slice(0, 2), text(`${at}.shortName`, 'Short name in the header'), ...rule.fields.slice(2)] };
  }],
  ['projects.items[]', (at, n, data) => entryRule(at, data)],
  ['milestones.items[]', (at, n, data) => entryRule(at, data)],
  ...[
    ['experience.items[].roles[]', 'title', 'Title', true], ['education.items[]', 'degree', 'Title'], ['education.items[]', 'institution', 'Institution', true],
    ['education.items[]', 'grade', 'Note'], ['projects.items[]', 'title', 'Title', true], ['projects.items[]', 'org', 'Organisation'],
    ['milestones.items[]', 'title', 'Title', true], ['milestones.items[]', 'org', 'Organisation'], ['milestones.items[]', 'note', 'Note'],
  ].map(([record, key, name, required]) => [`${record}.${key}`, (at, n, data) => ({ name, kind: 'text', parents: [up(at)],
    text: { address: at, required }, fields: [text(at, name, { required, multiline: key === 'note' })], canDelete: !required,
    sharedWith: record.startsWith('projects') && valueAt(`${up(at)}.timeline`, data) === true ? ['timeline', 'Selected work'] : undefined })]),
  ...['experience.items[].roles[]', 'education.items[]', 'projects.items[]'].map((record) => [`${record}.displayDate`, (at, n, data) => ({
    name: 'Dates', kind: 'text', parents: [up(at)], text: { address: at },
    fields: [shownDates(up(at), valueAt(up(at), data), record.startsWith('exp') ? 'job' : record.startsWith('edu') ? 'education' : 'project'), date(`${up(at)}.startDate`, 'Start', {
      required: !record.startsWith('edu') && !(record.startsWith('projects') && valueAt(`${up(at)}.timeline`, data) !== true) }),
      ...(record.startsWith('projects') ? [] : [date(`${up(at)}.endDate`, 'End',
        { present: record.startsWith('exp'), required: record.startsWith('edu') })])],
    canDelete: true, note: 'The start and end place it on the timeline.' })]),
  ...['experience.items[].roles[].startDate', 'experience.items[].roles[].endDate', 'education.items[].startDate', 'education.items[].endDate',
    'projects.items[].startDate', 'milestones.items[].date'].map((pattern) => [pattern, (at, n, data) => ({
    name: 'Date', kind: 'derived', parents: [up(at)], fields: [], note: `Worked out from the dates of "${short(valueAt(`${up(at)}.${at.startsWith('education') ? 'degree' : 'title'}`, data))}".`,
    goTo: up(at), goToLabel: 'Go to its dates' })]),
  ['milestones.items[].kind', (at) => ({ name: 'Kind', kind: 'text', parents: [up(at)], fields: [text(at, 'Kind')], text: { address: at } })],

  // Links of an entry
  ...['experience.items[].roles[]', 'education.items[]', 'milestones.items[]'].flatMap((record) => [
    [`${record}.linkItems`, (at) => ({ name: 'Links', kind: 'list', parents: [up(at)], fields: [], items: at, adds: [linksAdd(at)] })],
    [`${record}.linkItems[]`, (at, n, data) => linkRule(at, listOf(at), { data, parents: [up(listOf(at))] })],
    [`${record}.linkItems[].*`, (at) => ({ selectAs: up(at), text: /\.icon$/.test(at) ? undefined : { address: at, keepEmpty: true } })],
  ]),
  ['projects.items[].links.items', (at) => ({ name: 'Links', kind: 'list', parents: [up(up(at))], fields: [], items: at,
    adds: [linksAdd(at), add(`${up(at)}.apps`, 'Add app', 'app')] })],
  ['projects.items[].links.items[]', (at, n, data) => linkRule(at, listOf(at), { data, parents: [`projects.items[${n[0]}]`], iconKind: 'project', workOnly: true,
    sharedWith: valueAt(`projects.items[${n[0]}].timeline`, data) === true && !valueAt(`${at}.workOnly`, data) ? ['timeline', 'Selected work'] : undefined })],
  ['projects.items[].links.items[].*', (at) => ({ selectAs: up(at), text: /\.icon$/.test(at) ? undefined : { address: at, keepEmpty: true } })],
  ['projects.items[].links.apps', (at) => ({ name: 'Apps', kind: 'list', parents: [up(up(at))], fields: [], items: at, adds: [add(at, 'Add app', 'app')] })],
  ['projects.items[].links.apps[]', (at, n, data) => ({ name: 'App', crumb: short(valueAt(`${at}.label`, data)) || 'App', kind: 'list', parents: [`projects.items[${n[0]}]`],
    list: listOf(at), items: `${at}.links`, text: { address: `${at}.label` }, fields: [text(`${at}.label`, 'App name')], canDelete: true,
    adds: [linksAdd(`${at}.links`)] })],
  ['projects.items[].links.apps[].label', (at) => ({ selectAs: up(at), text: { address: at } })],
  ['projects.items[].links.apps[].links[]', (at, n, data) => linkRule(at, listOf(at), { data, canHide: false,
    parents: [`projects.items[${n[0]}].links.apps[${n[1]}]`, `projects.items[${n[0]}]`] })],
  ['projects.items[].links.apps[].links[].*', (at) => ({ selectAs: up(at) })],
  ...['experience.items[].roles[]', 'projects.items[]', 'milestones.items[]'].flatMap((record) => [
    [`${record}.readMore`, (at, n, data) => ({ name: '"Read more" link', crumb: 'Read more', kind: 'link', parents: [up(at)],
      text: { address: `${at}.label`, keepEmpty: true },
      fields: [text(`${at}.label`, 'Label', { keepEmpty: true }),
        ...(record.startsWith('projects') ? [] : [{ address: `${up(at)}.workRef`, label: 'Goes to', type: 'select',
          options: [{ value: '', label: 'Nothing' }, ...(data.projects?.items ?? []).map((p) => ({ value: p.id, label: p.title }))] }]),
        { address: `${at}.icon`, label: 'Icon', type: 'icon', url: '#' }],
      hide: flag(`${at}.hidden`), note: record.startsWith('projects') ? 'It goes to this project in Selected work.' : undefined })],
    [`${record}.readMore.*`, (at) => ({ selectAs: up(at), text: /\.icon$/.test(at) ? undefined : { address: at, keepEmpty: true } })],
  ]),

  // Lists of short text and photos
  ...[['experience.items[].roles[]', 'bullets'], ['projects.items[]', 'timelineBullets'], ['projects.items[]', 'tags']].flatMap(([record, key]) => [
    [`${record}.${key}`, (at) => ({ name: LIST_WORDS[key][0], kind: 'list', parents: [up(at)], fields: [], items: at,
      adds: [add(at, `Add ${LIST_WORDS[key][2]}`, LIST_WORDS[key][2])] })],
    [`${record}.${key}[]`, (at) => ({ name: LIST_WORDS[key][1], kind: 'text', parents: [up(listOf(at))], list: listOf(at),
      text: { address: at, item: true }, fields: [text(at, 'Text', { multiline: key !== 'tags' })], canDelete: true,
      adds: [add(listOf(at), `Add ${LIST_WORDS[key][2]}`, LIST_WORDS[key][2])] })],
  ]),
  ...['experience.items[].roles[]', 'education.items[]', 'projects.items[]', 'milestones.items[]'].flatMap((record) => [
    [`${record}.images`, (at) => ({ name: 'Photos', kind: 'list', parents: [up(at)], fields: [], items: at, adds: [add(at, 'Add photo', 'photo')] })],
    [`${record}.images[]`, (at) => ({ name: 'Photo', kind: 'image', parents: [up(listOf(at))], list: listOf(at),
      fields: [...photoFields(at), text(`${at}.caption`, 'Caption')], canDelete: true, adds: [add(listOf(at), 'Add photo', 'photo')] })],
    [`${record}.images[].caption`, (at) => ({ selectAs: up(at), text: { address: at } })],
    [`${record}.blocks`, (at) => ({ name: 'Blocks', kind: 'list', parents: [up(at)], fields: [], items: at })],
    [`${record}.blocks[]`, (at, n, data) => blockRule(at, valueAt(at, data))],
    [`${record}.blocks[].**`, (at, n, data) => blockPartRule(at, data)],
  ]),

  // Numbers, skills
  ['metrics.items', (at) => ({ name: 'Numbers', kind: 'list', parents: ['settings.sections.numbers'], fields: [], items: at, adds: [add(at, 'Add number', 'metric')] })],
  ['metrics.items[]', (at, n, data) => ({ name: 'Number', crumb: short(valueAt(`${at}.value`, data)) || 'Number', kind: 'record', parents: ['settings.sections.numbers'], list: 'metrics.items',
    fields: [text(`${at}.value`, 'Number', { required: true }), text(`${at}.label`, 'What it counts', { required: true })],
    hide: flag(`${at}.hidden`), canDelete: true })],
  ['metrics.items[].*', (at) => ({ selectAs: up(at), text: { address: at, required: true } })],
  ['skills.categories[]', (at, n, data) => ({ name: 'Skill group', crumb: short(valueAt(`${at}.name`, data)) || 'Group', kind: 'record', parents: ['settings.sections.skills'], list: 'skills.categories',
    items: `${at}.items`, fields: [text(`${at}.name`, 'Name', { required: true })], hide: flag(`${at}.hidden`), canDelete: true,
    adds: [add(`${at}.items`, 'Add skill', 'skill')] })],
  ['skills.categories[].name', (at) => ({ selectAs: up(at), text: { address: at, required: true } })],
  ['skills.categories[].items', (at) => ({ name: 'Skills', kind: 'list', parents: [up(at), 'settings.sections.skills'], fields: [], items: at, adds: [add(at, 'Add skill', 'skill')] })],
  ['skills.categories[].items[]', (at, n, data) => ({ name: 'Skill', crumb: short(valueAt(`${at}.name`, data)) || 'Skill', kind: 'text',
    parents: [up(listOf(at)), 'settings.sections.skills'], list: listOf(at), text: { address: `${at}.name`, required: true },
    fields: [text(`${at}.name`, 'Text', { required: true }),
      ...(valueAt(`${up(listOf(at))}.type`, data) === 'languages' ? [text(`${at}.level`, 'Level')] : []),
      { address: `${at}.primary`, label: 'Bold', type: 'boolean', bold: true }],
    canDelete: true, note: 'Bold skills come first in their group.', adds: [add(listOf(at), 'Add skill', 'skill')] })],
  ['skills.categories[].items[].*', (at) => ({ selectAs: up(at), text: { address: at, required: at.endsWith('.name') } })],
];

/** The address one step up: `a.b[1].c` → `a.b[1]`. */
function up(address) { return address.replace(/(\.[^.[\]#]+|\[\d+\]|#\d+)$/, ''); }
/** The list an item is in. */
function listOf(address) { return address.replace(/(\[\d+\]|#\d+)$/, ''); }

function menuDiffers(data) {
  const ids = (data.settings?.nav ?? []).map((item) => item.id).filter((id) => SECTION_IDS.includes(id));
  const order = sectionOrder(data.settings);
  return ids.some((id, i) => i > 0 && order.indexOf(id) < order.indexOf(ids[i - 1]));
}

// --- Content blocks ----------------------------------------------------------------

const BLOCK_FIELDS = {
  description: (at) => [text(`${at}.content`, 'Text', { multiline: true })],
  code: (at) => [text(`${at}.content`, 'Code', { multiline: true, code: true })],
  html: (at) => [text(`${at}.content`, 'Text', { multiline: true })],
  callout: (at) => [text(`${at}.content`, 'Text', { multiline: true }), { address: `${at}.tone`, label: 'Tone', type: 'select',
    options: [{ value: 'note', label: 'Note' }, { value: 'tip', label: 'Tip' }, { value: 'warning', label: 'Warning' }] }],
  responsibility: (at) => [text(`${at}.content`, 'Text', { multiline: true })],
  honor: (at) => [text(`${at}.content`, 'Text', { multiline: true })],
  metric: (at) => [text(`${at}.value`, 'Number'), text(`${at}.label`, 'What it counts')],
  'linked-artifact': (at) => linkFields(at),
  thesis: (at) => linkFields(at, { label: `${at}.title`, url: `${at}.link` }),
  coursework: () => [],
  benchmark: (at) => [text(`${at}.caption`, 'Caption'), text(`${at}.unit`, 'Unit')],
  image: (at) => [...photoFields(at), text(`${at}.caption`, 'Caption')],
};
/** Tested against data/blocks-registry.json, which declares the same fields. */
export const BLOCK_TYPES = Object.keys(BLOCK_FIELDS);
export const blockFields = (type, at = '') => BLOCK_FIELDS[type]?.(at) ?? [];

function blockRule(at, block) {
  const name = BLOCK_NAMES[block?.type] ?? 'Block';
  const list = { coursework: 'items', benchmark: 'rows' }[block?.type];
  const main = { metric: 'value', 'linked-artifact': 'label', thesis: 'title' }[block?.type] ?? 'content';
  return {
    name, kind: block?.type === 'image' ? 'image' : ['linked-artifact', 'thesis'].includes(block?.type) ? 'link' : list ? 'list' : 'text',
    parents: [up(listOf(at))], list: listOf(at), fields: blockFields(block?.type, at), canDelete: true,
    ...(list ? { items: `${at}.${list}`, adds: [add(`${at}.${list}`, block.type === 'benchmark' ? 'Add row' : 'Add course', block.type === 'benchmark' ? 'row' : 'course')] }
      : block?.type === 'image' ? {} : { text: { address: `${at}.${main}`, multiline: block?.type === 'code' } }),
    parts: { thesis: ['settings.labels.thesis'], benchmark: ['settings.labels.method'] }[block?.type],
  };
}

function blockPartRule(at, data) {
  const [, block, rest] = /^(.*\.blocks\[\d+\])\.(.+)$/.exec(at);
  const type = valueAt(`${block}.type`, data);
  if (/^items\[\d+\]$/.test(rest)) {
    return { name: 'Course', kind: 'text', parents: [block, up(listOf(block))], list: listOf(at), text: { address: at, item: true }, fields: [text(at, 'Text')], canDelete: true,
      adds: [add(listOf(at), 'Add course', 'course')] };
  }
  const row = /^(rows\[\d+\])(\.\w+)?$/.exec(rest);
  if (row) {
    const rowAt = `${block}.${row[1]}`;
    if (row[2]) return { selectAs: rowAt, text: { address: at } };
    return { name: 'Row', kind: 'record', parents: [block, up(listOf(block))], list: listOf(at), canDelete: true, adds: [add(listOf(at), 'Add row', 'row')],
      fields: [text(`${at}.label`, 'Method'), text(`${at}.value`, 'Value'), { address: `${at}.highlight`, label: 'This is my result', type: 'boolean' }] };
  }
  return { selectAs: block, text: rest === 'icon' ? undefined : { address: at, multiline: type === 'code' } };
}

// --- describe ------------------------------------------------------------------------

const compiled = RULES.map(([pattern, rule]) => [new RegExp(`^${pattern
  .replace(/[.]/g, '\\.').replace(/\[\]/g, '\\[(\\d+)\\]').replace(/#$/, '#(\\d+)')
  .replace(/\*\*/g, '.+').replace(/\*/g, '([A-Za-z]\\w*)')}$`), rule]);

const NONE = { parents: [], fields: [], parts: [], adds: [], actions: [] };

/** `{ address, name, crumb, kind, parents, text, fields, parts, adds, actions,
 *     items, list, canHide, hide, canDelete, canMove, moveBlockedBecause,
 *     sharedWith, note, goTo, selectAs }`, or null for something the page
 *  never marks.
 *
 *  `selectAs` is what a press on this part selects: the label inside a link
 *  selects the link, and `text` still says which words were pressed. */
export function describe(address, data) {
  for (const [pattern, rule] of compiled) {
    const match = pattern.exec(address);
    if (!match) continue;
    const captures = match.slice(1);
    const found = rule(address, captures.filter((c) => /^\d+$/.test(c)).map(Number), data, captures.find((c) => !/^\d+$/.test(c)));
    if (found.selectAs) {
      const owner = describe(found.selectAs, data);
      return owner && { ...owner, address: owner.address, stamped: address, selectAs: owner.address, text: found.text ?? null };
    }
    const result = { ...NONE, ...Object.fromEntries(Object.entries(found).filter(([, v]) => v !== undefined)), address, selectAs: address };
    result.crumb ??= result.name;
    result.text ??= null;
    result.hide ??= null;
    result.goTo ??= null;
    result.sharedWith ??= [];
    result.canDelete ??= false;
    result.canHide = Boolean(result.hide);
    return Object.assign(result, movement(result, data));
  }
  return null;
}

/** The part of the page a field can be changed on: its own, or the one above it
 *  whose panel has that field. Null for a field the page has no place for. */
export function holderOf(address, data) {
  const own = describe(address, data);
  if (own) return own;
  for (let at = address; (at = at.replace(/(\.[^.[]+|\[\d+\])$/, '')) && at.includes('.');) {
    const part = describe(at, data);
    if (part) return part.fields.some((field) => field.address === address) ? part : null;
  }
  return null;
}

/** How far this can go: `before` and `after` say whether there is a place. */
function movement({ address, list, dated, section }, data) {
  const at = (index, length) => ({ canMove: length > 1, before: index > 0, after: index < length - 1 });
  if (section) return at(sectionOrder(data.settings).indexOf(section), SECTION_IDS.length);
  if (dated) {
    if (dated.length > 1) return { ...at(dated.indexOf(address), dated.length), moveNote: 'Only entries with the same date can change places.' };
    return { canMove: false, moveBlockedBecause: DATE_REASON };
  }
  if (!list) return { canMove: false };
  const index = Number(/(\d+)\]?$/.exec(address)[1]);
  const items = list === 'summary.content' ? paragraphsOf(data.summary?.content) : valueAt(list, data) ?? [];
  // A hidden neighbour is not on the page, so a move passes over it.
  const there = items.map((item, i) => [item, i]).filter(([item, i]) => i === index || !item?.hidden);
  if (list.startsWith('skills.categories[')) {
    const group = there.filter(([item]) => Boolean(item?.primary) === Boolean(items[index]?.primary)).map(([, i]) => i);
    return at(group.indexOf(index), group.length);
  }
  return at(there.findIndex(([, i]) => i === index), there.length);
}

// --- What is hidden ---------------------------------------------------------------------

/** Everything taken off the page and still in the files. */
export function hiddenList(data) {
  const view = viewOf(data);
  const found = [];
  const check = (address) => {
    const d = describe(address, data);
    if (d?.hide && valueAt(d.hide.address, data) === d.hide.value) found.push({ address, name: hiddenName(d) });
  };
  ['settings.topBar', 'settings.topBar.logo', 'settings.topBar.name', 'profile.nowBuilding', 'profile.nowBuilding.leadIn',
    'profile.nowBuilding.url', 'profile.portrait', 'profile.photoBack', 'settings.cv', 'settings.labels.cvUpdated',
    'settings.labels.coinHint', 'settings.labels.skillsLegend',
    ...SECTION_IDS.map((id) => `settings.sections.${id}`)].forEach(check);
  const walk = (value, address) => {
    if (Array.isArray(value)) value.forEach((item, i) => walk(item, `${address}[${i}]`));
    else if (value && typeof value === 'object') {
      if (value.hidden === true && !found.some((f) => f.address === address)) {
        const d = describe(address, data);
        // A company has a switch of its own that takes its whole history off.
        if (d) found.push({ address, name: hiddenName(d), at: `${address}.hidden` });
      }
      if (value.hero === false && address.startsWith('experience.')) check(address);
      for (const [key, item] of Object.entries(value)) walk(item, `${address}.${key}`);
    }
  };
  for (const [collection, value] of Object.entries(view)) if (collection !== 'registry') walk(value, collection);
  return found;
}
const hiddenName = (d) => (d.hide?.word === 'in the header' ? `${d.crumb} ${d.hide.word}` : d.crumb !== d.name && !d.name.toLowerCase().includes(d.crumb.toLowerCase()) ? `${d.name}: ${d.crumb}` : d.name);
