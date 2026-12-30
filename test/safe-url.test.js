import { test } from 'node:test';
import assert from 'node:assert/strict';
import { safeUrl } from '../js/render.js';
import { checkUrl } from '../admin/validate.js';

// Every address on the page passes through this one function. The unsafe ones
// are spelled the ways a browser would still accept.
const UNSAFE = [
  'javascript:alert(1)', ' JaVaScRiPt:alert(1)', 'java\tscript:alert(1)', 'java\nscript:alert(1)',
  'java\u200bscript:alert(1)', '\u00adjavascript:alert(1)', 'java\u2028script:alert(1)', '\u0001javascript:alert(1)',
  'javascript\u00a0:alert(1)', 'data:text/html,<b>x</b>', 'vbscript:x', 'file:///etc/passwd', 'blob:https://example.com/1',
  '//evil.example', '/\\evil.example', '\\\\evil.example', '\\/evil.example', '/\t/evil.example', '/\u200b/evil.example',
];
const SAFE = [
  'https://example.com', 'http://example.com/a?b=c:d', 'HTTPS://EXAMPLE.COM', 'mailto:a@example.com', 'tel:+97100000000',
  '#work', 'assets/cv.pdf', '/assets/cv.pdf', './a', '../a', '?a=b', 'assets/a:b.pdf',
];

for (const url of UNSAFE) {
  test(`refuses ${JSON.stringify(url)}`, () => assert.equal(safeUrl(url), null));
}

for (const url of SAFE) {
  test(`keeps ${url}`, () => assert.equal(safeUrl(url), url));
}

test('an empty or missing address is no address', () => {
  for (const value of ['', '   ', '\u200b', null, undefined]) assert.equal(safeUrl(value), null);
});

test('what it returns has no space around it and nothing invisible in it', () => {
  assert.equal(safeUrl(' https://exam\u200bple.com/a\t '), 'https://example.com/a');
});

test('the admin refuses to save exactly what the page refuses to link', () => {
  for (const url of UNSAFE) assert.equal(checkUrl(url).ok, false, `the admin accepts ${JSON.stringify(url)}`);
  for (const url of SAFE) assert.equal(checkUrl(url).ok, true, `the admin refuses ${url}`);
});
