"use client";

import * as React from "react";

import { type AuthError, apiRequest } from "@/lib/auth/client";
import { actingFarm } from "@/lib/farms/acting";
import { fileOf, forgetFiles, keepFile, type KeptFile } from "@/lib/offline/files";
import { adoptOldSaves, keepUnowned } from "@/lib/offline/legacy";
import { WHY, urlNeedsSignal } from "@/lib/offline/online-only";
import { NOT_THIS_SESSION, type OutboxOwner } from "@/lib/offline/owner";
import { backend, storeName } from "@/lib/offline/store";
import { uploadReceipt } from "@/lib/upload-client";

/**
 * What's waiting on this phone for a signal (docs/offline.md). Every save made through it is written
 * on the phone first, in the person's own store (`fowlex:<account>:<business>`, IndexedDB), then
 * sent at once when there's a signal: oldest first, one at a time, each with its request id so a
 * resend never records the same thing twice. A refusal is kept to show in plain words, never
 * dropped; only the person discards it.
 *
 * A phone may be shared: the outbox only reads, shows and sends the saves of the person and
 * business signed in now (`setOutboxOwner`, from the signed-in layout). Anyone else's stay in their
 * own store until they sign in here again. Nothing is sent until the outbox knows who that is.
 */
export type Outgoing = {
  requestId: string;
  /** Where it goes: always the app's own API. */
  url: string;
  /** POST (the default) to add, PATCH to change, DELETE to remove. */
  method?: "POST" | "PATCH" | "DELETE";
  body: Record<string, unknown>;
  /** What it is, in a few words, for the list of what's waiting ("Spent ₦12,000 on diesel"). */
  label: string;
  savedAt: string;
  /** The farm it was recorded on, so it's sent there later too (null: the business's, or every farm in view). */
  farm?: string | null;
  /** Who saved it, and in which business. Missing only on saves from before the outbox knew. */
  accountId?: string;
  businessId?: string;
  /** A change: the record's version it was made from, so a change made since elsewhere is a conflict (409 `stale`). */
  version?: number;
  /** Files kept on the phone with it (a receipt photo), uploaded just before it, into these fields. */
  files?: KeptFile[];
  /** The flow that made it and its answers: a mistake in them opens it again, filled in. */
  reopen?: { kind: string; answers: Record<string, unknown> };
  /**
   * Saves it needs to land first (a customer added in the same flow, with no signal), and the field
   * of its body that names each: it waits until they're in, and while one is refused.
   */
  after?: Needs[];
  /** It adds a customer or a supplier (by its name): what's waiting on it can use another instead. */
  adds?: { kind: "customer" | "supplier" | "item" | "house" | "person"; name: string };
};
/** A save this one waits for, and the field of this one's body holding that save's id. */
export type Needs = { requestId: string; field: string };
/** Refused by the server: its words, its code and status, and what it said about it (a conflict's saved version). */
export type Stuck = Outgoing & { message: string; code?: string; status?: number; details?: unknown };

/** As kept: waiting or refused, in the order it was saved. */
type Kept = Partial<Stuck> & Outgoing & { state: "queued" | "failed"; seq: number };
/** Why nothing is going: the business only reads until it's paid, or the session ended. */
export type Hold = "read_only" | "signed_out" | null;

let owner: OutboxOwner | null = null;
let items: Kept[] = [];
let ready: Promise<void> = Promise.resolve();
/** Writes to the phone's store, in order: awaited before sending and in tests. */
let writes: Promise<unknown> = Promise.resolve();
let counter = 0;
/** Bumped when the page starts afresh (tests), so writes left from before land nowhere. */
let generation = 0;
/** Changes made on this page so far: a read of the store that one happened during is read again. */
let edits = 0;

const isMine = (q: Outgoing) => !!owner && q.accountId === owner.accountId && q.businessId === owner.businessId;
const ordered = () => [...items].sort((a, b) => a.seq - b.seq);
const nextSeq = () => Date.now() + (counter++ % 1000) / 1000;
const REFUSAL = ["message", "code", "status", "details"] as const;
const asOutgoing = (k: Kept): Outgoing => {
  const rest: Partial<Kept> = { ...k };
  delete rest.state;
  delete rest.seq;
  for (const f of REFUSAL) delete rest[f];
  return rest as Outgoing;
};
const asStuck = (k: Kept): Stuck => {
  const rest: Partial<Kept> = { ...k };
  delete rest.state;
  delete rest.seq;
  return rest as Stuck;
};

type State = { queued: Outgoing[]; failed: Stuck[]; sending: boolean; dropped: Outgoing[]; hold: Hold };
const EMPTY: State = { queued: [], failed: [], sending: false, dropped: [], hold: null };
let state: State = EMPTY;
const listeners = new Set<() => void>();
const sentListeners = new Set<(sent: Outgoing[]) => void>();

function refresh(patch: Partial<State> = {}) {
  const now = ordered();
  state = {
    ...state,
    ...patch,
    queued: now.filter((k) => k.state === "queued").map(asOutgoing),
    failed: now.filter((k) => k.state === "failed").map(asStuck),
  };
  for (const l of listeners) l();
}

/** Another tab changed this store: read it again. */
const channel = typeof BroadcastChannel !== "undefined" ? new BroadcastChannel("fowlex-outbox") : null;

/** Saves to the phone's store, one write after another; a full or blocked store keeps it in memory. */
function persist(work: (store: string) => Promise<unknown>) {
  if (!owner) return;
  edits++;
  const store = storeName(owner);
  const phone = generation;
  writes = writes
    .then(() => (phone === generation ? work(store) : undefined))
    .then(() => channel?.postMessage({ store }))
    .catch(() => undefined);
}
const save = (k: Kept) => persist((store) => backend().put(store, "outbox", k.requestId, k));
const unsave = (ids: string[]) => persist((store) => backend().remove(store, "outbox", ids));

channel?.addEventListener("message", (e: MessageEvent<{ store?: string }>) => {
  if (owner && e.data?.store === storeName(owner)) void load(owner);
});

/** Reads this person's saves from their store, and moves over what older versions left in localStorage. */
async function load(who: OutboxOwner) {
  // This page's own writes land first, so what's read back is never older than what it holds; a
  // change made while it was being read (a save sent, a refusal kept) means reading it again.
  let kept: { key: string; value: Kept }[] = [];
  for (let tries = 0; ; tries++) {
    await writes;
    const mark = edits;
    kept = await backend()
      .all<Kept>(storeName(who), "outbox")
      .catch(() => []);
    if (mark === edits || tries >= 5) break;
  }
  if (owner?.accountId !== who.accountId || owner?.businessId !== who.businessId) return;
  const known = new Set(kept.map((k) => k.key));
  // Anything only in memory (the store was full, or saved while this was loading) stays.
  items = [...kept.map((k) => k.value), ...items.filter((k) => !known.has(k.requestId))];
  const old = adoptOldSaves(who);
  old.mine.forEach((q, i) => {
    if (items.some((k) => k.requestId === q.requestId)) return;
    const k: Kept = { ...q, state: "message" in q ? "failed" : "queued", seq: (Date.parse(q.savedAt) || 0) + i / 1000 };
    items.push(k);
    save(k);
  });
  refresh(old.dropped.length ? { dropped: [...state.dropped, ...old.dropped] } : {});
}

/**
 * Who is signed in now (the signed-in layout says, and says again on switching business): only
 * their saves in that business are shown and sent from here on. Null on leaving: nothing is.
 */
export function setOutboxOwner(next: OutboxOwner | null) {
  const sameStore = owner?.accountId === next?.accountId && owner?.businessId === next?.businessId;
  const same = sameStore && owner?.farmId === next?.farmId;
  owner = next;
  if (!next) state = { ...state, dropped: [], hold: null };
  if (same || typeof window === "undefined") return;
  if (!sameStore) {
    items = [];
    state = { ...state, hold: null };
  }
  refresh();
  if (next) ready = load(next).then(() => void flushOutbox());
}

/** Tells the outbox who is signed in on this page, for as long as it's showing. */
export function useOutboxOwner(next: OutboxOwner) {
  const { accountId, businessId, farmId = null } = next;
  React.useEffect(() => {
    setOutboxOwner({ accountId, businessId, farmId });
    return () => setOutboxOwner(null);
  }, [accountId, businessId, farmId]);
}

/** The signed-in layout's link to the outbox: renders nothing. */
export function OutboxOwnerIs(props: OutboxOwner) {
  useOutboxOwner(props);
  return null;
}

/** Who the outbox is for now (what the phone's snapshots are kept under too). */
export const outboxOwner = () => owner;

/** Once this person's saves are read from the phone, and every write so far is on it. */
export async function outboxSettled() {
  await ready;
  await writes;
}

/** How many of the signed-in person's saves are still waiting on this phone (asked before signing out). */
export function waitingToSend() {
  if (typeof window === "undefined" || !owner) return 0;
  return items.filter((k) => k.state === "queued" && isMine(k)).length;
}

/** The notice about saves that couldn't be matched to anyone has been shown. */
export function forgetDropped() {
  if (!state.dropped.length) return;
  state = { ...state, dropped: [] };
  for (const l of listeners) l();
}

/** Whether a save is still on the phone (waiting, or refused): what needs it waits. */
const onPhone = (requestId: string) => items.some((k) => k.requestId === requestId);
/** Waiting for a save that isn't in yet (it goes first), or that was refused (it waits until it's put right). */
const held = (item: Outgoing) => !!item.after?.some((d) => onPhone(d.requestId));

/** Its files go up first, each into its field; then it's kept without them, so a resend doesn't upload twice. */
async function upload(k: Kept, who: OutboxOwner): Promise<Kept> {
  if (!k.files?.length) return k;
  let body = k.body;
  for (const f of k.files) {
    const file = await fileOf(who, f);
    body = withAt(body, f.field, file ? await uploadReceipt(file) : null);
  }
  const done: Kept = { ...k, body, files: undefined };
  items = items.map((i) => (i.requestId === k.requestId ? done : i));
  save(done);
  void forgetFiles(who, k.files);
  return done;
}

/** What the server said no to, kept to show and put right. */
function refuse(k: Kept, error: AuthError) {
  const failed: Kept = {
    ...k,
    state: "failed",
    message: error.message,
    code: error.code,
    status: error.status,
    ...(error.details !== undefined && { details: error.details }),
  };
  items = items.map((i) => (i.requestId === k.requestId ? failed : i));
  save(failed);
}

let busy = false;
/** Something was kept while a send was under way: another pass when it's done. */
let again = false;
/**
 * Sends what's waiting, oldest first; stops at the first sign the phone is still offline. What
 * needs another save waits for it (`after`): sent once it's in, held while it's refused.
 */
export async function flushOutbox() {
  if (busy || typeof window === "undefined") return;
  // No signal: nothing would get through. It goes on the `online` event instead. And nobody's
  // saves go before the outbox knows who is signed in.
  if (navigator.onLine === false || !owner) return refresh();
  busy = true;
  const sent: Outgoing[] = [];
  let hold: Hold = null;
  try {
    await outboxSettled();
    refresh({ sending: true, hold: null });
    for (const first of ordered()) {
      const who = owner;
      if (!who || first.state !== "queued" || !isMine(first) || held(first)) continue;
      // Sent by another tab meanwhile.
      if (!items.some((k) => k.requestId === first.requestId && k.state === "queued")) continue;
      const method = first.method ?? "POST";
      let landed = true;
      try {
        const item = await upload(first, who);
        await apiRequest(
          item.url,
          method,
          { ...item.body, requestId: item.requestId, ...(item.version !== undefined && { version: item.version }) },
          {
            farm: item.farm ?? null,
            savedBy: { accountId: item.accountId!, businessId: item.businessId! },
            requestId: item.requestId,
          },
        );
      } catch (e) {
        const error = e as AuthError;
        if (error.status === 0 || error.status >= 500 || error.status === 429) break; // Offline, busy or down: later.
        // Signed out, or another tab signed someone else in (or switched business) since: it's
        // kept for its own person, never lost, and nothing more goes under this session.
        if (error.status === 401) {
          hold = "signed_out";
          break;
        }
        if (error.code === NOT_THIS_SESSION) break;
        // A business that only reads: everything waits until it's paid for again.
        if (error.code === "read_only") {
          hold = "read_only";
          break;
        }
        // Removing what's already gone is done; anything else is kept to show.
        landed = method === "DELETE" && error.status === 404;
        if (!landed) refuse(first, error);
      }
      if (landed) {
        sent.push(asOutgoing(first));
        items = items.filter((k) => k.requestId !== first.requestId);
        unsave([first.requestId]);
      }
      refresh();
    }
  } finally {
    busy = false;
    refresh({ sending: false, hold });
    if (sent.length) for (const l of sentListeners) l(sent);
    if (again) {
      again = false;
      void flushOutbox();
    }
  }
}

/**
 * Keeps something to send when there's a signal (replacing one with the same request id), as the
 * signed-in person's, in their business, on the farm it was recorded on.
 */
export function enqueue(item: Outgoing) {
  if (!owner) {
    // Saved before the page knows who's signed in: kept as it always was, and moved over once it does.
    keepUnowned(item);
    return refresh();
  }
  // Always whoever is signed in now: a form can't say it's someone else's.
  const mine: Kept = {
    ...item,
    accountId: owner.accountId,
    businessId: owner.businessId,
    farm: item.farm ?? owner.farmId ?? null,
    state: "queued",
    seq: items.find((k) => k.requestId === item.requestId)?.seq ?? nextSeq(),
  };
  items = [...items.filter((k) => k.requestId !== item.requestId), mine];
  save(mine);
  if (busy) again = true;
  refresh();
}

/** The body with one field set, the field named by its path ("customerId", or "lines.0.itemId"). */
export function withAt(body: Record<string, unknown>, path: string, value: unknown): Record<string, unknown> {
  const [head, ...rest] = path.split(".");
  const copy: Record<string, unknown> | unknown[] = Array.isArray(body) ? [...body] : { ...body };
  const here = (copy as Record<string, unknown>)[head];
  (copy as Record<string, unknown>)[head] = rest.length
    ? withAt((here ?? {}) as Record<string, unknown>, rest.join("."), value)
    : value;
  return copy as Record<string, unknown>;
}

/** The request id of a record added with no signal and still on the phone (a `Queued` record), if it is. */
export const queuedOf = (record: unknown) => (record as { queued?: string } | null | undefined)?.queued || undefined;

/** The saves waiting on this one (a contract waiting on the customer it's for). */
export const waitingOn = (requestId: string, queued: Outgoing[]) =>
  queued.filter((q) => q.after?.some((d) => d.requestId === requestId));

/**
 * A refused save, put right (another name, or "keep mine" over a change made elsewhere, with the
 * saved version): sent again with the same id, ahead of what waits for it, so they follow it in.
 */
export function retry(requestId: string, body: Record<string, unknown>, version?: number) {
  const stuck = items.find((k) => k.requestId === requestId && k.state === "failed" && isMine(k));
  if (!stuck) return;
  const first = Math.min(...items.map((k) => k.seq));
  const back: Kept = {
    ...asOutgoing(stuck),
    body,
    ...(version !== undefined && { version }),
    state: "queued",
    seq: first - 1,
  };
  items = items.map((k) => (k.requestId === requestId ? back : k));
  save(back);
  refresh();
  void flushOutbox();
}

/**
 * A refused add given up for a record already there (the customer of that name): what waited for it
 * uses that one instead, and goes.
 */
export function sendWithInstead(requestId: string, id: string) {
  items = items
    .filter((k) => !(k.requestId === requestId && k.state === "failed" && isMine(k)))
    .map((q) => {
      const need = q.after?.find((d) => d.requestId === requestId);
      if (!need) return q;
      const after = q.after!.filter((d) => d.requestId !== requestId);
      const moved: Kept = { ...q, body: withAt(q.body, need.field, id), after: after.length ? after : undefined };
      save(moved);
      return moved;
    });
  unsave([requestId]);
  refresh();
  void flushOutbox();
}

/**
 * Throws away one refused save, by hand: never by itself. `withWaiting` throws away what waits on it
 * too (and what waits on those), which could never send without it.
 */
export function dismiss(requestId: string, { withWaiting = false }: { withWaiting?: boolean } = {}) {
  const gone = items.find((k) => k.requestId === requestId && k.state === "failed" && isMine(k));
  if (!gone || !owner) return;
  const ids = new Set([requestId]);
  if (withWaiting)
    for (let grew = true; grew;) {
      grew = false;
      for (const k of items)
        if (!ids.has(k.requestId) && isMine(k) && k.after?.some((d) => ids.has(d.requestId))) {
          ids.add(k.requestId);
          grew = true;
        }
    }
  const dropped = items.filter((k) => ids.has(k.requestId));
  items = items.filter((k) => !ids.has(k.requestId));
  unsave([...ids]);
  for (const k of dropped) if (k.files?.length) void forgetFiles(owner, k.files);
  refresh();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** What's waiting and what failed, kept in step across the page (and other tabs). */
export function useOutbox({ onSent }: { onSent?: (sent: Outgoing[]) => void } = {}) {
  const snapshot = React.useSyncExternalStore(
    subscribe,
    () => state,
    () => EMPTY,
  );
  const sentCallback = React.useRef(onSent);
  React.useEffect(() => {
    sentCallback.current = onSent;
  }, [onSent]);
  React.useEffect(() => {
    const onSentNow = (sent: Outgoing[]) => sentCallback.current?.(sent);
    sentListeners.add(onSentNow);
    // Read what earlier visits left (and older versions kept elsewhere), then send it; again
    // whenever the signal comes back.
    if (owner) {
      const who = owner;
      ready = ready.then(() => load(who));
    }
    void flushOutbox();
    const online = () => void flushOutbox();
    window.addEventListener("online", online);
    return () => {
      sentListeners.delete(onSentNow);
      window.removeEventListener("online", online);
    };
  }, []);
  return { ...snapshot, enqueue, flush: flushOutbox, dismiss, retry, sendWithInstead };
}

const newRequestId = () =>
  typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;

/** A fresh request id for a form: kept while it's open, so a retry is the same request. */
export function useRequestId() {
  const [id, setId] = React.useState(newRequestId);
  return [id, () => setId(newRequestId())] as const;
}

export type Sent<T> = { queued: false; result: T } | { queued: true };

type KeepOptions = {
  requestId: string;
  label: string;
  /** Saves this one needs in first (a customer added offline in the same flow), each by its field. */
  after?: (Needs | null | undefined | false | "")[];
  adds?: Outgoing["adds"];
  /** The farm it's for while every farm is in view (left out: the farm in hand). */
  farm?: string | null;
  method?: Outgoing["method"];
  /** A change: the record's version it was made from. */
  version?: number;
  /** Files to upload into these fields of the body first. */
  files?: { field: string; file: File }[];
  reopen?: Outgoing["reopen"];
};

/**
 * Saves now if there's a signal; with none, keeps it on the phone to send later (`queued`). A
 * refusal from the server (a mistake in the form) is thrown as usual, to show by its field. Files
 * (a receipt photo) go up first with a signal, and are kept on the phone with it without one.
 */
export async function sendOrKeep<T>(
  url: string,
  body: Record<string, unknown>,
  options: KeepOptions,
): Promise<Sent<T>> {
  const { requestId, label, after = [], adds, farm, method = "POST", version, files = [], reopen } = options;
  // What can't wait on a phone is never kept on it: with no signal it says so instead.
  const online = urlNeedsSignal(method, url);
  if (online && typeof navigator !== "undefined" && navigator.onLine === false)
    throw { status: 0, code: "needs_signal", message: `Needs a signal. ${WHY[online]}` } satisfies AuthError;
  // What it needs that's still on this phone: it waits behind them, even with a signal.
  const needs = after.filter((d): d is Needs => !!d && onPhone(d.requestId));
  const keep = async (sendBody: Record<string, unknown>, toKeep: typeof files): Promise<Sent<T>> => {
    const who = owner;
    const kept = who ? await Promise.all(toKeep.map((f) => keepFile(who, f.field, f.file))) : [];
    enqueue({
      requestId,
      url,
      body: sendBody,
      label,
      savedAt: new Date().toISOString(),
      farm: farm === undefined ? actingFarm() : farm,
      ...(method !== "POST" && { method }),
      ...(version !== undefined && { version }),
      ...(kept.length && { files: kept }),
      ...(reopen && { reopen }),
      ...(needs.length && { after: needs }),
      ...(adds && { adds }),
    });
    if (needs.length && navigator.onLine !== false) void flushOutbox();
    return { queued: true };
  };
  if ((typeof navigator !== "undefined" && navigator.onLine === false) || needs.length) return keep(body, files);
  let sendBody = body;
  const left = [...files];
  try {
    while (left.length) {
      sendBody = withAt(sendBody, left[0].field, await uploadReceipt(left[0].file));
      left.shift();
    }
    return {
      queued: false,
      result: await apiRequest<T>(
        url,
        method,
        { ...sendBody, requestId, ...(version !== undefined && { version }) },
        { ...(farm !== undefined && { farm }), requestId },
      ),
    };
  } catch (e) {
    if ((e as AuthError).status === 0 && !online) return keep(sendBody, left);
    throw e;
  }
}

/**
 * Fetches the page afresh after a save, only when there's a signal: with none, Next falls back to
 * reloading the whole page, which fails (or shows the offline page) and loses where they were.
 */
export function refreshWhenOnline(router: { refresh: () => void }) {
  if (typeof navigator === "undefined" || navigator.onLine !== false) router.refresh();
}

/** Starts afresh (tests: a new phone). */
export function resetOutboxForTests() {
  generation++;
  owner = null;
  items = [];
  state = EMPTY;
  ready = Promise.resolve();
  writes = Promise.resolve();
  busy = false;
  again = false;
}
