/** What a draft changed, in words, and how to take one change back.
 *
 *  Records are matched by who they are, not where they are, so an entry added
 *  at the top is one change rather than a rewrite of everything below it.
 *  Labels come from admin/schema.js. Pure: no DOM, no network.
 */
import { COLLECTIONS } from './schema.js';
import { deepEqual } from './lib.js';
import { getIn, setIn, insertIn, formatAddress } from './address.js';
// Read through the namespace on purpose: the words and links the page falls
// back to are the renderer's to decide, and this file only repeats them.
import * as page from '../js/render.js';

/** The description search engines show, until one is written by hand. */
export function derivedDescription(profile) {
  return [profile?.role, profile?.tagline].filter(Boolean).join('. ');
}

export const CHANGE_SECTIONS = ['Banner', 'Header', 'About', 'The path so far', 'By the numbers',
  'Selected work', 'Skills', 'Contact', 'Top bar', 'Page', 'Fixed words', 'Search and sharing'];
const COLLECTION_SECTION = { profile: 'Header', summary: 'About', education: 'The path so far',
  experience: 'The path so far', milestones: 'The path so far', metrics: 'By the numbers',
  projects: 'Selected work', skills: 'Skills', settings: 'Page' };
const KEY_SECTION = {
  profile: { nowBuilding: 'Banner', links: 'Contact', contact: 'Contact' },
  settings: { cv: 'Header', siteTitle: 'Search and sharing', meta: 'Search and sharing', topBar: 'Top bar',
    nav: 'Top bar', sectionOrder: 'Page', labels: 'Fixed words' } };
const PAGE_SECTION = { about: 'About', path: 'The path so far', numbers: 'By the numbers',
  work: 'Selected work', skills: 'Skills', contact: 'Contact' };

const RECORD_NOUN = { education: 'Education', experience: 'Experience', projects: 'Project',
  skills: 'Skill group', milestones: 'Milestone', metrics: 'Number' };
const LIST_NOUN = { nav: 'Menu item', tools: 'Tool' };

// Fields of a content block. Their real labels are in data/blocks-registry.json,
// which is data the page loads rather than something this file can import.
const BLOCK_LABELS = { url: 'Address', content: 'Text', src: 'Image', srcSmall: 'Small image', alt: 'Alt text',
  widthSmall: 'Small width' };

const PHOTO_PARTS = ['srcSmall', 'width', 'height', 'widthSmall'];
const REVERT = Symbol('revert');

// --- Values -------------------------------------------------------------------

const EMPTY_TEXT = (v) => (v === '' || v == null ? undefined : v);

/** A value as a save would write it, so '' against missing is no change where
 *  the file cannot tell them apart. */
function settled(field, v) {
  if (field.keepEmpty) return v ?? undefined;
  if (field.type === 'boolean') return field.omitFalse && !v ? undefined : v ?? undefined;
  if (field.type === 'list' || field.type === 'blocks') return Array.isArray(v) && v.length ? v : undefined;
  return EMPTY_TEXT(v);
}

/** Today's words for a field the file does not have. */
function wordsFor(path, record) {
  const [collection, a, b, c] = path;
  if (collection === 'settings' && a === 'labels') return page.DEFAULT_LABELS?.[b];
  if (collection === 'settings' && a === 'sections' && c === 'heading') return page.DEFAULT_HEADINGS?.[b];
  if (collection === 'profile' && a === 'nowBuilding') {
    if (b === 'leadIn') return 'Now building:';
    if (b === 'linkLabel') return /^https?:\/\/(www\.)?github\.com\//i.test(record?.url ?? '') ? 'See it on GitHub' : 'See it';
  }
  if (path.at(-1) === 'icon') return 'Automatic';
  return undefined;
}

/** The links the page shows for a list nobody has edited yet. `record` is the
 *  nearest thing around the list: the profile, a project, an app, an entry. */
function derivedList(path, record) {
  if (!record) return undefined;
  const [collection] = path;
  const last = path.at(-1);
  // The renderer answers with the saved list when there is one, so ask it about
  // the record as it was before that list was saved.
  const without = (from, key) => { const { [key]: _, ...rest } = from ?? {}; return rest; };
  if (collection === 'projects' && last === 'items') {
    return page.projectLinks?.({ ...record, links: without(record.links, 'items') });
  }
  const bare = without(record, last);
  if (collection === 'profile' && last === 'links') return page.profileLinks?.(bare);
  if (collection === 'projects' && last === 'links') return page.appLinks?.(bare);
  if (last === 'linkItems') return page.entryLinks?.(bare, entryKind(path, record));
  return undefined;
}
const entryKind = ([collection], record) => (
  { experience: 'role', education: 'education', projects: 'project' }[collection] ?? record?.kind);

// --- Names --------------------------------------------------------------------

const excerpt = (text, max = 60) => {
  const flat = String(text).replace(/\s+/g, ' ').trim();
  return flat.length > max ? `${flat.slice(0, max - 1).trimEnd()}…` : flat;
};
const plain = (label) => String(label ?? '').replace(/\s*\(.*\)\s*$/, '');
const lowerFirst = (s) => (/^[A-Z][a-z]/.test(s) ? s[0].toLowerCase() + s.slice(1) : s);

function nameOf(item) {
  if (item == null || typeof item !== 'object') return excerpt(item ?? '');
  for (const key of ['title', 'company', 'institution', 'name', 'label', 'heroText', 'text', 'alt', 'content', 'caption', 'url', 'src', 'id', 'value', 'type']) {
    if (typeof item[key] === 'string' && item[key].trim()) return excerpt(item[key], 50);
  }
  return '';
}

function nounFor(field) {
  if (LIST_NOUN[field.name]) return LIST_NOUN[field.name];
  if (field.itemField) return field.itemField.label;
  if (field.type === 'blocks') return 'Block';
  return plain(field.label).replace(/ies$/, 'y').replace(/s$/, '');
}

const quoted = (noun, item) => {
  const name = nameOf(item);
  return name ? `${noun} "${name}"` : noun;
};

// --- Matching two versions of a list -------------------------------------------

const KEYS = ['title', 'company', 'institution', 'name', 'src', 'label', 'url', 'heroText', 'alt'];
const isRecord = (v) => v !== null && typeof v === 'object';

/** Pairs [baseIndex, dataIndex]. An id decides when there is one; then equal
 *  content; then a shared name or address; then, for things with no id, the
 *  same place between two matched neighbours. */
function matchItems(base, data) {
  const toData = new Map();
  const toBase = new Map();
  const pair = (i, j) => { toData.set(i, j); toBase.set(j, i); };
  const pass = (same) => base.forEach((b, i) => {
    if (toData.has(i)) return;
    const j = data.findIndex((d, k) => !toBase.has(k) && same(b, d));
    if (j !== -1) pair(i, j);
  });
  pass((b, d) => isRecord(b) && isRecord(d) && Boolean(b.id) && b.id === d.id);
  pass((b, d) => deepEqual(b, d));
  const alike = (b, d) => isRecord(b) === isRecord(d) && b?.type === d?.type;
  for (const key of KEYS) pass((b, d) => alike(b, d) && isRecord(b) && Boolean(b[key]) && b[key] === d[key]);

  const gapOf = (map, index) => { for (let k = index - 1; k >= 0; k--) if (map.has(k)) return k; return -1; };
  const free = data.map((_, j) => j).filter((j) => !toBase.has(j));
  const gaps = free.map((j) => { const k = gapOf(toBase, j); return k === -1 ? -1 : toBase.get(k); });
  const anchors = new Map(toData);
  base.forEach((b, i) => {
    if (toData.has(i)) return;
    const gap = gapOf(anchors, i);
    const at = free.findIndex((j, n) => !toBase.has(j) && gaps[n] === gap
      && alike(b, data[j]) && !(b?.id && data[j]?.id));
    if (at !== -1) pair(i, free[at]);
  });
  return { toData, toBase };
}

/** The data indexes that kept their order: the longest rising run of base
 *  indexes. Whatever is outside it was moved. */
function stableIndexes(toBase, length) {
  const seq = [];
  for (let j = 0; j < length; j++) if (toBase.has(j)) seq.push([j, toBase.get(j)]);
  const best = seq.map(() => 1);
  const from = seq.map(() => -1);
  let end = -1;
  seq.forEach(([, b], n) => {
    for (let m = 0; m < n; m++) if (seq[m][1] < b && best[m] + 1 > best[n]) { best[n] = best[m] + 1; from[n] = m; }
    if (end === -1 || best[n] > best[end]) end = n;
  });
  const stable = new Set();
  for (; end !== -1; end = from[end]) stable.add(seq[end][0]);
  return stable;
}

// --- The comparison --------------------------------------------------------------

function collect(base, data) {
  const out = [];
  const used = new Set();

  /** `path` starts with the collection. `where` is the names above the field;
   *  `ids` the same place told by identity, so a change keeps its id when the
   *  things around it move. */
  function emit(at, kind, change) {
    let id = `${at.ids.join('/')}|${kind}`;
    for (let n = 2; used.has(id); n++) id = `${at.ids.join('/')}|${kind}|${n}`;
    used.add(id);
    const { path = at.path, label, before, after, revert } = change;
    const entry = { id, address: formatAddress(path[0], path.slice(1)), section: at.section, label, kind, before, after };
    Object.defineProperty(entry, REVERT, { value: revert });
    out.push(entry);
  }
  const labelled = (at, label) => {
    const name = plain(label);
    if (at.phrase) return `${at.phrase} ${lowerFirst(name)}`;
    return at.where.length ? `${at.where.join(', ')}: ${name}` : name;
  };

  /** Put a value back, and the holders above it: `"link": null` must not come
   *  back as `{}`, and a list that is again what the page works out for itself
   *  must not stay in the file. */
  const putBack = (at, path, value) => (current) => at.holders.reduceRight((next, holder) => {
    const now = getIn(next, holder.path);
    const done = holder.derived ? deepEqual(now, holder.derived)
      : now && typeof now === 'object' && !Array.isArray(now) && !Object.keys(now).length;
    return done ? setIn(next, holder.path, holder.before) : next;
  }, value(current, path));
  const restore = (at, path, before) => putBack(at, path, (current, p) => setIn(current, p, before));

  /** A photograph is one thing to the reader and five values in the file: the
   *  sizes come and go with the picture they belong to. */
  const photoParts = (b, d) => ('src' in (b ?? {}) || 'src' in (d ?? {})) && !deepEqual(EMPTY_TEXT(b?.src), EMPTY_TEXT(d?.src)) ? PHOTO_PARTS : [];
  const withParts = (at, b, parts, revert) => (parts.length ? (current) => parts.reduce((next, key) => (
    setIn(next, [...at.path.slice(0, -1), key], b?.[key])), revert(current)) : revert);

  function fields(at, list, b, d) {
    const parts = photoParts(b, d);
    for (const field of list) {
      if (parts.includes(field.name)) continue;
      const sub = { ...at, path: [...at.path, field.name], ids: [...at.ids, field.name] };
      if (at.path.length === 1) sub.section = KEY_SECTION[at.path[0]]?.[field.name] ?? at.section;
      one(sub, field, b?.[field.name], d?.[field.name], b, d);
    }
  }

  function one(at, field, b, d, bParent, dParent) {
    const [collection, first] = at.path;
    if (collection === 'settings' && first === 'meta' && field.name === 'descriptionOwn') return;
    if (collection === 'settings' && first === 'meta' && field.name === 'description') { description(at, field); return; }
    if (field.name === 'sectionOrder') {
      if (!deepEqual(settled(field, b), settled(field, d))) {
        emit(at, 'moved', { label: field.label, before: b, after: d, revert: restore(at, at.path, b) });
      }
      return;
    }
    if (field.type === 'object') { object(at, field, b, d); return; }
    if (field.type === 'list' || field.type === 'blocks') { list(at, field, b, d); return; }
    const was = settled(field, b);
    const is = settled(field, d);
    if (deepEqual(was, is)) return;
    if (field.type === 'boolean' && ['hidden', 'enabled', 'updatedHidden'].includes(field.name)) {
      const hidden = field.name === 'enabled' ? !is : Boolean(is);
      emit(at, hidden ? 'hidden' : 'shown', { label: at.self && field.name !== 'updatedHidden'
        ? at.self : '"Updated" date', before: b, after: d, revert: restore(at, at.path, b), path: at.path.slice(0, -1) });
      return;
    }
    const yesNo = field.type === 'boolean';
    emit(at, 'edited', { label: labelled(at, field.label),
      before: yesNo ? Boolean(was) : was ?? wordsFor(at.path, bParent),
      after: yesNo ? Boolean(is) : is ?? wordsFor(at.path, dParent),
      revert: withParts(at, bParent, field.name === 'src' ? photoParts(bParent, dParent) : [], restore(at, at.path, b)) });
  }

  function object(at, field, b, d) {
    const next = { ...at, holders: [...at.holders, { path: at.path, before: b }], phrase: null };
    const [collection, first, id] = at.path;
    if (field.name === 'nowBuilding') { next.phrase = 'Banner'; next.self = 'Banner'; }
    else if (collection === 'settings' && first === 'sections' && id) {
      next.section = PAGE_SECTION[id] ?? at.section;
      next.phrase = field.label;
      next.self = `${field.label} section`;
    } else if (collection === 'settings' && first === 'sections') { /* its children name themselves */ }
    else if (field.name === 'labels' || field.name === 'meta' || field.name === 'contact' || (field.name === 'links' && collection === 'projects')) {
      next.self = field.label;
    } else {
      next.where = [...at.where, plain(field.label)];
      next.self = field.name === 'cv' ? 'CV button' : next.where.join(', ');
    }
    fields(next, field.fields, b, d);
  }

  /** The description follows the role and tagline. When it only followed, the
   *  change is theirs and is not listed twice. */
  function description(at, field) {
    const [b, d] = [base, data].map((x) => ({ text: x.settings?.meta?.description,
      own: x.settings?.meta?.descriptionOwn === true, derived: derivedDescription(x.profile) }));
    const following = !b.own && !d.own && d.text === d.derived;
    if (following || (deepEqual(EMPTY_TEXT(b.text), EMPTY_TEXT(d.text)) && b.own === d.own)) return;
    emit(at, 'edited', { label: field.label, before: b.text, after: d.text, revert: (current) => {
      const meta = ['settings', 'meta'];
      const text = b.own || b.text !== b.derived ? b.text : derivedDescription(current.profile);
      return setIn(setIn(current, [...meta, 'description'], text), [...meta, 'descriptionOwn'], b.own || undefined);
    } });
  }

  function list(at, field, b, d) {
    if (deepEqual(settled(field, b), settled(field, d))) return;
    // No list in the file yet: compare with the links the page was working out,
    // and say nothing while the saved list is still exactly those.
    const first = field.keepEmpty && !Array.isArray(b) && Array.isArray(d);
    const derived = first ? derivedList(at.path, at.record.now) ?? [] : undefined;
    if (first && d.length && deepEqual(derived, d)) return;
    // The list was in the file and now is not: the page is back to working it out.
    if (field.keepEmpty && !Array.isArray(d)) {
      emit(at, 'edited', { label: labelled(at, field.label), before: b, after: undefined, revert: restore(at, at.path, b) });
      return;
    }
    const was = b ?? (first ? derivedList(at.path, at.record.was) : undefined) ?? [];
    const is = d ?? [];
    const here = first ? { ...at, holders: [...at.holders, { path: at.path, derived, before: undefined }] } : at;
    items(here, field, was, is);
  }

  function items(at, field, was, is) {
    const { toData, toBase } = matchItems(was, is);
    const stable = stableIndexes(toBase, is.length);
    const top = at.path.length === 2 && RECORD_NOUN[at.path[0]];
    const noun = top ? RECORD_NOUN[at.path[0]] : nounFor(field);
    const label = (item) => [...at.where, quoted(noun, item)].join(', ');
    /** Where an item from the base belongs in the current list: after the
     *  nearest thing that stood before it and has not itself been moved. */
    const placeFor = (i, skip = -1) => {
      for (let k = i - 1; k >= 0; k--) {
        const j = toData.get(k);
        if (j !== undefined && j !== skip && stable.has(j)) return j + 1;
      }
      return 0;
    };
    const identity = (item, index) => (isRecord(item) ? item.id || nameOf(item) || index : excerpt(item));

    was.forEach((item, i) => {
      if (toData.has(i)) return;
      emit({ ...at, ids: [...at.ids, identity(item, i)] }, 'deleted', { label: label(item), before: item, after: undefined,
        revert: putBack(at, at.path, (current, path) => insertIn(current, path, placeFor(i), item)) });
    });
    is.forEach((item, j) => {
      const path = [...at.path, j];
      const i = toBase.get(j);
      if (i === undefined) {
        emit({ ...at, path, ids: [...at.ids, identity(item, j)] }, 'added', { label: label(item), before: undefined, after: item,
          revert: putBack(at, path, (current, p) => setIn(current, p, undefined)) });
        return;
      }
      const old = was[i];
      const ids = [...at.ids, identity(old, i)];
      if (!stable.has(j)) {
        emit({ ...at, path, ids }, 'moved', { label: label(item), before: i, after: j,
          revert: putBack(at, at.path, (current, p) => {
            const to = placeFor(i, j);
            return insertIn(setIn(current, path, undefined), p, to > j ? to - 1 : to, getIn(current, path));
          }) });
      }
      if (deepEqual(old, item)) return;
      if (!isRecord(item)) {
        emit({ ...at, path, ids }, 'edited', { label: labelled(at, noun), before: old, after: item, revert: restore(at, path, old) });
        return;
      }
      const inner = { ...at, path, ids, self: label(item), phrase: null,
        record: { was: old, now: item },
        where: [...at.where, top || field.name === 'roles' ? nameOf(item) || noun : quoted(noun, item)] };
      if (field.type === 'blocks') block(inner, old, item);
      else fields(inner, field.fields, old, item);
    });
  }

  function block(at, b, d) {
    const parts = photoParts(b, d);
    for (const key of new Set([...Object.keys(b), ...Object.keys(d)])) {
      if (parts.includes(key)) continue;
      if (deepEqual(EMPTY_TEXT(b[key]), EMPTY_TEXT(d[key]))) continue;
      const path = [...at.path, key];
      const name = BLOCK_LABELS[key] ?? key[0].toUpperCase() + key.slice(1);
      emit({ ...at, path, ids: [...at.ids, key] }, 'edited', { label: labelled(at, name),
        before: b[key], after: d[key],
        revert: withParts({ path }, b, key === 'src' ? parts : [], restore(at, path, b[key])) });
    }
  }

  for (const collection of COLLECTIONS) {
    const { name } = collection;
    const [b, d] = [base[name], data[name]];
    if (b === d || (!b && !d)) continue;
    const at = { path: [name], ids: [name], where: [], holders: [], record: { was: b, now: d }, section: COLLECTION_SECTION[name], self: null, phrase: null };
    if (collection.kind === 'single') fields(at, collection.fields, b, d);
    else items({ ...at, path: [name, collection.listKey] }, { name: collection.listKey, type: 'list', label: collection.label,
      fields: collection.itemFields }, b?.[collection.listKey] ?? [], d?.[collection.listKey] ?? []);
  }
  return out;
}

/** Every change between two versions of the data, grouped in the order the page
 *  shows them. `address` is where the change is now. */
export function diffChanges(base, data) {
  return collect(base, data)
    .map((change, i) => ({ change, i, rank: CHANGE_SECTIONS.indexOf(change.section) }))
    .sort((a, b) => a.rank - b.rank || a.i - b.i)
    .map(({ change }) => change);
}

/** The data with one change taken back and every other one left in place. The
 *  change is looked up again by id, so one read before later edits still works. */
export function revertChange(base, data, { id }) {
  const live = collect(base, data).find((change) => change.id === id);
  return live ? live[REVERT](data) : data;
}

function shown(value, other) {
  if (value === undefined || value === null || value === '') return 'nothing';
  if (typeof value === 'boolean') return value ? 'yes' : 'no';
  if (typeof value === 'number') return String(value);
  if (Array.isArray(value)) return value.length ? value.map(nameOf).join(', ') : 'nothing';
  if (typeof value === 'object') return `"${nameOf(value)}"`;
  // A long text is shown from just before the first difference, or two versions
  // of a paragraph would print as the same opening words.
  const text = value.replace(/\s+/g, ' ').trim();
  if (text.length <= 80) return `"${text}"`;
  let same = 0;
  const against = typeof other === 'string' ? other.replace(/\s+/g, ' ').trim() : '';
  while (same < text.length && text[same] === against[same]) same++;
  let start = Math.max(0, same - 20);
  if (start > 0) start = text.lastIndexOf(' ', start) + 1;
  return `"${start ? '…' : ''}${excerpt(text.slice(start), 80)}"`;
}

/** One change as a line to read: `Banner link label: "See it on GitHub" → "Get it"`. */
export function sentence({ label, kind, before, after }) {
  if (kind !== 'edited') return `${label}: ${kind}`;
  return `${label}: ${shown(before, after)} → ${shown(after, before)}`;
}
