"use client";

import type { Outgoing, Stuck } from "@/lib/offline/outbox";
import type { OutboxOwner } from "@/lib/offline/owner";

/*
 * Saves kept by older versions of the outbox, in localStorage (`fowlex_outbox`, its refusals, and
 * the daily log's own from before that), and saves made on a page before it knew who's signed in.
 * Each person's move to their own store once, when they're signed in here; anyone else's stay for
 * them; saves from before the outbox kept who made them can't be matched to anyone and are dropped,
 * listed once so they can be recorded again.
 */
const KEY = "fowlex_outbox";
const FAILED = "fowlex_outbox_failed";
const OLD_LOGS = "fowlex_log_outbox";
const OLD_LOGS_FAILED = "fowlex_log_outbox_failed";

/** Saves this page made before it knew who's signed in: theirs, stamped once it does. */
const unstamped = new Set<string>();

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
    if (items.length) window.localStorage.setItem(key, JSON.stringify(items));
    else window.localStorage.removeItem(key);
  } catch {
    // Storage blocked: left as it is.
  }
}

const unowned = (q: Outgoing) => !q.accountId || !q.businessId;

/** A save made before the page knew who's signed in: kept in localStorage until it does. */
export function keepUnowned(item: Outgoing) {
  unstamped.add(item.requestId);
  write(KEY, [
    ...read<Outgoing>(KEY).filter((q) => q.requestId !== item.requestId),
    { ...item, accountId: undefined, businessId: undefined },
  ]);
}

export type Legacy = { mine: (Outgoing | Stuck)[]; dropped: Outgoing[] };

/** Takes this person's old saves out of localStorage (to go into their store), and drops the unowned. */
export function adoptOldSaves(who: OutboxOwner): Legacy {
  const toLog = <T extends Omit<Outgoing, "url">>(q: T) => ({ ...q, url: "/api/logs" });
  const queued = [...read<Outgoing>(KEY), ...read<Omit<Outgoing, "url">>(OLD_LOGS).map(toLog)];
  const failed = [...read<Stuck>(FAILED), ...read<Omit<Stuck, "url">>(OLD_LOGS_FAILED).map(toLog)];
  if (!queued.length && !failed.length) return { mine: [], dropped: [] };
  const stamp = <T extends Outgoing>(q: T): T =>
    unstamped.has(q.requestId) && unowned(q)
      ? { ...q, accountId: who.accountId, businessId: who.businessId, farm: q.farm ?? who.farmId ?? null }
      : q;
  const isTheirs = (q: Outgoing) => q.accountId === who.accountId && q.businessId === who.businessId;
  const mine: (Outgoing | Stuck)[] = [];
  const dropped: Outgoing[] = [];
  const keep = <T extends Outgoing>(list: T[], wasQueued: boolean) =>
    list.map(stamp).filter((q) => {
      if (isTheirs(q)) {
        unstamped.delete(q.requestId);
        mine.push(q);
        return false;
      }
      if (unowned(q)) {
        if (wasQueued) dropped.push(q);
        return false;
      }
      return true;
    });
  write(KEY, keep(queued, true));
  write(FAILED, keep(failed, false));
  write(OLD_LOGS, []);
  write(OLD_LOGS_FAILED, []);
  return { mine, dropped };
}
