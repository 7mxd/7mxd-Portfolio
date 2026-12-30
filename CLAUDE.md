# Ahmed Alawi Radhi, Portfolio (7mxd-Portfolio)

Static personal portfolio hosted on Vercel. Pure HTML/CSS/JS, no framework, no build step. Content lives in `data/*.json` and is rendered client-side by the modules in `js/`.

## Stack

- HTML / CSS / Vanilla JS (ES2020+, loaded as ES modules from `js/main.js`)
- Data in `data/`: `profile.json`, `summary.json`, `education.json`, `experience.json`, `skills.json`, `projects.json`, `settings.json`, plus `milestones.json`, `metrics.json`, and `blocks-registry.json`
- Images and logos in `assets/`
- Hosted on Vercel at the custom domain www.7mxd.me. The visual editor lives under `admin/`: the page itself, edited in place, published as a commit to `main`.

## Running locally

Open `index.html` directly or serve the root with any static server:

```bash
python -m http.server 8000
# then visit http://localhost:8000
```

## Important conventions

- **Content is data, not code.** Copy, project lists, experience dates live in `data/*.json`. Do not hard-code strings in HTML or JS, extend the JSON schema instead. Headings and labels are data too, with defaults in `js/render.js`. (See "Content vs. interface" under Design Context for exactly where that line falls.)
- **Section order, headings and on/off** are controlled by `data/settings.json`: `sectionOrder`, `sections.<id>.heading` and `sections.<id>.enabled`. The hero always comes first. A section missing from `sectionOrder` follows in its usual place.
- **Accessibility is non-negotiable.** Existing foundations include skip link, `prefers-reduced-motion`, `prefers-contrast: high`, keyboard-usage detection (`html.using-keyboard`), screen-reader announcements for theme/menu changes. Preserve all of these across any redesign.
- **Both themes must work.** Light is primary; dark mode is a derived palette, not an afterthought.
- **Print styles matter.** A recruiter printing the page should still get a clean one-page document.

---

## Design Context

Static site at [www.7mxd.me](https://www.7mxd.me). This section is the
source of truth for design decisions. The full rationale lives in
`docs/superpowers/specs/2026-09-06-editorial-revamp-design.md`.

### Users

Four overlapping audiences, so the page must work at every depth of attention:
a recruiter scanning for thirty seconds, a hiring manager reading for five
minutes, a peer curious about craft, and anyone looking Ahmed up over the next
two or three years. Information hierarchy legible in three seconds, rewarding
to whoever stays. No content is duplicated across depth levels.

### Aesthetic direction

**Plain, photo-led, document-like.** A single column, near-black on off-white, a
reverse-chronological timeline with photographs inline. It should read like a
well-kept personal homepage, not a magazine and not a product landing page.

The trap to avoid is the **editorial-typographic** lane, currently saturated:
display serif italic headline, small monospace labels, ruled column grids,
monochromatic restraint, no imagery. This site avoids it by being genuinely
plain and by letting photographs carry the page.

- Photographs are load-bearing. Zero images is a bug, not restraint.
- No display-serif affectation, no monospace metadata labels, no card grids. The
  two display faces, `--font-name` and `--font-logo`, are for his Latin name
  only, and both are his own pick.
- The background is a near-white that may carry chroma toward the accent's
  hue and no other. `--ground` stays at near-zero chroma; `--ground-tint`
  washes the top 46rem of the document. Never a cream, sand, or beige, never
  a hue more than 15 degrees off the accent, and never token names like
  `--paper` or `--cream`.
- Warmth comes from the logo, the accent, and the photography.

### Palette

Derived from Ahmed's own logo artwork. Every value is verified against both
grounds by `test/tokens-contrast.test.js`; do not change one without running it.

Light: ground `#f9fafc`, tint `#eaf0fb`, raised `#ffffff`, ink `#1c1f32`,
muted `#585b6b`, accent `#2959ae`, accent-strong `#21488c`, rule `#dee2ea`,
rule-accent `#c4d1e8`.

Dark: ground `#15171f`, tint `#1a1f30`, raised `#1c1f2a`, ink `#e9e7e2`,
muted `#9a9aa6`, accent `#90b2df`, accent-strong `#a8c3e6`, rule `#2b3040`,
rule-accent `#374561`.

The accent lives in the letterforms. One rule decides which type gets it: the
accent marks the page's skeleton and its identity, ink carries every statement
Ahmed makes. Accent: the Arabic name, section headings, hero pills, skill and
block labels, year badges, links, bullet glyphs. Ink: the Latin name, the
tagline, the status line, entry and project titles, employers, dates, metric
values, contact labels, the nav wordmark and the CV button. An underline is
what marks a link, which is why blue pills do not read as buttons.

### Typography

Source Serif 4 for prose. Public Sans for navigation, metadata, and labels.
Amiri for the Arabic name only, subsetted to its ten glyphs. Cinzel
(`--font-name`) for the Latin name in the hero, and Pinyon Script (`--font-logo`)
for it beside the logo, both subsetted to its letters.

### Motion

Three deliberate exceptions to an otherwise still page: the portrait coin, the
scroll menu, and the "now building" banner. They run one at a time, and all
three respect `prefers-reduced-motion`. See DESIGN.md before adding a fourth.

### Content vs. interface

Ahmed changed this rule in December 2026, with the visual editor. Labels used to
be fixed in code. Now almost every word a visitor sees is data he can edit.

- **Author's content lives in `data/*.json`.** Anything Ahmed writes about
  himself: bullets, project descriptions, dates, the summary, milestone and
  metric copy.
- **Headings, menu items, button and link labels are data with a default in
  code.** Today's words are in `DEFAULT_LABELS` and `DEFAULT_HEADINGS` in
  `js/render.js`. His own words go in `settings.labels.<key>`,
  `settings.sections.<id>.heading` and `settings.nav[].label`. A link or banner
  keeps its label with the link or banner.
- **Missing means the default. An empty string means show nothing.** Two
  exceptions. The labels in `NEVER_EMPTY` (skip link, menu button, theme switch,
  banner close, coin) fall back to the default, because a control needs a name.
  An emptied heading keeps its default name for screen readers only.
- **Hiding is `hidden: true`**, left out of the file when the thing is shown.
- **Still fixed in code:** the footer's copyright year, text worked out from
  dates (year badges, spans, the "Updated" date), the icons on the menu, theme
  and close buttons, and the landmark names in `index.html`.

A new fixed word goes in `DEFAULT_LABELS`, not straight into the markup.

A new element on the page needs three things, or the editor cannot reach it:

1. Its data address, stamped in the renderer with `mark(address)` or
   `mark.el(element, address)`. Published pages carry no stamps.
2. Its field in `admin/schema.js`. The editor rebuilds each file from that
   schema, so **an undeclared field is deleted on the next save**.
   `test/admin-roundtrip.test.js` guards this.
3. Its entry in `admin/describe.js`: name, controls and actions.

### Content rules

- Every word earns its place. No "highly motivated", no "strong passion".
- The site is not the CV. The CV holds everything; the site holds the best of it.
- Numbers must trace to the CV or to a verified repository.
- Test scores, phone number, and nationality stay off the public page.

### Constraints

- WCAG AA minimum. Keep the skip link, `prefers-reduced-motion`,
  `prefers-contrast`, keyboard-usage detection, and theme announcements.
- CSS plus JS under **100 KB gzipped**, which is what a reader downloads, with a
  272 KB uncompressed parse ceiling behind it. Both enforced by
  `test/budget.test.js`. It was one 80 KB uncompressed number until that became
  the binding constraint on the project and three pieces of work ended with
  comments being deleted to fit — a comment gzips to roughly a quarter of
  itself, so it costs a reader almost nothing and the old count everything. The
  compressed number was 36 KB and reached 35.79 with the admin revamp, close
  enough that the next change would have been paid for by deleting comments
  again. The parse ceiling was 100 KB until main sat 20 bytes under it in
  October 2026 and two small logos could not land. Both moved again on 29
  October 2026 (40 to 44 KB, 110 to 120 KB) when the hero's CV caption and
  organisation pills took main past 41 KB, and on 30 December 2026 (44 to 100 KB,
  120 to 272 KB) for the spinning portrait, the scroll menu and the "now
  building" banner. Headroom is part of a budget;
  without it the number stops measuring the page and starts measuring whoever
  edits next.
- The print stylesheet must keep producing a clean document.
- Banned: the terminal metaphor and shell-command headers, ASCII charts,
  gradient text, `border-left` accent stripes, uniform card grids, and
  language proficiency shown as a percentage.
