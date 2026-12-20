import "server-only";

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
  /** When a refused renewal is tried again: days after the first failure, in order. */
  retryDays: number[];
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
  retryDays: [1, 3, 5],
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
    retryDays: saved.retryDays?.length ? [...saved.retryDays] : [...PLATFORM_DEFAULTS.retryDays],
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
  const retryDays = input.retryDays ?? PLATFORM_DEFAULTS.retryDays;
  if (
    !Array.isArray(retryDays) ||
    retryDays.length < 1 ||
    retryDays.length > 4 ||
    retryDays.some((d, i) => !Number.isInteger(d) || d < 1 || d > 14 || (i > 0 && d <= retryDays[i - 1]))
  )
    throw new HttpError(
      400,
      "invalid",
      "Give 1 to 4 retries, each a whole number of days from 1 to 14, each later than the one before.",
      "retryDays",
    );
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
  return {
    vatOn: input.vatOn !== false,
    vatRate,
    taxNumber,
    companyName,
    address,
    graceDays,
    retryDays: retryDays as number[],
    retentionDays,
  };
}
