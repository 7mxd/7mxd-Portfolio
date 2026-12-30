import { loadSiteData } from './data.js';
import { buildTimeline } from './timeline.js';
import { initTheme } from './theme.js';
import { renderAll } from './render.js';
import { initBanner } from './banner.js';
import { initRail } from './rail.js';
import { initSpin } from './spin.js';

/** Mark keyboard users so focus rings appear only when they are useful. */
function trackKeyboardUse(doc) {
  doc.addEventListener('keydown', (event) => {
    if (event.key === 'Tab') doc.documentElement.classList.add('using-keyboard');
  });
  doc.addEventListener('pointerdown', () => {
    doc.documentElement.classList.remove('using-keyboard');
  });
}

function initMobileNav(doc) {
  const toggle = doc.querySelector('.nav-menu-toggle');
  const links = doc.getElementById('nav-links');
  if (!toggle || !links) return;

  const setOpen = (open) => {
    toggle.setAttribute('aria-expanded', String(open));
    links.classList.toggle('is-open', open);
    doc.body.classList.toggle('nav-open', open);
  };

  toggle.addEventListener('click', () => {
    setOpen(toggle.getAttribute('aria-expanded') !== 'true');
  });
  links.addEventListener('click', (event) => {
    if (event.target.closest('a')) setOpen(false);
  });
  doc.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && toggle.getAttribute('aria-expanded') === 'true') {
      setOpen(false);
      toggle.focus();
    }
  });
}

/** Say which edges of a swipeable link row hide more pills; the CSS fades them. */
function markScrollRows(doc) {
  for (const row of doc.querySelectorAll('.work-links')) {
    const update = () => {
      row.classList.toggle('more-start', row.scrollLeft > 1);
      row.classList.toggle('more-end', row.scrollLeft < row.scrollWidth - row.clientWidth - 1);
    };
    row.addEventListener('scroll', update, { passive: true });
    new ResizeObserver(update).observe(row);
  }
}

/** "Updated 14 Oct 2026" under the hero's CV button: the newest commit on main
 *  that touched the CV path settings.json names, so it moves with every new CV
 *  and can never go stale the way a hand-kept date would. Public API, no token;
 *  on any failure (offline, rate limit) the caption stays hidden. */
async function showCvUpdated(doc, cvPath) {
  const slot = doc.querySelector('[data-cv-updated]');
  if (!slot || !cvPath) return;
  try {
    const res = await fetch(`https://api.github.com/repos/7mxd/7mxd-Portfolio/commits?sha=main&per_page=1&path=${encodeURIComponent(cvPath)}`);
    if (!res.ok) return;
    const iso = (await res.json())[0]?.commit?.committer?.date;
    if (!iso) return;
    const time = slot.querySelector('time');
    time.dateTime = iso.slice(0, 10);
    time.textContent = new Date(iso).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
    slot.hidden = false;
  } catch { /* leave it hidden */ }
}

async function boot() {
  initTheme(document, window.localStorage, window.matchMedia('(prefers-color-scheme: dark)'));
  trackKeyboardUse(document);
  initMobileNav(document);

  try {
    const data = await loadSiteData();
    renderAll(document, data, buildTimeline(data));
    showCvUpdated(document, data.settings.cv.path);
    markScrollRows(document);
    initRail(document);
    // One thing moves at a time: the banner lands, then the portrait turns.
    const spin = initSpin(document);
    initBanner(document, () => window.localStorage).then(spin.intro);
  } catch (error) {
    console.error(error);
    const main = document.getElementById('main');
    if (main) {
      main.innerHTML = '<p class="load-error">The page content could not be loaded. Please refresh.</p>';
    }
  } finally {
    // Marks the moment this page's own first render — success or failure —
    // has landed. The admin's live preview (admin/preview.js) loads this
    // same page in an iframe and must not paint an edit before this point,
    // or this render would land after it and silently overwrite it.
    document.documentElement.dataset.rendered = 'true';
    document.dispatchEvent(new Event('site:rendered'));
  }
}

boot();
