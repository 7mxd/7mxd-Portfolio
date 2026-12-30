// js/banner.js
//
// The "now building" banner under the bar. js/render.js writes it and css drops
// it in; this remembers that a reader closed it. Remembered per project id, so
// the next thing Ahmed builds is announced to someone who closed this one.

const KEY = 'now-building-closed';

export function isDismissed(storage, id) {
  try {
    return storage.getItem(KEY) === id;
  } catch {
    return false;   // storage blocked: showing it again beats never showing it
  }
}

export function dismiss(storage, id) {
  try {
    storage.setItem(KEY, id);
  } catch { /* it closes for this visit only */ }
}

/** Lifted once the page has moved, back down at the top. The gap between the two
 *  numbers stops a resting finger from flapping it. */
export function isLifted(scrollY, lifted) {
  return scrollY > (lifted ? 8 : 24);
}

/** Call straight after renderAll, before a paint, so a closed banner never
 *  flashes. Resolves when the banner has finished dropping, or at once when
 *  there is nothing to wait for. */
export async function initBanner(doc, getStorage) {
  const host = doc.querySelector('[data-now-building]');
  let storage = null;
  try { storage = getStorage(); } catch { /* blocked outright */ }

  // On the host, which survives the admin preview's re-render.
  host.addEventListener('click', (event) => {
    if (!event.target.closest('.now-close')) return;
    dismiss(storage, host.dataset.id);
    host.hidden = true;
    // The focused button has just gone. A keyboard click has detail 0.
    if (event.detail === 0) doc.querySelector('.nav-mark').focus({ preventScroll: true });
  });

  // On a wide screen it sticks under the bar, so leaving is a move of its own.
  // On a narrow one css/layout.css ignores this and it goes up with the page.
  const win = doc.defaultView;
  const follow = () => {
    const lifted = isLifted(win.scrollY, 'lifted' in host.dataset);
    if (!lifted) delete host.dataset.lifted;
    // Lifting hides it, which would drop a keyboard reader's focus.
    else if (!host.querySelector(':focus-visible')) host.dataset.lifted = '';
  };
  win.addEventListener('scroll', follow, { passive: true });
  follow();   // a reload can start halfway down the page

  if (isDismissed(storage, host.dataset.id)) host.hidden = true;
  if (host.hidden) return;
  const card = host.querySelector('.now-card');
  // Rejects if the banner is closed or lifted on its way down.
  await Promise.all(card.getAnimations().map((drop) => drop.finished)).catch(() => {});
  // The admin preview rewrites the card on every edit; it should drop only once.
  host.dataset.landed = '';
}
