"use client";

import type { OutboxOwner } from "@/lib/offline/owner";

/*
 * The phone's own store (docs/offline.md): one per account and business, `fowlex:<account>:<business>`,
 * so one person's saves and what they last saw are never read under anyone else. It holds what's
 * waiting to send (`outbox`), files waiting with them (`files`: a receipt photo, as a blob) and what
 * was last seen (`snapshots`).
 *
 * IndexedDB where the browser has it; localStorage (files as data URLs) where it doesn't, so nothing
 * is lost on an old or locked-down browser either.
 */
export type Shelf = "outbox" | "files" | "snapshots";
const SHELVES: Shelf[] = ["outbox", "files", "snapshots"];
const PREFIX = "fowlex:";
const VERSION = 1;

/** The store's name for one person in one business. */
export const storeName = (owner: Pick<OutboxOwner, "accountId" | "businessId">) =>
  `${PREFIX}${owner.accountId}:${owner.businessId}`;

/** Who a store is for, from its name (null: not one of Fowlex's). */
export function ownerOfStore(name: string): Pick<OutboxOwner, "accountId" | "businessId"> | null {
  const m = /^fowlex:([^:]+):([^:]+)$/.exec(name);
  return m ? { accountId: m[1], businessId: m[2] } : null;
}

type Backend = {
  all<T>(store: string, shelf: Shelf): Promise<{ key: string; value: T }[]>;
  get<T>(store: string, shelf: Shelf, key: string): Promise<T | undefined>;
  put(store: string, shelf: Shelf, key: string, value: unknown): Promise<void>;
  remove(store: string, shelf: Shelf, keys: string[]): Promise<void>;
  clear(store: string, shelf: Shelf): Promise<void>;
  stores(): Promise<string[]>;
};

const asPromise = <T>(request: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

const opened = new Map<string, Promise<IDBDatabase>>();
function open(name: string): Promise<IDBDatabase> {
  let db = opened.get(name);
  if (!db) {
    db = new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open(name, VERSION);
      request.onupgradeneeded = () => {
        for (const shelf of SHELVES)
          if (!request.result.objectStoreNames.contains(shelf)) request.result.createObjectStore(shelf);
      };
      request.onsuccess = () => {
        const result = request.result;
        // Another tab deleting it (signing out): let it go, and open afresh next time.
        result.onversionchange = () => {
          result.close();
          opened.delete(name);
        };
        resolve(result);
      };
      request.onerror = () => reject(request.error);
    });
    opened.set(name, db);
    db.catch(() => opened.delete(name));
  }
  return db;
}

async function tx<T>(name: string, shelf: Shelf, mode: IDBTransactionMode, work: (s: IDBObjectStore) => Promise<T>) {
  const db = await open(name);
  const t = db.transaction(shelf, mode);
  const done = new Promise<void>((resolve, reject) => {
    t.oncomplete = () => resolve();
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  });
  const result = await work(t.objectStore(shelf));
  await done;
  return result;
}

const idb: Backend = {
  all: <T>(name: string, shelf: Shelf) =>
    tx(name, shelf, "readonly", async (s) => {
      const [keys, values] = await Promise.all([asPromise(s.getAllKeys()), asPromise(s.getAll())]);
      return keys.map((key, i) => ({ key: String(key), value: values[i] as T }));
    }),
  get: <T>(name: string, shelf: Shelf, key: string) =>
    tx(name, shelf, "readonly", (s) => asPromise(s.get(key) as IDBRequest<T | undefined>)),
  put: (name, shelf, key, value) =>
    tx(name, shelf, "readwrite", async (s) => void (await asPromise(s.put(value, key)))),
  remove: (name, shelf, keys) =>
    tx(name, shelf, "readwrite", async (s) => void (await Promise.all(keys.map((k) => asPromise(s.delete(k)))))),
  clear: (name, shelf) => tx(name, shelf, "readwrite", async (s) => void (await asPromise(s.clear()))),
  stores: async () => {
    const found = await indexedDB.databases();
    return found.map((d) => d.name ?? "").filter((n) => n.startsWith(PREFIX));
  },
};

/** The same, in localStorage: one key per shelf, its entries as one object. */
const lsKey = (name: string, shelf: Shelf) => `${name}:${shelf}`;
function lsRead(name: string, shelf: Shelf): Record<string, unknown> {
  try {
    const kept = JSON.parse(window.localStorage.getItem(lsKey(name, shelf)) ?? "{}") as unknown;
    return kept && typeof kept === "object" && !Array.isArray(kept) ? (kept as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}
function lsWrite(name: string, shelf: Shelf, entries: Record<string, unknown>) {
  if (Object.keys(entries).length) window.localStorage.setItem(lsKey(name, shelf), JSON.stringify(entries));
  else window.localStorage.removeItem(lsKey(name, shelf));
}
const local: Backend = {
  all: async <T>(name: string, shelf: Shelf) =>
    Object.entries(lsRead(name, shelf)).map(([key, value]) => ({ key, value: value as T })),
  get: async <T>(name: string, shelf: Shelf, key: string) => lsRead(name, shelf)[key] as T | undefined,
  put: async (name, shelf, key, value) => {
    lsWrite(name, shelf, { ...lsRead(name, shelf), [key]: value });
  },
  remove: async (name, shelf, keys) => {
    const entries = lsRead(name, shelf);
    for (const k of keys) delete entries[k];
    lsWrite(name, shelf, entries);
  },
  clear: async (name, shelf) => lsWrite(name, shelf, {}),
  stores: async () => {
    const names = new Set<string>();
    for (let i = 0; i < window.localStorage.length; i++) {
      const key = window.localStorage.key(i) ?? "";
      const m = /^(fowlex:[^:]+:[^:]+):(outbox|files|snapshots)$/.exec(key);
      if (m) names.add(m[1]);
    }
    return [...names];
  },
};

/** IndexedDB when the browser has it (with a list of its stores), else localStorage. */
export const backend = (): Backend =>
  typeof indexedDB !== "undefined" && typeof indexedDB.databases === "function" ? idb : local;

/** Whether the store keeps a file's bytes as they are (else it's kept as a data URL). */
export const keepsFiles = () => backend() === idb;

/** Every Fowlex store on this phone (each person in each business who used it). */
export const storesOnPhone = () => backend().stores();

/** Forgets the open connections (tests start each with a fresh browser). */
export function closeStores() {
  for (const db of opened.values()) void db.then((d) => d.close()).catch(() => undefined);
  opened.clear();
}
