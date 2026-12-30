/** Work that is not published yet: the draft in this browser, and the files
 *  waiting to go with it. */
import { fromBase64 } from './lib.js';

const DATABASE = 'portfolio-editor';
const STORE = 'drafts';

const unavailable = (cause) => Object.assign(
  new Error('This browser is not letting the draft be saved on this device.', { cause }), { unavailable: true });

function open(indexedDB) {
  return new Promise((resolve, reject) => {
    if (!indexedDB) { reject(unavailable()); return; }
    let request;
    // A private window can throw here instead of answering.
    try { request = indexedDB.open(DATABASE, 1); } catch (error) { reject(unavailable(error)); return; }
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE)) request.result.createObjectStore(STORE);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(unavailable(request.error));
  });
}

/** The saved draft: `{ savedAt, rev, base, data, shas, uploads }`. `base` is the
 *  live data it started from, without which a return could not say what changed.
 *
 *  Every save counts `rev` up by one. A save or clear that finds a higher `rev`
 *  than the one this tab knows rejects with `.stale`, and carries the other
 *  tab's work in `.draft` (null if that tab published or discarded it). Then
 *  either load() it, or pass `{ force: true }` to write over it. Everything
 *  rejects with `.unavailable` when the browser will not store anything. */
export function openDrafts({ indexedDB = globalThis.indexedDB, key = 'draft', now = Date.now } = {}) {
  let known = 0;
  let queue = Promise.resolve();
  // One at a time: a save started before the last one finished would meet its
  // own newer `rev` and take it for another tab's.
  const inTurn = (work) => {
    const result = queue.then(work);
    queue = result.catch(() => {});
    return result;
  };
  const asDraft = (record) => (record?.data ? record : null);

  async function run(mode, work) {
    const db = await open(indexedDB);
    try {
      return await new Promise((resolve, reject) => {
        const tx = db.transaction(STORE, mode);
        let result;
        let refusal;
        tx.oncomplete = () => resolve(result);
        tx.onabort = () => reject(refusal ?? unavailable(tx.error));
        tx.onerror = () => reject(refusal ?? unavailable(tx.error));
        const store = tx.objectStore(STORE);
        const read = store.get(key);
        read.onsuccess = () => {
          try { result = work(read.result, store); } catch (error) { refusal = error; tx.abort(); }
        };
      });
    } catch (error) {
      throw error.stale || error.unavailable ? error : unavailable(error);
    } finally {
      db.close();
    }
  }

  const write = (next, force) => inTurn(async () => {
    const record = await run('readwrite', (stored, store) => {
      const rev = stored?.rev ?? 0;
      if (rev > known && !force) {
        throw Object.assign(new Error('Another tab has a newer draft.'), { stale: true, draft: asDraft(stored) });
      }
      const saved = { ...next, rev: rev + 1, savedAt: now() };
      store.put(saved, key);
      return saved;
    });
    known = record.rev;
    return { rev: record.rev, savedAt: record.savedAt };
  });

  return {
    load: () => inTurn(async () => {
      const record = await run('readonly', (stored) => stored);
      known = record?.rev ?? 0;
      return asDraft(record);
    }),
    save: (draft, { force = false } = {}) => write(draft, force),
    // The count is kept when the draft goes. Starting again from one would let
    // a tab still holding the old draft look newer than the next one.
    clear: ({ force = false } = {}) => write({}, force),
  };
}

/** A client that keeps uploads in `uploads` instead of sending them, for
 *  admin/photos.js and admin/media.js to use as they use the real one.
 *  `uploads[path]` is `{ base64, sha }`, where `sha` is the live file it will
 *  replace, or null for a new one. */
export function createHeldClient(client, uploads) {
  const heldSha = (path) => `held:${path}`;
  const held = (path) => (Object.hasOwn(uploads, path) ? uploads[path] : null);
  return {
    async getFile(path) {
      const file = held(path);
      return file ? { content: fromBase64(file.base64), sha: heldSha(path) } : client.getFile(path);
    },
    async putBinary(path, base64, sha) {
      const before = held(path);
      uploads[path] = { base64: base64.replace(/\s/g, ''), sha: before ? before.sha : sha ?? null };
      return { content: { path, sha: heldSha(path) } };
    },
    putFile() { throw new Error('Data files are published from the draft, not one at a time.'); },
  };
}
