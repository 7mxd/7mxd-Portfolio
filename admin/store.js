/** The draft while it is being edited: the data files, every step back and
 *  forward, and what differs from the live site. Pure data, no DOM.
 *
 *  What it hands out is frozen and shared: clone before changing it. Every edit
 *  goes through set, insert, remove, move, replace or batch.
 */
import { deepEqual } from './lib.js';
import { normalise } from './forms-model.js';
import { getCollection } from './schema.js';
import { followShownDates } from './shown-dates.js';
import { diffChanges, revertChange, derivedDescription } from './changes.js';
import { parseAddress, formatAddress, fieldAt, getIn, setIn, insertIn, paragraphsOf, setParagraph,
  insertParagraph, moveParagraph } from './address.js';

function freeze(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    Object.values(value).forEach(freeze);
  }
  return value;
}
const own = (value) => freeze(structuredClone(value));

const DESCRIPTION = ['meta', 'description'];
const OWN = ['meta', 'descriptionOwn'];

/** The search description is the role and tagline until it is written by hand;
 *  writing it is what makes it his own, and writing the same words back undoes that. */
function followDescription(before, after) {
  const settings = after.settings;
  if (!settings?.meta || !after.profile) return after;
  const derived = derivedDescription(after.profile);
  const wasOwn = getIn(before.settings, OWN) === true;
  let isOwn = getIn(settings, OWN) === true;
  let text = getIn(settings, DESCRIPTION);
  const typed = text !== getIn(before.settings, DESCRIPTION);
  if (typed) isOwn = text !== derived;
  else if (!isOwn && (wasOwn || derived !== derivedDescription(before.profile))) text = derived;
  let next = setIn(settings, DESCRIPTION, text);
  if (isOwn !== (getIn(settings, OWN) === true)) next = setIn(next, OWN, isOwn || undefined);
  return deepEqual(next, settings) ? after : { ...after, settings: freeze(next) };
}

/** `locked` names the files that could not be read. They stand empty here, so
 *  an edit to one is refused: it would be published over the real file. */
export function createStore(files, { limit = 100, now = Date.now, data: draft, locked = [] } = {}) {
  let base = own(files);
  let data = draft ? own({ ...files, ...draft }) : base;
  let past = [];
  let future = [];
  let step = null;      // { key, entry, part } while one field is being typed in
  let batch = null;     // { from, address } while a batch runs
  let changedAt = null;
  const listeners = new Set();

  const touched = (a, b) => Object.keys({ ...a, ...b }).filter((name) => a[name] !== b[name]);
  function notify(type, address, collections) {
    if (type !== 'rebase' && type !== 'refused') changedAt = now();
    for (const fn of [...listeners]) fn({ type, address, collections });
  }
  const read = (address) => {
    const at = parseAddress(address);
    if (!(at.collection in data)) throw new Error(`There is no "${at.collection}" file.`);
    return at;
  };

  /** Typing back to where it started is not a step. */
  function endStep() {
    const entry = step?.entry;
    step = null;
    if (entry && past.at(-1) === entry
      && Object.values(entry.files).every(({ before, after }) => deepEqual(before, after))) past.pop();
  }

  /** The files of the open step as they were before it. */
  const stepStart = () => Object.fromEntries(Object.entries(step.entry.files).map(([name, { before }]) => [name, before]));

  function commit(edited, { type, address, undoTo = address, redoTo = address, key, label, part }) {
    const same = !batch && key !== undefined && step?.key === key;
    const next = freeze(followShownDates(data, edited, same ? { ...data, ...stepStart() } : data));
    const settled = locked.includes('settings') ? next : followDescription(data, next);
    const names = touched(data, settled).filter((name) => !deepEqual(data[name], settled[name]));
    // Putting a locked file back to what it was is always allowed.
    const refused = names.filter((name) => locked.includes(name) && !deepEqual(settled[name], base[name]));
    if (refused.length) {
      if (batch) batch.refused ??= { address, names: refused };
      else { endStep(); notify('refused', address, refused); }
      return;
    }
    const before = data;
    if (batch) {
      if (names.length) { data = settled; batch.address ??= address; }
      return;
    }
    if (!same) endStep();
    if (!names.length) return;
    data = settled;
    future = [];
    if (!same) {
      const entry = { files: {}, undoTo, redoTo, label };
      past.push(entry);
      if (past.length > limit) past.shift();
      if (key !== undefined) step = { key, entry, part };
    }
    const entry = same ? step.entry : past.at(-1);
    if (same) {
      step.part = part;
      if (past.at(-1) !== entry) past.push(entry);
    }
    for (const name of names) {
      entry.files[name] = { before: entry.files[name] ? entry.files[name].before : before[name], after: data[name] };
    }
    notify(type, address, names);
  }

  const put = ({ collection, path }, value) => ({ ...data,
    [collection]: freeze(setIn(data[collection], path, value)) });

  function get(address) {
    const { collection, path, part } = parseAddress(address);
    const value = getIn(data[collection], path);
    return part === null ? value : paragraphsOf(value)[part];
  }

  function set(address, value, { step: key } = {}) {
    const at = read(address);
    if (at.part === null) {
      commit(put(at, value === undefined ? undefined : own(value)), { type: 'set', address, key });
      return;
    }
    // Every keystroke of a step is applied to the text as it was before the
    // step. Applied to the last keystroke's result, emptying a paragraph would
    // take it away and the next letter would land in the one after it.
    const resumed = key !== undefined && step?.key === key && step.part?.address === address;
    const text = resumed ? step.part.text : getIn(data[at.collection], at.path);
    commit(put(at, setParagraph(text, at.part, value)), { type: 'set', address, key, part: { address, text } });
  }

  /** Whether a "list" address is really one string drawn as paragraphs. */
  function isText({ collection, path }) {
    const value = getIn(data[collection], path);
    if (value != null) return typeof value === 'string';
    const field = fieldAt(collection, path);
    return Boolean(field) && !['list', 'blocks', 'object'].includes(field.type);
  }
  const itemOf = ({ collection, path }, index, text) => (text
    ? formatAddress(collection, path, index) : formatAddress(collection, [...path, index]));

  function insert(listAddress, index, value) {
    const at = read(listAddress);
    const text = isText(at);
    const address = itemOf(at, index, text);
    const next = text
      ? put(at, insertParagraph(getIn(data[at.collection], at.path), index, value))
      : { ...data, [at.collection]: freeze(insertIn(data[at.collection], at.path, index, own(value))) };
    commit(next, { type: 'insert', address, undoTo: listAddress });
    return address;
  }

  function remove(address) {
    const at = read(address);
    if (at.part !== null) {
      const text = getIn(data[at.collection], at.path);
      if (at.part >= paragraphsOf(text).length) return;
      commit(put(at, setParagraph(text, at.part, '')),
        { type: 'remove', address, redoTo: formatAddress(at.collection, at.path) });
      return;
    }
    if (!at.path.length) throw new Error('A whole file cannot be removed.');
    commit(put(at, undefined), { type: 'remove', address,
      redoTo: formatAddress(at.collection, at.path.slice(0, -1)) });
  }

  function move(listAddress, from, to) {
    const at = read(listAddress);
    const text = isText(at);
    const current = getIn(data[at.collection], at.path);
    const length = text ? paragraphsOf(current).length : (current ?? []).length;
    if (![from, to].every((n) => Number.isInteger(n) && n >= 0 && n < length)) {
      throw new RangeError(`The list has ${length} items; cannot move ${from} to ${to}.`);
    }
    if (from === to) return;
    let next;
    if (text) next = moveParagraph(current, from, to);
    else { next = current.slice(); next.splice(to, 0, ...next.splice(from, 1)); }
    commit(put(at, next), { type: 'move', address: itemOf(at, to, text), undoTo: itemOf(at, from, text) });
  }

  function replace(collection, value, { step: key } = {}) {
    read(collection);
    commit({ ...data, [collection]: own(value) }, { type: 'replace', address: collection, key });
  }

  /** Several edits as one step. If `fn` throws, none of them happened. */
  function runBatch(label, fn) {
    if (batch) return fn();
    endStep();
    const from = data;
    batch = { address: null };
    let result;
    let after;
    let address;
    let refused;
    try {
      result = fn();
      after = data;
      ({ address, refused } = batch);
    } finally {
      batch = null;
      data = from;
    }
    // All of it or none of it.
    if (refused) notify('refused', refused.address, refused.names);
    else if (address) {
      // Already settled edit by edit; put them in as one.
      commit(after, { type: 'batch', address, label });
    }
    return result;
  }

  function travel(from, to, side, type) {
    if (batch) throw new Error('Undo and redo cannot run inside a batch.');
    endStep();
    const entry = from.pop();
    if (!entry) return null;
    to.push(entry);
    const names = Object.keys(entry.files);
    data = { ...data, ...Object.fromEntries(names.map((name) => [name, entry.files[name][side]])) };
    const address = type === 'undo' ? entry.undoTo : entry.redoTo;
    notify(type, address, names);
    return address;
  }

  function revert(change) {
    commit(freeze(revertChange(base, data, change)), { type: 'revert', address: change.address });
  }

  /** Settings that differ only because the description followed the role. */
  const mineOnly = (name) => {
    let mine = data[name];
    if (name === 'settings' && !getIn(mine, OWN) && !getIn(base.settings, OWN)) {
      mine = setIn(mine, DESCRIPTION, getIn(base.settings, DESCRIPTION));
    }
    return !sameFile(name, mine, base[name]);
  };
  const sameFile = (name, a, b) => deepEqual(a, b)
    || (Boolean(a && b) && deepEqual(normalise(getCollection(name), a), normalise(getCollection(name), b)));

  /** Take a newer live version. A file the draft did not touch becomes the new
   *  one. A file both sides changed is left alone and named in `conflicts`,
   *  unless `prefer` ('mine' or 'live', or one of them per file) decides it. */
  function rebase(live, { prefer } = {}) {
    endStep();
    const updated = [];
    const conflicts = [];
    const nextBase = { ...base };
    const nextData = { ...data };
    for (const name of Object.keys(live)) {
      if (deepEqual(live[name], base[name])) continue;
      const theirs = own(live[name]);
      const choice = typeof prefer === 'string' ? prefer : prefer?.[name];
      // The live site now says what the draft says: that is what a publish does.
      // The steps stay, so it can still be undone and published again.
      if (sameFile(name, data[name], theirs)) { nextBase[name] = theirs; continue; }
      const mine = mineOnly(name);
      if (mine && choice !== 'mine' && choice !== 'live') { conflicts.push(name); continue; }
      nextBase[name] = theirs;
      if (mine && choice === 'mine') continue;
      nextData[name] = theirs;
      updated.push(name);
    }
    base = freeze(nextBase);
    // A step back into a file that has been replaced would bring the old one back.
    const drop = (entries) => entries.map((entry) => ({ ...entry,
      files: Object.fromEntries(Object.entries(entry.files).filter(([name]) => !updated.includes(name))) }))
      .filter((entry) => Object.keys(entry.files).length);
    if (updated.length) { past = drop(past); future = drop(future); }
    const { settings } = nextData;
    if (settings?.meta && nextData.profile && !locked.includes('profile') && !getIn(settings, OWN) && !conflicts.includes('settings')) {
      const text = derivedDescription(nextData.profile);
      if (getIn(settings, DESCRIPTION) !== text) nextData.settings = setIn(settings, DESCRIPTION, text);
    }
    data = freeze(nextData);
    notify('rebase', null, updated);
    return { updated, conflicts };
  }

  return {
    get, set, insert, remove, move, replace, batch: runBatch, endStep, revert, rebase,
    undo: () => travel(past, future, 'before', 'undo'),
    redo: () => travel(future, past, 'after', 'redo'),
    changes: () => diffChanges(base, data),
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    get canUndo() { return past.length > 0; },
    get canRedo() { return future.length > 0; },
    get data() { return data; },
    get base() { return base; },
    get changedAt() { return changedAt; },
  };
}
