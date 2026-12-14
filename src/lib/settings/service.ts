import "server-only";

import type { ClientSession } from "mongoose";

import { businessNameOf, formatInvoiceNumber, type SettingsInput, validateSettings } from "./rules";
import type { CurrentUser } from "@/lib/auth/current-user";
import { type BrandSetting } from "@/lib/brand/palette";
import { validateBrand } from "@/lib/brand/rules";
import { planAllows } from "@/lib/plans/features";
import { HttpError } from "@/lib/auth/guard";
import { today } from "@/lib/dates";
import { connectDb } from "@/lib/db";
import { BusinessModel } from "@/models/business";
import { SKIP_AUDIT } from "@/models/plugins/audit";
import { SettingsModel } from "@/models/settings";

const FIELDS = [
  "businessName",
  "appName",
  "address",
  "phone",
  "email",
  "invoicePrefix",
  "nextInvoiceNumber",
  "paymentTermsDays",
  "vatEnabled",
  "remindOverdue",
  "vatRateBps",
  "bankName",
  "accountNumber",
  "accountName",
  "expenseApprovalLimitKobo",
  "defaultPricePerKgKobo",
  "stockingDensity",
  "houseRestDays",
] as const satisfies readonly (keyof SettingsInput)[];

/** The business's settings (shared by its farms), created with the defaults the first time. */
export async function getSettings(businessId: string) {
  await connectDb();
  const settings = await SettingsModel.findOne({ businessId });
  if (settings) return settings;
  try {
    return await SettingsModel.create({ businessId });
  } catch (error) {
    // Two first reads at once: the other one created it.
    if ((error as { code?: number }).code === 11000) return (await SettingsModel.findOne({ businessId }))!;
    throw error;
  }
}

/** The business's own name, as it signed up: what it goes by until its settings name it. */
export async function ownName(businessId: string) {
  await connectDb();
  return (await BusinessModel.findOne({ _id: businessId }, { name: 1 }).lean())?.name ?? "";
}

/**
 * Settings read straight from the database, with the business name filled in from the business's
 * own when none is set, so everything shown carries the business's name.
 */
export async function withOwnName<T extends { businessName?: string | null }>(
  businessId: string,
  s: T,
): Promise<T & { businessName: string }> {
  return { ...s, businessName: businessNameOf(s, s.businessName?.trim() ? "" : await ownName(businessId)) };
}

/** Settings as pages show them: the form's fields, the costing method and the business's colours. */
export type SettingsView = SettingsInput & { overheadMethod: string; brand: BrandSetting };

/** The settings as the form edits them (and as pages show them): the business name always filled. */
export async function readSettings(businessId: string): Promise<SettingsView> {
  return withOwnName(businessId, toForm(await getSettings(businessId)));
}

/** The colours as stored, with none for any not set (settings saved before there were colours). */
export const brandOf = (s: { brand?: Partial<BrandSetting> | null } | null | undefined): BrandSetting => ({
  primary: s?.brand?.primary ?? null,
  accent: s?.brand?.accent ?? null,
  theme: s?.brand?.theme ?? null,
});

function toForm(s: Awaited<ReturnType<typeof getSettings>>): SettingsView {
  return {
    ...(Object.fromEntries(FIELDS.map((f) => [f, s[f] ?? null])) as unknown as SettingsInput),
    overheadMethod: s.overheadMethod,
    brand: brandOf(s),
  };
}

/** What the Brand form starts from: the colours, and the logo to suggest one from. */
export async function readBrand(businessId: string) {
  const s = await getSettings(businessId);
  return { brand: brandOf(s), logoUrl: s.logoUrl ?? null };
}

/**
 * Saves the business's colours (Settings → Brand). Refuses with a field error if one isn't a
 * colour, and when the business's plan doesn't include its own colours.
 */
export async function updateBrand(actor: CurrentUser, input: Record<string, unknown>) {
  const business = await BusinessModel.findOne({ _id: actor.businessId }).lean();
  if (!planAllows(business, "brandColours"))
    throw new HttpError(403, "not_in_plan", "Your plan doesn't include your own colours.");
  const { values, errors } = validateBrand(input);
  const [field] = Object.keys(errors) as (keyof BrandSetting)[];
  if (field) throw new HttpError(400, "invalid_brand", errors[field]!, field);
  const settings = await getSettings(actor.businessId);
  settings.set({ brand: values });
  await settings.save();
  return brandOf(settings);
}

/** Saves the whole settings form. Refuses with field errors if anything is out of bounds. */
export async function updateSettings(actor: CurrentUser, input: Record<string, unknown>) {
  const values = Object.fromEntries(
    FIELDS.map((f) => [f, typeof input[f] === "string" ? (input[f] as string).trim() : input[f]]),
  );
  if (typeof values.invoicePrefix === "string") values.invoicePrefix = values.invoicePrefix.toUpperCase();
  // No app name sent (an older form): none, so the business name is used.
  values.appName ??= "";
  const errors = validateSettings(values);
  const [field] = Object.keys(errors) as (keyof SettingsInput)[];
  if (field) throw new HttpError(400, "invalid_settings", errors[field]!, field);

  const settings = await getSettings(actor.businessId);
  // The form shows the business's own name until one is set: saved unchanged, none is set still.
  if (!settings.businessName && values.businessName === (await ownName(actor.businessId))) values.businessName = "";
  settings.set(values);
  await settings.save();
  return withOwnName(actor.businessId, toForm(settings)); // The saved document, without reading it back.
}

/**
 * Takes the next invoice number ("INV-2026-0007") in one atomic step, so two invoices created at
 * the same moment never share a number and none is skipped. The prefix in force at that moment is
 * the one used: changing it changes the number on the next invoice.
 */
export async function nextInvoiceNumber(
  businessId: string,
  { now = new Date(), session }: { now?: Date; session?: ClientSession } = {},
) {
  await getSettings(businessId);
  const before = await SettingsModel.findOneAndUpdate(
    { businessId },
    { $inc: { nextInvoiceNumber: 1 } },
    // Each invoice moving the counter isn't a settings change; an owner setting it by hand is.
    { session, returnDocument: "before", ...SKIP_AUDIT },
  ).lean();
  return formatInvoiceNumber(before!.invoicePrefix, today(now).slice(0, 4), before!.nextInvoiceNumber);
}
