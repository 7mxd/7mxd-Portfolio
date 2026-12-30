// js/banner.js
//
// The "now building" banner under the bar. js/render.js writes it and css drops
// it in; this closes it and rolls it up on scroll. Closing is not stored: it
// lasts until the page is loaded again, because there is no other way back to it.

/** Lifted once the page has moved, back down at the top. The gap between the two
 *  numbers stops a resting finger from flapping it. */
export function isLifted(scrollY, lifted) {
  return scrollY > (lifted ? 8 : 24);
}

/** Where a keyboard reader goes when the banner closes: the start of the bar, or
 *  the main content on a page that hides the bar or its logo and name. */
export function focusTarget(doc) {
  const home = doc.querySelector('.nav-mark');
  if (home && !home.hidden && !doc.querySelector('.site-nav-wrap')?.hidden) return home;
  const main = doc.getElementById('main');
  main.setAttribute('tabindex', '-1');
  return main;
}

/** Call straight after renderAll. Resolves when the banner has finished
 *  dropping, or at once when there is nothing to wait for. */
export async function initBanner(doc) {
  const host = doc.querySelector('[data-now-building]');

  // On the host, which survives the admin preview's re-render.
  host.addEventListener('click', (event) => {
    if (!event.target.closest('.now-close')) return;
    host.hidden = true;
    // The focused button has just gone. A keyboard click has detail 0.
    if (event.detail === 0) focusTarget(doc).focus({ preventScroll: true });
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

  if (host.hidden) return;
  const card = host.querySelector('.now-card');
  // Rejects if the banner is closed or lifted on its way down.
  await Promise.all(card.getAnimations().map((drop) => drop.finished)).catch(() => {});
  // The admin preview rewrites the card on every edit; it should drop only once.
  host.dataset.landed = '';
}
