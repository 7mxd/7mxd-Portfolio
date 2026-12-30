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
