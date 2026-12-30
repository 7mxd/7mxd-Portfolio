/** Checking what is about to go live, and sending it. */
import { CHANGE_SECTIONS, sentence } from './changes.js';
import { describe, holderOf, valueAt } from './describe.js';
import { loose, fontWarning } from './edits.js';
import { ICON_LABELS } from './icon-picker.js';
import { planPublish, publish } from './publish.js';
import { el } from './ui.js';

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** Letters the display fonts do not hold: they would be drawn in another font. */
export function fontWarnings(data) {
  return ['profile.name', 'settings.topBar.name', 'profile.nameArabic', ...(data.profile?.fields ?? []).map((_, i) => `profile.fields[${i}]`)]
    .map((address) => { const part = describe(address, data); return { address, message: part?.font ? fontWarning(valueAt(part.text.address, data), part.font) : '' }; })
    .filter(({ message }) => message);
}

/** `ctx`: store, session (uploads, shas, indexHtml, manifest), client(), commit(),
 *  goTo(address), signIn(), refetch(paths) → live data by collection,
 *  published(plan, result), announce(text), busy(bool). */
export function createPublishDialog(host, ctx) {
  const doc = host.ownerDocument;
  const { store } = ctx;
  const make = (tag, props, children) => el(doc, tag, props, children);
  const dialog = make('dialog', { class: 'dialog', 'aria-labelledby': 'dialog-title' });
  host.append(dialog);
  let sending = false;
  let back = null;
  // Held open while it sends, and until a question is answered. Browsers let a
  // second Escape past "cancel", so the key itself is stopped too.
  const held = (event) => { if (sending || 'asking' in dialog.dataset) event.preventDefault(); };
  dialog.addEventListener('cancel', held);
  dialog.addEventListener('keydown', (event) => { if (event.key === 'Escape') held(event); });
  dialog.addEventListener('close', () => { dialog.replaceChildren(); const to = back; back = null; to?.(); });

  function fill(title, body, buttons) {
    dialog.replaceChildren(make('h2', { id: 'dialog-title', tabindex: '-1', text: title }), ...body.filter(Boolean), make('div', { class: 'dialog-foot' }, buttons.filter(Boolean)));
    if (!dialog.open) dialog.showModal();
  }
  const button = (text, onclick, props = {}) => make('button', { type: 'button', class: 'button', text, onclick, ...props });
  const close = () => dialog.close();

  function shown(value, address) {
    if (/\.icon$/.test(address)) return !value || value === 'Automatic' ? 'Automatic' : value === 'none' ? 'No icon' : ICON_LABELS[value] ?? 'Your own';
    if (typeof value !== 'string') return null;
    if (value.startsWith('assets/')) return value.split('/').pop();
    return value.replace(/^https?:\/\/(www\.)?/, '').replace(/^mailto:/, '') || 'Nothing';
  }
  function changeRow(change) {
    const before = shown(change.before, change.address);
    const after = shown(change.after, change.address);
    return make('li', { class: 'change' }, [
      make('div', { class: 'change-words' }, change.kind === 'edited' && (before ?? after) !== null ? [
        make('strong', { text: change.label }),
        make('p', {}, [before !== null && make('del', { dir: 'auto', text: before }), ' ', make('ins', { dir: 'auto', text: after ?? 'Usual words' })])]
        : [make('strong', { text: sentence(change) })]),
      button('Revert', () => { store.revert(change); ctx.announce(`${change.label} put back.`); if (store.changes().length) review(); else close(); },
        { class: 'text-button', 'aria-label': `Revert ${change.label}` })]);
  }
  function notes(title, list, kind) {
    if (!list.length) return null;
    return make('div', { class: `notes notes-${kind}`, role: kind === 'problem' ? 'alert' : null }, [make('h3', { text: title }),
      make('ul', {}, list.map(({ address, message }) => {
        const part = address && holderOf(address, store.data);
        return make('li', {}, [make('span', { text: `${part ? `${part.name}: ` : ''}${message}` }),
          address && button('Go to it', () => { back = null; close(); ctx.goTo(address); }, { class: 'text-button' })]);
      }))]);
  }
  const plan = () => planPublish({ store, ...ctx.session });

  function review() {
    ctx.commit();
    const changes = store.changes();
    const checked = plan();
    // An error on a file that will not be written stops nobody.
    const seen = new Set();
    const warnings = [...checked.warnings, ...loose(store.data), ...fontWarnings(store.data)]
      .filter(({ address, message }) => !seen.has(address + message) && seen.add(address + message));
    const sections = CHANGE_SECTIONS.map((name) => [name, changes.filter((change) => change.section === name)]).filter(([, list]) => list.length);
    const blocked = checked.problems.length > 0;
    fill(`Publish ${plural(changes.length, 'change')}?`, [
      make('p', { class: 'dialog-lead', text: `${changes.length === 1 ? 'It goes live on www.7mxd.me' : 'They go live on www.7mxd.me together,'} about a minute after you publish.` }),
      notes('Fix these first', checked.problems, 'problem'),
      notes('Worth a look', warnings, 'warning'),
      make('div', { class: 'dialog-list' }, sections.map(([name, list]) => make('section', {}, [make('h3', { text: name }), make('ul', {}, list.map(changeRow))]))),
    ], [button('Cancel', close), button('Publish', send, { class: 'button primary', disabled: blocked })]);
    dialog.querySelector(blocked ? '#dialog-title' : '.dialog-foot .primary').focus();
  }

  async function send() {
    if (sending) return;
    sending = true;
    ctx.busy(true);
    const count = store.changes().length;
    fill('Publishing…', [make('p', { class: 'dialog-lead', role: 'status', text: 'Sending your changes to the site.' })], []);
    try {
      const next = plan();
      const result = await publish(next, ctx.client());
      sending = false;
      await ctx.published(next, result);
      fill('Published', [make('p', { class: 'dialog-lead', role: 'status', text: result.commit
        ? `${plural(count, 'change')} on the way. www.7mxd.me shows ${count === 1 ? 'it' : 'them'} in about a minute.` : 'The live site already says the same, so there was nothing to send.' })],
      [button('Done', close, { class: 'button primary' })]);
      dialog.querySelector('.primary').focus();
    } catch (error) {
      sending = false;
      await failed(error);
    } finally {
      sending = false;
      ctx.busy(false);
    }
  }

  async function failed(error) {
    if (error.problems) { review(); return; }
    if (error.unauthorized) {
      const wrong = make('p', { class: 'field-error', role: 'alert', hidden: true });
      fill('Sign in again', [make('p', { class: 'dialog-lead', text: 'Your sign-in has ended. Your changes are kept on this device.' }), wrong], [
        button('Not now', close), button('Sign in', async () => {
          try { await ctx.signIn(); review(); } catch (e) { wrong.textContent = e.message; wrong.hidden = false; }
        }, { class: 'button primary' })]);
      dialog.querySelector('.primary').focus();
      return;
    }
    if (error.conflict) {
      try {
        const live = await ctx.refetch(error.paths ?? []);
        const { conflicts } = store.rebase(live);
        if (conflicts.length) store.rebase(live, { prefer: await askConflicts(conflicts) });
        if (store.changes().length) review();
        else fill('Nothing left to publish', [make('p', { class: 'dialog-lead', text: 'The live site already has what you kept.' })], [button('Done', close, { class: 'button primary' })]);
      } catch (e) { broken(e); }
      return;
    }
    broken(error);
  }
  function broken(error) {
    fill('Not published', [make('p', { class: 'dialog-lead', role: 'alert', text: error.message }),
      make('p', { text: 'Your changes are kept on this device. Nothing on the site has changed.' })],
    [button('Close', close), button('Try again', review, { class: 'button primary' })]);
    dialog.querySelector('.primary').focus();
  }

  /** One question per part of the site that changed in both places. */
  function askConflicts(names) {
    return new Promise((resolve) => {
      dialog.dataset.asking = '';
      const answers = {};
      const group = names.map((name) => {
        const words = ctx.nameOf(name);
        const option = (value, label) => {
          const input = make('input', { type: 'radio', name: `conflict-${name}`, value });
          input.addEventListener('change', () => { answers[name] = value; go.disabled = names.some((n) => !answers[n]); });
          return make('label', { class: 'check' }, [input, label]);
        };
        return make('fieldset', { class: 'conflict' }, [make('legend', { text: words }), option('mine', 'Keep mine'), option('live', 'Take the live one')]);
      });
      const go = button('Continue', () => { delete dialog.dataset.asking; resolve(answers); }, { class: 'button primary', disabled: true });
      fill('The site changed too', [make('p', { class: 'dialog-lead', text: 'These parts were changed here and on the live site. Choose which one to keep. The other one is replaced.' }), ...group], [go]);
      dialog.querySelector('input').focus();
    });
  }

  return {
    open(returnFocus) { back = returnFocus; review(); },
    async resolve(names) { const answers = await askConflicts(names); close(); return answers; },
    /** A yes or a no. */
    ask({ title, text, yes, no = 'Cancel' }) {
      return new Promise((resolve) => {
        let answer = false;
        back = () => resolve(answer);
        fill(title, [make('p', { class: 'dialog-lead', text })], [button(no, close), button(yes, () => { answer = true; close(); }, { class: 'button primary' })]);
        dialog.querySelector('.dialog-foot button').focus();
      });
    },
    get showing() { return dialog.open; },
    get sending() { return sending; },
  };
}
