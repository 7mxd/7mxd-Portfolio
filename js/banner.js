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

  if (isDismissed(storage, host.dataset.id)) host.hidden = true;
  if (host.hidden) return;
  const card = host.querySelector('.now-card');
  // Rejects if the banner is closed on its way down.
  await Promise.all(card.getAnimations().map((drop) => drop.finished)).catch(() => {});
  // The admin preview rewrites the card on every edit; it should drop only once.
  host.dataset.landed = '';
}
