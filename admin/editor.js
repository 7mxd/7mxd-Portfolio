/** The page itself, made editable: pressing, typing, outlines, keyboard.
 *
 *  The page is the site's own, in a frame. It is drawn again after every
 *  change, so nothing here holds on to one of its elements for long: what is
 *  selected is an address, and the element is looked up when it is needed. */
import { describe, shownText } from './describe.js';
import { createTextSession, forPage, hide, remove, show } from './edits.js';
import { canType, startTyping } from './inline-text.js';
import { createOverlay, placePanel, tightRect } from './overlay.js';
import { createPanel, isHidden } from './panel.js';
import { createHeldUrls, createPreview, swapHeld } from './preview.js';
import { el } from './ui.js';

const PHONE = 375;
const DESKTOP = 1280;
const TOAST_FOR = 8000;

/** `ctx`: store, registry, client, uploads, uploading(n), announce(text),
 *  undo(), redo(), changed({ width, theme, mode }), closeMenus(), focusBar(),
 *  toasts (where the line with Undo is shown), blocked() → true while a dialog is up. */
export function createEditor(host, ctx) {
  const doc = host.ownerDocument;
  const win = doc.defaultView;
  const { store } = ctx;
  const iframe = host.querySelector('iframe');
  const stage = host.querySelector('.stage');
  const frameBox = host.querySelector('.stage-frame');
  const isPhone = () => win.innerWidth < 700;
  const touch = win.matchMedia('(pointer: coarse)');
  const heldUrls = createHeldUrls(ctx.uploads);

  let mode = 'edit';
  let width = win.innerWidth < 700 ? 'phone' : 'desktop';
  let theme = null;
  let scale = 1;
  let selected = null;   // { address, stamped, nth }
  let hovered = null;    // { address, nth }
  let typing = null;
  let side = null;
  let toShow = null;     // an address to bring into view once it is drawn
  let lastFocus = null;
  let flashing = 0;

  const page = () => iframe.contentDocument;

  // --- Finding things in the page ------------------------------------------------------

  const marked = (address) => [...page()?.querySelectorAll('[data-edit]') ?? []].filter((node) => node.dataset.edit === address);
  const drawn = (node) => {
    const rect = tightRect(node);
    return rect.width > 1 && rect.height > 1 && page().defaultView.getComputedStyle(node).visibility !== 'hidden';
  };
  /** The element an address is drawn as. `nth` tells apart two that show the
   *  same thing, such as the name in the bar and in the footer. */
  function elementAt(address, nth = 0) {
    const all = marked(address);
    return all[nth] && drawn(all[nth]) ? all[nth] : all.find(drawn) ?? null;
  }
  function selectedElement() {
    if (!selected) return null;
    if (typing) return typing.el;
    const part = describe(selected.address, store.data);
    if (!part) return null;
    const names = [selected.address, selected.stamped, part.text?.address, ...(part.fields ?? []).map((field) => field.address), part.headingOf, ...(part.parents ?? [])];
    for (const name of names) {
      const found = name && elementAt(name, name === (selected.stamped ?? selected.address) ? selected.nth : 0);
      if (found) return found;
    }
    return null;
  }
  /** What a press at this point means. A button for screen readers can lie over
   *  the whole photograph, so one of those gives way to what is under it. */
  function hit(x, y) {
    const found = [];
    for (const node of page().elementsFromPoint(x, y)) {
      const at = node.closest('[data-edit]');
      if (at && !found.includes(at)) found.push(at);
    }
    const parts = found.map((node) => ({ node, part: describe(node.dataset.edit, store.data) })).filter(({ part }) => part);
    if (!parts.length) return null;
    // Words set along a curve only answer on their letters.
    if (parts[0].part.kind === 'section') {
      const curved = [...page().querySelectorAll('svg text[data-edit], svg text [data-edit]')].find((node) => {
        const box = node.getBoundingClientRect();
        return x >= box.left && x <= box.right && y >= box.top && y <= box.bottom;
      });
      const part = curved && describe(curved.dataset.edit, store.data);
      if (part) parts.unshift({ node: curved, part });
    }
    const [first] = parts;
    const spoken = first.part.inline === false && !first.node.textContent.trim();
    const under = spoken && parts.find(({ node }) => node !== first.node && !node.contains(first.node));
    const { node } = under || first;
    return { node, address: node.dataset.edit, nth: marked(node.dataset.edit).indexOf(node) };
  }

  // --- Selecting ------------------------------------------------------------------------

  /** `focus`: into the panel, at the field for what was asked for. `keep`: the
   *  same element under a new address, after a move. */
  /** `focus`: true for the first field of the panel, or the address of one. */
  function select(address, { focus = false, keep = false, nth = 0, scroll = true, quiet = false } = {}) {
    commit();
    const part = address && describe(address, store.data);
    if (!part) { deselect(); return null; }
    if (mode !== 'edit') setMode('edit');
    if (selected?.address !== part.address) side = null;
    selected = { address: part.address, stamped: part.stamped ?? null, nth };
    hovered = null;
    const field = part.stamped && part.text ? part.text.address : true;
    panel.show(part.address, { focus: focus === true ? field : focus });
    layout();
    if (scroll) reveal(address);
    if (!quiet && !keep) ctx.announce(`${part.name} selected.`);
    overlay.wake();
    return part;
  }
  function deselect({ focus = false } = {}) {
    commit();
    const from = selected;
    const element = selectedElement();
    selected = null;
    panel.close();
    layout();
    overlay.wake();
    if (focus && from) focusElement(element);
  }
  function focusElement(element) {
    iframe.focus();
    // Whoever went up from a part to what holds it is still at that part.
    const at = page()?.activeElement;
    if (element && at?.closest('[data-edit]') && element.contains(at)) return;
    const target = element?.closest('a, button, [tabindex]') ?? element?.querySelector('a, button, [tabindex]');
    target?.focus({ preventScroll: true });
  }
  /** Up to what holds it, then to nothing. */
  function up() {
    const part = selected && describe(selected.address, store.data);
    if (part?.parents?.length) select(part.parents[0], { scroll: false });
    else deselect({ focus: true });
  }
  function reveal(address) {
    toShow = address;
    const element = selectedElement();
    if (!element || !preview.ready) return;
    toShow = null;
    const calm = win.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const go = (how, top) => page().defaultView[how]({ top, behavior: calm ? 'instant' : 'smooth' });
    // The bar is always in sight. The banner stays with it on a wide window, but
    // lifts out of sight as the page scrolls, so only the top surely shows it.
    if (element.closest('.site-nav-wrap')) return;
    if (element.closest('[data-now-building]')) { go('scrollTo', 0); return; }
    const rect = element.getBoundingClientRect();
    // Asked of the frame from outside: its own window hears of a new size late.
    const high = iframe.offsetHeight;
    // The site's own bar covers the top of the page.
    if (rect.top >= 70 && rect.bottom <= high - 20) return;
    if (rect.top < high * 0.5 && rect.top >= 70 && rect.height > high * 0.5) return;
    const top = rect.height > high * 0.6 ? rect.top - 90 : rect.top + rect.height / 2 - high / 2;
    go('scrollBy', top);
  }

  // --- Typing in the page ------------------------------------------------------------------

  function textElement(part, node) {
    if (!part?.text || part.inline === false || part.text.inline === false || isHidden(part, store.data)) return null;
    const { address } = part.text;
    if (node && !node.contains(elementAt(address)) && node.dataset.edit !== address) {
      return !node.childElementCount && node.textContent.trim() === shownText(address, store.data) && canType(node) ? node : null;
    }
    const own = node?.dataset.edit === address ? node : elementAt(address);
    return canType(own) && !own.querySelector('[data-edit]') ? own : null;
  }
  function type(part, node, point) {
    const target = textElement(part, node);
    if (!target) return false;
    panel.commit();
    const session = createTextSession(store, part.text);
    host.dataset.typing = '';
    typing = startTyping(target, session, { point, dir: part.text.dir, onEnd(result, how) {
      typing = null;
      delete host.dataset.typing;
      if (result.refused) toast(`${part.name} cannot be empty.`, null);
      if (result.removed) { said(`${part.name} deleted.`); deselect(); }
      else if (how === 'enter') ctx.announce(result.changed ? `${part.name} changed.` : 'Nothing changed.');
      else if (how === 'escape') ctx.announce('Change dropped.');
      layout();
      preview.update({ delay: 0 });
      panel.refresh();
      if (how !== 'left' && !result.removed) focusElement(selectedElement());
    } });
    layout();
    overlay.wake();
    return true;
  }
  /** Finish whatever is being typed, here or in the panel. */
  function commit() {
    typing?.end('left');
    panel.commit();
  }

  // --- What the panel and the menus ask for ---------------------------------------------------

  const toastBox = el(doc, 'div', { class: 'toast', hidden: true });
  ctx.toasts.append(toastBox);
  let toastTimer = 0;
  let toastUndoes = false;
  /** `action`: `{ label, run }`, Undo if nothing is said, null for none. */
  function toast(text, action = { label: 'Undo', run: () => ctx.undo() }) {
    if (ctx.muted?.()) return;
    clearTimeout(toastTimer);
    const close = () => { toastBox.hidden = true; };
    toastBox.replaceChildren(el(doc, 'span', { text }), ...(action ? [el(doc, 'button', { type: 'button', text: action.label, onclick: () => { close(); action.run(); } })] : []));
    toastBox.hidden = false;
    toastUndoes = action?.label === 'Undo';
    const later = () => { toastTimer = setTimeout(() => (toastBox.matches(':hover, :focus-within') ? later() : close()), TOAST_FOR); };
    later();
    ctx.announce(text);
  }
  const said = (text) => toast(text);

  /** The nearest part above this one that is still on the page. */
  function above(part) {
    return (part.parents ?? []).map((address) => elementAt(address)).find(Boolean) ?? null;
  }
  const actions = {
    hide(address) {
      const part = describe(address, store.data);
      const parent = above(part);
      commit();
      hide(store, address);
      const word = part.hide?.word;
      said(`${word === 'section' ? `Section "${shownText(part.text?.address ?? address, store.data) || part.name}"` : part.name} hidden${word && word !== 'section' ? ` ${word}` : ''}.`);
      deselect();
      focusElement(parent);
    },
    remove(address) {
      const part = describe(address, store.data);
      const parent = above(part);
      panel.commit();
      remove(store, address);
      said(`${part.name} deleted.`);
      deselect();
      focusElement(parent);
    },
    show(address, at) {
      commit();
      show(store, address, at);
      const part = select(address);
      if (part) ctx.announce(`${part.name} shown.`);
    },
  };

  const showHeld = (img) => {
    const holder = { querySelectorAll: () => [img] };
    swapHeld(holder, ctx.uploads, heldUrls.urlFor);
  };
  const panel = createPanel(stage, {
    store, registry: ctx.registry, client: ctx.client, showHeld, isPhone, said, notice: (text) => toast(text, null), announce: ctx.announce, uploading: ctx.uploading,
    select: (address, options) => select(address, options),
    close: () => deselect({ focus: true }),
    gone: () => deselect(),
    hide: actions.hide, remove: actions.remove,
    typeInPage: (address) => type(describe(address, store.data)),
    canType: (part) => (touch.matches || isPhone()) && Boolean(textElement(part)),
  });

  const overlay = createOverlay(host.querySelector('.stage-overlay'), {
    measure() {
      const name = (address) => describe(address, store.data)?.name ?? '';
      const at = (node) => {
        const rect = tightRect(node);
        return { x: rect.x * scale + frameBox.offsetLeft, y: rect.y * scale + frameBox.offsetTop, width: rect.width * scale, height: rect.height * scale };
      };
      const chosen = selectedElement();
      const over = hovered && hovered.node?.isConnected && (hovered.node !== chosen) ? hovered.node : null;
      return {
        selected: chosen && { rect: at(chosen), name: name(selected.address), below: isPhone() },
        hovered: over && !typing ? { rect: at(over), name: name(hovered.address) } : null,
      };
    },
    onFrame({ selected: found }) {
      if (!panel.open || isPhone()) { panel.root.style.transform = ''; toastBox.classList.remove('is-high'); return; }
      const size = { width: panel.root.offsetWidth, height: panel.root.offsetHeight };
      const room = { width: stage.clientWidth, height: stage.clientHeight };
      const place = placePanel({ element: found?.rect ?? { x: 0, y: 0, width: 0, height: 0 }, panel: size, stage: room, side });
      side = place.side;
      panel.root.style.transform = `translate(${Math.round(place.x)}px, ${Math.round(place.y)}px)`;
      // The line with Undo goes to the top when the panel is where it would be.
      const half = toastBox.offsetWidth / 2;
      toastBox.classList.toggle('is-high', place.y + size.height > room.height - 80
        && place.x < room.width / 2 + half && place.x + size.width > room.width / 2 - half);
    },
  });

  // --- The page being drawn --------------------------------------------------------------------

  const escape = (text) => text.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
  function marks() {
    if (mode !== 'edit') return undefined;
    const mark = (address) => ` data-edit="${escape(address)}"`;
    mark.el = (node, address) => node.setAttribute('data-edit', address);
    return mark;
  }
  const preview = createPreview(iframe, () => forPage({ ...store.data, registry: ctx.registry }), {
    mark: marks,
    busy: () => Boolean(typing),
    onDraw(frame) {
      swapHeld(frame, ctx.uploads, heldUrls.urlFor);
      heldUrls.sweep();
      attach(frame);
      setStops(frame);
      if (lastFocus && doc.activeElement === iframe && frame.activeElement === frame.body) {
        marked(lastFocus.address)[lastFocus.nth]?.focus({ preventScroll: true });
      }
      hovered = null;
      if (toShow) reveal(toShow);
      overlay.wake();
    },
  });
  /** Tab reaches every piece that can be changed, in reading order. */
  function setStops(frame) {
    for (const node of frame.querySelectorAll('[data-edit-stop]')) {
      node.removeAttribute('tabindex');
      node.removeAttribute('data-edit-stop');
    }
    if (mode !== 'edit') return;
    for (const node of frame.querySelectorAll('[data-edit]')) {
      if (node.querySelector('[data-edit]') || node.closest('a, button') || node.hasAttribute('tabindex')) continue;
      node.setAttribute('tabindex', '0');
      node.setAttribute('data-edit-stop', '');
    }
  }

  // --- Presses and keys in the page ---------------------------------------------------------------

  let attached = null;
  function attach(frame) {
    if (attached === frame) return;
    attached = frame;
    const view = frame.defaultView;
    // The admin and the site share one store of preferences. Looking at the
    // page in the dark here must not change what the next visit looks like.
    const { setItem } = view.Storage.prototype;
    view.Storage.prototype.setItem = function guarded(key, value) {
      if (key !== 'theme') setItem.call(this, key, value);
    };
    if (theme) frame.documentElement.dataset.theme = theme;
    else theme = frame.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
    ctx.changed({ theme });
    new view.MutationObserver(() => {
      theme = frame.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
      ctx.changed({ theme });
    }).observe(frame.documentElement, { attributes: true, attributeFilter: ['data-theme'] });

    const on = (type, handler, options) => view.addEventListener(type, handler, { capture: true, ...options });
    const ours = (event) => mode === 'edit' && !typing?.el.contains(event.target);
    const stop = (event) => { event.preventDefault(); event.stopImmediatePropagation(); };
    let pointer = 'mouse';
    on('pointerdown', (event) => {
      ctx.closeMenus();
      pointer = event.pointerType;
      if (ours(event)) event.stopImmediatePropagation();
    });
    for (const type of ['mousedown', 'auxclick', 'dblclick', 'submit', 'dragstart']) {
      on(type, (event) => { if (ours(event) || (type === 'auxclick' && mode === 'edit')) stop(event); });
    }
    for (const type of ['pointerup', 'mouseup', 'pointerover', 'mouseover', 'mouseenter']) on(type, (event) => { if (ours(event)) event.stopImmediatePropagation(); });
    on('click', (event) => {
      if (mode === 'view') { openLink(event); return; }
      // A press that places the caret in a link's words must not follow it.
      stop(event);
      if (!ours(event)) return;
      const pressed = event.detail === 0
        ? { node: event.target.closest('[data-edit]') } : hit(event.clientX, event.clientY);
      if (!pressed?.node) { deselect(); return; }
      press(pressed, { x: event.clientX, y: event.clientY }, pointer === 'mouse');
    });
    on('pointermove', (event) => {
      if (mode !== 'edit' || event.pointerType !== 'mouse') return;
      const found = typing?.el.contains(event.target) ? null : hit(event.clientX, event.clientY);
      if (found?.node === hovered?.node) return;
      hovered = found;
      overlay.wake();
    });
    frame.documentElement.addEventListener('pointerleave', () => { hovered = null; overlay.wake(); });
    on('scroll', () => overlay.wake(), { passive: true });
    on('focusin', (event) => {
      const node = event.target.closest?.('[data-edit]');
      if (mode !== 'edit' || !node || typing) return;
      lastFocus = { address: node.dataset.edit, nth: marked(node.dataset.edit).indexOf(node) };
      if (node.matches(':focus-visible')) { hovered = { node, address: node.dataset.edit }; overlay.wake(); }
    });
    on('keydown', (event) => {
      if (keys(event)) return;
      if (mode !== 'edit' || typing || event.metaKey || event.ctrlKey || event.altKey) return;
      if (event.key === 'Escape' && selected) { stop(event); up(); }
      if (event.key === 'Enter' || event.key === ' ') {
        const node = event.target.closest?.('[data-edit]') ?? event.target.querySelector?.('[data-edit]');
        if (!node || event.target === frame.body) return;
        stop(event);
        press({ node }, null, true, true);
      }
    });
    on('pagehide', () => commit());
  }
  function press({ node, nth = marked(node.dataset.edit).indexOf(node) }, point, byMouse, byKey = false) {
    const address = node.dataset.edit;
    const before = selected && `${selected.address}|${selected.nth}`;
    const part = describe(address, store.data);
    if (!part) return;
    const again = before === `${part.address}|${nth}`;
    const words = textElement(part, node);
    const straightIn = words && (byKey ? part.kind === 'text' : byMouse || again);
    select(address, { nth, scroll: false, focus: byKey && !straightIn });
    // The press may have ended another edit, and the page may be drawn again
    // for it, so the element is asked for afresh.
    if (straightIn) type(part, node.isConnected ? node : marked(address)[nth], point);
    else if (isPhone()) reveal(address);
  }
  /** Looking at the page: links work, but never take the editor away. */
  function openLink(event) {
    const link = event.target.closest?.('a[href]');
    if (!link || link.hasAttribute('download')) return;
    if (link.getAttribute('href').startsWith('#')) return;
    event.preventDefault();
    win.open(link.href, '_blank', 'noopener');
  }

  /** The keys that work everywhere. */
  function keys(event) {
    if (ctx.blocked()) return false;
    const mod = event.metaKey || event.ctrlKey;
    if (mod && !event.altKey && ['z', 'y'].includes(event.key.toLowerCase())) {
      event.preventDefault();
      event.stopPropagation();
      if (event.shiftKey || event.key.toLowerCase() === 'y') ctx.redo();
      else ctx.undo();
      return true;
    }
    if (event.key !== 'F6') return false;
    event.preventDefault();
    const inPage = !host.offsetParent ? [] : ['page', ...(panel.open ? ['panel'] : [])];
    const places = [...inPage, ...(inPage.length ? [] : ['fields']), 'bar'];
    const active = doc.activeElement;
    const now = active === iframe ? 'page' : panel.root.contains(active) ? 'panel' : active?.closest('#topbar') ? 'bar' : 'fields';
    const next = places[(Math.max(0, places.indexOf(now)) + (event.shiftKey ? places.length - 1 : 1)) % places.length];
    if (next === 'page') focusElement(selectedElement() ?? (lastFocus && marked(lastFocus.address)[lastFocus.nth]) ?? page()?.querySelector('[data-edit]'));
    else if (next === 'panel') panel.root.querySelector('h2').focus();
    else if (next === 'bar') ctx.focusBar();
    else doc.querySelector('#panel').focus();
    return true;
  }
  doc.addEventListener('keydown', (event) => {
    if (keys(event) || event.defaultPrevented) return;
    if (event.key === 'Escape' && selected && !ctx.blocked() && host.offsetParent && !panel.root.contains(event.target)) up();
  });

  // --- Fitting the page to the window ---------------------------------------------------------------

  function layout() {
    const room = stage.clientWidth;
    if (!room) return;
    const sheet = isPhone() && panel.open && !typing ? panel.root.offsetHeight : 0;
    const tall = stage.clientHeight - sheet;
    // On a phone, its own width is the phone width.
    const wide = width === 'desktop' ? (win.innerWidth >= 1024 ? room : DESKTOP) : (room <= 430 ? room : PHONE);
    scale = Math.min(1, room / wide);
    iframe.style.width = `${wide}px`;
    iframe.style.height = `${tall / scale}px`;
    iframe.style.transform = scale === 1 ? '' : `scale(${scale})`;
    Object.assign(frameBox.style, { left: `${(room - wide * scale) / 2}px`, width: `${wide * scale}px`, height: `${tall}px` });
    frameBox.dataset.width = width;
    overlay.wake();
  }
  new win.ResizeObserver(layout).observe(stage);
  new win.ResizeObserver(layout).observe(panel.root);
  // The keyboard of a phone covers the bottom of the window and tells only this.
  win.visualViewport?.addEventListener('resize', () => {
    const covered = Math.max(0, win.innerHeight - win.visualViewport.height - win.visualViewport.offsetTop);
    host.style.setProperty('--admin-keyboard', `${isPhone() ? covered : 0}px`);
  });
  doc.addEventListener('visibilitychange', () => { if (doc.hidden) commit(); });

  function setMode(next) {
    if (mode === next) return;
    commit();
    if (next === 'view') deselect();
    mode = next;
    hovered = null;
    host.dataset.mode = mode;
    ctx.changed({ mode });
    preview.update({ delay: 0 });
    ctx.announce(mode === 'view' ? 'Viewing. The page works as it does for visitors.' : 'Editing.');
  }

  store.subscribe(() => {
    // Its Undo would take back the newer change instead.
    if (toastUndoes) toastBox.hidden = true;
    preview.update({ delay: typing || panel.typing ? 200 : 0 });
    panel.refresh();
    if (selected && !describe(selected.address, store.data)) deselect();
  });
  host.dataset.mode = mode;
  layout();
  preview.update({ delay: 0 });

  return {
    commit, select, deselect, setMode, toast, layout,
    show: actions.show,
    /** Where an undo or a redo took effect: selected if something was, and
     *  brought into view with its outline for a moment if not. */
    point(address) {
      const part = address && describe(address, store.data);
      if (!part || mode !== 'edit') return;
      if (selected) { select(address, { quiet: true }); return; }
      clearTimeout(flashing);
      preview.update({ delay: 0 });
      flashing = setTimeout(() => {
        const node = elementAt(address) ?? elementAt(part.address);
        if (!node || selected) return;
        const rect = node.getBoundingClientRect();
        const high = page().defaultView.innerHeight;
        if (rect.bottom < 0 || rect.top > high) page().defaultView.scrollBy({ top: rect.top - high / 3, behavior: 'instant' });
        hovered = { node, address: part.address };
        overlay.wake();
        flashing = setTimeout(() => { hovered = null; overlay.wake(); }, 1500);
      }, 60);
    },
    setWidth(next) { commit(); width = next; layout(); ctx.changed({ width }); },
    setTheme(next) { theme = next; const root = page()?.documentElement; if (root) root.dataset.theme = next; ctx.changed({ theme }); },
    redraw() { preview.update({ delay: 0 }); },
    get width() { return width; },
    get selected() { return selected?.address ?? null; },
  };
}
