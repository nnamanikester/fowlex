import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { credit, hold, release, settle } from "./ledger";
import { businessWallet } from "./service";
import {
  categoryLabel,
  walletFiltersOf,
  walletOverview,
  walletPage,
  walletRange,
  walletStatement,
  walletStatementCsv,
  walletStatementPdf,
} from "./statement";
import { today as lagosToday } from "@/lib/dates";
import { WalletTransactionModel } from "@/models/wallet-transaction";
import { actor, seatActors } from "@/test/actors";
import { setupTestDb } from "@/test/db";
import { fundWallet } from "@/test/money";

setupTestDb();
beforeEach(() => vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-10T09:00:00Z") }));
afterEach(() => vi.useRealTimers());

const N = (naira: number) => naira * 100;
const NGN = { currency: "NGN" };
const ASK = { page: 1, size: 50 };

/** A wallet's history: money in last month, then this month a payment, a payout, a hold that's let go and one still held. */
async function history() {
  const owner = actor();
  await seatActors();
  vi.setSystemTime(new Date("2026-11-20T10:00:00Z"));
  await fundWallet(owner.businessId, N(100_000), "fund-1");
  vi.setSystemTime(new Date("2026-12-02T10:00:00Z"));
  const wallet = await businessWallet(owner.businessId);
  await credit(
    wallet,
    { ...NGN, amount: N(50_000), charge: N(850), category: "payment", purpose: "Payment for INV-1" },
    { reference: "pay-1" },
  );
  vi.setSystemTime(new Date("2026-12-03T10:00:00Z"));
  const out = await hold(
    wallet,
    { ...NGN, amount: N(20_000), charge: N(25), category: "payout", purpose: "To the feed mill" },
    { reference: "out-1" },
  );
  vi.setSystemTime(new Date("2026-12-04T10:00:00Z"));
  await settle(out._id);
  const failed = await hold(
    wallet,
    { ...NGN, amount: N(5_000), charge: N(10), category: "withdrawal" },
    { reference: "wd-1" },
  );
  await release(failed._id);
  vi.setSystemTime(new Date("2026-12-05T10:00:00Z"));
  await hold(wallet, { ...NGN, amount: N(1_000), charge: N(10), category: "withdrawal" }, { reference: "wd-2" });
  vi.setSystemTime(new Date("2026-12-10T09:00:00Z"));
  return owner;
}

describe("the wallet page's numbers", () => {
  it("the balance equals the last transaction's balanceAfter, and this month's money in and out", async () => {
    const owner = await history();
    const wallet = await businessWallet(owner.businessId);
    const [last] = await WalletTransactionModel.find({ walletId: wallet._id, balanceAfter: { $ne: null } })
      .sort({ settledAt: -1, _id: -1 })
      .limit(1)
      .lean();
    expect(wallet.balance).toBe(last.balanceAfter);
    const overview = await walletOverview(owner.businessId, "2026-12-10");
    expect(overview).toMatchObject({
      balance: N(100_000) + N(49_150) - N(20_025),
      held: N(1_010),
      available: N(100_000) + N(49_150) - N(20_025) - N(1_010),
      monthIn: N(49_150),
      monthOut: N(20_025),
      month: { from: "2026-12-01", to: "2026-12-10" },
    });
    const { rows: lines, total } = await walletPage(owner.businessId, {}, ASK, "2026-12-10");
    expect(total).toBe(4);
    // Newest first; held and let-go ones show, moving nothing.
    expect(lines.map((l) => [l.reference, l.status, l.net])).toEqual([
      ["wd-2", "processing", 0],
      ["wd-1", "failed", 0],
      ["out-1", "success", -N(20_025)],
      ["pay-1", "success", N(49_150)],
    ]);
    expect(lines[2].balanceAfter).toBe(wallet.balance);
  });

  it("pages the movements in the database, filtered by kind, direction and words", async () => {
    const owner = await history();
    const page = (filters: Parameters<typeof walletPage>[1], ask = ASK) =>
      walletPage(owner.businessId, filters, ask, "2026-12-10");
    const two = await page({}, { page: 2, size: 2 });
    expect(two).toMatchObject({ total: 4, page: 2, size: 2 });
    expect(two.rows.map((l) => l.reference)).toEqual(["out-1", "pay-1"]);
    expect((await page({ kind: "withdrawal" })).rows.map((l) => l.reference)).toEqual(["wd-2", "wd-1"]);
    expect((await page({ direction: "credit" })).rows.map((l) => l.reference)).toEqual(["pay-1"]);
    expect((await page({ q: "feed MILL" })).rows.map((l) => l.reference)).toEqual(["out-1"]);
    expect((await page({ q: "wd-" })).total).toBe(2);
    expect((await page({ q: "(" })).total).toBe(0);
    // Last month's money is outside these days, and inside its own.
    expect((await page({ from: "2026-11-01", to: "2026-11-30" })).rows.map((l) => l.reference)).toEqual(["fund-1"]);
    await expect(page({ direction: "up" as "credit" })).rejects.toMatchObject({ status: 400, field: "direction" });
    await expect(page({ from: "nope" })).rejects.toMatchObject({ status: 400 });
  });

  it("orders the whole match by a column either way, ties kept in one order across pages", async () => {
    const owner = await history();
    const sorted = async (sort: Parameters<typeof walletPage>[4]) =>
      (await walletPage(owner.businessId, {}, ASK, "2026-12-10", sort)).rows.map((l) => l.reference);
    expect(await sorted({ sort: "amount", dir: 1 })).toEqual(["wd-2", "wd-1", "out-1", "pay-1"]);
    expect(await sorted({ sort: "amount", dir: -1 })).toEqual(["pay-1", "out-1", "wd-1", "wd-2"]);
    // wd-1 and wd-2 both carry ₦10: the older line first, the same way every time.
    expect(await sorted({ sort: "charges", dir: 1 })).toEqual(["wd-1", "wd-2", "out-1", "pay-1"]);
    expect(await sorted({ sort: "when", dir: 1 })).toEqual(["pay-1", "out-1", "wd-1", "wd-2"]);
    expect((await sorted({ sort: "what", dir: -1 }))[0]).toBe("out-1");

    const wallet = await businessWallet(owner.businessId);
    const at = new Date("2026-12-06T10:00:00Z");
    await WalletTransactionModel.collection.insertMany(
      Array.from({ length: 30 }, (_, i) => ({
        walletId: wallet._id,
        businessId: wallet.businessId,
        currency: "NGN",
        direction: "credit",
        category: "payment",
        reference: `same-${i}`,
        status: "success",
        amount: 777,
        charge: 0,
        balanceAfter: 1,
        settledAt: at,
        createdAt: at,
        updatedAt: at,
      })),
    );
    for (const dir of [1, -1] as const) {
      const seen: string[] = [];
      for (let page = 1; page <= 5; page++)
        seen.push(
          ...(
            await walletPage(owner.businessId, {}, { page, size: 7 }, "2026-12-10", { sort: "amount", dir })
          ).rows.map((l) => l.reference),
        );
      expect(seen).toHaveLength(34);
      expect(new Set(seen).size).toBe(34);
    }
  });

  it("reads its filters from an address", () => {
    expect(
      walletFiltersOf(new URLSearchParams("from=2026-12-01&to=&kind=payout&direction=debit&q=%20mill%20")),
    ).toEqual({ from: "2026-12-01", to: undefined, kind: "payout", direction: "debit", q: "mill" });
  });

  it("opens the first page of 10,000 movements in under a second", async () => {
    const owner = actor();
    await seatActors();
    const wallet = await businessWallet(owner.businessId);
    const base = new Date("2026-12-01T00:00:00Z").getTime();
    await WalletTransactionModel.collection.insertMany(
      Array.from({ length: 10_000 }, (_, i) => ({
        walletId: wallet._id,
        businessId: wallet.businessId,
        currency: "NGN",
        direction: i % 3 ? "credit" : "debit",
        category: i % 3 ? "payment" : "payout",
        purpose: `Line ${i}`,
        reference: `line-${i}`,
        status: "success",
        amount: 1_000 + i,
        charge: 10,
        balanceAfter: i,
        settledAt: new Date(base + i * 60_000),
        createdAt: new Date(base + i * 60_000),
        updatedAt: new Date(base + i * 60_000),
      })),
    );
    await WalletTransactionModel.syncIndexes();
    const started = performance.now();
    const page = await walletPage(owner.businessId, {}, ASK, "2026-12-10");
    expect(performance.now() - started).toBeLessThan(1000);
    expect(page).toMatchObject({ total: 10_000, size: 50 });
    expect(page.rows).toHaveLength(50);
    expect(page.rows[0].reference).toBe("line-9999");
  }, 60_000);

  it("the statement's closing balance equals the wallet, with the balance at the start before it", async () => {
    const owner = await history();
    const s = await walletStatement(owner.businessId, { from: "2026-12-01", to: "2026-12-10" }, "2026-12-10");
    expect(s.closing).toBe((await businessWallet(owner.businessId)).balance);
    expect(s).toMatchObject({ opening: N(100_000), moneyIn: N(49_150), moneyOut: N(20_025) });
    expect(s.opening + s.moneyIn - s.moneyOut).toBe(s.closing);
    expect(s.lines.map((l) => l.reference)).toEqual(["pay-1", "out-1"]);
    // Days with nothing: the balance carries through. Before anything: ₦0.
    expect(await walletStatement(owner.businessId, { from: "2026-12-06", to: "2026-12-09" })).toMatchObject({
      opening: s.closing,
      closing: s.closing,
      lines: [],
    });
    expect((await walletStatement(owner.businessId, { from: "2026-01-01", to: "2026-01-31" })).closing).toBe(0);

    const csv = walletStatementCsv(s);
    expect(csv.split("\n")[0]).toContain('"Date","Type","Details"');
    expect(csv).toContain("Payment in");
    expect(csv).toContain(String((s.closing / 100).toFixed(2)));
    const pdf = await walletStatementPdf(owner.businessId, { from: "2026-12-01", to: "2026-12-10" });
    expect(pdf.filename).toBe("Wallet statement 2026-12-01 to 2026-12-10.pdf");
    expect(Buffer.from(pdf.bytes).subarray(0, 4).toString()).toBe("%PDF");
    const empty = await walletStatementPdf(owner.businessId, { from: "2026-01-01", to: "2026-01-02" });
    expect(empty.statement.lines).toEqual([]);
  });

  it("checks the days asked for, and names each kind", async () => {
    expect(walletRange({}, "2026-12-10")).toEqual({ from: "2026-12-01", to: "2026-12-10" });
    expect(() => walletRange({ from: "12/01/2026" })).toThrow("YYYY-MM-DD");
    expect(() => walletRange({ from: "2026-12-10", to: "2026-12-01" })).toThrow("comes before");
    expect(categoryLabel("withdrawal")).toBe("Withdrawal");
    expect(categoryLabel("something")).toBe("something");
    expect(lagosToday(new Date("2026-12-09T23:30:00Z"))).toBe("2026-12-10");
  });
});
