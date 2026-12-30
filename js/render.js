import { escapeHtml, renderBlocks, imageMarkup, srcsetAttr, safeUrl, markedText } from './blocks.js';
import { heroOrgs } from './timeline.js';

export { safeUrl };

/** The page's fixed words. `settings.labels` holds any that have been changed:
 *  a missing one reads as here, and an empty one is not shown. */
export const DEFAULT_LABELS = {
  skipLink: 'Skip to main content', menuButton: 'Menu', themeSwitch: 'Dark mode',
  bannerClose: 'Close this banner', coinHint: 'Drag to spin',
  coinFlip: 'Show the drawing of the portrait',
  downloadCv: 'Download CV', cvUpdated: 'Updated',
  skillsLegend: 'Bold marks the ones used most.', readMore: 'Read more',
  // "Experience", not "Work": the page already has a Work section and it holds
  // projects, so a role labelled Work would point at the wrong one. It is also
  // the word the data file uses, and it sits with Education rather than against it.
  kindRole: 'Experience', kindEducation: 'Education', kindProject: 'Project',
  kindCertification: 'Certificate', kindAward: 'Award', kindVolunteering: 'Volunteering',
  thesis: 'Thesis', method: 'Method',
};

/** Controls a screen reader knows only by these words, so they are never empty. */
const NEVER_EMPTY = new Set(['skipLink', 'menuButton', 'themeSwitch', 'bannerClose', 'coinFlip']);

export const DEFAULT_HEADINGS = {
  about: 'About', path: 'The path so far', numbers: 'By the numbers',
  work: 'Selected work', skills: 'Skills', contact: 'Contact',
};

/** The sections that can be moved, in their usual order. The hero always leads. */
export const SECTION_IDS = Object.keys(DEFAULT_HEADINGS);

/** The order to draw the sections in. An id the page does not know is ignored,
 *  and one the list leaves out follows in its usual order. */
export function sectionOrder(settings) {
  const asked = Array.isArray(settings?.sectionOrder) ? settings.sectionOrder : [];
  return [...new Set([...asked.filter((id) => SECTION_IDS.includes(id)), ...SECTION_IDS])];
}

/** Marking, for the visual editor.
 *
 *  renderAll can be given `mark(address)`, which returns an attribute string
 *  that begins with a space. It is put on every element the editor can change.
 *  `mark.el(element, address)` does the same for the elements that index.html
 *  already holds. Published, nothing is marked and no element is added.
 *
 *  An address is the value's place in the data FILE, counted before anything
 *  hidden is dropped or sorted: `experience.items[0].roles[1].bullets[2]`. It
 *  may name a value that is not in the file yet, because the page draws a
 *  default there. One string drawn in parts takes `#n`: `summary.content#1` is
 *  the second of its paragraphs, counting only the ones with text.
 *
 *  Both are held here for the length of one renderAll and then dropped. */
const NO_MARK = Object.assign(() => '', { el() {} });
let mark = NO_MARK;
let settings = {};

/** One of the fixed words, as text. */
function word(key) {
  const own = settings.labels?.[key];
  if (own == null || (NEVER_EMPTY.has(key) && !String(own).trim())) return DEFAULT_LABELS[key];
  return String(own);
}

const part = (address, html) => markedText(mark, address, html);
/** The same for a word from settings.labels. */
const labelPart = (key) => part(`settings.labels.${key}`, escapeHtml(word(key)));

/** The same as an attribute's value, where no element can go. */
const labelText = (key) => escapeHtml(word(key));

/** Mark an <svg> or <img> that is already a string. */
const stamp = (html, address) => html.replace(/^<(svg|img)/, (tag) => tag + mark(address));

/** Everything not hidden, with its index in the file. */
const visible = (list) => (list ?? []).map((item, index) => [item, index]).filter(([item]) => item && !item.hidden);

/** How wide a gallery image actually renders, per context and per slot.
 *
 *  These are measured, not guessed. A single `sizes` constant of 46rem was
 *  wrong for every gallery on the page: `main` is 46rem wide but border-box,
 *  so its gutters eat into that, and a timeline entry loses a further 4.5rem
 *  year column plus its gap. Measured in headless Chrome at 390, 768 and 1280:
 *
 *    entry, one column       547px at 1280, 578px at 768   -> 37rem covers it
 *    entry, half of a pair   268px at 1280, 283px at 768   -> 18rem
 *    Selected Work column    193px (the height cap binds, see below)
 *
 *  `capPx` is the CSS max-height on the image, in pixels. For a portrait
 *  photograph that cap binds before the slot width does, which pins the
 *  rendered width to a fixed number — no media query needed, and no viewport at
 *  which it is wrong. It is --photo-cap from css/tokens.css, one number for
 *  every gallery; test/render.test.js reads the token and fails if these drift
 *  from it, because a stale capPx silently asks the browser for the wrong file. */
const GALLERY_SLOTS = {
  entry: {
    single: { sizes: '(min-width: 40rem) 37rem, calc(100vw - 2.5rem)', maxPx: 592, capPx: 384 },
    full:   { sizes: '(min-width: 40rem) 37rem, 60vw', maxPx: 592, capPx: 384 },
    column: { sizes: '(min-width: 40rem) 18rem, 60vw', maxPx: 288, capPx: 384 },
  },
  work: {
    single: { sizes: '(min-width: 40rem) 42rem, calc(100vw - 2.5rem)', maxPx: 674, capPx: 384 },
    full:   { sizes: '(min-width: 40rem) 13rem, 70vw', maxPx: 208, capPx: 384 },
    column: { sizes: '(min-width: 40rem) 13rem, 70vw', maxPx: 208, capPx: 384 },
  },
};

/** The hero portrait is 11rem wide, 8rem below the 40rem breakpoint. */
const PORTRAIT_SIZES = '(max-width: 40rem) 8rem, 11rem';

/** An empty heading is not shown, but the section still needs its name. */
function heading(id) {
  const own = settings.sections?.[id]?.heading ?? DEFAULT_HEADINGS[id];
  const attrs = mark(`settings.sections.${id}.heading`);
  return String(own).trim()
    ? `<h2 class="section-heading" id="${id}-heading"${attrs}>${escapeHtml(own)}</h2>`
    : `<h2 class="sr-only" id="${id}-heading"${attrs}>${DEFAULT_HEADINGS[id]}</h2>`;
}

/** Link icons.
 *
 *  Two families on purpose, because they do different jobs. `mail` and
 *  `external` are drawn in the stroked 24-unit line style index.html already
 *  uses for the CV button and the theme toggle, so they read as interface. The
 *  two brand marks are the companies' own filled glyphs, because a stroked
 *  approximation of a logo is neither recognisable nor correct — and
 *  recognisability is the entire reason to put a mark beside "LinkedIn".
 *
 *  Every one is aria-hidden. The link text already says where it goes, and an
 *  icon that announces itself only makes a screen reader repeat the label. */
const STROKE = 'viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" '
  + 'stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"';
const FILL = 'viewBox="0 0 24 24" aria-hidden="true" fill="currentColor"';

const ICONS = {
  mail: `<svg class="link-icon" ${STROKE}><rect x="3" y="5" width="18" height="14" rx="2"></rect>`
    + `<polyline points="3.5 7 12 13 20.5 7"></polyline></svg>`,
  linkedin: `<svg class="link-icon" ${FILL}><path d="M20.45 20.45h-3.55v-5.57c0-1.33-.03-3.04-1.85-3.04-1.86 0-2.14 1.45-2.14 2.94v5.67H9.35V9h3.42v1.56h.04c.48-.9 1.64-1.85 3.37-1.85 3.6 0 4.27 2.37 4.27 5.46zM5.34 7.43a2.06 2.06 0 1 1 0-4.13 2.06 2.06 0 0 1 0 4.13zm1.78 13.02H3.56V9h3.56zM22.22 0H1.77C.79 0 0 .77 0 1.73v20.54C0 23.23.79 24 1.77 24h20.45c.98 0 1.78-.77 1.78-1.73V1.73C24 .77 23.2 0 22.22 0z"></path></svg>`,
  github: `<svg class="link-icon" ${FILL}><path d="M12 .3a12 12 0 0 0-3.8 23.4c.6.1.82-.26.82-.58l-.015-2.04c-3.34.72-4.04-1.61-4.04-1.61-.55-1.39-1.34-1.76-1.34-1.76-1.09-.74.08-.73.08-.73 1.2.09 1.84 1.24 1.84 1.24 1.07 1.83 2.81 1.3 3.5 1 .1-.78.42-1.31.76-1.61-2.67-.3-5.47-1.33-5.47-5.93 0-1.31.47-2.38 1.24-3.22-.14-.3-.54-1.52.1-3.18 0 0 1-.32 3.3 1.23a11.5 11.5 0 0 1 6 0c2.28-1.55 3.29-1.23 3.29-1.23.64 1.66.24 2.88.12 3.18.77.84 1.23 1.91 1.23 3.22 0 4.61-2.8 5.62-5.48 5.92.43.36.81 1.1.81 2.22l-.015 3.29c0 .31.21.69.83.57A12 12 0 0 0 12 .3z"></path></svg>`,
  globe: `<svg class="link-icon" ${STROKE}><circle cx="12" cy="12" r="9"></circle>`
    + `<path d="M3.2 9.5h17.6M3.2 14.5h17.6"></path>`
    + `<path d="M12 3a14 14 0 0 1 0 18a14 14 0 0 1 0-18"></path></svg>`,
  // The platforms' own marks, from Simple Icons. A handset stood here while
  // every store link also carried its store's name; on an app's pill the mark
  // is the whole of its link, so it has to be one a reader already knows.
  apple: `<svg class="link-icon" ${FILL}><path d="M12.15 6.9c-.95 0-2.41-1.08-3.96-1.04-2.04.03-3.91 1.18-4.96 3.01-2.12 3.68-.55 9.1 1.52 12.09 1.01 1.45 2.21 3.09 3.79 3.04 1.52-.06 2.09-.99 3.94-.99 1.83 0 2.35.99 3.96.95 1.64-.03 2.68-1.48 3.68-2.95 1.16-1.69 1.64-3.32 1.66-3.41-.04-.01-3.18-1.22-3.22-4.86-.03-3.04 2.48-4.49 2.6-4.56-1.43-2.09-3.62-2.32-4.39-2.38-2-.16-3.67 1.09-4.61 1.09zM15.53 3.83c.84-1.01 1.4-2.43 1.25-3.83-1.21.05-2.66.81-3.53 1.82-.78.9-1.45 2.34-1.27 3.71 1.34.1 2.72-.69 3.56-1.7"></path></svg>`,
  android: `<svg class="link-icon" ${FILL}><path d="M18.44 5.56c-.67 1.17-1.35 2.33-2.03 3.5-.04-.02-.07-.03-.11-.04-1.82-.7-3.48-.8-4.42-.79-1.86.02-3.35.46-4.26.82-.08-.15-1.75-3.02-2.02-3.49a1.15 1.15 0 0 0-.14-.19c-.33-.36-.91-.49-1.38-.2-.47.28-.71.94-.39 1.5 1.95 3.37-.1-.22 1.95 3.36.02.03-.49.26-1.39 1.02C2.9 12.18.45 14.77 0 18.99h24c-.12-1.11-.37-2.1-.75-3.07-.74-1.91-1.84-3.29-2.74-4.18a12.1 12.1 0 0 0-2.13-1.69c.66-1.12 1.31-2.26 1.96-3.38.21-.36.19-.8-.01-1.12a1.1 1.1 0 0 0-.85-.53c-.52-.05-.94.31-1.05.54zm-.04 8.46c.39.59.32 1.33-.16 1.65-.48.32-1.19.1-1.58-.49-.39-.59-.32-1.33.16-1.65.47-.31 1.18-.11 1.58.49zM7.21 13.53c.48.32.55 1.06.16 1.65-.39.59-1.1.81-1.58.49-.48-.32-.55-1.06-.16-1.65.4-.6 1.11-.81 1.58-.49z"></path></svg>`,
  doc: `<svg class="link-icon" ${STROKE}><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"></path>`
    + `<path d="M14 3v5h5M9 13h6M9 17h6"></path></svg>`,
  // A web app; the globe already means "website".
  window: `<svg class="link-icon" ${STROKE}><rect x="3" y="4.5" width="18" height="15" rx="2"></rect>`
    + `<path d="M3 9h18M6.5 6.75h.01M9 6.75h.01"></path></svg>`,
  // A jump further down this page.
  down: `<svg class="link-icon" ${STROKE}><path d="M12 4v15M6 13l6 6 6-6"></path></svg>`,
  // Marks a link that leaves the site. The page had no such signal, so "Verify"
  // (an issuer's page) looked identical to "Read more" (a jump further down the
  // same page).
  external: `<svg class="link-icon is-external" ${STROKE}><path d="M14 4h6v6"></path>`
    + `<path d="M20 4l-8.6 8.6"></path>`
    + `<path d="M18 13.5V18a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4.5"></path></svg>`,
};

/** Every built-in icon, for the editor's picker. */
export const ICON_NAMES = Object.keys(ICONS);

/** The icon a link earns when none is chosen, or '' for none. `kind` is what the
 *  data already knows about it: the name of an icon, or `project` for a link in
 *  Selected Work, where a plain web address is a web app. Everything else is
 *  read from the address, and anything outbound with no better mark gets the
 *  arrow. */
export function automaticIcon(url, kind) {
  if (kind && Object.hasOwn(ICONS, kind)) return kind;
  const href = String(url ?? '');
  if (/^https?:\/\/(www\.)?linkedin\.com/i.test(href)) return 'linkedin';
  if (/^https?:\/\/(www\.)?github\.com/i.test(href)) return 'github';
  if (/^mailto:/i.test(href)) return 'mail';
  if (/^https?:\/\/apps\.apple\.com\//i.test(href)) return 'apple';
  if (/^https?:\/\/play\.google\.com\//i.test(href)) return 'android';
  if (/\.pdf$/i.test(href)) return 'doc';
  if (href.startsWith('#')) return 'down';
  if (!/^https?:/i.test(href)) return '';
  return kind === 'project' ? 'window' : 'external';
}

/** An uploaded icon. It is only ever an image, so a script in an SVG stays dead. */
const iconFile = (value) => {
  const path = safeUrl(value) ?? '';
  return /^\/?assets\/icons\/[^?#]+$/.test(path) && !path.includes('..') ? path : '';
};

/** An icon by its name or by the path of an uploaded one; '' for anything else. */
export function iconMarkup(icon) {
  if (Object.hasOwn(ICONS, icon ?? '')) return ICONS[icon];
  const file = iconFile(icon);
  return file ? `<img class="link-icon" src="${escapeHtml(file)}" alt="" width="24" height="24" decoding="async">` : '';
}

/** What a link shows: the saved choice, `none` for nothing, and Automatic for a
 *  missing choice or one the page does not know. `fallback` stands in for
 *  Automatic where the page has its own drawing. */
function chosenIcon(choice, url, { kind, address, fallback } = {}) {
  if (choice === 'none') return '';
  const html = iconMarkup(choice) || (fallback ?? iconMarkup(automaticIcon(url, kind)));
  return stamp(html, address);
}

/** An address as a reader would say it. Derived from the link itself, so it can
 *  never drift out of step with it the way a hand-typed copy could. */
function displayUrl(url) {
  return String(url ?? '').replace(/^(mailto:|tel:|https?:\/\/(www\.)?)/i, '').replace(/\/+$/, '');
}

/** A link with its icon. `at` is the link's own address; its label and icon are
 *  `.label` and `.icon` under it unless `labelAt` and `iconAt` say otherwise.
 *
 *  An address the page may not follow leaves the label as plain text. A link
 *  with no label keeps its icon and takes `name` for a screen reader, and one
 *  with neither is not drawn. */
function linkMarkup({ url, label, icon }, at, {
  kind, rel = '', name = displayUrl(url), labelAt = `${at}.label`, iconAt = `${at}.icon`,
} = {}) {
  const text = escapeHtml(label);
  const href = safeUrl(url);
  if (href === null) return text ? `<span${mark(at)}>${part(labelAt, text)}</span>` : '';
  const glyph = chosenIcon(icon, href, { kind, address: iconAt });
  if (!text && !glyph) return '';
  const spoken = text ? '' : ` aria-label="${escapeHtml(name)}"`;
  return `<a href="${escapeHtml(href)}"${rel && ` rel="${rel}"`}${spoken}${mark(at)}>${glyph}`
    + (text ? `<span${mark(labelAt)}>${text}</span>` : '') + '</a>';
}

/** The page's lists of links.
 *
 *  Each starts from fields that existed before the lists did, and is saved whole
 *  the first time it is edited. These return the saved list when there is one
 *  and otherwise that starting list in the saved shape, always as new objects,
 *  so an address like `profile.links[0].label` means the same before and after. */
const copyList = (list) => list.filter(Boolean).map((item) => ({ ...item }));

/** The hero's links and the Contact rows, which are one list. */
export function profileLinks(profile) {
  if (Array.isArray(profile?.links)) return copyList(profile.links);
  const { email, linkedin, github } = profile?.contact ?? {};
  return [
    email && { label: 'Email', url: `mailto:${email}`, heroText: email },
    linkedin && { label: linkedin.label, url: linkedin.url },
    github && { label: github.label, url: github.url },
  ].filter(Boolean);
}

/** One order everywhere. `workOnly` keeps a link off the timeline. */
export function projectLinks(project) {
  const links = project?.links ?? {};
  if (Array.isArray(links.items)) return copyList(links.items);
  return [
    links.webapp && { label: 'Website', url: links.webapp, icon: 'globe' },
    links.ios && { label: 'App Store', url: links.ios, icon: 'apple' },
    links.github && { label: 'GitHub', url: links.github },
    ...(links.extra ?? []).map((extra) => ({ label: extra.label, url: extra.url, workOnly: true })),
  ].filter(Boolean);
}

/** One app's stores. */
export function appLinks(app) {
  if (Array.isArray(app?.links)) return copyList(app.links);
  return [
    app?.ios && { label: 'App Store', url: app.ios, icon: 'apple' },
    app?.android && { label: 'Google Play', url: app.android, icon: 'android' },
  ].filter(Boolean);
}

/** A timeline entry's links, "Read more" apart. `kind` is role, education or
 *  project; anything else is a milestone, whose one link gives way to a
 *  "Read more" when it has both. */
export function entryLinks(record, kind) {
  if (kind === 'project') return projectLinks(record);
  if (Array.isArray(record?.linkItems)) return copyList(record.linkItems);
  if (kind === 'role' || kind === 'education' || record?.workRef || !record?.link) return [];
  return [{ label: record.link.label, url: record.link.url }];
}

/** In a timeline gallery with an odd number of photographs the LEAD image spans
 *  both columns and the rest pair off beneath it
 *  (`:first-child:nth-last-child(odd)` in css/sections.css). A Selected Work
 *  gallery overrides that back to a single column. */
function slotFor(context, index, count) {
  const slots = GALLERY_SLOTS[context];
  if (count === 1) return slots.single;
  const spans = context === 'entry' && count % 2 === 1 && index === 0;
  return spans ? slots.full : slots.column;
}

/** Where a max-height cap binds, the rendered width is a fixed number derived
 *  from the photograph's own aspect ratio, so say that instead of a viewport
 *  expression the browser would have to over-read. */
export function sizesFor(slot, image) {
  const aspect = image.width && image.height ? image.width / image.height : 0;
  if (slot.capPx && aspect) {
    const capped = Math.round(slot.capPx * aspect);
    if (capped < slot.maxPx) return `${capped}px`;
  }
  return slot.sizes;
}

/** One to three images. A lone trailing image spans the measure rather than
 *  sitting in a half column.
 *
 *  Below 40rem a multi-image gallery becomes a horizontal swipe strip
 *  (css/sections.css), which makes it a scrollable region: WCAG requires those
 *  to be reachable and operable by keyboard, so it takes a tabindex and a name.
 *  A single image never overflows, so it gets neither.
 *
 *  The tabindex is static, which costs a tab stop on desktop where the strip is
 *  a grid and does not scroll. The alternative is a resize listener toggling
 *  the attribute — more moving parts, and the kind of thing that breaks quietly
 *  later. A labelled stop that does nothing is the cheaper of the two failures. */
function gallery(all, context, address) {
  const images = visible(all);
  if (images.length === 0) return '';
  const scrolls = images.length > 1;
  const modifier = scrolls ? 'is-grid' : 'is-single';
  const region = scrolls ? ' tabindex="0" role="group" aria-label="Photographs"' : '';
  const figures = images
    .map(([img, at], i) => imageMarkup(img, sizesFor(slotFor(context, i, images.length), img), { mark, address: `${address}[${at}]` }))
    .join('');
  return `<div class="gallery ${modifier}" data-count="${images.length}"${region}${mark(address)}>${figures}</div>`;
}

const DOWNLOAD_ICON = `<svg ${STROKE}><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path><polyline points="7 10 12 15 17 10"></polyline><line x1="12" y1="15" x2="12" y2="3"></line></svg>`;

/** The CV as the answer to the status line above it: the primary button, and
 *  under it the one thing a reader wants to know before tapping, which is how
 *  fresh it is. The date is filled by js/main.js from the file's git history,
 *  so it cannot drift from the PDF. */
function heroCv(cv) {
  const href = safeUrl(cv?.path);
  if (href === null || cv.hidden) return '';
  const icon = chosenIcon(cv.icon, href, { address: 'settings.cv.icon', fallback: DOWNLOAD_ICON });
  const text = word('downloadCv');
  const label = text ? `<span${mark('settings.labels.downloadCv')}>${escapeHtml(text)}</span>` : '';
  const spoken = text ? '' : ` aria-label="${DEFAULT_LABELS.downloadCv}"`;
  const button = label || icon
    ? `<a class="cv-button" href="${escapeHtml(href)}" download="${escapeHtml(cv.downloadName ?? '')}"${spoken}${mark('settings.cv')}>${icon}${label}</a>`
    : '';
  const updated = word('cvUpdated') ? `${labelPart('cvUpdated')} ` : '';
  const date = cv.updatedHidden
    ? ''
    : `<p class="hero-cv-meta"><span data-cv-updated hidden>${updated}<time${mark('settings.cv.path')}></time></span></p>`;
  return `<div class="hero-cv">
    ${button}
    ${date}
  </div>`;
}

/** Write the CV's date under the button. js/main.js looks it up once and leaves
 *  it on the hero, which outlives a re-render, with the file it belongs to: the
 *  date of one CV must not appear under another. */
export function fillCvDate(doc) {
  const hero = doc.getElementById('hero');
  const { cvDate, cvFile } = hero?.dataset ?? {};
  if (!cvDate) return;
  const slot = hero.querySelector('[data-cv-updated]');
  if (!slot || hero.querySelector('.cv-button')?.getAttribute('href') !== cvFile) return;
  const time = slot.querySelector('time');
  time.setAttribute('datetime', cvDate.slice(0, 10));
  time.textContent = new Date(cvDate).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
  slot.hidden = false;
}

/** One mark inside an organisation pill. Same two-<img> light/dark swap as the
 *  timeline's orgLogoMarkup (see the comment there for why not <picture>); a
 *  single-variant mark sits on --logo-ground, which is transparent in light
 *  and a pale plate in dark, where a navy mark would otherwise vanish. */
function orgPillLogo(logo, address) {
  const { light, dark, only } = logoFiles(logo);
  if (light) {
    return `<span class="org-logo"${mark(address)}><img class="entry-logo-light" src="${escapeHtml(light)}" alt="" decoding="async">`
      + `<img class="entry-logo-dark" src="${escapeHtml(dark)}" alt="" decoding="async"></span>`;
  }
  return only ? `<span class="org-logo is-plated"${mark(address)}><img src="${escapeHtml(only)}" alt="" decoding="async"></span>` : '';
}

/** Either a light and dark pair, or the one file that stands for both. */
function logoFiles(logo) {
  const [light, dark, any] = [logo?.light, logo?.dark, logo?.default].map(safeUrl);
  return light && dark ? { light, dark } : { only: any || light || dark };
}

/** Where he has been, as pills with the span set into the bottom border. The
 *  span is the pill's own caption, so it reads as belonging to that place and
 *  not as a separate fact; a <time> carries the machine-readable start. */
function heroOrgsMarkup(orgs) {
  if (!orgs.length) return '';
  return `<ul class="hero-orgs">${orgs.map((o) => `<li class="org-pill"${mark(o.address)}>`
    + `<span class="org-name">${orgPillLogo(o.logo, `${o.address}.logo`)}${part(`${o.address}.shortName`, escapeHtml(o.name))}</span>`
    + (o.span ? `<time datetime="${escapeHtml(o.start)}"${mark(o.startAddress)}><span>${escapeHtml(o.span)}</span></time>` : '')
    + `</li>`).join('')}</ul>`;
}

/** A caption is the pill's lead-in, set into its top border the way an
 *  organisation's span sits in the bottom one. It comes first in the markup
 *  so it is also read first: "Bachelor of Science in Applied Mathematics…". */
function pillItems(items, address) {
  return items.map((p, i) => {
    const at = `${address}[${i}]`;
    const attrs = (p.lang === 'ar' ? ' lang="ar" dir="rtl"' : '') + mark(at);
    const label = typeof p === 'string' ? escapeHtml(p) : part(`${at}.label`, escapeHtml(p.label));
    if (!p.caption) return `<li${attrs}>${label}</li>`;
    return `<li class="has-caption"${attrs}><small><span${mark(`${at}.caption`)}>${escapeHtml(p.caption)}</span> </small>${label}</li>`;
  }).join('');
}

/** The portrait as a two-sided coin; js/spin.js turns it. The button lies over
 *  the coin rather than around it, because a button's contents are flattened to
 *  its label and the photograph would lose its alt text. */
function coinMarkup(portrait, back) {
  if (back?.hidden) return `<div class="hero-coin">${portrait}</div>`;
  const own = safeUrl(back?.src);
  const candidates = own ? srcsetAttr(back) : '';
  const srcset = candidates ? ` srcset="${candidates}" sizes="${PORTRAIT_SIZES}"` : '';
  const hint = labelText('coinHint');
  return `<div class="hero-coin">
  <div class="coin-disc">
    ${portrait}
    <img class="coin-back" src="${escapeHtml(own ?? 'assets/brand/portrait-back.webp')}"${srcset} alt="${escapeHtml(own ? back.alt : '')}" width="${(own && Number(back.width)) || 640}" height="${(own && Number(back.height)) || 640}" decoding="async"${mark('profile.photoBack')}>
  </div>
  <button type="button" class="coin-flip" aria-pressed="false" aria-label="${labelText('coinFlip')}"${mark('settings.labels.coinFlip')}></button>
  ${hint && `<svg class="coin-hint" viewBox="0 0 240 240" aria-hidden="true" focusable="false"><path id="coin-arc" d="M6 120a114 114 0 0 0 228 0" fill="none"/><text text-anchor="middle"><textPath href="#coin-arc" startOffset="50%"${mark('settings.labels.coinHint')}>${hint}</textPath></text></svg>`}
</div>`;
}

/** One line of the hero, or nothing when it is empty. */
const line = (text, html) => (String(text ?? '').trim() ? html(escapeHtml(text)) : '');

function renderHero(doc, profile, cv, orgs = []) {
  const links = visible(profileLinks(profile)).map(([item, i]) => {
    const at = `profile.links[${i}]`;
    return linkMarkup({ ...item, label: item.heroText ?? item.label }, at,
      { name: item.label || displayUrl(item.url), labelAt: `${at}.${item.heroText == null ? 'label' : 'heroText'}` });
  }).join('');

  // index.html preloads this image and must offer the browser the identical
  // candidate list, or it downloads one file for the preload and a different
  // one for the <img>. test/render.test.js pins the two together.
  const front = profile.portrait?.hidden ? null : profile.portrait;
  const portraitSrc = safeUrl(front?.src);
  const portraitCandidates = portraitSrc ? srcsetAttr(front) : '';
  const portraitSrcset = portraitCandidates
    ? ` srcset="${portraitCandidates}" sizes="${PORTRAIT_SIZES}"`
    : '';
  const portrait = portraitSrc
    ? `<img class="hero-portrait" src="${escapeHtml(portraitSrc)}"${portraitSrcset} alt="${escapeHtml(front.alt)}" width="${Number(front.width) || 0}" height="${Number(front.height) || 0}" fetchpriority="high" decoding="async"${mark('profile.portrait')}>`
    : '';
  const coin = portrait ? coinMarkup(portrait, profile.photoBack) : '';

  // Pills place a scanner in three seconds without asking them to read a
  // sentence. They used to be one row of "x · y" labels where the dot meant
  // something different every time (employer and dates, degree and school, a
  // list, city and country), so each needed decoding. Now each row holds one
  // kind of fact: places (with their spans), fields, then tools.
  const fields = profile.fields ?? [];
  const tools = profile.tools ?? [];
  const pills = heroOrgsMarkup(orgs)
    + (fields.length ? `<ul class="hero-pills"${mark('profile.fields')}>${pillItems(fields, 'profile.fields')}</ul>` : '')
    + (tools.length ? `<ul class="hero-pills hero-tools"${mark('profile.tools')}>${pillItems(tools, 'profile.tools')}</ul>` : '');

  // The ask, as its own element. It was the fourth sentence of an eleven-line
  // About paragraph, which is no place for the one thing the page wants the
  // reader to act on. It sits on a plate — see .hero-status in
  // css/sections.css for why a plate, and not the dot this once ruled out.
  const status = line(profile.status, (t) => `<p class="hero-status"${mark('profile.status')}>${t}</p>`);

  doc.getElementById('hero').innerHTML = `
${coin}
<div class="hero-text">
  <h1 class="hero-name"${mark('profile.name')}>${escapeHtml(profile.name)}</h1>
  ${line(profile.nameArabic, (t) => `<p class="hero-name-ar" lang="ar" dir="rtl"${mark('profile.nameArabic')}>${t}</p>`)}
  ${line(profile.role, (t) => `<p class="hero-role"${mark('profile.role')}>${t}</p>`)}
  ${line(profile.tagline, (t) => `<p class="hero-tagline"${mark('profile.tagline')}>${t}</p>`)}
  ${status}
  ${heroCv(cv)}
  ${pills}
  ${links && `<p class="hero-links"${mark('profile.links')}>${links}</p>`}
</div>`;
  fillCvDate(doc);
}

function renderAbout(doc, summary) {
  // Blank lines separate paragraphs. One eleven-line block gives a scanner no
  // entry point, and the split is authored in the data rather than guessed at
  // by sentence count.
  const paragraphs = String(summary.content ?? '')
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p, i) => `<p class="prose"${mark(`summary.content#${i}`)}>${escapeHtml(p)}</p>`)
    .join('');
  doc.getElementById('about').innerHTML = `${heading('about')}${paragraphs}`;
}

/** The organisation's mark, as a small anchor ahead of its name in the meta
 *  row. It matters most for the 2024-2026 stretch: two years of career with no
 *  photograph available and none possible (the work is client audit software),
 *  which the spec says the Saal.ai mark carries.
 *
 *  Decorative, so alt is empty: the organisation's name sits immediately after
 *  it as real text, and a screen reader repeating "Saal.ai logo, Saal.ai" is
 *  worse than silence. The chip is a fixed square, so the mark reserves its own
 *  space and nothing shifts when it loads.
 *
 *  Two <img> elements rather than <picture>, because the theme is a data-theme
 *  attribute the visitor can toggle, not the OS preference a media condition
 *  would see. Marks with no dark variant (the three third-party logos, all dark
 *  ink) get a light chip behind them instead. */
function orgLogoMarkup(logo, address) {
  const { light, dark, only } = logoFiles(logo);
  if (light) {
    return `<span class="entry-logo"${mark(address)}>`
      + `<img class="entry-logo-light" src="${escapeHtml(light)}" alt="" loading="lazy" decoding="async">`
      + `<img class="entry-logo-dark" src="${escapeHtml(dark)}" alt="" loading="lazy" decoding="async">`
      + `</span>`;
  }
  if (!only) return '';
  return `<span class="entry-logo is-plated"${mark(address)}><img src="${escapeHtml(only)}" alt="" loading="lazy" decoding="async"></span>`;
}

/** What kind of thing a path entry is, in words rather than a colour legend —
 *  shades of one accent hue are the hardest coding to distinguish, colour
 *  alone fails a colour-blind reader and print alike, and a legend makes the
 *  reader look up and back down. Keyed by the four structural kinds plus a
 *  milestone's own finer kind (js/timeline.js's `milestoneKind`); no entry
 *  for "milestone" itself since kindLabel() below resolves through that
 *  instead. Exported so admin/app.js's nav imports this rather than keeping
 *  a second copy. */
export const KIND_LABELS = {
  role: DEFAULT_LABELS.kindRole, education: DEFAULT_LABELS.kindEducation, project: DEFAULT_LABELS.kindProject,
  certification: DEFAULT_LABELS.kindCertification, award: DEFAULT_LABELS.kindAward,
  volunteering: DEFAULT_LABELS.kindVolunteering,
};

/** The settings.labels key for a kind, or null for one the page has no word for. */
function kindKey(entry) {
  const kind = entry.kind === 'milestone' ? entry.milestoneKind : entry.kind;
  return Object.hasOwn(KIND_LABELS, kind ?? '') ? `kind${kind[0].toUpperCase()}${kind.slice(1)}` : null;
}

export function kindLabel(entry) {
  const key = kindKey(entry);
  if (key) return word(key);
  return entry.kind === 'milestone' ? entry.milestoneKind || 'Milestone' : entry.kind;
}

/** Which field of the record each part of an entry comes from. `date` is the
 *  one it is placed by, so the month and year on the rail are edited there. */
const ENTRY_FIELDS = {
  role: { title: 'title', date: 'startDate', bullets: 'bullets' },
  education: { title: 'degree', org: 'institution', date: 'endDate', note: 'grade' },
  project: { title: 'title', org: 'org', date: 'startDate', bullets: 'timelineBullets' },
  milestone: { title: 'title', org: 'org', date: 'date', note: 'note' },
};
const entryAddress = (entry, part) => `${entry.address}.${ENTRY_FIELDS[entry.kind]?.[part] ?? part}`;

/** The jump to the project this entry is about. Names the target when it is not
 *  this entry: a role's bullets span everything it covered, so "Read more about
 *  this work" read as a claim that the whole block was the one project the link
 *  opens. */
function readMoreMarkup(entry) {
  const own = entry.readMore ?? {};
  if (!entry.workRef || own.hidden) return '';
  const describe = (words) => (entry.workRefTitle
    ? [words, entry.workRefTitle].filter(Boolean).join(': ')
    : words && `${words} about this work`);
  return linkMarkup(
    { url: `#work-${entry.workRef}`, label: own.label ?? describe(word('readMore')), icon: own.icon },
    `${entry.address}.readMore`,
    { name: describe(DEFAULT_LABELS.readMore) },
  );
}

/** A published app that nobody can open from the entry describing it is a dead
 *  end, so a project's own links are here as well as in Selected Work, short of
 *  the ones kept for there. */
function entryLinksMarkup(entry) {
  const [list, at] = entry.outboundLinks
    ? [projectLinks({ links: entry.outboundLinks }), `${entry.address}.links.items`]
    : [entryLinks(entry, entry.kind), `${entry.address}.linkItems`];
  const html = visible(list)
    .filter(([item]) => !item.workOnly)
    .map(([item, i]) => linkMarkup(item, `${at}[${i}]`, { rel: 'noopener' })).join('');
  return [html, at];
}

/** What every run of content blocks needs from this file. */
const blockOptions = (address) => ({
  address, mark, labels: settings.labels ?? {},
  icon: (choice, url, at) => chosenIcon(choice, url, { address: at }),
});

function entryMarkup(entry) {
  const at = entry.address;
  const bulletsAt = entryAddress(entry, 'bullets');
  const bullets = entry.bullets.length
    ? `<ul class="entry-bullets"${mark(bulletsAt)}>${entry.bullets.map((b, i) => `<li${mark(`${bulletsAt}[${i}]`)}>${escapeHtml(b)}</li>`).join('')}</ul>`
    : '';
  const note = entry.note ? `<p class="entry-note"${mark(entryAddress(entry, 'note'))}>${escapeHtml(entry.note)}</p>` : '';
  // A role's employer is its company's record, one level up.
  const employer = entry.kind === 'role' ? String(at).replace(/\.roles\[\d+\]$/, '') : at;
  const orgAt = entry.kind === 'role' ? `${employer}.company` : entryAddress(entry, 'org');
  const org = entry.org
    ? `${orgLogoMarkup(entry.orgLogo, `${employer}.logo`)}<span class="entry-org"${mark(orgAt)}>${escapeHtml(entry.org)}</span>`
    : '';
  const dates = entry.dateRange ? `<span class="entry-dates"${mark(`${at}.displayDate`)}>${escapeHtml(entry.dateRange)}</span>` : '';
  // Leads the meta row rather than trailing it. At the end of a row whose
  // length varies with the employer's name and the date range, the label
  // landed in a different place on every entry, and a column that moves is a
  // column you cannot scan — which was the whole point of adding it.
  const kindWord = kindLabel(entry);
  const key = kindKey(entry);
  const kind = kindWord
    ? `<span class="entry-kind"${mark(key ? `settings.labels.${key}` : `${at}.kind`)}>${escapeHtml(kindWord)}</span>`
    : '';
  const [own, ownAt] = entryLinksMarkup(entry);
  const links = readMoreMarkup(entry) + own;
  const more = links ? `<p class="entry-more"${mark(ownAt)}>${links}</p>` : '';

  return `<li class="entry is-${escapeHtml(entry.kind)}"${mark(at)}>
${badgeMarkup(entry)}<div class="entry-body">
<h3 class="entry-title"${mark(entryAddress(entry, 'title'))}>${escapeHtml(entry.title)}</h3>
<p class="entry-meta">${kind}${org}${dates}</p>
${note}${renderBlocks(entry.blocks, blockOptions(`${at}.blocks`))}${bullets}${more}${gallery(entry.images, 'entry', `${at}.images`)}
</div>
</li>`;
}

/** A month stop on the rail, under the year station its group is headed by.
 *  Month and year in one badge was the first attempt: it fit, but two lines of
 *  small type in a circle read as a label rather than as a marker, and the year
 *  repeated down every entry in a run. The year belongs to the group; only the
 *  month changes per entry, so only the month is here.
 *
 *  An entry whose source date carries no month — the school diploma is the only
 *  one — gets no stop rather than an invented one. Its year station is directly
 *  above it. */
function badgeMarkup(entry) {
  if (!entry.badge || !entry.badge.month) return '<span class="entry-badge is-undated"></span>';
  const { month, year } = entry.badge;
  const iso = `${year}-${String(MONTH_NUMBER[month]).padStart(2, '0')}`;
  return `<time class="entry-badge" datetime="${escapeHtml(iso)}"${mark(entryAddress(entry, 'date'))}>${escapeHtml(month)}</time>`;
}

const MONTH_NUMBER = {
  Jan: 1, Feb: 2, Mar: 3, Apr: 4, May: 5, Jun: 6,
  Jul: 7, Aug: 8, Sep: 9, Oct: 10, Nov: 11, Dec: 12,
};

function renderPath(doc, timeline) {
  // Two sizes of station on one rail: a year opens each run, and each entry
  // marks its month under it. A flat list of month-and-year badges was tried
  // and repeated the year down every entry; a year alone left four 2024 entries
  // in December, September, April and March order with nothing saying so.
  // A year is read from its newest entry, so that entry's date is what sets it.
  const groups = timeline.map((group) => `
<section class="year-group" aria-labelledby="year-${group.year}">
  <h3 class="year-label" id="year-${group.year}"${mark(entryAddress(group.entries[0], 'date'))}>${group.year}</h3>
  <ol class="entries">${group.entries.map(entryMarkup).join('')}</ol>
</section>`).join('');

  const newest = timeline[0];
  const oldest = timeline.at(-1);
  const span = timeline.length
    ? `<p class="section-note">${part(entryAddress(newest.entries[0], 'date'), String(newest.year))} to ${part(entryAddress(oldest.entries.at(-1), 'date'), String(oldest.year))}</p>`
    : '';

  // The wrapper exists so a single continuous rail can be drawn behind every
  // station (css/sections.css .timeline::before). Drawing it per group would
  // break the line at each boundary, which is the thing that makes a timeline
  // read as one chronology rather than a stack of lists.
  doc.getElementById('path').innerHTML =
    `${heading('path')}${span}<div class="timeline">${groups}</div>`;
}

function renderNumbers(doc, metrics) {
  const items = visible(metrics.items).map(([m, i]) => `
<div class="metric"${mark(`metrics.items[${i}]`)}>
  <p class="metric-value"${mark(`metrics.items[${i}].value`)}>${escapeHtml(m.value)}</p>
  <p class="metric-label"${mark(`metrics.items[${i}].label`)}>${escapeHtml(m.label)}</p>
</div>`).join('');
  doc.getElementById('numbers').innerHTML = `${heading('numbers')}<div class="metrics"${mark('metrics.items')}>${items}</div>`;
}

/** One pill per app, its stores as marks. Two apps on two stores made four
 *  pills, each repeating the product's name. A mark alone names nothing to a
 *  screen reader, so each link carries the app and the store in its label. */
function appPill(app, at) {
  const stores = visible(appLinks(app)).map(([store, i]) => {
    const linkAt = `${at}.links[${i}]`;
    const place = store.label === 'App Store' ? 'the App Store' : store.label || displayUrl(store.url);
    const href = safeUrl(store.url);
    const icon = href === null ? '' : chosenIcon(store.icon, href, { address: `${linkAt}.icon` });
    const inner = icon || part(`${linkAt}.label`, escapeHtml(store.label));
    if (href === null || !inner) return inner;
    return `<a href="${escapeHtml(href)}" aria-label="${escapeHtml(app.label ? `${app.label} on ${place}` : place)}"${mark(linkAt)}>${inner}</a>`;
  }).filter(Boolean);
  if (!stores.length) return '';
  const name = app.label ? `<span${mark(`${at}.label`)}>${escapeHtml(app.label)}</span>` : '';
  return `<li class="app-pill"${mark(at)}>${name}${stores.join('<span class="app-sep" aria-hidden="true">/</span>')}</li>`;
}

function workMarkup([project, index]) {
  const at = `projects.items[${index}]`;
  const tags = project.tags?.length
    ? `<p class="work-tags"${mark(`${at}.tags`)}>${project.tags.map((t, i) => `<span${mark(`${at}.tags[${i}]`)}>${escapeHtml(t)}</span>`).join('')}</p>`
    : '';

  // Every pill leads with a mark; `project` gives a plain web address a window.
  const items = visible(projectLinks(project))
    .map(([item, i]) => linkMarkup(item, `${at}.links.items[${i}]`, { kind: 'project' }))
    .filter(Boolean)
    .map((a) => `<li>${a}</li>`)
    .concat(visible(project.links?.apps).map(([app, i]) => appPill(app, `${at}.links.apps[${i}]`)))
    .join('');
  const linkRow = items ? `<ul class="work-links"${mark(`${at}.links.items`)}>${items}</ul>` : '';

  const org = project.org ? `<span class="work-org"${mark(`${at}.org`)}>${escapeHtml(project.org)}</span>` : '';
  const dates = project.displayDate ? `<span class="work-dates"${mark(`${at}.displayDate`)}>${escapeHtml(project.displayDate)}</span>` : '';

  return `<article class="work" id="work-${escapeHtml(project.id)}"${mark(at)}>
<h3 class="work-title"${mark(`${at}.title`)}>${escapeHtml(project.title)}</h3>
<p class="work-meta">${org}${dates}</p>
${linkRow}
${renderBlocks(project.blocks, blockOptions(`${at}.blocks`))}
${gallery(project.images, 'work', `${at}.images`)}
${tags}
</article>`;
}

function renderWork(doc, projects) {
  doc.getElementById('work').innerHTML =
    `${heading('work')}${visible(projects.items).map(workMarkup).join('')}`;
}

function renderSkills(doc, skills) {
  // `primary` marks what Ahmed reaches for most. Thirty-three items all set
  // identically is a keyword dump: Python weighs the same as lubridate and the
  // eye has nowhere to land. The flag is the whole hierarchy, so keep it to a
  // few — the point is what stands out, not how much does.
  const categories = visible(skills.categories);
  const groups = categories.map(([cat, c]) => {
    const at = `skills.categories[${c}]`;
    const items = (cat.items ?? []).map((i, n) => {
      const itemAt = `${at}.items[${n}]`;
      // Parenthesised, which is how Ahmed's own CV sets these. "Arabic Native"
      // ran the pair together as two equal words, and the row read as six
      // items rather than three with their levels. Bold would separate them
      // too, but bold already means "used most" here — the legend above says
      // so — and a second meaning for it would undo that.
      const level = cat.type === 'languages' && i.level
        ? ` <span class="skill-level">(${part(`${itemAt}.level`, escapeHtml(i.level))})</span>`
        : '';
      return `<li${i.primary ? ' class="is-primary"' : ''}${mark(itemAt)}>${part(`${itemAt}.name`, escapeHtml(i.name))}${level}</li>`;
    }).join('');
    return `<div class="skill-group"${mark(at)}>
<h3 class="skill-group-name"${mark(`${at}.name`)}>${escapeHtml(cat.name)}</h3>
<ul class="skill-list"${mark(`${at}.items`)}>${items}</ul>
</div>`;
  }).join('');
  // The legend, because emphasis with no stated meaning reads as arbitrary —
  // the first person to see the bold asked what it meant. Rendered only when
  // something is actually flagged, so clearing every `primary` in the admin
  // removes the sentence rather than leaving it explaining nothing.
  const emphasised = categories.some(([cat]) => cat.items?.some((i) => i.primary));
  const legend = emphasised
    ? line(word('skillsLegend'), (t) => `<p class="section-note"${mark('settings.labels.skillsLegend')}>${t}</p>`)
    : '';

  doc.getElementById('skills').innerHTML =
    `${heading('skills')}${legend}<div class="skill-groups">${groups}</div>`;
}

function renderContact(doc, profile) {
  const rows = visible(profileLinks(profile)).map(([item, i]) => {
    const at = `profile.links[${i}]`;
    const href = safeUrl(item.url);
    const label = escapeHtml(item.label);
    const icon = href === null ? '' : chosenIcon(item.icon, href, { address: `${at}.icon` });
    const text = escapeHtml(item.text ?? displayUrl(item.url));
    if (!label && !text) return '';
    const tag = href === null ? 'span' : 'a';
    return `
<div class="contact-row"${mark(at)}>
  <span class="contact-label">${icon}${label && `<span${mark(`${at}.label`)}>${label}</span>`}</span>
  ${text && `<${tag}${href === null ? '' : ` href="${escapeHtml(href)}"`}${mark(`${at}.text`)}>${text}</${tag}>`}
</div>`;
  }).join('');

  doc.getElementById('contact').innerHTML =
    `${heading('contact')}${line(profile.location, (t) => `<p class="prose"${mark('profile.location')}>${t}</p>`)}<div class="contacts"${mark('profile.links')}>${rows}</div>`;
}

/** Mark an element index.html holds, if this page has it. */
const markEl = (element, address) => { if (element) mark.el?.(element, address); };

function setText(element, text) {
  if (element && element.textContent !== text) element.textContent = text;
}

/** The logo in the bar. index.html carries the site's own with its two sizes;
 *  those are kept on the element so that removing a chosen logo brings it back.
 *  On the element and not in a variable, because the admin's preview renders
 *  this page from a second copy of this module. */
function setLogo(img, logo) {
  if (!img?.dataset) return;
  const src = safeUrl(logo);
  img.hidden = logo === '';
  if (src) {
    img.dataset.own ??= JSON.stringify(['src', 'srcset', 'sizes'].map((name) => [name, img.getAttribute(name)]));
    img.removeAttribute('srcset');
    img.removeAttribute('sizes');
    img.setAttribute('src', src);
  } else if (img.dataset.own) {
    for (const [name, value] of JSON.parse(img.dataset.own)) {
      if (value !== null) img.setAttribute(name, value);
    }
    delete img.dataset.own;
  }
}

/** The bar at the top. Without it the page keeps its skip link, and the theme
 *  switch moves to the footer so a reader can still change the theme. */
function renderTopBar(doc, profile) {
  const bar = settings.topBar ?? {};
  const wrap = doc.querySelector('.site-nav-wrap');
  if (wrap) wrap.hidden = Boolean(bar.hidden);
  markEl(wrap, 'settings.topBar');

  const name = bar.name ?? profile.name;
  const nameEl = doc.querySelector('[data-nav-name]');
  setText(nameEl, name);
  markEl(nameEl, bar.name == null ? 'profile.name' : 'settings.topBar.name');

  const logo = doc.querySelector('.nav-mark-icon');
  setLogo(logo, bar.logo);
  markEl(logo, 'settings.topBar.logo');

  // The logo is decorative beside the name, so alone it leaves the link unnamed.
  const home = doc.querySelector('.nav-mark');
  if (home) {
    home.hidden = !name && bar.logo === '';
    if (name) home.removeAttribute('aria-label');
    else home.setAttribute('aria-label', profile.name);
  }

  for (const [selector, key] of [['.skip-link', 'skipLink'], ['.nav-menu-toggle .sr-only', 'menuButton'], ['.theme-toggle .sr-only', 'themeSwitch']]) {
    const element = doc.querySelector(selector);
    setText(element, word(key));
    // The words of the two buttons are out of sight, so the button is marked.
    markEl(element?.closest?.('button') ?? element, `settings.labels.${key}`);
  }

  const theme = doc.querySelector('.theme-toggle');
  const place = doc.querySelector(bar.hidden ? '.site-footer' : '.site-nav');
  if (theme && place?.append && theme.parentElement !== place) place.append(theme);
}

function renderChrome(doc, data) {
  renderTopBar(doc, data.profile);

  const footerNameEl = doc.querySelector('[data-footer-name]');
  if (footerNameEl) footerNameEl.textContent = data.profile.name;
  markEl(footerNameEl, 'profile.name');

  const navItems = visible(settings.nav)
    .filter(([item]) => settings.sections?.[item.id]?.enabled !== false && String(item.label ?? '').trim())
    .map(([item, i]) => ({ id: item.id, at: `settings.nav[${i}]`, href: `#${escapeHtml(item.id)}`, label: escapeHtml(item.label) }));

  const navList = doc.querySelector('[data-nav-links]');
  if (navList) {
    navList.innerHTML = navItems
      .map(({ at, href, label }) => `<li${mark(at)}><a href="${href}"${mark(`${at}.label`)}>${label}</a></li>`)
      .join('');
    markEl(navList, 'settings.nav');
  }
  // A button that opens an empty menu is a dead end on a phone.
  const menuButton = doc.querySelector('.nav-menu-toggle');
  if (menuButton) menuButton.hidden = !navItems.length;

  // The scroll menu shows how far down the page the reader is, so it takes the
  // page's order whatever order the menu has.
  const railList = doc.querySelector('[data-rail-links]');
  if (railList) {
    const order = sectionOrder(settings);
    railList.innerHTML = [...navItems]
      .sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id))
      .map(({ at, href, label }) => `<li${mark(at)}><a href="${href}"><span class="rail-name"${mark(`${at}.label`)}>${label}</span><span class="rail-tick" aria-hidden="true"></span></a></li>`)
      .join('');
    markEl(railList, 'settings.nav');
  }

  const year = doc.querySelector('[data-footer-year]');
  if (year) year.textContent = String(new Date().getFullYear());

  doc.title = data.settings.siteTitle;
}

/** The banner under the bar. js/banner.js closes it. */
function renderNowBuilding(doc, now) {
  const host = doc.querySelector('[data-now-building]');
  if (!host) return;
  host.hidden = !(now?.enabled && (now.title || now.text || now.textShort));
  markEl(host, 'profile.nowBuilding');
  if (host.hidden) {
    host.innerHTML = '';
    return;
  }
  const at = 'profile.nowBuilding';
  const lead = now.leadIn ?? 'Now building:';
  // The banner's name for a screen reader is the lead-in without its colon.
  const name = lead.replace(/[\s:,.…–—-]+$/, '') || 'Now building';
  if (host.getAttribute('aria-label') !== name) host.setAttribute('aria-label', name);
  const automatic = /^https?:\/\/(www\.)?github\.com\//i.test(now.url ?? '') ? 'See it on GitHub' : 'See it';
  // A phone gets the shorter wording when there is one; css/layout.css picks.
  const text = now.text && now.textShort
    ? `<span class="now-long"${mark(`${at}.text`)}>${escapeHtml(now.text)}</span><span class="now-short"${mark(`${at}.textShort`)}>${escapeHtml(now.textShort)}</span>`
    : part(`${at}.${now.text ? 'text' : 'textShort'}`, escapeHtml(now.text || now.textShort || ''));
  const link = now.url && !now.linkHidden
    ? linkMarkup({ url: now.url, label: now.linkLabel ?? automatic, icon: now.icon }, `${at}.url`,
      { name: automatic, labelAt: `${at}.linkLabel`, iconAt: `${at}.icon` })
    : '';
  const title = now.title ? `<strong${mark(`${at}.title`)}>${escapeHtml(now.title)}</strong>` : '';
  host.innerHTML = `
    <div class="now-card">
      <p class="now-text">${lead.trim() ? `${part(`${at}.leadIn`, escapeHtml(lead.trim()))} ` : ''}${title}${title && text ? ', ' : ''}${text}
        ${link}</p>
      <button type="button" class="now-close" aria-label="${labelText('bannerClose')}"${mark('settings.labels.bannerClose')}><svg ${STROKE}><path d="M6 6l12 12M18 6L6 18"></path></svg></button>
    </div>`;
}

/** Hide any section switched off in settings, so an empty one never ships, and
 *  bring back one that has been switched on again. */
function applyVisibility(doc) {
  for (const id of ['hero', ...SECTION_IDS]) {
    const el = doc.getElementById(id);
    if (el) el.hidden = settings.sections?.[id]?.enabled === false;
  }
}

/** Move the sections themselves, so the reading order, the tab order and the
 *  printed page all follow. Nothing moves when they already stand in order: a
 *  moved element loses its focus and its scroll position. */
function applyOrder(doc) {
  const hero = doc.getElementById('hero');
  const sections = sectionOrder(settings).map((id) => doc.getElementById(id)).filter(Boolean);
  const now = [...(hero?.parentElement?.children ?? [])].filter((el) => sections.includes(el));
  if (!now.length || sections.every((el, i) => el === now[i])) return;
  let last = hero;
  for (const section of sections) {
    last.after(section);
    last = section;
  }
}

/** Draw the whole page. Drawing again gives the same page as drawing once.
 *  See `mark` at the top of this file for the option. */
export function renderAll(doc, data, timeline, { mark: marker } = {}) {
  mark = marker ?? NO_MARK;
  settings = data.settings;
  try {
    renderChrome(doc, data);
    renderNowBuilding(doc, data.profile.nowBuilding);
    renderHero(doc, data.profile, settings.cv, heroOrgs(data));
    renderAbout(doc, data.summary);
    renderPath(doc, timeline);
    renderNumbers(doc, data.metrics);
    renderWork(doc, data.projects);
    renderSkills(doc, data.skills);
    renderContact(doc, data.profile);
    applyVisibility(doc);
    applyOrder(doc);
    markEl(doc.getElementById('hero'), 'profile');
    for (const id of SECTION_IDS) markEl(doc.getElementById(id), `settings.sections.${id}`);
  } finally {
    mark = NO_MARK;
    settings = {};
  }
}
