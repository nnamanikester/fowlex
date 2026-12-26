import "server-only";

import { Types } from "mongoose";

import { today as lagosToday } from "@/lib/dates";
import { connectDb } from "@/lib/db";
import type { InvoiceSort } from "../rules";
import { mongoSort, type PageAsk, type Paged, pagedOf, skipOf, type SortAsk } from "@/lib/paging";
import { BatchModel } from "@/models/batch";
import { CustomerModel } from "@/models/customer";
import { InvoiceModel } from "@/models/invoice";
import { SalesOrderModel } from "@/models/sales-order";

import { type Doc, type InvoiceView, views } from "./views";

/** Invoices, newest first; one customer's when `customerId` is given. */
export async function listInvoices(
  businessId: string,
  { customerId, today = lagosToday() }: { customerId?: string; today?: string } = {},
): Promise<InvoiceView[]> {
  await connectDb();
  if (customerId !== undefined && !Types.ObjectId.isValid(customerId)) return [];
  const docs = (await InvoiceModel.find({ businessId, ...(customerId && { customerId }) })
    .sort({ issueDate: -1, number: -1 })
    .lean()) as unknown as Doc[];
  return views(businessId, docs, today);
}

/** What an invoice list can show: those still to be paid (any not paid or void), or one status. */
export const INVOICE_SHOWS = ["unpaid", "overdue", "paid", "draft", "void"] as const;
export type InvoiceShow = (typeof INVOICE_SHOWS)[number];
export const isInvoiceShow = (v: unknown): v is InvoiceShow => INVOICE_SHOWS.includes(v as InvoiceShow);

export { INVOICE_SORTS, type InvoiceSort } from "../rules";
const SORT_FIELDS: Record<InvoiceSort, string> = {
  number: "number",
  issued: "issueDate",
  due: "dueDate",
  total: "totalKobo",
  paid: "paidKobo",
};
/** Newest first, the list's own order. */
const NEWEST = { issueDate: -1, number: -1, _id: -1 } as const;

export type InvoiceFilters = {
  customerId?: string;
  show?: InvoiceShow;
  /** Those billing birds from this farm (their orders' batch lines). */
  farmId?: string;
  /** Part of the customer's name or the invoice's number. */
  q?: string;
  /** The period's invoices (issued from `from` to `to`), and every one still to be paid whatever its day. */
  from?: string;
  to?: string;
  /** A column's order (`INVOICE_SORTS`), then `_id`; newest first when unsaid. */
  sort?: SortAsk<InvoiceSort>;
};

/** Paid in full, as `invoiceStatus` says (not void, something to pay, all of it paid): in the query. */
const PAID = { $and: [{ $gt: ["$totalKobo", 0] }, { $gte: ["$paidKobo", "$totalKobo"] }] };
const NOT_PAID = { $or: [{ $lte: ["$totalKobo", 0] }, { $lt: ["$paidKobo", "$totalKobo"] }] };
/** Still to be paid: neither paid nor void. */
const LIVE = { state: { $ne: "void" }, $expr: NOT_PAID };

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** The MongoDB filter for a list's filters; null when nothing can match. */
async function invoiceFilter(businessId: string, f: InvoiceFilters, today: string) {
  if (f.customerId !== undefined && !Types.ObjectId.isValid(f.customerId)) return null;
  if (f.farmId !== undefined && !Types.ObjectId.isValid(f.farmId)) return null;
  const and: Record<string, unknown>[] = [];
  if (f.customerId) and.push({ customerId: new Types.ObjectId(f.customerId) });
  if (f.show === "void") and.push({ state: "void" });
  else if (f.show === "paid") and.push({ state: { $ne: "void" }, $expr: PAID });
  else if (f.show === "unpaid") and.push(LIVE);
  // A draft with money on it is part paid, not a draft.
  else if (f.show === "draft") and.push({ state: "draft", paidKobo: { $lte: 0 } });
  else if (f.show === "overdue") and.push({ state: "sent", dueDate: { $lt: today }, $expr: NOT_PAID });
  if (f.from || f.to)
    and.push({
      $or: [LIVE, { issueDate: { ...(f.from && { $gte: f.from }), ...(f.to && { $lte: f.to }) } }],
    });
  const q = f.q?.trim();
  if (q) {
    const like = new RegExp(escape(q), "i");
    const customers = await CustomerModel.find({ businessId, name: like }, { _id: 1 })
      .setOptions({ withDeleted: true })
      .lean();
    and.push({ $or: [{ number: like }, { customerId: { $in: customers.map((c) => c._id) } }] });
  }
  if (f.farmId) {
    // The farm isn't on the invoice: its batches' orders are.
    const batches = await BatchModel.find({ businessId, farmId: f.farmId }, { _id: 1 })
      .setOptions({ withDeleted: true })
      .lean();
    const orders = await SalesOrderModel.find(
      { businessId, "lines.batchId": { $in: batches.map((b) => b._id) } },
      { _id: 1 },
    )
      .setOptions({ withDeleted: true })
      .lean();
    and.push({ orderIds: { $in: orders.map((o) => o._id) } });
  }
  return { businessId: new Types.ObjectId(businessId), ...(and.length && { $and: and }) };
}

export type InvoiceSums = { totalKobo: number; paidKobo: number; balanceKobo: number };

/**
 * A page of invoices, newest first, filtered and counted in the database, with the sums of every
 * invoice that matches (not just the page's): billed (void ones aside), paid, and still to be paid.
 */
export async function pageInvoices(
  businessId: string,
  filters: InvoiceFilters,
  ask: PageAsk,
  today = lagosToday(),
): Promise<Paged<InvoiceView> & { sums: InvoiceSums }> {
  await connectDb();
  const filter = await invoiceFilter(businessId, filters, today);
  if (!filter) return { ...pagedOf([], 0, ask), sums: NO_SUMS };
  const [rows, total, sums] = await Promise.all([
    rowsOf(businessId, filter, filters.sort, ask, today),
    InvoiceModel.countDocuments(filter),
    sumsOf(filter),
  ]);
  return { ...pagedOf(rows, total, ask), sums };
}

async function rowsOf(
  businessId: string,
  filter: Record<string, unknown>,
  sort: SortAsk<InvoiceSort> | undefined,
  ask: PageAsk,
  today: string,
) {
  const docs = (await InvoiceModel.find(filter)
    .sort(mongoSort(sort, SORT_FIELDS, NEWEST))
    .skip(skipOf(ask))
    .limit(ask.size)
    .lean()) as unknown as Doc[];
  return views(businessId, docs, today);
}

/**
 * Every invoice the filters, search and order match, read a batch at a time (for the CSV): the
 * filters are worked out once, then each call reads one batch.
 */
export async function invoiceBatches(businessId: string, filters: InvoiceFilters, today = lagosToday()) {
  await connectDb();
  const filter = await invoiceFilter(businessId, filters, today);
  return async (ask: PageAsk): Promise<InvoiceView[]> =>
    filter ? rowsOf(businessId, filter, filters.sort, ask, today) : [];
}

/** The sums of every invoice that matches the filters (what's owed is `balanceKobo` of those unpaid). */
export async function invoiceSums(businessId: string, filters: InvoiceFilters, today = lagosToday()) {
  await connectDb();
  const filter = await invoiceFilter(businessId, filters, today);
  return filter ? sumsOf(filter) : NO_SUMS;
}

const NO_SUMS: InvoiceSums = { totalKobo: 0, paidKobo: 0, balanceKobo: 0 };

async function sumsOf(filter: Record<string, unknown>): Promise<InvoiceSums> {
  const [sums] = await InvoiceModel.aggregate<InvoiceSums>([
    { $match: filter },
    {
      $group: {
        _id: null,
        totalKobo: { $sum: { $cond: [{ $eq: ["$state", "void"] }, 0, "$totalKobo"] } },
        paidKobo: { $sum: "$paidKobo" },
        balanceKobo: {
          $sum: {
            $cond: [
              { $or: [{ $eq: ["$state", "void"] }, PAID] },
              0,
              { $max: [0, { $subtract: ["$totalKobo", "$paidKobo"] }] },
            ],
          },
        },
      },
    },
    { $project: { _id: 0 } },
  ]);
  return sums ?? NO_SUMS;
}

/** Whether the business has any invoice at all (an empty page says "none yet" or "none here"). */
export async function hasInvoices(businessId: string, customerId?: string) {
  await connectDb();
  if (customerId !== undefined && !Types.ObjectId.isValid(customerId)) return false;
  return !!(await InvoiceModel.exists({ businessId, ...(customerId && { customerId }) }));
}

export async function getInvoice(businessId: string, id: string, today = lagosToday()) {
  await connectDb();
  if (!Types.ObjectId.isValid(id)) return null;
  const doc = (await InvoiceModel.findOne({ _id: id, businessId }).lean()) as unknown as Doc | null;
  return doc ? (await views(businessId, [doc], today))[0] : null;
}
