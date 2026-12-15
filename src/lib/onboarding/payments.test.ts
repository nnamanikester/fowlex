import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { confirmByCode } from "./email";
import { saveSetup, setupPending, setupView } from "./setup";
import { makeBusiness, saveSignup, signUp } from "./signup";
import type { CurrentUser } from "@/lib/auth/current-user";
import { outbox } from "@/lib/email";
import { choosePayments, paymentsOverview, takesPaymentsOnline } from "@/lib/payments/online";
import { resetSimulator } from "@/lib/paystack/simulator";
import { createPlan } from "@/lib/plans/service";
import { inBusiness } from "@/lib/tenancy/context";
import { BANK_WAIT_HOURS, checkPin, sendCode, setFirstBank, setFirstPin } from "@/lib/wallets/security";
import { requestWithdrawal } from "@/lib/wallets/withdrawals";
import { fundWallet } from "@/test/money";
import { randomUUID } from "node:crypto";
import { setupTestDb } from "@/test/db";

setupTestDb();
beforeEach(() => {
  outbox().length = 0;
  vi.stubEnv("PAYSTACK_SECRET_KEY", "");
  vi.stubEnv("PAYSTACK_SIMULATE", "1");
  resetSimulator();
  vi.spyOn(console, "info").mockImplementation(() => undefined);
});
afterEach(() => vi.unstubAllEnvs());

const DEVICE = { fingerprint: "phone", ip: "1.2.3.4", userAgent: "Phone" };
const refusal = (p: Promise<unknown>) =>
  p.then(
    () => null,
    (e: { status: number; code: string; field?: string }) => ({ status: e.status, code: e.code, field: e.field }),
  );

/** Ada set up her farm and a house; she's on a plan with (or without) online payments. */
async function adaAtPayments({ online = true, confirm = true } = {}) {
  await createPlan({
    name: online ? "Growth" : "Starter",
    monthlyKobo: 100,
    yearlyKobo: 1000,
    farmsIncluded: 1,
    features: online ? ["online_payments"] : [],
    trial: { on: true, days: 14 },
    isDefault: true,
  });
  if (!online)
    await createPlan({
      name: "Growth",
      monthlyKobo: 500,
      yearlyKobo: 5000,
      farmsIncluded: 1,
      features: ["online_payments"],
    });
  const account = await signUp(
    { name: "Ada Obi", phone: "08031234567", email: "ada@gmail.com", password: "sunrise-poultry-1", terms: true },
    { origin: "https://app.fowlex.com" },
  );
  if (confirm) await confirmByCode(String(account._id), /\b(\d{6})\b/.exec(outbox().at(-1)!.text)![1]);
  await saveSignup(String(account._id), { businessName: "Sunrise Poultry", keeps: ["broilers"] });
  const { member } = await makeBusiness(String(account._id));
  const owner: CurrentUser = {
    id: String(member._id),
    accountId: String(account._id),
    businessId: String(member.businessId),
    farmId: String(member._id),
    access: { allFarms: true, farmIds: [] },
    name: "Ada Obi",
    email: "ada@gmail.com",
    role: "owner",
  };
  const step = (what: string, body: Record<string, unknown> = {}) =>
    inBusiness(owner.businessId, () => saveSetup(owner, what, body, { device: DEVICE }));
  await step("farm", { name: "Ikorodu farm" });
  await step("houses", { houses: [{ name: "House 1", capacity: 1000 }] });
  return { owner, step, accountId: String(account._id) };
}

describe("getting paid in setup", () => {
  it("online: the bank account named by the bank, a PIN, the charges; it finishes setup and shows in Settings → Payments", async () => {
    const { owner, step } = await adaAtPayments();
    const before = await inBusiness(owner.businessId, () => setupView(owner));
    expect(before.payments).toMatchObject({ choice: null, onlineAllowed: true, bank: null, pinSet: false });
    // A ₦100,000 payment, as the schedule in force splits it.
    expect(before.payments.example).toMatchObject({ kind: "payment", amount: 10_000_000 });
    expect(await refusal(step("finish"))).toMatchObject({ code: "no_choice" });

    await step("payments", { choice: "online", next: "bank" });
    const { view } = await step("bank", { accountNumber: "0123456785", bankCode: "999992", next: "pin" });
    expect(view.payments.bank).toMatch(/••••6785/);
    expect(await refusal(step("pin", { pin: "482915", again: "482916" }))).toMatchObject({ field: "again" });
    expect(await refusal(step("pin", { pin: "123456", again: "123456" }))).toMatchObject({ code: "weak_pin" });
    expect((await step("pin", { pin: "482915", again: "482915", next: "charges" })).view.payments.pinSet).toBe(true);
    await expect(inBusiness(owner.businessId, () => checkPin(owner, "482915"))).resolves.toBeTruthy();
    // Once each: changing them is the wallet's, with the password and a code.
    expect(await refusal(step("bank", { accountNumber: "0123456786", bankCode: "999992" }))).toMatchObject({
      code: "bank_set",
    });
    expect(await refusal(step("pin", { pin: "591827", again: "591827" }))).toMatchObject({ code: "pin_set" });

    await step("finish");
    expect(await setupPending(owner.businessId)).toBe(false);
    expect(await inBusiness(owner.businessId, () => paymentsOverview(owner))).toMatchObject({
      choice: "online",
      onlineAllowed: true,
      bank: expect.stringMatching(/6785/),
      pinSet: true,
    });
    expect(await takesPaymentsOnline(owner.businessId)).toBe(true);
    // After setup, the first-time way is closed.
    expect(
      await refusal(inBusiness(owner.businessId, () => setFirstPin(owner, { pin: "591827" }, DEVICE))),
    ).toMatchObject({
      status: 403,
    });
  });

  it("a bank account set in setup waits its 48 hours, and the first withdrawal still goes to Fowlex's review", async () => {
    const { owner, step } = await adaAtPayments();
    await step("payments", { choice: "online", next: "bank" });
    await step("bank", { accountNumber: "0123456785", bankCode: "999992", next: "pin" });
    await step("pin", { pin: "482915", again: "482915", next: "charges" });
    await step("finish");
    const ask = (at: Date) =>
      inBusiness(owner.businessId, async () => {
        await sendCode(owner, "withdraw", at);
        const code = /\b(\d{6})\b/.exec(outbox().findLast((m) => m.to === "ada@gmail.com")!.text)![1];
        return requestWithdrawal(owner, { amountKobo: 5_000_000, pin: "482915", code, key: randomUUID() }, DEVICE, at);
      });
    expect(await refusal(ask(new Date()))).toMatchObject({ status: 409, code: "bank_wait" });
    await fundWallet(owner.businessId, 10_000_000);
    const later = new Date(Date.now() + (BANK_WAIT_HOURS + 1) * 3_600_000);
    expect(await ask(later)).toMatchObject({ status: "review", reviewReasons: expect.arrayContaining(["first"]) });
  });

  it("manual: the farm's own account on its invoices; it finishes setup and shows in Settings → Payments", async () => {
    const { owner, step } = await adaAtPayments();
    await step("payments", { choice: "manual", next: "farm-bank" });
    expect(await refusal(step("farm-bank", { bankName: "GTBank", accountNumber: "123" }))).toMatchObject({
      field: "accountNumber",
    });
    await step("farm-bank", {
      bankName: "Guaranty Trust Bank",
      accountNumber: "0123456789",
      accountName: "Sunrise Poultry Ltd",
      next: "done",
    });
    await step("finish");
    expect(await setupPending(owner.businessId)).toBe(false);
    expect(await inBusiness(owner.businessId, () => paymentsOverview(owner))).toMatchObject({
      choice: "manual",
      farmBank: { bankName: "Guaranty Trust Bank", accountNumber: "0123456789", accountName: "Sunrise Poultry Ltd" },
    });
    // Customers see the bank account instead of Pay now.
    expect(await takesPaymentsOnline(owner.businessId)).toBe(false);
    // And it can change its mind in Settings.
    await inBusiness(owner.businessId, () => choosePayments(owner, "online"));
    expect(await takesPaymentsOnline(owner.businessId)).toBe(true);
  });

  it("offers online payments only on a plan that has them, and says which plan does", async () => {
    const { owner, step } = await adaAtPayments({ online: false });
    const { payments } = await inBusiness(owner.businessId, () => setupView(owner));
    expect(payments).toMatchObject({ onlineAllowed: false, onlineIn: "Growth" });
    expect(await refusal(step("payments", { choice: "online" }))).toMatchObject({
      status: 403,
      code: "feature_locked",
    });
    expect(await refusal(step("payments", { choice: "cheque" }))).toMatchObject({ field: "choice" });
    expect(await inBusiness(owner.businessId, () => paymentsOverview(owner))).toMatchObject({ choice: "manual" });
  });

  it("moves no money for an email that isn't confirmed", async () => {
    const { owner, step } = await adaAtPayments({ confirm: false });
    await step("payments", { choice: "online" });
    expect(await refusal(step("bank", { accountNumber: "0123456785", bankCode: "999992" }))).toMatchObject({
      code: "email_unconfirmed",
    });
    expect(
      await refusal(inBusiness(owner.businessId, () => setFirstBank({ ...owner, role: "manager" }, {}))),
    ).toMatchObject({
      status: 403,
    });
  });
});
