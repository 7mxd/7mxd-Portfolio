/** The panel beside the selected element: what it can become, what it holds,
 *  and what can be done with it. Everything it shows comes from
 *  admin/describe.js and everything it does goes through admin/edits.js. */
import { blockTypesForScope } from './blocks-model.js';
import { defaultText, describe, shownText, valueAt, viewOf } from './describe.js';
import { addTo, createTextSession, edit, fontWarning, keepPlace, matchMenu, month, moveBy, remove, setBold, show } from './edits.js';
import { createIconPicker } from './icon-picker.js';
import { uploadRule } from './lib.js';
import { pickAndUpload } from './media.js';
import { attachPhoto } from './photos.js';
import { el, glyph, iconButton, newId } from './ui.js';
import { checkUrl } from './validate.js';

const DATE = /^\d{4}(-(0[1-9]|1[0-2]))?$/;
const clone = (value) => (value === undefined ? undefined : structuredClone(value));
const short = (text, max = 60) => (text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text);

/** What a part of the page says at the moment, in a word or two. */
export function partState(address, data) {
  const part = describe(address, data);
  if (!part) return '';
  if (part.hide && isHidden(part, data)) return 'Hidden';
  const text = part.text ? shownText(part.text.address, data) : null;
  if (text) return short(text);
  if (part.items) {
    const items = valueAt(part.items, viewOf(data)) ?? [];
    return items.length ? String(items.length) : 'None yet';
  }
  if (part.kind === 'image') return valueAt(address, data) ? 'Shown' : part.builtIn ? 'The usual picture' : 'None yet';
  if (part.kind === 'record' || part.kind === 'section' || part.kind === 'toggle') return '';
  return 'Not shown';
}
export function isHidden(part, data) {
  if (!part.hide) return false;
  const value = valueAt(part.hide.address, data);
  return part.hide.value === '' ? value === '' : value === part.hide.value;
}

/** `ctx`: store, registry, client (holds uploads), showHeld(img), select(address,
 *  {focus}), close(), announce(text), said(text) for a line with Undo beside it,
 *  uploading(+1 or -1), typeInPage(address) or null, isPhone(). */
export function createPanel(host, ctx) {
  const doc = host.ownerDocument;
  const { store } = ctx;
  const make = (tag, props, children) => el(doc, tag, props, children);
  let address = null;      // what is shown
  let part = null;
  let session = null;      // the field being typed in
  let pressing = false;    // a press has begun: nothing may move under it
  let waiting = null;
  let problem = null;      // { key, message } from an upload or a date
  let picking = null;      // which "add block" list is open

  const root = make('section', { class: 'panel', role: 'region', 'aria-label': 'Edit', hidden: true });
  host.append(root);
  root.addEventListener('pointerdown', () => { pressing = true; });
  for (const type of ['pointerup', 'pointercancel']) {
    doc.addEventListener(type, () => setTimeout(() => { pressing = false; if (waiting) refresh(); }, 0));
  }
  root.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || event.isComposing) return;
    event.preventDefault();
    event.stopPropagation();
    if (session) { const open = session; session = null; open.cancel(); refresh(); return; }
    ctx.close();
  });

  // --- Fields -----------------------------------------------------------------------

  function say(result, name) {
    if (result?.refused) { ctx.announce(`${name} cannot be empty.`); problem = { key: result.key, message: 'This cannot be empty.' }; }
  }
  function endTyping() {
    if (!session) return null;
    const open = session;
    session = null;
    const result = open.commit();
    say({ ...result, key: open.address }, open.label);
    return result;
  }

  const wrap = (field, control, id, extra = []) => {
    const failed = problem?.key === field.address ? problem.message : field.error;
    const hint = field.hint && make('p', { class: 'field-note', id: `${id}-hint`, text: field.hint });
    const error = make('p', { class: 'field-error', id: `${id}-error`, hidden: !failed, text: failed ?? '' });
    control.setAttribute('aria-describedby', [hint && `${id}-hint`, `${id}-error`].filter(Boolean).join(' '));
    if (failed) control.setAttribute('aria-invalid', 'true');
    return make('div', { class: 'panel-field' }, [make('label', { for: id, text: field.label }), control, hint, error, ...extra]);
  };

  function textField(field, rule = {}) {
    const id = newId('panel');
    const value = shownText(field.address, store.data);
    const lines = field.multiline || value.length > 60;
    const input = make(lines ? 'textarea' : 'input', { id, key: field.address, dir: field.dir ?? (field.type === 'url' ? 'ltr' : 'auto'),
      ...(lines ? { rows: Math.min(8, Math.max(2, Math.ceil(value.length / 38))) } : { type: 'text' }),
      ...(field.type === 'url' ? { inputmode: 'url', autocapitalize: 'none', spellcheck: 'false' } : {}) });
    input.value = value;
    const check = (text) => {
      if (field.type !== 'url') return '';
      const result = checkUrl(text.trim());
      return result.ok ? '' : result.message;
    };
    const usual = defaultText(field.address, store.data);
    const own = valueAt(field.address, store.data);
    const node = wrap({ ...field, hint: field.hint ?? (field.type === 'url' ? opens(value) : undefined), error: check(value) || undefined }, input, id, [
      usual && own !== undefined && own !== usual && !rule.item && !(part.actions ?? []).some((action) => action.address === field.address) ? make('button', { type: 'button', class: 'text-button', key: `${field.address}|usual`,
        text: `Use the usual words: ${short(usual, 30)}`, onclick: () => { edit(store, field.address, undefined); ctx.announce('Usual words back.'); } }) : null,
      field.usual ? make('button', { type: 'button', class: 'text-button', key: `${field.address}|dates`, text: `Follow the dates: ${field.usual}`,
        onclick: () => { edit(store, field.address, field.usual); ctx.announce(`Dates as shown: ${field.usual}.`); } }) : null]);
    const error = node.querySelector('.field-error');
    const font = part.text?.address === field.address && part.font;
    const letters = font && make('p', { class: 'panel-note', role: 'status' });
    const checkLetters = () => { if (letters) { letters.textContent = fontWarning(input.value, font); letters.hidden = !letters.textContent; } };
    if (letters) node.append(letters);
    checkLetters();
    input.addEventListener('focus', () => ctx.focused?.(input));
    input.addEventListener('input', () => {
      if (!session || session.address !== field.address) {
        endTyping();
        problem = null;
        session = Object.assign(createTextSession(store, { required: rule.required ?? field.required, keepEmpty: field.keepEmpty,
          item: rule.item, address: field.address, lines: field.multiline && field.code }), { label: field.label });
      }
      session.input(input.value);
      checkLetters();
      const message = check(input.value);
      error.textContent = message;
      error.hidden = !message;
      if (message) input.setAttribute('aria-invalid', 'true');
      else input.removeAttribute('aria-invalid');
    });
    const done = () => { if (session?.address === field.address) { endTyping(); refresh(); } };
    input.addEventListener('blur', done);
    input.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' && !event.isComposing && !(lines && (event.shiftKey || field.code))) { event.preventDefault(); done(); }
    });
    return node;
  }
  const opens = (value) => (/^#/.test(value) ? 'Moves to that part of the page.' : /^mailto:/i.test(value) ? 'Opens an email.' : 'Opens in a new tab.');

  function dateField(field) {
    const id = newId('panel');
    const value = valueAt(field.address, store.data) ?? '';
    const now = field.present && (value === 'Present' || value === '');
    const input = make('input', { id, key: field.address, type: 'text', inputmode: 'numeric', placeholder: '2026-05', autocomplete: 'off' });
    input.value = now ? '' : value;
    input.disabled = Boolean(now);
    const save = () => {
      const text = input.value.trim();
      if (text === value) return;
      if (text && !DATE.test(text)) {
        problem = { key: field.address, message: 'Write it as a year and a month, like 2026-05, or a year alone.' };
      } else if (!text && field.required) {
        problem = { key: field.address, message: 'This date places the entry on the timeline, so it cannot be empty. Hide or delete the entry to take it off the page.' };
      } else {
        problem = null;
        setDate(field, text || (field.present ? 'Present' : undefined));
      }
      refresh();
    };
    input.addEventListener('change', save);
    return wrap({ ...field, hint: field.hint ?? 'Year and month, like 2026-05.' }, input, id, [field.present ? checkbox(`${field.address}|present`, 'Still going', now, (on) => {
      setDate(field, on ? 'Present' : month(new Date()));
    }) : null]);
  }

  /** The shown dates may follow, in another field: say so to who cannot see it. */
  function setDate(field, value) {
    const shown = field.address.replace(/[^.]+$/, 'displayDate');
    const before = valueAt(shown, store.data);
    edit(store, field.address, value);
    const after = valueAt(shown, store.data);
    if (after !== before) ctx.announce(`Dates as shown: ${after}.`);
  }

  function checkbox(key, label, checked, onChange) {
    const box = make('input', { type: 'checkbox', key });
    box.checked = checked;
    box.addEventListener('change', () => onChange(box.checked));
    return make('label', { class: 'check panel-check' }, [box, label]);
  }

  function selectField(field) {
    const id = newId('panel');
    const value = valueAt(field.address, store.data) ?? '';
    const options = field.options.some((option) => option.value === value) ? field.options : [{ value, label: value || 'Choose' }, ...field.options];
    const input = make('select', { id, key: field.address }, options.map((option) => make('option', { value: option.value, text: option.label })));
    input.value = value;
    input.addEventListener('change', () => edit(store, field.address, input.value || undefined));
    return wrap(field, input, id);
  }

  async function upload(key, words, work) {
    ctx.uploading(1);
    const mine = { key, busy: true, message: '' };
    problem = mine;
    ctx.announce(`Adding the ${words}…`);
    refresh();
    try {
      await work();
      if (problem === mine) problem = null;
      ctx.announce(`${words[0].toUpperCase()}${words.slice(1)} added.`);
    } catch (error) {
      // The field it belongs to may not be on screen any more.
      if (problem === mine && !root.hidden) {
        problem = { key, message: error.message };
        ctx.announce(error.message);
      } else ctx.notice(error.message);
    } finally {
      ctx.uploading(-1);
      refresh();
    }
  }

  /** Wait for a file and then write it, unless another item has its place by then. */
  async function placed(address, words, wait, write) {
    const place = keepPlace(store, address);
    try {
      const result = await wait();
      if (!place.kept()) throw new Error(`The list changed while the ${words} was being prepared, so it was not added. Choose it again.`);
      write(result);
    } finally {
      place.stop();
    }
  }
  const preparePhoto = async (file) => { const photo = {}; await attachPhoto(file, photo, { name: 'src' }, ctx.client); return photo; };

  /** A picture or a file, with a button that replaces it. */
  function fileField(field, { value, words, accept, onFile, onClear }) {
    // A picture the site has without any data: shown, and there to go back to.
    const usual = field.address === address ? part.builtIn : undefined;
    if (usual && value) onClear = () => edit(store, address, undefined);
    value ||= usual;
    const id = newId('panel');
    const busy = problem?.key === field.address && problem.busy;
    const file = make('input', { type: 'file', accept, hidden: true });
    file.addEventListener('change', () => { if (file.files[0]) upload(field.address, words, () => onFile(file.files[0])); });
    let shown = null;
    if (value && field.type !== 'pdf') {
      shown = make('img', { class: 'panel-picture', src: `/${String(value).replace(/^\//, '')}`, alt: '' });
      ctx.showHeld(shown);
    } else if (value) shown = make('span', { class: 'panel-file', text: String(value).split('/').pop() });
    const button = make('button', { type: 'button', class: 'button', id, key: field.address, disabled: busy, 'aria-busy': busy ? 'true' : null,
      text: busy ? 'Adding…' : `${value ? 'Replace' : 'Choose'} ${words}`, onclick: () => file.click() });
    const failed = problem?.key === field.address ? problem.message : '';
    return make('div', { class: 'panel-field' }, [make('span', { class: 'panel-label', text: field.label }),
      make('div', { class: 'panel-upload' }, [shown, button, file,
        value && onClear ? make('button', { type: 'button', class: 'text-button', key: `${field.address}|clear`, text: usual ? 'Use the usual picture' : 'Remove', onclick: onClear }) : null]),
      field.hint && make('p', { class: 'field-note', text: field.hint }),
      make('p', { class: 'field-error', role: 'alert', hidden: !failed, text: failed })]);
  }

  function photoField(field) {
    const photo = valueAt(field.address, store.data);
    return fileField(field, { value: photo?.srcSmall ?? photo?.src, words: 'photo', accept: 'image/*',
      onFile: (file) => placed(field.address, 'photo', () => preparePhoto(file),
        (next) => edit(store, field.address, { ...valueAt(field.address, store.data), ...next })) });
  }
  function imageField(field, words, accept) {
    return fileField(field, { value: valueAt(field.address, store.data), words, accept: uploadRule(accept).accept,
      onFile: (file) => placed(field.address, words, () => pickAndUpload(ctx.client, file, accept), (path) => edit(store, field.address, path)) });
  }
  function logoFields(field) {
    const logo = valueAt(field.address, store.data);
    const set = (name, path) => {
      const logo = valueAt(field.address, store.data);
      const next = typeof logo === 'object' && logo ? { ...logo } : logo ? { default: logo } : {};
      if (path) next[name] = path;
      else delete next[name];
      if (path && !next.default) next.default = path;
      const left = Object.keys(next).filter((key) => next[key]);
      // With both backgrounds covered, the plain one is only a repeat.
      if (!path && left.length === 1 && left[0] === 'default') delete next.default;
      edit(store, field.address, Object.values(next).some(Boolean) ? next : undefined);
    };
    return [['light', `${field.label} in light mode`], ['dark', `${field.label} in dark mode`]].map(([name, label]) => fileField(
      { ...field, address: `${field.address}.${name}`, label }, { words: 'logo', accept: uploadRule().accept,
        value: typeof logo === 'object' && logo ? logo[name] ?? logo.default : logo,
        onFile: (file) => placed(field.address, 'logo', () => pickAndUpload(ctx.client, file), (path) => set(name, path)),
        onClear: typeof logo === 'object' && logo?.[name] ? () => set(name, null) : null }));
  }

  function fieldNodes(field) {
    if (field.bold) {
      return checkbox(field.address, field.label, Boolean(valueAt(field.address, store.data)), (on) => ctx.select(setBold(store, address, on), { keep: true }));
    }
    switch (field.type) {
      case 'photo': return photoField(field);
      case 'image': return imageField(field, 'image');
      case 'pdf': return imageField(field, 'PDF', '.pdf');
      case 'logo': return logoFields(field);
      case 'date': return dateField(field);
      case 'select': return selectField(field);
      case 'boolean': {
        const value = valueAt(field.address, store.data);
        const on = field.on ?? true;
        return checkbox(field.address, field.label, field.invert ? value !== true : value === on,
          (checked) => edit(store, field.address, checked === !field.invert ? on : undefined));
      }
      case 'icon': {
        const url = field.url ?? (field.urlAt ? shownText(field.urlAt, store.data) : '');
        const failed = problem?.key === field.address ? problem.message : '';
        return make('div', { class: 'panel-field' }, [make('span', { class: 'panel-label', text: field.label }),
          createIconPicker(doc, { value: valueAt(field.address, store.data), url, kind: field.iconKind, usual: field.usual, key: field.address, show: ctx.showHeld,
            onPick: (icon) => edit(store, field.address, icon),
            onUpload: (file) => upload(field.address, 'icon', () => placed(field.address, 'icon',
              () => pickAndUpload(ctx.client, file, 'icon'), (icon) => edit(store, field.address, icon))) }),
          make('p', { class: 'field-error', role: 'alert', hidden: !failed, text: failed })]);
      }
      default: {
        const own = part.text?.address === field.address ? part.text : {};
        return textField(field, { required: own.required, item: own.item });
      }
    }
  }

  // --- What it holds ------------------------------------------------------------------

  const row = (target, name, state, buttons = []) => make('li', { class: 'panel-row' }, [
    make('button', { type: 'button', class: 'panel-row-name', key: `go|${target}`, onclick: () => ctx.select(target, { focus: true }) }, [
      make('span', { class: 'panel-row-word' }, [make('span', { text: name }), state && make('span', { class: 'panel-row-state', dir: 'auto', text: state })]), make('span', { class: 'panel-row-go', html: glyph('next') })]),
    ...buttons]);

  function listRows() {
    const items = valueAt(part.items, viewOf(store.data)) ?? [];
    if (!items.length) return null;
    return make('ul', { class: 'panel-rows' }, items.map((item, index) => {
      const at = `${part.items}[${index}]`;
      const of = describe(at, store.data);
      if (!of) return null;
      const name = of.crumb && of.crumb !== of.name ? of.crumb : short(of.text ? shownText(of.text.address, store.data) : '', 40) || of.name;
      const button = (icon, label, run, disabled) => iconButton(doc, icon, `${label} ${name}`, { class: 'tool tool-small', key: `${label}|${at}`, disabled, onclick: run });
      return row(at, name, isHidden(of, store.data) ? 'Hidden' : '', [
        of.canMove && button('up', 'Move up', () => { moveBy(store, at, -1); ctx.announce(`${name} moved up.`); }, !of.before),
        of.canMove && button('down', 'Move down', () => { moveBy(store, at, 1); ctx.announce(`${name} moved down.`); }, !of.after),
        of.canDelete && button('trash', 'Delete', () => { remove(store, at); ctx.said(`${name} deleted.`); })]);
    }));
  }

  function partRows() {
    if (!part.parts?.length) return null;
    return make('ul', { class: 'panel-rows' }, part.parts.map((at) => {
      const of = describe(at, store.data);
      if (!of) return null;
      const state = partState(at, store.data);
      const showIt = state === 'Hidden' && make('button', { type: 'button', class: 'text-button', key: `show|${at}`, 'aria-label': `Show ${of.name}`, text: 'Show',
        onclick: () => { show(store, at); ctx.announce(`${of.name} shown.`); } });
      return row(at, of.name, state, [showIt]);
    }));
  }

  /** The element an Add makes opens at once, ready for its own words. */
  function added(at, label) {
    ctx.announce(`${label.replace(/^Add /, '').replace(/^\w/, (c) => c.toUpperCase())} added.`);
    ctx.select(at, { focus: true, type: true });
  }
  function photoFor(key, list, then) {
    const file = make('input', { type: 'file', accept: 'image/*', hidden: true });
    root.append(file);
    file.addEventListener('change', () => {
      const chosen = file.files[0];
      file.remove();
      if (!chosen) return;
      upload(key, 'photo', () => placed(list, 'photo', () => preparePhoto(chosen), then));
    });
    file.click();
  }
  function addButtons() {
    if (!part.adds?.length) return null;
    return make('div', { class: 'panel-adds' }, part.adds.map((offer) => {
      const key = `add|${offer.list}|${offer.kindKey ?? offer.make}`;
      const put = (options) => added(addTo(store, offer, { registry: ctx.registry, ...options }), offer.label);
      const button = make('button', { type: 'button', class: 'button', key, text: offer.label, 'aria-expanded': offer.make === 'block' ? String(picking === key) : null, onclick: () => {
        if (offer.make === 'photo') photoFor(key, offer.list, (photo) => put({ photo }));
        else if (offer.make === 'block') { picking = picking === key ? null : key; refresh(); }
        else put();
      } });
      const failed = problem?.key === key && problem.message;
      return make('div', {}, [button,
        picking === key && make('div', { class: 'panel-kinds', role: 'group', 'aria-label': 'What to add' },
          blockTypesForScope(ctx.registry, offer.scope).map(({ type, label }) => make('button', { type: 'button', class: 'chip', key: `${key}|${type}`, text: label, onclick: () => {
            picking = null;
            if (type === 'image') photoFor(key, offer.list, (photo) => put({ type, photo }));
            else put({ type });
          } }))),
        make('p', { class: 'field-error', role: 'alert', hidden: !failed, text: failed || '' })]);
    }));
  }

  // --- The whole panel ------------------------------------------------------------------

  // "Section heading" is lowered inside a sentence, "CV button" and "LinkedIn link" are not.
  const nounOf = (of) => of.noun ?? (/^[A-Z][^A-Z]*$/.test(of.name) ? of.name.toLowerCase() : of.name);

  function build() {
    const crumbs = [...(part.parents ?? [])].reverse().map((at) => [at, describe(at, store.data)]).filter(([, of]) => of);
    const close = iconButton(doc, 'close', 'Close', { class: 'tool panel-close', key: 'close', onclick: () => ctx.close() });
    const actions = (part.actions ?? []).map((action, i) => make('button', { type: 'button', class: 'text-button', key: `action|${i}`, text: action.label, onclick: () => {
      if (action.matchMenu) { matchMenu(store); ctx.said('The menu now follows the page.'); return; }
      edit(store, action.address, clone(action.value));
      ctx.said(action.done);
      if (action.select) ctx.select(action.select, { focus: true });
    } }));
    const word = part.hide?.word ?? nounOf(part);
    const hidden = isHidden(part, store.data);
    const parent = part.parents?.[0] && describe(part.parents[0], store.data);
    const move = (by) => {
      const next = moveBy(store, address, by);
      ctx.select(next, { keep: true });
      ctx.announce(`${part.name} moved ${by < 0 ? 'up' : 'down'}.`);
    };
    return [
      make('header', { class: 'panel-head' }, [
        crumbs.length > 0 && make('nav', { class: 'crumbs', 'aria-label': 'Where this is' }, [
          ...crumbs.flatMap(([at, of]) => [make('button', { type: 'button', class: 'crumb', key: `crumb|${at}`, text: of.crumb ?? of.name, onclick: () => ctx.select(at) }),
            make('span', { 'aria-hidden': 'true', text: '›' })]),
          make('span', { 'aria-current': 'true', text: part.crumb ?? part.name })]),
        make('h2', { tabindex: '-1', key: 'title', text: part.name }), close]),
      make('div', { class: 'panel-body' }, [
        part.note && make('p', { class: 'panel-note', text: part.note }),
        part.goTo && make('button', { type: 'button', class: 'button', key: 'goto', text: part.goToLabel ?? 'Go to it', onclick: () => ctx.select(part.goTo, { focus: true }) }),
        ctx.typeInPage && part.text && part.inline !== false && !hidden && ctx.canType(part) && make('button', { type: 'button', class: 'button', key: 'type', text: 'Type in the page', onclick: () => ctx.typeInPage(address) }),
        ...(part.fields ?? []).flatMap((field) => fieldNodes(field)),
        part.items && listRows(), partRows(), addButtons(),
        part.sharedWith?.length > 0 && make('p', { class: 'panel-note', text: `Also shown in: ${part.sharedWith.join(', ')}.` }),
        actions.length > 0 && make('div', { class: 'panel-actions' }, actions)]),
      make('footer', { class: 'panel-foot' }, [
        make('div', { class: 'panel-buttons' }, [
          part.canHide && make('button', { type: 'button', class: 'button', key: 'hide', text: `${hidden ? 'Show' : 'Hide'} ${word}`, onclick: () => (hidden
            ? (show(store, address), ctx.announce(`${part.name} shown.`)) : ctx.hide(address)) }),
          part.canMove && make('button', { type: 'button', class: 'button', key: 'up', text: 'Move up', disabled: !part.before, onclick: () => move(-1) }),
          part.canMove && make('button', { type: 'button', class: 'button', key: 'down', text: 'Move down', disabled: !part.after, onclick: () => move(1) }),
          part.canDelete && make('button', { type: 'button', class: 'button danger', key: 'delete', text: 'Delete', onclick: () => ctx.remove(address) }),
          parent && make('button', { type: 'button', class: 'button quiet', key: 'parent', text: `Select ${nounOf(parent)}`, onclick: () => ctx.select(part.parents[0]) })]),
        part.moveBlockedBecause && make('p', { class: 'panel-note', text: part.moveBlockedBecause }),
        part.moveNote && make('p', { class: 'panel-note', text: part.moveNote })]),
    ];
  }

  const keyed = (key) => [...root.querySelectorAll('[data-key]')].find((node) => node.dataset.key === key);
  const where = () => {
    const active = doc.activeElement;
    if (!root.contains(active)) return null;
    const caret = 'selectionStart' in active && ['text', 'textarea'].includes(active.type) ? [active.selectionStart, active.selectionEnd] : null;
    return { key: active.dataset.key, caret };
  };

  function draw() {
    waiting = null;
    part = address && describe(address, store.data);
    if (!part) return false;
    const at = where();
    const body = root.querySelector('.panel-body');
    const scrolled = body?.scrollTop ?? 0;
    root.replaceChildren(...build().filter(Boolean));
    root.setAttribute('aria-label', `Edit: ${part.name}`);
    root.querySelector('.panel-body').scrollTop = root.dataset.address === address ? scrolled : 0;
    root.dataset.address = address;
    if (at) {
      const next = (at.key && keyed(at.key)) || root.querySelector('h2');
      (next.disabled ? root.querySelector('h2') : next).focus({ preventScroll: true });
      if (at.caret && next.setSelectionRange) next.setSelectionRange(...at.caret);
    }
    return true;
  }
  /** Later, and never while a press or typing is under way: what is about to be
   *  pressed must still be there when the button comes up. */
  function refresh() {
    waiting = true;
    setTimeout(() => {
      if (!waiting || pressing || session || root.hidden) return;
      if (!draw()) ctx.gone();
    }, 0);
  }

  return {
    root,
    /** `focus`: true for the first field, or the address of one. */
    show(next, { focus } = {}) {
      endTyping();
      if (address !== next) { problem = null; picking = null; }
      address = next;
      root.hidden = false;
      if (!draw()) return;
      if (!focus) return;
      const target = (typeof focus === 'string' && keyed(focus)) || root.querySelector('.panel-body :is(input:not([type=file]), textarea, select, button)') || root.querySelector('h2');
      target.focus({ preventScroll: ctx.isPhone() });
      if (target.select && target.type !== 'checkbox' && target.type !== 'radio') target.select();
    },
    refresh,
    /** Finish what is being typed. */
    commit() { return endTyping(); },
    close() { endTyping(); root.hidden = true; address = null; part = null; waiting = null; },
    get open() { return !root.hidden; },
    get typing() { return Boolean(session); },
    get address() { return address; },
  };
}
