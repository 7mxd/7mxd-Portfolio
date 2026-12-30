/** Outlines and their labels, drawn over the page and never in it, and where
 *  the panel goes. */

const GAP = 12;
const EDGE = 8;

/** Where a panel goes beside an element: right, left, below, above, and at the
 *  edge of the stage when none of them has the room. All three are in the
 *  stage's own pixels. `side` is where it is now, kept while it still fits so
 *  the panel does not jump about while the page scrolls. */
export function placePanel({ element, panel, stage, side }) {
  const clamp = (value, size, whole) => Math.max(EDGE, Math.min(value, whole - size - EDGE));
  const row = clamp(element.y, panel.height, stage.height);
  const column = clamp(element.x, panel.width, stage.width);
  const places = {
    right: { x: element.x + element.width + GAP, y: row },
    left: { x: element.x - GAP - panel.width, y: row },
    below: { x: column, y: element.y + element.height + GAP },
    above: { x: column, y: element.y - GAP - panel.height },
  };
  const fits = ({ x, y }) => x >= EDGE && y >= EDGE
    && x + panel.width <= stage.width - EDGE && y + panel.height <= stage.height - EDGE;
  const order = [side, 'right', 'left', 'below', 'above'].filter((name) => places[name]);
  const found = order.find((name) => fits(places[name]));
  if (found) return { side: found, ...places[found] };
  // Bigger than the room around it. The corner that covers least of it.
  const x = stage.width - panel.width - EDGE;
  const covered = (y) => Math.max(0, Math.min(y + panel.height, element.y + element.height) - Math.max(y, element.y));
  const bottom = stage.height - panel.height - EDGE;
  return { side: 'dock', x: Math.max(EDGE, x), y: Math.max(EDGE, covered(EDGE) <= covered(bottom) ? EDGE : bottom) };
}

/** The part of an element with something in it. A heading's box runs the width
 *  of the column; its words do not. */
export function tightRect(el) {
  const box = el.getBoundingClientRect();
  if (box.width && box.height) {
    const style = el.ownerDocument.defaultView.getComputedStyle(el);
    const plain = el.textContent.trim() && !el.querySelector('img, svg') && parseFloat(style.borderTopWidth) === 0
      && /^(transparent|rgba\(0, 0, 0, 0\))$/.test(style.backgroundColor);
    if (!plain) return box;
  }
  const range = el.ownerDocument.createRange();
  range.selectNodeContents(el);
  const inner = range.getBoundingClientRect();
  range.detach?.();
  return inner.width && inner.height ? inner : box;
}

/** `measure()` returns `{ selected, hovered }`, each `{ rect, name }` in the
 *  stage's pixels or null, and is asked again on every frame while something
 *  is outlined: the page inside the frame scrolls without telling anyone. */
export function createOverlay(host, { measure, onFrame }) {
  const doc = host.ownerDocument;
  const make = (kind) => {
    const box = doc.createElement('div');
    box.className = `outline outline-${kind}`;
    box.hidden = true;
    const tag = doc.createElement('span');
    tag.className = 'outline-tag';
    box.append(tag);
    host.append(box);
    return { box, tag };
  };
  const boxes = { hovered: make('hover'), selected: make('selected') };
  let frame = 0;

  function draw({ box, tag }, found) {
    box.hidden = !found;
    if (!found) return;
    const { rect, name, below } = found;
    const pad = 4;
    box.style.transform = `translate(${rect.x - pad}px, ${rect.y - pad}px)`;
    box.style.width = `${rect.width + pad * 2}px`;
    box.style.height = `${rect.height + pad * 2}px`;
    if (tag.textContent !== name) tag.textContent = name;
    // Above, or below when there is no room or the line above has words in it.
    const room = rect.y > 30;
    box.dataset.tag = below || !room ? (rect.y + rect.height + 30 > host.clientHeight ? 'inside' : 'below') : 'above';
  }

  function tick() {
    frame = 0;
    const found = measure();
    draw(boxes.hovered, found.hovered);
    draw(boxes.selected, found.selected);
    onFrame?.(found);
    if (found.selected || found.hovered) wake();
  }
  function wake() {
    if (!frame) frame = doc.defaultView.requestAnimationFrame(tick);
  }
  return { wake };
}
