import "server-only";

import { Types } from "mongoose";

import { type ContractStatus } from "../rules";
import { today as lagosToday } from "@/lib/dates";
import { connectDb } from "@/lib/db";
import { mongoSort, type PageAsk, type Paged, pagedOf, type SortAsk } from "@/lib/paging";
import { CONTRACT_SORT_FIELDS, type ContractSort } from "../sorts";
import { pinnedPage } from "@/lib/pinned-page";
import { ContractModel } from "@/models/contract";
import { ContractChangeModel } from "@/models/contract-change";
import { CustomerModel } from "@/models/customer";

import { type ChangeDoc, changeView, namesOf, pendingFor } from "./changes";
import { type ContractView, type Doc, customerNames, view } from "./views";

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

/** One contract, with any change waiting. */
export async function getContract(businessId: string, id: string, today = lagosToday()) {
  await connectDb();
  const doc = Types.ObjectId.isValid(id) ? await ContractModel.findOne({ _id: id, businessId }).lean() : null;
  if (!doc) return null;
  return view(doc as unknown as Doc, await customerNames(businessId), today, await pendingFor(businessId, doc._id));
}
