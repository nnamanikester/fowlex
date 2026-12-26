import "server-only";

import { Types } from "mongoose";

import { LIMITS, type Terms, validateTerms } from "../rules";
import type { CurrentUser } from "@/lib/auth/current-user";
import { HttpError } from "@/lib/auth/guard";
import { connectDb } from "@/lib/db";
import { type PageAsk, type Paged, pagedOf, skipOf } from "@/lib/paging";
import { ContractModel, ContractTemplateModel } from "@/models/contract";

import { monthsBetween } from "./making";
import { type Doc } from "./views";

export type TemplateView = Terms & { id: string; name: string; months: number };

type TemplateDoc = Terms & { _id: unknown; name: string; months: number };
const templateView = (t: TemplateDoc): TemplateView => ({
  id: String(t._id),
  name: t.name,
  pricing: t.pricing,
  priceKobo: t.priceKobo,
  minBirds: t.minBirds ?? null,
  minPer: t.minPer,
  deliveryEvery: t.deliveryEvery,
  termsDays: t.termsDays,
  months: t.months,
});

/** The terms of the last contract written: what a new one usually starts from. */
export type UsualTerms = Terms & { number: string; customerId: string; months: number };

/**
 * What a new contract is usually like (the contract flow's "Usually"): the customer's own newest
 * contract when they have one (a renewal), else the business's newest. Null with none written.
 */
export async function usualTerms(businessId: string, customerId?: string): Promise<UsualTerms | null> {
  await connectDb();
  const newest = (filter: Record<string, unknown>) =>
    ContractModel.findOne({ businessId, ...filter })
      .sort({ startDate: -1, number: -1 })
      .lean();
  const own = customerId && Types.ObjectId.isValid(customerId) ? await newest({ customerId }) : null;
  const c = (own ?? (await newest({}))) as unknown as Doc | null;
  if (!c) return null;
  return {
    number: c.number,
    customerId: String(c.customerId),
    pricing: c.pricing,
    priceKobo: c.priceKobo,
    minBirds: c.minBirds ?? null,
    minPer: c.minPer,
    deliveryEvery: c.deliveryEvery,
    termsDays: c.termsDays,
    months: monthsBetween(c.startDate, c.endDate),
  };
}

export async function listTemplates(businessId: string): Promise<TemplateView[]> {
  await connectDb();
  const docs = await ContractTemplateModel.find({ businessId }).collation({ locale: "en" }).sort({ name: 1 }).lean();
  return docs.map((d) => templateView(d as unknown as TemplateDoc));
}

/** A page of the templates, A to Z, read from the database with the total. */
export async function pageTemplates(businessId: string, ask: PageAsk): Promise<Paged<TemplateView>> {
  await connectDb();
  const [docs, total] = await Promise.all([
    ContractTemplateModel.find({ businessId })
      .collation({ locale: "en" })
      .sort({ name: 1, _id: 1 })
      .skip(skipOf(ask))
      .limit(ask.size)
      .lean(),
    ContractTemplateModel.countDocuments({ businessId }),
  ]);
  return pagedOf(
    docs.map((d) => templateView(d as unknown as TemplateDoc)),
    total,
    ask,
  );
}

/** Keeps a contract's terms under a name, to start the next one from. */
export async function createTemplate(actor: CurrentUser, input: Record<string, unknown>) {
  await connectDb();
  const name = typeof input.name === "string" ? input.name.trim().replace(/\s+/g, " ") : "";
  if (!name || name.length > LIMITS.name)
    throw new HttpError(400, "invalid_template", "Give the template a short name.", "name");
  const values = {
    pricing: input.pricing,
    priceKobo: input.priceKobo,
    minBirds: input.minBirds === undefined || input.minBirds === "" ? null : input.minBirds,
    minPer: input.minPer ?? "week",
    deliveryEvery: input.deliveryEvery,
    termsDays: input.termsDays,
  };
  const errors = validateTerms(values);
  const [field] = Object.keys(errors) as (keyof Terms)[];
  if (field) throw new HttpError(400, "invalid_template", errors[field]!, field);
  const months = input.months;
  if (typeof months !== "number" || !Number.isInteger(months) || months < 1 || months > 60)
    throw new HttpError(400, "invalid_template", "Choose how many months a contract runs.", "months");
  const doc = await ContractTemplateModel.create({
    ...(values as Terms),
    name,
    months,
    businessId: actor.businessId,
    createdBy: actor.id,
  });
  return templateView(doc.toObject() as unknown as TemplateDoc);
}

export async function deleteTemplate(actor: CurrentUser, id: string) {
  await connectDb();
  const doc = Types.ObjectId.isValid(id)
    ? await ContractTemplateModel.findOne({ _id: id, businessId: actor.businessId })
    : null;
  if (!doc) throw new HttpError(404, "not_found", "That template isn't here any more.");
  await doc.softDelete();
}
