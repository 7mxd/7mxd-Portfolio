/** Typing straight into the page.
 *
 *  The element in the frame becomes editable and holds plain text only. What it
 *  is worth, letter by letter, is the text session's business (admin/edits.js);
 *  this looks after the caret, pasting, and the keys that end it. */

/** The place in the text a press landed on. */
function caretAt(doc, { x, y }) {
  const at = doc.caretPositionFromPoint?.(x, y);
  if (at) return [at.offsetNode, at.offset];
  const range = doc.caretRangeFromPoint?.(x, y);
  return range ? [range.startContainer, range.startOffset] : null;
}

/** Can this element be typed into where it stands? A label drawn along a curve
 *  cannot; the panel has a field for it. */
export const canType = (el) => Boolean(el) && el.namespaceURI === 'http://www.w3.org/1999/xhtml';

/** `onEnd(result, how)` is called once, with what the session decided. `how` is
 *  'enter', 'escape' or 'left'. */
export function startTyping(el, session, { point, dir, onInput, onEnd }) {
  const doc = el.ownerDocument;
  const win = doc.defaultView;
  const caret = point && caretAt(doc, point);
  const offset = caret && el.contains(caret[0]) && caret[0].nodeType === 3 && el.textContent === session.text ? caret[1] : null;
  const before = { style: el.getAttribute('style'), dir: el.getAttribute('dir') };

  el.textContent = session.text;
  el.setAttribute('contenteditable', 'plaintext-only');
  if (el.contentEditable !== 'plaintext-only') el.setAttribute('contenteditable', 'true');
  el.setAttribute('role', 'textbox');
  el.style.whiteSpace = 'pre-wrap';
  el.style.outline = 'none';
  el.style.cursor = 'text';
  // An empty element has no width to put a caret in.
  el.style.minWidth = '1ch';
  if (win.getComputedStyle(el).display === 'inline') el.style.display = 'inline-block';
  if (dir) el.setAttribute('dir', dir);
  el.focus({ preventScroll: true });

  const selection = win.getSelection();
  const range = doc.createRange();
  if (offset !== null && el.firstChild) range.setStart(el.firstChild, Math.min(offset, el.firstChild.length));
  else range.selectNodeContents(el);
  range.collapse(offset !== null);
  if (offset === null) range.collapse(false);
  selection.removeAllRanges();
  selection.addRange(range);

  let open = true;
  const events = new AbortController();
  const on = (type, handler) => el.addEventListener(type, handler, { signal: events.signal });

  function end(how) {
    if (!open) return null;
    open = false;
    events.abort();
    const result = how === 'escape' ? (session.cancel(), { changed: false }) : session.commit();
    for (const name of ['contenteditable', 'role']) el.removeAttribute(name);
    for (const [name, value] of Object.entries(before)) {
      if (value === null) el.removeAttribute(name);
      else el.setAttribute(name, value);
    }
    selection.removeAllRanges();
    onEnd(result, how);
    return result;
  }
  function insert(text) {
    if (!selection.rangeCount) return;
    const place = selection.getRangeAt(0);
    place.deleteContents();
    const node = doc.createTextNode(text.replace(/\r\n?|\n/g, ' '));
    place.insertNode(node);
    place.setStartAfter(node);
    place.collapse(true);
    selection.removeAllRanges();
    selection.addRange(place);
    changed();
  }
  function changed() {
    session.input(el.textContent);
    onInput?.(session.text);
  }

  on('input', changed);
  on('paste', (event) => { event.preventDefault(); insert(event.clipboardData?.getData('text/plain') ?? ''); });
  on('drop', (event) => { event.preventDefault(); insert(event.dataTransfer?.getData('text/plain') ?? ''); });
  on('keydown', (event) => {
    if (event.isComposing) return;
    if (event.key === 'Enter') { event.preventDefault(); event.stopPropagation(); end('enter'); }
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); end('escape'); }
  });
  on('blur', () => end('left'));
  return { el, session, end, get open() { return open; } };
}
