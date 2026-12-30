/** Schemes the page will follow. Anything else draws as plain text. */
const SAFE_SCHEMES = new Set(['https', 'http', 'mailto', 'tel']);

/** Whether the page will draw this address as a link. Browsers drop control
 *  characters from an address before reading its scheme, so they are dropped
 *  here first, along with the invisible ones a paste can carry. */
export function checkUrl(value) {
  const refuse = (message) => ({ ok: false, message });
  const url = String(value ?? '').replace(/[\p{Cc}\p{Cf}\p{Z}]/gu, '');
  if (url.includes('\\') || url.startsWith('//')) {
    return refuse('Start the address with https://, or with / or # for this site.');
  }
  const scheme = /^([^/?#:]*):/.exec(url);
  if (scheme && !SAFE_SCHEMES.has(scheme[1].toLowerCase())) {
    return refuse(`An address cannot start with "${scheme[1]}:". Use https://, mailto: or tel:.`);
  }
  return { ok: true, message: '' };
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
