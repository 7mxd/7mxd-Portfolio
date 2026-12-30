import { validateUpload, sanitizeFilename, uploadRule } from './lib.js';

// Every photograph on the site is one of these; every logo is a PNG and any
// future icon can be an SVG. Route those two through admin/photos.js instead,
// which resizes, uprights, and derives the five fields a photograph needs.
const PHOTO_TYPES = ['image/jpeg', 'image/heic', 'image/heif'];

// Shown to whoever pressed Upload on a field that is not the photograph
// itself — most often the small version, which is derived, not chosen. It used
// to name admin/photos.js, a file the person reading it will never open; what
// they need to know is which button to press instead and what happens when
// they do.
const PHOTO_ELSEWHERE = 'Photographs are added on the "Photograph (large)" '
  + 'field. Choosing one there fills in the small version, the width and the '
  + 'height automatically — they are not typed in by hand.';

export function readFileBase64(file) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(',')[1]);
    r.onerror = reject; r.readAsDataURL(file);
  });
}
/** `accept` is the field's own declared filter (admin/schema.js), which
 *  decides what this will take: images everywhere, and a PDF on the one field
 *  that asks for one. A photograph is still routed away first — attachPhoto
 *  resizes, uprights and derives five fields, and none of that applies here. */
export async function pickAndUpload(client, file, accept) {
  const { folder = 'assets/' } = uploadRule(accept);
  const isIcon = accept === 'icon';
  if (PHOTO_TYPES.includes(file.type) && !isIcon) {
    throw new Error(PHOTO_ELSEWHERE);
  }
  const v = validateUpload({ type: file.type, size: file.size }, accept);
  if (!v.ok) throw new Error(v.error);
  const base64 = await readFileBase64(file);
  const name = sanitizeFilename(file.name);
  // Two pictures called icon.png are two pictures. The one already there may be
  // drawn somewhere else, so a second one is numbered, not written over it. A
  // PDF keeps its name: people have been sent the address of the CV.
  const isPdf = file.type === 'application/pdf';
  const path = isPdf ? folder + name : await freePath(client, folder, name);
  // A read that fails stops this. Without the version of the file that is
  // there, publishing could only ever end in a conflict.
  const { sha } = isPdf ? await client.getFile(path) : { sha: null };
  await client.putBinary(path, base64, sha ?? null, 'admin: upload ' + path.slice(folder.length));
  return path;
}

const MAX_NAMES = 50;
async function freePath(client, folder, name) {
  const dot = name.lastIndexOf('.');
  const base = (dot > 0 ? name.slice(0, dot) : dot === 0 ? '' : name) || 'icon';
  const ext = dot >= 0 ? name.slice(dot) : '';
  for (let n = 1; n <= MAX_NAMES; n++) {
    const path = `${folder}${base}${n > 1 ? `-${n}` : ''}${ext}`;
    if (!(await client.getFile(path)).sha) return path;
  }
  throw new Error(`Too many files called ${name}. Rename this one and try again.`);
}
