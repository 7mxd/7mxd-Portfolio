// test/fonts-name-subset.test.js
//
// The two name fonts are loaded with `text=`, like Amiri, so each file holds only
// the letters of his name. The names live in data/, which the admin edits, and a
// letter outside the subset falls back alone in the middle of the word. This
// keeps the requests in step with what is set in --font-name and --font-logo.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');
const html = read('index.html');
const { name } = JSON.parse(read('data/profile.json'));
const tokens = read('css/tokens.css');

for (const token of ['--font-name', '--font-logo']) {
  const family = tokens.match(new RegExp(`${token}:\\s*"([^"]+)"`))?.[1];

  const subset = () => {
    const link = html.match(new RegExp(`<link[^>]+family=${family.replace(/ /g, '\\+')}[:&][^>]*>`));
    assert.ok(link, `index.html does not load ${family}, which ${token} names`);
    const text = link[0].match(/[?&]text=([^&"']+)/);
    assert.ok(text, `the ${family} request carries no text= subset, so it ships the whole font`);
    return new Set(decodeURIComponent(text[1]));
  };

  test(`${token} covers every character of the name`, () => {
    const have = subset();
    assert.deepEqual([...new Set(name)].filter((ch) => !have.has(ch)), [],
      `add these to the text= parameter on the ${family} link in index.html`);
  });

  test(`${token} asks for nothing the name does not use`, () => {
    const used = new Set(name);
    assert.deepEqual([...subset()].filter((ch) => !used.has(ch)), []);
  });
}
