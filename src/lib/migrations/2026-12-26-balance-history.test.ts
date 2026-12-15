import mongoose, { Types } from "mongoose";
import { describe, expect, it } from "vitest";

import { balanceHistoryMigration } from "./2026-12-26-balance-history";
import { MIGRATIONS } from "./index";
import { replay } from "@/lib/wallets/ledger";
import { setupTestDb } from "@/test/db";

setupTestDb();

const run = (dryRun = false) => balanceHistoryMigration.up({ dryRun, log: () => {} });
const db = () => mongoose.connection;

describe("the balance-history migration", () => {
  it("is listed after the billing-before-ledger migration", () => {
    const ids = MIGRATIONS.map((m) => m.id);
    expect(ids.indexOf("2026-12-26-balance-history")).toBe(ids.indexOf("2026-12-25-billing-before-ledger") + 1);
  });

  it("copies the farm's Paystack book to the platform wallet as imported history, once, moving no balance", async () => {
    const farm = new Types.ObjectId();
    const base = { businessId: farm, status: "confirmed", channel: "paystack", deletedAt: null };
    const opened = new Date("2026-09-01T08:00:00Z");
    const funded = new Date("2026-10-05T10:00:00Z");
    await db()
      .collection("balanceentries")
      .insertMany([
        {
          ...base,
          mode: "live",
          key: "opening",
          direction: "credit",
          category: "opening",
          amountKobo: 50_000_000,
          occurredAt: opened,
          description: "Paystack balance when Fowlex started keeping its book",
        },
        {
          ...base,
          mode: "live",
          key: "ledger:2",
          direction: "credit",
          category: "funding",
          amountKobo: 10_000_000,
          occurredAt: funded,
          balanceAfterKobo: 60_000_000,
          paystack: { ledgerId: "2" },
        },
        {
          ...base,
          mode: "live",
          key: "payout:x:transfer",
          direction: "debit",
          category: "transfer",
          amountKobo: 2_000_000,
          occurredAt: funded,
          counterparty: { name: "Feed mill", bankName: "GTB", accountNumber: "0123456781" },
          paystack: { reference: "fwx-exp-1", transferCode: "TRF_1" },
        },
        {
          ...base,
          mode: "simulated",
          key: "k",
          direction: "debit",
          category: "service_charge",
          amountKobo: 5_000,
          occurredAt: funded,
        },
        {
          ...base,
          mode: "live",
          key: "nil",
          direction: "credit",
          category: "opening",
          amountKobo: 0,
          occurredAt: opened,
        },
        {
          ...base,
          mode: "live",
          key: "gone",
          direction: "credit",
          category: "other",
          amountKobo: 1,
          occurredAt: opened,
          deletedAt: new Date(),
        },
      ]);

    // A dry run counts and changes nothing.
    expect(await run(true)).toEqual({ imported: 4, already: 0 });
    expect(await db().collection("wallettransactions").countDocuments()).toBe(0);
    expect(await db().collection("wallets").countDocuments()).toBe(0);

    expect(await run()).toEqual({ imported: 4, already: 0 });
    expect(await run()).toEqual({ imported: 0, already: 4 });
    expect(await run(true)).toEqual({ imported: 0, already: 4 });

    const wallets = await db().collection("wallets").find().sort({ mode: 1 }).toArray();
    expect(wallets.map((w) => [w.ownerType, w.businessId, w.mode, w.balance, w.held])).toEqual([
      ["platform", null, "live", 0, 0],
      ["platform", null, "test", 0, 0],
    ]);
    const lines = await db().collection("wallettransactions").find().sort({ createdAt: 1, amount: -1 }).toArray();
    expect(lines.map((l) => [l.mode, l.category, l.direction, l.amount, l.status])).toEqual([
      ["live", "adjustment", "credit", 50_000_000, "imported"],
      ["live", "funding", "credit", 10_000_000, "imported"],
      ["live", "payout", "debit", 2_000_000, "imported"],
      ["test", "fee", "debit", 5_000, "imported"],
    ]);
    // Their original dates, and where each came from.
    expect(lines[0].createdAt).toEqual(opened);
    expect(lines[2]).toMatchObject({
      purpose: "transfer",
      counterparty: { name: "Feed mill", accountNumber: "0123456781" },
      paystack: { reference: "fwx-exp-1", transferCode: "TRF_1" },
      details: { imported: true, fromBusinessId: String(farm), bookCategory: "transfer" },
    });
    expect(lines[1]).toMatchObject({ balanceAfter: 60_000_000, details: { ledgerId: "2" } });
    // Nothing moved: every wallet still adds up from its lines.
    expect((await replay()).every((r) => r.matches)).toBe(true);
  });
});
