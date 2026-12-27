import type { Outgoing } from "@/lib/offline/outbox";

/*
 * Selling with no signal (docs/offline.md, "Customers, sales and orders"): what's sold on this phone
 * and waiting to send comes off what's for sale at once, as "about" until the server agrees; the
 * server checks again, and a refusal says what's really left.
 */
export const QUICK = "/api/sales/quick";
export const ORDERS = "/api/sales";

const count = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : 0);
const posted = (q: Outgoing, url: string) => q.url === url && (q.method ?? "POST") === "POST";

/** Birds, trays and chicks sold on this phone and waiting to send (Sell now, or an order for today or before). */
export function soldOnPhone(queued: Outgoing[], today: string) {
  let birds = 0;
  let trays = 0;
  let chicks = 0;
  const byBatch: Record<string, number> = {};
  const take = (batchId: unknown, n: number) => {
    if (typeof batchId === "string" && batchId) byBatch[batchId] = (byBatch[batchId] ?? 0) + n;
    else byBatch[""] = (byBatch[""] ?? 0) + n;
    birds += n;
  };
  for (const q of queued) {
    if (posted(q, QUICK)) {
      take(q.body.batchId, count(q.body.birds));
      trays += count(q.body.trays);
      chicks += count(q.body.chicks);
    } else if (posted(q, ORDERS) && (typeof q.body.deliveryDate !== "string" || q.body.deliveryDate <= today)) {
      for (const l of Array.isArray(q.body.lines) ? (q.body.lines as Record<string, unknown>[]) : [])
        take(l.batchId, count(l.birds));
      for (const l of Array.isArray(q.body.eggLines) ? (q.body.eggLines as Record<string, unknown>[]) : [])
        trays += count(l.trays);
      for (const l of Array.isArray(q.body.chickLines) ? (q.body.chickLines as Record<string, unknown>[]) : [])
        chicks += count(l.chicks);
    }
  }
  return { birds, trays, chicks, byBatch };
}

/**
 * What's left to sell once what's sold on this phone comes off: each batch less its own, then what
 * was sold from no batch in particular, oldest first (as the server takes them).
 */
export function lessSoldOnPhone<B extends { id: string; free: number }>(
  batches: B[],
  stock: { trays: number; chicks: number },
  queued: Outgoing[],
  today: string,
) {
  const sold = soldOnPhone(queued, today);
  let any = sold.byBatch[""] ?? 0;
  const left = batches.map((b) => {
    let free = Math.max(0, b.free - (sold.byBatch[b.id] ?? 0));
    const n = Math.min(any, free);
    free -= n;
    any -= n;
    return { ...b, free };
  });
  return {
    batches: left,
    trays: Math.max(0, stock.trays - sold.trays),
    chicks: Math.max(0, stock.chicks - sold.chicks),
    /** Something waiting on this phone changed these: they're "about". */
    about: sold.birds + sold.trays + sold.chicks > 0,
  };
}

/** Orders booked on this phone and waiting to send: their number comes when they land. */
export function ordersOnPhone(queued: Outgoing[]) {
  return queued.filter((q) => posted(q, ORDERS) || posted(q, QUICK));
}
