// On-device storage. IndexedDB when available; an in-memory fallback otherwise
// (private browsing in some browsers, tests). Nothing here talks to a network.

const DB_VERSION = 1;
const STORES = { entries: 'id', attachments: 'id', settings: 'key' };

function openDb(name) {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(name, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      for (const [store, keyPath] of Object.entries(STORES)) {
        if (!db.objectStoreNames.contains(store)) db.createObjectStore(store, { keyPath });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
    req.onblocked = () => reject(new Error('Database blocked'));
  });
}

function run(db, store, mode, fn) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, mode);
    const req = fn(tx.objectStore(store));
    tx.oncomplete = () => resolve(req ? req.result : undefined);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error('Transaction aborted'));
  });
}

function idbStore(db, name) {
  return {
    kind: 'indexeddb',
    name,
    all: (store) => run(db, store, 'readonly', (s) => s.getAll()),
    get: (store, key) => run(db, store, 'readonly', (s) => s.get(key)),
    put: (store, value) => run(db, store, 'readwrite', (s) => s.put(value)),
    del: (store, key) => run(db, store, 'readwrite', (s) => s.delete(key)),
    clear: (store) => run(db, store, 'readwrite', (s) => s.clear()),
    async destroy() {
      db.close();
      await new Promise((resolve) => {
        const req = indexedDB.deleteDatabase(name);
        req.onsuccess = req.onerror = req.onblocked = () => resolve();
      });
    },
  };
}

export function memoryStore(name = 'memory') {
  const data = Object.fromEntries(Object.keys(STORES).map((s) => [s, new Map()]));
  const keyOf = (store, v) => v[STORES[store]];
  return {
    kind: 'memory',
    name,
    all: async (store) => [...data[store].values()],
    get: async (store, key) => data[store].get(key),
    put: async (store, value) => { data[store].set(keyOf(store, value), value); },
    del: async (store, key) => { data[store].delete(key); },
    clear: async (store) => { data[store].clear(); },
    destroy: async () => { for (const m of Object.values(data)) m.clear(); },
  };
}

export async function openStore(name = 'hours-wallet') {
  if (typeof indexedDB === 'undefined') return memoryStore(name);
  try {
    return idbStore(await openDb(name), name);
  } catch {
    return memoryStore(name);
  }
}

/** Ask the browser not to evict our data under storage pressure. Best effort. */
export async function requestPersistence() {
  try {
    if (navigator.storage && navigator.storage.persist) return await navigator.storage.persist();
  } catch {
    /* ignore */
  }
  return false;
}
