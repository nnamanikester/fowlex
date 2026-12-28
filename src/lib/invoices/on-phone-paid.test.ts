import { describe, expect, it } from "vitest";

import { paidOnPhone, sumsWithPaidOnPhone, withPaidOnPhone } from "./on-phone";
import type { Outgoing } from "@/lib/offline/outbox";

const q = (url: string, body: Record<string, unknown>, method?: Outgoing["method"]): Outgoing => ({
  requestId: `r-${url}-${String(body.amountKobo)}`,
  url,
  body,
  label: "x",
  savedAt: "2026-12-27T09:00:00Z",
  ...(method && { method }),
});
const inv = (id: string, balanceKobo: number, status = "sent") => ({ id, paidKobo: 0, balanceKobo, status });

describe("payments waiting on this phone", () => {
  it("add up by invoice, and nothing else counts", () => {
    expect(
      paidOnPhone([
        q("/api/invoices/i1/payments", { amountKobo: 300 }),
        q("/api/invoices/i1/payments", { amountKobo: 200 }),
        q("/api/invoices/i2/payments", { amountKobo: 0 }),
        q("/api/invoices/i3/payments", { amountKobo: "x" }),
        q("/api/invoices/i4/payments/p1", { amountKobo: 50 }, "DELETE"),
        q("/api/invoices/i5/payments", { amountKobo: 50 }, "PATCH"),
        q("/api/expenses", { amountKobo: 900 }),
      ]),
    ).toEqual({ i1: 500 });
  });

  it("move what's paid and to pay at once, never past what's owed, and not on a void invoice", () => {
    const rows = withPaidOnPhone([inv("i1", 400), inv("i2", 1000), inv("i3", 1000, "void")], {
      i1: 500,
      i2: 300,
      i3: 50,
    });
    expect(rows).toEqual([
      { id: "i1", paidKobo: 400, balanceKobo: 0, status: "sent", onPhone: 400 },
      { id: "i2", paidKobo: 300, balanceKobo: 700, status: "sent", onPhone: 300 },
      { id: "i3", paidKobo: 0, balanceKobo: 1000, status: "void", onPhone: 0 },
    ]);
    expect(sumsWithPaidOnPhone({ totalKobo: 9, paidKobo: 100, balanceKobo: 1000 }, rows)).toEqual({
      totalKobo: 9,
      paidKobo: 800,
      balanceKobo: 300,
    });
    const none = withPaidOnPhone([inv("i1", 400)], {});
    expect(sumsWithPaidOnPhone({ paidKobo: 1, balanceKobo: 2 }, none)).toEqual({ paidKobo: 1, balanceKobo: 2 });
  });
});
