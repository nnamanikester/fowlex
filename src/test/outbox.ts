import { IDBFactory } from "fake-indexeddb";

import { type Outgoing, outboxSettled, resetOutboxForTests, type Stuck } from "@/lib/offline/outbox";
import type { OutboxOwner } from "@/lib/offline/owner";
import { backend, closeStores, storeName } from "@/lib/offline/store";

/**
 * A fresh phone for an outbox test: nothing kept, nobody signed in. With `indexedDB` it has
 * IndexedDB (fake-indexeddb); without, the outbox keeps everything in localStorage, as an old
 * browser would.
 */
export function newPhone({ indexedDB = true }: { indexedDB?: boolean } = {}) {
  resetOutboxForTests();
  closeStores();
  window.localStorage.clear();
  const g = globalThis as { indexedDB?: unknown };
  if (indexedDB) g.indexedDB = new IDBFactory();
  else delete g.indexedDB;
}

type Kept = Stuck & { state: "queued" | "failed"; seq: number };
const plain = (k: Kept) => {
  const rest: Partial<Kept> = { ...k };
  delete rest.state;
  delete rest.seq;
  return rest;
};

/** What's kept on the phone for this person (waiting, then refused), once every write is done. */
export async function keptFor(who: Pick<OutboxOwner, "accountId" | "businessId">) {
  await outboxSettled();
  const all = (await backend().all<Kept>(storeName(who), "outbox")).map((e) => e.value).sort((a, b) => a.seq - b.seq);
  return {
    queued: all.filter((k) => k.state === "queued").map(plain) as Outgoing[],
    failed: all.filter((k) => k.state === "failed").map(plain) as Stuck[],
  };
}
