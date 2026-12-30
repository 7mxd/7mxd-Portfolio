import { safeUrl } from '../js/render.js';
import { yearOf } from '../js/timeline.js';

/** Whether the page will draw this address as a link. The page itself decides,
 *  through `safeUrl`; this only says why it refused. */
export function checkUrl(value) {
  // The page drops these before it reads the scheme, so the reason does too.
  const url = String(value ?? '').replace(/[\p{Cc}\p{Cf}\p{Z}]/gu, '');
  if (url === '' || safeUrl(value) !== null) return { ok: true, message: '' };
  const scheme = /^([^/?#:\\]*):/.exec(url);
  return { ok: false, message: scheme && !url.includes('\\')
    ? `An address cannot start with "${scheme[1]}:". Use https://, mailto: or tel:.`
    : 'Start the address with https://, or with / or # for this site.' };
}

const isBlank = (v) => v == null || (typeof v === 'string' && v.trim() === '');
const hasContent = (v) => {
  if (Array.isArray(v)) return v.length > 0;
  if (v && typeof v === 'object') return Object.values(v).some(hasContent);
  return !isBlank(v) && typeof v !== 'boolean';
};

function checkFields(fields, model, prefix, errs) {
  for (const f of fields) {
    const path = prefix ? `${prefix}.${f.name}` : f.name;
    const v = model ? model[f.name] : undefined;
    if (f.required && isBlank(v)) errs.push({ path, message: `${f.label} is required` });
    // The timeline leaves out an entry whose date it cannot read. A project is
    // only on the timeline when it says so.
    if (f.places && !(f.required && isBlank(v)) && (f.places !== 'timeline' || model?.timeline === true) && yearOf(v) === null) {
      errs.push({ path, message: `${f.label}: write a year and a month, like 2026-05, or a year alone. Without it this is not on the timeline.` });
    }
    if (f.url && !isBlank(v)) checkAddress(v, path, f.label, errs);
    if (f.maxAdvised && String(v ?? '').length > f.maxAdvised) {
      errs.push({ path, level: 'warning',
        message: `${f.label} is ${String(v).length} characters. Search results cut it off after about ${f.maxAdvised}.` });
    }
    if (f.type === 'blocks' && Array.isArray(v)) {
      // Block fields are declared in data/blocks-registry.json. These are the
      // two that hold an address.
      v.forEach((block, i) => ['url', 'link'].forEach((key) => {
        if (!isBlank(block?.[key])) checkAddress(block[key], `${path}[${i}].${key}`, 'Link', errs);
      }));
    }
    if (f.type === 'object' && !(f.optional && !hasContent(v))) checkFields(f.fields, v || {}, path, errs);
    if (f.type === 'list' && !f.itemField && Array.isArray(v)) v.forEach((it, i) => checkFields(f.fields, it, `${path}[${i}]`, errs));
    if (f.type === 'list' && f.itemField && Array.isArray(v)) {
      v.forEach((item, i) => {
        if (f.itemField.required && (item === '' || item == null)) {
          errs.push({ path: `${path}[${i}]`, message: `${f.itemField.label} is required` });
        }
      });
    }
  }
}
function checkAddress(value, path, label, errs) {
  const result = checkUrl(value);
  if (!result.ok) errs.push({ path, message: `${label}: ${result.message}` });
}

/** Problems in one collection: [{ path, message }]. One carrying
 *  `level: 'warning'` is advice and blocks nothing. */
export function validateModel(collection, model) {
  const errs = [];
  if (collection.kind === 'single') checkFields(collection.fields, model, '', errs);
  else (model?.[collection.listKey] || []).forEach((it, i) => checkFields(collection.itemFields, it, `${collection.listKey}[${i}]`, errs));
  return errs;
}
