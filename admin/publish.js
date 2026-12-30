/** From a draft to one commit. planPublish works out what would be written and
 *  what is wrong with it; publish writes it. */
import { COLLECTIONS } from './schema.js';
import { normalise } from './forms-model.js';
import { validateModel } from './validate.js';
import { deepEqual, serializeJson } from './lib.js';
import { sentence } from './changes.js';
import { updateIndexHtml, updateManifest } from './index-tags.js';
import { validateSiteData } from '../js/data.js';

const INDEX = 'index.html';
const MANIFEST = 'manifest.json';
const SUBJECT = 72;

/** Where in the editor each repeated tag is changed. */
const TAG_ADDRESS = { title: 'settings.siteTitle', 'og:title': 'settings.meta.title', 'twitter:title': 'settings.meta.title',
  'og:url': 'settings.meta.url', canonical: 'settings.meta.url', 'portrait preload': 'profile.portrait' };

/** Every file under assets/ the data points at. */
function usedPaths(value, found = new Set()) {
  if (typeof value === 'string') found.add(value.replace(/^\.?\//, '').replace(/[?#].*$/, ''));
  else if (value && typeof value === 'object') Object.values(value).forEach((v) => usedPaths(v, found));
  return found;
}

/** Files replaced under the name they had. The data says the same as before, so
 *  only the held file shows that there is something to publish. */
export function replacedFiles({ store, uploads = {} }) {
  const [before, after] = [usedPaths(store.base), usedPaths(store.data)];
  return Object.keys(uploads).filter((path) => before.has(path) && after.has(path));
}

const inWords = (names) => (names.length < 2 ? names.join('')
  : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`);
const cut = (text) => (text.length > SUBJECT ? `${text.slice(0, SUBJECT - 1).trimEnd()}…` : text);

function messageFor(changes, files) {
  const lines = changes.map(sentence);
  if (!lines.length) return cut(`admin: replace ${inWords(files.map((f) => f.path.split('/').pop()))}`);
  if (lines.length === 1) {
    const whole = `admin: ${lines[0]}`;
    // A label and two short values fit; a rewritten paragraph does not.
    return whole.length <= 100 ? whole : `${cut(`admin: ${changes[0].label}: ${changes[0].kind}`)}\n\n${lines[0]}`;
  }
  const sections = [...new Set(changes.map((c) => c.section))];
  return `${cut(`admin: update ${inWords(sections)}`)}\n\n${lines.map((l) => `- ${l}`).join('\n')}`;
}

/** What publishing now would do.
 *  - `shas` is the version each file was loaded at, by its path in the repo.
 *  - `manifest` is manifest.json's text; it repeats the description.
 *  - `errors` names the files that could not be read. They are never written.
 *  - `files` go to `client.commitFiles` as they are.
 *  - `problems` and `warnings` are `[{ address, message }]`; one problem stops it.
 *  - `data`, `indexHtml` and `manifest` are the published versions, to carry on from. */
export function planPublish({ store, uploads = {}, shas = {}, indexHtml, manifest, errors = {} }) {
  store.endStep();
  const files = [];
  const problems = [];
  const warnings = [];
  const add = (path, text) => files.push({ path, text, sha: shas[path] ?? null });
  const versions = (data) => Object.fromEntries(COLLECTIONS.filter((c) => data[c.name])
    .map((c) => [c.name, normalise(c, data[c.name])]));
  const before = versions(store.base);
  const after = versions(store.data);

  for (const collection of COLLECTIONS) {
    const { name, file } = collection;
    if (!after[name] || deepEqual(after[name], before[name])) continue;
    if (errors[name]) {
      problems.push({ address: name, message: `${collection.label} could not be read from GitHub, so it cannot be published. Reload and try again.` });
      continue;
    }
    add(file, serializeJson(after[name]));
    for (const { path, message, level } of validateModel(collection, store.data[name])) {
      (level === 'warning' ? warnings : problems).push({ address: `${name}.${path}`, message });
    }
  }

  // The site shows nothing at all when one of its files is not in the shape it
  // expects, so what would be published is put to the site's own check.
  if (files.length) {
    for (const message of validateSiteData({ registry: {}, ...after }).errors) {
      const [name] = message.replace(/^missing /, '').split(' ');
      if (files.some((f) => f.path === `data/${name}.json`)) {
        problems.push({ address: name, message: `The site could not load after this: ${message}.` });
      }
    }
  }

  const used = usedPaths(after);
  for (const [path, { base64, sha }] of Object.entries(uploads)) {
    if (used.has(path)) files.push({ path, base64, sha: sha ?? null });
  }

  /** The two files that repeat some of the data. */
  const repeat = (path, text, update) => {
    try {
      const next = update(text ?? '', { before, after });
      if (next !== (text ?? '')) add(path, next);
      return next;
    } catch (error) {
      if (!error.tag) throw error;
      problems.push({ address: TAG_ADDRESS[error.tag] ?? 'settings.meta.description',
        message: text == null ? `${path} could not be read, and it repeats this. Reload and try again.` : error.message });
      return text;
    }
  };
  const nextIndex = repeat(INDEX, indexHtml, updateIndexHtml);
  const nextManifest = repeat(MANIFEST, manifest, updateManifest);

  return { files, message: files.length ? messageFor(store.changes(), files) : '', problems, warnings,
    data: after, indexHtml: nextIndex, manifest: nextManifest };
}

/** Write a plan. With nothing to write, GitHub is never called. Rejects with
 *  what `commitFiles` rejects with, and leaves the draft as it was. */
export async function publish(plan, client) {
  if (plan.problems.length) {
    throw Object.assign(new Error('There is something to fix before this can be published.'), { problems: plan.problems });
  }
  if (!plan.files.length) return { commit: null, shas: {} };
  return client.commitFiles({ message: plan.message, files: plan.files });
}
