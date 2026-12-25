"use client";

import * as React from "react";

import { type AuthError, apiRequest } from "@/lib/auth/client";
import { actingFarm } from "@/lib/farms/acting";
import { NOT_THIS_SESSION, type OutboxOwner } from "@/lib/offline/owner";

/**
 * What's waiting on this phone for a signal: anything recorded with no connection (a daily log,
 * money spent, a health record, a stock count, a sale) is kept here, in localStorage, with its
 * request id, and sent when the phone is back online, on the next visit, or when someone taps
 * Send. The request id means a resend never records the same thing twice. A refusal the phone
 * can't fix (say, the day was logged from another phone) is kept as a failure to show, never
 * dropped silently.
 *
 * A phone may be shared, so each save carries who made it (the account) and where (the business,
 * and the farm): the outbox only shows, counts and sends the saves of the person and business
 * signed in now (`setOutboxOwner`, from the signed-in layout). Anyone else's wait on the phone,
 * untouched, until they sign in there again. Nothing is sent until the outbox knows who that is.
 */
export type Outgoing = {
  requestId: string;
  /** Where it goes: always a POST to the app's own API. */
  url: string;
  body: Record<string, unknown>;
  /** What it is, in a few words, for the list of what's waiting ("Spent ₦12,000 on diesel"). */
  label: string;
  savedAt: string;
  /** The farm it was recorded on, so it's sent there later too (null: the business's, or every farm in view). */
  farm?: string | null;
  /** Who saved it, and in which business. Missing only on saves from before the outbox knew. */
  accountId?: string;
  businessId?: string;
};
export type Stuck = Outgoing & { message: string };

const KEY = "fowlex_outbox";
const FAILED = "fowlex_outbox_failed";
/** The daily log's own outbox, from before everything shared one: moved over when found. */
const OLD_LOGS = "fowlex_log_outbox";
const OLD_LOGS_FAILED = "fowlex_log_outbox_failed";

function read<T>(key: string): T[] {
  try {
    const items = JSON.parse(window.localStorage.getItem(key) ?? "[]") as unknown;
    return Array.isArray(items) ? (items as T[]) : [];
  } catch {
    return [];
  }
}
function write(key: string, items: unknown[]) {
  try {
    window.localStorage.setItem(key, JSON.stringify(items));
  } catch {
    // Storage full or blocked: what's waiting stays in memory for this visit.
  }
}

/** Logs left by the daily log's old outbox join the shared one. */
function migrate() {
  const remove = (key: string) => {
    try {
      window.localStorage.removeItem(key);
    } catch {
      // Nothing to remove.
    }
  };
  const toLog = (q: Omit<Outgoing, "url">) => ({ ...q, url: "/api/logs" });
  const old = read<Omit<Outgoing, "url">>(OLD_LOGS);
  const oldFailed = read<Omit<Stuck, "url">>(OLD_LOGS_FAILED);
  if (old.length) write(KEY, [...read<Outgoing>(KEY), ...old.map(toLog)]);
  if (oldFailed.length) write(FAILED, [...read<Stuck>(FAILED), ...oldFailed.map(toLog)]);
  if (window.localStorage.getItem(OLD_LOGS) !== null) remove(OLD_LOGS);
  if (window.localStorage.getItem(OLD_LOGS_FAILED) !== null) remove(OLD_LOGS_FAILED);
}

/** Who is signed in on this page: whose saves are shown and sent. Null until the layout says. */
let owner: OutboxOwner | null = null;
/** Saves made on this page before it knew who's signed in: theirs, stamped once it does. */
const unstamped = new Set<string>();

const isMine = (q: Outgoing) => !!owner && q.accountId === owner.accountId && q.businessId === owner.businessId;
/** Saved before saves said who made them: nobody can tell whose they are. */
const unowned = (q: Outgoing) => !q.accountId || !q.businessId;

/**
 * Saves from before the outbox knew who made them can't be matched to anyone: sending them under
 * whoever is signed in now could put one person's record into another's business. They're taken
 * off the phone (refusals too) and listed, once, so they can be recorded again.
 */
function dropUnowned(): Outgoing[] {
  const queued = read<Outgoing>(KEY);
  const failed = read<Stuck>(FAILED);
  const dropped = queued.filter(unowned);
  if (dropped.length)
    write(
      KEY,
      queued.filter((q) => !unowned(q)),
    );
  if (failed.some(unowned))
    write(
      FAILED,
      failed.filter((f) => !unowned(f)),
    );
  return dropped;
}

/** Stamps the saves this page made before it knew who's signed in. */
function stampUnstamped() {
  if (!owner || !unstamped.size) return;
  const stamp = <T extends Outgoing>(q: T): T =>
    unstamped.has(q.requestId) && unowned(q)
      ? { ...q, accountId: owner!.accountId, businessId: owner!.businessId, farm: q.farm ?? owner!.farmId ?? null }
      : q;
  write(KEY, read<Outgoing>(KEY).map(stamp));
  write(FAILED, read<Stuck>(FAILED).map(stamp));
  unstamped.clear();
}

type State = { queued: Outgoing[]; failed: Stuck[]; sending: boolean; dropped: Outgoing[] };
const EMPTY: State = { queued: [], failed: [], sending: false, dropped: [] };
let state: State = EMPTY;
const listeners = new Set<() => void>();
const sentListeners = new Set<(sent: Outgoing[]) => void>();

function refresh(sending = state.sending) {
  migrate();
  let dropped = state.dropped;
  if (owner) {
    stampUnstamped();
    const now = dropUnowned();
    if (now.length) dropped = [...dropped, ...now];
  }
  state = {
    queued: read<Outgoing>(KEY).filter(isMine),
    failed: read<Stuck>(FAILED).filter(isMine),
    sending,
    dropped,
  };
  for (const l of listeners) l();
}

/**
 * Who is signed in now (the signed-in layout says, and says again on switching business): only
 * their saves in that business are shown and sent from here on. Null on leaving: nothing is.
 */
export function setOutboxOwner(next: OutboxOwner | null) {
  const same =
    owner?.accountId === next?.accountId && owner?.businessId === next?.businessId && owner?.farmId === next?.farmId;
  owner = next;
  if (!next) state = { ...state, dropped: [] };
  if (same || typeof window === "undefined") return;
  refresh();
  if (next) void flushOutbox();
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

/** How many of the signed-in person's saves are still waiting on this phone (asked before signing out). */
export function waitingToSend() {
  if (typeof window === "undefined" || !owner) return 0;
  return read<Outgoing>(KEY).filter(isMine).length;
}

/** The notice about saves that couldn't be matched to anyone has been shown. */
export function forgetDropped() {
  if (!state.dropped.length) return;
  state = { ...state, dropped: [] };
  for (const l of listeners) l();
}

let busy = false;
/** Sends what's waiting, oldest first; stops at the first sign the phone is still offline. */
export async function flushOutbox() {
  if (busy || typeof window === "undefined") return;
  // No signal: nothing would get through. It goes on the `online` event instead. And nobody's
  // saves go before the outbox knows who is signed in.
  if (navigator.onLine === false || !owner) return refresh();
  busy = true;
  refresh(true);
  const sent: Outgoing[] = [];
  try {
    for (const item of read<Outgoing>(KEY)) {
      // Someone else's, or this person's in another business: it waits for them there.
      if (!owner || !isMine(item)) continue;
      try {
        await apiRequest(
          item.url,
          "POST",
          { ...item.body, requestId: item.requestId },
          { farm: item.farm ?? null, savedBy: { accountId: item.accountId!, businessId: item.businessId! } },
        );
        sent.push(item);
      } catch (e) {
        const error = e as AuthError;
        if (error.status === 0 || error.status >= 500) break; // Still offline, or the server's down: try later.
        // Signed out, or another tab signed someone else in (or switched business) since: it's
        // kept for its own person, never lost, and nothing more goes under this session.
        if (error.status === 401 || error.code === NOT_THIS_SESSION) break;
        write(FAILED, [...read<Stuck>(FAILED), { ...item, message: error.message }]);
      }
      write(
        KEY,
        read<Outgoing>(KEY).filter((q) => q.requestId !== item.requestId),
      );
    }
  } finally {
    busy = false;
    refresh(false);
    if (sent.length) for (const l of sentListeners) l(sent);
  }
}

/**
 * Keeps something to send when there's a signal (replacing one with the same request id), as the
 * signed-in person's, in their business, on the farm it was recorded on.
 */
export function enqueue(item: Outgoing) {
  // Always whoever is signed in now: a form can't say it's someone else's.
  const mine: Outgoing = owner
    ? { ...item, accountId: owner.accountId, businessId: owner.businessId, farm: item.farm ?? owner.farmId ?? null }
    : { ...item, accountId: undefined, businessId: undefined };
  if (!owner) unstamped.add(item.requestId);
  write(KEY, [...read<Outgoing>(KEY).filter((q) => q.requestId !== item.requestId), mine]);
  refresh();
}

export function dismiss(requestId: string) {
  write(
    FAILED,
    read<Stuck>(FAILED).filter((f) => !(f.requestId === requestId && isMine(f))),
  );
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
    // Read what earlier visits left, then send it; again whenever the signal comes back.
    refresh();
    void flushOutbox();
    const online = () => void flushOutbox();
    const storage = (e: StorageEvent) => (e.key === KEY || e.key === FAILED) && refresh();
    window.addEventListener("online", online);
    window.addEventListener("storage", storage);
    return () => {
      sentListeners.delete(onSentNow);
      window.removeEventListener("online", online);
      window.removeEventListener("storage", storage);
    };
  }, []);
  return { ...snapshot, enqueue, flush: flushOutbox, dismiss };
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

/**
 * Saves now if there's a signal; with none, keeps it on the phone to send later (`queued`). A
 * refusal from the server (a mistake in the form) is thrown as usual, to show by its field.
 */
export async function sendOrKeep<T>(
  url: string,
  body: Record<string, unknown>,
  { requestId, label }: { requestId: string; label: string },
): Promise<Sent<T>> {
  const keep = (): Sent<T> => {
    enqueue({ requestId, url, body, label, savedAt: new Date().toISOString(), farm: actingFarm() });
    return { queued: true };
  };
  if (typeof navigator !== "undefined" && navigator.onLine === false) return keep();
  try {
    return { queued: false, result: await apiRequest<T>(url, "POST", { ...body, requestId }) };
  } catch (e) {
    if ((e as AuthError).status === 0) return keep();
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
