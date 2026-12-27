import { describe, expect, it } from "vitest";

import { onHandAfter, waitingMoves, withWaiting } from "./on-phone";
import type { Outgoing } from "@/lib/offline/outbox";

const q = (url: string, body: Record<string, unknown>, more: Partial<Outgoing> = {}): Outgoing => ({
  requestId: `r-${url}-${JSON.stringify(body)}`,
  url,
  body,
  label: "x",
  savedAt: "2026-12-27T09:00:00Z",
  ...more,
});

describe("stock waiting on this phone", () => {
  const queued = [
    q("/api/inventory/movements", { itemId: "feed", type: "usage", quantity: 2 }),
    q("/api/inventory/transfers", { itemId: "feed", quantity: 1, toFarmId: "f2" }),
    q("/api/inventory/movements", { itemId: "virkon", type: "opening", quantity: 6 }),
    q("/api/inventory/counts", { lines: [{ itemId: "shavings", counted: 3 }, { itemId: 9 }] }),
    q("/api/inventory/movements", { itemId: "feed", type: "count", counted: 5 }),
    q("/api/inventory/movements/m1", {}, { method: "DELETE" }),
    q("/api/expenses", { itemId: "feed", quantity: 9 }),
    q("/api/inventory/movements", { itemId: "feed", type: "usage", quantity: "x" }),
  ];

  it("reads each use, move, opening and count, and nothing else", () => {
    expect(waitingMoves(queued).map((m) => [m.itemId, m.kind === "count" ? `=${m.counted}` : m.quantity])).toEqual([
      ["feed", -2],
      ["feed", -1],
      ["virkon", 6],
      ["shavings", "=3"],
      ["feed", "=5"],
    ]);
  });

  it("works out what's on hand once they land: a count sets it, the rest add up", () => {
    const feed = waitingMoves(queued).filter((m) => m.itemId === "feed");
    expect(onHandAfter(10, feed)).toBe(5);
    expect(onHandAfter(10, feed.slice(0, 2))).toBe(7);
  });

  it("marks the items it changes, and leaves the rest as they were", () => {
    const items = [
      { id: "feed", onHand: 10 },
      { id: "litter", onHand: 4 },
    ];
    expect(withWaiting(items, queued)).toEqual([
      { id: "feed", onHand: 5, onPhone: true },
      { id: "litter", onHand: 4 },
    ]);
    expect(withWaiting(items, [])).toBe(items);
  });
});
