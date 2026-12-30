import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { createDocument } from './fixtures/mini-dom.js';
import { normalizeSiteImages } from '../js/data.js';
import { buildTimeline } from '../js/timeline.js';
import { renderAll } from '../js/render.js';

// The visual editor adds many optional fields to the data. While none of them
// is set the public page must stay exactly what it was before the editor, so
// this compares every place renderAll writes to, byte for byte, with what the
// renderer wrote on the day the work started. The data is a copy taken the same
// day: editing the site must not fail this test.
//
// If a change to the page itself is meant, write the fixture again:
//   UPDATE_RENDER_BASELINE=1 node --test test/render-unchanged.test.js

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const FIXTURE = new URL('./fixtures/render-baseline.html', import.meta.url);
const DATA = normalizeSiteImages(JSON.parse(read('./fixtures/render-baseline-data.json')));

const HOSTS = [
  'title', '.skip-link', '.site-nav-wrap', '[data-nav-name]', '[data-nav-links]', '[data-now-building]',
  '#hero', '#about', '#path', '#numbers', '#work', '#skills', '#contact',
  '[data-rail-links]', '.site-footer',
];

function snapshot(doc) {
  doc.querySelector('[data-footer-year]').textContent = 'YEAR';
  const order = `<!-- order: ${doc.getElementById('main').children.map((el) => el.id).join(' ')} -->\n`;
  return order + HOSTS.map((selector) => {
    const el = doc.querySelector(selector);
    return `<!-- ${selector} -->\n${el.openTag}${el.innerHTML}</${el.localName}>\n`;
  }).join('');
}

const render = (doc) => { renderAll(doc, DATA, buildTimeline(DATA)); return doc; };

test('with no new value set, every byte renderAll writes is what it was before the editor', () => {
  const now = snapshot(render(createDocument(read('../index.html'))));
  if (process.env.UPDATE_RENDER_BASELINE) writeFileSync(FIXTURE, now);
  assert.equal(now, readFileSync(FIXTURE, 'utf8'));
});

test('a second render on the same document changes nothing', () => {
  const doc = render(createDocument(read('../index.html')));
  const once = snapshot(doc);
  assert.equal(snapshot(render(doc)), once);
});
