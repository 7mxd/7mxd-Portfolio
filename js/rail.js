// js/rail.js
//
// The section menu at the right edge: a line with a stop for each section,
// filling as the page is read. css/layout.css draws it from data-state:
//   moving   the line, and beside the column the name of the section being read
//   still    the line alone, waiting for a tap (narrow screens only)
//   open     every name
//   hidden   visibility: hidden, so it cannot be tabbed into or tapped
// Where there is a margin beside the column, stopping opens it. Where there is
// not, names would land on the text being read, so only a tap opens it, and
// data-arrived shows one name for a moment as its section is reached.
//
// It adds to the bar's own menu and does not replace it: a menu that exists
// only while scrolling cannot be found by someone who has not scrolled.

const STILL_MS = 160;     // this long without a scroll event means it stopped
const LINGER_MS = 2500;
const ARRIVED_MS = 1600;  // long enough to read one word, then off the text
const TOP_ZONE = 80;      // px from the top where the bar's menu is enough
const READING_LINE = 0.35;

/** The last section to have passed `line`; the final one at the page's end. */
export function currentSection(sections, line, atEnd = false) {
  if (atEnd && sections.length) return sections.at(-1).id;
  return sections.filter((section) => section.top <= line).at(-1)?.id ?? null;
}

/** How much of the line is filled, 0 to 1. The stops are evenly spaced and the
 *  sections are not, so each section fills its own stretch as it is read. */
export function readingProgress(sections, line, atEnd = false) {
  if (sections.length < 2) return 0;
  if (atEnd) return 1;
  const i = sections.findLastIndex((section) => section.top <= line);
  if (i < 0) return 0;
  if (i === sections.length - 1) return 1;
  const { top } = sections[i];
  return (i + (line - top) / (sections[i + 1].top - top)) / (sections.length - 1);
}

export function initRail(doc) {
  const rail = doc.querySelector('.rail');
  const win = doc.defaultView;
  let timer = 0;
  let arrivedTimer = 0;
  let last = '';
  const beside = win.matchMedia('(min-width: 64rem)');   // as in css/layout.css
  let hovered = false;
  let wasOpen = false;
  let queued = false;

  const setState = (state) => { rail.dataset.state = state; };
  const later = (fn, ms) => {
    win.clearTimeout(timer);
    timer = win.setTimeout(fn, ms);
  };
  // :focus-visible, not focus: a tapped link keeps plain focus, and the menu
  // would then never leave a phone.
  const held = () => hovered || rail.querySelector(':focus-visible');
  const hideSoon = () => later(() => { if (!held()) setState('hidden'); }, LINGER_MS);

  const announce = (current) => {
    if (current === last) return;
    last = current;
    win.clearTimeout(arrivedTimer);
    rail.toggleAttribute('data-arrived', Boolean(current));
    arrivedTimer = win.setTimeout(() => rail.removeAttribute('data-arrived'), ARRIVED_MS);
  };

  const markCurrent = () => {
    // Read each time: the admin preview re-renders both the links and sections.
    const links = [...rail.querySelectorAll('a')];
    const y = win.scrollY;
    const height = win.innerHeight;
    const end = doc.documentElement.scrollHeight - height;
    // A short last section never climbs to the reading line, so it counts as
    // reached at the end of the page, and the line fills up to there.
    const sections = links
      .map((link) => ({ id: link.hash.slice(1), el: doc.getElementById(link.hash.slice(1)) }))
      .filter(({ el }) => el && !el.hidden)
      .map(({ id, el }) => ({ id, top: Math.min(el.getBoundingClientRect().top + y, end + height * READING_LINE) }));
    const atEnd = y >= end - 2;
    const line = y + height * READING_LINE;
    const current = currentSection(sections, line, atEnd);
    rail.style.setProperty('--read', readingProgress(sections, line, atEnd).toFixed(3));
    announce(current);
    for (const link of links) {
      if (link.hash === `#${current}`) link.setAttribute('aria-current', 'true');
      else link.removeAttribute('aria-current');
    }
  };

  const onScroll = () => {
    queued = false;
    if (win.scrollY < TOP_ZONE && !held()) {
      win.clearTimeout(timer);
      setState('hidden');
      last = '';   // so the first section is named again on the way down
      return;
    }
    markCurrent();
    if (held()) return;
    setState('moving');
    later(() => {
      setState(beside.matches ? 'open' : 'still');
      hideSoon();
    }, STILL_MS);
  };

  win.addEventListener('scroll', () => {
    if (queued) return;
    queued = true;
    win.requestAnimationFrame(onScroll);
  }, { passive: true });

  rail.addEventListener('pointerenter', (event) => {
    // A finger "enters" too, and would open the menu before its own tap is read.
    if (event.pointerType !== 'mouse') return;
    hovered = true;
    if (beside.matches) setState('open');
  });
  rail.addEventListener('pointerleave', () => { hovered = false; hideSoon(); });
  rail.addEventListener('focusin', () => setState('open'));
  rail.addEventListener('focusout', hideSoon);

  // Narrow: the first tap shows the names, the second picks one. Read on the
  // press, because the press also focuses the link, and focus opens the menu.
  doc.addEventListener('pointerdown', (event) => {
    wasOpen = rail.dataset.state === 'open';
    if (wasOpen && !beside.matches && !rail.contains(event.target)) setState('hidden');
  });
  rail.addEventListener('click', (event) => {
    if (beside.matches || event.detail === 0) return;   // 0 is the keyboard
    if (wasOpen) {
      hovered = false;
      setState('moving');   // uncover the page before it travels
      return;
    }
    event.preventDefault();
    setState('open');
    hideSoon();
  });
}
