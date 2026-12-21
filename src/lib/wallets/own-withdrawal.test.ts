import { randomUUID } from "node:crypto";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { settleWallets } from "./jobs";
import { credit } from "./ledger";
import {
  largestWithdrawal,
  ownReference,
  ownWithdrawalView,
  saveCompanyBank,
  setOwnPin,
  settleOwn,
  syncOwnWithdrawal,
  withdrawOwn,
} from "./own-withdrawal";
import { position } from "./platform";
import { reconcileTreasury } from "./reconcile";
import { businessWallet, platformWallet } from "./service";
import { openWallets, PAYSTACK_REGION } from "./treasury";
import { type AdminUser, setAdmin, withAdminContext } from "@/lib/admin/context";
import { defaultSchedule } from "@/lib/money/charges";
import { clearBankCache } from "@/lib/paystack/banks";
import { resetSimulator } from "@/lib/paystack/simulator";
import * as transfers from "@/lib/paystack/transfers";
import { handleWebhook } from "@/lib/paystack/webhook";
import { asPlatform } from "@/lib/tenancy/context";
import { AdminAuditModel } from "@/models/admin-audit";
import { PlatformWithdrawalModel } from "@/models/platform-withdrawal";
import { actor, seatActors } from "@/test/actors";
import { ADMIN_PASSWORD, codeAt, makePlatformUser } from "@/test/admin";
import { setupTestDb } from "@/test/db";

setupTestDb();
let clock: Date;
beforeEach(() => {
  vi.stubEnv("PAYSTACK_SECRET_KEY", "");
  vi.stubEnv("PAYSTACK_SIMULATE", "1");
  clearBankCache();
  resetSimulator({ balance: N(325_000) });
  clock = new Date();
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

function N(naira: number) {
  return naira * 100;
}
/** The next authenticator code, half a minute on each time (a code works once). */
function code() {
  clock = new Date(clock.getTime() + 30_000);
  return codeAt(clock);
}
const later = (hours: number) => (clock = new Date(clock.getTime() + hours * 3_600_000));
const refusal = (p: Promise<unknown>) =>
  p.then(
    () => null,
    (e: { status: number; code: string; message: string }) => ({ status: e.status, code: e.code, message: e.message }),
  );

let admin: AdminUser;
const asAdmin = <T>(fn: () => Promise<T>, who: AdminUser = admin) =>
  withAdminContext({ ip: null, userAgent: null }, () =>
    asPlatform(async () => {
      setAdmin(who);
      return fn();
    }),
  );
const REASON = "Monthly transfer of Fowlex's earnings";

/** ₦325,000 on the platform, ₦200,000 of it held for a business: ₦125,000 is Fowlex's own. */
async function treasury() {
  const user = await makePlatformUser({ role: "treasury", email: "tola@fowlex.com", name: "Tola" });
  admin = { id: user.id, name: "Tola", email: "tola@fowlex.com", role: "treasury" };
  const boss: AdminUser = { ...admin, role: "super_admin" };
  await asAdmin(() => openWallets({ reason: "Opening the wallets at go-live" }), boss);
  const owner = actor();
  await seatActors();
  await credit(
    await businessWallet(owner.businessId),
    { currency: "NGN", amount: N(200_000), category: "adjustment" },
    { reference: "held" },
  );
  await asAdmin(() => setOwnPin({ pin: "482915", password: ADMIN_PASSWORD, code: code() }, clock));
  await asAdmin(() =>
    saveCompanyBank(
      { bankCode: "058", accountNumber: "0123456785", code: code(), reason: "Fowlex's GTBank account" },
      clock,
    ),
  );
  later(49);
}

const withdraw = (amountKobo: number, extra: Record<string, unknown> = {}) =>
  asAdmin(() =>
    withdrawOwn({ amountKobo, pin: "482915", code: code(), key: randomUUID(), reason: REASON, ...extra }, clock),
  );

describe("Fowlex's own withdrawal", () => {
  it("with ₦325,000 on the platform and ₦200,000 held, treasury withdraws up to ₦125,000 less the fee, then nothing", async () => {
    await treasury();
    const pos = await position(PAYSTACK_REGION);
    expect(pos).toMatchObject({ platform: N(325_000), held: N(200_000), ours: N(125_000) });
    const view = await asAdmin(() => ownWithdrawalView(clock));
    expect(view).toMatchObject({
      oursKobo: N(125_000),
      largestKobo: N(124_950),
      pinSet: true,
      can: true,
      bankReadyAt: null,
    });
    // A kobo more than ours less the ₦50 fee: refused, nothing held.
    const over = await refusal(withdraw(N(124_950) + 1));
    expect(over).toMatchObject({ status: 409, code: "above_ours" });
    expect(over?.message).toContain("₦124,950.00");
    expect((await platformWallet(PAYSTACK_REGION)).held).toBe(0);

    const w = await withdraw(N(124_950));
    expect(w).toMatchObject({ status: "success", amountKobo: N(124_950), feeKobo: N(50) });
    const after = await position(PAYSTACK_REGION);
    expect(after).toMatchObject({ platform: N(200_000), held: N(200_000), ours: 0 });
    // Nothing of Fowlex's own left: even ₦1 is refused.
    expect(await refusal(withdraw(N(1)))).toMatchObject({
      code: "above_ours",
      message: expect.stringContaining("nothing of its own"),
    });
    // The Treasury panel lists it, with who and why.
    expect((await asAdmin(() => ownWithdrawalView(clock))).withdrawals).toMatchObject({
      rows: [{ amountKobo: N(124_950), status: "success", byName: "Tola", reason: REASON }],
      total: 1,
      page: 1,
      size: 5,
    });
    // Paystack agrees to the kobo, and it's audited with its reason.
    expect((await reconcileTreasury())!.differences).toEqual([]);
    const audit = await AdminAuditModel.find({ action: "treasury.withdraw", kind: "withdraw" }).lean();
    expect(audit).toMatchObject([{ reason: REASON }]);
  });

  it("two staff withdrawing at once never take more than ours between them", async () => {
    await treasury();
    const user = await makePlatformUser({ role: "treasury", email: "ada@fowlex.com", name: "Ada" });
    const ada: AdminUser = { id: user.id, name: "Ada", email: "ada@fowlex.com", role: "treasury" };
    await asAdmin(() => setOwnPin({ pin: "739204", password: ADMIN_PASSWORD, code: code() }, clock), ada);
    // ₦100,000 each: both fit ours (₦125,000) alone, not together.
    const tola = { amountKobo: N(100_000), pin: "482915", code: code(), key: randomUUID(), reason: REASON };
    const hers = { amountKobo: N(100_000), pin: "739204", code: code(), key: randomUUID(), reason: REASON };
    const results = await Promise.all([
      refusal(asAdmin(() => withdrawOwn(tola, clock))),
      refusal(asAdmin(() => withdrawOwn(hers, clock), ada)),
    ]);
    expect(results.filter((r) => r === null)).toHaveLength(1);
    expect(results.find((r) => r !== null)).toMatchObject({ status: 409, code: "above_ours" });
    expect(await PlatformWithdrawalModel.countDocuments()).toBe(1);
    expect(await position(PAYSTACK_REGION)).toMatchObject({ held: N(200_000), ours: N(24_950) });
  });

  it("nothing when ours is negative: held money never leaves", async () => {
    await treasury();
    const owner = actor();
    await seatActors();
    await credit(
      await businessWallet(owner.businessId),
      { currency: "NGN", amount: N(200_000), category: "adjustment" },
      { reference: "more" },
    );
    expect((await position(PAYSTACK_REGION)).ours).toBeLessThan(0);
    expect((await asAdmin(() => ownWithdrawalView(clock))).largestKobo).toBe(0);
    expect(await refusal(withdraw(N(1_000)))).toMatchObject({ code: "above_ours" });
  });

  it("needs the treasury role, a reason, the PIN, an authenticator code, and the bank 48 hours old", async () => {
    await treasury();
    const billing: AdminUser = { ...admin, role: "billing" };
    expect(await refusal(asAdmin(() => withdrawOwn({}, clock), billing))).toMatchObject({ status: 403 });
    expect(await refusal(withdraw(N(1_000), { key: "x" }))).toMatchObject({ code: "invalid" });
    expect(await refusal(withdraw(N(1_000), { reason: "" }))).toMatchObject({ code: "reason_required" });
    expect(await refusal(withdraw(0))).toMatchObject({ code: "invalid_amount" });
    expect(await refusal(withdraw(N(1_000), { pin: "111111" }))).toMatchObject({ code: "wrong_pin" });
    expect(await refusal(withdraw(N(1_000), { code: "000000" }))).toMatchObject({ code: "wrong_code" });
    // Five wrong PINs lock it.
    for (let i = 0; i < 4; i++) await refusal(withdraw(N(1_000), { pin: "111111" }));
    expect(await refusal(withdraw(N(1_000), { pin: "111111" }))).toMatchObject({ code: "pin_locked" });
    expect(await refusal(withdraw(N(1_000)))).toMatchObject({ code: "pin_locked" });
    await asAdmin(() => setOwnPin({ pin: "482915", password: ADMIN_PASSWORD, code: code() }, clock));
    expect(await refusal(asAdmin(() => setOwnPin({ pin: "12", password: ADMIN_PASSWORD }, clock)))).toMatchObject({
      code: "invalid_pin",
    });
    expect(await refusal(asAdmin(() => setOwnPin({ pin: "482915", password: "nope" }, clock)))).toMatchObject({
      code: "wrong_password",
    });
    // A new bank account: 48 hours before anything goes.
    expect(await refusal(asAdmin(() => saveCompanyBank({ code: code(), reason: "short" }, clock)))).toMatchObject({
      code: "reason_required",
    });
    await asAdmin(() =>
      saveCompanyBank(
        { bankCode: "058", accountNumber: "0123456786", code: code(), reason: "Fowlex's new account" },
        clock,
      ),
    );
    expect(await refusal(withdraw(N(1_000)))).toMatchObject({ code: "bank_wait" });
    expect((await asAdmin(() => ownWithdrawalView(clock))).bankReadyAt).not.toBeNull();
    // The same request twice: one withdrawal.
    later(49);
    const key = randomUUID();
    const a = await withdraw(N(1_000), { key });
    const b = await withdraw(N(1_000), { key });
    expect(String(a._id)).toBe(String(b._id));
    expect(await PlatformWithdrawalModel.countDocuments()).toBe(1);
  });

  it("without a company bank account, nothing goes; Paystack's answers settle, release or reverse it", async () => {
    const user = await makePlatformUser({ role: "treasury", email: "t2@fowlex.com" });
    admin = { id: user.id, name: "Tola", email: "t2@fowlex.com", role: "treasury" };
    await asAdmin(() => openWallets({ reason: "Opening the wallets at go-live" }), { ...admin, role: "super_admin" });
    await asAdmin(() => setOwnPin({ pin: "482915", password: ADMIN_PASSWORD, code: code() }, clock));
    expect(await refusal(withdraw(N(1_000)))).toMatchObject({ code: "no_bank" });
    await asAdmin(() =>
      saveCompanyBank(
        { bankCode: "058", accountNumber: "0123456785", code: code(), reason: "Fowlex's GTBank account" },
        clock,
      ),
    );
    later(49);
    const send = vi.spyOn(transfers, "initiateTransfer");
    const verify = vi.spyOn(transfers, "verifyTransfer");
    // Refused at once: released.
    send.mockResolvedValueOnce({ httpStatus: 400, status: false, message: "Recipient is invalid", data: null });
    expect((await withdraw(N(10_000))).status).toBe("failed");
    expect((await platformWallet(PAYSTACK_REGION)).held).toBe(0);
    // OTP, then the webhook says it went, with a bigger fee than held: booked under its reference.
    send.mockResolvedValueOnce({
      httpStatus: 200,
      status: true,
      message: "OTP",
      data: { status: "otp", transfer_code: "TRF_1", id: 5 },
    });
    const otp = await withdraw(N(10_000));
    expect(otp.status).toBe("otp");
    verify.mockResolvedValueOnce({ status: "success", transferCode: "TRF_1", transferId: "5", feeKobo: N(30) });
    expect(
      await handleWebhook({ event: "transfer.success", data: { reference: otp.reference, status: "success" } }),
    ).toBe("handled");
    expect((await PlatformWithdrawalModel.findById(otp._id).lean())?.status).toBe("success");
    // Then it came back: reversed.
    verify.mockResolvedValueOnce({ status: "reversed", transferCode: "TRF_1", transferId: "5", feeKobo: N(30) });
    expect((await syncOwnWithdrawal(otp.reference, clock))?.status).toBe("reversed");
    expect(await syncOwnWithdrawal(otp.reference, clock)).toMatchObject({ status: "reversed" });
    // No answer: the settle pass asks Paystack; never heard of, it's failed.
    send.mockRejectedValueOnce(new Error("timeout"));
    const lost = await withdraw(N(10_000));
    expect(lost.status).toBe("pending");
    verify.mockResolvedValueOnce(null);
    await settleWallets(new Date(clock.getTime() + 5 * 60_000));
    expect((await PlatformWithdrawalModel.findById(lost._id).lean())?.status).toBe("failed");
    // Paystack not answering the settle pass: logged, tried next time.
    send.mockRejectedValueOnce(new Error("timeout"));
    const unsure = await withdraw(N(10_000));
    verify.mockRejectedValueOnce(new Error("Paystack is down"));
    const errors = vi.spyOn(console, "error").mockImplementation(() => undefined);
    await settleWallets(new Date(clock.getTime() + 5 * 60_000));
    expect(errors).toHaveBeenCalledWith("[own withdrawal] checking", unsure.reference, expect.any(Error));
    verify.mockResolvedValueOnce(null);
    await settleWallets(new Date(clock.getTime() + 6 * 60_000));
    // Failed by the bank, and a smaller fee than held.
    send.mockResolvedValueOnce({
      httpStatus: 200,
      status: true,
      message: "Queued",
      data: { status: "pending", id: 6 },
    });
    verify.mockResolvedValueOnce({ status: "failed", transferCode: null, transferId: "6", feeKobo: 0 });
    expect((await withdraw(N(10_000))).status).toBe("failed");
    send.mockResolvedValueOnce({
      httpStatus: 200,
      status: true,
      message: "Queued",
      data: { status: "pending", id: 7 },
    });
    verify.mockResolvedValueOnce({ status: "success", transferCode: null, transferId: "7", feeKobo: N(10) });
    expect((await withdraw(N(10_000))).status).toBe("success");
    expect(await syncOwnWithdrawal("nothing")).toBeNull();
    expect(await settleOwn("nothing", "success", {})).toBeNull();
    send.mockResolvedValueOnce({ httpStatus: 500, status: false, message: "Server error", data: null });
    verify.mockResolvedValueOnce({ status: "pending", transferCode: null, transferId: null, feeKobo: 0 });
    expect((await withdraw(N(10_000))).status).toBe("pending");
  });

  it("works out the most that can go with the fee on top", () => {
    const s = defaultSchedule(PAYSTACK_REGION);
    expect(largestWithdrawal(N(125_000), s)).toBe(N(124_950));
    expect(largestWithdrawal(N(5_010), s)).toBe(N(5_000));
    expect(largestWithdrawal(N(5_020), s)).toBe(N(5_000));
    expect(largestWithdrawal(0, s)).toBe(0);
    expect(ownReference("abc").length).toBeLessThanOrEqual(50);
  });
});

describe("Fowlex's own withdrawals, paged", () => {
  /** `n` withdrawals in this mode, a minute apart, oldest first. */
  async function past(n: number) {
    const mode = (await platformWallet(PAYSTACK_REGION)).mode;
    const user = await makePlatformUser({ role: "treasury", email: "tola@fowlex.com", name: "Tola" });
    admin = { id: user.id, name: "Tola", email: "tola@fowlex.com", role: "treasury" };
    const base = Date.now() - n * 60_000;
    await PlatformWithdrawalModel.collection.insertMany(
      Array.from({ length: n }, (_, i) => ({
        mode,
        key: `k${i}`,
        reference: `fwx-own-${i}`,
        amountKobo: N(1_000 + i),
        feeKobo: N(50),
        status: "success",
        walletTxId: user._id,
        bank: { recipientCode: "RCP_1", bankName: "GTBank", accountNumber: "0123456785", accountName: "FOWLEX" },
        by: { id: user._id, name: "Tola" },
        reason: REASON,
        failure: "",
        createdAt: new Date(base + i * 60_000),
        updatedAt: new Date(base + i * 60_000),
      })),
    );
    await PlatformWithdrawalModel.syncIndexes();
  }

  it("pages them newest first, five at a time unless asked", async () => {
    await past(12);
    const first = (await asAdmin(() => ownWithdrawalView(clock))).withdrawals;
    expect(first).toMatchObject({ total: 12, page: 1, size: 5 });
    expect(first.rows.map((w) => w.amountKobo)).toEqual([11, 10, 9, 8, 7].map((i) => N(1_000 + i)));
    const last = (await asAdmin(() => ownWithdrawalView(clock, { page: 3 }))).withdrawals;
    expect(last.rows.map((w) => w.amountKobo)).toEqual([N(1_001), N(1_000)]);
  });

  it("opens the first page of 10,000 in under a second", async () => {
    await past(10_000);
    const started = performance.now();
    const view = await asAdmin(() => ownWithdrawalView(clock, { size: 50 }));
    expect(performance.now() - started).toBeLessThan(1000);
    expect(view.withdrawals).toMatchObject({ total: 10_000, size: 50 });
    expect(view.withdrawals.rows).toHaveLength(50);
  }, 60_000);
});
