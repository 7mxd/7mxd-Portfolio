import { toBase64, fromBase64 } from './lib.js';

const REPO = '7mxd/7mxd-Portfolio';
const API = `https://api.github.com/repos/${REPO}`;
const TRIES = 3;
const encodePath = (path) => path.split('/').map(encodeURIComponent).join('/');
export function contentsUrl(path) { return `${API}/contents/${encodePath(path)}`; }
export function decodeFile(resp) { return { content: fromBase64(resp.content), sha: resp.sha }; }
export function putBody({ message, contentString, sha, branch = 'main' }) {
  const body = { message, content: toBase64(contentString), branch };
  if (sha) body.sha = sha;
  return body;
}

/** An error the screen can act on: `.unauthorized` means sign in again,
 *  `.forbidden` means this account cannot write here. */
function failure(res, what, said) {
  if (res.status === 401) return Object.assign(new Error('Your sign-in has expired. Sign in again; nothing is lost.'), { unauthorized: true });
  if (res.status === 403) return Object.assign(new Error(said ? `no write access: ${said}` : 'no write access'), { forbidden: true });
  return Object.assign(new Error(`${what} failed (${res.status})${said ? `: ${said}` : ''}`), { status: res.status });
}

/** The name git gives this content, so "is it already there" needs no upload. */
async function blobSha(bytes) {
  const head = new TextEncoder().encode(`blob ${bytes.length}\0`);
  const all = new Uint8Array(head.length + bytes.length);
  all.set(head);
  all.set(bytes, head.length);
  const hash = await crypto.subtle.digest('SHA-1', all);
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function createClient({ token, fetchFn = fetch }) {
  const headers = { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json' };
  async function getFile(path) {
    const res = await fetchFn(contentsUrl(path), { headers, cache: 'no-store' });
    if (res.status === 404) return { content: null, sha: null };
    if (!res.ok) throw failure(res, `GET ${path}`);
    return decodeFile(await res.json());
  }
  async function put(path, body) {
    const res = await fetchFn(contentsUrl(path), { method:'PUT', headers:{ ...headers, 'Content-Type':'application/json' }, body: JSON.stringify(body) });
    if (res.status === 409 || res.status === 422) { const e = new Error('conflict'); e.conflict = true; throw e; }
    if (!res.ok) throw failure(res, `PUT ${path}`);
    return res.json();
  }
  function putFile(path, contentString, sha, message) { return put(path, putBody({ message, contentString, sha })); }
  function putBinary(path, base64, sha, message) {
    const body = { message, content: base64.replace(/\s/g,''), branch:'main' }; if (sha) body.sha = sha;
    return put(path, body);
  }

  // GitHub lets a browser reuse an answer for a minute, which is long enough to
  // compare a draft with a version that has already been replaced.
  async function api(method, path, body) {
    const res = await fetchFn(`${API}/${path}`, { method, cache: 'no-store',
      headers: body ? { ...headers, 'Content-Type': 'application/json' } : headers,
      ...(body && { body: JSON.stringify(body) }) });
    const answer = await res.json().catch(() => ({}));
    if (!res.ok) throw failure(res, `${method} ${path}`, answer?.message);
    return answer;
  }
  const readHead = async () => (await api('GET', 'git/ref/heads/main')).object.sha;

  /** Each path's blob as of one commit; null where there is no file. */
  async function shasAt(commit, tree, paths) {
    const listing = await api('GET', `git/trees/${tree}?recursive=1`);
    if (!listing.truncated) {
      const all = new Map(listing.tree.filter((t) => t.type === 'blob').map((t) => [t.path, t.sha]));
      return new Map(paths.map((path) => [path, all.get(path) ?? null]));
    }
    return new Map(await Promise.all(paths.map(async (path) => {
      try {
        return [path, (await api('GET', `contents/${encodePath(path)}?ref=${commit}`)).sha];
      } catch (e) {
        if (e.status === 404) return [path, null];
        throw e;
      }
    })));
  }

  /** Every file in one commit, so the site changes once and whole or not at all.
   *  `sha` is the version each file was edited from, null for a new one. If the
   *  live file is no longer that version, nothing is written and the error
   *  carries `.conflict` and `.paths`. */
  async function commitFiles({ message, files }) {
    if (!files.length) return { commit: null, shas: {} };
    const ours = await Promise.all(files.map(async ({ path, text, base64, sha }) => {
      const content = base64 === undefined ? text : base64.replace(/\s/g, '');
      const bytes = base64 === undefined ? new TextEncoder().encode(text)
        : Uint8Array.from(atob(content), (c) => c.charCodeAt(0));
      return { path, content, encoding: base64 === undefined ? 'utf-8' : 'base64', from: sha ?? null, sha: await blobSha(bytes) };
    }));
    const shas = Object.fromEntries(ours.map(({ path, sha }) => [path, sha]));
    const sent = new Set();

    for (let attempt = 1; attempt <= TRIES; attempt++) {
      const head = await readHead();
      const base = (await api('GET', `git/commits/${head}`)).tree.sha;
      const live = await shasAt(head, base, ours.map((f) => f.path));
      // Already exactly what we were going to write: an earlier try got
      // through and its answer was lost on the way back.
      const left = ours.filter((f) => live.get(f.path) !== f.sha);
      if (!left.length) return { commit: head, shas };
      const paths = left.filter((f) => live.get(f.path) !== f.from).map((f) => f.path);
      if (paths.length) {
        throw Object.assign(new Error(`Changed on the live site since this draft began: ${paths.join(', ')}`), { conflict: true, paths });
      }
      for (const { path, content, encoding, sha } of left) {
        if (sent.has(path)) continue;
        const made = await api('POST', 'git/blobs', { content, encoding });
        if (made.sha !== sha) throw new Error(`${path} did not reach GitHub whole. Nothing was published; try again.`);
        sent.add(path);
      }
      const tree = await api('POST', 'git/trees', { base_tree: base,
        tree: left.map(({ path, sha }) => ({ path, mode: '100644', type: 'blob', sha })) });
      const commit = await api('POST', 'git/commits', { message, tree: tree.sha, parents: [head] });
      try {
        await api('PATCH', 'git/refs/heads/main', { sha: commit.sha, force: false });
        return { commit: commit.sha, shas };
      } catch (e) {
        if (![409, 422].includes(e.status) || (await readHead()) === head) throw e;
      }
    }
    throw new Error('The live site kept changing while this was being published. Nothing was published; try again in a moment.');
  }
  return { getFile, putFile, putBinary, commitFiles };
}
