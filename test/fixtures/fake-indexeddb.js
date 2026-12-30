/** The part of IndexedDB admin/draft.js uses, in memory. Everything is async,
 *  a transaction commits once nothing more is asked of it, and an aborted one
 *  changes nothing. `fail` makes it act like a browser that refuses:
 *  'open' (a private window) or 'write' (a full disk). */
export function fakeIndexedDB() {
  const disk = new Map(); // database name → Map(store → Map(key → value))
  const soon = (fn) => setTimeout(fn, 0);
  const api = { fail: null, disk };

  function request(run) {
    const req = {};
    soon(() => {
      try { req.result = run(); } catch (error) { req.error = error; req.onerror?.({ target: req }); return; }
      req.onsuccess?.({ target: req });
    });
    return req;
  }

  function connect(name) {
    const stores = disk.get(name);
    return {
      objectStoreNames: { contains: (s) => stores.has(s) },
      createObjectStore: (s) => { stores.set(s, new Map()); },
      close() {},
      transaction(storeName, mode = 'readonly') {
        const tx = {};
        const pending = [];
        let open = 0;
        let over = false;
        const settle = () => soon(() => {
          if (open || over) return;
          over = true;
          if (pending.length && api.fail === 'write') {
            tx.error = Object.assign(new Error('full'), { name: 'QuotaExceededError' });
            tx.onabort?.({ target: tx });
            return;
          }
          pending.forEach((write) => write());
          tx.oncomplete?.({ target: tx });
        });
        const ask = (run) => {
          if (over) throw Object.assign(new Error('over'), { name: 'TransactionInactiveError' });
          open += 1;
          const req = request(run);
          soon(() => { open -= 1; settle(); });
          return req;
        };
        const store = stores.get(storeName);
        tx.objectStore = () => ({
          get: (key) => ask(() => structuredClone(store.get(key))),
          put(value, key) {
            if (mode !== 'readwrite') throw new Error('read only');
            const copy = structuredClone(value);
            return ask(() => { pending.push(() => store.set(key, copy)); });
          },
        });
        tx.abort = () => { over = true; soon(() => tx.onabort?.({ target: tx })); };
        settle();
        return tx;
      },
    };
  }

  api.open = (name) => {
    const req = {};
    soon(() => {
      if (api.fail === 'open') { req.error = new Error('denied'); req.onerror?.({ target: req }); return; }
      const fresh = !disk.has(name);
      if (fresh) disk.set(name, new Map());
      req.result = connect(name);
      if (fresh) req.onupgradeneeded?.({ target: req });
      req.onsuccess?.({ target: req });
    });
    return req;
  };
  return api;
}
