/** Every field of every file, as forms: the same draft as the page, another way
 *  in. A form works on a copy; what it writes goes to the store as one step
 *  per field, and what the store does (undo, a revert, an edit in the page)
 *  draws the form again. */
import { parseAddress } from './address.js';
import { deepEqual } from './lib.js';
import { buildFormModel, modelToData } from './forms-model.js';
import { renderForm } from './forms.js';
import { renderBlocks } from './blocks-editor.js';
import { pickAndUpload } from './media.js';
import { renderNav, markChanged } from './nav.js';
import { attachPhoto } from './photos.js';
import { COLLECTIONS, getCollection, TIMELINE_KINDS } from './schema.js';
import { locate, newRecordFor, placeRecord, resolveEntry } from './timeline-edit.js';
import { buildTimeline } from '../js/timeline.js';
import { kindLabel } from '../js/render.js';

/** Everything that is not an entry on the path. */
const SECTIONS = [
  { name: 'projects', label: 'Selected work' }, { name: 'profile', label: 'Profile' }, { name: 'summary', label: 'About' },
  { name: 'skills', label: 'Skills' }, { name: 'metrics', label: 'Numbers' }, { name: 'settings', label: 'Settings' },
];

/** `ctx`: nav, panel (hosts), toggle (the Path and Form buttons on a phone),
 *  store, registry, client, showHeld(img), loadErrors, uploading(n), announce(text),
 *  removed(text) for a line with Undo beside it. */
export function createAllFields(ctx) {
  const { nav, panel, store, loadErrors } = ctx;
  const doc = panel.ownerDocument;
  const models = {};
  let current = null;
  let active = null;       // the entry chosen on the path
  let mine = false;        // the store is changing because of this form
  let removing = null;
  let drawn = 0;           // how often the form has been built

  const build = (name) => { models[name] = buildFormModel(getCollection(name), structuredClone(store.data[name])); };
  for (const { name } of COLLECTIONS) build(name);

  const holds = (where, record) => where === record
    || (where !== null && typeof where === 'object' && Object.values(where).some((value) => holds(value, record)));

  function save(name, step) {
    if (loadErrors[name]) return;
    mine = true;
    try { store.replace(name, modelToData(getCollection(name), models[name]), { step }); } finally { mine = false; }
    showDates(name);
  }

  /** The shown dates follow the start and end. The form is being typed in, so
   *  only that value and its box change. */
  function showDates(name) {
    const walk = (record, saved, path) => {
      if (!record || !saved) return;
      for (const [key, value] of Object.entries(saved)) {
        const at = /^\d+$/.test(key) ? `${path}[${key}]` : path ? `${path}.${key}` : key;
        if (key === 'displayDate' && record[key] !== value) {
          record[key] = value;
          const box = current?.name === name && [...panel.querySelectorAll('[data-path]')].find((node) => node.dataset.path === at)?.querySelector('input');
          if (box) box.value = value;
        } else if (['items', 'roles'].includes(key) || /^\d+$/.test(key)) walk(record[key], value, at);
      }
    };
    if (['experience', 'education', 'projects'].includes(name)) walk(models[name], store.data[name], '');
  }

  // --- The list on the left -----------------------------------------------------------
  function entries() {
    const { experience, education, projects, milestones } = Object.fromEntries(['experience', 'education', 'projects', 'milestones']
      .map((name) => [name, modelToData(getCollection(name), models[name])]));
    return buildTimeline({ experience, education, projects, milestones }).flatMap((group) => group.entries)
      .map((entry) => ({ ...entry, kindLabel: kindLabel(entry), collection: entry.source?.collection }));
  }
  function drawNav() {
    const had = nav.contains(doc.activeElement) ? doc.activeElement.dataset : null;
    nav.replaceChildren(renderNav(doc, { sections: SECTIONS, entries: entries(), onSelect: choose, onAdd: add }));
    markChanged(nav, (name) => !deepEqual(store.base[name], store.data[name]));
    markActive();
    if (had) rowFor(had.entryId, had.sectionName)?.focus();
  }
  const rowFor = (entry, section) => [...nav.querySelectorAll('[data-entry-id], [data-section-name]')]
    .find((row) => (entry ? row.dataset.entryId === entry : section && row.dataset.sectionName === section));
  function markActive() {
    for (const row of nav.querySelectorAll('[aria-current]')) row.removeAttribute('aria-current');
    rowFor(active, active ? null : current?.name)?.setAttribute('aria-current', 'true');
  }

  function choose(item) {
    view('form');
    if (!item.source) { active = null; open(item.name); panel.focus(); return; }
    try {
      const { collection, record } = resolveEntry(item, models);
      active = item.id;
      open(collection);
      focusRecord(collection, record);
    } catch (error) {
      ctx.announce(error.message);
    }
  }
  function add(kindKey) {
    const kind = TIMELINE_KINDS.find((k) => k.key === kindKey);
    if (loadErrors[kind.collection]) { open(kind.collection); view('form'); ctx.announce(`${kind.label} cannot be added: the file could not be read.`); return; }
    const record = newRecordFor(kindKey, {});
    placeRecord(kindKey, record, models);
    save(kind.collection);
    active = null;
    view('form');
    open(kind.collection);
    focusRecord(kind.collection, record);
    drawNav();
    ctx.announce(`${kind.label} added.`);
  }

  // --- The form --------------------------------------------------------------------------
  function nodeFor(name, record) {
    const at = locate(name, record, models);
    const top = at && panel.querySelector('fieldset > div')?.children[at.index];
    if (!top || at.roleIndex == null) return top ?? null;
    return top.querySelector('[data-path$=".roles"] .list')?.children[at.roleIndex] ?? top;
  }
  function focusRecord(name, record) {
    const node = nodeFor(name, record);
    if (!node) return;
    for (let up = node; up && up !== panel; up = up.parentElement) if (up.tagName === 'DETAILS') up.open = true;
    node.scrollIntoView({ block: 'start' });
    node.querySelector('input, textarea, select')?.focus({ preventScroll: true });
  }
  const formContext = {
    doc, registry: ctx.registry, client: ctx.client, renderBlocks, showHeld: ctx.showHeld,
    // The large source of a photograph is always called `src`, and choosing one
    // fills in the other four fields with it.
    async uploadImage(file, record, field) {
      const { name } = current;
      const drawnBefore = drawn;
      ctx.uploading(1);
      try {
        const got = {};
        if (field.name === 'src') await attachPhoto(file, got, field, ctx.client);
        else got[field.name] = await pickAndUpload(ctx.client, file, field.accept);
        // An undo, or a change from elsewhere, builds the form again from the data.
        if (!holds(models[name], record)) {
          const lost = 'The form changed while the file was being prepared, so it was not added. Choose it again.';
          ctx.notice(lost);
          throw new Error(lost);
        }
        Object.assign(record, got);
        save(name);
        // The field that was waiting is gone: another form was opened since.
        if (drawn !== drawnBefore) refresh();
      } finally {
        ctx.uploading(-1);
      }
    },
    onError: (error) => ctx.announce(error.message),
  };
  function open(name) {
    current = getCollection(name);
    draw();
    markActive();
  }
  function draw() {
    drawn += 1;
    if (loadErrors[current.name]) {
      const note = doc.createElement('p');
      note.className = 'err';
      note.textContent = `${current.label} could not be read (${loadErrors[current.name]}). Fix the file on GitHub and load this page again. Nothing here can be edited until then.`;
      panel.replaceChildren(note);
      return;
    }
    renderForm(panel, current, models[current.name], formContext);
  }

  panel.addEventListener('field:removed', (event) => { removing = event.detail.label; });
  panel.addEventListener('input', (event) => {
    if (!current) return;
    const field = event.target.closest('[data-path]');
    // Typing in one field is one step. A row added, moved or removed is its own.
    const typed = event.target.matches('input:not([type=checkbox]):not([type=file]), textarea');
    save(current.name, typed ? `form:${current.name}.${field?.dataset.path ?? ''}` : undefined);
    if (removing) { ctx.removed(`${removing} removed.`); removing = null; }
    drawNavSoon();
  });
  panel.addEventListener('focusout', () => store.endStep());
  let soon = 0;
  function drawNavSoon() { clearTimeout(soon); soon = setTimeout(drawNav, 200); }

  function view(name) {
    doc.body.dataset.mobileView = name;
    for (const button of ctx.toggle.querySelectorAll('button')) button.setAttribute('aria-pressed', String(button.dataset.view === name));
  }
  for (const button of ctx.toggle.querySelectorAll('button')) button.addEventListener('click', () => view(button.dataset.view));
  view('path');

  /** The place in a form, kept across a redraw. */
  function place() {
    const at = doc.activeElement;
    if (!panel.contains(at)) return () => {};
    const path = at.closest('[data-path]')?.dataset.path;
    const tag = at.tagName;
    const caret = at.selectionStart;
    return () => {
      const field = [...panel.querySelectorAll('[data-path]')].filter((node) => node.dataset.path === path).pop();
      const control = field?.querySelector(tag.toLowerCase());
      (control ?? panel).focus({ preventScroll: true });
      if (caret != null) try { control?.setSelectionRange(caret, caret); } catch { /* not a text field */ }
    };
  }
  store.subscribe(({ collections }) => {
    if (mine) return;
    for (const name of collections ?? COLLECTIONS.map((c) => c.name)) if (models[name] || getCollection(name)) build(name);
    if (!isOpen()) return;
    refresh();
  });
  const isOpen = () => doc.body.dataset.view === 'fields';
  function refresh() {
    drawNav();
    if (!current) return;
    const back = place();
    const top = panel.scrollTop;
    draw();
    panel.scrollTop = top;
    back();
  }

  return {
    /** Drawn when it is opened: until then it is work nobody sees. */
    open(name) { if (name || !current) open(name ?? 'profile'); refresh(); },
    /** To the field an address names, or the nearest one that holds it. */
    goTo(address) {
      view('form');
      const { path } = parseAddress(address);
      const names = path.map((key, i) => (typeof key === 'number' ? `[${key}]` : `${i ? '.' : ''}${key}`)).join('');
      const field = [...panel.querySelectorAll('[data-path]')].filter((node) => names.startsWith(node.dataset.path)).pop();
      for (let up = field; up && up !== panel; up = up.parentElement) if (up.tagName === 'DETAILS') up.open = true;
      field?.scrollIntoView({ block: 'center' });
      (field?.querySelector('input, textarea, select') ?? panel).focus({ preventScroll: true });
    },
  };
}
