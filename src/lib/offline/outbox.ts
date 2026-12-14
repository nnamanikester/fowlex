"use client";

import * as React from "react";

import { type AuthError, apiRequest } from "@/lib/auth/client";
import { actingFarm } from "@/lib/farms/acting";

/**
 * What's waiting on this phone for a signal: anything recorded with no connection (a daily log,
 * money spent, a health record, a stock count, a sale) is kept here, in localStorage, with its
 * request id, and sent when the phone is back online, on the next visit, or when someone taps
 * Send. The request id means a resend never records the same thing twice. A refusal the phone
 * can't fix (say, the day was logged from another phone) is kept as a failure to show, never
 * dropped silently.
 */
export type Outgoing = {
  requestId: string;
  /** Where it goes: always a POST to the app's own API. */
  url: string;
  body: Record<string, unknown>;
  /** What it is, in a few words, for the list of what's waiting ("Spent ₦12,000 on diesel"). */
  label: string;
  savedAt: string;
  /** The farm it was recorded on while every farm was in view, so it's sent there later too. */
  farm?: string | null;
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

type State = { queued: Outgoing[]; failed: Stuck[]; sending: boolean };
const EMPTY: State = { queued: [], failed: [], sending: false };
let state: State = EMPTY;
const listeners = new Set<() => void>();
const sentListeners = new Set<(sent: Outgoing[]) => void>();

function refresh(sending = state.sending) {
  migrate();
  state = { queued: read<Outgoing>(KEY), failed: read<Stuck>(FAILED), sending };
  for (const l of listeners) l();
}

let busy = false;
/** Sends what's waiting, oldest first; stops at the first sign the phone is still offline. */
export async function flushOutbox() {
  if (busy || typeof window === "undefined") return;
  // No signal: nothing would get through. It goes on the `online` event instead.
  if (navigator.onLine === false) return refresh();
  busy = true;
  refresh(true);
  const sent: Outgoing[] = [];
  try {
    for (const item of read<Outgoing>(KEY)) {
      try {
        await apiRequest(item.url, "POST", { ...item.body, requestId: item.requestId }, { farm: item.farm ?? null });
        sent.push(item);
      } catch (e) {
        const error = e as AuthError;
        if (error.status === 0 || error.status >= 500) break; // Still offline, or the server's down: try later.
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

/** Keeps something to send when there's a signal (replacing one with the same request id). */
export function enqueue(item: Outgoing) {
  write(KEY, [...read<Outgoing>(KEY).filter((q) => q.requestId !== item.requestId), item]);
  refresh();
}

export function dismiss(requestId: string) {
  write(
    FAILED,
    read<Stuck>(FAILED).filter((f) => f.requestId !== requestId),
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
