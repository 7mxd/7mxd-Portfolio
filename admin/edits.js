/** What the editor does to the data, as plain operations on the store.
 *
 *  Each one is a single step of undo. The first change to a list of links that
 *  the page has been working out writes the whole list, so what was on the page
 *  stays on it and one undo takes the list away again.
 *
 *  Pure apart from the store it is given: no DOM, no network.
 */
import { formatAddress, parseAddress, setIn, paragraphsOf } from './address.js';
import { describe, valueAt, shownText, sameDate } from './describe.js';
import { newBlock } from './blocks-model.js';
import { deepEqual } from './lib.js';
import { datesText } from './shown-dates.js';
import { newRecordFor, placeRecord } from './timeline-edit.js';
import { SECTION_IDS, DEFAULT_HEADINGS, sectionOrder } from '../js/render.js';

// --- Something that arrives later ------------------------------------------------

/** Watches the numbered places in an address while a file is being prepared.
 *  `kept()` is false once another item may stand there: one was added, deleted
 *  or moved, or an undo did that. Editing the item in place keeps it. */
export function keepPlace(store, address) {
  const { collection, path } = parseAddress(address);
  const lists = path.flatMap((key, i) => (typeof key === 'number' ? [{ list: formatAddress(collection, path.slice(0, i)), index: key }] : []));
  const read = () => lists.map(({ list }) => valueAt(list, store.data) ?? []);
  let before = read();
  let kept = true;
  const stop = store.subscribe(() => {
    const now = read();
    kept &&= lists.every(({ index }, i) => {
      const [was, is] = [before[i], now[i]];
      return deepEqual(was[index], is[index])
        || (was.length === is.length && was.every((item, at) => at === index || deepEqual(item, is[at])));
    });
    before = now;
  });
  return { kept: () => kept, stop };
}

// --- One value ------------------------------------------------------------------

const LINK_LIST = /^(profile\.links|projects\.items\[\d+\]\.links\.items|projects\.items\[\d+\]\.links\.apps\[\d+\]\.links|.+?\.linkItems)(?=$|\[)/;

/** The list of links an address is in, when the page is still working it out. */
function workedOut(store, address) {
  const list = LINK_LIST.exec(address)?.[1];
  if (!list || store.get(list) !== undefined) return null;
  const depth = parseAddress(list).path.length;
  return { list, value: structuredClone(valueAt(list, store.data) ?? []), path: parseAddress(address).path.slice(depth) };
}

export function edit(store, address, value, options) {
  const found = workedOut(store, address);
  if (found && found.path.length) store.set(found.list, setIn(found.value, found.path, value), options);
  else store.set(address, value, options);
}

export function insert(store, list, index, value) {
  const found = workedOut(store, list);
  if (!found) return store.insert(list, index, value);
  const next = found.value.slice();
  next.splice(index, 0, value);
  store.set(list, next);
  return `${list}[${index}]`;
}

export function remove(store, address) {
  const found = workedOut(store, address);
  if (!found) return store.remove(address);
  return store.set(found.list, found.value.filter((_, i) => i !== found.path[0]));
}

function moveIn(store, list, from, to) {
  const found = workedOut(store, list);
  if (!found) return store.move(list, from, to);
  const next = found.value.slice();
  next.splice(to, 0, ...next.splice(from, 1));
  return store.set(list, next);
}

export function hide(store, address) {
  const d = describe(address, store.data);
  if (d?.hide) edit(store, d.hide.address, d.hide.value);
}

/** Put something hidden back. `at` is the exact switch when the list knows it. */
export function show(store, address, at) {
  if (at) { edit(store, at, undefined); return; }
  const d = describe(address, store.data);
  if (d?.hide) edit(store, d.hide.address, d.hide.shown);
}

// --- Order --------------------------------------------------------------------------

const listOf = (address) => address.replace(/(\[\d+\]|#\d+)$/, '');
const indexOf = (address) => Number(/(\d+)\]?$/.exec(address)[1]);
const itemsOf = (store, list) => (list === 'summary.content'
  ? paragraphsOf(store.data.summary?.content) : valueAt(list, store.data) ?? []);
const itemAt = (list, index) => (list === 'summary.content' ? `${list}#${index}` : `${list}[${index}]`);

/** Move something one place up (-1) or down (1). Returns where it is now. */
export function moveBy(store, address, by) {
  const d = describe(address, store.data);
  if (!d?.canMove || !(by < 0 ? d.before : d.after)) return address;
  if (d.section) {
    const order = [...sectionOrder(store.data.settings)];
    const from = order.indexOf(d.section);
    order.splice(from + by, 0, ...order.splice(from, 1));
    store.set('settings.sectionOrder', order);
    return address;
  }
  if (d.dated) {
    const group = [...sameDate(address, store.data)];
    const from = group.indexOf(address);
    group.splice(from + by, 0, ...group.splice(from, 1));
    store.batch('Moved', () => group.forEach((at, i) => store.set(`${at}.order`, i + 1)));
    return address;
  }
  const items = itemsOf(store, d.list);
  const from = indexOf(address);
  let to = from + by;
  // Past anything that is not on the page, or the move would look like nothing.
  while (items[to]?.hidden) to += by;
  if (to < 0 || to >= items.length) return address;
  moveIn(store, d.list, from, to);
  return itemAt(d.list, to);
}

/** Bold skills lead their group, so a change of weight is also a move. */
export function setBold(store, address, on) {
  const list = listOf(address);
  const items = structuredClone(store.get(list));
  const [item] = items.splice(indexOf(address), 1);
  if (on) item.primary = true;
  else delete item.primary;
  const to = items.filter((other) => other.primary).length;
  items.splice(to, 0, item);
  store.set(list, items);
  return `${list}[${to}]`;
}

export function matchMenu(store) {
  const order = sectionOrder(store.data.settings);
  const nav = structuredClone(store.data.settings.nav ?? []);
  store.set('settings.nav', nav.map((item, i) => [item, order.indexOf(item.id), i])
    .sort((a, b) => a[1] - b[1] || a[2] - b[2]).map(([item]) => item));
}

// --- New things ---------------------------------------------------------------------

/** The words a new item starts with. Publishing says so when they are still there. */
const STARTERS = { bullet: 'New bullet', paragraph: 'New paragraph', tag: 'New tag', tool: 'New tool', course: 'New course' };
const NEW_WORDS = /^New (bullet|paragraph|tag|tool|course|field|link|number|skill|skill group|app|entry|role|project|organisation|item|menu item|text|heading|row)$/;

const pruned = (value) => {
  if (Array.isArray(value)) return value;
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, pruned(v)]).filter(([, v]) => v !== '' && v != null
    && v !== false && !(typeof v === 'object' && !Object.keys(v).length)));
};

function uniqueId(base, data) {
  const taken = new Set(['experience', 'education', 'projects', 'milestones'].flatMap((name) => (data[name]?.items ?? [])
    .flatMap((r) => [r.id, ...(r.roles ?? []).map((role) => role.id)])));
  let id = base;
  for (let n = 2; taken.has(id); n += 1) id = `${base}-${n}`;
  return id;
}

export const month = (now) => `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;

function blockFor(registry, type) {
  const block = pruned(newBlock(registry, type));
  const words = { content: 'New text' };
  for (const field of registry[type]?.fields ?? []) {
    if (field.name === 'rows') block.rows = [{ label: 'New row', value: '0' }];
    else if (field.name === 'items') block.items = [STARTERS.course];
    else if (field.required && field.type !== 'image' && block[field.name] === undefined) {
      block[field.name] = field.name === 'value' ? '0' : field.name === 'link' || field.name === 'url' ? '' : words[field.name] ?? 'New item';
    }
  }
  return block;
}

/** Add one thing to a list and return its address. `make` is what describe()
 *  offered. Photos bring the picture that was just picked. */
export function addTo(store, { list, make, kindKey }, { type, registry, photo, index, now = new Date() } = {}) {
  const at = index ?? itemsOf(store, list).length;
  const put = (value) => insert(store, list, at, value);
  if (STARTERS[make]) return put(STARTERS[make]);
  if (make === 'photo') return put(photo);
  if (make === 'block') return put({ ...blockFor(registry, type), ...photo });
  if (make === 'nav') {
    const used = new Set((store.data.settings.nav ?? []).map((item) => item.id));
    const id = SECTION_IDS.find((s) => !used.has(s)) ?? SECTION_IDS[0];
    return put({ id, label: store.data.settings.sections?.[id]?.heading || DEFAULT_HEADINGS[id] });
  }
  if (make === 'skill') {
    return put({ name: 'New skill' });
  }
  const simple = {
    pill: { label: 'New field' }, link: { label: 'New link' }, metric: { value: '0', label: 'New number' }, row: { label: 'New row', value: '0' },
    group: { name: 'New skill group', type: 'tags', items: [{ name: 'New skill' }] },
    app: { label: 'New app', links: [{ label: 'App Store', url: 'https://apps.apple.com/' }] },
  }[make];
  if (simple) return put(simple);

  const title = { role: 'New role', work: 'New project' }[make] ?? (kindKey === 'job' ? 'New role' : kindKey === 'project' ? 'New project' : 'New entry');
  const key = { role: 'job', work: 'project' }[make] ?? kindKey;
  const date = month(now);
  const seed = { id: uniqueId(title.toLowerCase().replace(/ /g, '-'), store.data),
    ...(key === 'education' ? { degree: title, institution: 'New organisation', startDate: date, endDate: date }
      : ['job', 'project'].includes(key) ? { title, startDate: date } : { title, date }) };
  if (seed.startDate) seed.displayDate = datesText(key, seed);
  const record = pruned(newRecordFor(key, seed));
  if (make === 'work') delete record.timeline;
  if (make === 'role') return put(record);
  if (key === 'job') {
    // A role needs a company around it, and placeRecord knows its shape.
    const shell = { experience: { items: [] } };
    placeRecord('job', record, shell);
    const company = { ...pruned(shell.experience.items[0]), company: 'New organisation', id: uniqueId('new-organisation', store.data), roles: [record] };
    return `${put(company)}.roles[0]`;
  }
  return put(record);
}

// --- Text as it is typed ------------------------------------------------------------

/** What a line of text may hold. The page draws everything here on one line, so
 *  a new line becomes a space. Everything else a person typed stays: marks that
 *  set the direction, emoji, and angle brackets, which the page escapes. */
export function cleanText(text, original = '') {
  let out = String(text).replace(/\r\n?|[\n\t\v\f\u2028\u2029]/g, ' ');
  if (!String(original).includes('\u00a0')) out = out.replace(/\u00a0/g, ' ');
  return out.replace(/[\u0000-\u001f\u007f-\u009f]/g, '');
}
const cleanLines = (text) => String(text).replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '');

/** One spell of typing into one value. Every letter reaches the store, so the
 *  draft is never behind, and the whole spell is one undo.
 *
 *  `rule` is `{ address, required, keepEmpty, item, multiline }` from describe. */
export function createTextSession(store, rule) {
  const { address, required, keepEmpty, item, lines } = rule;
  const { collection } = parseAddress(address);
  const before = store.data[collection];
  const start = shownText(address, store.data);
  const own = valueAt(address, store.data);
  const key = `text:${address}`;
  let text = start;
  let open = true;

  const back = () => store.replace(collection, before, { step: key });
  const write = (value) => {
    if (value === start) back();
    else if (value.trim()) edit(store, address, value, { step: key });
    else if (keepEmpty) edit(store, address, '', { step: key });
    else if (!required && !item) edit(store, address, undefined, { step: key });
    // An item or a required value is not taken away letter by letter. That is
    // decided when the typing ends.
  };
  return {
    address,
    get text() { return text; },
    get open() { return open; },
    input(value) {
      if (!open) return;
      text = (lines ? cleanLines : cleanText)(value, start);
      write(text);
    },
    /** `{ changed, removed, refused }`. */
    commit() {
      if (!open) return {};
      open = false;
      const final = lines ? text.replace(/\s+$/, '') : text.trim();
      if (!final && start && required && !item) {
        back();
        store.endStep();
        return { refused: true };
      }
      if (!final && start && item) {
        back();
        store.endStep();
        remove(store, address);
        return { changed: true, removed: true };
      }
      if (text !== start) write(final);
      store.endStep();
      return { changed: valueAt(address, store.data) !== own };
    },
    cancel() {
      if (!open) return;
      open = false;
      if (text !== start) back();
      store.endStep();
    },
  };
}

// --- Checks before publishing ------------------------------------------------------------

/** Things that are allowed and probably not meant. */
export function loose(data) {
  const found = [];
  const say = (address, message) => found.push({ address, message });
  const walk = (value, address) => {
    if (typeof value === 'string') {
      if (NEW_WORDS.test(value)) say(address, `"${value}" has not been changed yet.`);
      return;
    }
    if (Array.isArray(value)) { value.forEach((item, i) => walk(item, `${address}[${i}]`)); return; }
    if (!value || typeof value !== 'object' || value.hidden === true) return;
    if (/\.(links|linkItems|items)\[\d+\]$/.test(address) && LINK_LIST.test(address) && !value.url && value.label) {
      say(address, `"${value.label}" has no address, so it is plain text and not a link.`);
    }
    for (const [key, item] of Object.entries(value)) walk(item, `${address}.${key}`);
  };
  for (const name of ['profile', 'summary', 'settings', 'education', 'experience', 'projects', 'milestones', 'metrics', 'skills']) {
    if (name === 'summary') paragraphsOf(data.summary?.content).forEach((p, i) => walk(p, `summary.content#${i}`));
    else walk(data[name], name);
  }
  return found;
}

/** The letters each name font on the page was cut to. test/admin-editor.test.js
 *  compares them with the font links in index.html. */
export const FONT_LETTERS = { latin: 'Ahmed lawiR', arabic: 'أحمد علوي رضي علوم البيانات وتطوير فول ستاك' };

/** The letters in `text` its font does not have, each once. */
export function lettersOutside(text, font) {
  const has = new Set(FONT_LETTERS[font] ?? '');
  return font ? [...new Set(String(text ?? ''))].filter((letter) => !has.has(letter) && letter.trim()) : [];
}
/** What to say about them, or ''. */
export function fontWarning(text, font) {
  const outside = lettersOutside(text, font);
  return outside.length ? `${outside.map((letter) => `"${letter}"`).join(', ')} ${outside.length > 1 ? 'are' : 'is'} not in the font used here, so ${outside.length > 1 ? 'they' : 'it'} will look different.` : '';
}

// --- For the page -----------------------------------------------------------------------------

/** The data as the page can draw it. The site refuses a photo without alt text,
 *  which is right for the site and wrong while the text is still being typed.
 *  A photo without a file is hidden, not taken out: the ones after it are known
 *  by their number. */
export function forPage(data) {
  const isEmptyPhoto = (v) => v && typeof v === 'object' && 'alt' in v && !v.src && !('type' in v);
  const fix = (value) => {
    if (Array.isArray(value)) return value.map((v) => (isEmptyPhoto(v) ? { src: 'data:,', alt: 'Photo', hidden: true } : fix(v)));
    if (!value || typeof value !== 'object') return value;
    const out = Object.fromEntries(Object.entries(value).map(([k, v]) => [k, fix(v)]));
    if (typeof out.src === 'string' && out.src && !String(out.alt ?? '').trim()) out.alt = 'Photo';
    return out;
  };
  const out = fix(data);
  for (const key of ['portrait', 'photoBack']) if (out.profile?.[key] && !out.profile[key].src) delete out.profile[key];
  return out;
}

