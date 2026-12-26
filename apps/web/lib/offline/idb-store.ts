import type { NewQueueItem, QueueItem, QueueScope, QueueStore } from "./types";

const DB_NAME = "hm-offline";
const STORE = "queue";
const VERSION = 1;

const request = <T>(req: IDBRequest<T>): Promise<T> =>
  new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("IndexedDB request failed"));
  });

const done = (tx: IDBTransaction): Promise<void> =>
  new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error("IndexedDB transaction failed"));
    tx.onabort = () => reject(tx.error ?? new Error("IndexedDB transaction aborted"));
  });

function open(factory: IDBFactory): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = factory.open(DB_NAME, VERSION);
    req.onupgradeneeded = () => {
      const store = req.result.createObjectStore(STORE, { keyPath: "key" });
      // [tenantId, userId]: one user's items at one restaurant, never anybody else's
      store.createIndex("scope", ["tenantId", "userId"]);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("IndexedDB could not be opened"));
  });
}

const bySeq = (a: QueueItem, b: QueueItem) => a.seq - b.seq;

/**
 * The queue in IndexedDB (spec 007 AC 32), plain API with no wrapper library. The database is opened per call
 * (cheap, and a closed connection never blocks a deploy's upgrade); a write is one transaction.
 */
export function createIdbStore(factory: IDBFactory): QueueStore {
  const key = (s: QueueScope) => [s.tenantId, s.userId];
  return {
    async list(scope) {
      const db = await open(factory);
      try {
        const rows = await request<QueueItem[]>(
          db.transaction(STORE).objectStore(STORE).index("scope").getAll(key(scope)),
        );
        return rows.sort(bySeq);
      } finally {
        db.close();
      }
    },

    async add(scope, item: NewQueueItem, now, max) {
      const db = await open(factory);
      try {
        const tx = db.transaction(STORE, "readwrite");
        const store = tx.objectStore(STORE);
        const rows = await request<QueueItem[]>(store.index("scope").getAll(key(scope)));
        if (rows.length >= max) {
          tx.abort();
          await done(tx).catch(() => undefined);
          return { ok: false, reason: "full" } as const;
        }
        const created: QueueItem = {
          ...item,
          tenantId: scope.tenantId,
          userId: scope.userId,
          seq: rows.reduce((m, r) => Math.max(m, r.seq), 0) + 1,
          createdAt: now,
          attempts: 0,
          state: "pending",
        };
        store.add(created);
        await done(tx);
        return { ok: true, item: created } as const;
      } finally {
        db.close();
      }
    },

    async put(item) {
      const db = await open(factory);
      try {
        const tx = db.transaction(STORE, "readwrite");
        tx.objectStore(STORE).put(item);
        await done(tx);
      } finally {
        db.close();
      }
    },

    async delete(itemKey) {
      const db = await open(factory);
      try {
        const tx = db.transaction(STORE, "readwrite");
        tx.objectStore(STORE).delete(itemKey);
        await done(tx);
      } finally {
        db.close();
      }
    },

    async clear(scope) {
      const db = await open(factory);
      try {
        const tx = db.transaction(STORE, "readwrite");
        const store = tx.objectStore(STORE);
        const keys = await request<IDBValidKey[]>(store.index("scope").getAllKeys(key(scope)));
        for (const k of keys) store.delete(k);
        await done(tx);
        return keys.length;
      } finally {
        db.close();
      }
    },
  };
}

/** The browser's store, or null when IndexedDB is missing (private mode of an old browser): nothing is queued then. */
export function browserStore(): QueueStore | null {
  try {
    return typeof indexedDB === "undefined" ? null : createIdbStore(indexedDB);
  } catch {
    return null;
  }
}
