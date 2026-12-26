import "server-only";

import { Types } from "mongoose";

import type { CurrentUser } from "@/lib/auth/current-user";
import { HttpError } from "@/lib/auth/guard";
import { isISODate, today as lagosToday } from "@/lib/dates";
import { FarmModel } from "@/models/farm";
import { emailPayslip } from "@/lib/payroll/payslips";

import { load } from "./changing";
import { type Doc, view } from "./views";

/** A farm of the business to charge an expense to, or null to share it across them all. */
export async function businessFarm(businessId: string, farmId: unknown) {
  if (farmId == null || farmId === "") return null;
  const farm = Types.ObjectId.isValid(String(farmId))
    ? await FarmModel.findOne({ _id: String(farmId), businessId }, { _id: 1 }).lean()
    : null;
  if (!farm) throw new HttpError(400, "invalid_expense", "Choose one of your farms, or all of them.", "farmId");
  return farm._id;
}

export const pick = (o: Record<string, unknown>, keys: string[]) =>
  Object.fromEntries(keys.filter((k) => k in o).map((k) => [k, o[k]]));

/** Records that an owed expense was paid outside Fowlex (cash, a bank transfer, POS). */
export async function markPaid(actor: CurrentUser, id: string, input: Record<string, unknown>, today = lagosToday()) {
  const doc = await load(actor, id);
  if (doc.paymentStatus === "paid") throw new HttpError(409, "paid", `${doc.number} is already paid.`);
  if (doc.paymentStatus === "paying" || doc.paymentStatus === "otp")
    throw new HttpError(409, "paying", "A Paystack transfer for this is on its way. Wait for it to land or fail.");
  if (doc.approval === "rejected")
    throw new HttpError(409, "rejected", `${doc.number} was rejected, so it isn't owed.`);
  const method = input.method;
  if (method !== "cash" && method !== "transfer" && method !== "pos")
    throw new HttpError(400, "invalid_expense", "Choose how it was paid.", "method");
  const paidOn = input.paidOn === undefined || input.paidOn === "" ? today : input.paidOn;
  if (typeof paidOn !== "string" || !isISODate(paidOn) || paidOn > today || paidOn < doc.date)
    throw new HttpError(
      400,
      "invalid_expense",
      "Choose the day it was paid, from the expense's day to today.",
      "paidOn",
    );
  doc.set({ method, paymentStatus: "paid", paidOn });
  await doc.save();
  // Someone's pay, paid in cash: their payslip goes to them.
  if (doc.source?.kind === "payslip")
    await emailPayslip(String(doc._id)).catch((error) => console.error("[payslip email]", error));
  return view(doc.toObject() as unknown as Doc);
}
