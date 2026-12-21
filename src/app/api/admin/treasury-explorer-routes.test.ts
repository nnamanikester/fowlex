import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { GET as fees } from "./treasury/fees/route";
import { GET as ledger } from "./treasury/ledger/route";
import { GET as view } from "./treasury/route";
import type { AdminRole } from "@/lib/admin/permissions";
import { ADMIN_COOKIE, signAdminSession } from "@/lib/admin/session";
import { clearBankCache } from "@/lib/paystack/banks";
import { configureSimulator, resetSimulator } from "@/lib/paystack/simulator";
import { failedTransfers, type LedgerRow } from "@/lib/wallets/explorer";
import { credit, debit, hold, release } from "@/lib/wallets/ledger";
import { businessWallet, platformWallet } from "@/lib/wallets/service";
import { ALL_BUSINESSES } from "@/lib/tenancy/context";
import { BusinessModel } from "@/models/business";
import { WalletModel } from "@/models/wallet";
import { WalletTransactionModel } from "@/models/wallet-transaction";
import { makePlatformUser } from "@/test/admin";
import { actor, seatActors } from "@/test/actors";
import { setupTestDb } from "@/test/db";

const jar = vi.hoisted(() => new Map<string, string>());
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (name: string) => (jar.has(name) ? { name, value: jar.get(name) } : undefined) }),
  headers: async () => new Headers({ host: "admin.fowlex.com" }),
}));

setupTestDb();
process.env.JWT_SECRET = "test-secret-that-is-at-least-32-characters-long";
beforeEach(() => {
  jar.clear();
  vi.stubEnv("PAYSTACK_SECRET_KEY", "");
  vi.stubEnv("PAYSTACK_SIMULATE", "1");
  clearBankCache();
  resetSimulator();
});
afterEach(() => vi.unstubAllEnvs());

const N = (naira: number) => naira * 100;
const NG = { countryCode: "NG", currency: "NGN" };
const get = (path: string) => new Request(`https://admin.fowlex.com${path}`);

let staff = 0;
async function signInAs(role: AdminRole) {
  const user = await makePlatformUser({ role, email: `${role}${++staff}@fowlex.com` });
  jar.set(
    ADMIN_COOKIE,
    await signAdminSession({
      adminId: user.id,
      sessionVersion: user.sessionVersion,
      authTime: Math.floor(Date.now() / 1000),
    }),
  );
}

/**
 * Harbour Birds is paid ₦100,000 by a customer (Paystack keeps ₦1,500; Fowlex charges ₦500), then
 * sends ₦20,000 out (Paystack's ₦50 fee), and a ₦30,000 withdrawal Paystack refused.
 */
async function money() {
  const harbour = actor();
  await seatActors();
  await BusinessModel.updateOne({ _id: harbour.businessId }, { name: "Harbour Birds" }).setOptions(ALL_BUSINESSES);
  const platform = await platformWallet(NG);
  const wallet = await businessWallet(harbour.businessId);
  const leg = { currency: "NGN" };
  await credit(
    platform,
    { ...leg, amount: N(100_000), charge: N(1_500), category: "payment", purpose: "Invoice INV-1" },
    { reference: "pay_inv_1" },
  );
  await credit(
    wallet,
    { ...leg, amount: N(100_000), charge: N(2_000), category: "payment", purpose: "Invoice INV-1" },
    { reference: "pay_inv_1" },
  );
  await debit(
    platform,
    { ...leg, amount: N(20_000), charge: N(50), category: "payout", purpose: "Feed from Chika" },
    { reference: "po_1" },
  );
  await debit(
    wallet,
    { ...leg, amount: N(20_000), charge: N(100), category: "payout", purpose: "Feed from Chika" },
    { reference: "po_1" },
  );
  const held = await hold(
    wallet,
    { ...leg, amount: N(30_000), charge: N(100), category: "withdrawal", purpose: "To GTBank" },
    { reference: "wd_1" },
  );
  await release(held._id, { failure: "Account name didn't match" });
  return { harbour, platform: await platformWallet(NG) };
}

describe("the treasury (plan step 7.6)", () => {
  it("shows the platform wallet equal to Paystack's balance: ₦0 difference", async () => {
    const { platform } = await money();
    // Paystack holds exactly what the platform wallet says.
    configureSimulator({ balance: platform.balance });
    await signInAs("treasury");
    const shown = await (await view()).json();
    expect(shown.platformKobo).toBe(platform.balance);
    expect(shown.paystackKobo).toBe(platform.balance);
    expect(shown.differenceKobo).toBe(0);
    // Ours is the platform less what's held for businesses, shown as it is.
    expect(shown.oursKobo).toBe(shown.platformKobo - shown.heldKobo);

    // Paystack a little off: the difference is shown, not hidden.
    configureSimulator({ balance: platform.balance + N(1) });
    expect((await (await view()).json()).differenceKobo).toBe(N(1));
  });

  it("searches every wallet's lines, the platform's and each business's, newest first", async () => {
    await money();
    await signInAs("read_only");
    const all = (await (await ledger(get("/api/treasury/ledger"))).json()) as {
      rows: LedgerRow[];
      next: string | null;
    };
    // The withdrawal is one line: held, then released as failed.
    expect(all.rows).toHaveLength(5);
    expect(all.next).toBeNull();
    const payment = all.rows.find((r) => r.reference === "pay_inv_1" && r.owner === "business")!;
    expect(payment).toMatchObject({
      ownerName: "Harbour Birds",
      direction: "credit",
      amountKobo: N(100_000),
      chargeKobo: N(2_000),
      netKobo: N(98_000),
      category: "payment",
    });
    expect(all.rows.find((r) => r.reference === "po_1" && r.owner === "platform")).toMatchObject({
      ownerName: "Fowlex",
      netKobo: -N(20_050),
      chargeKobo: N(50),
    });

    const find = async (query: string) =>
      ((await (await ledger(get(`/api/treasury/ledger?${query}`))).json()) as { rows: LedgerRow[] }).rows;
    expect((await find("q=harbour")).every((r) => r.ownerName === "Harbour Birds")).toBe(true);
    expect((await find("q=INV-1")).map((r) => r.reference)).toEqual(["pay_inv_1", "pay_inv_1"]);
    expect((await find("owner=platform")).every((r) => r.owner === "platform")).toBe(true);
    expect((await find("category=payout")).map((r) => r.reference)).toEqual(["po_1", "po_1"]);
    expect((await find("status=failed")).map((r) => [r.reference, r.failure])).toEqual([
      ["wd_1", "Account name didn't match"],
    ]);
    // Unknown filters are ignored; search text is taken literally.
    expect(await find("owner=everyone&category=nope&status=maybe")).toHaveLength(5);
    expect(await find("q=.*")).toEqual([]);
  });

  it("names a deleted business's lines plainly: its ledger is kept", async () => {
    const { harbour } = await money();
    await BusinessModel.deleteOne({ _id: harbour.businessId }).setOptions(ALL_BUSINESSES);
    await signInAs("treasury");
    const { rows } = (await (await ledger(get("/api/treasury/ledger?owner=business"))).json()) as { rows: LedgerRow[] };
    expect(new Set(rows.map((r) => r.ownerName))).toEqual(new Set(["A business"]));
  });

  it("pages through the ledger", async () => {
    await money();
    await signInAs("treasury");
    const { searchLedger } = await import("@/lib/wallets/explorer");
    const first = await searchLedger({}, 4);
    expect(first.rows).toHaveLength(4);
    expect(first.next).toBe(first.rows.at(-1)!.at);
    const rest = await searchLedger({ before: first.next! }, 4);
    expect(rest.rows.length).toBeGreaterThan(0);
    expect(rest.rows.every((r) => r.at < first.next!)).toBe(true);
    expect((await searchLedger({ before: "not a date" }, 50)).rows).toHaveLength(5);
  });

  it("shows Paystack's real rate by kind, and the transfers it didn't send", async () => {
    await money();
    await signInAs("read_only");
    const body = await (await fees(get("/api/treasury/fees?period=last-30"))).json();
    expect(body.rates).toEqual([
      { category: "payment", count: 1, amountKobo: N(100_000), feeKobo: N(1_500), ratePercent: 1.5 },
      { category: "payout", count: 1, amountKobo: N(20_000), feeKobo: N(50), ratePercent: 0.25 },
    ]);
    expect(body.failed).toMatchObject({ total: 1, page: 1, size: 25 });
    expect(body.failed.rows).toEqual([
      expect.objectContaining({ reference: "wd_1", category: "withdrawal", failure: "Account name didn't match" }),
    ]);
    expect((await (await fees(get("/api/treasury/fees?page=2"))).json()).failed).toMatchObject({ total: 1, rows: [] });
    expect((await fees(get("/api/treasury/fees?size=0"))).status).toBe(400);
    // Nothing in a period before any money moved.
    const before = await (await fees(get("/api/treasury/fees?period=custom&from=2020-01-01&to=2020-01-31"))).json();
    expect(before.rates).toEqual([]);
  });

  it("opens the first page of 10,000 failed transfers in under a second", async () => {
    await money();
    await signInAs("treasury");
    const wallet = (await WalletModel.findOne({ ownerType: "platform" }).setOptions(ALL_BUSINESSES).lean())!;
    const base = Date.now() - 10_000 * 60_000;
    await WalletTransactionModel.collection.insertMany(
      Array.from({ length: 10_000 }, (_, i) => ({
        walletId: wallet._id,
        ownerType: "platform",
        businessId: null,
        mode: wallet.mode,
        currency: "NGN",
        direction: "debit",
        amount: N(1_000),
        charge: N(10),
        category: i % 2 ? "payout" : "withdrawal",
        status: "failed",
        reference: `fail_${i}`,
        purpose: "",
        failure: "Refused",
        createdAt: new Date(base + i * 60_000),
        updatedAt: new Date(base + i * 60_000),
      })),
    );
    await WalletTransactionModel.syncIndexes();
    const started = performance.now();
    const page = await failedTransfers();
    expect(performance.now() - started).toBeLessThan(1000);
    expect(page).toMatchObject({ total: 10_001, size: 50 });
    expect(page.rows).toHaveLength(50);
    expect(page.rows.map((r) => r.reference).slice(0, 2)).toEqual(["wd_1", "fail_9999"]);
  }, 60_000);

  it("is for staff who read payments", async () => {
    await signInAs("support");
    expect((await ledger(get("/api/treasury/ledger"))).status).toBe(403);
    expect((await fees(get("/api/treasury/fees"))).status).toBe(403);
  });
});
