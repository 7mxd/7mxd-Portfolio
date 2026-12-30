# Ahmed Alawi Radhi — Portfolio

Personal portfolio for a data scientist in Abu Dhabi. Static site, no build step, plain photo-led editorial design.

**[www.7mxd.me](https://www.7mxd.me)**

## Stack

- HTML / CSS / Vanilla JS (ES2020+, loaded as ES modules from `js/main.js`)
- Content stored in `data/*.json`, rendered client-side by the modules in `js/`
- Visual editor under `admin/`: click the page to edit it, publish through the GitHub API
- Tests via `node --test` (see `test/`)
- Hosted on Vercel, served at the custom domain www.7mxd.me

## Running locally

```bash
python -m http.server 8000
# visit http://localhost:8000
```

No dependencies to install. Open `index.html` directly or use any static server.

## Project structure

```
index.html          Page shell
css/                tokens, base, layout, sections, print
js/                 data loading, timeline composition, renderers, theme
data/               JSON content
assets/             photographs, brand marks, logos, CV
tools/              one-off image processing scripts
admin/              visual editor
test/               node --test suite, plus optional browser checks in test/browser/
```

## Content as data

Anything Ahmed writes about himself lives in `data/*.json`: experience and
education bullets, project descriptions, dates, the summary, milestone and
metric copy.

Section headings, menu items and button and link labels are data too. The words
used today are defaults in `js/render.js`, and `data/settings.json` holds any
that were changed. It also holds the order of the sections and which are on. See
"Content vs. interface" in `CLAUDE.md` for the full rule.

The editor rebuilds each JSON file from `admin/schema.js`, so a
new field has to be declared there as well as written to the data file, or it is
dropped on the next save. `test/admin-roundtrip.test.js` enforces that.

## Editing the page

1. Open `/admin/` and sign in.
2. Click anything on the page. Type in place, or use the panel beside it for
   links, icons, photos, order and hiding. On a phone, tap once to select and
   again to type.
3. Check it with Desktop or Phone, Light or Dark, and View, which makes the page
   work as it does for a visitor.
4. Press Publish. It lists every change, and each one can be reverted there.

- **All fields** shows every field as a form, including the page title, search
  description and alt text. It shares the same draft.
- **Dates as shown** follow the start and end dates until you write your own.
- **Hidden** lists what is hidden, with a button to show it again.
- **Drafts** stay in this browser until Publish, uploads included. Nothing is
  sent before that.
- **Each publish is one commit** to `main` with only the changed files. The site
  updates about a minute later.

## Tests

```bash
npm test
```

An optional script drives the editor in a real browser against a fake GitHub. It
needs Playwright and Chromium, which are not project dependencies. The variables
it reads are explained at the top of the file.

```bash
node test/browser/visual-editor.mjs            # every scenario
node test/browser/visual-editor.mjs publish    # only those with "publish" in the name
```

## Design

Plain, photo-led, single-column personal site. Near-black on off-white, with a
palette derived from the site's own logo artwork and verified to pass WCAG AA
in both themes. A reverse-chronological timeline carries roles, degrees,
projects, and awards, composed from the content files rather than authored
twice. Source Serif 4 for prose, Public Sans for metadata, Amiri for the
Arabic name.

## Accessibility

WCAG AA minimum. Includes skip link, `prefers-reduced-motion` support, `prefers-contrast: high`, keyboard-usage detection, and screen-reader announcements for theme and menu changes. Print stylesheet produces a clean one-page document.

## License

This repository is for personal use.
