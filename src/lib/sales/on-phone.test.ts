import { describe, expect, it } from "vitest";

import { lessSoldOnPhone, ordersOnPhone, soldOnPhone } from "./on-phone";
import type { Outgoing } from "@/lib/offline/outbox";

const q = (url: string, body: Record<string, unknown>, method?: Outgoing["method"]): Outgoing => ({
  requestId: `r-${Math.random()}`,
  url,
  body,
  label: "Sold",
  savedAt: "2026-12-27T09:00:00Z",
  ...(method && { method }),
});
const TODAY = "2026-12-27";

describe("what's sold on this phone", () => {
  const queued = [
    q("/api/sales/quick", { birds: 10, batchId: "b2", trays: 2 }),
    q("/api/sales/quick", { birds: 30, chicks: 5 }),
    q("/api/sales", {
      deliveryDate: TODAY,
      lines: [{ batchId: "b1", birds: 4 }],
      eggLines: [{ trays: 1 }],
      chickLines: [{ chicks: 2 }],
    }),
    // Booked for later: not off what's for sale now.
    q("/api/sales", { deliveryDate: "2027-01-05", lines: [{ batchId: "b1", birds: 50 }] }),
    // A change to an order, or something else: not a sale.
    q("/api/sales/o1", { lines: [{ batchId: "b1", birds: 99 }] }, "PATCH"),
    q("/api/expenses", { birds: 9 }),
  ];

  it("adds up birds by batch, trays and chicks", () => {
    expect(soldOnPhone(queued, TODAY)).toEqual({ birds: 44, trays: 3, chicks: 7, byBatch: { b2: 10, "": 30, b1: 4 } });
    expect(soldOnPhone([q("/api/sales", { lines: "x" })], TODAY).birds).toBe(0);
  });

  it("takes it off each batch, then from any batch oldest first, never below none", () => {
    const left = lessSoldOnPhone(
      [
        { id: "b1", free: 20 },
        { id: "b2", free: 5 },
        { id: "b3", free: 40 },
      ],
      { trays: 2, chicks: 10 },
      queued,
      TODAY,
    );
    expect(left).toEqual({
      batches: [
        { id: "b1", free: 0 },
        { id: "b2", free: 0 },
        { id: "b3", free: 26 },
      ],
      trays: 0,
      chicks: 3,
      about: true,
    });
    expect(lessSoldOnPhone([{ id: "b1", free: 20 }], { trays: 0, chicks: 0 }, [], TODAY).about).toBe(false);
  });

  it("lists the sales and orders waiting to send", () => {
    expect(ordersOnPhone(queued)).toHaveLength(4);
  });
});
