/** Drives the page editor in a real browser, against a GitHub that is not there.
 *
 *    node test/browser/visual-editor.mjs            every scenario
 *    node test/browser/visual-editor.mjs publish    those whose name has "publish"
 *
 *  It needs Playwright and a Chromium, neither of which this project depends on:
 *    PLAYWRIGHT_FROM  a node_modules folder that has playwright
 *    CHROMIUM         the browser's executable, if Playwright has none of its own
 *    SHOTS            a folder for screenshots; none are taken without it
 *  `npm test` never runs this. */
import assert from 'node:assert/strict';
import { createReadStream, existsSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { installFakeGitHub } from './fake-github.mjs';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.woff2': 'font/woff2', '.pdf': 'application/pdf' };
const SHOTS = process.env.SHOTS;

function serve() {
  const server = createServer((request, response) => {
    let path = join(ROOT, normalize(decodeURIComponent(new URL(request.url, 'http://x').pathname)));
    if (existsSync(path) && statSync(path).isDirectory()) path = join(path, 'index.html');
    if (!existsSync(path)) { response.writeHead(404).end(); return; }
    response.writeHead(200, { 'content-type': TYPES[extname(path)] ?? 'application/octet-stream', 'cache-control': 'no-store' });
    createReadStream(path).pipe(response);
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}

const PHONE = { viewport: { width: 375, height: 760 }, hasTouch: true, isMobile: true };
const DESK = { viewport: { width: 1280, height: 860 } };

/** One editor, signed in, in its own browser profile. */
async function openEditor(browser, origin, { files, before, ...options } = {}) {
  const context = await browser.newContext({ ...DESK, colorScheme: 'light', reducedMotion: 'reduce', ...options });
  await context.route((url) => url.origin !== origin && url.protocol.startsWith('http'), (route) => route.abort());
  const github = await installFakeGitHub(context, files);
  await context.addInitScript(() => sessionStorage.setItem('gh_token', 'fake'));
  await before?.(context);
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.stack ?? error.message));
  page.on('console', (message) => { if (message.type() === 'error' && !/Failed to load resource/.test(message.text())) errors.push(message.text()); });
  await page.goto(`${origin}/admin/`);
  const site = page.frameLocator('#preview');
  await site.locator('[data-edit]').first().waitFor({ state: 'attached' });
  const editor = {
    context, github, page, site, errors,
    part: (address) => site.locator(`[data-edit="${address}"]`).first(),
    panel: page.locator('.panel'),
    bar: page.locator('#topbar'),
    frame: () => page.frames().find((frame) => frame !== page.mainFrame()),
    data: (name) => JSON.parse(github.text(`data/${name}.json`)),
    settle: () => page.waitForTimeout(350),
    /** Presses a part, with the panel of the last one out of the way. */
    async press(address, options) {
      const close = editor.panel.getByRole('button', { name: 'Close', exact: true });
      if (await close.isVisible()) await close.click();
      // Clear of the bar that stays at the top of the page.
      await editor.part(address).evaluate((node) => (node.closest('[data-now-building]') ? scrollTo({ top: 0, behavior: 'instant' }) : node.scrollIntoView({ block: 'center', behavior: 'instant' })));
      // The banner comes down again when the page is back at the top.
      if (address.startsWith('profile.nowBuilding')) await editor.settle();
      await editor.part(address).click(options);
    },
    async publish() {
      await editor.bar.getByRole('button', { name: /^Publish/ }).click();
      await page.locator('dialog').getByRole('button', { name: 'Publish', exact: true }).click();
      await page.locator('dialog').getByRole('button', { name: 'Done' }).click();
    },
    async shot(name) { if (SHOTS) { mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: join(SHOTS, `${name}.png`) }); } },
  };
  return editor;
}

const scenarios = {};
export { DESK, PHONE, openEditor, scenarios, serve };

scenarios['banner link, publish, hide, undo'] = async (open) => {
  const e = await open();
  await e.part('profile.nowBuilding.linkLabel').click();
  await e.panel.getByRole('heading', { name: 'Banner link' }).waitFor();
  await e.shot('01-selected');
  await e.page.keyboard.press('ControlOrMeta+a');
  await e.page.keyboard.type('Get it on the App Store');
  await e.settle();
  await e.shot('02-typed');
  await e.page.keyboard.press('Enter');
  const address = e.panel.getByLabel(/address/i);
  await address.fill('https://apps.apple.com/ae/app/mote/id123456789');
  await address.press('Tab');
  await e.panel.getByRole('radio', { name: 'App Store' }).check();
  await e.settle();
  await e.shot('03-icon');
  await e.bar.getByRole('button', { name: /^Publish 3/ }).click();
  await e.shot('04-dialog');
  await e.page.locator('dialog').getByRole('button', { name: 'Publish', exact: true }).click();
  await e.page.locator('dialog').getByRole('button', { name: 'Done' }).click();
  assert.equal(e.github.commits.length, 1);
  assert.deepEqual(e.github.commits[0].paths, ['data/profile.json']);
  const banner = e.data('profile').nowBuilding;
  assert.equal(banner.linkLabel, 'Get it on the App Store');
  assert.equal(banner.url, 'https://apps.apple.com/ae/app/mote/id123456789');
  assert.equal(banner.icon, 'apple');
  assert.ok(await e.bar.getByRole('button', { name: /^Publish/ }).isDisabled(), 'nothing left to publish');
  await e.settle();

  // Hide the whole banner, then take it back.
  await e.part('profile.nowBuilding.title').click();
  await e.panel.getByRole('button', { name: /Banner$/ }).first().click();
  await e.panel.getByRole('button', { name: /^Hide/ }).click();
  await e.settle();
  assert.ok(await e.site.locator('[data-now-building]').isHidden());
  await e.shot('05-hidden');
  await e.page.locator('.toast').getByRole('button', { name: 'Undo' }).click();
  await e.settle();
  assert.ok(await e.site.locator('[data-now-building]').isVisible());
  return e;
};

/** The same example at both widths in both themes: the frame, the panel and the page under it all change with them. */
for (const [width, device] of [['phone', PHONE], ['desktop', DESK]]) {
  for (const theme of ['light', 'dark']) {
    scenarios[`App Store example, ${width}, ${theme}`] = async (open) => {
      const e = await open({ ...device, colorScheme: theme });
      const link = e.part('profile.nowBuilding.linkLabel');
      const go = (target) => (width === 'phone' ? target.tap() : target.click());
      assert.equal(await e.frame().evaluate(() => document.documentElement.dataset.theme), theme);
      await go(link);
      await e.settle();
      // On a phone the first tap selects and the second one types.
      if (width === 'phone') { await go(link); await e.settle(); }
      await e.page.keyboard.press('ControlOrMeta+a');
      await e.page.keyboard.type('Get it on the App Store');
      await e.page.keyboard.press('Enter');
      const address = e.panel.getByLabel(/address/i);
      await address.fill('https://apps.apple.com/ae/app/mote/id123456789');
      await address.press('Tab');
      await e.panel.getByRole('radio', { name: 'App Store' }).check();
      await e.settle();
      await e.shot(`example-${width}-${theme}-link`);
      assert.equal((await link.textContent()).trim(), 'Get it on the App Store');
      await go(e.bar.getByRole('button', { name: /^Publish/ }));
      const dialog = e.page.locator('dialog');
      await dialog.getByText('Get it on the App Store').first().waitFor();
      await e.shot(`example-${width}-${theme}-publish`);
      await go(dialog.getByRole('button', { name: 'Publish', exact: true }));
      await go(dialog.getByRole('button', { name: 'Done' }));
      assert.deepEqual(e.github.commits.map(({ paths }) => paths), [['data/profile.json']]);
      // A tap, not a mouse click: a click types at once, which puts the phone's sheet away.
      await go(e.part('profile.nowBuilding.title'));
      await e.settle();
      await go(e.panel.getByRole('button', { name: /Banner$/ }).first());
      await go(e.panel.getByRole('button', { name: /^Hide/ }));
      await e.settle();
      assert.ok(await e.site.locator('[data-now-building]').isHidden());
      await e.shot(`example-${width}-${theme}-hidden`);
      await go(e.page.locator('.toast').getByRole('button', { name: 'Undo' }));
      await e.settle();
      assert.ok(await e.site.locator('[data-now-building]').isVisible());
    };
  }
}

const count = async (e) => Number((await e.bar.getByRole('button', { name: /^Publish/ }).textContent()).replace(/\D/g, '') || 0);
scenarios['add, move and delete'] = async (open) => {
  const e = await open();
  const tries = [
    ['profile.name', 'Header'], ['settings.nav[0].label', 'Menu'], ['summary.content#0', null],
    ...['path', 'work', 'skills', 'numbers', 'contact'].map((id) => [`settings.sections.${id}.heading`, 0]),
    ['experience.items[0].roles[0].bullets[0]', null], ['experience.items[0].roles[0].title', 0], ['experience.items[0].company', 0],
    ['projects.items[0].title', 0], ['milestones.items[0].title', 0],
    ['skills.categories[0].name', null], ['education.items[0].degree', 0],
  ];
  const crumb = (which) => (which ? e.panel.getByRole('button', { name: which, exact: true }).first() : e.panel.locator('.panel-head nav button, .panel-crumbs button').last());
  const seen = [];
  for (const [address, parent] of tries) {
    await e.press(address);
    if (parent !== null) await crumb(parent).click().catch(async () => seen.push(`${address}: no parent ${parent} in ${await e.panel.locator('.panel-head').textContent()}`));
    const from = await e.panel.getAttribute('data-address') ?? await e.panel.locator('[data-address]').getAttribute('data-address');
    const labels = await e.panel.locator('.panel-adds button').allTextContents();
      for (const label of labels) {
      const before = await count(e);
      await e.panel.locator('.panel-adds').getByRole('button', { name: label, exact: true }).click({ timeout: 2000 }).catch(() => seen.push(`${address}: no ${label}`));
      await e.settle();
      const title = await e.panel.locator('h2').textContent({ timeout: 500 }).catch(() => 'closed');
      const at = await e.page.locator('[data-address]').getAttribute('data-address', { timeout: 500 }).catch(() => '');
      const drawn = await e.frame().evaluate((name) => [...document.querySelectorAll(`[data-edit="${name}"], [data-edit^="${name}."]`)].some((node) => node.getBoundingClientRect().width > 1), at);
      const after = await count(e);
      if (/photo|block/.test(label)) assert.equal(after, before, `${label} asks which one first`);
      else assert.ok(drawn && after === before + 1, `${from}: ${label} gave ${title} at ${at}, ${drawn ? '' : 'not '}drawn, ${after - before} changes`);
      if (after !== before) { await e.bar.getByRole('button', { name: 'Undo' }).click(); await e.settle(); }
      if (await count(e) !== before) seen.push(`${label}: undo left ${await count(e)}`);
      await e.press(address);
      if (parent !== null) await crumb(parent).click();
    }
  }
  assert.deepEqual(seen, []);
};

const undo = async (e) => { await e.bar.getByRole('button', { name: 'Undo' }).click(); await e.settle(); };
const crumb = (e) => e.panel.locator('.crumbs button').last();
const pick = async (e, press) => {
  const [chooser] = await Promise.all([e.page.waitForEvent('filechooser'), press()]);
  await chooser.setFiles(join(ROOT, 'assets/Khalifa_University_Logo.png'));
  await e.page.waitForTimeout(900);
};

scenarios['photos and blocks'] = async (open) => {
  const e = await open();
  await e.press('experience.items[0].roles[0].title');
  await crumb(e).click();
  await e.panel.getByRole('button', { name: 'Add block' }).click();
  await e.shot('10-block-kinds');
  await e.panel.locator('.panel-kinds').getByRole('button').nth(1).click();
  await e.settle();
  assert.match(await e.panel.getAttribute('data-address'), /^experience\.items\[0]\.roles\[0]\.blocks\[0]/);
  await e.shot('11-new-block');
  await undo(e);
  assert.equal(await count(e), 0);

  await e.press('experience.items[0].roles[0].title');
  await crumb(e).click();
  await pick(e, () => e.panel.getByRole('button', { name: 'Add photo' }).click());
  const added = await e.panel.getAttribute('data-address');
  assert.match(added, /images\[0]$/);
  await e.shot('12-new-photo');
  const src = await e.frame().evaluate((at) => document.querySelector(`[data-edit^="${at}"]`).closest('figure, a, div').querySelector('img').currentSrc, added);
  assert.match(src, /^blob:/, 'a photo that is not online yet shows from memory');

  await e.press('profile.portrait', { force: true });
  assert.equal(await e.panel.getAttribute('data-address'), 'profile.portrait', 'the turning coin gives way to the photograph');
  await e.shot('13-portrait');
  await pick(e, () => e.panel.getByRole('button', { name: /Replace|Choose|Upload/ }).first().click());
  await e.settle();
  assert.match(await e.part('profile.portrait').evaluate((node) => (node.matches('img') ? node : node.querySelector('img')).currentSrc), /^blob:/);
  assert.equal(await count(e), 2, 'a photo is one change');

  // The words for people who cannot see it are asked for before it can go online.
  await e.bar.getByRole('button', { name: /^Publish/ }).click();
  assert.ok(await e.page.locator('dialog').getByRole('button', { name: 'Publish', exact: true }).isDisabled());
  await e.shot('14-problem');
  await e.page.locator('dialog').getByRole('button', { name: 'Go to it' }).click();
  await e.settle();
  assert.equal(await e.panel.getAttribute('data-address'), added);
  await e.page.keyboard.type('A test pattern');
  await e.publish();
  assert.equal(e.data('experience').items[0].roles[0].images[0].alt, 'A test pattern', 'the field with the problem has the focus');
  assert.equal(e.github.commits.length, 1);
  assert.ok(e.github.commits[0].paths.filter((path) => path.startsWith('assets/')).length >= 2, e.github.commits[0].paths.join());
};

scenarios['order, hiding and the menu'] = async (open) => {
  const e = await open();
  const order = () => e.frame().evaluate(() => [...document.querySelectorAll('main section[id]')].filter((node) => node.getBoundingClientRect().height > 0).map((node) => node.id));
  const start = await order();
  await e.press('settings.sections.work.heading');
  await crumb(e).click();
  await e.shot('20-section');
  await e.panel.getByRole('button', { name: 'Move up' }).click();
  await e.settle();
  const moved = await order();
  assert.equal(moved.indexOf('work'), start.indexOf('work') - 1, `${start} then ${moved}`);
  while (await e.panel.getByRole('button', { name: 'Move up' }).isEnabled()) await e.panel.getByRole('button', { name: 'Move up' }).click();
  await e.settle();
  await e.panel.getByRole('button', { name: /Match the menu/ }).click();
  await e.settle();
  assert.equal(await e.frame().evaluate(() => document.querySelector('nav [data-edit^="settings.nav[0]"]').textContent.trim()), 'Work');
  await e.shot('22-matched');
  while (await count(e)) await undo(e);
  assert.deepEqual(await order(), start);
  assert.equal(await count(e), 0);

  const none = [];
  await e.bar.getByRole('button', { name: /^Hidden/ }).click();
  const hiddenAtFirst = await e.page.locator('#menu-hidden .menu-row').allTextContents();
  await e.page.keyboard.press('Escape');
  for (const [address, up] of [['settings.sections.work.heading', 1], ['settings.topBar.logo', 0], ['settings.labels.downloadCv', 0], ['settings.labels.cvUpdated', 0], ['profile.links[0].label', 0], ['settings.nav[0].label', 0], ['settings.labels.coinHint', 0], ['profile.photoBack', 0],
    ['profile.portrait', 0], ['experience.items[0].shortName', 0], ['experience.items[0].roles[0].title', 1], ['projects.items[0].title', 1],
    ['experience.items[0].roles[0].readMore', 0], ['metrics.items[0].value', 0], ['skills.categories[0].name', 0], ['settings.labels.skillsLegend', 0],
    ['profile.nowBuilding.leadIn', 0], ['profile.nowBuilding.icon', 0]]) {
    await e.press(address, { force: true }).catch((error) => { throw new Error(`${address}: ${error.message.split('\n')[0]}`); });
    if (up) await crumb(e).click();
    const target = await e.panel.getAttribute('data-address');
    const drawn = (at) => e.frame().evaluate((name) => [...document.querySelectorAll(`[data-edit="${name}"]`)].some((node) => node.getBoundingClientRect().width > 1), at);
    const hide = e.panel.getByRole('button', { name: /^Hide/ });
    if (!await hide.count()) { none.push(address); continue; }
    await hide.first().click();
    await e.settle();
    assert.equal(await count(e), 1, address);
    assert.equal(await drawn(address), false, `${address} is still drawn`);
    // Back again from the list of hidden parts.
    await e.bar.getByRole('button', { name: /^Hidden/ }).click();
    if (address === 'settings.topBar.logo') await e.shot('21-hidden-list');
    const rows = e.page.locator('#menu-hidden .menu-row');
    const names = await rows.allTextContents();
    const fresh = names.findIndex((name) => !hiddenAtFirst.includes(name));
    assert.ok(fresh >= 0, `${address} is not in the list of hidden parts`);
    await rows.nth(fresh).getByRole('button', { name: /^Show/ }).click();
    await e.settle();
    assert.equal(await drawn(address), true, `${address} did not come back`);
    assert.equal(await count(e), 0, `${address}: shown again is no change`);
    assert.equal(await e.panel.getAttribute('data-address'), target, 'and it is selected');
  }
  assert.deepEqual(none, [], 'no Hide in the panel');

  // Words with nothing behind them are deleted, and added again from the part above.
  for (const [address, beside] of [['profile.nameArabic', 'profile.name'], ['profile.role', 'profile.name'], ['profile.tagline', 'profile.name'], ['profile.status', 'profile'],
    ['profile.location', 'settings.sections.contact.heading'], ['profile.nowBuilding.title', 'profile.nowBuilding.leadIn'], ['profile.nowBuilding.text', 'profile.nowBuilding.leadIn']]) {
    await e.press(address);
    await e.panel.getByRole('button', { name: 'Delete', exact: true }).click();
    await e.settle();
    assert.equal(await e.part(address).count(), 0, `${address} is still drawn`);
    await e.press(beside);
    await crumb(e).click();
    const row = e.panel.locator(`[data-key="go|${address}"]`);
    if (address === 'profile.tagline') { await row.scrollIntoViewIfNeeded(); await e.shot('23-missing'); }
    await row.click();
    await e.page.keyboard.type('Words');
    await e.settle();
    assert.equal(await e.part(address).textContent(), 'Words', address);
    while (await count(e)) await undo(e);
  }
};

/** Presses every element that can be selected and says which one answered. */
async function pressAll(e) {
  const wrong = [];
  const names = {};
  e.page.on('framenavigated', (frame) => wrong.push(`went to ${frame.url()}`));
  const list = await e.frame().evaluate(() => [...document.querySelectorAll('[data-edit]')].map((node, i) => {
    node.dataset.testId = i;
    return node.dataset.edit;
  }));
  for (const [i, address] of list.entries()) {
    const box = await e.frame().evaluate(([nth, name]) => {
      const node = [...document.querySelectorAll('[data-edit]')][nth];
      if (!node || node.dataset.edit !== name) return { moved: true };
      if (node.closest('.work-links, .gallery') || node.getBoundingClientRect().width) node.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
      const rect = node.getBoundingClientRect();
      return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2, w: rect.width, h: rect.height };
    }, [i, address]);
    if (box.moved) { wrong.push(`${address}: the page changed under the test`); continue; }
    if (box.w < 2 || box.h < 2 || box.x < 0 || box.y < 0) continue; // the skip link waits off the page
    // Straight at the element: the panel of the last one may lie over it.
    const answer = await e.frame().evaluate(([x, y]) => {
      const node = document.elementFromPoint(x, y) ?? document.body;
      for (const type of ['pointerdown', 'pointerup', 'click']) {
        node.dispatchEvent(new (type === 'click' ? MouseEvent : PointerEvent)(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, pointerType: 'mouse', detail: 1 }));
      }
      return node.closest('[data-edit]')?.dataset.edit;
    }, [box.x, box.y]);
    if (names[address] && answer !== address) continue; // a second drawing of it, not in sight
    const title = await e.panel.locator('h2').textContent({ timeout: 500 }).catch(() => null);
    names[address] = title;
    if (!title) wrong.push(`${address}: nothing selected (pressed ${answer})`);
  }
  return { wrong, names };
}

scenarios['every element answers a press'] = async (open) => {
  for (const options of [DESK, PHONE]) {
    const e = await open(options);
    const { wrong, names } = await pressAll(e);
    if (process.env.LIST) console.log(Object.entries(names).map(([address, name]) => `${address} -> ${name}`).join('\n'));
    assert.deepEqual(wrong, []);
    assert.equal(await e.bar.getByRole('button', { name: /^Publish/ }).textContent(), 'Publish', 'pressing changed nothing');
  }
};

scenarios['on a phone'] = async (open) => {
  const e = await open(PHONE);
  const publicTheme = () => e.page.evaluate(() => localStorage.getItem('theme'));
  assert.equal(await e.frame().evaluate(() => innerWidth), 375, 'the page has the width of the phone');
  await e.part('profile.tagline').tap();
  await e.settle();
  assert.equal(await e.panel.getAttribute('data-address'), 'profile.tagline');
  await e.shot('30-phone-sheet');
  const sheet = await e.panel.boundingBox();
  assert.ok(sheet.height <= 380 && Math.abs(sheet.y + sheet.height - 760) < 2, JSON.stringify(sheet));
  const line = await e.part('profile.tagline').boundingBox();
  assert.ok(line.y + line.height <= sheet.y, 'the sheet does not cover what it changes');
  for (const button of await e.panel.getByRole('button').all()) {
    const box = await button.boundingBox();
    if (box) assert.ok(box.height >= 43.5, `${await button.textContent()} is ${box.height} high`);
  }
  // A second tap types in the page.
  await e.part('profile.tagline').tap();
  await e.settle();
  assert.ok(await e.part('profile.tagline').evaluate((node) => node.isContentEditable && node.ownerDocument.activeElement === node));
  await e.shot('31-phone-typing');
  await e.page.keyboard.press('ControlOrMeta+a');
  await e.page.keyboard.type('Typed on a phone');
  await e.bar.getByRole('button', { name: 'Undo' }).tap();
  await e.settle();
  assert.equal(await count(e), 0, 'the typed words are one step');
  await e.bar.getByRole('button', { name: 'More' }).tap();
  await e.shot('32-phone-more');
  await e.bar.getByRole('button', { name: 'Desktop' }).tap();
  await e.settle();
  assert.equal(await e.frame().evaluate(() => innerWidth), 1280, 'a computer\'s page, made smaller');
  await e.page.keyboard.press('Escape');
  await e.press('profile.name');
  await e.settle();
  await e.shot('33-phone-desktop');
  await near(e, 'profile.name');
  await e.bar.getByRole('button', { name: 'More' }).tap();
  await e.bar.getByRole('button', { name: 'Dark' }).tap();
  await e.settle();
  assert.equal(await e.frame().evaluate(() => document.documentElement.dataset.theme), 'dark');
  await e.shot('34-phone-dark');
  assert.equal(await publicTheme(), null, 'the public site keeps its own theme');
};

/** The outline is round the element, wherever the page is drawn. */
async function near(e, address) {
  const element = await e.part(address).boundingBox();
  const outline = await e.page.locator('.outline-selected, [data-outline="selected"]').first().boundingBox();
  for (const key of ['x', 'y']) assert.ok(Math.abs(element[key] - outline[key]) < 12, `${key}: ${element[key]} and ${outline[key]}`);
}

scenarios['View is the page'] = async (open) => {
  const e = await open();
  await e.press('profile.tagline');
  await e.bar.getByRole('button', { name: 'View', exact: true }).click();
  await e.settle();
  assert.ok(await e.panel.isHidden());
  assert.equal(await e.frame().evaluate(() => document.querySelectorAll('[data-edit]').length), 0, 'nothing is marked');
  const popup = e.context.waitForEvent('page');
  await e.site.locator('[data-now-building] a').click();
  assert.match((await popup).url(), /^https:\/\/github\.com|^about:blank|^chrome-error/);
  await (await popup).close();
  await e.site.locator('.nav-links a', { hasText: 'Skills' }).click();
  await e.page.waitForTimeout(900);
  assert.ok(await e.frame().evaluate(() => scrollY > 1000), 'a link in the page scrolls');
  const theme = () => e.frame().evaluate(() => document.documentElement.dataset.theme);
  const before = await theme();
  await e.site.locator('.theme-toggle').click();
  assert.notEqual(await theme(), before);
  assert.equal(await e.page.evaluate(() => localStorage.getItem('theme')), null);
  await e.shot('40-view');
  await e.site.locator('.now-close').click({ force: true }).catch(() => {});
  assert.equal(e.page.frames().length, 2);
  await e.bar.getByRole('button', { name: 'Edit', exact: true }).click();
  await e.settle();
  await e.press('profile.tagline');
  assert.equal(await count(e), 0);
};

scenarios['the keyboard alone'] = async (open) => {
  const e = await open();
  const { keyboard } = e.page;
  const where = () => e.page.evaluate(() => {
    const at = document.activeElement;
    return at.id === 'preview' ? 'page' : at.closest('.panel') ? 'panel' : at.closest('#topbar') ? 'bar' : at.tagName;
  });
  await e.bar.getByRole('button', { name: 'Edit', exact: true }).focus();
  const round = [];
  for (let i = 0; i < 3; i++) { await keyboard.press('F6'); round.push(await where()); }
  assert.deepEqual(round, ['page', 'bar', 'page']);
  const focused = () => e.frame().evaluate(() => document.activeElement.closest('[data-edit]')?.dataset.edit ?? document.activeElement.tagName);
  for (let i = 0; i < 40 && await focused() !== 'profile.nowBuilding.url'; i++) await keyboard.press('Tab');
  assert.equal(await focused(), 'profile.nowBuilding.url');
  await e.shot('50-tabbed');
  await keyboard.press('Enter');
  await e.settle();
  assert.equal(await e.panel.getAttribute('data-address'), 'profile.nowBuilding.url');
  assert.equal(await where(), 'panel');
  await keyboard.press('F6'); await keyboard.press('F6'); await keyboard.press('F6');
  assert.equal(await where(), 'panel', 'page, bar and back to the panel');
  await keyboard.press('F6'); await keyboard.press('F6');
  assert.equal(await where(), 'page');
  await keyboard.press('Escape');
  await e.settle();
  assert.equal(await e.panel.getAttribute('data-address'), 'profile.nowBuilding', 'Escape in the page goes one part up');
  await keyboard.press('Escape');
  await e.settle();
  assert.ok(await e.panel.isHidden(), 'and then selects nothing');
  assert.equal(await focused(), 'profile.nowBuilding.url');
  await keyboard.press('Enter');
  await e.settle();
  assert.equal(await where(), 'panel');
  await keyboard.press('Escape');
  await e.settle();
  assert.ok(await e.panel.isHidden());
  assert.equal(await where(), 'page', 'the focus is back in the page');
  await keyboard.press('ControlOrMeta+z');
  assert.equal(await count(e), 0);
};

/** A change that is quick to make and easy to see. */
async function retag(e, words) {
  await e.press('profile.tagline', { clickCount: 1 });
  await e.panel.getByLabel('Tagline').fill(words);
  await e.page.waitForTimeout(900); // The draft is kept half a second after.
}

scenarios['the draft and other tabs'] = async (open) => {
  const e = await open();
  await retag(e, 'Kept for later');
  await e.page.reload();
  await e.page.locator('.toast', { hasText: 'restored' }).waitFor();
  assert.equal(await count(e), 1);
  assert.equal(await e.part('profile.tagline').textContent(), 'Kept for later');
  await e.shot('60-restored');

  // The other tab opens with the same draft and changes it. This one then may not write over it unasked.
  const other = await e.context.newPage();
  await other.goto(e.page.url());
  await other.locator('.toast', { hasText: 'restored' }).waitFor();
  await other.getByRole('button', { name: 'All fields' }).click();
  await other.locator('#panel').getByLabel('Role line', { exact: true }).fill('From the other tab');
  await other.waitForTimeout(900);
  await retag(e, 'From this tab');
  const dialog = e.page.locator('dialog');
  await dialog.getByRole('heading', { name: 'Changed in another tab' }).waitFor();
  await e.shot('61-other-tab');
  await e.page.keyboard.press('Escape');
  await e.page.waitForTimeout(200);
  assert.ok(await dialog.isVisible(), 'only one of the two buttons answers it');
  await Promise.all([e.page.waitForEvent('load'), dialog.getByRole('button', { name: 'Use the newer changes' }).click()]);
  await e.page.locator('.toast', { hasText: 'restored' }).waitFor();
  assert.equal(await e.part('profile.tagline').textContent(), 'Kept for later');
  assert.equal(await e.part('profile.role').textContent(), 'From the other tab');
  await other.close();

  await e.page.locator('.toast').getByRole('button', { name: 'Discard' }).click();
  await e.settle();
  assert.equal(await count(e), 0);
  await e.bar.getByRole('button', { name: 'Undo' }).click();
  assert.equal(await count(e), 2, 'a discard can be undone');
};

scenarios['the site changed too'] = async (open) => {
  const e = await open();
  const site = (name, change) => { const data = e.data(name); change(data); e.github.push(`data/${name}.json`, `${JSON.stringify(data, null, 2)}\n`); };
  await retag(e, 'Mine');
  await e.press('settings.sections.skills.heading');
  await e.panel.getByLabel('Text', { exact: true }).fill('Tools');
  site('profile', (d) => { d.role = 'Changed elsewhere'; });
  site('settings', (d) => { d.nav[0].label = 'Changed elsewhere'; });
  site('milestones', (d) => { d.items[0].title = 'Changed elsewhere'; });
  await e.bar.getByRole('button', { name: /^Publish 2/ }).click();
  const dialog = e.page.locator('dialog');
  await dialog.getByRole('button', { name: 'Publish', exact: true }).click();
  await dialog.getByRole('heading', { name: 'The site changed too' }).waitFor();
  assert.equal(await dialog.getByRole('group').count(), 2, 'only what both sides changed is asked about');
  await e.shot('62-conflict');
  await e.page.keyboard.press('Escape');
  await e.page.keyboard.press('Escape');
  assert.ok(await dialog.isVisible(), 'it has to be answered');
  await dialog.getByRole('group').nth(0).getByLabel('Keep mine').check();
  assert.ok(await dialog.getByRole('button', { name: 'Continue' }).isDisabled());
  await dialog.getByRole('group').nth(1).getByLabel('Take the live one').check();
  await dialog.getByRole('button', { name: 'Continue' }).click();
  await dialog.getByRole('button', { name: 'Publish', exact: true }).click();
  await dialog.getByRole('button', { name: 'Done' }).click();
  assert.equal(e.github.commits.length, 1);
  assert.deepEqual([e.data('profile').tagline, e.data('settings').nav[0].label, e.data('milestones').items[0].title], ['Mine', 'Changed elsewhere', 'Changed elsewhere']);
  await e.settle();
  assert.equal(await count(e), 0);
  assert.match(await e.site.locator('body').textContent(), /Changed elsewhere/);
};

scenarios['signed out'] = async (open) => {
  const e = await open();
  await retag(e, 'Still here');
  e.github.signedOut = true;
  const dialog = e.page.locator('dialog');
  await e.bar.getByRole('button', { name: /^Publish 1/ }).click();
  await dialog.getByRole('button', { name: 'Publish', exact: true }).click();
  await dialog.getByRole('heading', { name: 'Sign in again' }).waitFor();
  await e.shot('63-signed-out');
  // The window GitHub would open, played by a page on this server that answers at once.
  await e.context.route('**/auth', (route) => { e.github.signedOut = false;
    return route.fulfill({ contentType: 'text/html', body: '<script>opener.postMessage({ type: "oauth:success", provider: "github", token: "fake" }, location.origin); close()</script>' }); });
  await dialog.getByRole('button', { name: 'Sign in' }).click();
  await dialog.getByRole('button', { name: 'Publish', exact: true }).click();
  await dialog.getByRole('button', { name: 'Done' }).click();
  assert.equal(e.data('profile').tagline, 'Still here');

  await e.settle();
  await retag(e, 'Kept while away');
  e.github.signedOut = true;
  await e.page.reload();
  await e.page.getByText('Your sign-in has ended. Sign in again. Your changes are kept.').waitFor();
  await e.shot('64-login');
  e.github.signedOut = false;
  await e.page.reload();
  await e.page.locator('.toast', { hasText: 'restored' }).waitFor();
  assert.equal(await e.part('profile.tagline').textContent(), 'Kept while away');
};

scenarios['All fields'] = async (open) => {
  const e = await open();
  const form = e.page.locator('#panel');
  const field = (path) => form.locator(`[data-path="${path}"]`).last();
  await e.bar.getByRole('button', { name: 'All fields' }).click();
  await field('tagline').locator('textarea').fill('');
  await field('tagline').locator('textarea').pressSequentially('Typed in the form');
  await field('role').locator('input').fill('Second field');
  assert.equal(await count(e), 2);
  assert.ok(await e.page.locator('#preview').isHidden(), 'the form has the whole window');
  await e.shot('70-fields');
  await e.bar.getByRole('button', { name: 'Undo' }).click();
  assert.equal(await field('role').locator('input').inputValue(), 'Data scientist in Abu Dhabi');
  await e.bar.getByRole('button', { name: 'Undo' }).click();
  assert.equal(await count(e), 0, 'typing in one field is one step');
  assert.match(await field('tagline').locator('textarea').inputValue(), /^I build/);
  assert.match(await field('contact.email').textContent(), /Links takes over from this/);

  // The browser title, the description and the words only a screen reader reads.
  await e.page.locator('#collections').getByRole('button', { name: /Settings/ }).click();
  assert.equal(await field('labels.skipLink').locator('input').count(), 1);
  await field('siteTitle').locator('input').fill('A new title');
  await field('meta.description').locator('textarea, input').fill('Written by hand.');
  await e.settle();
  await e.shot('71-settings');
  await e.bar.getByRole('button', { name: /^Publish/ }).click();
  await e.shot('72-publish-settings');
  const dialog = e.page.locator('dialog');
  await dialog.getByRole('button', { name: 'Publish', exact: true }).click();
  await dialog.getByRole('button', { name: 'Done' }).click();
  assert.equal(e.data('settings').meta.descriptionOwn, true);
  assert.deepEqual(e.github.commits[0].paths.sort(), ['data/settings.json', 'index.html', 'manifest.json']);
  assert.match(e.github.text('index.html'), /A new title<\/title>/);

  // The path on the left still adds and opens entries.
  await e.page.locator('#collections').getByRole('button', { name: /Stmnt/ }).first().click();
  await e.shot('73-entry');
  assert.match(await e.page.evaluate(() => document.activeElement.value), /stmnt/i);
  await e.bar.getByRole('button', { name: /Page|Back/ }).first().click();
  await e.settle();
  assert.ok(await e.page.locator('#preview').isVisible());
};

scenarios['letters the fonts lack'] = async (open) => {
  const e = await open();
  await e.press('profile.name', { clickCount: 1 });
  await e.panel.getByLabel('Name', { exact: true }).fill('Zoe Radhi');
  await e.settle();
  await e.shot('80-letters');
  assert.match(await e.panel.textContent(), /"Z", "o" are not in the font/);
  await e.bar.getByRole('button', { name: /^Publish/ }).click();
  await e.shot('81-letters-dialog');
  assert.ok(await e.page.locator('dialog .notes').count(), 'a warning before it goes live');
  assert.ok(await e.page.locator('dialog').getByRole('button', { name: 'Publish', exact: true }).isEnabled(), 'a warning does not stop it');
  await e.page.keyboard.press('Escape');
  await undo(e);
  // A name is the one thing that cannot be empty.
  await e.press('profile.name', { clickCount: 1 });
  await e.panel.getByLabel('Name', { exact: true }).fill('');
  await e.settle();
  await e.shot('82-no-name');
  await e.page.keyboard.press('Enter');
  await e.settle();
  assert.equal(await count(e), 0);
  assert.equal(await e.panel.getByLabel('Name', { exact: true }).inputValue(), 'Ahmed Alawi Radhi');
};

scenarios['the rest of the parts'] = async (open) => {
  const e = await open();
  const field = (label) => e.panel.getByLabel(label, { exact: true });
  const set = async (label, value) => { await field(label).fill(value); await field(label).press('Tab'); await e.settle(); };
  const button = (name) => e.panel.getByRole('button', { name, exact: true });
  const said = (address) => e.part(address).evaluate((node) => node.textContent.trim());

  // The top bar has the name everybody shares until it gets its own.
  await e.press('profile.name');
  await button('Use a different name in the top bar').click();
  await e.settle();
  assert.ok(await e.page.locator('.toast').getByRole('button', { name: 'Undo' }).isVisible());
  await set('Name', 'Ahmed Radhi');
  assert.ok(await e.page.locator('.toast').isHidden(), 'its Undo would take back the newer change');
  assert.equal(await said('settings.topBar.name'), 'Ahmed Radhi');
  assert.equal(await e.frame().evaluate(() => document.querySelector('h1').textContent.trim()), 'Ahmed Alawi Radhi');
  await e.shot('90-own-name');

  // Words of one kind of entry change on all of them.
  await e.press('settings.labels.kindCertification');
  await set('Text', 'Course');
  const kinds = await e.frame().evaluate(() => [...document.querySelectorAll('[data-edit="settings.labels.kindCertification"]')].map((node) => node.textContent.trim()));
  assert.ok(kinds.length > 1 && kinds.every((kind) => kind === 'Course'), kinds.join());

  // A store link in an app pill gets another icon.
  const pill = 'projects.items[1].links.apps[0].links[0]';
  await e.press(await e.frame().evaluate((name) => document.querySelector('[data-edit*=".links.apps["][data-edit$=".links[0]"]')?.dataset.edit ?? name, pill));
  const app = await e.panel.getAttribute('data-address');
  await e.panel.getByRole('radio', { name: 'Website' }).or(button('Website')).first().click();
  await e.settle();
  await e.shot('91-app-link');

  // Text in a block, a row of its table and the word over the table.
  const row = await e.frame().evaluate(() => document.querySelector('[data-edit*=".rows[0].label"]').dataset.edit);
  await e.press(row);
  await set('Method', 'Another method');
  assert.equal(await said(row), 'Another method');
  await e.press('settings.labels.method');
  await set('Text', 'Approach');
  assert.equal(await said('settings.labels.method'), 'Approach');

  // A skill in bold moves to the front of its group.
  const plain = await e.frame().evaluate(() => [...document.querySelectorAll('[data-edit^="skills.categories[0].items["]')].map((node) => node.dataset.edit).filter((name) => /\]$/.test(name)).at(-1));
  await e.press(plain);
  await e.panel.getByLabel('Bold').click();
  await e.settle();
  assert.ok(await e.frame().evaluate((name) => Boolean(document.querySelector(`[data-edit="${name}"]`).closest('strong, b') ?? document.querySelector(`[data-edit="${name}"] :is(strong, b)`))
    || Number(getComputedStyle(document.querySelector(`[data-edit="${name}"]`)).fontWeight) >= 600, await e.panel.getAttribute('data-address')));
  await e.shot('92-bold');

  // A row in Contact is the same link as in the header.
  await e.press('profile.links[0].text');
  await set('Text in Contact', 'Write to me');
  await e.shot('93-contact');
  assert.equal(await said('profile.links[0].text'), 'Write to me');

  await e.press('settings.labels.cvUpdated');
  await set('Text', 'Revised');
  assert.match(await said('settings.labels.cvUpdated'), /^Revised/);

  // The short words of the banner are drawn on a phone only.
  await e.bar.getByRole('button', { name: 'Phone', exact: true }).click();
  await e.settle();
  await e.press('profile.nowBuilding.textShort');
  await e.shot('94-short');
  await set('Text', 'an AI agent');
  assert.equal(await said('profile.nowBuilding.textShort'), 'an AI agent');
  await e.publish();
  assert.deepEqual(e.github.commits.map(({ paths }) => paths.toSorted().join()), ['data/profile.json,data/projects.json,data/settings.json,data/skills.json']);
  assert.equal(e.data('settings').topBar.name, 'Ahmed Radhi');
  assert.equal(e.data('profile').name, 'Ahmed Alawi Radhi');
  const at = app.match(/\d+/g).map(Number);
  assert.equal(e.data('projects').items[at[0]].links.apps[at[1]].links[at[2]].icon, 'globe');
};

scenarios['photos in All fields'] = async (open) => {
  const e = await open();
  // The first edit of a list of links takes over from the older single links.
  await e.press('projects.items[1].links.items[0]');
  await e.panel.getByLabel('Label', { exact: true }).fill('The website');
  await e.settle();
  await e.bar.getByRole('button', { name: 'All fields' }).click();
  await e.page.locator('#collections button').filter({ hasText: /^Selected work/ }).click();
  await e.settle();
  const form = e.page.locator('#panel');
  const record = form.locator('details, .item').filter({ hasText: 'Stmnt: Bank Statement Analyzer' }).first();
  await record.locator('summary, button[aria-expanded]').first().click().catch(() => {});
  await e.shot('95-fields-work');
  const link = form.getByRole('button', { name: 'Go to its alt text' }).first();
  await link.click();
  assert.match(await e.page.evaluate(() => document.activeElement.closest('[data-path]').dataset.path), /alt$/);
  await e.shot('96-fields-alt');
  assert.ok(await record.getByText('Replaced by Links.', { exact: true }).count());
};

scenarios['a photo on its way holds Publish'] = async (open) => {
  const e = await open({ colorScheme: 'dark' });
  await e.press('profile.role');
  await e.page.keyboard.type('Analyst');
  await e.settle();
  let go;
  const wait = new Promise((resolve) => { go = resolve; });
  await e.page.route('https://api.github.com/**/contents/**', async (route) => { await wait; await route.fallback(); });
  await e.press('profile.portrait', { force: true });
  const [chooser] = await Promise.all([e.page.waitForEvent('filechooser'), e.panel.getByRole('button', { name: 'Replace photo' }).click()]);
  await chooser.setFiles(join(ROOT, 'assets/Khalifa_University_Logo.png'));
  const publish = e.bar.getByRole('button', { name: /^(Publish|Adding)/ });
  await e.page.waitForTimeout(300);
  await e.shot('98-uploading');
  assert.equal(await publish.textContent(), 'Adding a file…');
  assert.ok(await publish.isDisabled());
  go();
  await e.bar.getByRole('button', { name: 'Publish 2' }).waitFor();
  await e.bar.getByRole('button', { name: 'Dark', exact: true }).click();
  await e.settle();
  await e.shot('99-dark');

  // The site's own picture is what is there until another takes its place.
  await e.panel.getByRole('button', { name: /^Drawing on the back/ }).click();
  await e.settle();
  assert.match(await e.panel.locator('.panel-picture').getAttribute('src'), /portrait-back/);
  await pick(e, () => e.panel.getByRole('button', { name: 'Replace photo' }).click());
  await e.shot('99-back');
  await e.panel.getByRole('button', { name: 'Use the usual picture' }).click();
  await e.settle();
  assert.equal(await count(e), 2);
};

/** Holds the next look at GitHub for a file until the function it gives back is called. */
const hold = async (e) => {
  let go;
  const wait = new Promise((resolve) => { go = resolve; });
  await e.page.route('https://api.github.com/**/contents/**', async (route) => { await wait; await route.fallback(); });
  return go;
};
const PDF = (text) => ({ name: 'cv.pdf', mimeType: 'application/pdf', buffer: Buffer.from(`%PDF-1.4 ${text}`) });

scenarios['a CV of the same name'] = async (open) => {
  const settings = JSON.parse(readFileSync(join(ROOT, 'data/settings.json'), 'utf8'));
  settings.cv.path = 'assets/cv.pdf';
  const e = await open({ files: { 'data/settings.json': `${JSON.stringify(settings, null, 2)}\n`, 'assets/cv.pdf': '%PDF old' } });
  const replace = async (file) => {
    await e.press('settings.cv');
    const [chooser] = await Promise.all([e.page.waitForEvent('filechooser'), e.panel.getByRole('button', { name: /^Replace/ }).first().click()]);
    await chooser.setFiles(file);
    await e.bar.getByRole('button', { name: 'Publish 1' }).waitFor();
    await e.settle();
  };
  await replace(PDF('new'));
  await e.page.waitForTimeout(600);
  await e.page.reload();
  await e.page.locator('.toast', { hasText: 'restored' }).waitFor();
  assert.equal(await count(e), 1, 'kept over a reload');

  // Taken back from the list of changes.
  await e.bar.getByRole('button', { name: /^Publish/ }).click();
  const dialog = e.page.locator('dialog');
  await e.shot('100-same-name');
  await dialog.getByRole('button', { name: 'Revert cv.pdf' }).click();
  await e.page.keyboard.press('Escape');
  await e.settle();
  assert.equal(await count(e), 0);

  // The file changed on the site meanwhile: said once, and then it can be published.
  await replace(PDF('mine'));
  e.github.push('assets/cv.pdf', '%PDF theirs');
  await e.bar.getByRole('button', { name: /^Publish/ }).click();
  await dialog.getByRole('button', { name: 'Publish', exact: true }).click();
  await dialog.getByText('cv.pdf', { exact: false }).first().waitFor();
  await e.page.waitForTimeout(600);
  await e.shot('101-same-name-conflict');
  assert.equal(e.github.commits.length, 0);
  await dialog.getByRole('button', { name: 'Publish', exact: true }).click();
  await dialog.getByRole('button', { name: 'Done' }).click();
  assert.deepEqual(e.github.commits.map((c) => c.paths), [['assets/cv.pdf']]);
  assert.equal(await count(e), 0);
};

scenarios['the shown dates follow'] = async (open) => {
  const e = await open();
  const roles = e.data('experience').items.flatMap((company, i) => company.roles.map((role, j) => [role, `experience.items[${i}].roles[${j}]`]));
  const [, at] = roles.find(([role]) => role.displayDate === 'Apr 2026 — present');
  const box = (name) => e.panel.getByLabel(name, { exact: true });
  const words = () => e.part(`${at}.displayDate`).textContent();
  await e.press(`${at}.displayDate`);
  await e.panel.getByLabel('Still going').uncheck();
  await box('End').fill('2026-12');
  await box('End').press('Tab');
  await e.settle();
  assert.equal(await box('Dates as shown').inputValue(), 'Apr 2026 — Dec 2026');
  assert.equal(await words(), 'Apr 2026 — Dec 2026');
  await e.shot('110-dates-follow');
  // His own words stay, and there is a way back.
  await box('Dates as shown').fill('Spring 2026');
  await box('Dates as shown').press('Enter');
  await box('Start').fill('2026-03');
  await box('Start').press('Tab');
  await e.settle();
  assert.equal(await words(), 'Spring 2026');
  await e.shot('111-dates-own');
  await e.panel.getByRole('button', { name: 'Follow the dates: Mar 2026 — Dec 2026' }).click();
  await e.settle();
  assert.equal(await words(), 'Mar 2026 — Dec 2026');

  // The same in the forms, typed letter by letter and in one step.
  await e.bar.getByRole('button', { name: 'All fields' }).click();
  await e.page.locator('#collections').getByRole('button', { name: /Experience/ }).first().click();
  const path = at.replace('experience.', '');
  const field = (key) => e.page.locator(`#panel [data-path="${path}.${key}"] input`);
  await field('endDate').evaluate((node) => { for (let up = node; up; up = up.parentElement) if (up.tagName === 'DETAILS') up.open = true; });
  await field('endDate').fill('');
  await field('endDate').pressSequentially('2027-02');
  assert.equal(await field('displayDate').inputValue(), 'Mar 2026 — Feb 2027');
  await field('title').fill('A new title');
  assert.equal(await field('displayDate').inputValue(), 'Mar 2026 — Feb 2027');
  await e.bar.getByRole('button', { name: 'Undo' }).click();
  await e.bar.getByRole('button', { name: 'Undo' }).click();
  assert.equal(await field('displayDate').inputValue(), 'Mar 2026 — Dec 2026', 'one step back');
};

scenarios['a file whose place is gone'] = async (open) => {
  const e = await open();
  const photos = e.data('projects').items[0].images;
  const choose = async (button) => {
    const [chooser] = await Promise.all([e.page.waitForEvent('filechooser'), button.click()]);
    await chooser.setFiles(join(ROOT, 'assets/Khalifa_University_Logo.png'));
    await e.bar.getByRole('button', { name: 'Adding a file…' }).waitFor();
  };
  // On the page: the photo before it is deleted while the new one is on its way.
  const go = await hold(e);
  await e.press('projects.items[0].images[1]', { force: true });
  await choose(e.panel.getByRole('button', { name: 'Replace photo' }));
  await e.press('projects.items[0].images[0]', { force: true });
  await e.panel.getByRole('button', { name: /^Delete/ }).first().click();
  go();
  await e.page.locator('.toast', { hasText: 'not added' }).waitFor();
  await e.shot('102-place-gone');
  await e.bar.getByRole('button', { name: 'Publish 1' }).waitFor();

  await e.publish();
  assert.deepEqual(e.data('projects').items[0].images, photos.slice(1), 'the others are as they were');
};

scenarios['Undo while a file is on its way to All fields'] = async (open) => {
  const e = await open();
  await e.bar.getByRole('button', { name: 'All fields' }).click();
  const form = e.page.locator('#panel');
  await form.locator('[data-path="tagline"]').last().locator('textarea').fill('Typed in the form');
  await e.settle();
  const go = await hold(e);
  await form.locator('[data-path="portrait.src"] input[type="file"]').first().setInputFiles(join(ROOT, 'assets/Khalifa_University_Logo.png'));
  await e.bar.getByRole('button', { name: 'Adding a file…' }).waitFor();
  await undo(e);
  go();
  await e.page.locator('.toast', { hasText: 'not added' }).waitFor();
  await e.shot('103-undo-while-adding');
  assert.equal(await count(e), 0);
};

scenarios['a file that could not be read'] = async (open) => {
  const e = await open({ before: (context) => context.route('https://api.github.com/**/contents/data/milestones.json**',
    (route) => route.fulfill({ status: 500, headers: { 'access-control-allow-origin': '*' }, body: '{}' })) });
  await e.page.locator('.toast', { hasText: 'could not be read' }).waitFor();
  await e.press('settings.sections.path.heading');
  await e.panel.getByRole('button', { name: 'Select section' }).click();
  await e.settle();
  await e.panel.locator('.panel-adds').getByRole('button', { name: /certificate/i }).first().click();
  await e.settle();
  assert.match(await e.page.locator('.toast').textContent(), /cannot be edited/);
  assert.equal(await count(e), 0);
};

if (process.argv[1] === fileURLToPath(import.meta.url) && !process.env.NODE_TEST_CONTEXT) {
  const require = createRequire(process.env.PLAYWRIGHT_FROM ? `${process.env.PLAYWRIGHT_FROM}/` : import.meta.url);
  const { chromium } = require('playwright');
  const server = await serve();
  const browser = await chromium.launch(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {});
  const origin = `http://localhost:${server.address().port}`;
  let failed = 0;
  for (const [name, run] of Object.entries(scenarios)) {
    if (process.argv[2] && !name.includes(process.argv[2])) continue;
    const opened = [];
    try {
      await run(async (options) => { const e = await openEditor(browser, origin, options); e.page.setDefaultTimeout(6000); opened.push(e); return e; });
      for (const { errors } of opened) assert.deepEqual(errors, [], 'errors in the page');
      console.log(`ok    ${name}`);
    } catch (error) {
      failed += 1;
      console.log(`FAIL  ${name}\n${String(error.stack).split('\n').slice(0, 26).join('\n')}`);
      for (const { errors } of opened) if (errors.length) console.log('page errors:', errors.slice(0, 3).join('\n').slice(0, 800));
      await opened.at(-1)?.shot('failed').catch(() => {});
    }
    for (const { context } of opened) await context.close();
  }
  await browser.close();
  server.close();
  process.exitCode = failed ? 1 : 0;
}
