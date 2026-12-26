import "server-only";

import { Types } from "mongoose";

import {
  type ContractInput,
  type ContractStatus,
  contractStatus,
  DELIVERY_LABELS,
  type DeliveryEvery,
  endAfter,
  ENDING_WARNING_DAYS,
  LIMITS,
  priceLine,
  type Pricing,
  type StoredStatus,
  type Terms,
  validateContract,
  validateTerms,
} from "./rules";
import type { CurrentUser } from "@/lib/auth/current-user";
import { HttpError } from "@/lib/auth/guard";
import { addDays, formatRange, isISODate, today as lagosToday } from "@/lib/dates";
import { connectDb } from "@/lib/db";
import { appOrigin, farmBrand, sendTemplate } from "@/lib/emails/send";
import { contractAgreed, contractChangeAsked, contractChangeDecided, contractEnding } from "@/lib/emails/templates";
import { formatNaira } from "@/lib/money";
import { mongoSort, type PageAsk, type Paged, pagedOf, skipOf, type SortAsk } from "@/lib/paging";
import { CONTRACT_SORT_FIELDS, type ContractSort } from "./sorts";
import { pinnedPage } from "@/lib/pinned-page";
import { nextSequence } from "@/models/counter";
import { can } from "@/lib/auth/permissions";
import { ContractModel, ContractTemplateModel } from "@/models/contract";
import { ContractChangeModel } from "@/models/contract-change";
import { CustomerModel } from "@/models/customer";
import { UserModel } from "@/models/user";
import { everyBusiness } from "@/lib/tenancy/jobs";
import { clientId, idTaken, isIdClash } from "@/lib/offline/client-id";

export type ContractView = ContractInput & {
  id: string;
  version: number;
  number: string;
  customerName: string;
  status: ContractStatus;
  terminatedOn: string | null;
  /** A change asked for and waiting for an owner, if there is one. */
  pendingChange: ChangeView | null;
};

/** The terms a change can touch, in the order a contract reads. */
export const CHANGEABLE = [
  "pricing",
  "priceKobo",
  "minBirds",
  "minPer",
  "deliveryEvery",
  "termsDays",
  "startDate",
  "endDate",
  "reviewOn",
  "notes",
  "document",
] as const;
export type Changeable = (typeof CHANGEABLE)[number];
export type ChangeTerms = Partial<Pick<ContractInput, Changeable>>;

export type ChangeView = {
  id: string;
  contractId: string;
  status: "pending" | "approved" | "rejected";
  before: ChangeTerms;
  after: ChangeTerms;
  reason: string;
  requestedBy: string;
  requestedAt: string;
  decidedBy: string | null;
  decidedAt: string | null;
  decisionNote: string;
};

/** As stored: every field has a default, so nothing is missing. */
type Doc = Omit<ContractInput, "customerId"> & {
  _id: unknown;
  __v: number;
  number: string;
  customerId: unknown;
  status: StoredStatus;
  terminatedOn?: string | null;
};

const view = (c: Doc, names: Map<string, string>, today: string, pending: ChangeView | null = null): ContractView => ({
  id: String(c._id),
  version: c.__v,
  number: c.number,
  customerId: String(c.customerId),
  customerName: names.get(String(c.customerId)) ?? "A removed customer",
  pricing: c.pricing,
  priceKobo: c.priceKobo,
  minBirds: c.minBirds ?? null,
  minPer: c.minPer,
  deliveryEvery: c.deliveryEvery,
  termsDays: c.termsDays,
  startDate: c.startDate,
  endDate: c.endDate,
  reviewOn: c.reviewOn ?? null,
  notes: c.notes,
  document: c.document ? { url: c.document.url, name: c.document.name } : null,
  status: contractStatus(c, today),
  terminatedOn: c.terminatedOn ?? null,
  pendingChange: pending,
});

async function customerNames(businessId: string) {
  const customers = await CustomerModel.find({ businessId }, { name: 1 }).setOptions({ withDeleted: true }).lean();
  return new Map(customers.map((c) => [String(c._id), c.name]));
}

/** Contracts, newest start first; one customer's when `customerId` is given. */
export async function listContracts(
  businessId: string,
  { customerId, today = lagosToday() }: { customerId?: string; today?: string } = {},
): Promise<ContractView[]> {
  await connectDb();
  if (customerId !== undefined && !Types.ObjectId.isValid(customerId)) return [];
  const [docs, names] = await Promise.all([
    ContractModel.find({ businessId, ...(customerId && { customerId }) })
      .sort({ startDate: -1, number: -1 })
      .lean(),
    customerNames(businessId),
  ]);
  const waiting = (await ContractChangeModel.find({ businessId, status: "pending" }).lean()) as unknown as ChangeDoc[];
  const who = await namesOf(waiting.map((w) => w.createdBy));
  const pending = new Map(
    await Promise.all(waiting.map(async (w) => [String(w.contractId), await changeView(w, who)] as const)),
  );
  return docs.map((d) => view(d as unknown as Doc, names, today, pending.get(String(d._id)) ?? null));
}

/** Contract documents as the screens show them: customer names and waiting changes for these alone. */
async function viewsOf(businessId: string, docs: unknown[], today: string): Promise<ContractView[]> {
  const list = docs as Doc[];
  if (!list.length) return [];
  const [customers, waiting] = await Promise.all([
    CustomerModel.find({ businessId, _id: { $in: [...new Set(list.map((d) => String(d.customerId)))] } }, { name: 1 })
      .setOptions({ withDeleted: true })
      .lean(),
    ContractChangeModel.find({
      businessId,
      status: "pending",
      contractId: { $in: list.map((d) => String(d._id)) },
    }).lean() as unknown as Promise<ChangeDoc[]>,
  ]);
  const names = new Map(customers.map((c) => [String(c._id), c.name]));
  const who = await namesOf(waiting.map((w) => w.createdBy));
  const pending = new Map(
    await Promise.all(waiting.map(async (w) => [String(w.contractId), await changeView(w, who)] as const)),
  );
  return list.map((d) => view(d, names, today, pending.get(String(d._id)) ?? null));
}

/** Contracts matching a filter on the business's, newest start first: for the few a summary needs. */
export async function contractsWhere(
  businessId: string,
  filter: Record<string, unknown>,
  today = lagosToday(),
): Promise<ContractView[]> {
  await connectDb();
  const docs = await ContractModel.find({ ...filter, businessId })
    .sort({ startDate: -1, number: -1 })
    .lean();
  return viewsOf(businessId, docs, today);
}

/** How many contracts the business has, drafts and ended ones too. */
export async function countContracts(businessId: string) {
  await connectDb();
  return ContractModel.countDocuments({ businessId });
}

/** What a contract list can be narrowed to: one customer's, where they stand today, and words. */
export type ContractFilters = { customerId?: string; status?: ContractStatus; q?: string };

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Where a contract stands today (`contractStatus`), as a filter on what's stored. */
export const statusFilter = (status: ContractStatus, today: string): Record<string, unknown> =>
  status === "active"
    ? { status: "active", endDate: { $gte: today } }
    : status === "expired"
      ? { status: "active", endDate: { $lt: today } }
      : { status };

/** The contracts a list's filters keep, as a MongoDB filter; null when none can match. */
export async function contractFilter(
  businessId: string,
  { customerId, status, q }: ContractFilters,
  today: string,
): Promise<Record<string, unknown> | null> {
  if (customerId !== undefined && !Types.ObjectId.isValid(customerId)) return null;
  const words = q?.trim();
  // A customer's name is searched on the customers, the few it matches then on the contracts.
  const named = words
    ? await CustomerModel.find({ businessId, name: { $regex: escape(words), $options: "i" } }, { _id: 1 })
        .limit(500)
        .lean()
    : [];
  return {
    businessId,
    ...(customerId && { customerId }),
    ...(status && statusFilter(status, today)),
    ...(words && {
      $or: [
        { number: { $regex: escape(words), $options: "i" } },
        ...(named.length ? [{ customerId: { $in: named.map((c) => c._id) } }] : []),
      ],
    }),
  };
}

/**
 * A page of contracts, newest start first, read from the database with the total the filters
 * match. `first` puts those contracts at the top in that order (the list's "at risk" first);
 * `extra` narrows it further.
 */
export async function pageContracts(
  businessId: string,
  filters: ContractFilters,
  ask: PageAsk,
  {
    today = lagosToday(),
    first = [],
    extra,
    sort,
  }: { today?: string; first?: string[]; extra?: Record<string, unknown>; sort?: SortAsk<ContractSort> } = {},
): Promise<Paged<ContractView>> {
  await connectDb();
  const filter = await contractFilter(businessId, filters, today);
  if (!filter) return pagedOf([], 0, ask);
  const { docs, total } = await pinnedPage(
    ContractModel as never,
    extra ? { ...filter, $and: [extra] } : filter,
    // An order asked for is the whole list's: nothing goes first then.
    sort ? [] : first,
    { sort: mongoSort(sort, CONTRACT_SORT_FIELDS, { startDate: -1, number: -1, _id: -1 }), ask },
  );
  return pagedOf(await viewsOf(businessId, docs, today), total, ask);
}

/**
 * The contract that sets a customer's price on a day: active and running then. There is at most
 * one, since two active contracts for a customer can't overlap.
 */
export async function contractFor(businessId: string, customerId: string, day: string) {
  await connectDb();
  if (!Types.ObjectId.isValid(customerId)) return null;
  const doc = await ContractModel.findOne({
    businessId,
    customerId,
    status: "active",
    startDate: { $lte: day },
    endDate: { $gte: day },
  }).lean();
  return doc ? view(doc as unknown as Doc, await customerNames(businessId), day) : null;
}

function clean(input: Record<string, unknown>) {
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

async function assertCustomer(businessId: string, id: string) {
  const customer = await CustomerModel.findOne({ _id: id, businessId }, { name: 1, status: 1 }).lean();
  if (!customer) throw new HttpError(400, "invalid_contract", "Choose a customer on the list.", "customerId");
  return customer;
}

/** A customer can't have two active contracts on the same days: then an order knows its price. */
async function assertNoOverlap(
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

async function load(actor: CurrentUser, id: string) {
  await connectDb();
  const doc = Types.ObjectId.isValid(id)
    ? await ContractModel.findOne({ _id: id, businessId: actor.businessId })
    : null;
  if (!doc) throw new HttpError(404, "not_found", "That contract isn't here any more.");
  return doc;
}

const stale = () => new HttpError(409, "stale", "Someone changed this contract while you were editing. Open it again.");

/** Changes a draft or a running contract (an ended one stays as it was), from a form no older than the last save. */
export async function updateContract(
  actor: CurrentUser,
  id: string,
  input: Record<string, unknown>,
  version: unknown,
  today = lagosToday(),
  origin = "",
) {
  const doc = await load(actor, id);
  if (typeof version !== "number" || version !== doc.__v) throw stale();
  const status = contractStatus(doc as unknown as Doc, today);
  if (status === "terminated" || status === "expired")
    throw new HttpError(409, "ended", `${doc.number} has ended, so it stays as agreed. Write a new contract instead.`);
  const values = clean({ ...input, customerId: String(doc.customerId) });
  // An agreed contract changes only with an owner's say: anyone else's change waits for one.
  if (doc.status === "active") {
    const { before, after } = diff(doc.toObject() as unknown as ContractInput, values);
    if (!Object.keys(after).length)
      return view(
        doc.toObject() as unknown as Doc,
        await customerNames(actor.businessId),
        today,
        await pendingFor(actor.businessId, doc._id),
      );
    await assertNoOverlap(actor.businessId, values, doc._id);
    const reason = typeof input.reason === "string" ? input.reason.trim().slice(0, 500) : "";
    if (!can(actor.role, "contract.approve")) {
      if (await ContractChangeModel.exists({ businessId: actor.businessId, contractId: doc._id, status: "pending" }))
        throw new HttpError(
          409,
          "change_waiting",
          `A change to ${doc.number} is already waiting for an owner. Wait for their answer, or ask them.`,
        );
      const change = await ContractChangeModel.create({
        businessId: actor.businessId,
        createdBy: actor.id,
        contractId: doc._id,
        before,
        after,
        reason,
      });
      await tellOwners(actor, doc.number, `${origin}/contracts/${String(doc._id)}`).catch((error) =>
        console.error("[contracts] change email", error),
      );
      return view(
        doc.toObject() as unknown as Doc,
        await customerNames(actor.businessId),
        today,
        await changeView(change.toObject()),
      );
    }
    // An owner's change is approved as it's made, and kept on the record like any other.
    await ContractChangeModel.create({
      businessId: actor.businessId,
      createdBy: actor.id,
      contractId: doc._id,
      before,
      after,
      reason,
      status: "approved",
      decidedBy: actor.id,
      decidedAt: new Date(),
    });
  }
  // A new end date may be close again: warn about it then.
  if (values.endDate !== doc.endDate) doc.endingWarnedAt = null;
  doc.set(values);
  try {
    await doc.save();
  } catch (error) {
    if ((error as { name?: string }).name === "VersionError") throw stale();
    throw error;
  }
  return view(doc.toObject() as unknown as Doc, await customerNames(actor.businessId), today);
}

type ChangeDoc = {
  _id: unknown;
  contractId: unknown;
  status: ChangeView["status"];
  before: ChangeTerms;
  after: ChangeTerms;
  reason?: string;
  createdBy?: unknown;
  createdAt?: Date;
  decidedBy?: unknown;
  decidedAt?: Date | null;
  decisionNote?: string;
};

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** Only the terms that differ, as they were and as they would be. */
function diff(current: Partial<ContractInput>, next: ContractInput) {
  const before: Record<string, unknown> = {};
  const after: Record<string, unknown> = {};
  for (const k of CHANGEABLE) {
    const was =
      k === "document" && current.document
        ? { url: current.document.url, name: current.document.name ?? "" }
        : current[k];
    if (!same(was, next[k])) {
      before[k] = was ?? null;
      after[k] = next[k];
    }
  }
  return { before: before as ChangeTerms, after: after as ChangeTerms };
}

async function namesOf(ids: unknown[]) {
  const users = await UserModel.find({ _id: { $in: ids.filter(Boolean) } }, { name: 1 })
    .setOptions({ withDeleted: true })
    .lean();
  return new Map(users.map((u) => [String(u._id), u.name]));
}

async function changeView(c: ChangeDoc, who?: Map<string, string>): Promise<ChangeView> {
  const people = who ?? (await namesOf([c.createdBy, c.decidedBy]));
  return {
    id: String(c._id),
    contractId: String(c.contractId),
    status: c.status,
    before: c.before,
    after: c.after,
    reason: c.reason ?? "",
    requestedBy: people.get(String(c.createdBy)) ?? "Someone",
    requestedAt: (c.createdAt ?? new Date()).toISOString(),
    decidedBy: c.decidedBy ? (people.get(String(c.decidedBy)) ?? "An owner") : null,
    decidedAt: c.decidedAt ? c.decidedAt.toISOString() : null,
    decisionNote: c.decisionNote ?? "",
  };
}

async function pendingFor(businessId: string, contractId: unknown) {
  const c = await ContractChangeModel.findOne({
    businessId,
    contractId: contractId as Types.ObjectId,
    status: "pending",
  }).lean();
  return c ? changeView(c as unknown as ChangeDoc) : null;
}

/** Every change to a contract, newest first: waiting, approved and turned down. */
export async function listChanges(businessId: string, contractId: string) {
  await connectDb();
  if (!Types.ObjectId.isValid(contractId)) return [];
  const docs = (await ContractChangeModel.find({ businessId, contractId })
    .sort({ _id: -1 })
    .lean()) as unknown as ChangeDoc[];
  const who = await namesOf(docs.flatMap((d) => [d.createdBy, d.decidedBy]));
  return Promise.all(docs.map((d) => changeView(d, who)));
}

async function tellOwners(actor: CurrentUser, number: string, link: string) {
  const owners = await UserModel.find(
    { businessId: actor.businessId, role: "owner", status: "active" },
    { email: 1, name: 1 },
  ).lean();
  for (const o of owners)
    await sendTemplate(
      actor.businessId,
      o.email,
      contractChangeAsked({ owner: o.name, actor: actor.name, number, link }),
      {
        origin: new URL(link).origin,
      },
    );
}

/**
 * An owner approves a change (the contract takes the new terms, checked as any edit is) or turns
 * it down with a reason. Either way it stays on the contract's record, and whoever asked is told.
 */
export async function decideChange(
  actor: CurrentUser,
  changeId: string,
  input: { approve?: unknown; note?: unknown },
  today = lagosToday(),
) {
  await connectDb();
  const change = Types.ObjectId.isValid(changeId)
    ? await ContractChangeModel.findOne({ _id: changeId, businessId: actor.businessId })
    : null;
  if (!change) throw new HttpError(404, "not_found", "That change isn't here any more.");
  if (change.status !== "pending") throw new HttpError(409, "decided", `That change was ${change.status} already.`);
  const doc = await load(actor, String(change.contractId));
  const note = typeof input.note === "string" ? input.note.trim().slice(0, 500) : "";
  if (input.approve === true) {
    const status = contractStatus(doc as unknown as Doc, today);
    if (status !== "active" && status !== "draft")
      throw new HttpError(409, "ended", `${doc.number} has ended, so it stays as agreed.`);
    const values = clean({
      ...(doc.toObject() as object),
      ...(change.after as object),
      customerId: String(doc.customerId),
    });
    if (doc.status === "active") await assertNoOverlap(actor.businessId, values, doc._id);
    if (values.endDate !== doc.endDate) doc.endingWarnedAt = null;
    doc.set(values);
    await doc.save();
  } else if (!note) throw new HttpError(400, "invalid_change", "Say why, so they know what to change.", "note");
  change.set({
    status: input.approve === true ? "approved" : "rejected",
    decidedBy: actor.id,
    decidedAt: new Date(),
    decisionNote: note,
  });
  await change.save();
  const asker = await UserModel.findById(change.createdBy, { email: 1, name: 1 }).lean();
  if (asker)
    await sendTemplate(
      actor.businessId,
      asker.email,
      contractChangeDecided({
        name: asker.name,
        owner: actor.name,
        number: doc.number,
        approved: input.approve === true,
        note,
        link: `${appOrigin()}/contracts/${String(doc._id)}`,
      }),
    ).catch((error) => console.error("[contracts] decision email", error));
  return view(doc.toObject() as unknown as Doc, await customerNames(actor.businessId), today);
}

/** One contract, with any change waiting. */
export async function getContract(businessId: string, id: string, today = lagosToday()) {
  await connectDb();
  const doc = Types.ObjectId.isValid(id) ? await ContractModel.findOne({ _id: id, businessId }).lean() : null;
  if (!doc) return null;
  return view(doc as unknown as Doc, await customerNames(businessId), today, await pendingFor(businessId, doc._id));
}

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

/**
 * Daily: tells the owners and the sales team about each running contract that ends within 30
 * days, once per end date, so there's time to agree the next one.
 */
export async function sendEndingWarnings(origin: string, today = lagosToday()) {
  return everyBusiness(
    async () => {
      await connectDb();
      const soon = await ContractModel.find({
        status: "active",
        endingWarnedAt: null,
        endDate: { $gte: today, $lte: addDays(today, ENDING_WARNING_DAYS) },
      }).lean();
      let sent = 0;
      for (const c of soon) {
        const [customer, team] = await Promise.all([
          CustomerModel.findById(c.customerId, { name: 1 }).lean(),
          UserModel.find(
            { businessId: c.businessId, role: { $in: ["owner", "sales"] }, status: "active" },
            { email: 1, name: 1 },
          ).lean(),
        ]);
        const who = customer?.name ?? "a customer";
        const days = Math.round((Date.parse(c.endDate) - Date.parse(today)) / 86_400_000);
        for (const person of team)
          await sendTemplate(
            String(c.businessId),
            person.email,
            contractEnding({
              name: person.name,
              number: c.number,
              customer: who,
              price: `${formatNaira(c.priceKobo)} ${c.pricing === "perKg" ? "a kg" : "a bird"}`,
              endDate: c.endDate,
              days,
              link: `${origin}/contracts/${String(c._id)}`,
            }),
            { origin },
          );
        await ContractModel.updateOne({ _id: c._id }, { $set: { endingWarnedAt: new Date() } });
        sent++;
      }
      return sent;
    },
    { needs: "contracts" },
  );
}
