/** The admin: signs in, reads the site's files, and holds the one draft that the
 *  page editor and All fields both work on. Nothing reaches the site until
 *  Publish. */
import { createAllFields } from './all-fields.js';
import { getToken, signIn, signOut } from './auth.js';
import { createHeldClient, openDrafts } from './draft.js';
import { hiddenList, holderOf } from './describe.js';
import { createEditor } from './editor.js';
import { buildFormModel, modelToData } from './forms-model.js';
import { createClient } from './github.js';
import { createHeldUrls, swapHeld } from './preview.js';
import { createPublishDialog } from './publish-dialog.js';
import { replacedFiles } from './publish.js';
import { COLLECTIONS, getCollection } from './schema.js';
import { createStore } from './store.js';
import { createToolbar } from './toolbar.js';

const REGISTRY = 'data/blocks-registry.json';
const INDEX = 'index.html';
const MANIFEST = 'manifest.json';
const SAVE_AFTER = 500;

const $ = (id) => document.getElementById(id);
// An edit was just refused: the "added" or "deleted" that follows is not true.
let refusing = false;
const say = (text) => {
  if (refusing) return;
  // The same line twice is still news, so it is cleared first.
  $('say').textContent = '';
  setTimeout(() => { $('say').textContent = text; }, 30);
};
const clock = (time) => new Date(time).toLocaleString('en-GB', new Date(time).toDateString() === new Date().toDateString()
  ? { hour: '2-digit', minute: '2-digit' } : { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

const blank = (collection) => modelToData(collection, buildFormModel(collection, collection.kind === 'list' ? { [collection.listKey]: [] } : {}));

/** Every file the editor needs. One that is missing or broken is named in
 *  `errors` and stands empty; it never stops the others. */
async function loadAll(client) {
  const files = {};
  const shas = {};
  const errors = {};
  let registry = {};
  let indexHtml;
  let manifest;
  const read = async (path, use, name) => {
    try {
      const { content, sha } = await client.getFile(path);
      use(content);
      shas[path] = sha;
    } catch (error) {
      if (error.unauthorized) throw error;
      errors[name ?? path] = error.message || String(error);
    }
  };
  await Promise.all([
    read(REGISTRY, (text) => { registry = JSON.parse(text); }),
    read(INDEX, (text) => { indexHtml = text ?? undefined; }),
    read(MANIFEST, (text) => { manifest = text ?? undefined; }),
    ...COLLECTIONS.map((c) => read(c.file, (text) => { files[c.name] = text ? JSON.parse(text) : blank(c); }, c.name)),
  ]);
  for (const c of COLLECTIONS) files[c.name] ??= blank(c);
  return { files, shas, errors, registry, indexHtml, manifest };
}

async function start() {
  const github = () => createClient({ token: getToken() });
  const loaded = await loadAll(github());
  const { registry, errors } = loaded;

  // --- The draft ---------------------------------------------------------------------
  const drafts = openDrafts();
  let draft = null;
  let savedHere = true;    // false when this browser cannot keep the draft
  try { draft = await drafts.load(); } catch { savedHere = false; }
  const uploads = draft?.uploads ?? {};
  const locked = Object.keys(errors);
  const store = draft ? createStore(draft.base, { data: draft.data, locked }) : createStore(loaded.files, { locked });
  const session = { uploads, shas: { ...loaded.shas }, indexHtml: loaded.indexHtml, manifest: loaded.manifest, errors };
  const replaced = () => replacedFiles({ store, uploads });
  const count = () => store.changes().length + replaced().length;
  const client = createHeldClient({ getFile: (path) => github().getFile(path) }, uploads);
  const heldUrls = createHeldUrls(uploads);
  const showHeld = (img) => swapHeld({ querySelectorAll: () => [img] }, uploads, heldUrls.urlFor);

  let saving = 0;
  let unsaved = false;
  let asking = false;
  let leaving = false;
  let uploading = 0;
  let publishing = false;

  async function save({ force = false } = {}) {
    clearTimeout(saving);
    saving = 0;
    if (asking) return;
    try {
      if (count()) await drafts.save({ base: store.base, data: store.data, shas: session.shas, uploads }, { force });
      else await drafts.clear({ force });
      savedHere = true;
      unsaved = false;
      draw();
    } catch (error) {
      if (error.stale) { otherTab(error.draft); return; }
      savedHere = false;
      draw();
    }
  }
  function saveSoon() {
    unsaved = true;
    clearTimeout(saving);
    saving = setTimeout(save, SAVE_AFTER);
  }
  async function otherTab(theirs) {
    asking = true;
    const take = await dialog.ask({
      title: 'Changed in another tab',
      text: theirs ? `Another tab saved newer changes at ${clock(theirs.savedAt)}. Only one of the two can be kept.`
        : 'Another tab has published or discarded the draft since this one was opened.',
      yes: theirs ? 'Use the newer changes' : 'Load the page again', no: 'Keep what is here', must: true,
    });
    asking = false;
    if (take) { leaving = true; location.reload(); } else save({ force: true });
  }

  // --- The parts -----------------------------------------------------------------------
  let width = null;
  let theme = 'light';
  let mode = 'edit';
  let view = 'page';
  let hidden = [];
  let who = '';

  function draw() {
    toolbar.update({
      canUndo: store.canUndo, canRedo: store.canRedo, width: width ?? 'desktop', theme, mode, view, hidden, who,
      count: count(), publishing, uploading,
      status: publishing ? 'Publishing' : uploading ? 'Uploading' : savedHere ? '' : 'Not saved on this device',
    });
  }
  const step = (name) => () => {
    editor.commit();
    if (name === 'undo' ? !store.canUndo : !store.canRedo) { say(name === 'undo' ? 'Nothing to undo.' : 'Nothing to redo.'); return; }
    const address = store[name]();
    say(name === 'undo' ? 'Undone.' : 'Redone.');
    if (view === 'page') editor.point(address);
  };
  const undo = step('undo');
  const redo = step('redo');
  function setView(next, name) {
    if (view === next && !name) return;
    editor.commit();
    store.endStep();
    view = next;
    document.body.dataset.view = next;
    if (next === 'fields') { editor.deselect(); fields.open(name); }
    draw();
    editor.layout();
    editor.redraw();
    say(next === 'fields' ? 'All fields.' : 'Your page.');
  }
  function goTo(address) {
    // An address the page has a place for is shown there. The rest is a form.
    const part = view === 'page' && holderOf(address, store.data);
    if (part && editor.select(part.stamped ?? part.address, { focus: part.stamped || part.address === address ? true : address })) return;
    setView('fields', address.split('.')[0]);
    fields.goTo(address);
  }

  const toolbar = createToolbar($('topbar'), {
    undo, redo,
    width: (value) => editor.setWidth(value),
    theme: (value) => editor.setTheme(value),
    mode: (value) => editor.setMode(value),
    view: (value) => setView(value),
    publish: () => { const from = document.activeElement; dialog.open(() => (from.disabled ? toolbar.focus() : from.focus())); },
    select: (address) => editor.select(address, { focus: true }),
    show: (address, at) => editor.show(address, at),
    signOut: () => { leaving = true; signOut(); location.reload(); },
    async discard() {
      const yes = await dialog.ask({ title: 'Discard all changes?', text: `The page goes back to what is published now. You can still undo this until you close the tab.${replaced().length ? ` A file you replaced (${replaced().map((path) => path.split('/').pop()).join(', ')}) has to be chosen again.` : ''}`, yes: 'Discard', no: 'Keep them' });
      if (yes) discard();
    },
  });
  /** Drop a file held under the name of the one it replaces. */
  function restore(path) { delete uploads[path]; saveSoon(); draw(); }
  function discard() {
    editor.deselect();
    for (const path of replaced()) restore(path);
    store.batch('Discard all changes', () => { for (const { name } of COLLECTIONS) store.replace(name, store.base[name]); });
    say('All changes discarded.');
  }

  const dialog = createPublishDialog($('app'), {
    store, session, client: github, goTo, signIn, count, replaced, restore,
    commit: () => { editor.commit(); store.endStep(); },
    announce: say,
    busy(on) { publishing = on; draw(); },
    nameOf: (name) => getCollection(name)?.label ?? name,
    /** What is live now, of the files that moved. */
    async refetch(paths) {
      const live = {};
      await Promise.all(paths.map(async (path) => {
        const { content, sha } = await github().getFile(path);
        session.shas[path] = sha;
        if (uploads[path]) { uploads[path].sha = sha; saveSoon(); }
        if (path === INDEX) session.indexHtml = content;
        else if (path === MANIFEST) session.manifest = content;
        else {
          const collection = COLLECTIONS.find((c) => c.file === path);
          if (collection) live[collection.name] = content ? JSON.parse(content) : blank(collection);
        }
      }));
      return live;
    },
    async published(plan, result) {
      Object.assign(session.shas, result.shas);
      session.indexHtml = plan.indexHtml;
      session.manifest = plan.manifest;
      // What was published is now what is live. Anything typed since stays.
      store.rebase(plan.data, { prefer: 'mine' });
      for (const { path } of plan.files) delete uploads[path];
      await save({ force: true });
    },
  });

  const uploadCount = (by) => { uploading += by; draw(); if (by < 0) saveSoon(); };
  const editor = createEditor($('editor'), {
    store, registry, client, uploads, undo, redo, toasts: $('app'),
    announce: say, muted: () => refusing, uploading: uploadCount,
    changed(what) {
      if (what.width) width = what.width;
      if (what.theme) theme = what.theme;
      if (what.mode) mode = what.mode;
      draw();
    },
    closeMenus: () => toolbar.closeMenus(),
    focusBar: () => toolbar.focus(),
    blocked: () => dialog.showing,
  });
  width = editor.width;
  const fields = createAllFields({
    nav: $('collections'), panel: $('panel'), toggle: document.querySelector('.view-toggle'),
    store, registry, client, showHeld, loadErrors: errors, uploading: uploadCount, announce: say,
    removed: (text) => editor.toast(text), notice: (text) => editor.toast(text, null),
  });

  const labels = (names) => names.map((name) => getCollection(name)?.label ?? name).join(', ');
  store.subscribe(({ type, collections }) => {
    if (type === 'refused') {
      editor.toast(`${labels(collections)} could not be read, so ${collections.length > 1 ? 'they' : 'it'} cannot be edited until the page is loaded again.`, null);
      editor.redraw();
      refusing = true;
      queueMicrotask(() => { refusing = false; });
      return;
    }
    hidden = hiddenList(store.data);
    draw();
    if (type !== 'rebase') saveSoon();
  });
  hidden = hiddenList(store.data);
  document.body.dataset.view = view;
  $('app').hidden = false;
  editor.layout();
  draw();

  // Closing the tab loses nothing once the draft is kept, so it only asks when
  // the draft could not be.
  addEventListener('beforeunload', (event) => {
    if (leaving || savedHere || !count()) return;
    event.preventDefault();
    event.returnValue = '';
  });
  addEventListener('pagehide', () => { editor.commit(); if (unsaved && savedHere) save(); });
  document.addEventListener('visibilitychange', () => { if (document.hidden && unsaved) save(); });

  fetch('https://api.github.com/user', { headers: { Authorization: `Bearer ${getToken()}`, Accept: 'application/vnd.github+json' } })
    .then((response) => (response.ok ? response.json() : {}))
    .then(({ login }) => { who = login ? `@${login}` : ''; draw(); }).catch(() => {});

  // A restored draft was made against files that may have moved since.
  if (draft) {
    const live = Object.fromEntries(COLLECTIONS.filter((c) => !errors[c.name]).map((c) => [c.name, loaded.files[c.name]]));
    let { conflicts } = store.rebase(live);
    if (conflicts.length) {
      const answers = await dialog.resolve(conflicts);
      store.rebase(live, { prefer: answers });
    }
    if (count()) editor.toast(`Unpublished changes from ${clock(draft.savedAt)} restored.`, { label: 'Discard', run: discard });
    await save();
  }
  const broken = Object.keys(errors);
  if (broken.length) {
    editor.toast(`${labels(broken)} could not be read. ${broken.length > 1 ? 'They' : 'It'} cannot be edited until the page is loaded again.`, null);
  }
}

function showLogin(message = '') {
  $('app').hidden = true;
  $('login').hidden = false;
  $('login-error').textContent = message;
}

$('signin').addEventListener('click', async () => {
  try { await signIn(); location.reload(); } catch (error) { $('login-error').textContent = error.message; }
});
if (!getToken()) showLogin();
else start().catch((error) => showLogin(error.unauthorized ? 'Your sign-in has ended. Sign in again. Your changes are kept.' : error.message));
