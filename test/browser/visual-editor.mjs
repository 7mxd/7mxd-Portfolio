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
import { createReadStream, existsSync, mkdirSync, statSync } from 'node:fs';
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
      const close = editor.panel.getByRole('button', { name: 'Close' });
      if (await close.isVisible()) await close.click();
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
