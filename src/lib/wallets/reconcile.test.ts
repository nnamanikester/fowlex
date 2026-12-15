import { Types } from "mongoose";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { startTopUp, settleDeposit } from "./deposits";
import { credit, debit } from "./ledger";
import { position } from "./platform";
import {
  correctDifference,
  lastReconcile,
  lineKey,
  linkDifference,
  reconcileTreasury,
  reverseLine,
  rowKey,
} from "./reconcile";
import { platformWallet } from "./service";
import { openWallets, PAYSTACK_REGION, syncTreasury, treasuryView } from "./treasury";
import { GET as cron } from "@/app/api/cron/reconcile/route";
import { type AdminUser, setAdmin, withAdminContext } from "@/lib/admin/context";
import { createExpense } from "@/lib/expenses/service";
import { clearBankCache } from "@/lib/paystack/banks";
import { payCharge, resetSimulator, simulateLedger, topUpSimulator } from "@/lib/paystack/simulator";
import * as transfers from "@/lib/paystack/transfers";
import { payExpense } from "@/lib/payouts/service";
import { asPlatform } from "@/lib/tenancy/context";
import { AdminAuditModel } from "@/models/admin-audit";
import { actor, seatActors } from "@/test/actors";
import { setupTestDb } from "@/test/db";
import { feesPaidBy } from "@/test/money";

setupTestDb();
beforeEach(() => {
  vi.stubEnv("PAYSTACK_SECRET_KEY", "");
  vi.stubEnv("PAYSTACK_SIMULATE", "1");
  clearBankCache();
  resetSimulator({ balance: N(500_000) });
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

function N(naira: number) {
  return naira * 100;
}
const ORIGIN = "https://app.fowlex.com";
const SUPER: AdminUser = {
  id: String(new Types.ObjectId()),
  name: "Ada",
  email: "ada@fowlex.com",
  role: "super_admin",
};
const TREASURY: AdminUser = { ...SUPER, name: "Tola", role: "treasury" };
const asAdmin = <T>(fn: () => Promise<T>, admin: AdminUser = TREASURY) =>
  withAdminContext({ ip: null, userAgent: null }, () =>
    asPlatform(async () => {
      setAdmin(admin);
      return fn();
    }),
  );
const refusal = (p: Promise<unknown>) =>
  p.then(
    () => null,
    (e: { status: number; code: string }) => ({ status: e.status, code: e.code }),
  );

/**
 * Real money through the simulator after the wallets opened: a business tops up ₦200,000 by
 * transfer, pays a ₦50,000 expense out of it, and Fowlex funds its Paystack with ₦1,000,000.
 */
async function moneyMoved() {
  await asAdmin(() => openWallets({ reason: "Opening the wallets at go-live" }), SUPER);
  const owner = actor();
  await seatActors();
  const top = await startTopUp(owner, { amountKobo: N(200_000), method: "transfer" }, ORIGIN);
  payCharge(top.reference);
  await settleDeposit(top.reference);
  const { expense } = await createExpense(owner, {
    category: "transport",
    amountKobo: N(50_000),
    description: "Haulage",
    method: "paystack",
    payeeBank: { bankCode: "058", accountNumber: "0123456783", accountName: "SOMEONE" },
  });
  await payExpense(owner, expense.id);
  topUpSimulator(N(1_000_000));
  await syncTreasury();
  return owner;
}

describe("reconciling Paystack with the platform wallet", () => {
  it("with test data, the platform wallet equals Paystack to the kobo, and ours = platform − held", async () => {
    await moneyMoved();
    const r = (await reconcileTreasury())!;
    expect(r.differences).toEqual([]);
    expect(r.differenceKobo).toBe(0);
    expect(r.paystackKobo).toBe(await transfers.getBalance());
    expect(r.platformKobo).toBe((await platformWallet(PAYSTACK_REGION)).balance);
    expect(r.platformKobo).toBe(r.paystackKobo);
    expect(r).toMatchObject({ ledgerMatches: true });
    expect(r.matched).toBeGreaterThanOrEqual(3);
    const pos = await position(PAYSTACK_REGION);
    expect(pos.ours).toBe(pos.platform - pos.held);
    const view = await asAdmin(() => treasuryView());
    expect(view).toMatchObject({ differenceKobo: 0, reconcile: { differences: [] } });
    expect(view.oursKobo).toBe(view.platformKobo - view.heldKobo);
    // Read once: a second run reads nothing new and says the same.
    expect((await reconcileTreasury())!.differences).toEqual([]);
  });

  it("still matches to the kobo when customers pay Paystack's fee on top, by checkout or transfer, or the business does", async () => {
    const owner = await moneyMoved();
    // By card: Paystack's checkout adds its own fee; by transfer: the account asked the fee on top
    // and Paystack's real fee on it differs from the estimate by a kobo.
    const card = await startTopUp(owner, { amountKobo: N(30_000), method: "card" }, ORIGIN);
    const transfer = await startTopUp(owner, { amountKobo: N(10_000), method: "transfer" }, ORIGIN);
    await feesPaidBy("business");
    const theirs = await startTopUp(owner, { amountKobo: N(5_000), method: "transfer" }, ORIGIN);
    for (const t of [card, transfer, theirs]) {
      payCharge(t.reference);
      await settleDeposit(t.reference);
    }
    await syncTreasury();
    const r = (await reconcileTreasury())!;
    expect(r.differences).toEqual([]);
    expect(r.platformKobo).toBe(await transfers.getBalance());
    const pos = await position(PAYSTACK_REGION);
    expect(pos.ours).toBe(pos.platform - pos.held);
  });

  it("a Paystack row Fowlex never booked shows as a difference on the next sync, and staff put it right", async () => {
    await moneyMoved();
    // Paystack's service charge, and a transfer made from the Paystack Dashboard.
    simulateLedger(-N(2_000), "Paystack service charge", "Integration");
    simulateLedger(-N(30_000), "Transfer from the Dashboard", "Transfer");
    const r = (await reconcileTreasury())!;
    expect(r.differenceKobo).toBe(-N(32_000));
    expect(r.differences.map((d) => [d.label, d.paystackKobo, d.platformKobo])).toEqual([
      ["Transfer from the Dashboard", -N(30_000), 0],
      ["Paystack service charge", -N(2_000), 0],
    ]);
    const [dashboard, charge] = r.differences;
    expect(dashboard.paystackRows).toHaveLength(1);

    // The service charge: an adjustment, with a reason, audited.
    expect(await refusal(asAdmin(() => correctDifference({ key: charge.key })))).toMatchObject({
      code: "reason_required",
    });
    expect(
      await refusal(asAdmin(() => correctDifference({ key: "nope", reason: "Paystack's monthly charge" }))),
    ).toMatchObject({
      status: 404,
    });
    expect(
      await refusal(
        asAdmin(() => correctDifference({ key: charge.key, amountKobo: 0, reason: "Paystack's monthly charge" })),
      ),
    ).toMatchObject({ code: "invalid_amount" });
    const after = (await asAdmin(() => correctDifference({ key: charge.key, reason: "Paystack's monthly charge" })))!;
    expect(after.differences.map((d) => d.key)).toEqual([dashboard.key]);

    // The Dashboard transfer: staff book it, then link Paystack's row to it.
    await debit(
      await platformWallet(PAYSTACK_REGION),
      { currency: "NGN", amount: N(30_000), category: "payout", purpose: "Owner's transfer from the Dashboard" },
      { reference: "manual-dashboard-1" },
    );
    const two = (await reconcileTreasury())!;
    const manual = two.differences.find((d) => d.key === "ref:manual-dashboard-1")!;
    expect(manual.platformKobo).toBe(-N(30_000));
    expect(
      await refusal(asAdmin(() => linkDifference({ key: manual.key, toKey: dashboard.key, reason: "Booked by hand" }))),
    ).toMatchObject({ code: "not_linkable" });
    expect(
      await refusal(
        asAdmin(() => linkDifference({ key: dashboard.key, toKey: "ref:nothing", reason: "Booked by hand" })),
      ),
    ).toMatchObject({ code: "invalid" });
    const linked = (await asAdmin(() =>
      linkDifference({ key: dashboard.key, toKey: manual.key, reason: "Booked by hand yesterday" }),
    ))!;
    expect(linked.differences).toEqual([]);
    expect(linked.differenceKobo).toBe(0);

    // A line booked by mistake: reversed.
    const oops = await credit(
      await platformWallet(PAYSTACK_REGION),
      { currency: "NGN", amount: N(1_000), category: "adjustment" },
      { reference: "oops-1" },
    );
    expect((await reconcileTreasury())!.differences.map((d) => d.key)).toEqual(["ref:oops-1"]);
    expect(await refusal(asAdmin(() => reverseLine({ lineId: "x", reason: "Booked by mistake" })))).toMatchObject({
      status: 404,
    });
    expect(
      await refusal(asAdmin(() => reverseLine({ lineId: String(new Types.ObjectId()), reason: "Booked by mistake" }))),
    ).toMatchObject({ status: 404 });
    expect(
      (await asAdmin(() => reverseLine({ lineId: String(oops._id), reason: "Booked by mistake" })))!.differences,
    ).toEqual([]);
    const audited = await AdminAuditModel.find({ action: "wallet.correct" }).lean();
    expect(audited.map((a) => a.kind).sort()).toEqual(["opening", "reconcile", "reconcile_link", "reverse"]);
    expect((await lastReconcile())?.differences).toEqual([]);
  });

  it("does nothing before the wallets open or without Paystack, and the cron runs it", async () => {
    expect(await reconcileTreasury()).toBeNull();
    vi.stubEnv("CRON_SECRET", "s3cret");
    expect((await cron(new Request(`${ORIGIN}/api/cron/reconcile`))).status).toBe(401);
    const before = await cron(
      new Request(`${ORIGIN}/api/cron/reconcile`, { headers: { authorization: "Bearer s3cret" } }),
    );
    expect(await before.json()).toEqual({ reconciled: false });
    await moneyMoved();
    const res = await cron(
      new Request(`${ORIGIN}/api/cron/reconcile`, { headers: { authorization: "Bearer s3cret" } }),
    );
    expect(await res.json()).toEqual({ differenceKobo: 0, differences: 0 });
    vi.stubEnv("PAYSTACK_SIMULATE", "");
    expect(await reconcileTreasury()).toBeNull();
  });

  it("keys rows and lines: funding, references, reversals, corrections and records Paystack doesn't know", async () => {
    expect(lineKey({ reference: "ledger:9", paystack: {}, details: null })).toBe("ledger:9");
    expect(lineKey({ reference: "pay-1:reversal", paystack: {}, details: null })).toBe("ref:pay-1");
    expect(lineKey({ reference: "rf_1", paystack: { reference: "bill_1" }, details: null })).toBe("ref:bill_1");
    expect(lineKey({ reference: "correction:x", paystack: {}, details: { reconciles: "row:5" } })).toBe("row:5");
    const row = { id: "7", differenceKobo: -100, reason: "Fee", modelRow: "77" };
    expect(await rowKey({ ...row, model: "Transaction" })).toBe("row:7");
    expect(await rowKey({ ...row, model: "Integration" })).toBe("row:7");
    expect(await rowKey({ ...row, differenceKobo: 500, model: "Topup", reason: "Balance top-up" })).toBe("ledger:7");
    vi.spyOn(transfers, "referenceOfRow").mockResolvedValueOnce("pay-9");
    expect(await rowKey({ ...row, model: "Transaction" })).toBe("ref:pay-9");
  });
});
