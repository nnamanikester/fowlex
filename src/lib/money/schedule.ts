import "server-only";

import { type ClientSession, Types } from "mongoose";

import {
  type ChargeKind,
  type ChargeRate,
  chargesFor,
  DEFAULT_FEE_PAYER,
  defaultSchedule,
  FEE_PAYERS,
  type FeePayer,
  type FeeSchedule,
} from "./charges";
import { type MoneyRegion, moneyConfigs, validateMoneyConfig } from "./countries";
import { regionOfBusiness } from "./region";
import { adminAction, REASON_MIN } from "@/lib/admin/audit";
import { currentAdmin } from "@/lib/admin/context";
import { HttpError } from "@/lib/auth/guard";
import { connectDb } from "@/lib/db";
import { BusinessModel } from "@/models/business";
import { PlanModel } from "@/models/plan";
import { PlatformSettingsModel } from "@/models/platform-settings";

type Saved = {
  countryCode: string;
  currency: string;
  payment?: FeeSchedule["payment"] | null;
  feePaidBy?: FeePayer | null;
  transfer?: FeeSchedule["transfer"] | null;
  fowlex?: { planKey: string; payment?: ChargeRate | null; payout?: ChargeRate | null }[];
};

const same = (a: MoneyRegion, b: MoneyRegion) => a.countryCode === b.countryCode && a.currency === b.currency;

/** A saved schedule over the country's defaults: what Fowlex set, else what Paystack publishes. */
function merged(region: MoneyRegion, saved: Saved | undefined): FeeSchedule {
  const schedule = defaultSchedule(region);
  if (!saved) return schedule;
  // A nested path is always there once saved (`{ capMinor: null }`): only a full fee counts.
  if (typeof saved.payment?.percentBps === "number") schedule.payment = { ...saved.payment };
  if (saved.feePaidBy && FEE_PAYERS.includes(saved.feePaidBy)) schedule.feePaidBy = saved.feePaidBy;
  if (saved.transfer?.length) schedule.transfer = saved.transfer.map((b) => ({ ...b }));
  for (const f of saved.fowlex ?? [])
    schedule.fowlex[f.planKey] = {
      payment: { percentBps: f.payment?.percentBps ?? 0, flatMinor: f.payment?.flatMinor ?? 0 },
      payout: { percentBps: f.payout?.percentBps ?? 0, flatMinor: f.payout?.flatMinor ?? 0 },
    };
  return schedule;
}

async function savedSchedules(session?: ClientSession): Promise<Saved[]> {
  await connectDb();
  const settings = await PlatformSettingsModel.findOne({ key: "platform" }, { feeSchedules: 1 })
    .session(session ?? null)
    .lean();
  return (settings?.feeSchedules ?? []) as Saved[];
}

/** The fee schedule in force for a country and currency: read fresh, so a change applies at once. */
export async function feeSchedule(region: MoneyRegion, session?: ClientSession): Promise<FeeSchedule> {
  return merged(
    region,
    (await savedSchedules(session)).find((s) => same(s, region)),
  );
}

/** Every country's schedule, for the console. */
export async function feeSchedules(): Promise<FeeSchedule[]> {
  const saved = await savedSchedules();
  return moneyConfigs().map((c) =>
    merged(
      c,
      saved.find((s) => same(s, c)),
    ),
  );
}

/** The key of the plan a business is on (every version of a plan shares it); null on none. */
async function planKeyOf(businessId: unknown, session?: ClientSession) {
  const business = await BusinessModel.findOne({ _id: String(businessId) }, { planId: 1 })
    .session(session ?? null)
    .lean();
  if (!business?.planId) return null;
  const plan = await PlanModel.findById(business.planId, { key: 1 })
    .session(session ?? null)
    .lean();
  return plan?.key ?? null;
}

/**
 * The split of `amount` for one business: its region's schedule, and Fowlex's charge for its plan.
 * The one place screens, receipts and the ledger get their numbers from. `feePaidBy` settles a
 * payment by who was asked to pay Paystack's fee when it was asked for, whatever the setting is now.
 */
export async function chargesForBusiness(
  businessId: unknown,
  kind: ChargeKind,
  amount: number,
  session?: ClientSession,
  feePaidBy?: FeePayer | null,
) {
  const region = await regionOfBusiness(businessId, session);
  const [schedule, planKey] = await Promise.all([feeSchedule(region, session), planKeyOf(businessId, session)]);
  return chargesFor({ kind, amount, schedule, planKey, feePaidBy });
}

/** Who pays Paystack's fee on money in for one business, by its region's schedule. */
export async function feePayerOf(businessId: unknown, session?: ClientSession): Promise<FeePayer> {
  return (await feeSchedule(await regionOfBusiness(businessId, session), session)).feePaidBy;
}

const isWhole = (v: unknown, max = Number.MAX_SAFE_INTEGER): v is number =>
  typeof v === "number" && Number.isSafeInteger(v) && v >= 0 && v <= max;

function rate(input: unknown, field: string): ChargeRate {
  const r = (input ?? {}) as Record<string, unknown>;
  const percentBps = r.percentBps ?? 0;
  const flatMinor = r.flatMinor ?? 0;
  if (!isWhole(percentBps, 10_000))
    throw new HttpError(400, "invalid", "A percentage is from 0 to 100, to two decimal places.", field);
  if (!isWhole(flatMinor))
    throw new HttpError(400, "invalid", "A flat charge is a whole amount, never below 0.", field);
  return { percentBps, flatMinor };
}

/** Checks what the console sent for one country's schedule; a 400 on the first thing that's wrong. */
export function validateFeeSchedule(input: Record<string, unknown>): FeeSchedule {
  const region = { countryCode: String(input.countryCode ?? ""), currency: String(input.currency ?? "") };
  const base = moneyConfigs().find((c) => same(c, region));
  if (!base) throw new HttpError(400, "invalid", "Fowlex doesn't move money in that country and currency.");
  const p = (input.payment ?? {}) as Record<string, unknown>;
  const payment = {
    percentBps: p.percentBps,
    flatMinor: p.flatMinor,
    flatFromMinor: p.flatFromMinor,
    capMinor: p.capMinor ?? null,
  };
  if (!isWhole(payment.percentBps, 10_000))
    throw new HttpError(400, "invalid", "Paystack's percentage is from 0 to 100, to two decimal places.", "payment");
  const feePaidBy = input.feePaidBy ?? DEFAULT_FEE_PAYER;
  if (!FEE_PAYERS.includes(feePaidBy as FeePayer))
    throw new HttpError(400, "invalid", "Paystack's fee is paid by the customer or the business.", "feePaidBy");
  if (feePaidBy === "customer" && payment.percentBps === 10_000)
    throw new HttpError(400, "invalid", "A customer can't pay a fee of all they pay on top of it.", "payment");
  const transfer = Array.isArray(input.transfer) ? input.transfer : [];
  try {
    validateMoneyConfig({
      ...base,
      paymentFee: payment as FeeSchedule["payment"],
      transferFees: transfer as FeeSchedule["transfer"],
    });
  } catch (error) {
    throw new HttpError(
      400,
      "invalid",
      (error as Error).message,
      /transfer/i.test((error as Error).message) ? "transfer" : "payment",
    );
  }
  const fowlex: FeeSchedule["fowlex"] = {};
  for (const [planKey, charges] of Object.entries((input.fowlex ?? {}) as Record<string, Record<string, unknown>>)) {
    if (!/^[a-z][a-z0-9_-]*$/.test(planKey)) throw new HttpError(400, "invalid", "That isn't a plan.", "fowlex");
    fowlex[planKey] = {
      payment: rate(charges?.payment, `fowlex.${planKey}.payment`),
      payout: rate(charges?.payout, `fowlex.${planKey}.payout`),
    };
  }
  return {
    ...region,
    payment: payment as FeeSchedule["payment"],
    feePaidBy: feePaidBy as FeePayer,
    transfer: (transfer as FeeSchedule["transfer"]).map((b) => ({ upToMinor: b.upToMinor, feeMinor: b.feeMinor })),
    fowlex,
  };
}

/**
 * Saves one country's fee schedule from the console (plans.edit, it's pricing), with a reason, in
 * the admin audit log with the schedule before and after. It applies to every charge worked out
 * from then on; nothing already charged changes, and a payment already asked for settles by who
 * was asked to pay Paystack's fee then. Who pays Paystack's fee must match the Paystack Dashboard.
 */
export async function saveFeeSchedule(input: Record<string, unknown>) {
  const reason = typeof input.reason === "string" ? input.reason.trim() : "";
  if (reason.length < REASON_MIN)
    throw new HttpError(400, "reason_required", `Say why, in at least ${REASON_MIN} characters.`, "reason");
  const schedule = validateFeeSchedule((input.schedule ?? {}) as Record<string, unknown>);
  const before = await feeSchedule(schedule);
  const admin = currentAdmin();
  const others = (await savedSchedules()).filter((s) => !same(s, schedule));
  const stored: Saved = {
    countryCode: schedule.countryCode,
    currency: schedule.currency,
    payment: schedule.payment,
    feePaidBy: schedule.feePaidBy,
    transfer: schedule.transfer,
    fowlex: Object.entries(schedule.fowlex).map(([planKey, c]) => ({ planKey, ...c })),
  };
  return adminAction(
    {
      action: "plans.edit",
      kind: "fee_schedule",
      target: { type: "fee_schedule", id: `${schedule.countryCode}:${schedule.currency}` },
      reason,
      before,
      after: schedule,
    },
    async (session) => {
      await PlatformSettingsModel.updateOne(
        { key: "platform" },
        {
          $set: { feeSchedules: [...others, stored], updatedBy: admin ? new Types.ObjectId(admin.id) : null },
        },
        { upsert: true, session, runValidators: true },
      );
      return schedule;
    },
  );
}
