import "server-only";

import { Types } from "mongoose";

import { type ContractInput, endAfter, validateContract } from "../rules";
import type { CurrentUser } from "@/lib/auth/current-user";
import { HttpError } from "@/lib/auth/guard";
import { formatRange, today as lagosToday } from "@/lib/dates";
import { connectDb } from "@/lib/db";
import { clientId, idTaken, isIdClash } from "@/lib/offline/client-id";
import { nextSequence } from "@/models/counter";
import { ContractModel } from "@/models/contract";
import { CustomerModel } from "@/models/customer";

import { createTemplate } from "./templates";
import { type Doc, customerNames, view } from "./views";

export function clean(input: Record<string, unknown>) {
  const values = {
    customerId: input.customerId,
    pricing: input.pricing,
    priceKobo: input.priceKobo,
    minBirds: input.minBirds === undefined || input.minBirds === "" ? null : input.minBirds,
    minPer: input.minPer ?? "week",
    deliveryEvery: input.deliveryEvery,
    termsDays: input.termsDays,
    startDate: input.startDate,
    endDate: input.endDate,
    reviewOn: input.reviewOn === undefined || input.reviewOn === "" ? null : input.reviewOn,
    notes: typeof input.notes === "string" ? input.notes.trim() : (input.notes ?? ""),
    document: input.document ?? null,
  };
  const errors = validateContract(values);
  const [field] = Object.keys(errors) as (keyof ContractInput)[];
  if (field) throw new HttpError(400, "invalid_contract", errors[field]!, field);
  const v = values as ContractInput;
  return { ...v, document: v.document ? { url: v.document.url, name: String(v.document.name ?? "") } : null };
}

export async function assertCustomer(businessId: string, id: string) {
  const customer = await CustomerModel.findOne({ _id: id, businessId }, { name: 1, status: 1 }).lean();
  if (!customer) throw new HttpError(400, "invalid_contract", "Choose a customer on the list.", "customerId");
  return customer;
}

/** A customer can't have two active contracts on the same days: then an order knows its price. */
export async function assertNoOverlap(
  businessId: string,
  c: { customerId: string | Types.ObjectId; startDate: string; endDate: string },
  except?: Types.ObjectId,
) {
  const clash = await ContractModel.findOne({
    businessId,
    customerId: c.customerId,
    status: "active",
    startDate: { $lte: c.endDate },
    endDate: { $gte: c.startDate },
    ...(except ? { _id: { $ne: except } } : {}),
  }).lean();
  if (clash)
    throw new HttpError(
      409,
      "overlap",
      `${clash.number} already runs from ${formatRange({ from: clash.startDate, to: clash.endDate })}. End it first, or change these dates.`,
      "startDate",
    );
}

/**
 * Writes a contract: a draft to finish later, or active at once (`activate`). The number
 * (CON-2026-0001) is taken atomically. `saveAsTemplate` keeps its terms to start the next one from.
 */
export async function createContract(actor: CurrentUser, input: Record<string, unknown>, today = lagosToday()) {
  await connectDb();
  // Saved on the phone with no signal (its id made there): sent again, the contract already written.
  const _id = clientId(input);
  const earlier = _id ? await ContractModel.findOne({ _id, businessId: actor.businessId }).lean() : null;
  if (earlier) return view(earlier as unknown as Doc, await customerNames(actor.businessId), today);
  const values = clean(input);
  await assertCustomer(actor.businessId, values.customerId);
  const activate = input.activate === true;
  if (activate) await assertNoOverlap(actor.businessId, values);
  const year = values.startDate.slice(0, 4);
  const seq = await nextSequence(actor.businessId, `contract:${year}`);
  const doc = await ContractModel.create({
    ...(_id && { _id }),
    ...values,
    number: `CON-${year}-${String(seq).padStart(4, "0")}`,
    status: activate ? "active" : "draft",
    businessId: actor.businessId,
    createdBy: actor.id,
  }).catch((error: unknown) => {
    throw isIdClash(error) ? idTaken() : error;
  });
  if (typeof input.saveAsTemplate === "string" && input.saveAsTemplate.trim())
    await createTemplate(actor, {
      ...values,
      name: input.saveAsTemplate,
      months: monthsBetween(values.startDate, values.endDate),
    });
  return view(doc.toObject() as unknown as Doc, await customerNames(actor.businessId), today);
}

/** The whole months a contract runs (at least one): a template's length from a contract's dates. */
export function monthsBetween(start: string, end: string) {
  let months = 1;
  while (months < 60 && endAfter(start, months + 1) <= end) months++;
  return months;
}
