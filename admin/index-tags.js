/** index.html repeats a few values from the data, for readers that never run
 *  the script: search engines, link previews, and the browser's preload. This
 *  keeps them equal to the data when it changes. test/index-html.test.js holds
 *  the same tags to the same rules. */
import { escapeHtml, srcsetAttr } from '../js/blocks.js';

/** What js/render.js puts in the hero's `sizes`. If the two differ the browser
 *  preloads one file and then downloads another; the test compares them. */
const PORTRAIT_SIZES = '(max-width: 40rem) 8rem, 11rem';

const metaTag = (name) => (attrs) => attrs.name === name || attrs.property === name;
const meta = (name, value) => ({ tag: name, element: 'meta', match: metaTag(name), attrs: () => ({ content: value }) });

function wanted({ profile, settings }) {
  const { title, description, url } = settings?.meta ?? {};
  return [
    { tag: 'title', element: 'title', text: settings?.siteTitle },
    ...['description', 'og:description', 'twitter:description'].map((name) => meta(name, description)),
    ...['og:title', 'twitter:title'].map((name) => meta(name, title)),
    meta('og:url', url),
    { tag: 'canonical', element: 'link', match: (a) => a.rel === 'canonical', attrs: () => ({ href: url }) },
    { tag: 'portrait preload', element: 'link', match: (a) => a.rel === 'preload' && a.as === 'image',
      attrs: () => {
        const candidates = profile?.portrait ? srcsetAttr(profile.portrait) : '';
        return { href: profile?.portrait?.src, imagesrcset: candidates ? { raw: candidates } : undefined,
          imagesizes: candidates ? PORTRAIT_SIZES : undefined };
      } },
  ];
}
const valueOf = (rule) => JSON.stringify(rule.attrs ? rule.attrs() : rule.text ?? null);

const readAttrs = (source) => Object.fromEntries(
  [...source.matchAll(/([\w:-]+)\s*=\s*"([^"]*)"/g)].map(([, name, value]) => [name, value]));

function setAttr(source, name, value) {
  const found = new RegExp(`(\\s+)${name}\\s*=\\s*"[^"]*"`);
  if (value === undefined) return source.replace(found, '');
  const text = typeof value === 'object' ? value.raw : escapeHtml(value);
  if (found.test(source)) return source.replace(found, (_, space) => `${space}${name}="${text}"`);
  // Put back after the address, where it was.
  return source.replace(/(\shref="[^"]*")/, (href) => `${href} ${name}="${text}"`);
}

export function updateIndexHtml(html, { before, after }) {
  const old = wanted(before);
  return wanted(after).reduce((page, rule, i) => {
    if (valueOf(rule) === valueOf(old[i])) return page;
    // Comments are blanked, not removed, so every position still holds.
    const visible = page.replace(/<!--[\s\S]*?-->/g, (c) => ' '.repeat(c.length));
    const pattern = rule.element === 'title' ? /<title>[^<]*<\/title>/g : new RegExp(`<${rule.element}\\s[^>]*>`, 'g');
    const hits = [...visible.matchAll(pattern)].filter(([source]) => !rule.match || rule.match(readAttrs(source)));
    if (hits.length !== 1) {
      throw Object.assign(new Error(`index.html has ${hits.length || 'no'} "${rule.tag}" tag${hits.length > 1 ? 's' : ''}; `
        + 'it needs exactly one before this change can be published.'), { tag: rule.tag });
    }
    const [{ 0: source, index }] = hits;
    let next;
    if (rule.attrs) {
      // Reversed because a missing one goes in straight after the address.
      next = Object.entries(rule.attrs()).reverse().reduce((s, [name, value]) => setAttr(s, name, value), source);
    } else next = `<title>${escapeHtml(rule.text ?? '')}</title>`;
    return page.slice(0, index) + next + page.slice(index + source.length);
  }, html);
}

/** manifest.json carries the description too. Only that value is replaced, so
 *  the rest of the file keeps its formatting. */
export function updateManifest(text, { before, after }) {
  const description = after.settings?.meta?.description ?? '';
  if ((before.settings?.meta?.description ?? '') === description) return text;
  const hits = text.match(/"description"\s*:\s*"(?:[^"\\]|\\.)*"/g) ?? [];
  if (hits.length !== 1) {
    throw Object.assign(new Error('manifest.json needs exactly one description before this change can be published.'),
      { tag: 'manifest description' });
  }
  return text.replace(hits[0], () => `"description": ${JSON.stringify(description)}`);
}
