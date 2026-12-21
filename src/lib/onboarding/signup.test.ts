import { beforeEach, describe, expect, it, vi } from "vitest";

import { changeEmail, confirmByCode, confirmByLink, requireConfirmedEmail, sendConfirmation } from "./email";
import { checkPerson, emailFree, makeBusiness, onboardingOf, saveSignup, signUp, signupView } from "./signup";
import { login } from "@/lib/auth/service";
import type { CurrentUser } from "@/lib/auth/current-user";
import { outbox } from "@/lib/email";
import { createPlan } from "@/lib/plans/service";
import { acceptInvite, inviteUser } from "@/lib/users/service";
import { AccountModel } from "@/models/account";
import { OnboardingModel } from "@/models/onboarding";
import { AuditLogModel } from "@/models/audit-log";
import { BusinessModel } from "@/models/business";
import { FarmModel } from "@/models/farm";
import { SettingsModel } from "@/models/settings";
import { SubscriptionModel } from "@/models/subscription";
import { TermsAcceptanceModel } from "@/models/terms-acceptance";
import { UserModel } from "@/models/user";
import { WalletModel } from "@/models/wallet";
import { ALL_BUSINESSES } from "@/lib/tenancy/context";
import { setupTestDb } from "@/test/db";

setupTestDb();
beforeEach(() => {
  outbox().length = 0;
  vi.spyOn(console, "info").mockImplementation(() => undefined);
});

const ORIGIN = "https://app.fowlex.com";
const NOW = new Date("2026-12-15T09:00:00Z");
const later = (seconds: number) => new Date(NOW.getTime() + seconds * 1000);
const ADA = {
  name: "Ada Obi",
  phone: "0803 123 4567",
  email: "Ada@Gmail.com",
  password: "sunrise-poultry-1",
  terms: true,
};
const refusal = (p: Promise<unknown>) =>
  p.then(
    () => null,
    (e: { status: number; code: string; field?: string }) => ({ status: e.status, code: e.code, field: e.field }),
  );
const lastEmail = () => outbox().at(-1)!;
const codeIn = (text: string) => /\b(\d{6})\b/.exec(text)![1];
const tokenIn = (text: string) => new URL(/https?:\/\/\S*confirm-email\S*/.exec(text)![0]).searchParams.get("token")!;

async function starter(fields: Record<string, unknown> = {}) {
  return createPlan({
    name: "Starter",
    monthlyKobo: 2_500_000,
    yearlyKobo: 25_000_000,
    farmsIncluded: 1,
    limits: { team: 3 },
    trial: { on: true, days: 14 },
    isDefault: true,
    ...fields,
  });
}

/** Ada signed up, her business named and what she keeps said. */
async function adaSignedUp(extra: Record<string, unknown> = {}) {
  const account = await signUp({ ...ADA, ...extra }, { origin: ORIGIN, ip: "1.2.3.4", userAgent: "Phone", now: NOW });
  await saveSignup(String(account._id), { businessName: "Sunrise Poultry", keeps: ["broilers", "layers"], farms: "1" });
  return account;
}

describe("signing up", () => {
  it("makes one business, one owner and no farm yet; an unconfirmed email can't invite anyone", async () => {
    await starter();
    const account = await adaSignedUp();
    const { member } = await makeBusiness(String(account._id));

    const businesses = await BusinessModel.find({ name: "Sunrise Poultry" }).setOptions(ALL_BUSINESSES).lean();
    expect(businesses).toHaveLength(1);
    const businessId = String(businesses[0]._id);
    expect(businesses[0].setupDoneAt).toBeNull();
    expect(await UserModel.find({ businessId }).lean()).toEqual([
      expect.objectContaining({ role: "owner", allFarms: true, email: "ada@gmail.com", name: "Ada Obi" }),
    ]);
    expect(await FarmModel.countDocuments({ businessId })).toBe(0);
    // Its plan's trial started, and its wallet is open.
    expect(await SubscriptionModel.findOne({ businessId }).lean()).toMatchObject({ status: "trialing" });
    expect(await WalletModel.countDocuments({ businessId })).toBe(1);
    // Her phone and email are the business's own until she changes them.
    expect(await SettingsModel.findOne({ businessId }).lean()).toMatchObject({
      phone: "+2348031234567",
      email: "ada@gmail.com",
    });

    const owner: CurrentUser = {
      id: String(member._id),
      accountId: String(account._id),
      businessId,
      farmId: String(member._id),
      access: { allFarms: true, farmIds: [] },
      name: "Ada Obi",
      email: "ada@gmail.com",
      role: "owner",
    };
    expect(await refusal(inviteUser(owner, { email: "musa@farm.ng", role: "manager" }, ORIGIN))).toMatchObject({
      status: 403,
      code: "email_unconfirmed",
    });
    // Confirmed, she can.
    await confirmByCode(String(account._id), codeIn(outbox().find((m) => m.to === "ada@gmail.com")!.text), later(60));
    await expect(inviteUser(owner, { email: "musa@farm.ng", role: "manager" }, ORIGIN)).resolves.toHaveProperty("id");
  });

  it("keeps the account, the terms agreed to, the plan the link named and where it came from, and emails the code", async () => {
    await starter({ name: "Growth", isDefault: false });
    const account = await signUp(
      {
        ...ADA,
        plan: "growth",
        interval: "yearly",
        source: { utm_source: "whatsapp", utm_campaign: "launch", evil: "x" },
      },
      { origin: ORIGIN, ip: "1.2.3.4", userAgent: "Phone", now: NOW },
    );
    expect(await AccountModel.findById(account._id).lean()).toMatchObject({
      name: "Ada Obi",
      email: "ada@gmail.com",
      phone: "+2348031234567",
      emailConfirmedAt: null,
    });
    expect(await TermsAcceptanceModel.findOne({ accountId: account._id }).lean()).toMatchObject({
      termsVersion: "2026-12-15",
      privacyVersion: "2026-12-15",
      ip: "1.2.3.4",
      userAgent: "Phone",
      acceptedAt: NOW,
    });
    expect(await signupView(account._id)).toMatchObject({
      emailConfirmed: false,
      answers: { plan: "growth", interval: "yearly", keeps: [] },
      step: "code",
      businessMade: false,
    });
    // The campaign tags on the link they came by, and nothing else.
    expect((await OnboardingModel.findOne({ accountId: account._id }).lean())!.source).toEqual({
      utm_source: "whatsapp",
      utm_campaign: "launch",
    });
    expect(lastEmail()).toMatchObject({
      to: "ada@gmail.com",
      subject: expect.stringMatching(/^\d{6} is your Fowlex code$/),
    });
  });

  it("refuses what isn't right, field by field, in words", async () => {
    const from = { origin: ORIGIN, now: NOW };
    expect(await refusal(signUp({ ...ADA, name: "A" }, from))).toMatchObject({ field: "name" });
    expect(await refusal(signUp({ ...ADA, name: "A".repeat(81) }, from))).toMatchObject({ field: "name" });
    expect(await refusal(signUp({ ...ADA, phone: "12345" }, from))).toMatchObject({ field: "phone" });
    expect(await refusal(signUp({ ...ADA, email: "ada@" }, from))).toMatchObject({ field: "email" });
    expect(await refusal(signUp({ ...ADA, password: "short" }, from))).toMatchObject({ field: "password" });
    expect(await refusal(signUp({ ...ADA, password: "x".repeat(200) }, from))).toMatchObject({ field: "password" });
    expect(await refusal(signUp({ ...ADA, terms: false }, from))).toMatchObject({ field: "terms" });
    // An unknown plan in the link is simply not kept.
    const account = await signUp({ ...ADA, plan: "nope" }, from);
    expect((await signupView(account._id))!.answers.plan).toBeNull();
    expect(await refusal(signUp(ADA, from))).toMatchObject({ status: 409, code: "email_taken", field: "email" });
    expect(await refusal(emailFree("ADA@gmail.com"))).toMatchObject({ code: "email_taken" });
    expect(await refusal(emailFree("nope"))).toMatchObject({ field: "email" });
    await expect(emailFree(" Bola@Farm.ng ")).resolves.toEqual({ email: "bola@farm.ng" });
    expect(checkPerson(ADA)).toEqual({ name: "Ada Obi", phone: "+2348031234567", email: "ada@gmail.com" });
  });

  it("saves each answer as it's given, checks it, and stops once the business is made", async () => {
    await starter();
    const account = await signUp(ADA, { origin: ORIGIN, now: NOW });
    const id = String(account._id);
    expect(await refusal(saveSignup(id, { businessName: " x " }))).toMatchObject({ field: "businessName" });
    expect(await refusal(saveSignup(id, { businessName: "x".repeat(121) }))).toMatchObject({ field: "businessName" });
    expect(await refusal(saveSignup(id, { keeps: ["ducks"] }))).toMatchObject({ field: "keeps" });
    expect(await refusal(saveSignup(id, { keeps: "broilers" }))).toMatchObject({ field: "keeps" });
    expect(await refusal(saveSignup(id, { farms: "9" }))).toMatchObject({ field: "farms" });
    expect(await refusal(saveSignup(id, { plan: "nope" }))).toMatchObject({ field: "plan" });
    expect(await refusal(saveSignup(id, { step: "nowhere" }))).toMatchObject({ code: "invalid" });
    // Naming and saying what she keeps are needed before the business is made.
    expect(await refusal(makeBusiness(id))).toMatchObject({ field: "businessName" });
    await saveSignup(id, { businessName: "  Sunrise   Poultry ", step: "keeps" });
    expect(await refusal(makeBusiness(id))).toMatchObject({ field: "keeps" });
    const view = await saveSignup(id, {
      keeps: ["layers", "broilers", "ducks"],
      farms: "3-5",
      plan: "starter",
      interval: "weekly",
      step: "plan",
    });
    expect(view).toMatchObject({
      answers: {
        businessName: "Sunrise Poultry",
        keeps: ["broilers", "layers"],
        farms: "3-5",
        plan: "starter",
        interval: "monthly",
      },
      step: "plan",
    });
    const first = await makeBusiness(id);
    // Twice (a double tap, or back and forth): the same business and owner.
    const again = await makeBusiness(id);
    expect(String(again.member._id)).toBe(String(first.member._id));
    expect(await BusinessModel.countDocuments({ name: "Sunrise Poultry" }).setOptions(ALL_BUSINESSES)).toBe(1);
    expect(await refusal(saveSignup(id, { farms: "1" }))).toMatchObject({ status: 409, code: "business_made" });
    expect((await onboardingOf(id))!.step).toBe("farm-name");
    expect(await AuditLogModel.countDocuments({ event: "signed_up" }).setOptions(ALL_BUSINESSES)).toBe(1);
  });

  it("starts a business with no plans yet on nothing, and an unknown or missing plan on the default", async () => {
    const account = await adaSignedUp();
    await makeBusiness(String(account._id));
    expect(await BusinessModel.findOne({ name: "Sunrise Poultry" }).setOptions(ALL_BUSINESSES).lean()).toMatchObject({
      planId: null,
    });
    expect(await SubscriptionModel.countDocuments().setOptions(ALL_BUSINESSES)).toBe(0);
    expect(await refusal(makeBusiness(String(new AccountModel()._id)))).toMatchObject({ status: 404 });
  });

  it("brings someone who stopped before choosing a plan back to sign-up when they sign in", async () => {
    const account = await adaSignedUp();
    const signedIn = await login("ada@gmail.com", ADA.password, later(60));
    expect(signedIn).toMatchObject({ ok: true, signup: true });
    await makeBusiness(String(account._id));
    expect(await login("ada@gmail.com", ADA.password, later(120))).toMatchObject({ ok: true });
    expect(await login("ada@gmail.com", ADA.password, later(180))).not.toHaveProperty("signup");
  });
});

describe("confirming the email", () => {
  it("confirms with the code, once, and logs it in her business", async () => {
    await starter();
    const account = await adaSignedUp();
    await makeBusiness(String(account._id));
    const id = String(account._id);
    const code = codeIn(lastEmail().text);
    const wrong = code === "000000" ? "111111" : "000000";
    expect(await refusal(confirmByCode(id, "12"))).toMatchObject({ code: "wrong_code" });
    expect(await refusal(confirmByCode(id, wrong, later(5)))).toMatchObject({ code: "wrong_code" });
    await expect(confirmByCode(id, ` ${code} `, later(10))).resolves.toEqual({ confirmed: true });
    expect((await AccountModel.findById(id).lean())!.emailConfirmedAt).toEqual(later(10));
    expect(await AuditLogModel.countDocuments({ event: "email_confirmed" }).setOptions(ALL_BUSINESSES)).toBe(1);
    // Confirmed: nothing more to do, and no more emails.
    await expect(confirmByCode(id, wrong)).resolves.toEqual({ confirmed: true });
    const sent = outbox().length;
    await expect(sendConfirmation((await AccountModel.findById(id))!, ORIGIN, later(600))).resolves.toMatchObject({
      confirmed: true,
    });
    expect(outbox()).toHaveLength(sent);
    await expect(requireConfirmedEmail(id)).resolves.toBeUndefined();
  });

  it("spends a code after five wrong tries, and a code that ran out", async () => {
    const account = await adaSignedUp();
    const id = String(account._id);
    const code = codeIn(lastEmail().text);
    const wrong = code === "000000" ? "111111" : "000000";
    for (let i = 0; i < 4; i++) await refusal(confirmByCode(id, wrong, later(1)));
    expect(await refusal(confirmByCode(id, wrong, later(2)))).toMatchObject({ code: "wrong_code" });
    expect(await refusal(confirmByCode(id, code, later(3)))).toMatchObject({ code: "wrong_code" });
    const fresh = await sendConfirmation((await AccountModel.findById(id))!, ORIGIN, later(60));
    expect(fresh).toMatchObject({ minutes: 30, confirmed: false });
    expect(await refusal(confirmByCode(id, codeIn(lastEmail().text), later(60 + 31 * 60)))).toMatchObject({
      code: "wrong_code",
    });
    expect(await refusal(confirmByCode(String(new AccountModel()._id), code))).toMatchObject({ status: 404 });
  });

  it("confirms from the email's button, once", async () => {
    const account = await adaSignedUp();
    const token = tokenIn(lastEmail().text);
    expect(await confirmByLink("nope")).toBeNull();
    expect(await confirmByLink(undefined)).toBeNull();
    expect(await confirmByLink(token, later(10))).toBe(String(account._id));
    expect(await confirmByLink(token, later(20))).toBeNull();
    expect((await AccountModel.findById(account._id).lean())!.emailConfirmedAt).toEqual(later(10));
  });

  it("sends again no more than once every 30 seconds and five times an hour", async () => {
    const account = await adaSignedUp();
    const doc = (await AccountModel.findById(account._id))!;
    expect(await refusal(sendConfirmation(doc, ORIGIN, later(10)))).toMatchObject({ status: 429, code: "too_soon" });
    for (let i = 1; i <= 4; i++) await sendConfirmation(doc, ORIGIN, later(i * 60));
    expect(await refusal(sendConfirmation(doc, ORIGIN, later(10 * 60)))).toMatchObject({ code: "too_many_codes" });
    // Only the newest code works.
    const latest = codeIn(lastEmail().text);
    await expect(confirmByCode(String(account._id), latest, later(11 * 60))).resolves.toEqual({ confirmed: true });
  });

  it("fixes a typo in the email: the account and its memberships move, and the code goes to the new address", async () => {
    await starter();
    await AccountModel.create({ email: "taken@farm.ng", name: "Taken" });
    const account = await adaSignedUp();
    const { member } = await makeBusiness(String(account._id));
    const id = String(account._id);
    const oldCode = codeIn(lastEmail().text);
    expect(await refusal(changeEmail(id, "nope", ORIGIN))).toMatchObject({ field: "email" });
    expect(await refusal(changeEmail(id, "taken@farm.ng", ORIGIN))).toMatchObject({ code: "email_taken" });
    await changeEmail(id, "ada.obi@gmail.com", ORIGIN, later(5));
    expect(lastEmail().to).toBe("ada.obi@gmail.com");
    expect((await UserModel.findById(member._id).setOptions(ALL_BUSINESSES).lean())!.email).toBe("ada.obi@gmail.com");
    expect(await refusal(confirmByCode(id, oldCode, later(6)))).toMatchObject({ code: "wrong_code" });
    // The same address again just sends a code (after the wait).
    await expect(changeEmail(id, "ada.obi@gmail.com", ORIGIN, later(60))).resolves.toMatchObject({ confirmed: false });
    await confirmByCode(id, codeIn(lastEmail().text), later(70));
    expect(await refusal(changeEmail(id, "x@y.ng", ORIGIN))).toMatchObject({ code: "confirmed" });
    expect(await refusal(changeEmail(String(new AccountModel()._id), "x@y.ng", ORIGIN))).toMatchObject({ status: 404 });
  });

  it("counts an emailed invite as proof: joining confirms an account that signed up", async () => {
    await starter();
    const account = await adaSignedUp();
    const other = await createPlan({
      name: "Other",
      monthlyKobo: 1,
      yearlyKobo: 1,
      farmsIncluded: 1,
      limits: { team: 5 },
    });
    expect(other.key).toBe("other");
    // Bola, an owner elsewhere, invites Ada before she confirmed.
    const bola = await AccountModel.create({ email: "bola@farm.ng", name: "Bola" });
    const business = await BusinessModel.create({
      name: "Green Acres",
      slug: "green-acres",
      currency: "NGN",
      timezone: "Africa/Lagos",
      locale: "en-NG",
      setupDoneAt: NOW,
    });
    const owner = await UserModel.create({
      businessId: business._id,
      accountId: bola._id,
      email: "bola@farm.ng",
      name: "Bola",
      role: "owner",
      allFarms: true,
    });
    await inviteUser(
      {
        id: String(owner._id),
        accountId: String(bola._id),
        businessId: String(business._id),
        farmId: String(owner._id),
        access: { allFarms: true, farmIds: [] },
        name: "Bola",
        email: "bola@farm.ng",
        role: "owner",
      },
      { email: "ada@gmail.com", role: "manager" },
      ORIGIN,
    );
    const link = outbox().findLast((m) => m.to === "ada@gmail.com" && m.text.includes("/auth/invite"))!;
    const token = new URL(/https?:\/\/\S*\/auth\/invite\S*/.exec(link.text)![0]).searchParams.get("token")!;
    await expect(acceptInvite(token, { password: ADA.password })).resolves.toMatchObject({ ok: true });
    expect((await AccountModel.findById(account._id).lean())!.emailConfirmedAt).toBeInstanceOf(Date);
  });
});
