import "server-only";

import { Types } from "mongoose";

import {
  BUSINESS_NAME_MAX,
  FARM_BANDS,
  INTERVALS,
  isEmail,
  KEEPS,
  NAME_MAX,
  SIGNUP_SCREENS,
  type FarmBand,
  type Keep,
  type SignupInterval,
} from "./rules";
import { sendConfirmation } from "./email";
import { runAs } from "@/lib/audit/context";
import { logEvent } from "@/lib/audit/events";
import { HttpError } from "@/lib/auth/guard";
import { hashPassword } from "@/lib/auth/hash";
import { PASSWORD_MAX, PASSWORD_MIN } from "@/lib/auth/password";
import { normaliseEmail } from "@/lib/auth/service";
import { createBusiness } from "@/lib/businesses/service";
import { connectDb, withTransaction } from "@/lib/db";
import { PRIVACY_VERSION, TERMS_VERSION } from "@/lib/legal";
import { phoneOf } from "@/lib/regions";
import { inBusiness } from "@/lib/tenancy/context";
import { AccountModel, emailConfirmed } from "@/models/account";
import { type OnboardingDoc, OnboardingModel } from "@/models/onboarding";
import { PlanModel } from "@/models/plan";
import { SettingsModel } from "@/models/settings";
import { TermsAcceptanceModel } from "@/models/terms-acceptance";
import { UserModel } from "@/models/user";
import { sourceOf } from "./source";

/** Where a sign-up came from, kept with the terms they agreed to. */
export type Origin = { origin: string; ip?: string; userAgent?: string; now?: Date };

/** What the sign-up screens know of someone who signed up, to resume where they stopped. */
export type SignupView = {
  name: string;
  phone: string;
  email: string;
  emailConfirmed: boolean;
  answers: {
    businessName: string;
    keeps: Keep[];
    farms: FarmBand | null;
    plan: string | null;
    interval: SignupInterval;
  };
  step: string;
  businessMade: boolean;
};

const text = (value: unknown) => (typeof value === "string" ? value.trim().replace(/\s+/g, " ") : "");

/** A plan's key the link named, if there's a plan by it to choose. */
async function planKey(value: unknown) {
  const key = typeof value === "string" ? value.trim().toLowerCase() : "";
  if (!key || !/^[a-z0-9-]{1,40}$/.test(key)) return null;
  return (await PlanModel.exists({ key, current: true, public: true })) ? key : null;
}
const intervalOf = (value: unknown): SignupInterval =>
  INTERVALS.includes(value as SignupInterval) ? (value as SignupInterval) : "monthly";

/** Checks the person's own details, field by field, the way the screens ask for them. */
export function checkPerson(input: Record<string, unknown>) {
  const name = text(input.name);
  if (name.length < 2) throw new HttpError(400, "invalid", "Enter your full name.", "name");
  if (name.length > NAME_MAX) throw new HttpError(400, "invalid", "Use at most 80 characters.", "name");
  const phone = phoneOf(input.phone);
  if (!phone) throw new HttpError(400, "invalid", "Enter a Nigerian phone number, like 0803 123 4567.", "phone");
  const email = normaliseEmail(typeof input.email === "string" ? input.email : "");
  if (!isEmail(email)) throw new HttpError(400, "invalid", "Enter your email, like ada@gmail.com.", "email");
  return { name, phone, email };
}

/** Whether an email is free to sign up with: the email screen asks before moving on. */
export async function emailFree(email: unknown) {
  const address = normaliseEmail(typeof email === "string" ? email : "");
  if (!isEmail(address)) throw new HttpError(400, "invalid", "Enter your email, like ada@gmail.com.", "email");
  await connectDb();
  if (await AccountModel.exists({ email: address })) throw emailTaken();
  return { email: address };
}

const emailTaken = () =>
  new HttpError(409, "email_taken", "There's already a Fowlex account with this email. Sign in instead.", "email");

/**
 * Signs someone up: their account (the email not confirmed yet), the terms they agreed to, and
 * their sign-up's answers so far (the plan the marketing site's link named). Emails the code that
 * confirms the address. Their business comes once they've chosen a plan (makeBusiness).
 */
export async function signUp(input: Record<string, unknown>, from: Origin) {
  const now = from.now ?? new Date();
  const person = checkPerson(input);
  const password = typeof input.password === "string" ? input.password : "";
  if (password.length < PASSWORD_MIN)
    throw new HttpError(400, "invalid", `Use at least ${PASSWORD_MIN} characters.`, "password");
  if (password.length > PASSWORD_MAX) throw new HttpError(400, "invalid", "That password is too long.", "password");
  if (input.terms !== true)
    throw new HttpError(400, "invalid", "Tick the box to agree to the terms and privacy policy.", "terms");
  await connectDb();
  if (await AccountModel.exists({ email: person.email })) throw emailTaken();
  const [passwordHash, plan] = await Promise.all([hashPassword(password), planKey(input.plan)]);
  try {
    const account = await withTransaction(async (session) => {
      const [account] = await AccountModel.create(
        [{ ...person, passwordHash, emailConfirmedAt: null, lastLoginAt: now }],
        { session },
      );
      await TermsAcceptanceModel.create(
        [
          {
            accountId: account._id,
            termsVersion: TERMS_VERSION,
            privacyVersion: PRIVACY_VERSION,
            acceptedAt: now,
            ip: (from.ip ?? "").slice(0, 64),
            userAgent: (from.userAgent ?? "").slice(0, 300),
          },
        ],
        { session },
      );
      await OnboardingModel.create(
        [
          {
            accountId: account._id,
            answers: { plan, interval: intervalOf(input.interval) },
            source: sourceOf(input.source),
            step: "code",
          },
        ],
        { session },
      );
      return account;
    });
    await sendConfirmation(account, from.origin, now);
    return account;
  } catch (error) {
    // Someone signed up with the same email at the same moment.
    if ((error as { code?: number }).code === 11000) throw emailTaken();
    throw error;
  }
}

/** The account a sign-up cookie is for, while it's active and the cookie's version is its own. */
export async function signupAccount(claims: { accountId: string; sessionVersion: number } | null) {
  if (!claims || !Types.ObjectId.isValid(claims.accountId)) return null;
  await connectDb();
  const account = await AccountModel.findOne({ _id: claims.accountId, status: "active" });
  return account && account.sessionVersion === claims.sessionVersion ? account : null;
}

/** The account's sign-up, if it signed up (an invited person has none). */
export const onboardingOf = async (accountId: unknown) => {
  await connectDb();
  return OnboardingModel.findOne({ accountId: String(accountId) }).lean<OnboardingDoc>();
};

/** The business's sign-up: the setup that made it, if it signed up. */
export const onboardingOfBusiness = async (businessId: unknown) => {
  await connectDb();
  return OnboardingModel.findOne({ businessId: String(businessId) }).lean<OnboardingDoc>();
};

/** What the sign-up screens resume from. */
export async function signupView(accountId: unknown): Promise<SignupView | null> {
  const [account, onboarding] = await Promise.all([
    AccountModel.findById(accountId, { name: 1, phone: 1, email: 1, emailConfirmedAt: 1 }).lean(),
    onboardingOf(accountId),
  ]);
  if (!account || !onboarding) return null;
  return {
    name: account.name,
    phone: account.phone ?? "",
    email: account.email,
    emailConfirmed: emailConfirmed(account),
    answers: {
      businessName: onboarding.answers?.businessName ?? "",
      keeps: (onboarding.answers?.keeps ?? []) as Keep[],
      farms: (onboarding.answers?.farms ?? null) as FarmBand | null,
      plan: onboarding.answers?.plan ?? null,
      interval: intervalOf(onboarding.answers?.interval),
    },
    step: onboarding.step ?? "code",
    businessMade: !!onboarding.businessId,
  };
}

/**
 * Saves sign-up answers as they're given (each screen saves its own), and the screen reached. Only
 * what's sent is checked and changed; the business, once made, isn't renamed from here.
 */
export async function saveSignup(accountId: string, input: Record<string, unknown>) {
  const set: Record<string, unknown> = {};
  if (input.businessName !== undefined) {
    const name = text(input.businessName);
    if (name.length < 2)
      throw new HttpError(400, "invalid", "Enter your business's name, like Sunrise Poultry.", "businessName");
    if (name.length > BUSINESS_NAME_MAX)
      throw new HttpError(400, "invalid", "Use at most 120 characters.", "businessName");
    set["answers.businessName"] = name;
  }
  if (input.keeps !== undefined) {
    const keeps = Array.isArray(input.keeps) ? KEEPS.filter((k) => (input.keeps as unknown[]).includes(k)) : [];
    if (!keeps.length) throw new HttpError(400, "invalid", "Choose at least one.", "keeps");
    set["answers.keeps"] = keeps;
  }
  if (input.farms !== undefined) {
    if (!FARM_BANDS.includes(input.farms as FarmBand))
      throw new HttpError(400, "invalid", "Choose how many farms you run.", "farms");
    set["answers.farms"] = input.farms;
  }
  if (input.plan !== undefined) {
    const plan = await planKey(input.plan);
    if (!plan) throw new HttpError(400, "invalid", "Choose a plan.", "plan");
    set["answers.plan"] = plan;
  }
  if (input.interval !== undefined) set["answers.interval"] = intervalOf(input.interval);
  if (input.step !== undefined) {
    if (!SIGNUP_SCREENS.includes(input.step as never)) throw new HttpError(400, "invalid", "That isn't a screen.");
    set.step = input.step;
  }
  await connectDb();
  const updated = await OnboardingModel.updateOne({ accountId, businessId: null }, { $set: set });
  if (!updated.matchedCount)
    throw new HttpError(409, "business_made", "Your business is made already. Carry on setting it up.");
  return signupView(accountId);
}

/** The plan a new business starts on: the one chosen, else the default (none while no plans exist). */
async function startingPlan(chosen: string | null) {
  if (chosen && (await PlanModel.exists({ key: chosen, current: true }))) return chosen;
  const fallback = await PlanModel.findOne({ current: true, isDefault: true }, { key: 1 }).lean();
  return fallback?.key ?? undefined;
}

/**
 * Makes the business the sign-up describes, once: on the plan chosen (its billing started and its
 * wallet opened, by createBusiness), with the person as its owner on every farm, and their phone
 * and email as the business's own on invoices until they change them. It isn't set up yet: setup
 * comes next. Answers the owner's membership, to sign them in.
 */
export async function makeBusiness(accountId: string) {
  await connectDb();
  const onboarding = await onboardingOf(accountId);
  if (!onboarding) throw new HttpError(404, "not_found", "Sign up first.");
  const account = await AccountModel.findById(accountId);
  if (!account) throw new HttpError(404, "not_found", "Sign up first.");
  if (onboarding.businessId) {
    const member = await UserModel.findOne({ businessId: onboarding.businessId, accountId });
    if (member) return { member, account };
  }
  const name = onboarding.answers?.businessName;
  if (!name) throw new HttpError(400, "invalid", "Name your business first.", "businessName");
  const keeps = onboarding.answers?.keeps ?? [];
  if (!keeps.length) throw new HttpError(400, "invalid", "Say what you keep first.", "keeps");
  const plan = await startingPlan(onboarding.answers?.plan ?? null);
  const userId = new Types.ObjectId();
  const member = await runAs({ id: String(userId), name: account.name }, () =>
    withTransaction(async (session) => {
      // Claimed first, so two taps make one business.
      const claimed = await OnboardingModel.findOneAndUpdate(
        { _id: onboarding._id, businessId: null },
        { $set: { businessId: new Types.ObjectId(), "answers.plan": plan ?? null } },
        { session, new: true },
      );
      if (!claimed) throw new HttpError(409, "business_made", "Your business is made already.");
      const business = await createBusiness(
        { name, plan, interval: intervalOf(onboarding.answers?.interval), setup: true },
        session,
      );
      await OnboardingModel.updateOne(
        { _id: onboarding._id },
        { $set: { businessId: business._id, step: "farm-name" } },
        { session },
      );
      const [member] = await UserModel.create(
        [
          {
            _id: userId,
            businessId: business._id,
            accountId: account._id,
            createdBy: userId,
            email: account.email,
            name: account.name,
            role: "owner",
            allFarms: true,
          },
        ],
        { session },
      );
      await SettingsModel.create([{ businessId: business._id, phone: account.phone ?? "", email: account.email }], {
        session,
      });
      return member;
    }),
  );
  await inBusiness(member.businessId, () => logEvent("signed_up", member));
  return { member, account };
}
