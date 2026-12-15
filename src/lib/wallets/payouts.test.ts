import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { ClientSession } from "mongoose";

import { settleWallets } from "./jobs";
import { holdPayout, payoutSent, payoutUndone } from "./payouts";
import { withTransaction } from "@/lib/db";
import { debit } from "./ledger";
import { position } from "./platform";
import { businessWallet } from "./service";
import { outbox } from "@/lib/email";
import { createExpense, getExpense } from "@/lib/expenses/service";
import { clearBankCache } from "@/lib/paystack/banks";
import * as client from "@/lib/paystack/client";
import { resetSimulator } from "@/lib/paystack/simulator";
import * as transfers from "@/lib/paystack/transfers";
import { handleWebhook } from "@/lib/paystack/webhook";
import { payExpense, settle, syncPayout } from "@/lib/payouts/service";
import { ALL_BUSINESSES } from "@/lib/tenancy/context";
import { PayoutModel } from "@/models/payout";
import { WalletTransactionModel } from "@/models/wallet-transaction";
import { seatMember } from "@/test/actors";
import { setupTestDb } from "@/test/db";
import { moneyFarm, TODAY } from "@/test/money";

setupTestDb();
beforeEach(() => {
  vi.stubEnv("PAYSTACK_SECRET_KEY", "");
  vi.stubEnv("PAYSTACK_SIMULATE", "1");
  clearBankCache();
  resetSimulator();
  outbox().length = 0;
});
afterEach(() => vi.unstubAllEnvs());

const NG = { countryCode: "NG", currency: "NGN" };
const N = (naira: number) => naira * 100;
const later = (ms: number) => new Date(Date.now() + ms);
const refusal = (p: Promise<unknown>) =>
  p.then(
    () => null,
    (e: { status: number; code: string; message: string }) => ({ status: e.status, code: e.code, message: e.message }),
  );
const linesOf = (reference: string) =>
  WalletTransactionModel.find({ reference }).setOptions(ALL_BUSINESSES).sort({ ownerType: -1, _id: 1 }).lean();

/** A farm whose wallet holds exactly `balance`, owing `amount` to a bank account (failing: one the bank refuses). */
async function owing(amount: number, { balance = N(100_000), failing = false } = {}) {
  const f = await moneyFarm();
  const wallet = await businessWallet(f.owner.businessId);
  await debit(
    wallet,
    { currency: "NGN", amount: wallet.balance - balance, category: "adjustment" },
    { reference: "set" },
  );
  const { expense } = await createExpense(
    f.owner,
    {
      category: "transport",
      amountKobo: amount,
      description: "Haulage from Ibadan",
      method: "paystack",
      payeeBank: { bankCode: "058", accountNumber: failing ? "0123450002" : "0123456783", accountName: "SOMEONE" },
    },
    {},
    TODAY,
  );
  return { ...f, expense };
}

describe("paying from the wallet", () => {
  it("a business with ₦100,000 can't send ₦99,990 when the fee makes it ₦100,040: nothing is held or sent", async () => {
    const { owner, expense } = await owing(N(99_990));
    const send = vi.spyOn(transfers, "initiateTransfer");
    expect(await refusal(payExpense(owner, expense.id))).toEqual({
      status: 409,
      code: "insufficient_funds",
      message:
        "There isn't enough in the wallet: ₦100,040.00 needed with the charges, ₦100,000.00 available. Top up the wallet, then try again.",
    });
    expect(send).not.toHaveBeenCalled();
    expect(await PayoutModel.countDocuments({ expenseId: expense.id })).toBe(0);
    expect(await getExpense(owner.businessId, expense.id)).toMatchObject({ paymentStatus: "unpaid" });
    expect(await businessWallet(owner.businessId)).toMatchObject({ balance: N(100_000), held: 0 });
    // ₦99,950 and its ₦50 fee is exactly ₦100,000: that goes.
    const { expense: fits } = await createExpense(
      owner,
      {
        category: "transport",
        amountKobo: N(99_950),
        description: "Haulage",
        method: "paystack",
        payeeBank: { bankCode: "058", accountNumber: "0123456783", accountName: "SOMEONE" },
      },
      {},
      TODAY,
    );
    expect((await payExpense(owner, fits.id)).status).toBe("success");
    expect(await businessWallet(owner.businessId)).toMatchObject({ balance: 0, held: 0 });
  });

  it("holds first, then settles on Paystack's word: the business pays the total, the platform what left Paystack", async () => {
    const { owner, expense } = await owing(N(10_000));
    const before = await position(NG);
    const payout = await payExpense(owner, expense.id);
    expect(payout.status).toBe("success");
    const lines = await linesOf(payout.reference);
    expect(lines.map((l) => [l.ownerType, l.category, l.direction, l.amount, l.charge, l.status])).toEqual([
      ["platform", "payout", "debit", N(10_000), N(25), "success"],
      ["business", "payout", "debit", N(10_000), N(25), "success"],
    ]);
    expect(lines[1]).toMatchObject({
      // The name the bank gave for the account.
      purpose: `To NGOZI OKAFOR: ${expense.number}`,
      counterparty: { name: "NGOZI OKAFOR", accountNumber: "0123456783" },
      details: { payoutId: payout.id, expenseId: expense.id },
    });
    expect(await businessWallet(owner.businessId)).toMatchObject({ balance: N(100_000 - 10_025), held: 0 });
    // Both sides moved by the same: Fowlex's own money is untouched.
    const after = await position(NG);
    expect(after.platform).toBe(before.platform - N(10_025));
    expect(after.ours).toBe(before.ours);
    // The webhook after it, twice, moves nothing more.
    const event = { event: "transfer.success", data: { reference: payout.reference, status: "success" } };
    expect(await handleWebhook(event)).toBe("handled");
    expect(await handleWebhook(event)).toBe("duplicate");
    expect(await linesOf(payout.reference)).toHaveLength(2);
  });

  it("a failed transfer returns the money once, and the owner is told", async () => {
    const { owner, expense } = await owing(N(10_000), { failing: true });
    await seatMember(owner);
    const payout = await payExpense(owner, expense.id);
    expect(payout.status).toBe("failed");
    expect(await businessWallet(owner.businessId)).toMatchObject({ balance: N(100_000), held: 0 });
    const event = { event: "transfer.failed", data: { reference: payout.reference, status: "failed" } };
    await handleWebhook(event);
    await handleWebhook({ ...event, data: { ...event.data, status: "reversed" } });
    await settle(payout.reference, "failed", { failure: "again" });
    expect(await businessWallet(owner.businessId)).toMatchObject({ balance: N(100_000), held: 0 });
    const lines = await linesOf(payout.reference);
    expect(lines.map((l) => [l.ownerType, l.status, l.failure])).toEqual([
      ["business", "failed", "The bank didn't accept the transfer. Nothing was sent."],
    ]);
    expect(outbox().filter((m) => m.to === "a@f.com" && /failed/.test(m.subject))).toHaveLength(1);
  });

  it("a transfer the bank returns after it landed is reversed on both wallets, once", async () => {
    const { owner, expense } = await owing(N(10_000));
    const payout = await payExpense(owner, expense.id);
    await settle(payout.reference, "reversed", { failure: "The bank sent the money back." });
    await settle(payout.reference, "reversed", { failure: "again" });
    expect(await businessWallet(owner.businessId)).toMatchObject({ balance: N(100_000), held: 0 });
    const lines = await linesOf(`${payout.reference}:reversal`);
    expect(lines.map((l) => [l.ownerType, l.direction, l.amount, l.category])).toEqual([
      ["platform", "credit", N(10_025), "reversal"],
      ["business", "credit", N(10_025), "reversal"],
    ]);
    expect((await linesOf(payout.reference)).map((l) => l.status)).toEqual(["reversed", "reversed"]);
  });

  it("Paystack timing out after the hold leaves no money missing: the job settles what went, releases what didn't", async () => {
    const { owner, expense } = await owing(N(10_000));
    // Paystack took this one, then its answer was lost.
    const real = transfers.initiateTransfer;
    const send = vi.spyOn(transfers, "initiateTransfer").mockImplementationOnce(async (t) => {
      await real(t);
      throw client.unavailable();
    });
    const went = await payExpense(owner, expense.id);
    expect(went.status).toBe("pending");
    expect(await businessWallet(owner.businessId)).toMatchObject({ balance: N(100_000), held: N(10_025) });

    // This one never reached Paystack.
    const { expense: second } = await createExpense(
      owner,
      {
        category: "transport",
        amountKobo: N(5_000),
        description: "Haulage",
        method: "paystack",
        payeeBank: { bankCode: "058", accountNumber: "0123456783", accountName: "SOMEONE" },
      },
      {},
      TODAY,
    );
    send.mockRejectedValueOnce(client.unavailable());
    const lost = await payExpense(owner, second.id);
    expect(lost.status).toBe("pending");
    expect((await businessWallet(owner.businessId)).held).toBe(N(10_025) + N(5_010));

    // Within the webhook's grace the job waits; after it, it asks Paystack about each.
    expect(await settleWallets()).toEqual({ deposits: 0, payouts: 0, withdrawals: 0 });
    expect(await settleWallets(later(3 * 60_000))).toEqual({ deposits: 0, payouts: 2, withdrawals: 0 });
    expect((await PayoutModel.findById(went.id).lean())!.status).toBe("success");
    expect((await PayoutModel.findById(lost.id).lean())!.status).toBe("failed");
    expect(await businessWallet(owner.businessId)).toMatchObject({ balance: N(100_000 - 10_025), held: 0 });
    expect(await settleWallets(later(4 * 60_000))).toEqual({ deposits: 0, payouts: 0, withdrawals: 0 });
  });

  it("the job logs a transfer it can't check and carries on", async () => {
    const { owner, expense } = await owing(N(10_000));
    vi.spyOn(transfers, "initiateTransfer").mockRejectedValueOnce(client.unavailable());
    const payout = await payExpense(owner, expense.id);
    const errors = vi.spyOn(console, "error").mockImplementation(() => undefined);
    vi.spyOn(transfers, "verifyTransfer").mockRejectedValueOnce(client.unavailable());
    expect(await settleWallets(later(3 * 60_000))).toEqual({ deposits: 0, payouts: 0, withdrawals: 0 });
    expect(errors).toHaveBeenCalledWith("[payouts] checking", payout.reference, expect.anything());
    expect((await businessWallet(owner.businessId)).held).toBe(N(10_025));
    expect(await syncPayout(payout.reference, later(3 * 60_000))).toMatchObject({ status: "failed" });
  });

  it("a payout from before wallets settles with nothing to move", async () => {
    const { owner, expense } = await owing(N(10_000));
    vi.spyOn(transfers, "initiateTransfer").mockRejectedValueOnce(client.unavailable());
    const payout = await payExpense(owner, expense.id);
    await PayoutModel.collection.updateOne({ reference: payout.reference }, { $set: { walletTxId: null } });
    await settle(payout.reference, "success", { feeKobo: 2_500 });
    expect((await PayoutModel.findById(payout.id).lean())!.status).toBe("success");
    expect(await linesOf(payout.reference)).toHaveLength(1);
    await settle(payout.reference, "reversed", {});
    expect((await linesOf(payout.reference))[0].status).toBe("processing");
  });

  it("the ledger's side moves each line once, the schedule's fee when Paystack names none", async () => {
    const { owner, expense } = await owing(N(10_000));
    vi.spyOn(transfers, "initiateTransfer").mockRejectedValueOnce(client.unavailable());
    const payout = await payExpense(owner, expense.id);
    const p = (await PayoutModel.findById(payout.id).lean())!;
    const run = <T>(fn: (session: ClientSession) => Promise<T>) => withTransaction(fn);
    expect(await run((session) => payoutUndone({ ...p, walletTxId: null }, { failure: "", session }))).toBe(false);
    expect(await run((session) => payoutSent(p, { feeKobo: 0, session }))).toBe(true);
    expect(await run((session) => payoutSent(p, { feeKobo: 0, session }))).toBe(false);
    const [platform] = await linesOf(p.reference);
    expect(platform).toMatchObject({ ownerType: "platform", charge: N(25), details: { feeFrom: "schedule" } });
    expect(platform.paystack).toMatchObject({ transferCode: null, transferId: null });
    // A business line already given back isn't reversed again; without the platform's line, only the business's.
    await WalletTransactionModel.collection.deleteOne({ _id: platform._id });
    expect(await run((session) => payoutUndone(p, { failure: "", session }))).toBe(true);
    expect(await run((session) => payoutUndone(p, { failure: "", session }))).toBe(false);
    expect(await linesOf(`${p.reference}:reversal`)).toHaveLength(1);
    // A payout's split is what's held: a payment's isn't.
    await expect(
      run((session) =>
        holdPayout({
          businessId: owner.businessId,
          reference: "x",
          purpose: "x",
          session,
          charges: { ...p.charges, kind: "payment", currency: "NGN", amount: 1, net: 1, lines: [] } as never,
        }),
      ),
    ).rejects.toThrow("payout's charges");
  });
});
