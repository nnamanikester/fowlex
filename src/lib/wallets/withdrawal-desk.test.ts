import { randomUUID } from "node:crypto";

import { Types } from "mongoose";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { BANK_WAIT_HOURS, sendCode, setBank, setPin } from "./security";
import { businessWallet } from "./service";
import { bulkApprove, checkWithdrawal, riskOf, withdrawalDesk, withdrawalDetail } from "./withdrawal-desk";
import {
  accountProblem,
  freezeWithdrawals,
  remindBankFix,
  requestWithdrawal,
  retryWithdrawal,
  reviewWithdrawal,
} from "./withdrawals";
import { type AdminUser, setAdmin, withAdminContext } from "@/lib/admin/context";
import type { CurrentUser } from "@/lib/auth/current-user";
import { outbox } from "@/lib/email";
import { clearBankCache } from "@/lib/paystack/banks";
import { resetSimulator } from "@/lib/paystack/simulator";
import * as transfers from "@/lib/paystack/transfers";
import { ALL_BUSINESSES, asPlatform } from "@/lib/tenancy/context";
import { AdminAuditModel } from "@/models/admin-audit";
import { WalletModel } from "@/models/wallet";
import { WalletSecurityModel } from "@/models/wallet-security";
import { WithdrawalModel } from "@/models/withdrawal";
import { actor, seatActors, seatMember } from "@/test/actors";
import { setupTestDb } from "@/test/db";
import { fundWallet } from "@/test/money";

setupTestDb();
let clock: Date;
beforeEach(() => {
  vi.stubEnv("PAYSTACK_SECRET_KEY", "");
  vi.stubEnv("PAYSTACK_SIMULATE", "1");
  clearBankCache();
  resetSimulator();
  outbox().length = 0;
  clock = new Date(Date.now() + 60_000);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const N = (naira: number) => naira * 100;
const PASSWORD = "a long farm password";
const PIN = "482915";
const DEVICE = { fingerprint: "phone-a", ip: "1.2.3.4", userAgent: "Phone A" };
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
/** Moves the test's clock on (13 minutes by default: a fresh code each time, five an hour at most). */
const tick = (ms = 13 * 60_000) => (clock = new Date(clock.getTime() + ms));
const refusal = (p: Promise<unknown>) =>
  p.then(
    () => null,
    (e: { status: number; code: string; message: string }) => ({ status: e.status, code: e.code, message: e.message }),
  );
const ADMIN: AdminUser = { id: String(new Types.ObjectId()), name: "Tola", email: "tola@fowlex.com", role: "treasury" };
const asAdmin = <T>(fn: () => Promise<T>, admin: AdminUser = ADMIN) =>
  withAdminContext({ ip: null, userAgent: null }, () =>
    asPlatform(async () => {
      setAdmin(admin);
      return fn();
    }),
  );

/** The latest code emailed to someone. */
function lastCode(email: string) {
  const mail = outbox()
    .filter((m) => m.to === email)
    .at(-1);
  return /\b(\d{6})\b/.exec(mail?.subject ?? "")?.[1] ?? "";
}

/** A fresh two-step code for `purpose`, as the person would read it from their email. */
async function code(user: CurrentUser, purpose: string) {
  tick();
  await sendCode(user, purpose, clock);
  return lastCode(user.email);
}

/** A business with two owners (Ada and Bola) and finance (Fola), each able to sign in, ₦1,000,000 in its wallet. */
async function business() {
  const owner = actor({ email: "ada@farm.ng", name: "Ada" });
  const second = actor({ farmId: owner.farmId, email: "bola@farm.ng", name: "Bola" });
  const finance = actor({ farmId: owner.farmId, role: "finance", email: "fola@farm.ng", name: "Fola" });
  await seatActors();
  for (const who of [owner, second, finance]) await seatMember(who, { password: PASSWORD });
  await fundWallet(owner.businessId, N(1_000_000));
  return { owner, second, finance };
}

async function pinFor(user: CurrentUser, device = DEVICE) {
  await setPin(user, { pin: PIN, password: PASSWORD, code: await code(user, "pin") }, device, clock);
}

async function bankFor(user: CurrentUser, accountNumber = "0123456781") {
  return setBank(user, { bankCode: "058", accountNumber, password: PASSWORD, code: await code(user, "bank") }, clock);
}

/** The owner's PIN and the bank account set, and the 48 hours since gone by. */
async function ready(user: CurrentUser) {
  await pinFor(user);
  await bankFor(user);
  tick(BANK_WAIT_HOURS * HOUR + 60_000);
}

async function withdraw(user: CurrentUser, amount: number, extra: Record<string, unknown> = {}, device = DEVICE) {
  const c = await code(user, "withdraw");
  return requestWithdrawal(user, { amountKobo: amount, pin: PIN, code: c, key: randomUUID(), ...extra }, device, clock);
}

/** The business's first withdrawal, through Fowlex's review, so the next ones go straight out. */
async function firstOne(user: CurrentUser) {
  const w = await withdraw(user, N(10_000));
  await asAdmin(() => reviewWithdrawal(w.id, { approve: true, reason: "First one, checked by phone" }, clock));
  return w;
}

const statusOf = async (id: string) =>
  (await WithdrawalModel.findOne({ _id: id }).setOptions(ALL_BUSINESSES).lean())?.status;

describe("riskOf: why a withdrawal deserves a look, in words", () => {
  const at = new Date("2026-12-20T10:00:00Z");
  const base = {
    amountKobo: N(50_000),
    reviewReasons: [] as string[],
    createdAt: at,
    device: DEVICE,
    bank: { accountNumber: "0123456781" },
  };
  const none = { usualKobo: null, paidInto: [] as string[], bankChangedAt: null, frozen: false };

  it("a first small one is low; nothing at all is low", () => {
    expect(riskOf({ ...base, reviewReasons: ["first"] } as never, none)).toEqual({
      level: "low",
      signals: [{ kind: "first", label: "Their first withdrawal", weight: 1 }],
    });
    expect(riskOf(base as never, none)).toEqual({ level: "low", signals: [] });
  });

  it("an account never paid before, where money went elsewhere, is high with anything else", () => {
    const paid = { ...none, paidInto: ["0000000001"] };
    const r = riskOf({ ...base, reviewReasons: ["many"] } as never, {
      ...paid,
      bankChangedAt: new Date(at.getTime() - 2 * DAY),
    });
    expect(r.level).toBe("high");
    expect(r.signals[0]).toMatchObject({
      kind: "new_bank",
      label: "To a bank account never paid before, changed 2 days before",
    });
    const label = (bankChangedAt: Date | null) => riskOf(base as never, { ...paid, bankChangedAt }).signals[0].label;
    expect(label(new Date(at.getTime() - HOUR))).toBe("To a bank account never paid before, changed hours before");
    expect(label(new Date(at.getTime() - DAY))).toBe("To a bank account never paid before, changed 1 day before");
    expect(label(new Date(at.getTime() - 60 * DAY))).toBe("To a bank account never paid before");
    expect(label(new Date(at.getTime() + HOUR))).toBe("To a bank account never paid before");
    expect(label(null)).toBe("To a bank account never paid before");
    // The account paid before, or nothing paid yet (the first account set): no signal.
    expect(riskOf(base as never, { ...none, paidInto: [base.bank.accountNumber] }).signals).toEqual([]);
    expect(riskOf(base as never, { ...none, bankChangedAt: new Date(at.getTime() - DAY) }).signals).toEqual([]);
  });

  it("reads the amount against the business's usual, else against the review amount", () => {
    expect(riskOf({ ...base, amountKobo: N(450_000) } as never, { ...none, usualKobo: N(85_000) }).signals).toEqual([
      { kind: "amount", label: "5.3× their usual (₦85,000)", weight: 3 },
    ]);
    expect(
      riskOf({ ...base, amountKobo: N(2_000_000) } as never, { ...none, usualKobo: N(100_000) }).signals[0].label,
    ).toBe("20× their usual (₦100,000)");
    expect(riskOf({ ...base, amountKobo: N(300_000) } as never, { ...none, usualKobo: N(100_000) })).toMatchObject({
      level: "medium",
      signals: [{ weight: 2 }],
    });
    const large = { ...base, reviewReasons: ["large"] };
    expect(riskOf(large as never, { ...none, usualKobo: N(40_000) }).signals[0].label).toBe(
      "Above the amount Fowlex reviews",
    );
    expect(riskOf(large as never, none).signals[0].label).toBe("Above the amount Fowlex reviews");
  });

  it("never says both 'first withdrawal' and 'new bank account': they can't both be true", () => {
    const first = { ...base, reviewReasons: ["first"] };
    // Money went to another account before: a new account, and not their first.
    const elsewhere = riskOf(first as never, { ...none, paidInto: ["0000000001"] });
    expect(elsewhere.signals.map((s) => s.kind)).toEqual(["new_bank"]);
    // Paid out before, to this same account (flagged first, one paid since): neither.
    expect(riskOf(first as never, { ...none, paidInto: [base.bank.accountNumber] }).signals).toEqual([]);
    // Nothing paid out ever: their first, never a new account.
    expect(riskOf(first as never, none).signals.map((s) => s.kind)).toEqual(["first"]);
  });

  it("names the speed and the device in words", () => {
    const r = riskOf({ ...base, reviewReasons: ["many", "new_device"] } as never, none);
    expect(r).toMatchObject({ level: "high" });
    expect(r.signals.map((s) => s.label)).toEqual([
      "Several asked for within an hour",
      "From a device they haven't used before",
    ]);
    const ua = (userAgent: string) =>
      riskOf({ ...base, reviewReasons: ["new_device"], device: { ...DEVICE, userAgent } } as never, none).signals[0]
        .label;
    expect(ua("Mozilla/5.0 (iPhone; CPU iPhone OS 17_2)")).toBe("From an iPhone they haven't used before");
    expect(ua("Mozilla/5.0 (Linux; Android 13)")).toBe("From an Android phone they haven't used before");
    expect(ua("Mozilla/5.0 (Macintosh; Intel Mac OS X)")).toBe("From a computer they haven't used before");
    expect(riskOf({ ...base, reviewReasons: ["new_device"], device: undefined } as never, none).signals[0].label).toBe(
      "From a device they haven't used before",
    );
  });
});

describe("the Withdrawals desk", () => {
  it("shows views with counts, the strip, search and pages; low-risk ones are approved together", async () => {
    const { owner } = await business();
    await ready(owner);
    const first = await withdraw(owner, N(10_000));
    expect(first.status).toBe("review");

    const desk = await asAdmin(() => withdrawalDesk({}, clock));
    expect(desk.counts).toMatchObject({ review: 1, all: 1, paid: 0 });
    expect(desk.rows).toHaveLength(1);
    expect(desk.rows[0]).toMatchObject({
      id: first.id,
      businessId: owner.businessId,
      risk: { level: "low", signals: [{ kind: "first" }] },
      retryOf: null,
      retriedAs: null,
    });
    expect(desk.strip).toMatchObject({
      decisions: 1,
      waitingKobo: N(10_000),
      withOwner: 0,
      failedThisWeek: 0,
      risk: { high: 0, medium: 0, low: 1 },
    });
    expect(desk.strip.oldestHours).toBe(0);
    // The totals row covers every withdrawal in the view, whatever page is shown; another view's are its own.
    expect(desk.sums.amountKobo).toBe(N(10_000));
    const past = await asAdmin(() => withdrawalDesk({ size: 5, page: 4 }, clock));
    expect(past.rows).toEqual([]);
    expect(past.sums.amountKobo).toBe(N(10_000));
    expect((await asAdmin(() => withdrawalDesk({ view: "paid" }, clock))).sums.amountKobo).toBe(0);
    // Search by the business's name; an unknown view falls back to the queue; sizes are kept sane.
    const name = desk.rows[0].businessName;
    expect((await asAdmin(() => withdrawalDesk({ q: name.slice(0, 4) }, clock))).total).toBe(1);
    expect((await asAdmin(() => withdrawalDesk({ q: "no such farm (" }, clock))).total).toBe(0);
    expect(await asAdmin(() => withdrawalDesk({ view: "nonsense", size: 1, page: -3 }, clock))).toMatchObject({
      page: 1,
      size: 5,
    });

    // Bulk: needs a reason and real ids; approves the low-risk, skips the rest with why.
    expect(await refusal(asAdmin(() => bulkApprove({ ids: [first.id], reason: "ok" }, clock)))).toMatchObject({
      code: "reason_required",
    });
    expect(await refusal(asAdmin(() => bulkApprove({ ids: ["x"], reason: "Checked the batch" }, clock)))).toMatchObject(
      {
        code: "invalid",
      },
    );
    const missing = String(new Types.ObjectId());
    const done = await asAdmin(() =>
      bulkApprove({ ids: [first.id, missing], reason: "Checked the batch by phone" }, clock),
    );
    expect(done).toEqual({ approved: 1, skipped: [{ id: missing, business: "", why: "Not found." }] });
    expect(await statusOf(first.id)).toBe("success");
    const again = await asAdmin(() => bulkApprove({ ids: [first.id], reason: "Checked the batch by phone" }, clock));
    expect(again.skipped[0].why).toBe("It isn't waiting for review.");

    const paid = await asAdmin(() => withdrawalDesk({ view: "paid" }, clock));
    expect(paid).toMatchObject({ total: 1, counts: { review: 0, paid: 1 } });

    // A large one from a new device after a history: medium or high, never approved in bulk.
    tick(HOUR);
    const big = await withdraw(owner, N(400_000), {}, { fingerprint: "phone-b", ip: "5.6.7.8", userAgent: "Android" });
    expect(big.status).toBe("review");
    const row = (await asAdmin(() => withdrawalDesk({}, clock))).rows[0];
    expect(row.risk.level).toBe("high");
    expect(row.risk.signals.map((s) => s.kind)).toEqual(["amount", "device"]);
    const skipped = await asAdmin(() => bulkApprove({ ids: [big.id], reason: "Checked the batch by phone" }, clock));
    expect(skipped).toMatchObject({ approved: 0, skipped: [{ why: "It needs a look of its own." }] });
  });

  it("a bulk approval that fails on the way says why", async () => {
    const { owner } = await business();
    await ready(owner);
    const w = await withdraw(owner, N(10_000));
    // Decided between reading and approving: reviewWithdrawal refuses it.
    vi.spyOn(WithdrawalModel, "findOneAndUpdate").mockReturnValueOnce({ lean: async () => null } as never);
    const out = await asAdmin(() => bulkApprove({ ids: [w.id], reason: "Checked the batch by phone" }, clock));
    expect(out.approved).toBe(0);
    expect(out.skipped[0].why).toMatch(/decided already/);
  });

  it("tells one withdrawal's story, asks Paystack, and sends a failed one again once", async () => {
    const { owner } = await business();
    await ready(owner);
    await firstOne(owner);
    const send = vi.spyOn(transfers, "initiateTransfer");
    send.mockResolvedValueOnce({
      httpStatus: 400,
      status: false,
      message: "The receiving bank is not available right now",
      data: null,
    });
    const failed = await withdraw(owner, N(5_000));
    expect(failed.status).toBe("failed");
    expect((await asAdmin(() => withdrawalDesk({ view: "failed" }, clock))).strip.failedThisWeek).toBe(1);

    const detail = await asAdmin(() => withdrawalDetail(failed.id, clock));
    expect(detail.paystack).toMatchObject({ status: "failed", checkable: false });
    expect(detail.wallet.availableKobo).toBeGreaterThan(0);
    expect(detail.rules.reviewAboveKobo).toBeGreaterThan(0);
    expect(detail.events.map((e) => e.title)).toEqual([
      "Ada asked for ₦5,000",
      "Sent to Paystack",
      "The transfer failed",
    ]);
    expect(await refusal(asAdmin(() => withdrawalDetail("nope")))).toMatchObject({ status: 404 });
    expect(await refusal(asAdmin(() => checkWithdrawal("nope")))).toMatchObject({ status: 404 });
    expect((await asAdmin(() => checkWithdrawal(failed.id, clock))).withdrawal.status).toBe("failed");

    // The guards: a reason, a failed one, not frozen, the same bank, the money still there.
    expect(await refusal(asAdmin(() => retryWithdrawal(failed.id, { reason: "x" }, clock)))).toMatchObject({
      code: "reason_required",
    });
    expect(
      await refusal(asAdmin(() => retryWithdrawal("nope", { reason: "The bank is fixed now" }, clock))),
    ).toMatchObject({
      status: 404,
    });
    const paid = (await WithdrawalModel.findOne({ businessId: owner.businessId, status: "success" })
      .setOptions(ALL_BUSINESSES)
      .lean())!;
    expect(
      await refusal(asAdmin(() => retryWithdrawal(String(paid._id), { reason: "The bank is fixed now" }, clock))),
    ).toMatchObject({ code: "not_failed" });
    await asAdmin(() =>
      freezeWithdrawals({ frozen: true, businessId: owner.businessId, reason: "Checking a dispute" }),
    );
    expect(
      await refusal(asAdmin(() => retryWithdrawal(failed.id, { reason: "The bank is fixed now" }, clock))),
    ).toMatchObject({
      code: "frozen",
    });
    await asAdmin(() =>
      freezeWithdrawals({ frozen: false, businessId: owner.businessId, reason: "Dispute sorted out" }),
    );
    const wallet = await businessWallet(owner.businessId);
    await WalletModel.updateOne({ _id: wallet._id }, { $inc: { held: wallet.balance - wallet.held } }).setOptions(
      ALL_BUSINESSES,
    );
    expect(
      await refusal(asAdmin(() => retryWithdrawal(failed.id, { reason: "The bank is fixed now" }, clock))),
    ).toMatchObject({
      code: "short",
    });
    await WalletModel.updateOne({ _id: wallet._id }, { $set: { held: wallet.held } }).setOptions(ALL_BUSINESSES);

    // Sent again: a new withdrawal, held and sent, linked both ways, audited; never twice.
    const again = await asAdmin(() => retryWithdrawal(failed.id, { reason: "The bank fixed the name" }, clock));
    expect(again).toMatchObject({ status: "success", amountKobo: N(5_000), reference: `${failed.reference}-r1` });
    const source = (await WithdrawalModel.findOne({ _id: failed.id }).setOptions(ALL_BUSINESSES).lean())!;
    expect(String(source.retriedAs)).toBe(again.id);
    const [audit] = await AdminAuditModel.find({ action: "withdrawal.review", kind: "retry" }).lean();
    expect(audit).toMatchObject({ reason: "The bank fixed the name", after: { retriedAs: again.id } });
    expect(
      await refusal(asAdmin(() => retryWithdrawal(failed.id, { reason: "Once more, please" }, clock))),
    ).toMatchObject({
      code: "retried",
    });
    const story = await asAdmin(() => withdrawalDetail(failed.id, clock));
    expect(story.withdrawal.retriedAs).toBe(again.id);
    expect(story.events.map((e) => e.title)).toContain("Sent again by Tola (Fowlex)");
    const desk = await asAdmin(() => withdrawalDesk({ view: "failed" }, clock));
    // Sent again, it no longer counts as failed this week.
    expect(desk.strip.failedThisWeek).toBe(0);
    expect(
      (await asAdmin(() => withdrawalDesk({ view: "all" }, clock))).rows.find((r) => r.id === again.id)?.retryOf,
    ).toBe(failed.id);

    // Two at once: the claim lets one through.
    await WithdrawalModel.updateOne({ _id: failed.id }, { $set: { retriedAs: null } }).setOptions(ALL_BUSINESSES);
    vi.spyOn(WithdrawalModel, "updateOne").mockResolvedValueOnce({ modifiedCount: 0 } as never);
    expect(await refusal(asAdmin(() => retryWithdrawal(failed.id, { reason: "A second click" }, clock)))).toMatchObject(
      {
        code: "retried",
      },
    );
  });

  it("tells a failure of the account itself from a passing one", () => {
    for (const f of [
      "The account number doesn't match the account name.",
      "Account name mismatch",
      "The bank returned it: account closed.",
      "Invalid account number",
      "Could not resolve account name",
      "Destination account is dormant",
    ])
      expect(accountProblem(f)).toBe(true);
    for (const f of [
      "The receiving bank is not available right now",
      "Transfer timed out",
      "The transfer never reached Paystack. Nothing was sent; the money is back in the wallet.",
      "",
    ])
      expect(accountProblem(f)).toBe(false);
  });

  it("won't send again a failure of the account itself, and emails the owners to fix it instead", async () => {
    const { owner } = await business();
    await ready(owner);
    await firstOne(owner);
    vi.spyOn(transfers, "initiateTransfer").mockResolvedValueOnce({
      httpStatus: 400,
      status: false,
      message: "The account number doesn't match the account name.",
      data: null,
    });
    const failed = await withdraw(owner, N(5_000));
    expect(failed.status).toBe("failed");
    expect((await asAdmin(() => withdrawalDetail(failed.id, clock))).retry).toBe("fix_bank");
    expect(
      await refusal(asAdmin(() => retryWithdrawal(failed.id, { reason: "The bank is fixed now" }, clock))),
    ).toMatchObject({ status: 409, code: "fix_bank" });

    outbox().length = 0;
    expect(await refusal(asAdmin(() => remindBankFix(failed.id, { reason: "x" })))).toMatchObject({
      code: "reason_required",
    });
    expect(await refusal(asAdmin(() => remindBankFix("nope", { reason: "Owner asked what to do" })))).toMatchObject({
      status: 404,
    });
    expect(await asAdmin(() => remindBankFix(failed.id, { reason: "Owner asked what to do" }))).toEqual({ told: true });
    // Every owner (Ada and Bola) hears it again, with the step to take.
    const told = outbox().filter((m) => m.text.includes("Fix the business's bank account on the wallet page"));
    expect(told.map((m) => m.to).sort()).toEqual(["ada@farm.ng", "bola@farm.ng"]);
    const [audit] = await AdminAuditModel.find({ action: "withdrawal.review", kind: "remind" }).lean();
    expect(audit).toMatchObject({ reason: "Owner asked what to do" });

    // A passing failure, or one not failed, isn't for this.
    const paid = (await WithdrawalModel.findOne({ businessId: owner.businessId, status: "success" })
      .setOptions(ALL_BUSINESSES)
      .lean())!;
    expect(
      await refusal(asAdmin(() => remindBankFix(String(paid._id), { reason: "Owner asked what to do" }))),
    ).toMatchObject({ code: "not_bank" });
    vi.spyOn(transfers, "initiateTransfer").mockResolvedValueOnce({
      httpStatus: 400,
      status: false,
      message: "The receiving bank is not available right now",
      data: null,
    });
    tick(HOUR);
    const passing = await withdraw(owner, N(5_000));
    expect((await asAdmin(() => withdrawalDetail(passing.id, clock))).retry).toBe("send_again");
    expect((await asAdmin(() => withdrawalDetail(paid._id.toString(), clock))).retry).toBeNull();
  });

  it("refuses to send again to a bank account that has changed", async () => {
    const { owner } = await business();
    await ready(owner);
    await firstOne(owner);
    vi.spyOn(transfers, "initiateTransfer").mockResolvedValueOnce({
      httpStatus: 400,
      status: false,
      message: "The receiving bank is not available right now",
      data: null,
    });
    const failed = await withdraw(owner, N(5_000));
    await WalletSecurityModel.updateOne(
      { businessId: owner.businessId },
      { $set: { "bank.recipientCode": "RCP_other" } },
    );
    expect(
      await refusal(asAdmin(() => retryWithdrawal(failed.id, { reason: "The bank is fixed now" }, clock))),
    ).toMatchObject({
      code: "bank_changed",
    });
  });

  it("a sent one still on its way can be checked; the story shows a second owner and a rejection", async () => {
    const { owner } = await business();
    await ready(owner);
    await firstOne(owner);
    vi.spyOn(transfers, "initiateTransfer").mockResolvedValueOnce({
      httpStatus: 200,
      status: true,
      message: "Queued",
      data: { status: "pending", id: 7 },
    });
    const verify = vi.spyOn(transfers, "verifyTransfer");
    verify.mockResolvedValueOnce({ status: "pending", transferCode: null, transferId: "7", feeKobo: 0 });
    const w = await withdraw(owner, N(5_000));
    expect(w.status).toBe("pending");
    expect((await asAdmin(() => withdrawalDetail(w.id, clock))).paystack.checkable).toBe(true);
    verify.mockResolvedValueOnce({ status: "success", transferCode: "TRF_7", transferId: "7", feeKobo: 2_500 });
    const checked = await asAdmin(() => checkWithdrawal(w.id, clock));
    expect(checked.withdrawal.status).toBe("success");
    expect(checked.events.at(-1)).toMatchObject({ title: "Paid into the bank account", tone: "success" });

    // A second owner's approval, then Fowlex's no: closed, the money back.
    tick(HOUR);
    const big = await withdraw(owner, N(900_000), {}, { ...DEVICE, fingerprint: "phone-z", userAgent: "" });
    expect(big.status).toBe("review");
    await WithdrawalModel.updateOne(
      { _id: big.id },
      { $set: { approval: { aboveKobo: N(1), expiresAt: clock, by: { id: null, name: "Bola" }, at: clock } } },
    ).setOptions(ALL_BUSINESSES);
    await asAdmin(() => reviewWithdrawal(big.id, { approve: false, reason: "Couldn't reach the owner" }, clock));
    const story = await asAdmin(() => withdrawalDetail(big.id, clock));
    expect(story.events.map((e) => e.title)).toEqual(
      expect.arrayContaining([
        "Approved by Bola",
        "Rejected by Tola (Fowlex)",
        "Closed: rejected; the money is back in the wallet",
      ]),
    );
    expect(story.events[0].detail).toBe("at 1.2.3.4");
  });
});
