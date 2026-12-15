import "server-only";

import { Types } from "mongoose";

import { adminAction, REASON_MIN } from "@/lib/admin/audit";
import { currentAdmin } from "@/lib/admin/context";
import { HttpError } from "@/lib/auth/guard";
import { connectDb } from "@/lib/db";
import { PlatformSettingsModel } from "@/models/platform-settings";

/** Fowlex's billing settings, as the console and billing read them. */
export type PlatformSettingsView = {
  vatOn: boolean;
  vatRate: number;
  taxNumber: string;
  companyName: string;
  address: string;
  graceDays: number;
  /** Days a read-only business's data is kept before its deletion is scheduled. */
  retentionDays: number;
};

export const PLATFORM_DEFAULTS: PlatformSettingsView = {
  vatOn: true,
  vatRate: 7.5,
  taxNumber: "",
  companyName: "Fowlex",
  address: "",
  graceDays: 7,
  retentionDays: 365,
};

/** Fowlex's billing settings: what's saved, or the defaults where nothing is. Read fresh. */
export async function platformSettings(): Promise<PlatformSettingsView> {
  await connectDb();
  const saved = await PlatformSettingsModel.findOne({ key: "platform" }).lean();
  if (!saved) return { ...PLATFORM_DEFAULTS };
  return {
    vatOn: saved.vatOn !== false,
    vatRate: saved.vatRate ?? PLATFORM_DEFAULTS.vatRate,
    taxNumber: saved.taxNumber ?? "",
    companyName: saved.companyName || PLATFORM_DEFAULTS.companyName,
    address: saved.address ?? "",
    graceDays: saved.graceDays ?? PLATFORM_DEFAULTS.graceDays,
    retentionDays: saved.retentionDays ?? PLATFORM_DEFAULTS.retentionDays,
  };
}

const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");

/** Checks what the console sent; a 400 on the first field that's wrong. */
export function validatePlatformSettings(input: Record<string, unknown>): PlatformSettingsView {
  const vatRate = input.vatRate;
  if (typeof vatRate !== "number" || !Number.isFinite(vatRate) || vatRate < 0 || vatRate > 100)
    throw new HttpError(400, "invalid", "Enter VAT's rate as a percentage, from 0 to 100.", "vatRate");
  if (Math.round(vatRate * 100) !== vatRate * 100)
    throw new HttpError(400, "invalid", "Give VAT's rate to two decimal places at most.", "vatRate");
  const companyName = text(input.companyName);
  if (!companyName) throw new HttpError(400, "invalid", "Enter the company's name.", "companyName");
  if (companyName.length > 120)
    throw new HttpError(400, "invalid", "Keep the company's name under 120 characters.", "companyName");
  const address = text(input.address);
  if (address.length > 300) throw new HttpError(400, "invalid", "Keep the address under 300 characters.", "address");
  const taxNumber = text(input.taxNumber);
  if (taxNumber.length > 60)
    throw new HttpError(400, "invalid", "Keep the tax number under 60 characters.", "taxNumber");
  const graceDays = input.graceDays;
  if (typeof graceDays !== "number" || !Number.isInteger(graceDays) || graceDays < 0 || graceDays > 60)
    throw new HttpError(400, "invalid", "Enter the grace days as a whole number, from 0 to 60.", "graceDays");
  const retentionDays = input.retentionDays ?? PLATFORM_DEFAULTS.retentionDays;
  if (
    typeof retentionDays !== "number" ||
    !Number.isInteger(retentionDays) ||
    retentionDays < 30 ||
    retentionDays > 3650
  )
    throw new HttpError(
      400,
      "invalid",
      "Enter the days data is kept as a whole number, from 30 to 3650.",
      "retentionDays",
    );
  return { vatOn: input.vatOn !== false, vatRate, taxNumber, companyName, address, graceDays, retentionDays };
}

/** Saves Fowlex's billing settings from the console (plans.edit), with a reason, audited. */
export async function savePlatformSettings(input: Record<string, unknown>) {
  const reason = text(input.reason);
  if (reason.length < REASON_MIN)
    throw new HttpError(400, "reason_required", `Say why, in at least ${REASON_MIN} characters.`, "reason");
  const values = validatePlatformSettings((input.settings ?? {}) as Record<string, unknown>);
  const before = await platformSettings();
  const admin = currentAdmin();
  return adminAction(
    {
      action: "plans.edit",
      kind: "billing_settings",
      target: { type: "platform_settings" },
      reason,
      before,
      after: values,
    },
    async (session) => {
      await PlatformSettingsModel.updateOne(
        { key: "platform" },
        { $set: { ...values, updatedBy: admin ? new Types.ObjectId(admin.id) : null } },
        { upsert: true, session, runValidators: true },
      );
      return values;
    },
  );
}
