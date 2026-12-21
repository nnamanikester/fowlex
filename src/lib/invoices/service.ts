import "server-only";

import { Types } from "mongoose";

import { type InvoiceLine, type InvoiceState, type InvoiceStatus, invoiceStatus, invoiceTotals } from "./rules";
import type { CurrentUser } from "@/lib/auth/current-user";
import { HttpError } from "@/lib/auth/guard";
import { paletteFor } from "@/lib/brand/palette";
import { entitlementsOf } from "@/lib/plans/entitlements";
import { takesPaymentsOnline } from "@/lib/payments/online";
import { PER_UNIT } from "@/lib/contracts/rules";
import { addDays, isISODate, today as lagosToday } from "@/lib/dates";
import { connectDb, withTransaction } from "@/lib/db";
import { farmBrand, sendTemplate } from "@/lib/emails/send";
import { invoiceSent } from "@/lib/emails/templates";
import { formatNaira } from "@/lib/money";
import { naira, newDoc, pdfDay, type Tone } from "@/lib/pdf";
import { kg, lineAmount } from "@/lib/sales/rules";
import type { InvoiceSort } from "./rules";
import { mongoSort, type PageAsk, type Paged, pagedOf, skipOf, type SortAsk } from "@/lib/paging";
import { nextInvoiceNumber, readSettings } from "@/lib/settings/service";
import { BatchModel } from "@/models/batch";
import { ContractModel } from "@/models/contract";
import { CustomerModel } from "@/models/customer";
import { InvoiceModel } from "@/models/invoice";
import { SalesOrderModel } from "@/models/sales-order";

export type InvoiceView = {
  id: string;
  version: number;
  number: string;
  customerId: string;
  customerName: string;
  customerEmail: string;
  orderIds: string[];
  /** The farms its birds came from (its orders' batch lines' farms); none when it bills no batch. */
  farmIds: string[];
  lines: InvoiceLine[];
  issueDate: string;
  dueDate: string;
  subtotalKobo: number;
  discountKobo: number;
  vatRateBps: number | null;
  vatKobo: number;
  totalKobo: number;
  paidKobo: number;
  balanceKobo: number;
  notes: string;
  state: InvoiceState;
  status: InvoiceStatus;
  sentAt: string | null;
  sentTo: string;
  voidReason: string;
};

/** As stored: every field has a default, so nothing is missing. */
type Doc = {
  _id: unknown;
  __v: number;
  number: string;
  customerId: unknown;
  orderIds: unknown[];
  lines: { orderId: unknown; description: string; amountKobo: number }[];
  issueDate: string;
  dueDate: string;
  subtotalKobo: number;
  discountKobo: number;
  vatRateBps: number | null;
  vatKobo: number;
  totalKobo: number;
  paidKobo: number;
  notes: string;
  state: InvoiceState;
  sentAt: Date | null;
  sentTo: string;
  voidReason: string;
};

type Customers = Map<string, { name: string; email: string }>;

const view = (i: Doc, customers: Customers, today: string, farms: Map<string, string[]>): InvoiceView => {
  const c = customers.get(String(i.customerId));
  const paid = i.paidKobo;
  return {
    id: String(i._id),
    version: i.__v,
    number: i.number,
    customerId: String(i.customerId),
    customerName: c?.name ?? "A removed customer",
    customerEmail: c?.email ?? "",
    orderIds: i.orderIds.map(String),
    farmIds: [...new Set(i.orderIds.flatMap((id) => farms.get(String(id)) ?? []))].sort(),
    lines: i.lines.map((l) => ({
      orderId: l.orderId ? String(l.orderId) : null,
      description: l.description,
      amountKobo: l.amountKobo,
    })),
    issueDate: i.issueDate,
    dueDate: i.dueDate,
    subtotalKobo: i.subtotalKobo,
    discountKobo: i.discountKobo,
    vatRateBps: i.vatRateBps,
    vatKobo: i.vatKobo,
    totalKobo: i.totalKobo,
    paidKobo: paid,
    balanceKobo: i.state === "void" ? 0 : Math.max(0, i.totalKobo - paid),
    notes: i.notes,
    state: i.state,
    status: invoiceStatus({ state: i.state, totalKobo: i.totalKobo, paidKobo: paid, dueDate: i.dueDate }, today),
    sentAt: i.sentAt ? i.sentAt.toISOString() : null,
    sentTo: i.sentTo,
    voidReason: i.voidReason,
  };
};

async function customersOf(businessId: string, ids: unknown[]): Promise<Customers> {
  const docs = await CustomerModel.find(
    { businessId, _id: { $in: [...new Set(ids.map(String))] } },
    { name: 1, email: 1 },
  )
    .setOptions({ withDeleted: true })
    .lean();
  return new Map(docs.map((c) => [String(c._id), { name: c.name, email: c.email }]));
}

/** Each order's farms: those of the batches its lines sell from. */
async function farmsByOrder(businessId: string, orderIds: unknown[]): Promise<Map<string, string[]>> {
  const orders = await SalesOrderModel.find(
    { businessId, _id: { $in: [...new Set(orderIds.map(String))] } },
    { "lines.batchId": 1 },
  )
    .setOptions({ withDeleted: true })
    .lean();
  const batches = await BatchModel.find(
    { businessId, _id: { $in: [...new Set(orders.flatMap((o) => o.lines.map((l) => String(l.batchId))))] } },
    { farmId: 1 },
  )
    .setOptions({ withDeleted: true })
    .lean();
  const farmOf = new Map(batches.map((b) => [String(b._id), String(b.farmId)]));
  return new Map(
    orders.map((o) => [
      String(o._id),
      o.lines.map((l) => farmOf.get(String(l.batchId))).filter((f): f is string => !!f),
    ]),
  );
}

const views = async (businessId: string, docs: Doc[], today = lagosToday()) => {
  const [customers, farms] = await Promise.all([
    customersOf(
      businessId,
      docs.map((d) => d.customerId),
    ),
    farmsByOrder(
      businessId,
      docs.flatMap((d) => d.orderIds),
    ),
  ]);
  return docs.map((d) => view(d, customers, today, farms));
};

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

export { INVOICE_SORTS, type InvoiceSort } from "./rules";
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

/** "200 birds from B-2026-01 · 440 kg at ₦3,200.00 a kg" for each line of an order, and its delivery charge. */
async function linesFor(
  businessId: string,
  orders: {
    _id: unknown;
    number: string;
    lines: {
      batchId: unknown;
      birds: number;
      weightGrams: number;
      priceKobo: number;
      pricing: "perKg" | "perBird";
      weighed?: boolean | null;
    }[];
    eggLines?: { trays: number; priceKobo: number }[];
    chickLines?: { chicks: number; priceKobo: number }[];
    deliveryKobo: number;
    deliveredOn?: string | null;
  }[],
) {
  const batchIds = orders.flatMap((o) => o.lines.map((l) => l.batchId));
  const batches = await BatchModel.find({ businessId, _id: { $in: batchIds } }, { code: 1 })
    .setOptions({ withDeleted: true })
    .lean();
  const code = new Map(batches.map((b) => [String(b._id), b.code]));
  const lines: { orderId: unknown; description: string; amountKobo: number }[] = [];
  for (const o of orders) {
    const on = o.deliveredOn ? ` on ${pdfDay(o.deliveredOn)}` : "";
    for (const l of o.lines)
      lines.push({
        orderId: o._id,
        description: `${l.birds.toLocaleString("en-NG")} birds from ${code.get(String(l.batchId)) ?? "a batch"}${
          !l.weightGrams
            ? ""
            : l.weighed === false
              ? `, about ${kg(l.weightGrams)} (not weighed yet)`
              : `, ${kg(l.weightGrams)}`
        } at ${formatNaira(l.priceKobo)} ${PER_UNIT[l.pricing]} (${o.number}${on})`,
        amountKobo: lineAmount(l),
      });
    for (const e of o.eggLines ?? [])
      lines.push({
        orderId: o._id,
        description: `${e.trays.toLocaleString("en-NG")} tray${e.trays === 1 ? "" : "s"} of eggs at ${formatNaira(e.priceKobo)} a tray (${o.number}${on})`,
        amountKobo: e.trays * e.priceKobo,
      });
    for (const c of o.chickLines ?? [])
      lines.push({
        orderId: o._id,
        description: `${c.chicks.toLocaleString("en-NG")} day-old chick${c.chicks === 1 ? "" : "s"} at ${formatNaira(c.priceKobo)} a chick (${o.number}${on})`,
        amountKobo: c.chicks * c.priceKobo,
      });
    if (o.deliveryKobo > 0)
      lines.push({ orderId: o._id, description: `Delivery (${o.number})`, amountKobo: o.deliveryKobo });
  }
  return lines;
}

/**
 * Bills a customer for delivered orders, in one transaction: the next invoice number from
 * Settings is taken, the orders are marked invoiced, and the invoice is written. Two made at the
 * same moment get the next two numbers; one that fails takes none. VAT follows Settings; the due
 * date follows the contract the orders were priced by, or the customer's terms.
 */
export async function createInvoice(actor: CurrentUser, input: Record<string, unknown>, today = lagosToday()) {
  await connectDb();
  const ids = Array.isArray(input.orderIds) ? [...new Set(input.orderIds.map(String))] : [];
  if (!ids.length || ids.some((id) => !Types.ObjectId.isValid(id)))
    throw new HttpError(400, "invalid_invoice", "Choose the delivered orders to invoice.", "orderIds");
  const issueDate = input.issueDate === undefined || input.issueDate === "" ? today : input.issueDate;
  if (typeof issueDate !== "string" || !isISODate(issueDate) || issueDate > today)
    throw new HttpError(400, "invalid_invoice", "Choose the invoice date: today or before.", "issueDate");
  const discountKobo = input.discountKobo ?? 0;
  if (typeof discountKobo !== "number" || !Number.isInteger(discountKobo) || discountKobo < 0)
    throw new HttpError(400, "invalid_invoice", "Enter the discount, or 0.", "discountKobo");
  const notes = typeof input.notes === "string" ? input.notes.trim().slice(0, 500) : "";

  const orders = await SalesOrderModel.find({ businessId: actor.businessId, _id: { $in: ids } }).lean();
  if (orders.length !== ids.length) throw new HttpError(404, "not_found", "One of those orders isn't here any more.");
  const customerId = String(orders[0].customerId);
  if (orders.some((o) => String(o.customerId) !== customerId))
    throw new HttpError(
      400,
      "invalid_invoice",
      "An invoice is for one customer: choose their orders only.",
      "orderIds",
    );
  const notReady = orders.find((o) => o.status !== "delivered");
  if (notReady)
    throw new HttpError(
      409,
      "not_delivered",
      notReady.status === "invoiced"
        ? `${notReady.number} is on an invoice already.`
        : `${notReady.number} isn't delivered yet: invoice it once the birds have gone.`,
      "orderIds",
    );
  // An order's own invoice (made with it, nothing paid, only it on it) gives way to this one.
  const own = await InvoiceModel.find({
    businessId: actor.businessId,
    _id: { $in: orders.map((o) => o.invoiceId).filter(Boolean) },
  }).lean();
  const replaced = own.filter((i) => i.state === "draft" && i.paidKobo === 0 && i.orderIds.length === 1);
  const taken = orders.find((o) => o.invoiceId && !replaced.some((i) => String(i._id) === String(o.invoiceId)));
  if (taken) throw new HttpError(409, "not_delivered", `${taken.number} is on an invoice already.`, "orderIds");
  const customer = await CustomerModel.findOne(
    { _id: customerId, businessId: actor.businessId },
    { termsDays: 1 },
  ).lean();
  const contractId = orders.find((o) => o.contractId)?.contractId;
  const contract = contractId ? await ContractModel.findById(contractId, { termsDays: 1 }).lean() : null;
  const terms = contract?.termsDays ?? customer?.termsDays ?? (await readSettings(actor.businessId)).paymentTermsDays;
  const settings = await readSettings(actor.businessId);
  const lines = await linesFor(actor.businessId, orders as never);
  const totals = invoiceTotals(lines, discountKobo, settings.vatEnabled ? settings.vatRateBps : null);
  if (discountKobo > totals.subtotalKobo)
    throw new HttpError(400, "invalid_invoice", "The discount is more than the invoice.", "discountKobo");

  // The orders' own drafts give way: the first keeps its number (so none is skipped) and becomes
  // this invoice; the others go.
  const [keep, ...gone] = [...replaced].sort((x, y) => x.number.localeCompare(y.number));
  const fields = {
    customerId,
    orderIds: ids,
    lines,
    issueDate,
    dueDate: addDays(issueDate, terms),
    ...totals,
    vatRateBps: settings.vatEnabled ? settings.vatRateBps : null,
    notes,
  };
  const doc = await withTransaction(async (session) => {
    let invoice;
    if (keep) {
      invoice = (await InvoiceModel.findOneAndUpdate({ _id: keep._id }, { $set: fields }, { session, new: true }))!;
    } else {
      const number = await nextInvoiceNumber(actor.businessId, { now: new Date(`${issueDate}T12:00:00Z`), session });
      [invoice] = await InvoiceModel.create(
        [{ businessId: actor.businessId, createdBy: actor.id, number, ...fields }],
        {
          session,
        },
      );
    }
    if (gone.length)
      await InvoiceModel.updateMany(
        { _id: { $in: gone.map((i) => i._id) } },
        { $set: { deletedAt: new Date() } },
        { session },
      );
    // Guarded, so two invoices can't take the same order at once.
    const moved = await SalesOrderModel.updateMany(
      {
        businessId: actor.businessId,
        _id: { $in: ids },
        status: "delivered",
        invoiceId: { $in: [null, ...replaced.map((i) => i._id)] },
      },
      { $set: { status: "invoiced", invoiceId: invoice._id } },
      { session },
    );
    if (moved.modifiedCount !== ids.length)
      throw new HttpError(409, "not_delivered", "Someone invoiced one of those orders just now.", "orderIds");
    return invoice;
  });
  return (await views(actor.businessId, [doc.toObject() as unknown as Doc], today))[0];
}

async function load(actor: CurrentUser, id: string) {
  await connectDb();
  const doc = Types.ObjectId.isValid(id) ? await InvoiceModel.findOne({ _id: id, businessId: actor.businessId }) : null;
  if (!doc) throw new HttpError(404, "not_found", "That invoice isn't here any more.");
  return doc;
}

const stale = () =>
  new HttpError(409, "stale", "Someone changed this invoice while you were working on it. Open it again.");

/** Changes a draft's discount, due date or notes, from a form no older than the last save. */
export async function updateInvoice(
  actor: CurrentUser,
  id: string,
  input: Record<string, unknown>,
  version: unknown,
  today = lagosToday(),
) {
  const doc = await load(actor, id);
  if (typeof version !== "number" || version !== doc.__v) throw stale();
  if (doc.state !== "draft")
    throw new HttpError(409, "not_draft", `${doc.number} has been sent, so it stays as the customer has it.`);
  const discountKobo = input.discountKobo ?? doc.discountKobo;
  if (
    typeof discountKobo !== "number" ||
    !Number.isInteger(discountKobo) ||
    discountKobo < 0 ||
    discountKobo > doc.subtotalKobo
  )
    throw new HttpError(400, "invalid_invoice", "Enter a discount from 0 to the invoice's amount.", "discountKobo");
  const dueDate = input.dueDate ?? doc.dueDate;
  if (typeof dueDate !== "string" || !isISODate(dueDate) || dueDate < doc.issueDate)
    throw new HttpError(400, "invalid_invoice", "Choose a due date on or after the invoice date.", "dueDate");
  const notes = typeof input.notes === "string" ? input.notes.trim().slice(0, 500) : doc.notes;
  doc.set({ ...invoiceTotals(doc.lines, discountKobo, doc.vatRateBps ?? null), dueDate, notes });
  try {
    await doc.save();
  } catch (error) {
    if ((error as { name?: string }).name === "VersionError") throw stale();
    throw error;
  }
  return (await views(actor.businessId, [doc.toObject() as unknown as Doc], today))[0];
}

/** Emails the invoice as a PDF to the customer (again, if it was sent before). A draft becomes sent. */
export async function sendInvoice(actor: CurrentUser, id: string, origin: string, today = lagosToday()) {
  const doc = await load(actor, id);
  if (doc.state === "void") throw new HttpError(409, "void", `${doc.number} is void, so it isn't sent.`);
  const customer = await CustomerModel.findOne(
    { _id: doc.customerId, businessId: actor.businessId },
    { name: 1, email: 1 },
  ).lean();
  if (!customer?.email)
    throw new HttpError(
      409,
      "no_email",
      `Add ${customer?.name ?? "the customer"}'s email on their page to send them invoices.`,
    );
  const { bytes, filename } = await invoicePdf(actor.businessId, id, today);
  const settings = await readSettings(actor.businessId);
  const v = (await views(actor.businessId, [doc.toObject() as unknown as Doc], today))[0];
  const { payLinkToken } = await import("@/lib/collections/service");
  // Pay now only for a business that takes payments online; otherwise its bank account says how.
  const online = await takesPaymentsOnline(actor.businessId);
  const payLink = online && v.balanceKobo > 0 ? `${origin}/pay/${await payLinkToken(actor.businessId, id)}` : "";
  const brand = await farmBrand(actor.businessId, origin);
  await sendTemplate(
    actor.businessId,
    customer.email,
    invoiceSent({
      customer: customer.name,
      farm: brand.name,
      number: doc.number,
      issueDate: v.issueDate,
      dueDate: doc.dueDate,
      totalKobo: doc.totalKobo,
      balanceKobo: v.balanceKobo,
      lines: [
        ...v.lines.map((l) => ({ description: l.description, amountKobo: l.amountKobo })),
        ...(doc.discountKobo > 0 ? [{ description: "Discount", amountKobo: -doc.discountKobo }] : []),
        ...(doc.vatKobo > 0 ? [{ description: "VAT", amountKobo: doc.vatKobo }] : []),
      ],
      payLink,
      bank:
        settings.bankName && settings.accountNumber
          ? {
              name: settings.bankName,
              account: settings.accountNumber,
              accountName: settings.accountName || brand.name,
            }
          : null,
    }),
    { origin, attachments: [{ filename, content: Buffer.from(bytes).toString("base64") }] },
  );
  doc.set({ state: doc.state === "draft" ? "sent" : doc.state, sentAt: new Date(), sentTo: customer.email });
  await doc.save();
  return (await views(actor.businessId, [doc.toObject() as unknown as Doc], today))[0];
}

/**
 * Voids an invoice made in error: it keeps its number (so none is ever missing) and says why, and
 * its orders can be invoiced again. One with payments on it can't be voided.
 */
export async function voidInvoice(actor: CurrentUser, id: string, reason: unknown, today = lagosToday()) {
  const doc = await load(actor, id);
  if (doc.state === "void") throw new HttpError(409, "void", `${doc.number} is void already.`);
  if (doc.paidKobo > 0)
    throw new HttpError(409, "has_payments", `${doc.number} has payments on it, so it stays. Record a refund instead.`);
  const why = typeof reason === "string" ? reason.trim() : "";
  if (!why) throw new HttpError(400, "invalid_invoice", "Say why it's void, for the record.", "voidReason");
  await withTransaction(async (session) => {
    doc.$session(session);
    doc.set({ state: "void", voidedAt: new Date(), voidReason: why.slice(0, 300) });
    await doc.save();
    // Off the invoice: an order billed after delivery is delivered again; one still to deliver stays so.
    await SalesOrderModel.updateMany(
      { businessId: actor.businessId, invoiceId: doc._id },
      [
        {
          $set: {
            invoiceId: null,
            status: { $cond: [{ $eq: ["$status", "invoiced"] }, "delivered", "$status"] },
          },
        },
      ],
      { session, updatePipeline: true },
    );
  });
  return (await views(actor.businessId, [doc.toObject() as unknown as Doc], today))[0];
}

/** The invoice as a PDF: the farm, who it's for, each line, the totals, and how to pay. */
export async function invoicePdf(businessId: string, id: string, today = lagosToday()) {
  const invoice = await getInvoice(businessId, id, today);
  if (!invoice) throw new HttpError(404, "not_found", "That invoice isn't here any more.");
  const [settings, customer] = await Promise.all([
    readSettings(businessId),
    CustomerModel.findOne({ _id: invoice.customerId, businessId }).setOptions({ withDeleted: true }).lean(),
  ]);
  const name = settings.businessName || "Farm";
  const status = STATUS_PILL[invoice.status];
  const doc = await newDoc({
    title: `Invoice ${invoice.number}`,
    kind: "Invoice",
    reference: invoice.number,
    brand: {
      name,
      address: settings.address,
      phone: settings.phone,
      email: settings.email,
      colours: paletteFor(settings, await entitlementsOf(businessId)),
    },
    ...(status && { status }),
  });

  doc.facts([
    { label: "Issued", value: pdfDay(invoice.issueDate) },
    { label: "Due", value: pdfDay(invoice.dueDate) },
    { label: "Total", value: naira(invoice.totalKobo) },
    {
      label: invoice.state === "void" ? "Void" : "Balance due",
      value: naira(invoice.state === "void" ? 0 : invoice.balanceKobo),
      strong: true,
    },
  ]);
  doc.parties([
    {
      label: "Billed to",
      lines: [
        invoice.customerName,
        customer?.contactName ?? "",
        customer?.address ?? "",
        customer?.phone ?? "",
        customer?.email ?? "",
      ],
    },
    { label: "From", lines: [name, settings.address, settings.phone, settings.email] },
  ]);
  doc.table({
    columns: [{ header: "Description" }, { header: "Amount", width: 104, align: "right" }],
    rows: invoice.lines.map((l) => [l.description, naira(l.amountKobo)]),
    size: 9,
    empty: "No lines on this invoice.",
  });
  doc.totals([
    { label: "Subtotal", value: naira(invoice.subtotalKobo) },
    ...(invoice.discountKobo ? [{ label: "Discount", value: naira(-invoice.discountKobo) }] : []),
    ...(invoice.vatRateBps ? [{ label: `VAT ${invoice.vatRateBps / 100}%`, value: naira(invoice.vatKobo) }] : []),
    { label: "Total", value: naira(invoice.totalKobo), strong: true },
    ...(invoice.paidKobo ? [{ label: "Paid", value: naira(-invoice.paidKobo) }] : []),
  ]);
  if (invoice.state === "void")
    doc.note("This invoice is void", [invoice.voidReason || "Nothing is owed on it."], "danger");
  else {
    doc.due(invoice.balanceKobo > 0 ? "Balance due" : "Paid in full", naira(invoice.balanceKobo), {
      note: invoice.balanceKobo > 0 ? `by ${pdfDay(invoice.dueDate)}` : "Thank you",
    });
    if (invoice.balanceKobo > 0 && settings.bankName && settings.accountNumber)
      doc.note("How to pay", [
        `Transfer to ${settings.accountName || name}, ${settings.bankName} ${settings.accountNumber}.`,
        `Use ${invoice.number} as the reference, so we can match your payment.`,
      ]);
  }
  if (invoice.notes) doc.note("Notes", [invoice.notes]);

  return {
    bytes: await doc.save(`${name} · Invoice ${invoice.number}`),
    filename: `Invoice ${invoice.number}.pdf`.replace(/[^\w .-]/g, ""),
  };
}

/** The pill beside "Invoice": where it stands, at a glance. */
const STATUS_PILL: Partial<Record<InvoiceStatus, { label: string; tone: Tone }>> = {
  draft: { label: "Draft", tone: "neutral" },
  "part-paid": { label: "Part paid", tone: "warning" },
  paid: { label: "Paid", tone: "success" },
  overdue: { label: "Overdue", tone: "danger" },
  void: { label: "Void", tone: "danger" },
};

/** An order's invoice that has money on it: the order stays as it is. */
export async function assertOrderUnpaid(businessId: string, order: { number: string; invoiceId?: unknown }) {
  if (!order.invoiceId) return;
  const invoice = await InvoiceModel.findOne(
    { _id: order.invoiceId, businessId },
    { number: 1, paidKobo: 1, state: 1 },
  ).lean();
  if (invoice && invoice.state !== "void" && invoice.paidKobo > 0)
    throw new HttpError(
      409,
      "paid",
      `${invoice.number} has payments on it, so ${order.number} stays as it is. Record a refund to change it.`,
    );
}

/**
 * Paid in advance, an order can still be delivered: its invoice follows what was delivered (a
 * heavier weighing leaves a balance to pay). Refused only when that bill would come to less than
 * what's already been paid on it: the difference is refunded first.
 */
export async function assertDeliveryCoversPaid(
  businessId: string,
  order: { _id: unknown; number: string; invoiceId?: unknown },
  delivered: Record<string, unknown>,
) {
  if (!order.invoiceId) return;
  const invoice = await InvoiceModel.findOne({ _id: order.invoiceId, businessId }).lean();
  if (!invoice || invoice.state === "void" || !(invoice.paidKobo > 0)) return;
  const orders = await SalesOrderModel.find({ businessId, _id: { $in: invoice.orderIds } }).lean();
  const after = orders.map((o) => (String(o._id) === String(order._id) ? { ...o, ...delivered } : o));
  const lines = await linesFor(businessId, after as never);
  const subtotal = lines.reduce((n, l) => n + l.amountKobo, 0);
  const { totalKobo } = invoiceTotals(lines, Math.min(invoice.discountKobo, subtotal), invoice.vatRateBps ?? null);
  if (totalKobo < invoice.paidKobo)
    throw new HttpError(
      409,
      "paid_more",
      `${order.number} comes to ${formatNaira(totalKobo)} delivered, but ${formatNaira(invoice.paidKobo)} was paid on ${invoice.number}. Record a refund of ${formatNaira(invoice.paidKobo - totalKobo)} first.`,
    );
}

/**
 * An order's invoice, made with the order and kept in step with it: every change to the order
 * (birds, weight, price, delivery, the day) rewrites its lines and totals, until money is paid on
 * it. Issued on the delivery day, due after the contract's or customer's terms. Not sent: that
 * stays a choice. An invoice billing several orders is rewritten from all of them. `delivered`:
 * an order paid in advance has just been delivered, so its paid invoice follows it too (never to
 * less than what's been paid, which `assertDeliveryCoversPaid` checked).
 */
export async function syncOrderInvoice(
  businessId: string,
  by: string | null,
  orderId: unknown,
  { delivered = false }: { delivered?: boolean } = {},
) {
  await connectDb();
  const order = await SalesOrderModel.findOne({ _id: orderId, businessId }).lean();
  if (!order || order.status === "cancelled") return null;
  const issueDate = order.deliveredOn ?? order.deliveryDate;
  const customer = await CustomerModel.findOne({ _id: order.customerId, businessId }, { termsDays: 1 })
    .setOptions({ withDeleted: true })
    .lean();
  const contract = order.contractId ? await ContractModel.findById(order.contractId, { termsDays: 1 }).lean() : null;
  const settings = await readSettings(businessId);
  const terms = contract?.termsDays ?? customer?.termsDays ?? settings.paymentTermsDays;
  const existing = order.invoiceId ? await InvoiceModel.findOne({ _id: order.invoiceId, businessId }) : null;
  if (existing && existing.state !== "void") {
    const paid = existing.paidKobo > 0;
    if (paid && !delivered) return existing;
    const orders = await SalesOrderModel.find({ businessId, _id: { $in: existing.orderIds } }).lean();
    const lines = await linesFor(businessId, orders as never);
    const totals = invoiceTotals(
      lines,
      Math.min(
        existing.discountKobo,
        lines.reduce((n, l) => n + l.amountKobo, 0),
      ),
      existing.vatRateBps ?? null,
    );
    if (paid && totals.totalKobo < existing.paidKobo) return existing;
    // Paid in advance, it keeps the days it was billed on; otherwise it's billed from delivery.
    existing.set(paid ? { lines, ...totals } : { lines, ...totals, issueDate, dueDate: addDays(issueDate, terms) });
    await existing.save();
    return existing;
  }
  const lines = await linesFor(businessId, [order] as never);
  const vat = settings.vatEnabled ? settings.vatRateBps : null;
  return withTransaction(async (session) => {
    const number = await nextInvoiceNumber(businessId, { now: new Date(`${issueDate}T12:00:00Z`), session });
    const [invoice] = await InvoiceModel.create(
      [
        {
          businessId,
          createdBy: by,
          number,
          customerId: order.customerId,
          orderIds: [order._id],
          lines,
          issueDate,
          dueDate: addDays(issueDate, terms),
          ...invoiceTotals(lines, 0, vat),
          vatRateBps: vat,
        },
      ],
      { session },
    );
    await SalesOrderModel.updateOne({ _id: order._id }, { $set: { invoiceId: invoice._id } }, { session });
    return invoice;
  });
}

/**
 * An order is deleted or called off: its invoice goes with it. One never sent is removed; one the
 * customer already has is voided (so its number still adds up), saying why. Transfer accounts
 * waiting on it stop.
 */
export async function dropOrderInvoice(
  businessId: string,
  order: { _id: unknown; number: string; invoiceId?: unknown },
  why: string,
) {
  if (!order.invoiceId) return;
  const invoice = await InvoiceModel.findOne({ _id: order.invoiceId, businessId });
  if (!invoice || invoice.state === "void") return;
  const others = invoice.orderIds.filter((id) => String(id) !== String(order._id));
  if (others.length) {
    // Billed with other orders: they stay on it, this one comes off.
    invoice.set({ orderIds: others });
    await invoice.save();
    await syncOrderInvoice(businessId, null, others[0]);
    return;
  }
  if (invoice.state === "draft") await invoice.softDelete();
  else {
    invoice.set({ state: "void", voidedAt: new Date(), voidReason: why.slice(0, 300) });
    await invoice.save();
  }
  const { CollectionModel } = await import("@/models/collection");
  await CollectionModel.updateMany(
    { businessId, invoiceId: invoice._id, status: "waiting" },
    { $set: { status: "expired" } },
  );
}
