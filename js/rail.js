// js/rail.js
//
// The section menu at the right edge: a line with a stop for each section,
// filled as far as the section being read. While the page moves it shows the
// line and that section's name; when it stops, every name, for as long as it
// takes to choose one; then it goes away. css/layout.css draws the three
// states from data-state, and "hidden" is visibility: hidden, so an absent menu
// cannot be tabbed into or tapped.
//
// It adds to the bar's own menu and does not replace it: a menu that exists
// only while scrolling cannot be found by someone who has not scrolled.

const STILL_MS = 160;     // this long without a scroll event means it stopped
const LINGER_MS = 2500;
const TOP_ZONE = 80;      // px from the top where the bar's menu is enough
const READING_LINE = 0.35;

/** The last section to have passed `line`; the final one at the page's end. */
export function currentSection(sections, line, atEnd = false) {
  if (atEnd && sections.length) return sections.at(-1).id;
  return sections.filter((section) => section.top <= line).at(-1)?.id ?? null;
}

export function initRail(doc) {
  const rail = doc.querySelector('.rail');
  const win = doc.defaultView;
  let timer = 0;
  let hovered = false;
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

  const markCurrent = () => {
    // Read each time: the admin preview re-renders both the links and sections.
    const links = [...rail.querySelectorAll('a')];
    const y = win.scrollY;
    const sections = links
      .map((link) => ({ id: link.hash.slice(1), el: doc.getElementById(link.hash.slice(1)) }))
      .filter(({ el }) => el && !el.hidden)
      .map(({ id, el }) => ({ id, top: el.getBoundingClientRect().top + y }));
    const atEnd = y + win.innerHeight >= doc.documentElement.scrollHeight - 2;
    const current = currentSection(sections, y + win.innerHeight * READING_LINE, atEnd);
    // The stops are evenly spaced, so the line fills by count. 0 before the first.
    const reached = links.findIndex((link) => link.hash === `#${current}`);
    rail.style.setProperty('--read', Math.max(reached, 0) / (links.length - 1 || 1));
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
      return;
    }
    markCurrent();
    if (held()) return;
    setState('moving');
    later(() => {
      setState('open');
      hideSoon();
    }, STILL_MS);
  };

  win.addEventListener('scroll', () => {
    if (queued) return;
    queued = true;
    win.requestAnimationFrame(onScroll);
  }, { passive: true });

  rail.addEventListener('pointerenter', () => { hovered = true; setState('open'); });
  rail.addEventListener('pointerleave', () => { hovered = false; hideSoon(); });
  rail.addEventListener('focusin', () => setState('open'));
  rail.addEventListener('focusout', hideSoon);
}
