import "server-only";

import { connectDb } from "@/lib/db";
import type { CurrentUser } from "@/lib/auth/current-user";
import { HttpError } from "@/lib/auth/guard";
import { hasFeature, requireFeature } from "@/lib/plans/guard";
import { getSettings } from "@/lib/settings/service";
import { farmBankOf } from "@/lib/settings/rules";
import { accountLabel, pinOf, securityOf } from "@/lib/wallets/security";
import { SettingsModel } from "@/models/settings";

export const PAYMENT_CHOICES = ["online", "manual"] as const;
export type PaymentChoice = (typeof PAYMENT_CHOICES)[number];

/**
 * Whether a business takes payments online now: its plan includes them, and it hasn't chosen to
 * record payments by hand (Settings → Payments, or setup's "I'll record payments myself for now").
 * What its customers see follows: Pay now and the pay link, or its own bank account.
 */
export async function takesPaymentsOnline(businessId: unknown) {
  if (!(await hasFeature(businessId, "online_payments"))) return false;
  return (await paymentChoiceOf(businessId)) !== "manual";
}

/**
 * Chooses how customers pay (setup's question, and Settings → Payments): online through Fowlex,
 * which its plan must include, or recorded by hand. The wallet is there either way.
 */
export async function choosePayments(user: Pick<CurrentUser, "businessId">, input: unknown) {
  const choice = input as PaymentChoice;
  if (!PAYMENT_CHOICES.includes(choice)) throw new HttpError(400, "invalid", "Choose how customers pay you.", "choice");
  if (choice === "online") await requireFeature("online_payments", user.businessId);
  const settings = await getSettings(user.businessId);
  settings.set({ paymentChoice: choice });
  await settings.save();
  return { choice };
}

/** What Settings → Payments shows: the choice, what the plan allows, and what each way has set. */
export async function paymentsOverview(user: Pick<CurrentUser, "id" | "businessId">) {
  const [online, choice, settings, security, pin] = await Promise.all([
    hasFeature(user.businessId, "online_payments"),
    paymentChoiceOf(user.businessId),
    getSettings(user.businessId),
    securityOf(user.businessId),
    pinOf(user),
  ]);
  return {
    // Never chosen: online when the plan has it, as it worked before the question was asked.
    choice: choice ?? (online ? ("online" as const) : ("manual" as const)),
    onlineAllowed: online,
    bank: security.bank ? accountLabel(security.bank) : null,
    pinSet: !!pin,
    farmBank: farmBankOf(settings),
  };
}

export type PaymentsOverview = Awaited<ReturnType<typeof paymentsOverview>>;

/** The business's choice, or null when it never made one. */
export async function paymentChoiceOf(businessId: unknown): Promise<PaymentChoice | null> {
  await connectDb();
  const settings = await SettingsModel.findOne({ businessId: String(businessId) }, { paymentChoice: 1 }).lean();
  return (settings?.paymentChoice as PaymentChoice | null | undefined) ?? null;
}
