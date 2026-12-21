import { randomUUID } from "node:crypto";

import { Types } from "mongoose";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { checkWaitingMoney, waitingMoney } from "./checks";
import { settleWallets } from "./jobs";
import { position } from "./platform";
import {
  accountLabel,
  BANK_WAIT_HOURS,
  bankReadyAt,
  checkCode,
  checkPin,
  deviceOf,
  maskEmail,
  notifyOwners,
  saveWalletSecurity,
  sendCode,
  setBank,
  setPin,
} from "./security";
import { fundBusinessWallet } from "./funding";
import { credit } from "./ledger";
import { businessWallet, platformWallet } from "./service";
import {
  allWithdrawalRules,
  approveWithdrawal,
  declineWithdrawal,
  freezeWithdrawals,
  previewWithdrawal,
  referenceFor,
  requestWithdrawal,
  reviewWithdrawal,
  saveWithdrawalRules,
  sendWithdrawal,
  settleWithdrawal,
  syncWithdrawal,
  withdrawalQueue,
  withdrawalRules,
  withdrawPanel,
} from "./withdrawals";
import { type AdminUser, setAdmin, withAdminContext } from "@/lib/admin/context";
import type { CurrentUser } from "@/lib/auth/current-user";
import { outbox } from "@/lib/email";
import { clearBankCache } from "@/lib/paystack/banks";
import { resetSimulator } from "@/lib/paystack/simulator";
import * as transfers from "@/lib/paystack/transfers";
import { handleWebhook } from "@/lib/paystack/webhook";
import { ALL_BUSINESSES, asPlatform } from "@/lib/tenancy/context";
import { AdminAuditModel } from "@/models/admin-audit";
import { AuditLogModel } from "@/models/audit-log";
import { ExpenseModel } from "@/models/expense";
import { PlatformSettingsModel } from "@/models/platform-settings";
import { VerificationCodeModel } from "@/models/verification-code";
import { WalletSecurityModel } from "@/models/wallet-security";
import { WalletTransactionModel } from "@/models/wallet-transaction";
import { WithdrawalModel } from "@/models/withdrawal";
import { WithdrawalPinModel } from "@/models/withdrawal-pin";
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

const held = async (businessId: string) => (await businessWallet(businessId)).held;
const statusOf = async (id: string) =>
  (await WithdrawalModel.findOne({ _id: id }).setOptions(ALL_BUSINESSES).lean())?.status;

describe("withdrawals: proof each time", () => {
  it("a withdrawal without the PIN and the code is refused, and nothing is held", async () => {
    const { owner } = await business();
    await bankFor(owner);
    tick(BANK_WAIT_HOURS * HOUR + 60_000);
    // No PIN set yet.
    expect(await refusal(withdraw(owner, N(10_000)))).toMatchObject({ status: 409, code: "no_pin" });
    await pinFor(owner);
    // No PIN given.
    expect(await refusal(withdraw(owner, N(10_000), { pin: "" }))).toMatchObject({ code: "wrong_pin" });
    // The PIN, but no code.
    expect(
      await refusal(requestWithdrawal(owner, { amountKobo: N(10_000), pin: PIN, key: randomUUID() }, DEVICE, clock)),
    ).toMatchObject({ status: 400, code: "wrong_code" });
    // A code for something else.
    const other = await code(owner, "bank");
    expect(
      await refusal(
        requestWithdrawal(owner, { amountKobo: N(10_000), pin: PIN, code: other, key: randomUUID() }, DEVICE, clock),
      ),
    ).toMatchObject({ code: "wrong_code" });
    expect(await held(owner.businessId)).toBe(0);
    expect(await WithdrawalModel.countDocuments({ businessId: owner.businessId })).toBe(0);
    // A bad key is a screen to start again.
    expect(await refusal(requestWithdrawal(owner, { key: "x" }, DEVICE, clock))).toMatchObject({
      code: "invalid",
    });
  });

  it("locks the PIN for 30 minutes after five wrong tries; a reset with password and code lifts it", async () => {
    const { owner } = await business();
    await ready(owner);
    for (let i = 1; i <= 4; i++)
      expect(await refusal(withdraw(owner, N(10_000), { pin: "111112" }))).toMatchObject({ code: "wrong_pin" });
    expect(await refusal(withdraw(owner, N(10_000), { pin: "111112" }))).toMatchObject({
      status: 429,
      code: "pin_locked",
    });
    // Locked: even the right PIN waits.
    expect(await refusal(withdraw(owner, N(10_000)))).toMatchObject({ code: "pin_locked" });
    const panel = await withdrawPanel(owner, clock);
    expect(panel.pin.lockedUntil).not.toBeNull();
    const events = await AuditLogModel.find({ businessId: owner.businessId, event: "withdrawal_pin_locked" }).lean();
    expect(events).toHaveLength(1);
    // A reset (password and code) lifts the lock.
    await pinFor(owner);
    expect((await withdraw(owner, N(10_000))).status).toBe("review");
    // Or the lock simply runs out: 30 minutes on.
    for (let i = 1; i <= 5; i++) await refusal(withdraw(owner, N(10_000), { pin: "111112" }));
    tick(31 * 60_000);
    expect((await withdraw(owner, N(10_000))).status).toBe("review");
  });

  it("sets a PIN only with the password, a code and a PIN that isn't a pattern", async () => {
    const { owner, finance } = await business();
    expect(await refusal(setPin(owner, { pin: "123456" }, DEVICE, clock))).toMatchObject({ code: "weak_pin" });
    expect(await refusal(setPin(owner, { pin: "999999" }, DEVICE, clock))).toMatchObject({ code: "weak_pin" });
    expect(await refusal(setPin(owner, { pin: "12345" }, DEVICE, clock))).toMatchObject({ code: "invalid_pin" });
    expect(await refusal(setPin(owner, { pin: PIN, password: "wrong" }, DEVICE, clock))).toMatchObject({
      code: "wrong_password",
    });
    expect(await refusal(setPin(owner, { pin: PIN, password: PASSWORD, code: "000000" }, DEVICE, clock))).toMatchObject(
      { code: "wrong_code" },
    );
    // Finance can't, until an owner allows finance to withdraw.
    expect(await refusal(setPin(finance, { pin: PIN }, DEVICE, clock))).toMatchObject({ status: 403 });
    await pinFor(owner);
    const pin = await WithdrawalPinModel.findOne({ userId: owner.id }).select("+pinHash").lean();
    expect(pin?.pinHash).not.toContain(PIN);
    expect(pin?.devices).toEqual(["phone-a"]);
  });
});

describe("withdrawals: two-step codes", () => {
  it("are six digits by email, hashed, single use, ten minutes, five tries, and rate-limited", async () => {
    const { owner } = await business();
    tick();
    expect(await sendCode(owner, "withdraw", clock)).toEqual({ sentTo: "a•••@farm.ng", minutes: 10 });
    const sent = lastCode(owner.email);
    expect(sent).toMatch(/^\d{6}$/);
    const stored = await VerificationCodeModel.findOne({ userId: owner.id }).lean();
    expect(stored?.codeHash).not.toContain(sent);
    // Too soon for another.
    expect(await refusal(sendCode(owner, "withdraw", new Date(clock.getTime() + 5_000)))).toMatchObject({
      status: 429,
      code: "too_soon",
    });
    // Right once, never twice.
    await checkCode(owner, "withdraw", sent, { now: clock });
    expect(await refusal(checkCode(owner, "withdraw", sent, { now: clock }))).toMatchObject({ code: "wrong_code" });
    // Run out after ten minutes.
    const late = await code(owner, "withdraw");
    expect(
      await refusal(checkCode(owner, "withdraw", late, { now: new Date(clock.getTime() + 11 * 60_000) })),
    ).toMatchObject({ code: "wrong_code" });
    // Five wrong tries spend it.
    const right = await code(owner, "withdraw");
    const wrong = right === "000001" ? "000002" : "000001";
    for (let i = 0; i < 5; i++) await refusal(checkCode(owner, "withdraw", wrong, { now: clock }));
    expect(await refusal(checkCode(owner, "withdraw", right, { now: clock }))).toMatchObject({ code: "wrong_code" });
    // Not a code at all, or for nothing.
    expect(await refusal(checkCode(owner, "withdraw", "12ab", { now: clock }))).toMatchObject({ code: "wrong_code" });
    expect(await refusal(sendCode(owner, "nothing", clock))).toMatchObject({ code: "invalid" });
    // Five an hour at most.
    tick(2 * HOUR);
    for (let i = 0; i < 5; i++) await sendCode(owner, "pin", (tick(60_000), clock));
    expect(await refusal(sendCode(owner, "pin", (tick(60_000), clock)))).toMatchObject({ code: "too_many_codes" });
    expect(maskEmail("ada@farm.ng")).toBe("a•••@farm.ng");
  });
});

describe("withdrawals: the bank account", () => {
  it("a bank change blocks withdrawals for 48 hours, and every owner hears of it", async () => {
    const { owner, second } = await business();
    await pinFor(owner);
    expect(await refusal(withdraw(owner, N(10_000)))).toMatchObject({ status: 409, code: "no_bank" });
    const bank = await bankFor(owner);
    // The bank's own name for it, and a Paystack recipient.
    expect(bank).toMatchObject({ accountName: "CHIOMA EZE", recipientCode: "RCP_sim0580123456781" });
    const told = outbox().filter((m) => /bank account for withdrawals changed/.test(m.subject));
    expect(told.map((m) => m.to).sort()).toEqual(["ada@farm.ng", "bola@farm.ng"]);
    expect(await refusal(withdraw(owner, N(10_000)))).toMatchObject({ status: 409, code: "bank_wait" });
    tick(47 * HOUR);
    expect(await refusal(withdraw(owner, N(10_000)))).toMatchObject({ code: "bank_wait" });
    tick(HOUR + 60_000);
    expect((await withdraw(owner, N(10_000))).status).toBe("review");
    // Changing it again starts the wait again.
    await bankFor(owner, "0123456782");
    expect(await refusal(withdraw(owner, N(10_000)))).toMatchObject({ code: "bank_wait" });
    expect((await withdrawPanel(owner, clock)).bankReadyAt).not.toBeNull();
    // Only owners change it, with their password and a code.
    expect(await refusal(setBank({ ...second, role: "finance" }, {}, clock))).toMatchObject({ status: 403 });
    expect(await refusal(setBank(owner, { password: "nope" }, clock))).toMatchObject({ code: "wrong_password" });
  });

  it("a bank change after a withdrawal was asked for cancels it before it's sent", async () => {
    const { owner } = await business();
    await ready(owner);
    const w = await withdraw(owner, N(10_000));
    tick();
    await bankFor(owner, "0123456782");
    await asAdmin(() => reviewWithdrawal(w.id, { approve: true, reason: "Looked fine on review" }, clock));
    expect(await statusOf(w.id)).toBe("cancelled");
    expect(await held(owner.businessId)).toBe(0);
  });
});

describe("money Fowlex funded", () => {
  it("is withdrawn like any other", async () => {
    const owner = actor({ email: "ada@farm.ng", name: "Ada" });
    await seatActors();
    await seatMember(owner, { password: PASSWORD });
    // ₦60,000 of Fowlex's own in Paystack; ₦50,000 of it given to the business.
    const NG = { countryCode: "NG", currency: "NGN" };
    await credit(
      await platformWallet(NG),
      { currency: "NGN", amount: N(60_000), category: "adjustment" },
      { reference: "ours" },
    );
    await asAdmin(() =>
      fundBusinessWallet(owner.businessId, {
        key: randomUUID(),
        amountKobo: N(50_000),
        reason: "Making up for the outage",
        confirm: "Fowlex Farms",
      }),
    );
    await ready(owner);
    const w = await withdraw(owner, N(10_000));
    expect(w.status).toBe("review");
    const sent = await asAdmin(() =>
      reviewWithdrawal(w.id, { approve: true, reason: "Called the owner to check" }, clock),
    );
    expect(sent.status).toBe("success");
    expect(await businessWallet(owner.businessId)).toMatchObject({ balance: N(50_000) - N(10_025), held: 0 });
    // What left Paystack left the platform wallet; Fowlex's own is what it was after the funding.
    expect(await position(NG)).toMatchObject({ platform: N(60_000) - N(10_025), ours: N(10_000) });
  });
});

describe("withdrawals: Fowlex's review", () => {
  it("the first withdrawal waits for review: approved it's sent, and the wallets follow", async () => {
    const { owner } = await business();
    await ready(owner);
    const preview = await previewWithdrawal(owner, N(10_000));
    expect(preview).toMatchObject({
      enough: true,
      charges: { amount: N(10_000), paystackFee: N(25), total: N(10_025) },
    });
    const w = await withdraw(owner, N(10_000));
    expect(w).toMatchObject({ status: "review", reviewReasons: ["first"], charges: { total: N(10_025) } });
    expect(await held(owner.businessId)).toBe(N(10_025));
    // Every owner heard it was asked for.
    expect(outbox().filter((m) => /Withdrawal of ₦10,000.00 by Ada/.test(m.subject))).toHaveLength(2);
    const queue = await asAdmin(() => withdrawalQueue());
    expect(queue.review.rows.map((r) => r.id)).toEqual([w.id]);
    expect(queue.review).toMatchObject({ total: 1, page: 1, size: 50 });
    expect(queue.can).toEqual({ review: true, freeze: true });

    const before = await position({ countryCode: "NG", currency: "NGN" });
    const sent = await asAdmin(() =>
      reviewWithdrawal(w.id, { approve: true, reason: "Called the owner to check" }, clock),
    );
    expect(sent.status).toBe("success");
    const wallet = await businessWallet(owner.businessId);
    expect(wallet).toMatchObject({ balance: N(1_000_000) - N(10_025), held: 0 });
    const after = await position({ countryCode: "NG", currency: "NGN" });
    // What left Paystack (₦10,000 and its ₦25 fee) left the platform wallet; the business owes nothing more.
    expect(before.platform - after.platform).toBe(N(10_025));
    expect(after.ours).toBe(before.ours);
    const lines = await WalletTransactionModel.find({ reference: w.reference }).setOptions(ALL_BUSINESSES).lean();
    expect(lines.map((l) => [l.ownerType, l.category, l.status]).sort()).toEqual([
      ["business", "withdrawal", "success"],
      ["platform", "withdrawal", "success"],
    ]);
    // The charges are the business's bank charges, once; the device is known now.
    expect(await ExpenseModel.countDocuments({ businessId: owner.businessId, "source.kind": "withdrawal-fee" })).toBe(
      1,
    );
    expect(outbox().some((m) => /Withdrawal sent/.test(m.subject))).toBe(true);
    const [audit] = await AdminAuditModel.find({ action: "withdrawal.review" }).lean();
    expect(audit).toMatchObject({ kind: "approve", reason: "Called the owner to check" });
    // The next goes straight out.
    expect((await withdraw(owner, N(5_000))).status).toBe("success");
  });

  it("rejected, its money is back; a reason is needed, and only once", async () => {
    const { owner } = await business();
    await ready(owner);
    const w = await withdraw(owner, N(10_000));
    expect(await refusal(asAdmin(() => reviewWithdrawal(w.id, { approve: false, reason: "no" })))).toMatchObject({
      code: "reason_required",
    });
    expect(await refusal(asAdmin(() => reviewWithdrawal(w.id, { reason: "Not sure what to do" })))).toMatchObject({
      code: "invalid",
    });
    const r = await asAdmin(() => reviewWithdrawal(w.id, { approve: false, reason: "Owner didn't recognise it" }));
    expect(r).toMatchObject({ status: "rejected", decision: { approved: false, reason: "Owner didn't recognise it" } });
    expect(await held(owner.businessId)).toBe(0);
    expect(outbox().some((m) => /Withdrawal stopped/.test(m.subject))).toBe(true);
    expect(
      await refusal(asAdmin(() => reviewWithdrawal(w.id, { approve: true, reason: "Changed my mind now" }))),
    ).toMatchObject({ status: 404 });
    expect(
      await refusal(asAdmin(() => reviewWithdrawal("nope", { approve: true, reason: "Changed my mind now" }))),
    ).toMatchObject({
      status: 404,
    });
  });

  it("pauses for review on a new device, a large amount, or too many in an hour", async () => {
    const { owner } = await business();
    await ready(owner);
    await firstOne(owner);
    const other = { fingerprint: "laptop-b", ip: "5.6.7.8", userAgent: "Laptop B" };
    expect((await withdraw(owner, N(5_000), {}, other)).reviewReasons).toEqual(["new_device"]);
    await asAdmin(() =>
      saveWithdrawalRules({
        countryCode: "NG",
        currency: "NGN",
        minMinor: N(1_000),
        maxPerWithdrawalMinor: N(500_000),
        maxPerDayMinor: N(900_000),
        reviewAboveMinor: N(50_000),
        maxPerHour: 3,
        reason: "Tighter while we watch",
      }),
    );
    expect((await withdraw(owner, N(60_000))).reviewReasons).toEqual(["large"]);
    // An hour on: three go straight out, the fourth within the hour pauses.
    tick(2 * HOUR);
    for (let i = 0; i < 3; i++) expect((await withdraw(owner, N(5_000))).status).toBe("success");
    expect((await withdraw(owner, N(5_000))).reviewReasons).toEqual(["many"]);
  });
});

describe("withdrawals: limits", () => {
  it("keeps to the country's least, most at once and most in a day, which the console changes", async () => {
    const { owner } = await business();
    await ready(owner);
    await firstOne(owner);
    expect(await refusal(withdraw(owner, N(999)))).toMatchObject({ code: "below_minimum" });
    expect(await refusal(withdraw(owner, N(5_000_001)))).toMatchObject({ code: "above_maximum" });
    expect(await refusal(withdraw(owner, 12.5))).toMatchObject({ code: "invalid_amount" });
    const rules = {
      countryCode: "NG",
      currency: "NGN",
      minMinor: N(1_000),
      maxPerWithdrawalMinor: N(30_000),
      maxPerDayMinor: N(40_000),
      reviewAboveMinor: N(1_000_000),
      maxPerHour: 10,
      reason: "Small business, small limits",
    };
    expect(await refusal(asAdmin(() => saveWithdrawalRules({ ...rules, reason: "" })))).toMatchObject({
      code: "reason_required",
    });
    expect(await refusal(asAdmin(() => saveWithdrawalRules({ ...rules, countryCode: "GH" })))).toMatchObject({
      code: "invalid",
    });
    expect(await refusal(asAdmin(() => saveWithdrawalRules({ ...rules, minMinor: -1 })))).toMatchObject({
      code: "invalid",
    });
    expect(await refusal(asAdmin(() => saveWithdrawalRules({ ...rules, maxPerDayMinor: N(10_000) })))).toMatchObject({
      code: "invalid",
    });
    expect(await refusal(asAdmin(() => saveWithdrawalRules({ ...rules, maxPerHour: 0 })))).toMatchObject({
      code: "invalid",
    });
    await asAdmin(() => saveWithdrawalRules(rules));
    expect(await withdrawalRules({ countryCode: "NG", currency: "NGN" })).toMatchObject({ maxPerDayMinor: N(40_000) });
    expect((await asAdmin(() => allWithdrawalRules()))[0]).toMatchObject({ maxPerWithdrawalMinor: N(30_000) });
    // ₦10,000 went in the first; ₦25,000 more fits, then nothing over ₦40,000 in 24 hours.
    expect((await withdraw(owner, N(25_000))).status).toBe("success");
    const over = await refusal(withdraw(owner, N(6_000)));
    expect(over).toMatchObject({ code: "above_daily" });
    expect(over?.message).toContain("up to ₦5,000.00 now");
    tick(25 * HOUR);
    expect((await withdraw(owner, N(6_000))).status).toBe("success");
    const audited = await AdminAuditModel.find({ action: "withdrawals.freeze", kind: "withdrawal_rules" }).lean();
    expect(audited).toHaveLength(1);
  });

  it("refuses more than the wallet can cover, with the charges", async () => {
    const { owner } = await business();
    await ready(owner);
    const all = (await businessWallet(owner.businessId)).balance;
    expect(await refusal(withdraw(owner, Math.min(all, N(5_000_000))))).toMatchObject({ code: "insufficient_funds" });
    expect((await previewWithdrawal(owner, N(1_000_000))).enough).toBe(false);
    expect(await refusal(previewWithdrawal(owner, "x"))).toMatchObject({ code: "invalid_amount" });
  });
});

describe("withdrawals: a second owner", () => {
  it("an amount over the business's two-person limit waits for a second owner, never the one who asked", async () => {
    const { owner, second } = await business();
    await ready(owner);
    await pinFor(second);
    await firstOne(owner);
    expect(
      await refusal(saveWalletSecurity(second, { financeMayWithdraw: false, approvalAboveKobo: -5 }, clock)),
    ).toMatchObject({
      code: "invalid_amount",
    });
    expect(await refusal(saveWalletSecurity(second, { approvalAboveKobo: null }, clock))).toMatchObject({
      code: "invalid",
    });
    await saveWalletSecurity(
      owner,
      {
        financeMayWithdraw: false,
        approvalAboveKobo: N(50_000),
        password: PASSWORD,
        code: await code(owner, "settings"),
      },
      clock,
    );
    expect((await withdraw(owner, N(50_000))).status).toBe("success");
    const w = await withdraw(owner, N(60_000));
    expect(w.status).toBe("approval");
    expect(await held(owner.businessId)).toBe(N(60_050));
    // Not the one who asked; not without PIN and code.
    expect(await refusal(approveWithdrawal(owner, w.id, {}, clock))).toMatchObject({ code: "own_withdrawal" });
    expect(await refusal(approveWithdrawal(second, w.id, { pin: PIN }, clock))).toMatchObject({ code: "wrong_code" });
    const panel = await withdrawPanel(second, clock);
    expect(panel.withdrawals.rows.find((x) => x.id === w.id)?.canApprove).toBe(true);
    expect(panel.waiting.map((x) => x.id)).toEqual([w.id]);
    expect((await withdrawPanel(owner, clock)).waiting).toEqual([]);
    const done = await approveWithdrawal(second, w.id, { pin: PIN, code: await code(second, "approve") }, clock);
    expect(done).toMatchObject({ status: "success", approval: { byName: "Bola" } });
    expect(await refusal(approveWithdrawal(second, w.id, {}, clock))).toMatchObject({ code: "not_waiting" });
    expect(await refusal(declineWithdrawal(second, w.id))).toMatchObject({ code: "not_waiting" });
    expect(await refusal(approveWithdrawal(second, "nope", {}, clock))).toMatchObject({ status: 404 });
  });

  it("expires after 24 hours (the money back), and another owner can decline it", async () => {
    const { owner, second, finance } = await business();
    await ready(owner);
    await firstOne(owner);
    await saveWalletSecurity(
      owner,
      {
        financeMayWithdraw: true,
        approvalAboveKobo: N(20_000),
        password: PASSWORD,
        code: await code(owner, "settings"),
      },
      clock,
    );
    const late = await withdraw(owner, N(30_000));
    tick(25 * HOUR);
    expect(await refusal(approveWithdrawal(second, late.id, {}, clock))).toMatchObject({ code: "expired" });
    expect(await statusOf(late.id)).toBe("expired");
    const sleeping = await withdraw(owner, N(30_000));
    tick(25 * HOUR);
    await settleWallets(clock, { businessId: owner.businessId });
    expect(await statusOf(sleeping.id)).toBe("expired");
    const declined = await withdraw(owner, N(30_000));
    expect(await refusal(declineWithdrawal(finance, declined.id))).toMatchObject({ status: 403 });
    expect((await declineWithdrawal(second, declined.id)).status).toBe("rejected");
    const mine = await withdraw(owner, N(30_000));
    expect((await declineWithdrawal(owner, mine.id)).status).toBe("cancelled");
    expect(await held(owner.businessId)).toBe(0);
    expect(outbox().some((m) => /not approved in time/.test(m.subject))).toBe(true);
  });

  it("with no other owner to approve, Fowlex reviews it instead; finance withdraws only when allowed", async () => {
    const owner = actor({ email: "solo@farm.ng", name: "Solo" });
    const finance = actor({ farmId: owner.farmId, role: "finance", email: "fin@farm.ng", name: "Fin" });
    await seatActors();
    await seatMember(owner, { password: PASSWORD });
    await seatMember(finance, { password: PASSWORD });
    await fundWallet(owner.businessId, N(500_000));
    await ready(owner);
    await firstOne(owner);
    expect(await refusal(withdraw(finance, N(5_000)))).toMatchObject({ status: 403 });
    expect((await withdrawPanel(finance, clock)).can).toEqual({ withdraw: false, manage: false });
    await saveWalletSecurity(
      owner,
      {
        financeMayWithdraw: true,
        approvalAboveKobo: N(20_000),
        password: PASSWORD,
        code: await code(owner, "settings"),
      },
      clock,
    );
    await pinFor(finance);
    expect((await withdraw(finance, N(5_000))).status).toBe("success");
    expect((await withdraw(owner, N(30_000))).reviewReasons).toEqual(["large"]);
  });
});

describe("withdrawals: freezing", () => {
  it("a frozen business can't withdraw; freezing all stops every business; approved ones wait until unfrozen", async () => {
    const { owner } = await business();
    await ready(owner);
    await firstOne(owner);
    expect(
      await refusal(asAdmin(() => freezeWithdrawals({ businessId: owner.businessId, frozen: true }))),
    ).toMatchObject({
      code: "reason_required",
    });
    expect(
      await refusal(
        asAdmin(() => freezeWithdrawals({ businessId: owner.businessId, reason: "Reported stolen phone" })),
      ),
    ).toMatchObject({ code: "invalid" });
    expect(
      await refusal(
        asAdmin(() =>
          freezeWithdrawals({
            businessId: String(new Types.ObjectId()),
            frozen: true,
            reason: "Reported stolen phone",
          }),
        ),
      ),
    ).toMatchObject({ status: 404 });
    await asAdmin(() =>
      freezeWithdrawals({ businessId: owner.businessId, frozen: true, reason: "Reported stolen phone" }),
    );
    expect(await refusal(withdraw(owner, N(5_000)))).toMatchObject({ status: 423, code: "frozen" });
    const queue = await asAdmin(() => withdrawalQueue());
    expect(queue.frozenBusinesses).toMatchObject({
      rows: [{ businessId: owner.businessId, reason: "Reported stolen phone" }],
      total: 1,
    });
    expect((await withdrawPanel(owner, clock)).frozen).toContain("paused withdrawals for your business");
    await asAdmin(() =>
      freezeWithdrawals({ businessId: owner.businessId, frozen: false, reason: "Owner confirmed by phone" }),
    );
    expect((await withdraw(owner, N(5_000))).status).toBe("success");

    // A large one waits for review; all withdrawals freeze; approving it doesn't send it until unfrozen.
    const big = await withdraw(owner, N(5_000), {}, { ...DEVICE, fingerprint: "someone-else" });
    expect(big.status).toBe("review");
    await asAdmin(() => freezeWithdrawals({ frozen: true, reason: "Paystack incident today" }));
    expect((await asAdmin(() => withdrawalQueue())).frozenAll).toMatchObject({ reason: "Paystack incident today" });
    expect(await refusal(withdraw(owner, N(5_000)))).toMatchObject({ code: "frozen" });
    expect(
      (await asAdmin(() => reviewWithdrawal(big.id, { approve: true, reason: "Large but expected" }, clock))).status,
    ).toBe("pending");
    await settleWallets(clock);
    expect(await statusOf(big.id)).toBe("pending");
    await asAdmin(() => freezeWithdrawals({ frozen: false, reason: "Paystack incident over" }));
    await settleWallets(clock);
    expect(await statusOf(big.id)).toBe("success");
    expect(await AdminAuditModel.countDocuments({ action: "withdrawals.freeze" })).toBe(4);
  });
});

describe("withdrawals: safe sending", () => {
  it("tapping Withdraw twice sends one transfer", async () => {
    const { owner } = await business();
    await ready(owner);
    await firstOne(owner);
    const send = vi.spyOn(transfers, "initiateTransfer");
    const key = randomUUID();
    const c = await code(owner, "withdraw");
    const body = { amountKobo: N(20_000), pin: PIN, code: c, key };
    // Twice at once, then once more after.
    const [a, b] = await Promise.all([
      requestWithdrawal(owner, body, DEVICE, clock),
      requestWithdrawal(owner, body, DEVICE, clock),
    ]);
    const c2 = await requestWithdrawal(owner, body, DEVICE, clock);
    expect(new Set([a.id, b.id, c2.id]).size).toBe(1);
    expect(send).toHaveBeenCalledTimes(1);
    expect(await WithdrawalModel.countDocuments({ businessId: owner.businessId, key })).toBe(1);
    expect(a.reference).toBe(referenceFor(owner.businessId, key));
    expect(a.reference.length).toBeLessThanOrEqual(50);
    const lines = await WalletTransactionModel.countDocuments({ reference: a.reference, ownerType: "business" });
    expect(lines).toBe(1);
  });

  it("a transfer the bank refuses gives the money back; one Paystack never answered is checked later", async () => {
    const { owner } = await business();
    await ready(owner);
    await firstOne(owner);

    // Paystack refusing at once: failed, released, in plain words.
    vi.spyOn(transfers, "initiateTransfer").mockResolvedValueOnce({
      httpStatus: 400,
      status: false,
      message: "Your balance is not enough to fulfil this request",
      data: null,
    });
    const refused = await withdraw(owner, N(5_000));
    expect(refused).toMatchObject({ status: "failed" });
    expect(refused.failure).toContain("Fowlex's balance");
    expect(await held(owner.businessId)).toBe(0);
    expect(outbox().some((m) => /didn't go through/.test(m.subject))).toBe(true);

    // No answer at all: still held, waiting in the console's Treasury, checked with Paystack.
    vi.spyOn(transfers, "initiateTransfer").mockRejectedValueOnce(new Error("timeout"));
    const lost = await withdraw(owner, N(5_000));
    expect(lost.status).toBe("pending");
    expect(await held(owner.businessId)).toBe(N(5_010));
    const waiting = await asPlatform(() => waitingMoney());
    expect(waiting).toMatchObject([
      { kind: "withdrawal", reference: lost.reference, about: "Withdrawal to CHIOMA EZE" },
    ]);
    expect(
      await refusal(asAdmin(() => checkWaitingMoney({ kind: "withdrawal", id: String(new Types.ObjectId()) }))),
    ).toMatchObject({ status: 404 });
    const checked = await asAdmin(() =>
      checkWaitingMoney({ kind: "withdrawal", id: lost.id }, new Date(clock.getTime() + 5 * 60_000)),
    );
    expect(checked.checked).toMatchObject([{ kind: "withdrawal", status: "failed" }]);
    expect(await held(owner.businessId)).toBe(0);

    // An account the bank refuses (the simulator's ...0002): failed at the bank, the money back.
    await bankFor(owner, "0123450002");
    tick(BANK_WAIT_HOURS * HOUR + 60_000);
    expect((await withdraw(owner, N(5_000))).status).toBe("failed");
    expect(await held(owner.businessId)).toBe(0);
  });

  it("settles from Paystack's word: OTP, sent, returned, and the webhook", async () => {
    const { owner } = await business();
    await ready(owner);
    await firstOne(owner);
    // Paystack wants an OTP: it waits as otp, then the webhook says it went.
    vi.spyOn(transfers, "initiateTransfer").mockResolvedValueOnce({
      httpStatus: 200,
      status: true,
      message: "Transfer requires OTP to continue",
      data: { status: "otp", transfer_code: "TRF_otp", id: 77 },
    });
    const w = await withdraw(owner, N(5_000));
    expect(w.status).toBe("otp");
    const verify = vi.spyOn(transfers, "verifyTransfer");
    verify.mockResolvedValueOnce({ status: "otp", transferCode: "TRF_otp", transferId: "77", feeKobo: 0 });
    expect((await syncWithdrawal(w.reference, clock))?.status).toBe("otp");
    verify.mockResolvedValueOnce({ status: "success", transferCode: "TRF_otp", transferId: "77", feeKobo: N(10) });
    expect(
      await handleWebhook({ event: "transfer.success", data: { reference: w.reference, status: "success" } }),
    ).toBe("handled");
    expect(await statusOf(w.id)).toBe("success");
    // Returned by the bank after it landed: both wallets put back.
    verify.mockResolvedValueOnce({ status: "reversed", transferCode: "TRF_otp", transferId: "77", feeKobo: N(10) });
    expect((await syncWithdrawal(w.reference, clock))?.status).toBe("reversed");
    const lines = await WalletTransactionModel.find({ reference: `${w.reference}:reversal` })
      .setOptions(ALL_BUSINESSES)
      .lean();
    expect(lines).toHaveLength(2);
    // A repeat moves nothing; an unknown reference is no withdrawal.
    expect(await settleWithdrawal(w.reference, "success", {})).toBeNull();
    expect(await syncWithdrawal("fwx-nothing", clock)).toBeNull();
    // Not yet sent: sending something not ready does nothing.
    await sendWithdrawal(w.id, clock);
    await sendWithdrawal(new Types.ObjectId(), clock);
  });

  it("verifies a sent one: failed, abandoned, and never reaching Paystack", async () => {
    const { owner } = await business();
    await ready(owner);
    await firstOne(owner);
    const send = vi.spyOn(transfers, "initiateTransfer");
    const verify = vi.spyOn(transfers, "verifyTransfer");
    send.mockResolvedValueOnce({
      httpStatus: 200,
      status: true,
      message: "Queued",
      data: { status: "pending", id: 1 },
    });
    verify.mockResolvedValueOnce({ status: "pending", transferCode: null, transferId: "1", feeKobo: 0 });
    const a = await withdraw(owner, N(5_000));
    expect(a.status).toBe("pending");
    verify.mockResolvedValueOnce({ status: "abandoned", transferCode: null, transferId: "1", feeKobo: 0 });
    expect((await syncWithdrawal(a.reference, clock))?.status).toBe("failed");
    send.mockResolvedValueOnce({ httpStatus: 500, status: false, message: "Server error", data: null });
    verify.mockResolvedValueOnce(null);
    const b = await withdraw(owner, N(5_000));
    expect(b.status).toBe("pending");
    // Paystack has never heard of it: failed once it can't still land.
    verify.mockResolvedValueOnce(null);
    tick(5 * 60_000);
    await settleWallets(clock);
    expect(await statusOf(b.id)).toBe("failed");
  });
});

describe("withdrawals: telling the owners and the device", () => {
  it("reads the device from the request, and a notice that can't be sent never stops the money", async () => {
    const d = deviceOf(
      new Request("https://app.fowlex.com/x", {
        headers: { "user-agent": "Phone A", "x-forwarded-for": "9.9.9.9, 10.0.0.1" },
      }),
    );
    expect(d).toMatchObject({ ip: "9.9.9.9", userAgent: "Phone A" });
    expect(d.fingerprint).toHaveLength(32);
    expect(deviceOf(new Request("https://app.fowlex.com/x", { headers: { "x-real-ip": "8.8.8.8" } })).ip).toBe(
      "8.8.8.8",
    );
    expect(deviceOf(new Request("https://app.fowlex.com/x")).ip).toBe("");
    const { owner } = await business();
    const errors = vi.spyOn(console, "error").mockImplementation(() => undefined);
    await notifyOwners(owner.businessId, () => {
      throw new Error("no template");
    });
    vi.stubEnv("RESEND_API_KEY", "re_x");
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("no", { status: 500 }));
    await notifyOwners(owner.businessId, (o) => ({ subject: "Hi", preheader: "", title: o.name, blocks: [] }));
    expect(errors).toHaveBeenCalled();
  });
});

describe("withdrawals: the edges", () => {
  it("an approved one that also needs review goes to Fowlex next", async () => {
    const { owner, second } = await business();
    await ready(owner);
    await pinFor(second);
    await firstOne(owner);
    await saveWalletSecurity(
      owner,
      {
        financeMayWithdraw: false,
        approvalAboveKobo: N(20_000),
        password: PASSWORD,
        code: await code(owner, "settings"),
      },
      clock,
    );
    const w = await withdraw(owner, N(30_000), {}, { ...DEVICE, fingerprint: "tablet-c" });
    expect(w).toMatchObject({ status: "approval", reviewReasons: ["new_device"] });
    const approved = await approveWithdrawal(second, w.id, { pin: PIN, code: await code(second, "approve") }, clock);
    expect(approved.status).toBe("review");
  });

  it("follows Paystack's word for a sent one: OTP, returned before landing, and a landed one that stays landed", async () => {
    const { owner } = await business();
    await ready(owner);
    await firstOne(owner);
    const send = vi.spyOn(transfers, "initiateTransfer");
    const verify = vi.spyOn(transfers, "verifyTransfer");
    send.mockResolvedValue({ httpStatus: 200, status: true, message: "Queued", data: { status: "pending", id: 9 } });
    verify.mockResolvedValueOnce({ status: "pending", transferCode: null, transferId: "9", feeKobo: 0 });
    const a = await withdraw(owner, N(5_000));
    verify.mockResolvedValueOnce({ status: "otp", transferCode: "TRF_a", transferId: "9", feeKobo: 0 });
    expect((await syncWithdrawal(a.reference, clock))?.status).toBe("otp");
    verify.mockResolvedValueOnce({ status: "reversed", transferCode: "TRF_a", transferId: "9", feeKobo: 0 });
    expect((await syncWithdrawal(a.reference, clock))?.status).toBe("reversed");
    expect(await held(owner.businessId)).toBe(0);
    verify.mockResolvedValueOnce({ status: "pending", transferCode: null, transferId: "10", feeKobo: 0 });
    const b = await withdraw(owner, N(5_000));
    verify.mockResolvedValueOnce({ status: "success", transferCode: "TRF_b", transferId: "10", feeKobo: 0 });
    expect((await syncWithdrawal(b.reference, clock))?.status).toBe("success");
    verify.mockResolvedValueOnce({ status: "success", transferCode: "TRF_b", transferId: "10", feeKobo: 0 });
    expect((await syncWithdrawal(b.reference, clock))?.status).toBe("success");
    // A failed or cancelled one is left alone.
    expect((await syncWithdrawal(a.reference, clock))?.status).toBe("reversed");
  });

  it("small things: the PIN's words, the bank's label and the wait", async () => {
    const { owner } = await business();
    expect(await refusal(setPin(owner, { pin: 482915 }, DEVICE, clock))).toMatchObject({ code: "invalid_pin" });
    await pinFor(owner);
    expect(await refusal(checkPin(owner, undefined, clock))).toMatchObject({ code: "wrong_pin" });
    for (let i = 0; i < 4; i++) await refusal(checkPin(owner, "111112", clock));
    const lockedAt = clock;
    expect(await refusal(checkPin(owner, "111112", lockedAt))).toMatchObject({ code: "pin_locked" });
    const nearly = await refusal(checkPin(owner, PIN, new Date(lockedAt.getTime() + 29.5 * 60_000)));
    expect(nearly?.message).toContain("1 minute,");
    expect(accountLabel({ accountNumber: "0123456781", accountName: "ADA" })).toBe("the bank ••••6781 (ADA)");
    expect(bankReadyAt({ bankChangedAt: null })).toBeNull();
    expect(bankReadyAt({ bankChangedAt: new Date(0) })).toBeNull();
    expect((await withdrawPanel(owner, clock)).bank).toBeNull();
    expect(await refusal(requestWithdrawal(owner, {}, DEVICE, clock))).toMatchObject({ code: "invalid" });
  });

  it("finance never approves; a withdrawal with no charges books none; a check that fails is logged and tried again", async () => {
    const { owner, finance } = await business();
    await PlatformSettingsModel.create({
      key: "platform",
      feeSchedules: [{ countryCode: "NG", currency: "NGN", transfer: [{ upToMinor: null, feeMinor: 0 }] }],
    });
    await ready(owner);
    await firstOne(owner);
    expect(await ExpenseModel.countDocuments({ businessId: owner.businessId, "source.kind": "withdrawal-fee" })).toBe(
      0,
    );
    // Saving rules twice keeps one entry per country.
    const rules = {
      countryCode: "NG",
      currency: "NGN",
      minMinor: N(1_000),
      maxPerWithdrawalMinor: N(30_000),
      maxPerDayMinor: N(40_000),
      reviewAboveMinor: N(1_000_000),
      maxPerHour: 10,
      reason: "Small business, small limits",
    };
    await asAdmin(() => saveWithdrawalRules(rules));
    await asAdmin(() => saveWithdrawalRules({ ...rules, maxPerHour: 9 }));
    expect((await withdrawalRules({ countryCode: "NG", currency: "NGN" })).maxPerHour).toBe(9);
    await saveWalletSecurity(
      owner,
      {
        financeMayWithdraw: false,
        approvalAboveKobo: N(20_000),
        password: PASSWORD,
        code: await code(owner, "settings"),
      },
      clock,
    );
    const w = await withdraw(owner, N(25_000));
    expect(await refusal(approveWithdrawal(finance, w.id, {}, clock))).toMatchObject({ status: 403 });
    // A sent one Paystack can't be asked about: logged, still waiting.
    vi.spyOn(transfers, "initiateTransfer").mockRejectedValueOnce(new Error("timeout"));
    await declineWithdrawal(owner, w.id);
    const lost = await withdraw(owner, N(5_000));
    const errors = vi.spyOn(console, "error").mockImplementation(() => undefined);
    vi.spyOn(transfers, "verifyTransfer").mockRejectedValueOnce(new Error("Paystack is down"));
    await settleWallets(new Date(clock.getTime() + 5 * 60_000));
    expect(errors).toHaveBeenCalledWith("[withdrawals] checking", expect.any(Error));
    expect(await statusOf(lost.id)).toBe("pending");
  });
});

describe("withdrawals: the wallet page's list", () => {
  it("opens the first page of 10,000 withdrawals in under a second, with the total", async () => {
    const { owner } = await business();
    const base = Date.now() - 10_000 * 60_000;
    await WithdrawalModel.collection.insertMany(
      Array.from({ length: 10_000 }, (_, i) => ({
        businessId: new Types.ObjectId(owner.businessId),
        reference: `fwx-wd-speed-${i}`,
        key: `speed-key-${i}`,
        amountKobo: N(1_000 + i),
        currency: "NGN",
        charges: { amount: N(1_000 + i), paystackFee: 1_000, fowlexCharge: 0, total: N(1_000 + i) + 1_000 },
        status: i % 2 ? "success" : "failed",
        requestedBy: { id: new Types.ObjectId(owner.id), name: "Ada" },
        bank: { bankCode: "058", bankName: "GTBank", accountNumber: "0123456781", accountName: "ADA" },
        approval: null,
        reviewReasons: [],
        decision: null,
        failure: "",
        createdAt: new Date(base + i * 60_000),
        settledAt: null,
        deletedAt: null,
      })),
    );
    await WithdrawalModel.syncIndexes();
    const started = performance.now();
    const panel = await withdrawPanel(owner, clock);
    expect(performance.now() - started).toBeLessThan(1000);
    expect(panel.withdrawals).toMatchObject({ total: 10_000, page: 1, size: 20 });
    expect(panel.withdrawals.rows[0].amountKobo).toBe(N(10_999));
    expect((await withdrawPanel(owner, clock, { page: 500, size: 20 })).withdrawals.rows.at(-1)!.amountKobo).toBe(
      N(1_000),
    );
  }, 60_000);
});

describe("the console's withdrawal lists, paged", () => {
  /** `n` withdrawals and businesses' wallet security straight in the database, a minute apart, oldest first. */
  async function many(n: number) {
    const base = Date.now() - n * 60_000;
    const at = (i: number) => new Date(base + i * 60_000);
    const ids = Array.from({ length: n }, () => new Types.ObjectId());
    await WithdrawalModel.collection.insertMany(
      ids.map((businessId, i) => ({
        businessId,
        key: `k${i}`,
        reference: `fwx-wd-${i}`,
        amountKobo: N(1_000),
        currency: "NGN",
        charges: { amount: N(1_000), paystackFee: N(10), fowlexCharge: 0, total: N(1_010) },
        status: i % 2 ? "review" : "success",
        requestedBy: { id: new Types.ObjectId(), name: "Ada" },
        bank: { recipientCode: "RCP_1", bankName: "GTBank", accountNumber: "0123456785", accountName: "ADA" },
        approval: null,
        reviewReasons: i % 2 ? ["large"] : [],
        decision: null,
        failure: "",
        settledAt: null,
        deletedAt: null,
        createdAt: at(i),
        updatedAt: at(i),
      })),
    );
    await WalletSecurityModel.collection.insertMany(
      ids.map((businessId, i) => ({
        businessId,
        bank: null,
        frozen: i % 2 ? { at: at(i), byName: "Sade", reason: `Frozen ${i}` } : null,
        deletedAt: null,
      })),
    );
    await Promise.all([WithdrawalModel.syncIndexes(), WalletSecurityModel.syncIndexes()]);
    return ids;
  }

  it("pages each list with its own page and total, and marks what's frozen beyond the page", async () => {
    const ids = await many(6);
    const queue = await asAdmin(() =>
      withdrawalQueue({ review: { size: 2 }, recent: { page: 2, size: 2 }, frozen: { size: 1 } }),
    );
    // Waiting oldest first; the rest newest first; frozen the latest first.
    expect(queue.review).toMatchObject({ total: 3, page: 1, size: 2 });
    expect(queue.review.rows.map((r) => r.reference)).toEqual(["fwx-wd-1", "fwx-wd-3"]);
    expect(queue.recent).toMatchObject({ total: 3, page: 2, size: 2 });
    expect(queue.recent.rows.map((r) => r.reference)).toEqual(["fwx-wd-0"]);
    expect(queue.frozenBusinesses).toMatchObject({ total: 3, size: 1, rows: [{ reason: "Frozen 5" }] });
    // Both waiting ones' businesses are frozen, though not on the frozen list's page.
    expect(queue.review.rows.map((r) => r.frozen)).toEqual([true, true]);
    expect(queue.recent.rows[0]).toMatchObject({ businessId: String(ids[0]), frozen: false });
  });

  it("opens the first page of each of 10,000 in under a second", async () => {
    await many(10_000);
    const started = performance.now();
    const queue = await asAdmin(() => withdrawalQueue());
    expect(performance.now() - started).toBeLessThan(1000);
    expect(queue.review).toMatchObject({ total: 5_000, size: 50 });
    expect(queue.recent).toMatchObject({ total: 5_000, size: 50 });
    expect(queue.frozenBusinesses).toMatchObject({ total: 5_000, size: 50 });
    expect(queue.review.rows).toHaveLength(50);
    expect(queue.frozenBusinesses.rows).toHaveLength(50);
  }, 60_000);
});
