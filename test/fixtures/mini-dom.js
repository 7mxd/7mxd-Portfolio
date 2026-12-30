// A DOM just big enough to run js/render.js against the real index.html.
//
// `innerHTML` is kept as the exact string it was given until something inside
// it is changed, so a test can compare what the renderer wrote byte for byte,
// and its children are parsed from that string the first time they are asked
// for. Nothing here lays out, fetches or runs a script.

const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);
const RAW_TEXT = new Set(['script', 'style']);
const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', copy: '\u00a9', nbsp: '\u00a0' };

const decode = (text) => text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, name) => {
  if (name[0] !== '#') return ENTITIES[name.toLowerCase()] ?? whole;
  return String.fromCodePoint(/^#x/i.test(name) ? parseInt(name.slice(2), 16) : Number(name.slice(1)));
});
const encodeText = (text) => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
const encodeAttr = (text) => text.replaceAll('&', '&amp;').replaceAll('"', '&quot;');

class Text {
  constructor(data) { this.data = data; this.parentNode = null; }
  get textContent() { return this.data; }
  get outerHTML() { return RAW_TEXT.has(this.parentNode?.localName) ? this.data : encodeText(this.data); }
}
class Comment extends Text {
  get textContent() { return ''; }
  get outerHTML() { return `<!--${this.data}-->`; }
}

const camel = (name) => name.replace(/-([a-z])/g, (_, c) => c.toUpperCase());
const kebab = (name) => name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);

export class Element {
  constructor(localName, ownerDocument) {
    this.localName = localName;
    this.tagName = localName.toUpperCase();
    this.ownerDocument = ownerDocument;
    this.parentNode = null;
    this.attrs = new Map();
    this.nodes = [];
    this.raw = null;       // the string innerHTML was set to, while it still holds
    this.parsed = true;
    this.dataset = new Proxy({}, {
      get: (_, key) => this.getAttribute(`data-${kebab(String(key))}`) ?? undefined,
      set: (_, key, value) => { this.setAttribute(`data-${kebab(String(key))}`, value); return true; },
      has: (_, key) => this.hasAttribute(`data-${kebab(String(key))}`),
      deleteProperty: (_, key) => { this.removeAttribute(`data-${kebab(String(key))}`); return true; },
      ownKeys: () => [...this.attrs.keys()].filter((k) => k.startsWith('data-')).map((k) => camel(k.slice(5))),
      getOwnPropertyDescriptor: () => ({ enumerable: true, configurable: true }),
    });
    const words = () => (this.getAttribute('class') ?? '').split(/\s+/).filter(Boolean);
    this.classList = {
      contains: (name) => words().includes(name),
      add: (name) => { if (!words().includes(name)) this.setAttribute('class', [...words(), name].join(' ')); },
      remove: (name) => { if (words().includes(name)) this.setAttribute('class', words().filter((w) => w !== name).join(' ')); },
      toggle: (name, on = !words().includes(name)) => { this.classList[on ? 'add' : 'remove'](name); return on; },
    };
  }

  /** Something in here changed, so no ancestor's string is exact any more. */
  touch() {
    for (let el = this; el; el = el.parentNode) if (el.parsed) el.raw = null;
  }

  get childNodes() {
    if (!this.parsed) {
      this.parsed = true;
      this.nodes = parse(this.raw, this.ownerDocument);
      for (const node of this.nodes) node.parentNode = this;
    }
    return this.nodes;
  }
  get children() { return this.childNodes.filter((n) => n instanceof Element); }
  get firstElementChild() { return this.children[0] ?? null; }
  get parentElement() { return this.parentNode instanceof Element ? this.parentNode : null; }
  get nextElementSibling() {
    const all = this.parentNode?.children ?? [];
    return all[all.indexOf(this) + 1] ?? null;
  }
  get previousElementSibling() {
    const all = this.parentNode?.children ?? [];
    return all[all.indexOf(this) - 1] ?? null;
  }

  getAttribute(name) { return this.attrs.get(name) ?? null; }
  hasAttribute(name) { return this.attrs.has(name); }
  setAttribute(name, value) {
    if (this.attrs.get(name) === String(value)) return;
    this.attrs.set(name, String(value));
    this.parentNode?.touch();
  }
  removeAttribute(name) { if (this.attrs.delete(name)) this.parentNode?.touch(); }
  toggleAttribute(name, on = !this.hasAttribute(name)) {
    if (on) this.setAttribute(name, this.getAttribute(name) ?? ''); else this.removeAttribute(name);
    return on;
  }
  get hidden() { return this.hasAttribute('hidden'); }
  set hidden(on) { this.toggleAttribute('hidden', Boolean(on)); }
  get id() { return this.getAttribute('id') ?? ''; }
  get className() { return this.getAttribute('class') ?? ''; }

  get textContent() { return this.childNodes.map((n) => n.textContent).join(''); }
  set textContent(value) {
    this.raw = null;
    this.parsed = true;
    const text = new Text(String(value));
    text.parentNode = this;
    this.nodes = value === '' ? [] : [text];
    this.touch();
  }
  get innerHTML() { return this.raw ?? this.childNodes.map((n) => n.outerHTML).join(''); }
  set innerHTML(value) {
    this.touch();
    this.raw = String(value);
    this.parsed = false;
    this.nodes = [];
  }
  get openTag() {
    return `<${this.localName}${[...this.attrs].map(([k, v]) => ` ${k}="${encodeAttr(v)}"`).join('')}>`;
  }
  get outerHTML() {
    return VOID.has(this.localName) ? this.openTag : `${this.openTag}${this.innerHTML}</${this.localName}>`;
  }

  remove() {
    if (!this.parentNode) return;
    const parent = this.parentNode;
    parent.childNodes.splice(parent.childNodes.indexOf(this), 1);
    this.parentNode = null;
    parent.touch();
  }
  insertBefore(node, before) {
    node.remove?.();
    const at = before ? this.childNodes.indexOf(before) : this.childNodes.length;
    if (at < 0) throw new Error('insertBefore: the reference is not a child');
    this.childNodes.splice(at, 0, node);
    node.parentNode = this;
    this.touch();
    return node;
  }
  append(...nodes) { for (const node of nodes) this.insertBefore(node, null); }
  prepend(node) { this.insertBefore(node, this.childNodes[0] ?? null); }
  after(node) {
    // Out first: the node to insert may be the very next sibling.
    node.remove?.();
    const all = this.parentNode.childNodes;
    this.parentNode.insertBefore(node, all[all.indexOf(this) + 1] ?? null);
  }
  before(node) { this.parentNode.insertBefore(node, this); }

  * descendants() {
    for (const child of this.children) { yield child; yield* child.descendants(); }
  }
  contains(other) {
    for (let el = other; el; el = el.parentNode) if (el === this) return true;
    return false;
  }
  matches(selector) { return selector.split(',').some((part) => matchesPath(this, part.trim().split(/\s+/))); }
  closest(selector) {
    for (let el = this; el instanceof Element; el = el.parentNode) if (el.matches(selector)) return el;
    return null;
  }
  querySelectorAll(selector) { return [...this.descendants()].filter((el) => el.matches(selector)); }
  querySelector(selector) {
    for (const el of this.descendants()) if (el.matches(selector)) return el;
    return null;
  }
  focus() { this.ownerDocument.activeElement = this; }
}

const SIMPLE = /([a-z][a-z0-9-]*|\*)|\.([\w-]+)|#([\w-]+)|\[([\w-]+)(?:([\^$*]?)="([^"]*)")?\]/gi;
function matchesOne(el, compound) {
  if (compound.replace(SIMPLE, '') !== '') throw new Error(`mini-dom has no selector ${compound}`);
  for (const [, tag, cls, id, attr, op, value] of compound.matchAll(SIMPLE)) {
    if (tag && tag !== '*' && el.localName !== tag.toLowerCase()) return false;
    if (cls && !el.classList.contains(cls)) return false;
    if (id && el.id !== id) return false;
    if (attr) {
      const has = el.getAttribute(attr);
      if (has === null) return false;
      if (value === undefined) continue;
      const ok = { '': has === value, '^': has.startsWith(value), $: has.endsWith(value), '*': has.includes(value) }[op];
      if (!ok) return false;
    }
  }
  return true;
}
function matchesPath(el, path) {
  if (!matchesOne(el, path.at(-1))) return false;
  if (path.length === 1) return true;
  const rest = path.slice(0, -1);
  for (let up = el.parentNode; up instanceof Element; up = up.parentNode) if (matchesPath(up, rest)) return true;
  return false;
}

const TOKEN = /<!--([^]*?)-->|<!doctype[^>]*>|<\/([a-z][\w:-]*)\s*>|<([a-z][\w:-]*)((?:\s+[^\s"'>/=]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'>]+))?)*)\s*(\/?)>|[^<]+|</gi;
const ATTR = /([^\s"'>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g;

function parse(html, doc) {
  const root = new Element('#root', doc);
  let open = root;
  const text = String(html);
  let match;
  const pattern = new RegExp(TOKEN.source, 'gi');   // its own lastIndex: parse can nest
  while ((match = pattern.exec(text))) {
    const [whole, comment, close, tag, attrs, selfClosed] = match;
    const add = (node) => { node.parentNode = open; open.nodes.push(node); };
    if (comment !== undefined) add(new Comment(comment));
    else if (close) {
      let up = open;
      while (up !== root && up.localName !== close.toLowerCase()) up = up.parentNode;
      if (up !== root) open = up.parentNode;
    } else if (tag) {
      const el = new Element(tag.toLowerCase(), doc);
      for (const [, name, a, b, c] of attrs.matchAll(ATTR)) el.attrs.set(name, decode(a ?? b ?? c ?? ''));
      add(el);
      if (VOID.has(el.localName) || selfClosed) continue;
      if (RAW_TEXT.has(el.localName)) {
        const end = text.toLowerCase().indexOf(`</${el.localName}`, pattern.lastIndex);
        const body = new Text(text.slice(pattern.lastIndex, end));
        body.parentNode = el;
        el.nodes.push(body);
        pattern.lastIndex = text.indexOf('>', end) + 1;
        continue;
      }
      open = el;
    } else if (!/^<!/.test(whole)) add(new Text(decode(whole)));
  }
  for (const node of root.nodes) node.parentNode = null;
  return root.nodes;
}

/** A document from an HTML file's text. */
export function createDocument(html) {
  const doc = { activeElement: null };
  const root = new Element('#document', doc);
  root.innerHTML = html;
  doc.documentElement = root.querySelector('html');
  doc.body = root.querySelector('body');
  doc.querySelector = (selector) => root.querySelector(selector);
  doc.querySelectorAll = (selector) => root.querySelectorAll(selector);
  doc.getElementById = (id) => {
    for (const el of root.descendants()) if (el.id === id) return el;
    return null;
  };
  Object.defineProperty(doc, 'title', {
    get: () => root.querySelector('title')?.textContent ?? '',
    set: (value) => { root.querySelector('title').textContent = value; },
  });
  return doc;
}
