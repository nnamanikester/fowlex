import mongoose, { Types } from "mongoose";
import { describe, expect, it } from "vitest";

import { billingBeforeLedgerMigration } from "./2026-12-25-billing-before-ledger";
import { MIGRATIONS } from "./index";
import { setupTestDb } from "@/test/db";

setupTestDb();

const run = (dryRun = false) => billingBeforeLedgerMigration.up({ dryRun, log: () => {} });
const payments = () => mongoose.connection.collection("billingpayments");
const PAID = new Date("2026-11-02T09:00:00Z");

describe("the billing-before-ledger migration", () => {
  it("is listed after the wallets migration", () => {
    const ids = MIGRATIONS.map((m) => m.id);
    expect(ids.indexOf("2026-12-25-billing-before-ledger")).toBe(ids.indexOf("2026-12-24-wallets") + 1);
  });

  it("marks earlier paid subscriptions as in the opening balance, once, posting nothing", async () => {
    const base = { businessId: new Types.ObjectId(), kind: "subscription", status: "success", postedAt: null };
    await payments().insertMany([
      { ...base, reference: "a", amountKobo: 2_500_000, paidAt: PAID },
      { ...base, reference: "b", amountKobo: 2_500_000, paidAt: null },
      { ...base, reference: "deal", amountKobo: 0, paidAt: PAID },
      { ...base, reference: "check", kind: "card_check", amountKobo: 5_000, paidAt: PAID },
      { ...base, reference: "failed", status: "failed", amountKobo: 2_500_000 },
    ]);
    expect(await run(true)).toEqual({ marked: 2 });
    expect(await payments().countDocuments({ postedAt: { $ne: null } })).toBe(0);

    expect(await run()).toEqual({ marked: 2 });
    const posted = await payments()
      .find({ postedAt: { $ne: null } })
      .toArray();
    expect(posted.map((p) => p.reference).sort()).toEqual(["a", "b"]);
    expect(posted.find((p) => p.reference === "a")?.postedAt).toEqual(PAID);
    expect(posted.find((p) => p.reference === "b")?.postedAt).toBeInstanceOf(Date);
    expect(await mongoose.connection.collection("wallettransactions").countDocuments()).toBe(0);
    expect(await run()).toEqual({ marked: 0 });
  });
});
