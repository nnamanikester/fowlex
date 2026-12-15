import mongoose from "mongoose";
import { describe, expect, it } from "vitest";

import { credit, debit, hold, netOf, post, release, replay, reverse, settle, transactionsOf } from "./ledger";
import { businessWallet, platformWallet } from "./service";
import { withTransaction } from "@/lib/db";
import { ALL_BUSINESSES, inBusiness, TenantError } from "@/lib/tenancy/context";
import { WalletModel } from "@/models/wallet";
import { AppendOnlyError, WalletTransactionModel } from "@/models/wallet-transaction";
import { actor } from "@/test/actors";
import { oid, setupTestDb } from "@/test/db";

setupTestDb();

const NG = { countryCode: "NG", currency: "NGN" };
const owner = actor();
const other = actor();
const N = (naira: number) => naira * 100;

const walletNow = async (id: unknown) => (await WalletModel.findOne({ _id: id }).setOptions(ALL_BUSINESSES).lean())!;

/** A business wallet with money in it. */
async function funded(naira: number, businessId = owner.businessId) {
  const wallet = await businessWallet(businessId);
  if (naira)
    await credit(wallet, { currency: "NGN", amount: N(naira), category: "deposit" }, { reference: `fund_${oid()}` });
  return wallet;
}

describe("credit and debit", () => {
  it("move the balance by the amount less (or plus) its charges, each with its line", async () => {
    const wallet = await businessWallet(owner.businessId);
    const inLine = await credit(
      wallet,
      { currency: "NGN", amount: N(50_000), charge: N(850), category: "payment", purpose: "INV-1 from Bola" },
      { reference: "pay_1", actor: { type: "user", id: owner.id, name: "Ada" } },
    );
    expect(inLine).toMatchObject({
      ownerType: "business",
      direction: "credit",
      amount: N(50_000),
      charge: N(850),
      balanceBefore: 0,
      balanceAfter: N(49_150),
      status: "success",
      mode: "test",
      currency: "NGN",
      actor: { type: "user", name: "Ada" },
    });
    const outLine = await debit(
      wallet,
      { currency: "NGN", amount: N(10_000), charge: N(25), category: "withdrawal" },
      { reference: "wd_1" },
    );
    expect(outLine).toMatchObject({ balanceBefore: N(49_150), balanceAfter: N(39_125), actor: { type: "system" } });
    expect(await walletNow(wallet._id)).toMatchObject({ balance: N(39_125), held: 0, version: 2 });
    expect((await transactionsOf(wallet._id)).map((t) => t.reference)).toEqual(["wd_1", "pay_1"]);
    expect([netOf(inLine), netOf(outLine), netOf({ direction: "credit", amount: 5 })]).toEqual([
      N(49_150),
      -N(10_025),
      5,
    ]);
  });

  it("100 debits of ₦1,000 at once against ₦50,000 leave exactly ₦0, with 50 refused", async () => {
    const wallet = await funded(50_000);
    const results = await Promise.allSettled(
      Array.from({ length: 100 }, (_, i) =>
        debit(wallet, { currency: "NGN", amount: N(1_000), category: "payout" }, { reference: `d_${i}` }),
      ),
    );
    const refused = results.filter((r) => r.status === "rejected");
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(50);
    expect(refused).toHaveLength(50);
    for (const r of refused) expect((r as PromiseRejectedResult).reason).toMatchObject({ code: "insufficient_funds" });
    expect(await walletNow(wallet._id)).toMatchObject({ balance: 0, held: 0 });
    expect(await WalletTransactionModel.countDocuments({ walletId: wallet._id, category: "payout" })).toBe(50);
    expect((await replay({ walletIds: [wallet._id] }))[0].matches).toBe(true);
  }, 120_000);

  it("refuses the same reference twice on one wallet, changing nothing", async () => {
    const wallet = await funded(0);
    await credit(wallet, { currency: "NGN", amount: N(100), category: "deposit" }, { reference: "same" });
    await expect(
      credit(wallet, { currency: "NGN", amount: N(100), category: "deposit" }, { reference: "same" }),
    ).rejects.toMatchObject({ status: 409, code: "duplicate_reference" });
    expect((await walletNow(wallet._id)).balance).toBe(N(100));
    // Another wallet may use it: each leg of a posting is on its own wallet.
    const platform = await platformWallet(NG);
    await credit(platform, { currency: "NGN", amount: N(100), category: "deposit" }, { reference: "same" });
  });

  it("refuses what can't be right: odd amounts, the wrong currency, no reference, no wallet", async () => {
    const wallet = await funded(10);
    const bad = (leg: Record<string, unknown>, reference = "r") =>
      credit(wallet, { currency: "NGN", amount: 100, category: "deposit", ...leg }, { reference });
    await expect(bad({ amount: 0 })).rejects.toMatchObject({ code: "invalid_amount", field: "amount" });
    await expect(bad({ amount: 1.5 })).rejects.toMatchObject({ code: "invalid_amount" });
    await expect(bad({ charge: -1 })).rejects.toMatchObject({ code: "invalid_amount", field: "charge" });
    await expect(bad({ charge: 0.5 })).rejects.toMatchObject({ code: "invalid_amount", field: "charge" });
    await expect(bad({ charge: 101 })).rejects.toMatchObject({ code: "invalid_amount", field: "charge" });
    await expect(bad({ currency: "USD" })).rejects.toMatchObject({ code: "wrong_currency" });
    await expect(bad({}, "  ")).rejects.toMatchObject({ code: "invalid", field: "reference" });
    await expect(
      credit(oid(), { currency: "NGN", amount: 1, category: "deposit" }, { reference: "x" }),
    ).rejects.toMatchObject({ status: 404, code: "wallet_not_found" });
    // A debit's charge may be more than its amount (a small transfer's fee); nothing is left half done.
    await debit(wallet, { currency: "NGN", amount: 1, charge: 2, category: "payout" }, { reference: "tiny" });
    expect((await walletNow(wallet._id)).balance).toBe(N(10) - 3);
  });

  it("lets money arrive in a suspended wallet but nothing leave it", async () => {
    const wallet = await funded(100);
    await WalletModel.updateOne({ _id: wallet._id }, { $set: { status: "suspended" } });
    await credit(wallet, { currency: "NGN", amount: N(5), category: "deposit" }, { reference: "in" });
    await expect(
      debit(wallet, { currency: "NGN", amount: N(1), category: "payout" }, { reference: "out" }),
    ).rejects.toMatchObject({ code: "wallet_inactive" });
    await expect(
      hold(wallet, { currency: "NGN", amount: N(1), category: "withdrawal" }, { reference: "h" }),
    ).rejects.toMatchObject({ code: "wallet_inactive" });
    expect((await walletNow(wallet._id)).balance).toBe(N(105));
  });

  it("keeps the platform wallet from going below zero too", async () => {
    const platform = await platformWallet(NG);
    await expect(
      debit(platform, { currency: "NGN", amount: 1, category: "withdrawal" }, { reference: "p" }),
    ).rejects.toMatchObject({ code: "insufficient_funds" });
  });

  it("holds to the wall between businesses: one business can't move another's wallet", async () => {
    const theirs = await funded(100, other.businessId);
    await expect(
      inBusiness(owner.businessId, () =>
        debit(theirs, { currency: "NGN", amount: 1, category: "payout" }, { reference: "steal" }),
      ),
    ).rejects.toThrow(TenantError);
    // Its own, and the platform wallet, it can.
    const mine = await funded(0);
    const platform = await platformWallet(NG);
    await inBusiness(owner.businessId, () =>
      post({
        reference: "landed",
        legs: [
          { wallet: platform, currency: "NGN", direction: "credit", amount: 100, category: "payment" },
          { wallet: mine, currency: "NGN", direction: "credit", amount: 100, category: "payment" },
        ],
      }),
    );
    expect((await walletNow(mine._id)).balance).toBe(100);
  });

  it("joins the caller's transaction: rolled back with it", async () => {
    const wallet = await funded(0);
    await expect(
      withTransaction(async (session) => {
        await credit(wallet, { currency: "NGN", amount: 100, category: "deposit" }, { reference: "tx", session });
        throw new Error("the rest failed");
      }),
    ).rejects.toThrow("the rest failed");
    expect((await walletNow(wallet._id)).balance).toBe(0);
    expect(await WalletTransactionModel.countDocuments({ walletId: wallet._id })).toBe(0);
  });
});

describe("holds", () => {
  it("set money aside, then settle it out of the balance and the hold together", async () => {
    const wallet = await funded(20_000);
    const line = await hold(
      wallet,
      { currency: "NGN", amount: N(10_000), charge: N(25), category: "withdrawal" },
      { reference: "wd" },
    );
    expect(line).toMatchObject({ status: "processing", balanceBefore: null, balanceAfter: null });
    expect(await walletNow(wallet._id)).toMatchObject({ balance: N(20_000), held: N(10_025) });
    // What's held can't be spent again.
    await expect(
      debit(wallet, { currency: "NGN", amount: N(10_000), category: "payout" }, { reference: "x" }),
    ).rejects.toMatchObject({ code: "insufficient_funds" });
    const done = await settle(line._id, { paystack: { transferCode: "TRF_1" } });
    expect(done).toMatchObject({
      status: "success",
      balanceBefore: N(20_000),
      balanceAfter: N(9_975),
      paystack: { transferCode: "TRF_1" },
    });
    expect(await walletNow(wallet._id)).toMatchObject({ balance: N(9_975), held: 0 });
    await expect(settle(line._id)).rejects.toMatchObject({ code: "not_processing" });
    await expect(release(line._id)).rejects.toMatchObject({ code: "not_processing" });
    await expect(settle(oid())).rejects.toMatchObject({ status: 404 });
  });

  it("release money that didn't go, as failed or called off", async () => {
    const wallet = await funded(100);
    const a = await hold(wallet, { currency: "NGN", amount: N(60), category: "withdrawal" }, { reference: "a" });
    await expect(
      hold(wallet, { currency: "NGN", amount: N(60), category: "withdrawal" }, { reference: "b" }),
    ).rejects.toMatchObject({ code: "insufficient_funds" });
    expect(await release(a._id, { failure: "Account closed" })).toMatchObject({
      status: "failed",
      failure: "Account closed",
    });
    const c = await hold(wallet, { currency: "NGN", amount: N(60), category: "withdrawal" }, { reference: "c" });
    expect((await release(c._id, { status: "cancelled" })).status).toBe("cancelled");
    expect(await walletNow(wallet._id)).toMatchObject({ balance: N(100), held: 0 });
  });

  it("refuse to settle what isn't held any more (a repair took it)", async () => {
    const wallet = await funded(100);
    const line = await hold(wallet, { currency: "NGN", amount: N(60), category: "withdrawal" }, { reference: "h" });
    await WalletModel.updateOne({ _id: wallet._id }, { $set: { held: 0 } });
    await expect(settle(line._id)).rejects.toMatchObject({ code: "not_held" });
  });
});

describe("reversals", () => {
  it("undo a successful line with its opposite, once", async () => {
    const wallet = await funded(0);
    const paid = await credit(
      wallet,
      { currency: "NGN", amount: N(1_000), charge: N(15), category: "payment", purpose: "INV-9" },
      { reference: "inv9" },
    );
    const back = await reverse(paid._id, { actor: { type: "platform_user", id: String(oid()), name: "Tola" } });
    expect(back).toMatchObject({
      direction: "debit",
      amount: N(985),
      charge: 0,
      category: "reversal",
      reference: "inv9:reversal",
      purpose: "Reversal: INV-9",
      balanceAfter: 0,
      actor: { type: "platform_user", name: "Tola" },
    });
    expect(await WalletTransactionModel.findById(paid._id).setOptions(ALL_BUSINESSES).lean()).toMatchObject({
      status: "reversed",
      reversedBy: back._id,
    });
    await expect(reverse(paid._id)).rejects.toMatchObject({ code: "not_reversible" });
    await expect(reverse(oid())).rejects.toMatchObject({ status: 404 });
    const nothing = await credit(
      wallet,
      { currency: "NGN", amount: 5, charge: 5, category: "payment" },
      { reference: "z" },
    );
    await expect(reverse(nothing._id)).rejects.toThrow("didn't change the balance");
    // A reversed debit puts the money back.
    await credit(wallet, { currency: "NGN", amount: N(10), category: "deposit" }, { reference: "d" });
    const out = await debit(wallet, { currency: "NGN", amount: N(4), category: "payout" }, { reference: "o" });
    expect((await reverse(out._id, { purpose: "Bank returned it" })).direction).toBe("credit");
    expect((await walletNow(wallet._id)).balance).toBe(N(10));
  });

  it("can't take back money in that's been spent", async () => {
    const wallet = await funded(0);
    const paid = await credit(wallet, { currency: "NGN", amount: N(100), category: "payment" }, { reference: "p" });
    await debit(wallet, { currency: "NGN", amount: N(60), category: "payout" }, { reference: "s" });
    await expect(reverse(paid._id)).rejects.toMatchObject({ code: "insufficient_funds" });
    expect((await WalletTransactionModel.findById(paid._id).setOptions(ALL_BUSINESSES).lean())?.status).toBe("success");
  });
});

describe("postings", () => {
  it("book every leg or none", async () => {
    const platform = await platformWallet(NG);
    const mine = await funded(0);
    const rows = await post({
      reference: "landed",
      legs: [
        {
          wallet: platform._id,
          currency: "NGN",
          direction: "credit",
          amount: N(50_000),
          charge: N(850),
          category: "payment",
        },
        {
          wallet: String(mine._id),
          currency: "NGN",
          direction: "credit",
          amount: N(50_000),
          charge: N(850),
          category: "payment",
        },
      ],
    });
    expect(rows.map((r) => [r.ownerType, r.balanceAfter])).toEqual([
      ["platform", N(49_150)],
      ["business", N(49_150)],
    ]);
    // The second leg fails (not enough): the first is undone with it.
    await expect(
      post({
        reference: "half",
        legs: [
          { wallet: platform, currency: "NGN", direction: "credit", amount: N(1), category: "payment" },
          { wallet: mine, currency: "NGN", direction: "debit", amount: N(60_000), category: "payout" },
        ],
      }),
    ).rejects.toMatchObject({ code: "insufficient_funds" });
    expect((await walletNow(platform._id)).balance).toBe(N(49_150));
    expect(await WalletTransactionModel.countDocuments({ reference: "half" })).toBe(0);
  });

  it("need legs, each on its own wallet", async () => {
    const mine = await funded(0);
    await expect(post({ reference: "none", legs: [] })).rejects.toMatchObject({ code: "invalid" });
    const leg = {
      wallet: mine,
      currency: "NGN",
      direction: "credit" as const,
      amount: 1,
      category: "deposit" as const,
    };
    await expect(post({ reference: "twice", legs: [leg, { ...leg, wallet: mine._id }] })).rejects.toThrow(
      "its own wallet",
    );
  });
});

describe("the ledger is append-only", () => {
  it("never changes money, status backwards, or deletes a line", async () => {
    const wallet = await funded(100);
    const line = await debit(wallet, { currency: "NGN", amount: N(1), category: "payout" }, { reference: "l" });
    const where = { _id: line._id };
    const refused = [
      WalletTransactionModel.updateOne(where, { $set: { amount: 1 } }),
      WalletTransactionModel.updateOne(where, { amount: 1 }),
      WalletTransactionModel.updateOne(where, { $inc: { amount: 1 } }),
      WalletTransactionModel.updateOne(where, { $unset: { charge: 1 } }),
      WalletTransactionModel.updateMany({ walletId: wallet._id }, { $set: { reference: "x" } }),
      WalletTransactionModel.findOneAndUpdate(where, { $set: { direction: "credit" } }),
      WalletTransactionModel.updateOne(where, { $set: { status: "processing" } }),
      WalletTransactionModel.updateOne({ ...where, status: "success" }, { $set: { status: "reversed" } }),
      WalletTransactionModel.updateOne({ ...where, status: "success" }, { $set: { status: "failed" } }),
      WalletTransactionModel.updateOne(where, { $set: { reversedBy: line._id } }),
      WalletTransactionModel.updateOne(where, { $set: { failure: "" } }, { upsert: true }),
      WalletTransactionModel.replaceOne(where, { amount: 1 }),
      WalletTransactionModel.findOneAndReplace(where, { amount: 1 }),
      WalletTransactionModel.deleteOne(where),
      WalletTransactionModel.deleteMany({ walletId: wallet._id }),
      WalletTransactionModel.findOneAndDelete(where),
    ];
    for (const attempt of refused) await expect(attempt.setOptions(ALL_BUSINESSES)).rejects.toThrow(AppendOnlyError);
    const doc = (await WalletTransactionModel.findById(line._id).setOptions(ALL_BUSINESSES))!;
    await expect(doc.deleteOne()).rejects.toThrow(AppendOnlyError);
    doc.set("purpose", "changed");
    await expect(doc.save()).rejects.toThrow(AppendOnlyError);
    // What may change, may: a note on why it failed, Paystack's ids once known.
    await WalletTransactionModel.updateOne(where, { $set: { failure: "note", "paystack.transferId": "9" } }).setOptions(
      ALL_BUSINESSES,
    );
    expect(await WalletTransactionModel.findById(line._id).setOptions(ALL_BUSINESSES).lean()).toMatchObject({
      amount: N(1),
      failure: "note",
      paystack: { transferId: "9" },
    });
  });
});

describe("replay", () => {
  it("rebuilds every wallet's balance and hold exactly from its lines, and can repair one", async () => {
    const platform = await platformWallet(NG);
    const mine = await funded(500);
    const theirs = await funded(300, other.businessId);
    await post({
      reference: "pay",
      legs: [
        { wallet: platform, currency: "NGN", direction: "credit", amount: N(200), charge: N(3), category: "payment" },
        { wallet: theirs, currency: "NGN", direction: "credit", amount: N(200), charge: N(3), category: "payment" },
      ],
    });
    const spent = await debit(
      mine,
      { currency: "NGN", amount: N(50), charge: N(10), category: "payout" },
      { reference: "s" },
    );
    await reverse(spent._id);
    await hold(mine, { currency: "NGN", amount: N(70), category: "withdrawal" }, { reference: "h" });
    const gone = await hold(
      theirs,
      { currency: "NGN", amount: N(30), charge: N(10), category: "withdrawal" },
      { reference: "g" },
    );
    await settle(gone._id);
    const failed = await hold(theirs, { currency: "NGN", amount: N(1), category: "withdrawal" }, { reference: "f" });
    await release(failed._id);
    const empty = await businessWallet(owner.businessId, { mode: "live" });

    const all = await replay();
    expect(all).toHaveLength(4);
    expect(all.every((r) => r.matches)).toBe(true);
    const of = (id: unknown) => all.find((r) => r.walletId === String(id))!.rebuilt;
    expect(of(mine._id)).toEqual({ balance: N(500), held: N(70) });
    expect(of(theirs._id)).toEqual({ balance: N(300 + 197 - 40), held: 0 });
    expect(of(platform._id)).toEqual({ balance: N(197), held: 0 });
    expect(of(empty._id)).toEqual({ balance: 0, held: 0 });

    // Knocked out of line behind the ledger's back: replay sees it, and puts it right when asked.
    await mongoose.connection.collection("wallets").updateOne({ _id: mine._id }, { $set: { balance: 1, held: 0 } });
    const [seen] = await replay({ walletIds: [mine._id] });
    expect(seen).toMatchObject({ matches: false, stored: { balance: 1, held: 0 } });
    expect((await walletNow(mine._id)).balance).toBe(1);
    await replay({ walletIds: [mine._id], fix: true });
    expect(await walletNow(mine._id)).toMatchObject({ balance: N(500), held: N(70) });
    expect((await replay()).every((r) => r.matches)).toBe(true);
  });
});
