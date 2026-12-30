/** One string names any value in the data files:
 *  `experience.items[0].roles[1].bullets[2]`. A string that the page draws in
 *  parts has an address for each part: `summary.content#1` is its second
 *  paragraph. Pure, so the store, the change list and the editor share it. */
import { getCollection } from './schema.js';

const FORBIDDEN = new Set(['__proto__', 'constructor', 'prototype']);

/** 'a.b[2]#1' → { collection:'a', path:['b', 2], part:1 }; part is null without a '#'. */
export function parseAddress(address) {
  const bad = () => new Error(`Not an address: ${address}`);
  const [, collection, rest, part] = /^([^.[\]#]+)((?:\.[^.[\]#]+|\[\d+\])*)(?:#(\d+))?$/.exec(String(address)) ?? [];
  if (!collection) throw bad();
  const path = [...rest.matchAll(/\.([^.[\]#]+)|\[(\d+)\]/g)]
    .map(([, key, index]) => (key === undefined ? Number(index) : key));
  if (FORBIDDEN.has(collection) || path.some((key) => FORBIDDEN.has(key))) throw bad();
  return { collection, path, part: part === undefined ? null : Number(part) };
}

export function formatAddress(collection, path = [], part = null) {
  return collection
    + path.map((key) => (typeof key === 'number' ? `[${key}]` : `.${key}`)).join('')
    + (part === null ? '' : `#${part}`);
}

/** The schema's field for a path, or null where the schema says nothing (a
 *  block's fields are declared in data/blocks-registry.json). A record inside
 *  a list reads as an object field. */
export function fieldAt(collectionName, path) {
  const collection = getCollection(collectionName);
  if (!collection) return null;
  let field = { type: 'object', label: collection.label, fields: collection.kind === 'single'
    ? collection.fields
    : [{ name: collection.listKey, label: collection.label, type: 'list', fields: collection.itemFields }] };
  for (const key of path) {
    if (typeof key === 'number') {
      if (field.type !== 'list') return null;
      field = field.itemField ?? { type: 'object', label: field.label, fields: field.fields };
    } else field = field.type === 'object' ? field.fields.find((f) => f.name === key) : null;
    if (!field) return null;
  }
  return field;
}

export function getIn(value, path) {
  for (const key of path) {
    if (value == null || typeof value !== 'object' || !Object.hasOwn(value, key)) return undefined;
    value = value[key];
  }
  return value;
}

/** A copy of `value` with one path changed; everything off the path is shared.
 *  Missing parents are made. `undefined` takes the key, or the list item, out. */
export function setIn(value, path, next) {
  if (!path.length) return next;
  if (next === undefined && getIn(value, path) === undefined) return value;
  const [key, ...rest] = path;
  if (typeof key === 'number') {
    const list = value ?? [];
    if (!Array.isArray(list)) throw new Error('That address points into something that is not a list.');
    if (key > list.length) throw new RangeError(`The list has ${list.length} items; there is no place ${key}.`);
    const copy = list.slice();
    const item = setIn(list[key], rest, next);
    if (item === undefined) copy.splice(key, 1); else copy[key] = item;
    return copy;
  }
  const record = value ?? {};
  if (typeof record !== 'object' || Array.isArray(record)) {
    throw new Error('That address points into something that has no fields.');
  }
  const copy = { ...record };
  const item = setIn(record[key], rest, next);
  if (item === undefined) delete copy[key]; else copy[key] = item;
  return copy;
}

export function insertIn(value, listPath, index, item) {
  const list = getIn(value, listPath) ?? [];
  if (!Array.isArray(list)) throw new Error('That address is not a list.');
  if (!Number.isInteger(index) || index < 0 || index > list.length) {
    throw new RangeError(`The list has ${list.length} items; there is no place ${index}.`);
  }
  return setIn(value, listPath, [...list.slice(0, index), item, ...list.slice(index)]);
}

// --- A string in parts --------------------------------------------------------
// Split as js/render.js splits it: on blank lines, empty pieces dropped. The
// pieces between are kept, so editing one paragraph leaves the rest of the
// file's text exactly as it was.
function pieces(text) {
  const all = String(text ?? '').split(/(\n\s*\n)/);
  const parts = [];
  all.forEach((piece, i) => { if (i % 2 === 0 && piece.trim()) parts.push(i); });
  return { all, parts };
}
const outOfRange = (count, n) => new RangeError(`The text has ${count} paragraphs; there is no place ${n}.`);

export function paragraphsOf(text) {
  const { all, parts } = pieces(text);
  return parts.map((i) => all[i].trim());
}

export function insertParagraph(text, n, value) {
  const { all, parts } = pieces(text);
  if (n > parts.length || n < 0) throw outOfRange(parts.length, n);
  if (!String(value ?? '').trim()) return text;
  if (!parts.length) return String(value);
  if (n === parts.length) {
    const last = parts[n - 1];
    return [...all.slice(0, last + 1), '\n\n', value, ...all.slice(last + 1)].join('');
  }
  return [...all.slice(0, parts[n]), value, '\n\n', ...all.slice(parts[n])].join('');
}

/** Emptying a paragraph removes it, along with the blank line it needed. */
export function setParagraph(text, n, value) {
  const { all, parts } = pieces(text);
  if (n === parts.length) return insertParagraph(text, n, value);
  if (n > parts.length) throw outOfRange(parts.length, n);
  if (String(value ?? '').trim()) { all[parts[n]] = value; return all.join(''); }
  const at = parts[n];
  if (parts.length === 1) return '';
  if (n < parts.length - 1) all.splice(at, parts[n + 1] - at);
  else all.splice(parts[n - 1] + 1, at - parts[n - 1]);
  return all.join('');
}

export function moveParagraph(text, from, to) {
  const { all, parts } = pieces(text);
  if (Math.max(from, to) >= parts.length) throw outOfRange(parts.length, Math.max(from, to));
  const order = parts.map((i) => all[i]);
  order.splice(to, 0, ...order.splice(from, 1));
  parts.forEach((i, k) => { all[i] = order[k]; });
  return all.join('');
}
