// js/spin.js
//
// The hero portrait is a two-sided coin: photograph in front, the same portrait
// drawn behind. It turns once after load so a visitor learns that it moves, then
// follows a drag, or flips on a click, a tap, Enter or Space.
//
// Everything hangs off #hero, which survives a re-render. The admin preview
// runs renderAll again in this same page, and a listener on the coin itself
// would be gone after the first edit.

const PX_PER_TURN = 360;      // drag distance for one full turn
const DRAG_THRESHOLD = 5;     // below this a press is a click, not a drag
const FLICK_MS = 180;         // how far ahead a release looks along its speed
const MAX_CARRY = 150;        // degrees, so a flick never skips a whole side
const SETTLE_MS = 450;
const SWIPE_END_MS = 120;     // this long without a wheel event ends a swipe
const INTRO_TURN_MS = 600;
const INTRO_PAUSE_MS = 400;

/** The half turn a released coin comes to rest on. `velocity` is in deg/ms. */
export function nearestSide(angle, velocity = 0) {
  // Capped, or one quick swipe between two samples spins it dozens of times.
  const carry = Math.max(-MAX_CARRY, Math.min(MAX_CARRY, velocity * FLICK_MS));
  return Math.round((angle + carry) / 180) * 180 || 0;
}

/** How far a sideways swipe has turned the coin, after `deltaX` more of it. One
 *  side at most: the momentum that follows a swipe would spin it for a second. */
export function swipeTurn(turned, deltaX) {
  return Math.max(-180, Math.min(180, turned - deltaX * 360 / PX_PER_TURN));
}

export function showsBack(angle) {
  return Math.abs(Math.round(angle / 180)) % 2 === 1;
}

const ease = (t) => 1 - (1 - t) ** 3;
const wait = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

/** Wire the coin up. Returns `intro`, which the caller plays when it is ready. */
export function initSpin(doc) {
  const hero = doc.getElementById('hero');
  const win = doc.defaultView;
  const reduced = win.matchMedia('(prefers-reduced-motion: reduce)');
  let disc = null;
  let angle = 0;
  let run = 0;          // bumped to abandon whatever turn is in progress
  let drag = null;
  let wasDragged = false;
  let touched = false;
  let swipe = null;

  const paint = () => {
    disc.style.transform = `rotateY(${angle}deg)`;
    hero.querySelector('.coin-flip')?.setAttribute('aria-pressed', String(showsBack(angle)));
  };

  /** Point at the coin on the page now; a re-rendered one starts face up. */
  const attach = () => {
    const found = hero.querySelector('.coin-disc');
    if (found !== disc) {
      disc = found;
      angle = 0;
    }
    return Boolean(disc);
  };

  const turnTo = (target, ms) => {
    const id = ++run;
    if (reduced.matches) {
      angle = target;
      paint();
      return Promise.resolve();
    }
    const from = angle;
    const start = win.performance.now();
    return new Promise((resolve) => {
      const step = (now) => {
        if (id !== run || !disc.isConnected) return resolve();
        const t = Math.min(1, Math.max(0, (now - start) / ms));
        angle = from + (target - from) * ease(t);
        paint();
        return t < 1 ? win.requestAnimationFrame(step) : resolve();
      };
      win.requestAnimationFrame(step);
    });
  };

  hero.addEventListener('pointerdown', (event) => {
    const button = event.target.closest('.coin-flip');
    // Ctrl+click is the Mac's right click: it opens a menu and sends no pointerup.
    if (!button || event.button !== 0 || event.ctrlKey || !event.isPrimary || !attach()) return;
    wasDragged = false;
    drag = { id: event.pointerId, startX: event.clientX, startAngle: angle, x: event.clientX, time: event.timeStamp, velocity: 0 };
  });

  hero.addEventListener('pointermove', (event) => {
    if (!drag || event.pointerId !== drag.id) return;
    // The release was swallowed, by a menu or another window. Without this the
    // coin would follow a mouse that is holding nothing.
    if (event.buttons === 0) {
      release(event);
      return;
    }
    const dx = event.clientX - drag.startX;
    if (!wasDragged) {
      if (Math.abs(dx) < DRAG_THRESHOLD) return;
      // Not on the press: a swipe that scrolls the page also starts with one, and
      // it would leave the opening turn stopped on the drawing.
      touched = true;
      wasDragged = true;
      run += 1;
      drag.startAngle = angle;
      drag.startX = event.clientX;
      event.target.closest('.coin-flip')?.setPointerCapture(event.pointerId);
      return;
    }
    const elapsed = event.timeStamp - drag.time;
    if (elapsed > 0) drag.velocity = ((event.clientX - drag.x) * 360 / PX_PER_TURN) / elapsed;
    drag.x = event.clientX;
    drag.time = event.timeStamp;
    angle = drag.startAngle + dx * 360 / PX_PER_TURN;
    paint();
  });

  // pointercancel is the browser taking a vertical swipe over to scroll the
  // page (touch-action: pan-y), so it settles the coin like any release.
  const release = (event) => {
    if (!drag || event.pointerId !== drag.id) return;
    const { velocity, time } = drag;
    drag = null;
    // A pointer that stopped before letting go is not a flick.
    if (wasDragged) turnTo(nearestSide(angle, event.timeStamp - time < 80 ? velocity : 0), SETTLE_MS);
  };
  // On the window: a press can leave the coin before the drag threshold.
  win.addEventListener('pointerup', release);
  win.addEventListener('pointercancel', release);

  // A finger on a Mac's touchscreen, like two on its trackpad, reaches the page
  // as scrolling and never as a press. Sideways turns the coin; down is the page's.
  hero.addEventListener('wheel', (event) => {
    if (drag || !event.target.closest('.coin-flip')) return;
    if (!swipe && Math.abs(event.deltaX) <= Math.abs(event.deltaY)) return;
    if (!attach()) return;
    // Otherwise the same swipe also takes the browser back a page.
    if (event.cancelable) event.preventDefault();
    if (!swipe) {
      swipe = { from: angle, turned: 0, timer: 0 };
      touched = true;
      run += 1;
    }
    swipe.turned = swipeTurn(swipe.turned, event.deltaX);
    if (!reduced.matches) {
      angle = swipe.from + swipe.turned;
      paint();
    }
    win.clearTimeout(swipe.timer);
    swipe.timer = win.setTimeout(() => {
      const target = nearestSide(swipe.from + swipe.turned);
      swipe = null;
      if (attach()) turnTo(target, SETTLE_MS);
    }, SWIPE_END_MS);
  }, { passive: false });

  hero.addEventListener('click', (event) => {
    if (!event.target.closest('.coin-flip')) return;
    // A drag ends in a click too. The keyboard's clicks have detail 0.
    if (wasDragged && event.detail > 0) {
      wasDragged = false;
      return;
    }
    if (!attach()) return;
    touched = true;
    turnTo(nearestSide(angle) + 180, SETTLE_MS);
  });

  return {
    async intro() {
      if (reduced.matches || !attach()) return;
      // Turning over to a blank side teaches nothing, so wait for both.
      await Promise.all([...disc.querySelectorAll('img')].map((img) => img.decode().catch(() => {})));
      if (touched) return;
      await turnTo(180, INTRO_TURN_MS);
      await wait(INTRO_PAUSE_MS);
      if (!touched && disc.isConnected) await turnTo(0, INTRO_TURN_MS);
    },
  };
}
