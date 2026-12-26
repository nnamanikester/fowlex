import "server-only";

import { contractStatus, DELIVERY_LABELS, type DeliveryEvery, priceLine, type Pricing } from "../rules";
import type { CurrentUser } from "@/lib/auth/current-user";
import { HttpError } from "@/lib/auth/guard";
import { isISODate, today as lagosToday } from "@/lib/dates";
import { farmBrand, sendTemplate } from "@/lib/emails/send";
import { contractAgreed } from "@/lib/emails/templates";
import { formatNaira } from "@/lib/money";
import { CustomerModel } from "@/models/customer";

import { load } from "./changing";
import { assertCustomer, assertNoOverlap } from "./making";
import { type Doc, customerNames, view } from "./views";

/** A draft is agreed: from now its price sets the customer's orders on its days. */
export async function activateContract(actor: CurrentUser, id: string, today = lagosToday()) {
  const doc = await load(actor, id);
  if (doc.status !== "draft") throw new HttpError(409, "not_draft", `${doc.number} isn't a draft.`);
  if (doc.endDate < today)
    throw new HttpError(409, "past", `${doc.number} ended on ${doc.endDate}: change its dates first.`);
  await assertCustomer(actor.businessId, String(doc.customerId));
  await assertNoOverlap(actor.businessId, doc, doc._id);
  doc.status = "active";
  await doc.save();
  await tellCustomerAgreed(actor.businessId, doc).catch((error) => console.error("[contracts] agreed email", error));
  return view(doc.toObject() as unknown as Doc, await customerNames(actor.businessId), today);
}

/** The customer gets the agreed terms in writing, when they have an email. */
async function tellCustomerAgreed(
  businessId: string,
  doc: {
    customerId: unknown;
    number: string;
    pricing: Pricing;
    priceKobo: number;
    minBirds?: number | null;
    minPer?: string | null;
    deliveryEvery: DeliveryEvery;
    termsDays: number;
    startDate: string;
    endDate: string;
  },
) {
  const customer = await CustomerModel.findById(doc.customerId, { name: 1, email: 1, contactName: 1 }).lean();
  if (!customer?.email) return;
  const brand = await farmBrand(businessId);
  await sendTemplate(
    businessId,
    customer.email,
    contractAgreed({
      customer: customer.contactName || customer.name,
      farm: brand.name,
      number: doc.number,
      price: priceLine(formatNaira(doc.priceKobo), doc.pricing),
      minimum: doc.minBirds ? `${doc.minBirds.toLocaleString("en-NG")} birds a ${doc.minPer ?? "week"}` : null,
      delivery: DELIVERY_LABELS[doc.deliveryEvery],
      terms: doc.termsDays ? `${doc.termsDays} days` : "On delivery",
      from: doc.startDate,
      to: doc.endDate,
    }),
  );
}

/** Ends a running contract early, on a day from its start to today. */
export async function endContract(actor: CurrentUser, id: string, on: unknown, today = lagosToday()) {
  const doc = await load(actor, id);
  if (contractStatus(doc as unknown as Doc, today) !== "active")
    throw new HttpError(409, "not_active", `${doc.number} isn't running.`);
  const day = on === undefined || on === "" ? today : on;
  if (typeof day !== "string" || !isISODate(day) || day > today || day < doc.startDate)
    throw new HttpError(400, "invalid_contract", "Choose the day it ended, from its start to today.", "terminatedOn");
  doc.set({ status: "terminated", terminatedOn: day });
  await doc.save();
  return view(doc.toObject() as unknown as Doc, await customerNames(actor.businessId), today);
}

/** Removes a draft written by mistake. Agreed contracts are history: end them instead. */
export async function deleteContract(actor: CurrentUser, id: string) {
  const doc = await load(actor, id);
  if (doc.status !== "draft")
    throw new HttpError(409, "not_draft", `${doc.number} was agreed, so it stays on record. End it instead.`);
  await doc.softDelete();
}
