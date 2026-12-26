import "server-only";

import { type ClientSession } from "mongoose";

import { securityOf } from "../security";
import { adminAction, REASON_MIN } from "@/lib/admin/audit";
import { HttpError } from "@/lib/auth/guard";
import { connectDb } from "@/lib/db";
import { type MoneyRegion, moneyConfig, moneyConfigs, type WithdrawalLimits } from "@/lib/money/countries";
import { PlatformSettingsModel } from "@/models/platform-settings";
import { type WithdrawalStatus } from "@/models/withdrawal";

export const APPROVAL_HOURS = 24;
/** Statuses that count towards the day's limit: anything not given back. */
export const COUNTED: WithdrawalStatus[] = ["approval", "review", "pending", "otp", "success"];

// ——— The rules ———

export type WithdrawalRules = WithdrawalLimits & MoneyRegion;
type SavedRules = Partial<WithdrawalLimits> & MoneyRegion;

const same = (a: MoneyRegion, b: MoneyRegion) => a.countryCode === b.countryCode && a.currency === b.currency;

export async function platformSettings(session?: ClientSession) {
  await connectDb();
  return PlatformSettingsModel.findOne({ key: "platform" }, { withdrawalRules: 1, withdrawalsFrozen: 1 })
    .session(session ?? null)
    .lean();
}

function mergedRules(region: MoneyRegion, saved: SavedRules[]): WithdrawalRules {
  const base = moneyConfig(region).withdrawal;
  const over = saved.find((s) => same(s, region));
  const pick = (k: keyof WithdrawalLimits) => (typeof over?.[k] === "number" ? (over[k] as number) : base[k]);
  return {
    countryCode: region.countryCode,
    currency: region.currency,
    minMinor: pick("minMinor"),
    maxPerWithdrawalMinor: pick("maxPerWithdrawalMinor"),
    maxPerDayMinor: pick("maxPerDayMinor"),
    reviewAboveMinor: pick("reviewAboveMinor"),
    maxPerHour: pick("maxPerHour"),
  };
}

/** The withdrawal rules in force for a country and currency: the console's, else the country's. */
export async function withdrawalRules(region: MoneyRegion, session?: ClientSession) {
  return mergedRules(region, ((await platformSettings(session))?.withdrawalRules ?? []) as SavedRules[]);
}

/** Every country's rules, for the console. */
export async function allWithdrawalRules() {
  const saved = ((await platformSettings())?.withdrawalRules ?? []) as SavedRules[];
  return moneyConfigs().map((c) => mergedRules(c, saved));
}

const reasonOf = (input: Record<string, unknown>) => (typeof input.reason === "string" ? input.reason.trim() : "");

export function needReason(input: Record<string, unknown>) {
  const reason = reasonOf(input);
  if (reason.length < REASON_MIN)
    throw new HttpError(400, "reason_required", `Say why, in at least ${REASON_MIN} characters.`, "reason");
  return reason;
}

/**
 * Saves one country's withdrawal rules from the console (withdrawals.freeze), with a reason, in the
 * admin audit log with the rules before and after. Applies to every withdrawal asked for from then.
 */
export async function saveWithdrawalRules(input: Record<string, unknown>) {
  const reason = needReason(input);
  const region = { countryCode: String(input.countryCode), currency: String(input.currency) };
  const config = moneyConfigs().find((c) => same(c, region));
  if (!config) throw new HttpError(400, "invalid", "Fowlex doesn't move money in that country and currency.");
  const fields = ["minMinor", "maxPerWithdrawalMinor", "maxPerDayMinor", "reviewAboveMinor", "maxPerHour"] as const;
  const rules = Object.fromEntries(fields.map((f) => [f, input[f]])) as WithdrawalLimits;
  for (const f of fields)
    if (!(typeof rules[f] === "number" && Number.isSafeInteger(rules[f]) && rules[f] >= 0))
      throw new HttpError(400, "invalid", "Each limit is a whole amount, never below 0.", f);
  if (rules.minMinor > rules.maxPerWithdrawalMinor || rules.maxPerWithdrawalMinor > rules.maxPerDayMinor)
    throw new HttpError(
      400,
      "invalid",
      "The least, then most at once, then most in a day: each at least the one before.",
      "maxPerWithdrawalMinor",
    );
  if (rules.maxPerHour < 1) throw new HttpError(400, "invalid", "At least one withdrawal an hour.", "maxPerHour");
  const before = await withdrawalRules(region);
  const others = (((await platformSettings())?.withdrawalRules ?? []) as SavedRules[]).filter((s) => !same(s, region));
  const after = { ...region, ...rules };
  return adminAction(
    {
      action: "withdrawals.freeze",
      kind: "withdrawal_rules",
      target: { type: "withdrawal_rules", id: `${region.countryCode}:${region.currency}` },
      reason,
      before,
      after,
    },
    async (session) => {
      await PlatformSettingsModel.updateOne(
        { key: "platform" },
        { $set: { withdrawalRules: [...others, after] } },
        { upsert: true, session, runValidators: true },
      );
      return after;
    },
  );
}

/** Why withdrawals are stopped for this business now, in words; null when they aren't. */
export async function frozenWhy(businessId: unknown, session?: ClientSession) {
  const [settings, security] = await Promise.all([platformSettings(session), securityOf(businessId, session)]);
  if (settings?.withdrawalsFrozen)
    return "Fowlex has paused all withdrawals for now. Your money is safe in the wallet.";
  if (security.frozen)
    return "Fowlex has paused withdrawals for your business. Your money is safe in the wallet: contact Fowlex to sort it out.";
  return null;
}
