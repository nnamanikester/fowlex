import type { Outgoing } from "@/lib/offline/outbox";

/*
 * Stock on a phone with no signal (docs/offline.md, "Stock, the store count and the hatchery"):
 * what's used, moved or counted here waits to send, and the store shows it at once, as "about",
 * until the server agrees. A count sets what's there; a use or a move takes some off.
 */
export type WaitingMove = {
  requestId: string;
  itemId: string;
  /** What it says in a list ("2 bags of Starter feed used"). */
  label: string;
  savedAt: string;
} & ({ kind: "change"; quantity: number } | { kind: "count"; counted: number });

const num = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

/** The stock moves waiting on this phone, oldest first, item by item. */
export function waitingMoves(queued: Outgoing[]): WaitingMove[] {
  const moves: WaitingMove[] = [];
  for (const q of queued) {
    if ((q.method ?? "POST") !== "POST") continue;
    const base = { requestId: q.requestId, label: q.label, savedAt: q.savedAt };
    const b = q.body;
    if (q.url === "/api/inventory/movements" && typeof b.itemId === "string") {
      if (b.type === "usage" && num(b.quantity))
        moves.push({ ...base, itemId: b.itemId, kind: "change", quantity: -b.quantity });
      else if (b.type === "opening" && num(b.quantity))
        moves.push({ ...base, itemId: b.itemId, kind: "change", quantity: b.quantity });
      else if (b.type === "count" && num(b.counted))
        moves.push({ ...base, itemId: b.itemId, kind: "count", counted: b.counted });
    } else if (q.url === "/api/inventory/transfers" && typeof b.itemId === "string" && num(b.quantity)) {
      moves.push({ ...base, itemId: b.itemId, kind: "change", quantity: -b.quantity });
    } else if (q.url === "/api/inventory/counts" && Array.isArray(b.lines)) {
      for (const l of b.lines as { itemId?: unknown; counted?: unknown }[])
        if (typeof l?.itemId === "string" && num(l.counted))
          moves.push({ ...base, itemId: l.itemId, kind: "count", counted: l.counted });
    }
  }
  return moves;
}

/** What's on hand once the moves waiting on this phone land: a count sets it, a use or move takes off. */
export function onHandAfter(onHand: number, moves: WaitingMove[]) {
  return moves.reduce((n, m) => Math.round((m.kind === "count" ? m.counted : n + m.quantity) * 1000) / 1000, onHand);
}

/** Items as the store would show them once what's waiting lands, marked `onPhone` (shown as "about"). */
export function withWaiting<T extends { id: string; onHand: number }>(items: T[], queued: Outgoing[]) {
  const moves = waitingMoves(queued);
  if (!moves.length) return items;
  return items.map((i) => {
    const mine = moves.filter((m) => m.itemId === i.id);
    return mine.length ? { ...i, onHand: onHandAfter(i.onHand, mine), onPhone: true } : i;
  });
}
