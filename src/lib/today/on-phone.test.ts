import { describe, expect, it } from "vitest";

import { doneOnPhone, pickedUpOnPhone, usedOnPhone } from "./on-phone";
import type { Outgoing } from "@/lib/offline/outbox";
import type { Need } from "@/lib/today/service";

const q = (url: string, body: Record<string, unknown>, method?: Outgoing["method"]): Outgoing => ({
  requestId: `r-${Math.random()}`,
  url,
  body,
  label: "x",
  savedAt: "2026-12-27T09:00:00Z",
  ...(method && { method }),
});
const LOG: Need = {
  key: "log",
  text: "2 houses not logged today",
  href: "/log",
  onPhone: { url: "/api/logs", date: "2026-12-27", batchIds: ["b1", "b2"] },
};

describe("Today on a phone with no signal", () => {
  it("counts the houses logged on this phone today, and nothing else", () => {
    expect(doneOnPhone(LOG, [])).toEqual({ done: 0, of: 2 });
    const queued = [
      q("/api/logs", { batchId: "b1", date: "2026-12-27" }),
      q("/api/logs", { batchId: "b2", date: "2026-12-26" }),
      q("/api/logs/x", { batchId: "b2", date: "2026-12-27" }, "PATCH"),
      q("/api/logs", { batchId: "b2", date: "2026-12-27" }, "PATCH"),
    ];
    expect(doneOnPhone(LOG, queued)).toEqual({ done: 1, of: 2 });
    expect(doneOnPhone(LOG, [...queued, q("/api/logs", { batchId: "b2", date: "2026-12-27" })])).toEqual({
      done: 2,
      of: 2,
    });
    // The farm's day waiting on this phone does every batch at once; another day's doesn't.
    expect(doneOnPhone(LOG, [q("/api/logs/day", { date: "2026-12-26", batches: [] })])).toEqual({ done: 0, of: 2 });
    expect(doneOnPhone(LOG, [q("/api/logs/day", { date: "2026-12-27", batches: [] })])).toEqual({ done: 2, of: 2 });
    expect(doneOnPhone({ key: "stock", text: "x", href: "/" }, queued)).toBeNull();
    expect(doneOnPhone({ ...LOG, onPhone: { ...LOG.onPhone!, batchIds: [] } }, queued)).toBeNull();
  });

  it("adds up what's used on this phone, item by item", () => {
    expect(
      usedOnPhone([
        q("/api/inventory/movements", { itemId: "i1", type: "usage", quantity: 2 }),
        q("/api/inventory/movements", { itemId: "i1", type: "usage", quantity: 0.5 }),
        q("/api/inventory/movements", { itemId: "i2", type: "count", quantity: 9 }),
        q("/api/inventory/movements", { itemId: 3, type: "usage", quantity: 1 }),
        q("/api/expenses", { itemId: "i3", type: "usage", quantity: 1 }),
      ]),
    ).toEqual({ i1: 2.5 });
  });

  it("knows the batches picked up on this phone", () => {
    expect([...pickedUpOnPhone([q("/api/batches/b7/pickup", {}), q("/api/batches/b8", {})])]).toEqual(["b7"]);
  });
});
