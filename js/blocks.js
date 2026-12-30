/** Block rendering. Every renderer returns an HTML string and escapes its input.
 *  Block types are declared in data/blocks-registry.json; the dispatch table
 *  below must stay in step with it. */

export function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

const UNSEEN = /[\p{Cc}\p{Cf}\p{Z}]/gu;
const SCHEMES = new Set(['https', 'http', 'mailto', 'tel']);

/** An address the page may link to or load, or null. Allowed: https:, http:,
 *  mailto:, tel:, `#…` and anything on this site.
 *
 *  Judged with every space and invisible character taken out, because a browser
 *  drops some of them itself: "java<tab>script:" runs. A backslash is read as a
 *  slash, so `/\host` and `//host` both leave the site while looking local.
 *  admin/validate.js holds the same rule and says why in words. */
export function safeUrl(value) {
  const text = String(value ?? '');
  const bare = text.replace(UNSEEN, '');
  if (!bare || bare.includes('\\') || bare.startsWith('//')) return null;
  const scheme = /^([^/?#:]*):/.exec(bare);
  if (scheme && !SCHEMES.has(scheme[1].toLowerCase())) return null;
  return text.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, '').trim();
}

const NO_MARK = () => '';

/** Text that needs an element of its own only while the page is being edited.
 *  Published, it is the bare text. */
export function markedText(mark, address, html) {
  const attrs = html ? mark(address) : '';
  return attrs ? `<span${attrs}>${html}</span>` : html;
}

/** The candidate list for a two-variant photograph, with `w` descriptors taken
 *  from the files' REAL widths rather than from the numbers in their names.
 *  tools/process_photos.py caps the long edge, so a portrait derivative is much
 *  narrower than its filename claims — the Stmnt captures are 369 and 738 wide,
 *  not 800 and 1600. Describing them as 800w/1600w told the browser they were
 *  twice the resolution they are, and it duly picked the smaller file for slots
 *  the larger one should have filled.
 *
 *  Returns '' when there is nothing honest to say: one variant, or a missing
 *  width. A plain `src` renders correctly; a lie about resolution does not. */
export function srcsetAttr(image) {
  const src = safeUrl(image.src);
  const srcSmall = safeUrl(image.srcSmall);
  const width = Number(image.width) || 0;
  const widthSmall = Number(image.widthSmall) || 0;
  if (!src || !srcSmall || srcSmall === src || !width || !widthSmall || widthSmall >= width) return '';
  return `${escapeHtml(srcSmall)} ${widthSmall}w, ${escapeHtml(src)} ${width}w`;
}

/** A responsive figure. `sizes` tells the browser how wide it will render. */
export function imageMarkup(image, sizes, { mark = NO_MARK, address = '' } = {}) {
  const src = safeUrl(image.src);
  if (src === null) return '';
  const caption = image.caption
    ? `<figcaption${mark(`${address}.caption`)}>${escapeHtml(image.caption)}</figcaption>`
    : '';
  const candidates = srcsetAttr(image);
  const srcset = candidates
    ? ` srcset="${candidates}" sizes="${escapeHtml(sizes)}"`
    : '';
  // Without real dimensions there is no shape to reserve, and 0 / 0 would hide it.
  const ratio = image.width > 0 && image.height > 0
    ? ` style="--ratio: ${Number(image.width)} / ${Number(image.height)}"`
    : '';
  return `<figure class="figure"${mark(address)}>
<img src="${escapeHtml(src)}"${srcset} alt="${escapeHtml(image.alt)}" width="${Number(image.width) || 0}" height="${Number(image.height) || 0}"${ratio} loading="lazy" decoding="async">
${caption}</figure>`;
}

/** A block-authored image runs the full reading measure. It can sit in a
 *  timeline entry (widest slot 37rem, measured) or in a Selected Work article
 *  (42rem, measured), and a block does not know which, so it declares the wider
 *  of the two: over-declaring costs a slightly larger file, under-declaring
 *  costs sharpness. js/render.js has the measured table for the gallery slots
 *  it does know the context of. */
const BLOCK_IMAGE_SIZES = '(min-width: 40rem) 42rem, calc(100vw - 2.5rem)';

/** A block's link, or its text alone when the address is not one to follow. */
function blockLink(b, url, key, at) {
  const text = at.text(key, b[key]);
  const href = safeUrl(url);
  if (href === null) return text;
  const icon = at.icon(b.icon, href, 'icon');
  return text || icon ? `<a href="${escapeHtml(href)}">${icon}${text}</a>` : '';
}

/** Each takes the block and `at`, which places it: `at.self` is the block's own
 *  mark, `at.text(key, value)` the escaped text of one field, `at.mark(key)` the
 *  mark of a field that already has an element. */
const RENDERERS = {
  description: (b, at) => `<p class="block-text"${at.self}>${at.text('content', b.content)}</p>`,

  responsibility: (b, at) => `<li class="block-bullet"${at.self}>${at.text('content', b.content)}</li>`,

  callout: (b, at) =>
    `<aside class="block-callout is-${escapeHtml(b.tone || 'note')}"${at.self}>${at.text('content', b.content)}</aside>`,

  metric: (b, at) =>
    `<p class="block-metric"${at.self}><span class="block-metric-value"${at.mark('value')}>${escapeHtml(b.value)}</span> <span class="block-metric-label"${at.mark('label')}>${escapeHtml(b.label)}</span></p>`,

  'linked-artifact': (b, at) => `<p class="block-link"${at.self}>${blockLink(b, b.url, 'label', at)}</p>`,

  honor: (b, at) => `<p class="block-honor"${at.self}>${at.text('content', b.content)}</p>`,

  thesis: (b, at) => {
    const word = at.word('thesis', 'Thesis');
    const label = word ? `<span class="block-label"${at.fixed('thesis')}>${word}</span> ` : '';
    return `<p class="block-thesis"${at.self}>${label}${blockLink(b, b.link, 'title', at)}</p>`;
  },

  coursework: (b, at) => {
    const items = (b.items ?? []).map((i, n) => `<li${at.mark(`items[${n}]`)}>${escapeHtml(i)}</li>`).join('');
    return `<ul class="block-coursework"${at.self}>${items}</ul>`;
  },

  code: (b, at) =>
    `<pre class="block-code"${at.self}><code>${at.text('content', b.content)}</code></pre>`,

  // Once raw markup. It is drawn as the words themselves, so nothing pasted
  // into a data file can run on the page.
  html: (b, at) => `<p class="block-text"${at.self}>${at.text('content', b.content)}</p>`,

  image: (b, at) => imageMarkup(
    {
      src: b.src, srcSmall: b.srcSmall || b.src, alt: b.alt, caption: b.caption || '',
      width: Number(b.width) || 0, height: Number(b.height) || 0, widthSmall: Number(b.widthSmall) || 0,
    },
    BLOCK_IMAGE_SIZES,
    { mark: at.raw, address: at.address },
  ),

  benchmark: (b, at) => {
    const caption = b.caption ? `<caption${at.mark('caption')}>${escapeHtml(b.caption)}</caption>` : '';
    const rows = (b.rows ?? []).map((r, n) =>
      `<tr${r.highlight ? ' class="is-mine"' : ''}${at.mark(`rows[${n}]`)}><th scope="row"${at.mark(`rows[${n}].label`)}>${escapeHtml(r.label)}</th><td${at.mark(`rows[${n}].value`)}>${escapeHtml(r.value)}</td></tr>`,
    ).join('');
    return `<table class="benchmark"${at.self}>${caption}
<thead><tr><th scope="col"${at.fixed('method')}>${at.word('method', 'Method')}</th><th scope="col"${at.mark('unit')}>${escapeHtml(b.unit)}</th></tr></thead>
<tbody>${rows}</tbody></table>`;
  },
};

/** Render one block. Unknown types render nothing, so retiring a type in the
 *  registry cannot break a page that still has stale data.
 *
 *  `address` is the block's place in the data files, `labels` the saved fixed
 *  words, and `icon(choice, url, address)` draws a link's icon. js/render.js
 *  passes all three. */
export function renderBlock(block, { mark = NO_MARK, address = '', labels = {}, icon = NO_MARK } = {}) {
  const renderer = RENDERERS[block?.type];
  if (!renderer) return '';
  return renderer(block, {
    address,
    raw: mark,
    self: mark(address),
    mark: (key) => mark(`${address}.${key}`),
    text: (key, value) => markedText(mark, `${address}.${key}`, escapeHtml(value)),
    word: (key, fallback) => escapeHtml(labels[key] ?? fallback),
    fixed: (key) => mark(`settings.labels.${key}`),
    icon: (choice, url, key) => icon(choice, url, `${address}.${key}`),
  });
}

/** Render a run of blocks; `address` is the list's own place.
 *
 *  `responsibility` is the one renderer that emits a list item rather than a
 *  self-contained element, so a run of consecutive ones is wrapped in a single
 *  <ul> here. Emitting a bare <li> is invalid HTML and, more to the point,
 *  gives a screen reader no list to announce — no item count, no position. */
export function renderBlocks(blocks, { address = '', ...options } = {}) {
  const out = [];
  let bullets = [];
  const flushBullets = () => {
    if (!bullets.length) return;
    out.push(`<ul class="block-bullets">${bullets.join('')}</ul>`);
    bullets = [];
  };

  for (const [index, block] of (blocks ?? []).entries()) {
    const html = renderBlock(block, { ...options, address: `${address}[${index}]` });
    if (block && block.type === 'responsibility') {
      bullets.push(html);
      continue;
    }
    flushBullets();
    out.push(html);
  }
  flushBullets();
  return out.join('');
}
