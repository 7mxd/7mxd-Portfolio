# Visual editor: edit the portfolio on the page itself

Status: approved by Ahmed on 2026-12-30. Built, awaiting merge.
Mockups: [desktop link](2026-12-30-visual-editor-mockups/desktop-link.png),
[desktop section heading](2026-12-30-visual-editor-mockups/desktop-heading.png),
[desktop publish](2026-12-30-visual-editor-mockups/desktop-publish.png),
[phone link](2026-12-30-visual-editor-mockups/phone-link.png),
[phone hide and undo](2026-12-30-visual-editor-mockups/phone-hide-undo.png).

## Why

Editing a word today means finding its field in a form, away from the page it
sits on. Some words, most icons and the page's structure cannot be edited at
all. After sign-in, `/admin/` should open the page visitors see, and anything on
it should be changed by selecting it.

## Goals, and what would make this a failure

- Every visible element is editable in place, or listed below with the reason.
- With no new values set, visitors get exactly today's page.
- Nothing is live until Publish. Uploads included, which is not true today.
- Failure: a second renderer that drifts from the site; editor code sent to
  visitors; an edit lost by a reload; a data file rewritten by a publish that
  changed nothing.

Out of scope: colours, fonts, free drag-anywhere layout, more than one user.

## What is missing today

The full list of elements is at the end. The gaps fall into five groups.

1. **Fixed words.** Banner lead-in and link label, all six section headings,
   "Download CV", "Updated", "Drag to spin", the timeline kinds ("Experience",
   "Award"…), "Read more", "Website", "App Store", "GitHub", the skills legend.
2. **Links.** Three fixed slots in the hero and in Contact. Project and timeline
   links have fixed labels and order. No icon can be chosen anywhere.
3. **Structure.** Section order, the logo and the whole top bar are fixed. The
   bar's name cannot differ from the hero's.
4. **Going live.** A photo or CV upload is committed to `main` at once. Save
   makes one commit per file, so a failure halfway leaves the site half updated.
5. **Safety.** No address is checked, so `javascript:` works in every link. An
   uploaded SVG opened by its own address would run its scripts on www.7mxd.me.

## How it is built: three approaches

**A. Keep the preview frame and make it the editor (chosen).** The frame already
shows the real site drawn by its own `renderAll`. The renderer gains an optional
`mark` function that stamps each element with the address of its data, for
example `profile.nowBuilding.linkLabel`. Visitors' pages pass none, so their
HTML is unchanged. The editor reads the stamps, outlines elements inside the
frame, and shows its controls outside it. One renderer, a real phone width, no
style clashes. Cost: positions must be translated between frame and window.

**B. No frame: load the editor over the page.** Simpler positions, but the
editor and site styles would mix, and phone width could not be shown truly,
because CSS width rules follow the window.

**C. Find elements by CSS selector, renderer untouched.** Smallest change to the
site, but the timeline is sorted and merged from three files, so the third row on
screen is not the third record. It would edit the wrong record one day.

Sanity and Storyblok both use A's shape: an iframe of the real site, with
click-to-edit elements tied to their fields.

## The editor

Every choice here is Claude's, as asked; the reason follows each.

**Layout.** The page fills the window under one bar: Undo, Redo, Desktop/Phone,
Light/Dark, Edit/View, All fields, and Publish with a count of changes. On a
phone the bar keeps Undo, Redo, View and Publish; the rest is under "More".
*Why: the page is the thing being edited, so it gets the space.*

**Selecting.** Hover, tap or Tab draws an outline and a name tag ("Banner
link"), placed where it covers the least text. Selecting picks the smallest element. The panel's title shows its
parents ("Selected work › SkySolver › App Store link"), and each parent can be
pressed. Escape goes up one level, then deselects.
*Why: nested things are otherwise hard to reach, above all on touch.*

**Controls.** On desktop, a panel beside the element: right, then left, below,
above. When none has room it docks at the right edge, in the corner that covers
least of the element. On a phone, a bottom sheet of at most half the
height that leaves the page scrollable, with the element scrolled above it. One
sheet at a time; it has a Close button.
*Why: NN/g advises against stacked sheets, and a page that stays visible is the
point of editing in place.*

**Text.** On desktop, one click selects and puts the cursor in the text. On a
phone the first tap selects and a second tap, or "Type in the page", opens the
keyboard, so exploring does not keep raising it. Enter finishes a single line,
Escape cancels. Text is plain: pasted formatting is dropped.

**Links.** A panel with Label, Address and Icon. While editing, a click selects
the link. A wrong address is explained under the field as it is typed.

**Icons.** A grid of the existing icons with names, plus Automatic (shows which
icon it resolves to), No icon, and Upload. An uploaded icon keeps its own
colours in both themes; the panel shows it on both backgrounds.

**Lists.** Add, Delete, Move up, Move down as buttons, and Hide where the table
says so. No dragging. *Why: WCAG 2.5.7 needs a non-dragging way anyway, and
buttons also serve touch and keyboard, so one way is enough.*
The timeline is sorted by date. Move works only between entries of the same
date; otherwise it is disabled with "Sorted by date. Change the date to move it."

**Hidden things.** A hidden element cannot be clicked, so "Hidden (2)" in the bar
lists every hidden element with Show. In Edit mode they are not drawn: what you
see is what visitors get.

**Undo and redo.** Every change, 100 steps, buttons and Cmd/Ctrl+Z. Typing in one
field is one step. Hiding or deleting also shows "Banner hidden. Undo".

**Shared elements.** Selecting the name says "Also shown in: top bar, footer".
The same panel offers "Use a different name in the top bar". Hero and Contact links are
one list and say so.

**Derived text.** The "Updated" date, pill dates and year badges come from other
data. Selecting one says where from and has a button to go there.

**View.** The page behaves as it does for a visitor. Outside links open in a new
tab so the editor is never lost. The theme switch does not change the theme
remembered for the public site in this browser.

**Widths.** Phone is a true 375 px frame, or the phone's own width on a phone. Desktop fills the window; under
1024 px wide it is a 1280 px page scaled down.

**All fields.** Today's forms, unchanged in reach, sharing the same draft, undo
and Publish. Page title, search description and alt text live here; photos also
link to their alt text.

**Keyboard and screen readers.** Tab moves through editable elements, Enter
selects or starts typing, F6 moves between page, panel and bar. Focus returns to
the element when its panel closes. Selections, moves, undo and errors are
announced. Controls are at least 44 px on touch. Reduced motion removes the
sheet's slide.

## Drafts and publishing

**Draft.** Saved in this browser's IndexedDB half a second after each change,
with held uploads and the version of each file it started from. On return:
"Unpublished changes from 14:20 restored", with Discard. Undo history does not
survive a reload; the list of changes does, and each can be reverted there.

**If the site changed elsewhere.** Files the draft did not touch take the new
version. If both changed one file, the editor names it and asks: keep mine or
take the live one. It never overwrites silently.

**Publish.**
1. Everything is checked. A problem lists the element with "Go to it".
2. A dialog lists each change in words, grouped by section: *Banner link label:
   "See it on GitHub" → "Get it on the App Store"*. Cancel or Publish.
3. All files and uploads go in **one commit**, so the site updates once and
   whole or not at all. This adds a `commitFiles` call to `admin/github.js`; the
   sign-in permission it already has covers it. If `main` moved meanwhile, it
   re-checks as above and never forces.
4. A file is written only if its content changed. No edits means no commit.

## Data changes

**Rule: a missing value means today's words.** An empty string saved in one of
these fields means "show nothing". The names of controls (skip link, menu button,
theme switch, banner close, coin) fall back to today's words instead, and an
empty heading keeps its name for screen readers. On/off is stored as `hidden: true` and left
out when shown. `admin/forms-model.js` must learn both, because today it drops
empty strings and writes `false` for every missing yes/no, which would rewrite
files nobody edited. The existing `enabled` flags stay as they are.

| Data | New fields |
|---|---|
| `profile.nowBuilding` | `leadIn`, `linkLabel`, `icon`, `linkHidden` |
| `settings.topBar` | `hidden`, `name`, `logo` (image) |
| `settings.sections.<id>` | `heading` |
| `settings.sectionOrder` | list of section ids; unknown ids ignored, missing ones added in today's order |
| `settings.nav[]` | `hidden` |
| `settings.labels` | the other fixed words, one key each |
| `profile.links[]` | `label` (Contact's left column), `text` (Contact's right column; missing means the address without `https://`), `heroText` (missing means `label`), `url`, `icon`, `hidden` |
| `profile.portrait` | `hidden` |
| `profile.photoBack` | image on the back of the coin, `hidden` |
| `settings.cv` | `icon`, `hidden`, `updatedHidden` |
| project `links.items[]` | `label`, `url`, `icon`, `hidden`, `workOnly` |
| role, education and milestone `linkItems[]` | `label`, `url`, `icon`, `hidden` |
| role, project and milestone "Read more" | `readMore.{label,icon,hidden}` |
| education | `shortName`, as companies already have |
| `settings.meta` | `descriptionOwn` |
| project `links.apps[].links[]` | `label`, `url`, `icon` |
| records, metrics, skill groups | `hidden` |

**Links.** Until a list is edited, it is worked out from today's fields. The first
edit writes the whole list as one undo step, and the list is used from then on.
The old fields are kept in the file and shown in All fields as "Replaced by
Links", so nothing is lost.

- *Email* starts with `heroText` set to the address, because the hero shows the
  address and Contact shows "Email". LinkedIn and GitHub need no `heroText`.
- *A project has one list for both places.* Its timeline entry shows only
  Website, App Store and GitHub today, so extra links and app pills start as
  `workOnly`. The panel shows this as "Also show on the timeline".
- *Roles and education* have no links of their own today, so their list starts
  empty. A milestone's starts with its one link, unless "Read more" replaces it.
- *"Read more"* stays separate from the list: its target is a project on this
  page, chosen from a menu, not an address.

**Page title, description and share preview.** These are also written into
`index.html`, where search engines read them, and tests require the two to match.
Publish therefore updates those tags, and the preloaded portrait, in the same
commit, but only when their values changed. If a tag is not found exactly once,
Publish stops. The description keeps following the role and tagline, as it does
now. Writing your own in All fields sets `descriptionOwn`, and the test that ties
them together then steps aside. Over 165 characters shows a warning.

**Icon value.** Missing is Automatic, `none` is no icon, a known name is a
built-in icon, and a path under `assets/icons/` is an upload.

**Sections.** The header stays first. The rest are moved in the page itself, so
reading order, Tab order and print follow. Moving a section offers "Match the
menu to this order" and does not do it unasked.

**Empty heading.** The section keeps its name for screen readers.

**Top bar hidden.** The skip link stays. The theme switch moves to the footer, so
a visitor who once chose dark is not stuck with it. Closing the banner by
keyboard moves focus to the main content instead of the logo.

**Replacing a file.** A picture gets a new file name, so nobody sees an old copy
from a cache. The CV keeps its name, so its address stays the same. Replacing it
is listed under Files in Publish and taken back there or with Discard, not Undo.

**A file on its way.** If the list changes before the file is ready, the file is
not added and a message says so.

**Data that could not be read.** Its file can be neither edited nor published
until the page is loaded again.

**Dates that place an entry** cannot be emptied. Hide or delete the entry instead.

**Dates as shown** follow the start and end, in the same step of undo, until he
writes them himself. No flag is stored: the text is automatic when it reads
exactly as its dates would be written ("Apr 2026 — present", or years alone).
The panel says which it is, and "Follow the dates" goes back to automatic. A
project has no end date, so only the start of its text follows.

## Safety

- One `safeUrl` in the renderer allows `https:`, `http:`, `mailto:`, `tel:`,
  `#…` and paths on this site, after removing hidden characters. Anything else
  draws as text without a link. The editor refuses it with a message.
- All text is escaped. The raw `html` block is used nowhere in the data; it will
  draw as plain text and leave the Add menu.
- Uploads: the photo types accepted today, HEIC included; icons may be PNG, JPEG,
  WebP or SVG. 12 MB for photos and 200 KB for icons. SVG is
  only ever an `<img>` file. `vercel.json` adds a no-script policy to SVG files
  under `/assets/`, which closes the case of opening one directly.
- The name and Arabic text use fonts cut down to today's letters. A new letter
  shows a warning that it will fall back to another font.

## Tests

`npm test`, with new tests for: banner fields; chosen icons; links lists;
headings and section order; hidden bar; unsafe addresses; undo and redo; draft
save, recovery and conflict; one-commit publish with a fake client; no edits
means no commit; `index.html` tags updated with the title, tagline and
portrait; and unmarked output identical to today's for the real data.

In a browser, with the fake client: the App Store example at both widths and
themes, then hide the banner and undo; keyboard only; a phone-size run. Public
page screenshots before and after at 375 and 1280 px in both themes must match.

The budget limits do not change. The public side grew more than the 2 KB
first expected: public CSS and JS are 61.1 KB gzipped and 168.0 KB raw, up from
52.6 and 142.7.

`CLAUDE.md` ("Content vs. interface"), `DESIGN.md` and `README.md` now say
that headings and labels are editable, with today's words as defaults in code.

## Left to the builder

File split inside `admin/`, exact names of label keys, panel spacing, wording of
messages, and how the frame's marks are stored.

## Every visible element

✓ editable today, ✗ not editable today, – does not apply. "Shown" is on/off.
After this work every ✗ becomes editable unless the last column says otherwise.

| Element | Text | Link | Icon | Order | Shown | After, or why not |
|---|---|---|---|---|---|---|
| **Skip link** (on Tab) | ✗ | – | – | – | – | Text in All fields. Cannot be hidden: keyboard users need it |
| **Top bar** as a whole | – | – | – | – | ✗ | On/off. Stays at the top |
| Logo | – | ✗ | ✗ | – | ✗ | Image. Its link stays "top of page" |
| Name in the bar | ✗ | ✗ | – | – | ✗ | Shared, or its own |
| Menu items | ✓ | ✓ | – | ✓ | ✗ | All. An item for a hidden section stays hidden |
| Phone menu button, theme switch | ✗ | – | ✗ | – | ✗ | Spoken text in All fields. Icons are controls and stay |
| **Banner** as a whole | – | – | – | – | ✓ | Same. Stays under the bar |
| Lead-in "Now building:" | ✗ | – | – | – | ✗ | All |
| Title, long and short text | ✓ | – | – | – | ✗ | All. Short text is edited at phone width |
| "See it on GitHub" | ✗ | ✓ | ✗ | – | ✗ | All |
| Close button | ✗ | – | ✗ | – | ✗ | Spoken text only. Visitors must be able to close it |
| **Photo** (front) | – | – | – | – | ✗ | Replace, alt text, hide |
| Drawing (back), "Drag to spin" | ✗ | – | – | – | ✗ | Image and text |
| **Name, Arabic name, role, tagline, status** | ✓ | – | – | – | ✓ | Same, in place. The name cannot be empty: it is the page's main heading |
| Download CV | ✗ | ✓ | ✗ | – | ✗ | Label, file, icon, hide |
| "Updated" + date | ✗ | – | – | – | ✗ | Word editable, line can be hidden. The date comes from the file's history |
| Organisation pills | ✓ | – | ✓ | ✗ | ✓ | In place: the pill's short name, logo and hide. Dates and order follow the timeline |
| Field and tool pills | ✓ | – | – | ✓ | ✓ | Same. Delete rather than hide |
| Hero links | ✓ | ✓ | ✗ | ✗ | ✗ | All, shared with Contact |
| **Section headings** | ✗ | – | – | ✗ | ✓ | Text, order, on/off for all six |
| About paragraphs | ✓ | – | – | ✓ | ✓ | Same, in place |
| **Timeline** year, month, "N to N" | ✗ | – | – | ✗ | ✗ | Worked out from the entry's dates |
| Kind ("Experience"…) | ✗ | – | – | – | – | Wording changes for all entries of that kind |
| Title, organisation, dates, note, bullets | ✓ | – | – | ✓ | ✓ | Same, in place. Dates use date fields |
| Organisation logo | – | – | ✓ | – | ✓ | Same |
| Whole entry | – | – | – | ✗ | ✗ | Add, delete, hide. Order follows dates |
| "Read more: …" | ✗ | ✓ | ✗ | – | ✓ | All |
| Entry links | ✗ | ✓ | ✗ | ✗ | ✓ | All |
| Photos and captions, everywhere | ✓ | – | – | ✓ | ✓ | Same |
| **Numbers** | ✓ | – | – | ✓ | ✗ | Adds hide |
| **Project** title, organisation, date, tags | ✓ | – | – | ✓ | ✓ | Same, in place |
| Whole project | – | – | – | ✓ | ✗ | Adds hide |
| Website, App Store, GitHub links | ✗ | ✓ | ✗ | ✗ | ✓ | All |
| Extra links | ✓ | ✓ | ✗ | ✓ | ✓ | Adds icon |
| App pills | ✓ | ✓ | ✗ | ✓ | ✓ | Adds icon and free links |
| Content blocks | ✓ | ✓ | ✗ | ✓ | ✓ | In place, fixed words included. Block links gain an icon |
| **Skills** groups and items, bold | ✓ | – | – | ✓ | ✗ | Adds hide for a group |
| "Bold marks the ones used most." | ✗ | – | – | – | ✗ | Text, hide |
| **Contact** location | ✓ | – | – | – | ✓ | Same |
| Contact rows | ✗ | ✓ | – | ✗ | ✗ | Label, wording, address, order, hide. Shared with the hero |
| **Scroll menu** (right edge) | ✓ | ✓ | – | ✓ | ✗ | Follows the menu items, so it is edited there |
| **Footer** © and year | ✗ | – | – | – | – | Year is automatic and © goes with it |
| Footer name | ✓ | – | – | – | – | Shared with the hero |
| Bullets, rules, commas between skills | – | – | – | – | – | Style, not content |

Sources: [Sanity overlays](https://www.sanity.io/docs/visual-editing/visual-editing-overlays),
[Storyblok visual editor](https://www.storyblok.com/docs/concepts/visual-editor),
[NN/g bottom sheets](https://www.nngroup.com/articles/bottom-sheet/),
[WCAG 2.5.7](https://www.w3.org/WAI/WCAG22/Understanding/dragging-movements.html).
