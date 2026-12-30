# Visual Editor Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task by task. Steps use checkbox (`- [ ]`) syntax.

**Goal:** `/admin/` opens the real portfolio page and everything on it can be edited in place, with nothing live until one Publish commit.

**Architecture:** The site's `renderAll` gains an optional `mark` that stamps elements with data addresses inside the existing admin iframe. The admin keeps one working copy of the data files in a store (undo, redo, change list), saves it to IndexedDB, and publishes it as one commit. Controls live outside the frame.

**Tech Stack:** Static HTML/CSS, vanilla ES modules, `node --test`, Playwright from the scratchpad for browser checks. No build step, no new dependency.

**Spec:** `docs/superpowers/specs/2026-12-30-visual-editor-design.md` (read it with this plan; its data table and element table are requirements).

## Global Constraints

- With no new values set, the public HTML is byte-identical to today's for the real data.
- No new public file: `css/` stays at 5 files and `js/` at 9 (`test/budget.test.js`). Budget numbers do not change. Editor code only under `admin/`.
- Missing value = today's words. Saved empty string = show nothing. On/off = `hidden: true`, left out when shown. Existing `enabled` flags stay.
- Every new data field is declared in `admin/schema.js`, or the next save deletes it.
- All text escaped; every address through `safeUrl`; an uploaded SVG is only ever an `<img src>`.
- `admin.css` uses only site tokens and `--admin-*` names. Admin scripts and styles use root-absolute paths.
- WCAG AA, both themes, reduced motion, `html.using-keyboard`, skip link, clean print. No `border-left` stripes, card grids or gradient text.
- No real write to GitHub in any test. `api.github.com` is blocked or faked in the browser.
- Commit messages carry no attribution lines. Commit only your own paths (`git commit -- <paths>`): two tasks run in this worktree at once. Never `git stash`.

## Review Focus

1. **Typing newlines, right-to-left text, emoji or HTML into a heading.** Newlines become spaces, the rest is stored as typed and drawn escaped. (Task 4)
2. **IndexedDB missing or full (private window).** Editing and Publish still work; the bar says "Not saved on this device". (Task 3)
3. **Two admin tabs open.** The second tab never silently replaces the first tab's draft; it is told and offered the newer one. (Task 3)
4. **Sign-in expired when Publish is pressed (401).** Nothing is lost, the message says to sign in again, the draft returns afterwards. (Task 3)
5. **Undo or Publish while text is still being typed.** The typed text is committed as a step first, so neither loses it. (Task 4)

## Addresses

One string form everywhere: `<collection>.<path in the data file>`, for example `profile.nowBuilding.linkLabel`, `experience.items[0].roles[1].bullets[2]`, `settings.sections.work.heading`, `skills.categories[0].items[3]`. A record, a list and a block have addresses too (`projects.items[2]`, `projects.items[2].links.items`). An address may point at a value that is not in the file yet.

## Fixed names shared by tasks 1 and 2

`settings.labels` keys and their defaults, exported by `js/render.js` as `DEFAULT_LABELS`:

| Key | Default |
|---|---|
| `skipLink` | Skip to main content |
| `menuButton` | Menu |
| `themeSwitch` | Dark mode |
| `bannerClose` | Close this banner |
| `coinHint` | Drag to spin |
| `coinFlip` | Show the drawing of the portrait |
| `downloadCv` | Download CV |
| `cvUpdated` | Updated |
| `skillsLegend` | Bold marks the ones used most. |
| `readMore` | Read more |
| `kindRole`, `kindEducation`, `kindProject`, `kindCertification`, `kindAward`, `kindVolunteering` | as `KIND_LABELS` |
| `thesis`, `method` | Thesis, Method |

`skipLink`, `menuButton`, `themeSwitch`, `bannerClose`, `coinFlip` are never empty: an empty value falls back to the default.

Default headings, exported as `DEFAULT_HEADINGS`: about "About", path "The path so far", numbers "By the numbers", work "Selected work", skills "Skills", contact "Contact". `SECTION_IDS` is that order.

Small additions beyond the spec's data table, needed by its element table: `settings.cv.{icon,hidden,updatedHidden}`, `profile.portrait.hidden`, `profile.photoBack.hidden`, `icon` on block links.

Icon names (`ICON_NAMES`, exported by `js/render.js`): the existing `ICONS` keys. `android` is labelled "Google Play" and `apple` "App Store" in the picker.

---

### Task 1: Data model in the admin

**Files:** Modify `admin/schema.js`, `admin/forms-model.js`, `admin/validate.js`, `admin/fields.js` (only what new field types need). Test `test/admin-forms-model.test.js`, `test/admin-schema.test.js`, `test/admin-roundtrip.test.js`, `test/admin-validate.test.js`.

**Produces:**
- Field flags in the schema: `keepEmpty: true` (an empty string is saved), `omitFalse: true` (a false is left out), type `icon`, and `replacedBy: 'links'` on old link fields.
- `checkUrl(value) → {ok, message}` in `admin/validate.js`, agreeing with the renderer's `safeUrl`.

- [ ] Failing tests: `leadIn: ''` survives a round trip and a missing `leadIn` stays missing; a missing `hidden` stays missing, `hidden: true` survives, `hidden: false` is dropped; a boolean missing from a file is not written (`enabled` present stays as it was); each new field in the spec's table and in "Fixed names" survives a round trip; every real data file round-trips deep-equal; `checkUrl` rejects `javascript:alert(1)`, `java\tscript:alert(1)`, ` JaVaScRiPt:x`, `data:text/html,x`, `vbscript:x`, `//evil.com` and accepts `https://x.y`, `mailto:a@b.c`, `tel:+971`, `#work`, `assets/x.pdf`; an empty name is an error; a description over 165 characters is a warning (`{path, message, level: 'warning'}`), not an error.
- [ ] Implement, extend the schema test's `OPTIONAL` set, run `node --test test/admin-*.test.js`, commit.

### Task 2: The page draws the new data

**Files:** Modify `js/render.js`, `js/blocks.js`, `js/timeline.js`, `js/data.js`, `js/main.js`, `js/banner.js`, `js/theme.js`, `index.html`, `css/*.css` where needed, `vercel.json`. Create `test/render-unchanged.test.js`, `test/fixtures/render-baseline.html`, `test/render-editable.test.js`, `test/safe-url.test.js`.

**Produces:**
- `renderAll(doc, data, timeline, { mark } = {})`. `mark(address) → string`, an attribute string beginning with a space; for elements already in `index.html`, `mark.el(element, address)`. Held in a module variable for the length of the call and cleared in `finally`. `renderBlocks` gets it as an option.
- `safeUrl(value) → string | null`, `ICON_NAMES`, `iconMarkup(name | path) → string`, `automaticIcon(url, kind) → name`, `DEFAULT_LABELS`, `DEFAULT_HEADINGS`, `SECTION_IDS`.
- Lists as they stand before anyone edits them, returning new plain arrays in the new data shape: `profileLinks(profile)`, `projectLinks(project)`, `appLinks(app)`, `entryLinks(record, kind)`. Each returns the saved list when there is one. The editor uses these for the first edit.
- `sectionOrder(settings) → ids`. Timeline entries carry `address` (their record).

- [ ] First, before any change: capture today's full output for the real data into the fixture (every host `renderAll` writes, in order). The test compares unmarked output to it. It must pass before and after.
- [ ] Failing tests: banner lead-in, link label and icon, each missing, set and empty; icon Automatic, `none`, named, uploaded path as `<img>` with empty alt, unknown name falls back to Automatic; top bar hidden, own name, own logo; skip link kept and theme switch in the footer when hidden; hidden menu item; headings set and empty (accessible name kept); section order including unknown and missing ids, applied to the DOM; the scroll menu follows the menu; link lists for hero and Contact including `text`, `heroText`, `hidden` and order; project list with `workOnly`; entry `linkItems`; `readMore` label, icon and hidden; `shortName` for education; `hidden` on every record kind, metrics and skill groups; unsafe addresses in every link position draw text and no `<a>`; `html` block draws escaped text; un-hiding after hiding works on a second render; `mark` stamps the addresses listed under Addresses, and every address resolves in the data or is a declared new field.
- [ ] A hidden record drops out of the timeline, Work and the hero pills alike. "Read more" to a hidden project draws nothing.
- [ ] `showCvUpdated` keeps its date across a re-render. The banner's keyboard close focuses `#main` when the bar is hidden. `vercel.json` gives `/assets/(.*)` the header `Content-Security-Policy: script-src 'none'; object-src 'none'`, without breaking the PDF or images.
- [ ] `npm test` green, budget included. Commit.

### Task 3: Store, draft and publish

**Files:** Create `admin/store.js`, `admin/changes.js`, `admin/draft.js`, `admin/index-tags.js`, `admin/publish.js`. Modify `admin/github.js`, `admin/photos.js`, `admin/media.js`. Tests `test/admin-store.test.js`, `test/admin-changes.test.js`, `test/admin-draft.test.js`, `test/admin-publish.test.js`, `test/admin-index-tags.test.js`.

**Produces:**
- `createStore(files, { limit = 100, now })` where `files` is `{profile: {...}, ...}`: `{ get(address), set(address, value, {step}), insert(listAddress, index, value), remove(address), move(listAddress, from, to), replace(collection, data, {step}), batch(label, fn), undo(), redo(), canUndo, canRedo, data, base, subscribe(fn), changes(), revert(change), rebase(files) }`. The same `step` key in a row is one undo step until `endStep()`. `set` creates missing parents. `undo()` returns the address to select.
- `diffChanges(base, data) → [{ id, address, section, label, kind: 'edited'|'added'|'deleted'|'moved'|'hidden'|'shown', before, after }]`; `sentence(change) → string`. Records are matched by `id`, not position. Labels come from the schema.
- `openDrafts({indexedDB, key}) → { load(), save(draft), clear() }`; draft = `{ savedAt, rev, data, shas, uploads }`. `save` rejects with `.stale` when the stored `rev` is newer than the one loaded. `createHeldClient(client, uploads)` has `getFile` and `putBinary` with today's signatures and writes nothing to GitHub.
- `updateIndexHtml(html, {before, after}) → html`: title, description ×3, og/twitter title, portrait preload (`href`, `imagesrcset`, `imagesizes` equal to the renderer's `<img>`). Throws `.tag` when a changed tag is not found exactly once.
- `client.commitFiles({ message, files: [{path, text | base64, sha}] }) → { commit, shas }` through the Git Data API: read `heads/main`, compare each file's current blob with `sha`, make blobs, one tree on the base tree, one commit, then move the ref with `force: false`. A changed file rejects with `.conflict` and `.paths`. A moved ref with none of our files changed retries, three times at most.
- `planPublish({store, uploads, shas, indexHtml}) → { files, message, problems, warnings }` and `publish(plan, client)`.

- [ ] Failing tests: undo and redo for set, insert, remove, move, replace and batch; the 101st step drops the first; a new edit clears redo; typing is one step; revert of one change leaves the others; a draft survives reopening with uploads; stale and unavailable storage; unchanged data gives zero files and `commitFiles` is never called; one edit gives one file; a link edit plus an upload plus a changed title is one commit of three files; conflict names the file; a 401 keeps the draft; an unused held upload is not published; `updateIndexHtml` on the real `index.html` with no change returns it identical, and with a changed title still satisfies `test/index-html.test.js`'s rules.
- [ ] Serialise with `serializeJson`. A file is included only when its data is not deep-equal to its base. Update `test/index-html.test.js` to step aside when `meta.descriptionOwn` is true. Commit.

### Task 4: The editor

**Files:** Create `admin/editor.js` (joins the parts), `admin/describe.js`, `admin/overlay.js`, `admin/panel.js`, `admin/inline-text.js`, `admin/icon-picker.js`, `admin/publish-dialog.js`, `admin/toolbar.js`. Modify `admin/app.js`, `admin/preview.js`, `admin/index.html`, `admin/admin.css`, `admin/forms.js` as needed. Tests `test/admin-describe.test.js`, `test/admin-editor.test.js`.

**Consumes:** everything above.

**Produces:** `describe(address, data) → { name, kind: 'text'|'link'|'image'|'icon'|'list'|'record'|'section'|'derived'|'toggle', parents: [address], fields, canHide, canMove, moveBlockedBecause, sharedWith: [string], goTo }`, pure and tested in Node.

- [ ] Failing tests for `describe`: every stamped address on the real page has a name and a kind; the name says "Also shown in: top bar, footer"; a timeline entry cannot move across dates and says "Sorted by date. Change the date to move it."; derived text points to its source; no element in the spec's table marked editable lacks a control.
- [ ] Failing tests for the first edit of a derived link list: it writes the whole list as one step, and one undo removes it.
- [ ] Build what the spec's "The editor" section says, matching the five mockups in `docs/superpowers/specs/2026-12-30-visual-editor-mockups/`. The page opens in Edit mode after sign-in. All fields shows today's forms on the same store.
- [ ] Links inside the frame never navigate it in Edit mode; in View mode outside links open a new tab. The frame's theme switch does not write the public `theme` key.
- [ ] Review Focus 1 and 5 each have a test. `npm test` green. Commit.

### Task 5: Browser checks

**Files:** Create `test/browser/visual-editor.mjs` (run by hand with Playwright, not by `npm test`) with a fake GitHub that records calls.

- [ ] The App Store example at 375 and 1280 px, light and dark: change label, address and icon, open Publish, see the change in words, publish to the fake, one commit with only `data/profile.json`. Then hide the banner, undo, and see it again.
- [ ] Reload keeps the draft. Discard clears it. A conflict asks. Publish with no edits is disabled and sends nothing.
- [ ] Keyboard only: Tab, Enter, F6, Escape, Cmd+Z. Touch size at 375 px. Reduced motion.
- [ ] Public page before and after at 375 and 1280 px in both themes: zero differing pixels. Print PDF page count unchanged.

### Task 6: Docs and review

- [ ] `CLAUDE.md` "Content vs. interface", `DESIGN.md`, `README.md`: headings and labels are editable, today's words are the defaults in code; describe the editor, drafts and one-commit publish; mark the spec built.
- [ ] `/code-review high`, a security review of `safeUrl`, uploads and publish, and an independent final review. Fix real findings, rerun `npm test` and the browser checks.
- [ ] Push `feature/visual-editor` and open one pull request. Do not merge.
