import type { Outgoing } from "@/lib/offline/outbox";
import { type Dose, type HealthInput, vaccinationPlan } from "./rules";

/*
 * A batch's health on a phone with no signal (docs/offline.md, "Health"): records waiting to send
 * show on the batch as "On this phone", a dose given offline is given, and what they took from the
 * store comes off it at once, as "about".
 */
export const HEALTH = "/api/health";

/** A record waiting on this phone, as the batch shows it. */
export type WaitingHealth = HealthInput & { requestId: string };

const text = (v: unknown) => (typeof v === "string" ? v : "");
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);

/** The batch's records made on this phone and waiting to send, newest first. */
export function waitingHealth(queued: Outgoing[], batchId: string): WaitingHealth[] {
  return queued
    .filter((q) => q.url === HEALTH && (q.method ?? "POST") === "POST" && q.body.batchId === batchId)
    .map((q) => ({
      requestId: q.requestId,
      batchId,
      date: text(q.body.date),
      kind: (q.body.kind as HealthInput["kind"]) ?? "medication",
      product: text(q.body.product),
      scheduleKey: typeof q.body.scheduleKey === "string" ? q.body.scheduleKey : null,
      route: text(q.body.route),
      dose: text(q.body.dose),
      givenBy: text(q.body.givenBy),
      costKobo: num(q.body.costKobo),
      itemId: typeof q.body.itemId === "string" ? q.body.itemId : null,
      quantity: typeof q.body.quantity === "number" ? q.body.quantity : null,
      withdrawalDays: num(q.body.withdrawalDays),
      notes: text(q.body.notes),
    }))
    .reverse();
}

/** The programme with the doses given on the server and on this phone (those named in `onPhone`). */
export function planOnPhone(
  batch: Parameters<typeof vaccinationPlan>[0],
  events: Pick<HealthInput, "scheduleKey" | "date">[],
  waiting: Pick<HealthInput, "scheduleKey" | "date">[],
  today: string,
): { plan: Dose[]; onPhone: Set<string> } {
  const given = new Map(events.filter((e) => e.scheduleKey).map((e) => [e.scheduleKey!, e.date]));
  const onPhone = new Set<string>();
  for (const w of waiting)
    if (w.scheduleKey && !given.has(w.scheduleKey)) {
      given.set(w.scheduleKey, w.date);
      onPhone.add(w.scheduleKey);
    }
  return { plan: vaccinationPlan(batch, given, today), onPhone };
}

/** What's taken from the store by saves waiting on this phone (health records and daily logs), by item. */
export function takenOnPhone(queued: Outgoing[]) {
  const taken: Record<string, number> = {};
  const add = (id: unknown, n: unknown) => {
    if (typeof id === "string" && typeof n === "number" && n > 0) taken[id] = (taken[id] ?? 0) + n;
  };
  for (const q of queued) {
    if ((q.method ?? "POST") !== "POST") continue;
    if (q.url === HEALTH) add(q.body.itemId, q.body.quantity);
    if (q.url === "/api/inventory/movements" && q.body.type === "usage") add(q.body.itemId, q.body.quantity);
  }
  return taken;
}

/** The store's stock less what this phone has taken, marked "about" where it has. */
export function stockOnPhone<T extends { id: string; onHand: number }>(stock: T[], taken: Record<string, number>) {
  return stock.map((s) => (taken[s.id] ? { ...s, onHand: s.onHand - taken[s.id], about: true } : s));
}
