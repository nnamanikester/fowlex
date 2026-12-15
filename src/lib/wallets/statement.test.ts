import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { credit, hold, release, settle } from "./ledger";
import { businessWallet } from "./service";
import {
  categoryLabel,
  walletLines,
  walletOverview,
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
    const lines = await walletLines(owner.businessId, {}, "2026-12-10");
    // Newest first; held and let-go ones show, moving nothing.
    expect(lines.map((l) => [l.reference, l.status, l.net])).toEqual([
      ["wd-2", "processing", 0],
      ["wd-1", "failed", 0],
      ["out-1", "success", -N(20_025)],
      ["pay-1", "success", N(49_150)],
    ]);
    expect(lines[2].balanceAfter).toBe(wallet.balance);
  });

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
