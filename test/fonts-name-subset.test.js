// test/fonts-name-subset.test.js
//
// The name font is loaded with `text=`, like Amiri, so the file holds only the
// letters of his name. The names live in data/, which the admin edits, and a
// letter outside the subset falls back alone in the middle of the word. This
// keeps the request in step with what is set in --font-name.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');
const html = read('index.html');
const { name } = JSON.parse(read('data/profile.json'));
const family = read('css/tokens.css').match(/--font-name:\s*"([^"]+)"/)?.[1];

function subset() {
  const link = html.match(new RegExp(`<link[^>]+family=${family.replace(/ /g, '\\+')}&[^>]*>`));
  assert.ok(link, `index.html does not load ${family}, which --font-name names`);
  const text = link[0].match(/[?&]text=([^&"']+)/);
  assert.ok(text, `the ${family} request carries no text= subset, so it ships the whole font`);
  return new Set(decodeURIComponent(text[1]));
}

test('the name font covers every character of the name', () => {
  const have = subset();
  assert.deepEqual([...new Set(name)].filter((ch) => !have.has(ch)), [],
    'add these to the text= parameter on the name font link in index.html');
});

test('the name font asks for nothing the name does not use', () => {
  const used = new Set(name);
  assert.deepEqual([...subset()].filter((ch) => !used.has(ch)), []);
});
