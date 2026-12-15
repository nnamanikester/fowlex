import mongoose, { Types } from "mongoose";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { POST as check } from "./treasury/check/route";
import { PATCH as saveFunding } from "./treasury/funding/route";
import { POST as open } from "./treasury/open/route";
import { GET as view } from "./treasury/route";
import { POST as sync } from "./treasury/sync/route";
import { POST as testMoney } from "./treasury/test-money/route";
import type { AdminRole } from "@/lib/admin/permissions";
import { ADMIN_COOKIE, signAdminSession } from "@/lib/admin/session";
import { withTransaction } from "@/lib/db";
import { payExpense } from "@/lib/payouts/service";
import * as client from "@/lib/paystack/client";
import * as collect from "@/lib/paystack/collect";
import { clearBankCache } from "@/lib/paystack/banks";
import { configureSimulator, payCharge, resetSimulator } from "@/lib/paystack/simulator";
import * as transfers from "@/lib/paystack/transfers";
import { CHECK_AT_ONCE } from "@/lib/wallets/checks";
import { startTopUp } from "@/lib/wallets/deposits";
import { replay } from "@/lib/wallets/ledger";
import { businessWallet } from "@/lib/wallets/service";
import { holdRefund, releaseRefund, settleRefund, syncTreasury } from "@/lib/wallets/treasury";
import { AdminAuditModel } from "@/models/admin-audit";
import { BusinessModel } from "@/models/business";
import { CollectionModel } from "@/models/collection";
import { createExpense } from "@/lib/expenses/service";
import { actor, seatActors } from "@/test/actors";
import { makePlatformUser } from "@/test/admin";
import { setupTestDb } from "@/test/db";
import { fundWallet, moneyFarm, TODAY } from "@/test/money";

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
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const N = (naira: number) => naira * 100;
const ADMIN = "https://admin.fowlex.com";
const post = (body?: unknown) =>
  new Request(`${ADMIN}/api/x`, { method: "POST", body: body === undefined ? undefined : JSON.stringify(body) });
const patch = (body: unknown) => new Request(`${ADMIN}/api/x`, { method: "PATCH", body: JSON.stringify(body) });
const REASON = "Opening the wallets at go-live";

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
 * Fowlex Farms kept the Balance page (its PaystackAccount and book), Paystack holds ₦500,000, and
 * another business already has ₦49,150 in its wallet from a payment since wallets.
 */
async function beforeWallets() {
  const farms = actor({ email: "a@f.com" });
  const other = actor({ email: "b@f.com" });
  await seatActors();
  await BusinessModel.updateOne({ _id: other.businessId }, { $set: { name: "Green Acres" } });
  const db = mongoose.connection;
  await db.collection("paystackaccounts").insertOne({
    businessId: new Types.ObjectId(farms.businessId),
    mode: "simulated",
    openedAt: new Date("2026-09-01"),
    deletedAt: null,
  });
  await db.collection("balanceentries").insertOne({
    businessId: new Types.ObjectId(farms.businessId),
    mode: "simulated",
    key: "opening",
    direction: "credit",
    category: "opening",
    amountKobo: N(400_000),
    occurredAt: new Date("2026-09-01"),
    channel: "paystack",
    status: "confirmed",
    deletedAt: null,
  });
  await fundWallet(other.businessId, N(49_150));
  configureSimulator({ balance: N(500_000) });
  return { farms, other };
}

describe("the treasury page", () => {
  it("opens the wallets once: Paystack = platform wallet, ₦0 difference, the book's farm holds the old balance, ours ₦0", async () => {
    const { farms, other } = await beforeWallets();

    await signInAs("read_only");
    const before = await (await view()).json();
    expect(before).toMatchObject({ mode: "test", paystackKobo: N(500_000), platformKobo: N(49_150), opening: null });
    expect(before.can).toEqual({ open: false, change: false, testMoney: false, check: false });
    expect((await open(post({ reason: REASON }))).status).toBe(403);
    await signInAs("treasury");
    expect((await open(post({ reason: REASON }))).status).toBe(403);

    await signInAs("super_admin");
    expect((await (await view()).json()).can.open).toBe(true);
    const unsaid = await open(post({}));
    expect(unsaid.status).toBe(400);
    expect((await unsaid.json()).error.field).toBe("reason");
    const opened = await open(post({ reason: REASON }));
    expect(opened.status).toBe(201);
    expect((await opened.json()).opening).toMatchObject({
      paystackKobo: N(500_000),
      platformBeforeKobo: N(49_150),
      heldBeforeKobo: N(49_150),
      businessId: farms.businessId,
      businessKobo: N(450_850),
    });

    const after = await (await view()).json();
    expect(after).toMatchObject({
      paystackKobo: N(500_000),
      platformKobo: N(500_000),
      differenceKobo: 0,
      heldKobo: N(500_000),
      oursKobo: 0,
      opening: { businessId: farms.businessId, businessKobo: N(450_850) },
    });
    expect(after.can.open).toBe(false);
    // Fowlex Farms' wallet is the money in Paystack before wallets; the other farm's is untouched.
    expect((await businessWallet(farms.businessId)).balance).toBe(N(450_850));
    expect((await businessWallet(other.businessId)).balance).toBe(N(49_150));
    expect(after.platformLedger[0]).toMatchObject({ category: "adjustment", amountKobo: N(450_850) });
    // Audited with its reason; refused a second time.
    expect(await AdminAuditModel.findOne({ action: "wallet.correct", kind: "opening" }).lean()).toMatchObject({
      reason: REASON,
    });
    const again = await open(post({ reason: REASON }));
    expect(again.status).toBe(409);
    expect((await again.json()).error.code).toBe("already_open");

    // Test funding of Paystack shows on the platform only: Fowlex's own money.
    const funded = await testMoney(post({ amountKobo: N(10_000) }));
    expect(await funded.json()).toEqual({ opened: true, funded: [N(10_000)] });
    expect(await (await sync()).json()).toEqual({ opened: true, funded: [] });
    const now = await (await view()).json();
    expect(now).toMatchObject({
      paystackKobo: N(510_000),
      platformKobo: N(510_000),
      differenceKobo: 0,
      oursKobo: N(10_000),
    });
    expect(now.platformLedger[0]).toMatchObject({ category: "funding", amountKobo: N(10_000) });
    expect((await businessWallet(farms.businessId)).balance).toBe(N(450_850));
    expect((await testMoney(post({ amountKobo: 5 }))).status).toBe(400);
    expect((await replay()).every((r) => r.matches)).toBe(true);
  });

  it("refuses when more than one business kept a Paystack book, and with test keys says where to fund", async () => {
    const { other } = await beforeWallets();
    await mongoose.connection.collection("balanceentries").insertOne({
      businessId: new Types.ObjectId(other.businessId),
      mode: "test",
      key: "x",
      direction: "credit",
      category: "funding",
      amountKobo: 1,
      occurredAt: new Date(),
      channel: "paystack",
      deletedAt: null,
    });
    await signInAs("super_admin");
    const refused = await open(post({ reason: REASON }));
    expect(refused.status).toBe(409);
    expect((await refused.json()).error.code).toBe("several_books");
    vi.stubEnv("PAYSTACK_SIMULATE", "");
    vi.stubEnv("PAYSTACK_SECRET_KEY", "sk_test_x");
    expect((await (await testMoney(post({ amountKobo: N(1) }))).json()).error.code).toBe("paystack_test");
    vi.stubEnv("PAYSTACK_SECRET_KEY", "");
    expect((await open(post({ reason: REASON }))).status).toBe(503);
    expect(await syncTreasury()).toEqual({ opened: false, funded: [] });
    const off = await (await view()).json();
    expect(off).toMatchObject({ paystack: "off", paystackKobo: null, differenceKobo: null });
  });

  it("opens with no book to hand over, and lowers the platform wallet when Paystack holds less", async () => {
    const farm = actor();
    await seatActors();
    await fundWallet(farm.businessId, N(1_000));
    configureSimulator({ balance: N(600) });
    await signInAs("super_admin");
    expect((await (await open(post({ reason: REASON }))).json()).opening).toMatchObject({
      businessId: null,
      businessKobo: 0,
    });
    expect(await (await view()).json()).toMatchObject({ platformKobo: N(600), differenceKobo: 0, oursKobo: N(-400) });
  });

  it("keeps the funding account (wallet.correct, with a reason)", async () => {
    await signInAs("read_only");
    expect((await saveFunding(patch({}))).status).toBe(403);
    await signInAs("treasury");
    expect(
      (await (await saveFunding(patch({ bankName: "Wema", accountNumber: "12", accountName: "Fowlex" }))).json()).error
        .field,
    ).toBe("accountNumber");
    const saved = await saveFunding(
      patch({
        bankName: "Wema Bank",
        accountNumber: "0123 456 789",
        accountName: "Paystack / Fowlex",
        reason: "From the Paystack Dashboard",
      }),
    );
    expect(await saved.json()).toEqual({
      funding: { bankName: "Wema Bank", accountNumber: "0123456789", accountName: "Paystack / Fowlex" },
    });
    expect((await (await view()).json()).funding.accountNumber).toBe("0123456789");
    expect((await saveFunding(new Request(`${ADMIN}/x`, { method: "PATCH", body: "{oops" }))).status).toBe(400);
  });

  it("holds a subscription refund on the platform wallet once the wallets are open, then settles or lets it go", async () => {
    await beforeWallets();
    // Before opening: nothing to hold (the opening reads Paystack after it).
    expect(
      await withTransaction((s) => holdRefund({ reference: "rf_0", amountKobo: N(100), purpose: "x" }, s)),
    ).toBeNull();
    await signInAs("super_admin");
    await open(post({ reason: REASON }));
    const held = await withTransaction((s) =>
      holdRefund({ reference: "rf_1", amountKobo: N(1_000), purpose: "Refund" }, s),
    );
    expect(held).toMatchObject({ status: "processing", category: "subscription" });
    await settleRefund("rf_1");
    await withTransaction((s) => holdRefund({ reference: "rf_2", amountKobo: N(2_000), purpose: "Refund" }, s));
    await releaseRefund("rf_2", "Paystack refused");
    await settleRefund("rf_none");
    expect((await (await view()).json()).platformKobo).toBe(N(499_000));
  });
});

describe("checking money waiting for Paystack", () => {
  it("lists what's waiting across businesses, checks one or all with Paystack, audited, Paystack failing for one only", async () => {
    const f = await moneyFarm();
    await BusinessModel.updateOne({ _id: f.owner.businessId }, { $set: { name: "Fowlex Farms" } });
    const paid = await startTopUp(f.owner, { amountKobo: N(5_000), method: "transfer" }, "https://app.fowlex.com");
    const unpaid = await startTopUp(f.owner, { amountKobo: N(6_000), method: "transfer" }, "https://app.fowlex.com");
    payCharge(paid.reference);
    const { expense } = await createExpense(
      f.owner,
      {
        category: "transport",
        amountKobo: N(10_000),
        description: "Haulage",
        method: "paystack",
        payeeBank: { bankCode: "058", accountNumber: "0123456783", accountName: "SOMEONE" },
      },
      {},
      TODAY,
    );
    const real = transfers.initiateTransfer;
    vi.spyOn(transfers, "initiateTransfer").mockImplementationOnce(async (t) => {
      await real(t);
      throw client.unavailable();
    });
    const payout = await payExpense(f.owner, expense.id);
    expect(payout.status).toBe("pending");

    await signInAs("read_only");
    const listed = (await (await view()).json()).waiting;
    expect(
      listed.map((w: { kind: string; businessName: string; amountKobo: number }) => [
        w.kind,
        w.businessName,
        w.amountKobo,
      ]),
    ).toEqual([
      // What Paystack is waiting for: the top-up and its fee on top.
      ["top_up", "Fowlex Farms", 517_767],
      ["top_up", "Fowlex Farms", 619_290],
      ["payout", "Fowlex Farms", N(10_000)],
    ]);
    expect((await check(post({}))).status).toBe(403);

    await signInAs("billing");
    // One, by its id.
    const one = await (await check(post({ kind: "top_up", id: paid.id }))).json();
    expect(one.checked).toEqual([{ kind: "top_up", id: paid.id, reference: paid.reference, status: "paid" }]);
    expect((await check(post({ kind: "top_up", id: paid.id }))).status).toBe(404);
    expect((await check(post({ kind: "nope", id: paid.id }))).status).toBe(404);
    // All: Paystack fails for the unpaid top-up, and the payout is still checked.
    vi.spyOn(collect, "verifyCharge").mockRejectedValueOnce(client.unavailable());
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const all = await (await check(post({}))).json();
    expect(all.checked.map((c: { reference: string; status: string }) => [c.reference, c.status])).toEqual([
      [unpaid.reference, "error"],
      [payout.reference, "success"],
    ]);
    expect((await CollectionModel.findById(unpaid.id).lean())!.status).toBe("waiting");
    expect((await businessWallet(f.owner.businessId)).held).toBe(0);
    // One audit entry per run.
    expect(await AdminAuditModel.countDocuments({ action: "payments.check" })).toBe(2);
    const audit = await AdminAuditModel.findOne({ action: "payments.check" }).sort({ _id: -1 }).lean();
    expect(audit?.after).toMatchObject({ checked: [{ status: "error" }, { status: "success" }] });
  });

  it("checks at most 20 at a time, oldest first", async () => {
    const owner = actor({ email: "a@f.com" });
    await seatActors();
    const made = [];
    for (let i = 0; i < CHECK_AT_ONCE + 1; i++)
      made.push(await startTopUp(owner, { amountKobo: N(100 + i), method: "transfer" }, "https://app.fowlex.com"));
    await signInAs("treasury");
    const { checked } = await (await check(post())).json();
    expect(checked).toHaveLength(CHECK_AT_ONCE);
    expect(checked[0].reference).toBe(made[0].reference);
    expect(checked.every((c: { status: string }) => c.status === "waiting")).toBe(true);
  });
});
