/** The preview is the site.
 *
 *  js/render.js's renderAll(doc, data, timeline) takes any document, and the
 *  admin is same-origin with the site, so the preview is an <iframe src="/">
 *  re-rendered by the site's own renderer with the edited data. There is no
 *  second renderer to keep in step — which is the whole reason this is cheap
 *  enough to build. */
import { normalizeSiteImages } from '../js/data.js';
import { buildTimeline } from '../js/timeline.js';
import { renderAll } from '../js/render.js';

/** Where a file that is not published yet can be seen. */
const plain = (path) => String(path ?? '').replace(/^(\.\.?\/|\/)+/, '').replace(/[?#].*$/, '');

/** Point everything that shows a held upload at the copy in this browser: the
 *  file is not on the server, so its own address would draw a broken picture.
 *  `urlFor(path)` gives that copy an address. */
export function swapHeld(root, uploads, urlFor) {
  if (!Object.keys(uploads).length) return;
  const held = (value) => (Object.hasOwn(uploads, plain(value)) ? urlFor(plain(value)) : null);
  for (const el of root.querySelectorAll('img, source, a')) {
    for (const name of ['src', 'href']) {
      const url = held(el.getAttribute(name));
      if (url) el.setAttribute(name, url);
    }
    const set = el.getAttribute('srcset');
    if (!set) continue;
    const next = set.split(',').map((part) => {
      const [address, ...size] = part.trim().split(/\s+/);
      return [held(address) ?? address, ...size].join(' ');
    }).join(', ');
    if (next !== set) el.setAttribute('srcset', next);
  }
}

const MIME = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', svg: 'image/svg+xml',
  webp: 'image/webp', gif: 'image/gif', avif: 'image/avif', pdf: 'application/pdf' };

/** One address per held file, given back when the file is replaced or gone. */
export function createHeldUrls(uploads) {
  const made = new Map();
  return {
    urlFor(path) {
      const { base64 } = uploads[path];
      const known = made.get(path);
      if (known?.base64 === base64) return known.url;
      if (known) URL.revokeObjectURL(known.url);
      const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
      const url = URL.createObjectURL(new Blob([bytes], { type: MIME[path.split('.').pop().toLowerCase()] ?? '' }));
      made.set(path, { base64, url });
      return url;
    },
    sweep() {
      for (const [path, { url }] of made) {
        if (!Object.hasOwn(uploads, path)) { URL.revokeObjectURL(url); made.delete(path); }
      }
    },
  };
}

/** How long the preview waits for the site inside it to say it has rendered
 *  before giving up and saying so. Generous — the iframe starts navigating
 *  at parse time and normally beats the admin's own boot — but bounded: the
 *  alternative is waiting forever behind a frame that looks like the live
 *  site and never moves again. */
export const READY_TIMEOUT = 20000;

/** `getBase` returns the full ten-key site dataset (see js/data.js's
 *  validateSiteData) as it stands now, so nothing here is ever cached.
 *
 *  - `mark` returns the function that stamps each element with its address, or
 *    undefined for the page as visitors get it.
 *  - `busy` returns true while the page must not be drawn again: someone is
 *    typing into it. `update()` is called again when they finish.
 *  - `onDraw(doc)` runs after every draw.
 *
 *  The iframe's own `load` event fires once its shell has parsed — well
 *  before js/main.js's own async data fetch resolves and calls renderAll for
 *  the first time. If the preview painted an edit in that window, the site's
 *  own un-edited first render would land right after it and silently wipe
 *  it out: no visible error, just an edit that reverted itself. So instead
 *  of trusting `load`, this waits for js/main.js to say its own first render
 *  (success or failure) has actually landed — the `data-rendered` attribute
 *  and `site:rendered` event it sets in its `finally` block — and replays
 *  whatever the most recent `update()` asked for once that happens, so a
 *  keystroke during boot is delayed rather than lost. */
export function createPreview(iframe, getBase, { timeout = READY_TIMEOUT, mark, busy, onDraw } = {}) {
  let timer = null;
  let ready = false;
  let pending = false;
  let watching = false;
  let stallTimer = null;
  let notice = null;

  function markReady() {
    if (ready) return;
    ready = true;
    clearTimeout(stallTimer);
    clearUnavailable();
    if (!pending) return;
    pending = false;
    render().catch(logRenderError);
  }

  /** The readiness path, shared by the `load` event and the direct call
   *  below. `watching` is what keeps it from running twice: a single-threaded
   *  page cannot interleave the two entry points, so whichever arrives first
   *  claims the document and the other becomes a no-op rather than attaching
   *  a second listener. */
  function watchDocument() {
    if (watching || ready) return;
    const doc = iframe.contentDocument;
    if (!doc) return;
    // Every iframe starts on the `about:blank` document that its own `src`
    // navigation then throws away. That document carries no site render and
    // never will, so claiming it here would spend the single attach on a
    // document already on its way out and leave the real one unwatched —
    // the same dead preview this function exists to prevent, arrived at from
    // the other side. `loading` is that story one step later: the real
    // document exists but none of its scripts have run, so leave it to the
    // `load` event rather than racing them.
    if (doc.readyState === 'loading' || doc.URL === 'about:blank') return;
    watching = true;
    if (doc.documentElement.dataset.rendered === 'true') markReady();
    else doc.addEventListener('site:rendered', markReady, { once: true });
  }

  // The pane around the frame, not a document this module does not own. If
  // readiness never arrives — the site's own boot threw before its `finally`,
  // or the iframe never loaded at all — the frame just sits there showing the
  // published page, which is indistinguishable from a preview that is simply
  // up to date. Saying so is the whole point: quiet, textual, and in the
  // admin's own tokens.
  const pane = iframe.parentNode;

  function showUnavailable() {
    if (ready || notice || !pane) return;
    const doc = iframe.ownerDocument;
    if (!doc) return;
    iframe.hidden = true;
    notice = doc.createElement('p');
    notice.className = 'preview-unavailable';
    notice.setAttribute('role', 'status');
    notice.textContent = 'The page could not be shown, so it cannot be edited here. '
      + 'All fields still works. Reload to try again.';
    pane.appendChild(notice);
  }

  function clearUnavailable() {
    if (!notice) return;
    notice.remove();
    notice = null;
    iframe.hidden = false;
  }

  // Started before the readiness attach below, not after: that attach can
  // mark the preview ready synchronously, and a timer armed afterwards would
  // outlive the thing it was meant to time and cover a working preview with
  // a failure notice twenty seconds in.
  stallTimer = setTimeout(showUnavailable, timeout);

  // `watching` marks a document claimed, not the module's whole lifetime: a
  // `load` means the frame just navigated to a new document, so the claim on
  // whatever came before it is void. Nothing here actually navigates the
  // iframe away once it starts, but the flag should track the document it
  // was named for rather than outlive it on a technicality.
  iframe.addEventListener('load', () => { watching = false; watchDocument(); });
  // …and again, right now, because `load` may already have fired. admin/app.js
  // constructs the preview only after loadAll()'s ten authenticated,
  // never-cached GitHub calls resolve, while <iframe src="/"> begins
  // navigating at HTML parse time and `hidden` does not defer it. On any
  // reload with a warm cache the iframe wins that race and there is no `load`
  // event left to hear: without this call the handler above never runs,
  // `ready` stays false, and every update() parks in the not-ready branch
  // forever — a preview pane showing the published site, reflecting no edit,
  // with nothing in the console. A cold cache works, which is exactly why it
  // reads as flaky rather than broken.
  watchDocument();

  function logRenderError(err) {
    // A merge the site cannot render — a half-typed record, a photograph
    // row with no src or alt yet — leaves the last good frame on screen,
    // which is correct: normalizeSiteImages throws for exactly that shape
    // in ordinary use, and showing nothing is better than showing a
    // half-built record. But the same catch would just as quietly hide a
    // real regression in renderAll or buildTimeline, forever. Logging costs
    // nothing in the common case and is the only way the rare one is ever
    // diagnosed.
    console.error('admin preview: could not render', err);
  }

  async function render() {
    if (!iframe.contentDocument || busy?.()) return;
    const data = normalizeSiteImages(await getBase());
    const doc = iframe.contentDocument;
    if (!doc || busy?.()) return;
    // The marks on the parts of the page that are never rebuilt stay until
    // they are taken off.
    for (const el of doc.querySelectorAll('[data-edit]')) el.removeAttribute('data-edit');
    renderAll(doc, data, buildTimeline(data), { mark: mark?.() });
    onDraw?.(doc);
  }

  return {
    /** Draw again, after `delay`: typing should not redraw the page per
     *  letter. If the site's own first render hasn't landed yet, the request is
     *  held rather than dropped and replayed by markReady() above. */
    update({ delay = 250 } = {}) {
      clearTimeout(timer);
      timer = setTimeout(() => {
        if (!ready) { pending = true; return; }
        render().catch(logRenderError);
      }, delay);
    },
    get ready() { return ready; },
  };
}
