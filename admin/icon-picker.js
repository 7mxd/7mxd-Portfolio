/** Choosing the picture on a link. */
import { ICON_NAMES, automaticIcon, iconMarkup } from '../js/render.js';
import { uploadRule } from './lib.js';
import { el, glyph, newId } from './ui.js';

export const ICON_LABELS = { mail: 'Email', linkedin: 'LinkedIn', github: 'GitHub', globe: 'Website', apple: 'App Store',
  android: 'Google Play', doc: 'Document', window: 'App window', down: 'Down arrow', external: 'Outside link' };
const ORDER = ['apple', 'android', 'github', 'linkedin', 'globe', 'mail', 'doc', 'window', 'external'];
const NAMES = [...ORDER, ...ICON_NAMES.filter((name) => !ORDER.includes(name))];
/** How many show before "All icons" on a small screen. */
const FIRST = 4;

/** "Automatic (GitHub)", for a saved choice or for none. */
export function iconWords(value, url, { kind, usual } = {}) {
  if (value === 'none') return 'No icon';
  if (ICON_LABELS[value]) return ICON_LABELS[value];
  if (value) return 'Your own';
  return `Automatic (${usual ?? ICON_LABELS[automaticIcon(url, kind)] ?? 'none'})`;
}

/** `value` is undefined for Automatic, 'none', a name, or the path of an
 *  uploaded one. `show(img)` points an image at a file that is only held. */
export function createIconPicker(doc, { value, url, kind, usual, key, onPick, onUpload, show }) {
  const group = newId('icon');
  const uploaded = value && value !== 'none' && !ICON_LABELS[value] ? value : null;
  const chosen = uploaded ?? (ICON_LABELS[value] ? value : value === 'none' ? 'none' : '');
  const tile = (choice, label, picture) => {
    const input = el(doc, 'input', { type: 'radio', name: group, value: choice, class: 'icon-radio', key: `${key}|${choice}` });
    input.checked = choice === chosen;
    input.addEventListener('change', () => onPick(choice === '' ? undefined : choice));
    return el(doc, 'label', { class: 'icon-tile', title: label }, [input,
      el(doc, 'span', { class: 'icon-picture', html: picture, 'aria-hidden': 'true' }), el(doc, 'span', { class: 'icon-name', text: label })]);
  };
  const tiles = [
    tile('', 'Automatic', glyph('automatic')),
    tile('none', 'No icon', glyph('none')),
    ...NAMES.map((name) => tile(name, ICON_LABELS[name] ?? name, iconMarkup(name))),
  ];
  // On a small screen the first few and the chosen one, then the rest.
  tiles.forEach((t, i) => { if (i > FIRST && !t.firstChild.checked) t.dataset.rest = ''; });
  if (tiles[1] && !tiles[1].firstChild.checked) tiles[1].dataset.rest = '';

  const grid = el(doc, 'div', { class: 'icon-grid', role: 'radiogroup', 'aria-label': 'Icon' }, tiles);
  if (uploaded) {
    // On both backgrounds: an icon drawn for one of them can vanish on the other.
    const both = tile(uploaded, 'Your own', '');
    both.querySelector('.icon-picture').append(...['light', 'dark'].map((theme) => {
      const img = el(doc, 'img', { src: `/${uploaded.replace(/^\//, '')}`, alt: '' });
      show(img);
      return el(doc, 'span', { class: 'icon-swatch', 'data-theme': theme }, img);
    }));
    grid.append(both);
  }
  const file = el(doc, 'input', { type: 'file', accept: uploadRule('icon').accept, hidden: true });
  const upload = el(doc, 'button', { type: 'button', class: 'icon-tile icon-upload', key: `${key}|upload`, onclick: () => file.click(), 'data-rest': '' }, [
    el(doc, 'span', { class: 'icon-picture', html: glyph('upload') }), el(doc, 'span', { class: 'icon-name', text: 'Upload…' })]);
  file.addEventListener('change', () => { if (file.files[0]) onUpload(file.files[0]); });
  const all = el(doc, 'button', { type: 'button', class: 'icon-tile icon-all', 'aria-expanded': 'false', key: `${key}|all`, onclick: () => {
    grid.dataset.open = '';
    all.remove();
    grid.querySelector('[data-rest] input')?.focus();
  } }, [el(doc, 'span', { class: 'icon-picture', html: glyph('more') }), el(doc, 'span', { class: 'icon-name', text: 'All icons' })]);
  grid.append(upload, all);
  const resolved = el(doc, 'p', { class: 'field-note', hidden: chosen !== '',
    text: `${iconWords(undefined, url, { kind, usual })}${usual ? '' : '. It follows the address.'}` });
  return el(doc, 'div', { class: 'icon-picker' }, [grid, file, resolved]);
}
