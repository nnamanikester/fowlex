import { FARM_DAYS } from "@/lib/logs/farm-day/rules";
import type { Outgoing } from "@/lib/offline/outbox";
import type { Need } from "@/lib/today/service";

/*
 * Today on a phone with no signal (docs/offline.md, "Today and the Overview"): a task done from
 * Today is that area's own flow, kept on the phone like any other save, so its row ticks at once,
 * "On this phone", until it sends and the server agrees.
 */

/** How much of a need is done by saves waiting on this phone (null: it can't be done that way). */
export function doneOnPhone(need: Need, queued: Outgoing[]) {
  const on = need.onPhone;
  if (!on?.batchIds.length) return null;
  // The farm's day waiting on this phone covers every batch at once.
  if (queued.some((q) => q.url === FARM_DAYS && (q.method ?? "POST") === "POST" && q.body.date === on.date))
    return { done: on.batchIds.length, of: on.batchIds.length };
  const done = on.batchIds.filter((id) =>
    queued.some(
      (q) => q.url === on.url && (q.method ?? "POST") === "POST" && q.body.batchId === id && q.body.date === on.date,
    ),
  ).length;
  return { done, of: on.batchIds.length };
}

/** A need with low stock in it: how much of each item is waiting on this phone to come off the store. */
export function usedOnPhone(queued: Outgoing[]) {
  const used: Record<string, number> = {};
  for (const q of queued) {
    if (q.url !== "/api/inventory/movements" || q.body.type !== "usage") continue;
    const id = q.body.itemId;
    const n = q.body.quantity;
    if (typeof id === "string" && typeof n === "number") used[id] = (used[id] ?? 0) + n;
  }
  return used;
}

/** The batches whose chicks were picked up on this phone, waiting to send. */
export function pickedUpOnPhone(queued: Outgoing[]) {
  return new Set(
    queued.flatMap((q) => {
      const m = /^\/api\/batches\/([^/]+)\/pickup$/.exec(q.url);
      return m ? [m[1]] : [];
    }),
  );
}
