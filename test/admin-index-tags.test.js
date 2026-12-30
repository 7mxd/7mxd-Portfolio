import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { updateIndexHtml, updateManifest } from '../admin/index-tags.js';
import { renderAll } from '../js/render.js';

const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');
const html = read('index.html');
const now = { profile: JSON.parse(read('data/profile.json')), settings: JSON.parse(read('data/settings.json')) };
const edit = (fn) => { const next = structuredClone(now); fn(next); return next; };

test('no change gives the same page back, to the byte', () => {
  assert.equal(updateIndexHtml(html, { before: now, after: structuredClone(now) }), html);
});

test('a changed title, description and address reach every tag', () => {
  const after = edit((d) => {
    d.settings.siteTitle = 'New "tab" & <more>';
    Object.assign(d.settings.meta, { title: 'New title $& $1', description: 'New "words" & more', url: 'https://x.y/' });
  });
  const out = updateIndexHtml(html, { before: now, after });
  const content = (attr, name) => out.match(new RegExp(`<meta ${attr}="${name}" content="([^"]*)"`))[1];
  assert.match(out, /<title>New &quot;tab&quot; &amp; &lt;more&gt;<\/title>/);
  for (const [a, n] of [['property', 'og:title'], ['name', 'twitter:title']]) assert.equal(content(a, n).replace(/&amp;/g, '&'), 'New title $& $1');
  for (const [a, n] of [['name', 'description'], ['property', 'og:description'], ['name', 'twitter:description']]) {
    assert.equal(content(a, n), 'New &quot;words&quot; &amp; more');
  }
  assert.equal(content('property', 'og:url'), 'https://x.y/');
  assert.match(out, /<link rel="canonical" href="https:\/\/x\.y\/"/);
  assert.equal(updateIndexHtml(out, { before: after, after: now }), html, 'and back again');
});

/** The hero <img> the page draws for a profile. */
function drawnPortrait(profile) {
  const hosts = {};
  const node = () => ({ innerHTML: '', textContent: '', hidden: false, dataset: {}, style: {}, classList: { add() {}, remove() {}, toggle() {} },
    setAttribute() {}, removeAttribute() {}, getAttribute: () => null, appendChild() {}, append() {}, querySelector: () => null, querySelectorAll: () => [], remove() {}, closest: () => null });
  const host = (id) => (hosts[id] ??= node());
  const data = Object.fromEntries(['summary', 'education', 'experience', 'skills', 'projects', 'milestones', 'metrics'].map((n) => [n, JSON.parse(read(`data/${n}.json`))]));
  try {
    renderAll({ getElementById: host, querySelector: host, querySelectorAll: () => [], createElement: node, title: '', documentElement: node(), body: node() },
      { ...data, ...now, profile }, []);
  } catch { /* only the hero is needed, and it is drawn first */ }
  return Object.values(hosts).map((h) => /<img class="hero-portrait"[^>]*>/.exec(h.innerHTML)?.[0]).find(Boolean);
}

test('a new portrait is preloaded exactly as the page will ask for it', () => {
  const after = edit((d) => { d.profile.portrait = { src: 'assets/photos/derived/new-1600.jpg', srcSmall: 'assets/photos/derived/new-800.jpg', alt: 'Me', width: 1200, height: 1600, widthSmall: 600 }; });
  const out = updateIndexHtml(html, { before: now, after });
  const tag = /<link rel="preload" as="image"[^>]*>/.exec(out)[0];
  const attr = (from, name) => new RegExp(`(?:^|\\s)${name}="([^"]*)"`).exec(from)?.[1];
  const img = drawnPortrait(after.profile);
  assert.ok(img, 'the renderer drew no portrait');
  assert.equal(attr(tag, 'href'), attr(img, 'src'));
  assert.equal(attr(tag, 'imagesrcset'), attr(img, 'srcset'));
  assert.equal(attr(tag, 'imagesizes'), attr(img, 'sizes'));
  assert.match(tag, /fetchpriority="high"/);
  const single = edit((d) => { d.profile.portrait = { src: 'assets/one.jpg', alt: 'Me', width: 10, height: 10 }; });
  const one = updateIndexHtml(html, { before: now, after: single });
  const oneTag = /<link rel="preload" as="image"[^>]*>/.exec(one)[0];
  assert.match(oneTag, / href="assets\/one\.jpg"/);
  assert.doesNotMatch(oneTag, /imagesrcset|imagesizes/);
  assert.equal(updateIndexHtml(one, { before: single, after: now }).replace(/\s+/g, ' '), html.replace(/\s+/g, ' '));
});

test('a tag that is missing or there twice stops the publish and is named', () => {
  const after = edit((d) => { d.settings.siteTitle = 'New'; });
  for (const broken of [html.replace(/<title>[^<]*<\/title>/, ''), html.replace(/(<title>[^<]*<\/title>)/, '$1$1')]) {
    assert.throws(() => updateIndexHtml(broken, { before: now, after }), (e) => e.tag === 'title');
  }
  assert.equal(updateIndexHtml('', { before: now, after: now }), '', 'a tag nobody changed is not looked for');
});

test('a tag inside a comment is not the tag', () => {
  const after = edit((d) => { d.settings.siteTitle = 'New'; });
  const out = updateIndexHtml(`<!-- <title>old</title> -->\n${html}`, { before: now, after });
  assert.ok(out.startsWith('<!-- <title>old</title> -->'));
  assert.ok(out.includes('<title>New</title>'));
});

test('the manifest changes one value and keeps its formatting', () => {
  const text = read('manifest.json');
  assert.equal(updateManifest(text, { before: now, after: now }), text);
  const out = updateManifest(text, { before: now, after: edit((d) => { d.settings.meta.description = 'New "words"'; }) });
  assert.deepEqual(JSON.parse(out), { ...JSON.parse(text), description: 'New "words"' });
  assert.equal(out.split('\n').length, text.split('\n').length);
});
