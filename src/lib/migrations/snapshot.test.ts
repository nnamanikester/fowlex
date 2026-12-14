import mongoose from "mongoose";
import { describe, expect, it } from "vitest";

import { compareSnapshots, type Snapshot, takeSnapshot } from "./snapshot";
import { setupTestDb } from "@/test/db";

setupTestDb();

const db = () => mongoose.connection.db!;

describe("database snapshots", () => {
  it("counts live records and adds up the money, leaving deleted ones out", async () => {
    await db()
      .collection("invoices")
      .insertMany([
        { totalKobo: 500, paidKobo: 200, deletedAt: null },
        { totalKobo: 300, paidKobo: 0, deletedAt: new Date() },
      ]);
    await db()
      .collection("stockmovements")
      .insertMany([
        { quantity: 10, unitCostKobo: 1_800_000, deletedAt: null },
        { quantity: -2, unitCostKobo: 1_800_000, deletedAt: null },
        { quantity: 3, unitCostKobo: null, deletedAt: null },
      ]);
    const snap = await takeSnapshot(new Date("2026-12-14T09:00:00Z"));
    expect(snap.takenAt).toBe("2026-12-14T09:00:00.000Z");
    expect(snap.counts).toMatchObject({ invoices: 1, stockmovements: 3 });
    expect(snap.money).toMatchObject({ invoiced: 500, invoicesPaid: 200, payments: 0, stockValue: 14_400_000 });
    // Sorted, so two snapshots read side by side.
    expect(Object.keys(snap.counts)).toEqual([...Object.keys(snap.counts)].sort());
  });

  it("names every difference a deploy shouldn't make, and none it may", () => {
    const before: Snapshot = {
      takenAt: "a",
      counts: { invoices: 6, migrations: 2, auditlogs: 250 },
      money: { invoiced: 500, payments: 100 },
    };
    expect(
      compareSnapshots(before, { ...before, counts: { ...before.counts, migrations: 3, auditlogs: 251 } }),
    ).toEqual([]);
    expect(
      compareSnapshots(before, {
        takenAt: "b",
        counts: { invoices: 5, migrations: 1, auditlogs: 250, accounts: 3 },
        money: { invoiced: 400, payments: 100, expenses: 7 },
      }),
    ).toEqual([
      "invoices: 6 live records before, 5 after",
      "migrations: 2 live records before, 1 after",
      "invoiced: 500 kobo before, 400 after",
      "expenses: 0 kobo before, 7 after",
    ]);
  });
});
