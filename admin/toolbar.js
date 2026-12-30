/** The bar along the top. It is built once and then told what is so:
 *  `update(state)` changes only what it is given. */
import { el, iconButton } from './ui.js';

/** `on`: undo, redo, width('desktop'|'phone'), theme('light'|'dark'),
 *  mode('edit'|'view'), view('page'|'fields'), publish, select(address),
 *  show(address, at), signOut, discard. */
export function createToolbar(host, on) {
  const doc = host.ownerDocument;
  const make = (tag, props, children) => el(doc, tag, props, children);
  const state = { canUndo: false, canRedo: false, width: 'desktop', theme: 'light', mode: 'edit', view: 'page',
    count: 0, hidden: [], publishing: false, uploading: 0, who: '', status: '' };
  const groups = [];

  const group = (name, label, choices, extra = '') => {
    const buttons = choices.map(([value, text]) => make('button', { type: 'button', class: 'segment', 'aria-pressed': 'false', text, onclick: () => on[name](value) }));
    groups.push(() => buttons.forEach((button, i) => button.setAttribute('aria-pressed', String(state[name] === choices[i][0]))));
    return make('div', { class: `segments ${extra}`, role: 'group', 'aria-label': label }, buttons);
  };
  const WIDTH = ['width', 'Page width', [['desktop', 'Desktop'], ['phone', 'Phone']]];
  const THEME = ['theme', 'Colours', [['light', 'Light'], ['dark', 'Dark']]];

  // --- Menus that open under the bar ---------------------------------------------------
  let openMenu = null;
  function closeMenus({ focus } = {}) {
    if (!openMenu) return;
    const { button, menu } = openMenu;
    openMenu = null;
    menu.hidden = true;
    button.setAttribute('aria-expanded', 'false');
    if (focus) (button.offsetParent ? button : more).focus();
  }
  function toggle(button, menu) {
    const opening = openMenu?.menu !== menu;
    closeMenus();
    if (!opening) return;
    openMenu = { button, menu };
    menu.hidden = false;
    button.setAttribute('aria-expanded', 'true');
    menu.querySelector('button')?.focus();
  }
  doc.addEventListener('pointerdown', (event) => {
    if (openMenu && !openMenu.menu.contains(event.target) && !event.target.closest?.('[aria-expanded]')) closeMenus();
  });
  host.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && openMenu) { event.preventDefault(); event.stopPropagation(); closeMenus({ focus: true }); }
  });

  const undo = iconButton(doc, 'undo', 'Undo', { onclick: () => on.undo(), title: 'Undo' });
  const redo = iconButton(doc, 'redo', 'Redo', { onclick: () => on.redo(), title: 'Redo' });
  const view = make('button', { type: 'button', class: 'button bar-view page-only', onclick: () => on.mode(state.mode === 'edit' ? 'view' : 'edit') });
  const hiddenMenu = make('div', { class: 'menu', id: 'menu-hidden', role: 'group', 'aria-label': 'Hidden parts', hidden: true });
  const hidden = make('button', { type: 'button', class: 'button quiet page-only bar-wide', 'aria-expanded': 'false', 'aria-controls': 'menu-hidden', onclick: () => toggle(hidden, hiddenMenu) });
  const hiddenInMore = make('button', { type: 'button', class: 'menu-item page-only bar-narrow', 'aria-expanded': 'false', onclick: () => toggle(more, hiddenMenu) });
  const fields = make('button', { type: 'button', class: 'button quiet bar-wide', onclick: () => on.view(state.view === 'page' ? 'fields' : 'page') });
  const fieldsInMore = make('button', { type: 'button', class: 'menu-item bar-narrow', onclick: () => { closeMenus(); on.view(state.view === 'page' ? 'fields' : 'page'); } });
  const who = make('p', { class: 'menu-note' });
  const discard = make('button', { type: 'button', class: 'menu-item', text: 'Discard all changes', onclick: () => { closeMenus(); on.discard(); } });
  const moreMenu = make('div', { class: 'menu', id: 'menu-more', role: 'group', 'aria-label': 'More', hidden: true }, [
    make('div', { class: 'menu-groups bar-narrow page-only' }, [group(...WIDTH), group(...THEME)]),
    hiddenInMore, fieldsInMore, discard, who,
    make('button', { type: 'button', class: 'menu-item', text: 'Sign out', onclick: () => on.signOut() })]);
  const more = iconButton(doc, 'more', 'More', { 'aria-expanded': 'false', 'aria-controls': 'menu-more', class: 'tool bar-more', onclick: () => toggle(more, moreMenu) });
  const status = make('p', { class: 'bar-status', role: 'status' });
  const publish = make('button', { type: 'button', class: 'button primary', onclick: () => on.publish() });

  host.append(undo, redo, group(...WIDTH, 'page-only bar-wide'), group(...THEME, 'page-only bar-wide'),
    group('mode', 'Editing or viewing', [['edit', 'Edit'], ['view', 'View']], 'page-only bar-wide'),
    make('span', { class: 'spacer' }), status, hidden, fields, view, more, publish, hiddenMenu, moreMenu);

  function drawHidden() {
    hiddenMenu.replaceChildren(...(state.hidden.length ? state.hidden.map(({ address, name, at }) => make('div', { class: 'menu-row' }, [
      make('span', { text: name }),
      make('button', { type: 'button', class: 'text-button', 'aria-label': `Show ${name}`, text: 'Show', onclick: () => { closeMenus({ focus: true }); on.show(address, at); } })]))
      : [make('p', { class: 'menu-note', text: 'Nothing is hidden.' })]));
  }

  function update(changes) {
    const list = changes.hidden && JSON.stringify(changes.hidden) !== JSON.stringify(state.hidden);
    Object.assign(state, changes);
    undo.disabled = !state.canUndo || state.publishing;
    redo.disabled = !state.canRedo || state.publishing;
    for (const set of groups) set();
    host.dataset.view = state.view;
    view.textContent = state.mode === 'edit' ? 'View' : 'Edit';
    const count = `Hidden (${state.hidden.length})`;
    if (hidden.textContent !== count) { hidden.textContent = count; hiddenInMore.textContent = count; }
    fields.textContent = state.view === 'page' ? 'All fields' : 'Back to page';
    fieldsInMore.textContent = fields.textContent;
    who.textContent = state.who ? `Signed in as ${state.who}` : 'Signed in';
    if (status.textContent !== state.status) status.textContent = state.status;
    discard.disabled = !state.count || state.publishing;
    publish.textContent = state.publishing ? 'Publishing…' : state.uploading ? 'Adding a file…' : state.count ? `Publish ${state.count}` : 'Publish';
    publish.disabled = !state.count || state.publishing || state.uploading > 0;
    if (list || !hiddenMenu.childElementCount) drawHidden();
  }
  update({});
  return { update, closeMenus, get state() { return state; }, focus: () => (undo.disabled ? more : undo).focus() };
}
