import "server-only";

import { Types } from "mongoose";

import {
  type ChickLine,
  type EggLine,
  lineAmount,
  type OrderInput,
  type OrderLine,
  ORDER_STATUSES,
  type OrderSort,
  type OrderStatus,
  orderTotal,
  orderChicks,
  orderTrays,
  validateOrder,
} from "./rules";
import type { CurrentUser } from "@/lib/auth/current-user";
import { HttpError } from "@/lib/auth/guard";
import { listBatches } from "@/lib/batches/service";
import { chicksInStock, eggTraysInStock, syncOrderChicks, syncOrderEggs } from "@/lib/inventory/movements";
import { contractFor } from "@/lib/contracts/service";
import type { Pricing } from "@/lib/contracts/rules";
import { isISODate, today as lagosToday } from "@/lib/dates";
import { connectDb } from "@/lib/db";
import { formatNaira } from "@/lib/money";
import { type PageAsk, type Paged, pagedOf, skipOf, type SortAsk } from "@/lib/paging";
import { readSettings } from "@/lib/settings/service";
import {
  assertDeliveryCoversPaid,
  assertOrderUnpaid,
  dropOrderInvoice,
  syncOrderInvoice,
} from "@/lib/invoices/service";
import { farmPrices } from "@/lib/shop/service";
import { BatchModel } from "@/models/batch";
import { ContractModel } from "@/models/contract";
import { nextSequence } from "@/models/counter";
import { CustomerModel } from "@/models/customer";
import { InvoiceModel } from "@/models/invoice";
import { SalesOrderModel } from "@/models/sales-order";

export type OrderView = OrderInput & {
  id: string;
  version: number;
  number: string;
  customerName: string;
  contract: { id: string; number: string } | null;
  status: OrderStatus;
  totalKobo: number;
  deliveredOn: string | null;
  invoiceId: string | null;
  /** Money is paid on its invoice, or its invoice bills other orders too: it can't be changed here. */
  locked: boolean;
  /** Each line's batch code, for showing. */
  batchCodes: Record<string, string>;
  /** The farms its birds come from (its batch lines' farms), oldest farm first; none when it sells no batch. */
  farmIds: string[];
  /** Booked by the farm, or by the customer on the order page (with how to reach them). */
  source: "farm" | "online";
  contact: { name: string; phone: string; email: string; business: string; delivery: boolean; address: string } | null;
};

/** As stored: every field has a default, so nothing is missing. */
type Doc = {
  _id: unknown;
  __v: number;
  number: string;
  customerId: unknown;
  contractId?: unknown;
  deliveryDate: string;
  lines: (Omit<OrderLine, "batchId"> & { batchId: unknown })[];
  eggLines?: EggLine[];
  chickLines?: ChickLine[];
  deliveryKobo: number;
  totalKobo: number;
  notes: string;
  status: OrderStatus;
  deliveredOn?: string | null;
  invoiceId?: unknown;
  source: "farm" | "online";
  contact: OrderView["contact"];
};

type Names = {
  customers: Map<string, string>;
  batches: Map<string, string>;
  /** Each batch's farm. */
  batchFarms: Map<string, string>;
  contracts: Map<string, string>;
  /** Invoices with money paid on them, or billing more than one order. */
  locked: Set<string>;
};

const view = (o: Doc, names: Names): OrderView => ({
  id: String(o._id),
  version: o.__v,
  number: o.number,
  customerId: String(o.customerId),
  customerName: names.customers.get(String(o.customerId)) ?? "A removed customer",
  contract: o.contractId ? { id: String(o.contractId), number: names.contracts.get(String(o.contractId)) ?? "" } : null,
  deliveryDate: o.deliveryDate,
  lines: o.lines.map((l) => ({
    batchId: String(l.batchId),
    birds: l.birds,
    weightGrams: l.weightGrams,
    weighed: l.weighed !== false,
    priceKobo: l.priceKobo,
    pricing: l.pricing,
  })),
  eggLines: (o.eggLines ?? []).map((l) => ({ trays: l.trays, priceKobo: l.priceKobo })),
  chickLines: (o.chickLines ?? []).map((l) => ({ chicks: l.chicks, priceKobo: l.priceKobo })),
  deliveryKobo: o.deliveryKobo,
  totalKobo: o.totalKobo,
  notes: o.notes,
  status: o.status,
  deliveredOn: o.deliveredOn ?? null,
  invoiceId: o.invoiceId ? String(o.invoiceId) : null,
  locked: o.status === "invoiced" || (!!o.invoiceId && names.locked.has(String(o.invoiceId))),
  batchCodes: Object.fromEntries(o.lines.map((l) => [String(l.batchId), names.batches.get(String(l.batchId)) ?? "?"])),
  farmIds: [
    ...new Set(o.lines.map((l) => names.batchFarms.get(String(l.batchId))).filter((f): f is string => !!f)),
  ].sort(),
  source: o.source,
  contact: o.contact,
});

async function namesFor(businessId: string, docs: Doc[]): Promise<Names> {
  const ids = (key: (d: Doc) => unknown[]) => [...new Set(docs.flatMap(key).filter(Boolean).map(String))];
  const [customers, batches, contracts, invoices] = await Promise.all([
    CustomerModel.find({ businessId, _id: { $in: ids((d) => [d.customerId]) } }, { name: 1 })
      .setOptions({ withDeleted: true })
      .lean(),
    BatchModel.find({ businessId, _id: { $in: ids((d) => d.lines.map((l) => l.batchId)) } }, { code: 1, farmId: 1 })
      .setOptions({ withDeleted: true })
      .lean(),
    ContractModel.find({ businessId, _id: { $in: ids((d) => [d.contractId]) } }, { number: 1 })
      .setOptions({ withDeleted: true })
      .lean(),
    InvoiceModel.find(
      { businessId, _id: { $in: ids((d) => [d.invoiceId]) }, state: { $ne: "void" } },
      { paidKobo: 1, orderIds: 1 },
    ).lean(),
  ]);
  return {
    customers: new Map(customers.map((c) => [String(c._id), c.name])),
    batches: new Map(batches.map((b) => [String(b._id), b.code])),
    batchFarms: new Map(batches.filter((b) => b.farmId).map((b) => [String(b._id), String(b.farmId)])),
    contracts: new Map(contracts.map((c) => [String(c._id), c.number])),
    locked: new Set(invoices.filter((i) => i.paidKobo > 0 || i.orderIds.length > 1).map((i) => String(i._id))),
  };
}

const views = async (businessId: string, docs: Doc[]) => {
  const names = await namesFor(businessId, docs);
  return docs.map((d) => view(d, names));
};

/** Orders, soonest delivery first for those still to deliver, then newest; filtered by customer or batch. */
export async function listOrders(
  businessId: string,
  { customerId, batchId }: { customerId?: string; batchId?: string } = {},
): Promise<OrderView[]> {
  await connectDb();
  if ((customerId && !Types.ObjectId.isValid(customerId)) || (batchId && !Types.ObjectId.isValid(batchId))) return [];
  const docs = (await SalesOrderModel.find({
    businessId,
    ...(customerId && { customerId }),
    ...(batchId && { "lines.batchId": batchId }),
  })
    .sort({ deliveryDate: -1, number: -1 })
    .lean()) as unknown as Doc[];
  const pending = docs
    .filter((d) => d.status === "pending")
    .sort((a, b) => a.deliveryDate.localeCompare(b.deliveryDate));
  return views(businessId, [...pending, ...docs.filter((d) => d.status !== "pending")]);
}

/** One order, for opening it from the address (`?open=`) whatever page it's on. */
export async function getOrder(businessId: string, id: string): Promise<OrderView | null> {
  await connectDb();
  if (!Types.ObjectId.isValid(id)) return null;
  const doc = (await SalesOrderModel.findOne({ _id: id, businessId }).lean()) as unknown as Doc | null;
  return doc ? (await views(businessId, [doc]))[0] : null;
}

/** How an order came in: booked by the farm, on the order page, or for a walk-in customer. */
export const ORDER_CHANNELS = ["farm", "online", "walkIn"] as const;
export type OrderChannel = (typeof ORDER_CHANNELS)[number];

export type OrderFilters = {
  customerId?: string;
  batchId?: string;
  status?: OrderStatus;
  channel?: OrderChannel;
  /** Orders selling one farm's birds. */
  farmId?: string;
  /** Delivered or booked in these days (the day the birds went); every order still to deliver too. */
  period?: { from: string; to: string };
  /** Delivered and on no invoice with money paid or other orders on it: what a new invoice can bill. */
  billable?: boolean;
  /** The customer's name or the order's number. */
  q?: string;
};

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** The day the birds went in a period: when it was delivered, or the day it was for. */
const wentIn = (from: string, to: string) => ({
  $or: [{ deliveredOn: { $gte: from, $lte: to } }, { deliveredOn: null, deliveryDate: { $gte: from, $lte: to } }],
});

/**
 * What orders must match besides their business (`{ businessId, $and }`), or null when nothing can
 * (an id that can't be one).
 */
async function orderFilter(businessId: string, f: OrderFilters): Promise<Record<string, unknown>[] | null> {
  const bad = (id?: string) => !!id && !Types.ObjectId.isValid(id);
  if (bad(f.customerId) || bad(f.batchId) || bad(f.farmId)) return null;
  const and: Record<string, unknown>[] = [];
  // Ids as ObjectIds: the filter is used by an aggregation too, which doesn't cast.
  if (f.customerId) and.push({ customerId: new Types.ObjectId(f.customerId) });
  if (f.batchId) and.push({ "lines.batchId": new Types.ObjectId(f.batchId) });
  if (f.status) and.push({ status: f.status });
  if (f.farmId) {
    const batches = await BatchModel.find({ businessId, farmId: f.farmId }, { _id: 1 })
      .setOptions({ withDeleted: true })
      .lean();
    and.push({ "lines.batchId": { $in: batches.map((b) => b._id) } });
  }
  if (f.channel === "online") and.push({ source: "online" });
  else if (f.channel) {
    const walkIns = await CustomerModel.find({ businessId, walkIn: true }, { _id: 1 })
      .setOptions({ withDeleted: true })
      .lean();
    const ids = walkIns.map((c) => c._id);
    and.push({ source: { $ne: "online" }, customerId: f.channel === "walkIn" ? { $in: ids } : { $nin: ids } });
  }
  if (f.billable) {
    // Delivered, and not on an invoice that's paid into or bills other orders too (that locks it).
    const locked = await InvoiceModel.find(
      {
        businessId,
        ...(f.customerId && { customerId: f.customerId }),
        state: { $ne: "void" },
        $or: [{ paidKobo: { $gt: 0 } }, { "orderIds.1": { $exists: true } }],
      },
      { _id: 1 },
    ).lean();
    and.push({ status: "delivered", invoiceId: { $nin: locked.map((i) => i._id) } });
  }
  const q = f.q?.trim();
  if (q) {
    const like = new RegExp(escape(q), "i");
    const named = await CustomerModel.find({ businessId, name: like }, { _id: 1 })
      .setOptions({ withDeleted: true })
      .lean();
    and.push({ $or: [{ number: like }, { customerId: { $in: named.map((c) => c._id) } }] });
  }
  return and;
}

/** The orders a list's filters match (and its period's rule: every one still to deliver), for an aggregation. */
function orderMatch(businessId: string, and: Record<string, unknown>[], period?: { from: string; to: string }) {
  const within = period
    ? [{ $or: [{ status: "pending" }, { status: { $ne: "pending" }, ...wentIn(period.from, period.to) }] }]
    : [];
  return {
    businessId: new Types.ObjectId(businessId),
    ...(and.length + within.length && { $and: [...and, ...within] }),
  };
}

export type OrderSums = { birds: number; totalKobo: number };

/** The birds and money of every order the filters match (not one page): the Sales table's totals row. */
export async function orderSums(businessId: string, f: OrderFilters): Promise<OrderSums> {
  await connectDb();
  const and = await orderFilter(businessId, f);
  if (!and) return { birds: 0, totalKobo: 0 };
  const [sums] = await SalesOrderModel.aggregate<OrderSums>([
    { $match: orderMatch(businessId, and, f.period) },
    {
      $group: {
        _id: null,
        birds: { $sum: { $sum: "$lines.birds" } },
        totalKobo: { $sum: "$totalKobo" },
      },
    },
  ]);
  return { birds: sums?.birds ?? 0, totalKobo: sums?.totalKobo ?? 0 };
}

/** Every order matching, in the order asked for, `_id` breaking ties so pages never repeat or skip. */
async function sortedOrders(match: Record<string, unknown>, sort: SortAsk<OrderSort>, ask: PageAsk) {
  // Stored fields sort straight after the match (an index can serve them); the day and the
  // status's place are worked out first.
  const stored = { number: "number", total: "totalKobo" } as Record<OrderSort, string | undefined>;
  const worked = {
    date: { $ifNull: ["$deliveredOn", "$deliveryDate"] },
    status: { $indexOfArray: [ORDER_STATUSES, "$status"] },
  } as Record<OrderSort, unknown>;
  const field = stored[sort.sort] ?? "_key";
  const [found] = await SalesOrderModel.aggregate<{ rows: Doc[]; total: { n: number }[] }>([
    { $match: match },
    ...(field === "_key" ? [{ $addFields: { _key: worked[sort.sort] } }] : []),
    { $sort: { [field]: sort.dir, _id: sort.dir } },
    {
      $facet: {
        rows: [{ $skip: skipOf(ask) }, { $limit: ask.size }, { $unset: "_key" }],
        total: [{ $count: "n" }],
      },
    },
  ]);
  return { docs: found.rows, total: found.total[0]?.n ?? 0 };
}

/**
 * A page of orders in `listOrders`'s order: those still to deliver first (soonest first), then the
 * rest newest first. Read from the database a page at a time: the ones to deliver, then the rest
 * from where they end. A period keeps every order still to deliver, whatever its day. With a
 * `sort` (one of `ORDER_SORTS`), every order matching is in that order instead.
 */
export async function pageOrders(
  businessId: string,
  f: OrderFilters,
  ask: PageAsk,
  sort?: SortAsk<OrderSort>,
): Promise<Paged<OrderView>> {
  await connectDb();
  const and = await orderFilter(businessId, f);
  if (!and) return pagedOf([], 0, ask);
  if (sort) {
    const { docs, total } = await sortedOrders(orderMatch(businessId, and, f.period), sort, ask);
    return pagedOf(await views(businessId, docs), total, ask);
  }
  const pendingQ = { businessId, $and: [...and, { status: "pending" }] };
  const restQ = {
    businessId,
    $and: [...and, { status: { $ne: "pending" } }, ...(f.period ? [wentIn(f.period.from, f.period.to)] : [])],
  };
  const [pending, rest] = await Promise.all([
    SalesOrderModel.countDocuments(pendingQ),
    SalesOrderModel.countDocuments(restQ),
  ]);
  const skip = skipOf(ask);
  const first =
    skip < pending
      ? ((await SalesOrderModel.find(pendingQ)
          .sort({ deliveryDate: 1, number: 1 })
          .skip(skip)
          .limit(ask.size)
          .lean()) as unknown as Doc[])
      : [];
  const left = ask.size - first.length;
  const then =
    left > 0 && rest > 0
      ? ((await SalesOrderModel.find(restQ)
          .sort({ deliveryDate: -1, number: -1 })
          .skip(Math.max(0, skip - pending))
          .limit(left)
          .lean()) as unknown as Doc[])
      : [];
  return pagedOf(await views(businessId, [...first, ...then]), pending + rest, ask);
}

/**
 * What the Sales page's figures are worked out from: orders delivered (or invoiced) from the
 * period before to the period's end, and every one still to deliver; never every order there is.
 */
export async function ordersForInsights(businessId: string, { from, to }: { from: string; to: string }) {
  await connectDb();
  const docs = await SalesOrderModel.find(
    {
      businessId,
      $or: [{ status: "pending" }, { status: { $in: ["delivered", "invoiced"] }, ...wentIn(from, to) }],
    },
    { customerId: 1, status: 1, deliveryDate: 1, deliveredOn: 1, totalKobo: 1, deliveryKobo: 1, source: 1, lines: 1 },
  ).lean();
  return docs.map((d) => ({
    customerId: String(d.customerId),
    status: d.status,
    deliveryDate: d.deliveryDate,
    deliveredOn: d.deliveredOn ?? null,
    totalKobo: d.totalKobo,
    deliveryKobo: d.deliveryKobo,
    source: d.source,
    lines: d.lines.map((l) => ({
      birds: l.birds,
      weightGrams: l.weightGrams,
      priceKobo: l.priceKobo,
      pricing: l.pricing,
    })),
  }));
}

export type Price = {
  pricing: Pricing;
  /** Null when there's no contract and no default price per kg in Settings. */
  priceKobo: number | null;
  contract: { id: string; number: string } | null;
};

/** What a customer pays on a day: their running contract's price, or the farm's usual price. */
export async function priceFor(businessId: string, customerId: string, day: string): Promise<Price> {
  const contract = await contractFor(businessId, customerId, day);
  if (contract)
    return {
      pricing: contract.pricing,
      priceKobo: contract.priceKobo,
      contract: { id: contract.id, number: contract.number },
    };
  // The farm's usual price, the first on its list (or its price per kg, from Settings).
  const [usual] = await farmPrices(businessId);
  if (usual) return { pricing: usual.pricing, priceKobo: usual.priceKobo, contract: null };
  return {
    pricing: "perKg",
    priceKobo: (await readSettings(businessId)).defaultPricePerKgKobo ?? null,
    contract: null,
  };
}

/**
 * What a customer owes or has coming: orders not yet on an invoice (to deliver or delivered),
 * and what's left to pay on their invoices (drafts too: the birds have gone).
 */
export async function outstanding(businessId: string, customerId: string, exceptOrderId?: unknown) {
  await connectDb();
  const match = { businessId: new Types.ObjectId(businessId), customerId: new Types.ObjectId(customerId) };
  const [[orders], [invoices]] = await Promise.all([
    SalesOrderModel.aggregate<{ kobo: number }>([
      {
        $match: {
          ...match,
          status: { $in: ["pending", "delivered"] },
          // An order with its invoice is counted once, in what's left on the invoice.
          invoiceId: null,
          ...(exceptOrderId ? { _id: { $ne: exceptOrderId } } : {}),
        },
      },
      { $group: { _id: null, kobo: { $sum: "$totalKobo" } } },
    ]),
    InvoiceModel.aggregate<{ kobo: number }>([
      {
        $match: {
          ...match,
          state: { $ne: "void" },
          // The order being changed is counted at its new total: its own invoice is left out.
          ...(exceptOrderId ? { orderIds: { $ne: [exceptOrderId] } } : {}),
        },
      },
      { $group: { _id: null, kobo: { $sum: { $max: [0, { $subtract: ["$totalKobo", "$paidKobo"] }] } } } },
    ]),
  ]);
  return (orders?.kobo ?? 0) + (invoices?.kobo ?? 0);
}

export type Quote = Price & { owedKobo: number; limitKobo: number | null; termsDays: number };

/** For the order form: the customer's price on the day, and how much they already owe against their limit. */
export async function quote(businessId: string, customerId: string, day: string): Promise<Quote> {
  await connectDb();
  const customer = Types.ObjectId.isValid(customerId)
    ? await CustomerModel.findOne({ _id: customerId, businessId }, { creditLimitKobo: 1, termsDays: 1 }).lean()
    : null;
  if (!customer) throw new HttpError(404, "not_found", "That customer isn't on the list any more.");
  if (!isISODate(day)) throw new HttpError(400, "invalid_order", "Choose the delivery day.", "deliveryDate");
  const [price, owedKobo] = await Promise.all([
    priceFor(businessId, customerId, day),
    outstanding(businessId, customerId),
  ]);
  return { ...price, owedKobo, limitKobo: customer.creditLimitKobo ?? null, termsDays: customer.termsDays };
}

const credit = (name: string, owed: number, adding: number, limit: number) =>
  new HttpError(
    409,
    "over_credit",
    `${name} would owe ${formatNaira(owed + adding)}, over their limit of ${formatNaira(limit)}. Save anyway only if you've agreed it.`,
    undefined,
    { owedKobo: owed, addingKobo: adding, limitKobo: limit },
  );

/**
 * Cleans an order and prices it: on a contract's days every line takes the contract's price (it
 * can't be typed over); otherwise each line keeps the price given.
 */
async function prepare(actor: Pick<CurrentUser, "businessId" | "farmId">, input: Record<string, unknown>) {
  const { businessId } = actor;
  const lines = Array.isArray(input.lines) ? (input.lines as Record<string, unknown>[]) : input.lines;
  const values = {
    customerId: input.customerId,
    deliveryDate: input.deliveryDate,
    deliveryKobo: input.deliveryKobo ?? 0,
    notes: typeof input.notes === "string" ? input.notes.trim() : (input.notes ?? ""),
    lines: Array.isArray(lines)
      ? lines.map((l) => ({
          batchId: l?.batchId,
          birds: l?.birds,
          weightGrams: l?.weightGrams ?? 0,
          priceKobo: l?.priceKobo,
          pricing: l?.pricing ?? "perKg",
          // An estimate passed back (not weighed) is worked out again, never taken as a weighing.
          ...(l?.weighed === false && { weighed: false }),
        }))
      : lines,
    eggLines: Array.isArray(input.eggLines)
      ? (input.eggLines as Record<string, unknown>[]).map((l) => ({ trays: l?.trays, priceKobo: l?.priceKobo }))
      : (input.eggLines ?? []),
    chickLines: Array.isArray(input.chickLines)
      ? (input.chickLines as Record<string, unknown>[]).map((l) => ({ chicks: l?.chicks, priceKobo: l?.priceKobo }))
      : (input.chickLines ?? []),
  };
  // A contract decides the price before the price itself is checked.
  const customerOk = typeof values.customerId === "string" && Types.ObjectId.isValid(values.customerId);
  const dayOk = typeof values.deliveryDate === "string" && isISODate(values.deliveryDate);
  const price =
    customerOk && dayOk ? await priceFor(businessId, values.customerId as string, values.deliveryDate as string) : null;
  if (price?.contract && Array.isArray(values.lines))
    values.lines = values.lines.map((l) => ({ ...l, pricing: price.pricing, priceKobo: price.priceKobo }));
  const errors = validateOrder(values);
  const [field] = Object.keys(errors);
  if (field) throw new HttpError(400, "invalid_order", errors[field as keyof typeof errors]!, field);
  const v = values as OrderInput;
  await estimateWeights(actor.farmId, v.lines);
  const customer = await CustomerModel.findOne(
    { _id: v.customerId, businessId },
    { name: 1, status: 1, creditLimitKobo: 1 },
  ).lean();
  if (!customer || customer.status !== "active")
    throw new HttpError(400, "invalid_order", "Choose a customer on the list.", "customerId");
  const batchIds = [...new Set(v.lines.map((l) => l.batchId))];
  const batches = await BatchModel.find({ businessId, _id: { $in: batchIds } }, { code: 1, status: 1 }).lean();
  v.lines.forEach((l, i) => {
    const b = batches.find((x) => String(x._id) === l.batchId);
    if (!b) throw new HttpError(400, "invalid_order", "Choose a batch on the farm.", `lines.${i}.batchId`);
    if (b.status === "closed")
      throw new HttpError(409, "closed", `${b.code} is closed: its birds are all accounted for.`, `lines.${i}.batchId`);
  });
  return { values: v, contractId: price?.contract?.id ?? null, customer };
}

/**
 * Weighing is never required: a per-kg line with no weight is priced on its batch's weight (the
 * last weighing, or the weight it's grown to) times the birds, marked as not weighed. A weight
 * given is a weighing.
 */
async function estimateWeights(farmId: string, lines: OrderLine[]) {
  const unweighed = lines.filter((l) => !(l.weightGrams > 0) || l.weighed === false);
  for (const l of lines) l.weighed = !unweighed.includes(l);
  if (!unweighed.some((l) => l.pricing === "perKg")) return;
  const batches = new Map((await listBatches(farmId, lagosToday())).map((b) => [b.id, b]));
  for (const l of unweighed)
    if (l.pricing === "perKg") {
      const b = batches.get(l.batchId);
      const each = b ? (b.totals.lastWeight?.grams ?? b.targetWeightGrams) : 0;
      l.weightGrams = Math.round(each * l.birds);
    }
}

function checkCredit(
  customer: { name: string; creditLimitKobo?: number | null },
  owed: number,
  total: number,
  confirm: unknown,
) {
  const limit = customer.creditLimitKobo;
  if (confirm !== true && limit !== null && limit !== undefined && owed + total > limit)
    throw credit(customer.name, owed, total, limit);
}

/**
 * Books an order, and its invoice with it (a draft, not sent): one step, nothing to redo later.
 * Over the customer's limit it's refused with the figures, unless `confirm` says it was agreed.
 */
export async function createOrder(actor: CurrentUser, input: Record<string, unknown>) {
  await connectDb();
  // Sent again (a phone back online): the order it booked the first time.
  const rid = requestIdOf(input.requestId);
  const earlier = rid
    ? await SalesOrderModel.findOne({ businessId: actor.businessId, clientRequestId: rid }).lean()
    : null;
  if (earlier) return fresh(actor.businessId, earlier._id);
  const { values, contractId, customer } = await prepare(actor, input);
  const total = orderTotal(values);
  checkCredit(customer, await outstanding(actor.businessId, values.customerId), total, input.confirm);
  const year = values.deliveryDate.slice(0, 4);
  const seq = await nextSequence(actor.businessId, `order:${year}`);
  let doc;
  try {
    doc = await SalesOrderModel.create({
      ...values,
      contractId,
      totalKobo: total,
      number: `SO-${year}-${String(seq).padStart(4, "0")}`,
      businessId: actor.businessId,
      createdBy: actor.id,
      clientRequestId: rid,
    });
  } catch (error) {
    // The same request, twice at once: the other one booked it.
    const won = rid && (error as { code?: number }).code === 11000;
    const other = won
      ? await SalesOrderModel.findOne({ businessId: actor.businessId, clientRequestId: rid }).lean()
      : null;
    if (other) return fresh(actor.businessId, other._id);
    throw error;
  }
  await syncOrderInvoice(actor.businessId, actor.id, doc._id);
  return fresh(actor.businessId, doc._id);
}

/** A client's id for one request ("8 to 64 letters, digits, - or _"), or null. */
export const requestIdOf = (v: unknown) => (typeof v === "string" && /^[\w-]{8,64}$/.test(v) ? v : null);

/** The order as it is now (its invoice may have just been made). */
async function fresh(businessId: string, id: unknown) {
  const doc = (await SalesOrderModel.findById(id).lean())!;
  return (await views(businessId, [doc as unknown as Doc]))[0];
}

async function load(actor: CurrentUser, id: string) {
  await connectDb();
  const doc = Types.ObjectId.isValid(id)
    ? await SalesOrderModel.findOne({ _id: id, businessId: actor.businessId })
    : null;
  if (!doc) throw new HttpError(404, "not_found", "That order isn't here any more.");
  return doc;
}

const stale = () =>
  new HttpError(409, "stale", "Someone changed this order while you were working on it. Open it again.");

async function saveDoc(doc: InstanceType<typeof SalesOrderModel>) {
  try {
    await doc.save();
  } catch (error) {
    if ((error as { name?: string }).name === "VersionError") throw stale();
    throw error;
  }
}

/**
 * Changes an order, delivered or not, until money is paid on its invoice (the invoice follows):
 * the birds, their weight once weighed, the price, the day. A delivered order can't take more
 * birds than its batches have, counting its own.
 */
export async function updateOrder(actor: CurrentUser, id: string, input: Record<string, unknown>, version: unknown) {
  const doc = await load(actor, id);
  if (typeof version !== "number" || version !== doc.__v) throw stale();
  if (doc.status === "cancelled" || doc.status === "invoiced")
    throw new HttpError(
      409,
      "not_pending",
      doc.status === "cancelled"
        ? `${doc.number} was cancelled, so it stays as it was.`
        : `${doc.number} is on an invoice with other orders: change it there.`,
    );
  await assertOrderUnpaid(actor.businessId, doc);
  const delivered = doc.status === "delivered";
  const { values, contractId, customer } = await prepare(actor, {
    ...input,
    customerId: String(doc.customerId),
    ...(delivered && { deliveryDate: doc.deliveredOn ?? doc.deliveryDate }),
  });
  if (delivered) {
    await assertBirds(actor.farmId, values.lines, doc.lines, values.deliveryDate);
    await assertEggs(actor.farmId, values, doc._id);
    await assertChicks(actor.farmId, values, doc._id);
  }
  const total = orderTotal(values);
  checkCredit(customer, await outstanding(actor.businessId, values.customerId, doc._id), total, input.confirm);
  doc.set({ ...values, contractId, totalKobo: total });
  await saveDoc(doc);
  if (delivered) {
    await syncOrderEggs(actor, { ...doc.toObject(), trays: orderTrays(values) });
    await syncOrderChicks(actor, { ...doc.toObject(), chicks: orderChicks(values) });
  }
  await syncOrderInvoice(actor.businessId, actor.id, doc._id);
  return fresh(actor.businessId, doc._id);
}

/** The eggs to deliver are in stock (those this order already took count as there). */
async function assertEggs(farmId: string, values: { eggLines: EggLine[] }, orderId: unknown) {
  const trays = orderTrays(values);
  if (!trays) return;
  const have = await eggTraysInStock(farmId, orderId);
  if (trays > have)
    throw new HttpError(
      409,
      "not_enough_eggs",
      `Only ${Math.max(0, Math.floor(have)).toLocaleString("en-NG")} trays of eggs are in stock; this order takes ${trays.toLocaleString("en-NG")}.`,
      "eggLines",
    );
}

/** The day-old chicks to deliver are in stock (those this order already took count as there). */
async function assertChicks(farmId: string, values: { chickLines?: ChickLine[] }, orderId: unknown) {
  const chicks = orderChicks(values);
  if (!chicks) return;
  const have = await chicksInStock(farmId, orderId);
  if (chicks > have)
    throw new HttpError(
      409,
      "not_enough_chicks",
      `Only ${Math.max(0, have).toLocaleString("en-NG")} day-old chicks are in stock; this order takes ${chicks.toLocaleString("en-NG")}.`,
      "chickLines",
    );
}

/** No batch gives more birds than it has; `own` (the order's birds already out) count as there. */
async function assertBirds(farmId: string, lines: OrderLine[], own: { batchId: unknown; birds: number }[], on: string) {
  const batches = new Map((await listBatches(farmId, lagosToday())).map((b) => [b.id, b]));
  const back = new Map<string, number>();
  for (const l of own) back.set(String(l.batchId), (back.get(String(l.batchId)) ?? 0) + l.birds);
  const wanted = new Map<string, number>();
  for (const l of lines) wanted.set(l.batchId, (wanted.get(l.batchId) ?? 0) + l.birds);
  for (const [batchId, birds] of wanted) {
    const b = batches.get(batchId)!;
    if (b.placedOn > on)
      throw new HttpError(409, "not_placed", `${b.code}'s chicks weren't placed by then.`, "deliveredOn");
    const has = b.liveBirds + (back.get(batchId) ?? 0);
    if (birds > has)
      throw new HttpError(
        409,
        "not_enough_birds",
        `${b.code} has ${has.toLocaleString("en-NG")} birds left, not ${birds.toLocaleString("en-NG")}.`,
        `lines.${lines.findIndex((l) => l.batchId === batchId)}.birds`,
      );
  }
  return wanted;
}

/**
 * The birds are handed over: with the birds and weight as delivered (a per-kg line must be
 * weighed), priced by the contract running on the day they went. The birds leave their batches'
 * live count, so no batch can deliver more than it has; a growing batch moves to selling.
 */
export async function deliverOrder(
  actor: CurrentUser,
  id: string,
  input: Record<string, unknown>,
  version: unknown,
  today = lagosToday(),
) {
  const doc = await load(actor, id);
  if (typeof version !== "number" || version !== doc.__v) throw stale();
  if (doc.status !== "pending")
    throw new HttpError(409, "not_pending", `${doc.number} is ${doc.status}, not waiting to be delivered.`);
  const on = input.deliveredOn === undefined || input.deliveredOn === "" ? today : input.deliveredOn;
  if (typeof on !== "string" || !isISODate(on) || on > today)
    throw new HttpError(400, "invalid_order", "Choose the day it was delivered: today or before.", "deliveredOn");
  const { values, contractId, customer } = await prepare(actor, {
    customerId: String(doc.customerId),
    deliveryDate: on,
    deliveryKobo: input.deliveryKobo ?? doc.deliveryKobo,
    notes: input.notes ?? doc.notes,
    lines:
      input.lines ??
      doc.lines.map((l) => ({
        batchId: String(l.batchId),
        birds: l.birds,
        weightGrams: l.weightGrams,
        priceKobo: l.priceKobo,
        pricing: l.pricing,
        weighed: l.weighed,
      })),
    eggLines: input.eggLines ?? (doc.eggLines ?? []).map((l) => ({ trays: l.trays, priceKobo: l.priceKobo })),
    chickLines: input.chickLines ?? (doc.chickLines ?? []).map((l) => ({ chicks: l.chicks, priceKobo: l.priceKobo })),
  });
  const wanted = await assertBirds(actor.farmId, values.lines, [], on);
  await assertEggs(actor.farmId, values, doc._id);
  await assertChicks(actor.farmId, values, doc._id);
  // Paid in advance: fine, as long as what's delivered comes to at least what was paid.
  await assertDeliveryCoversPaid(actor.businessId, doc, { ...values, deliveredOn: on });
  const total = orderTotal(values);
  checkCredit(customer, await outstanding(actor.businessId, values.customerId, doc._id), total, input.confirm);
  doc.set({ ...values, contractId, totalKobo: total, status: "delivered", deliveredOn: on });
  await saveDoc(doc);
  await syncOrderEggs(actor, { ...doc.toObject(), trays: orderTrays(values) });
  await syncOrderChicks(actor, { ...doc.toObject(), chicks: orderChicks(values) });
  // Delivering birds means the batch is selling.
  await BatchModel.updateMany(
    { businessId: actor.businessId, _id: { $in: [...wanted.keys()] }, status: "active" },
    { $set: { status: "selling" } },
  );
  await syncOrderInvoice(actor.businessId, actor.id, doc._id, { delivered: true });
  return fresh(actor.businessId, doc._id);
}

/** Calls off an order still to deliver; it stays on record as cancelled. */
export async function cancelOrder(actor: CurrentUser, id: string) {
  const doc = await load(actor, id);
  if (doc.status !== "pending")
    throw new HttpError(
      409,
      "not_pending",
      `${doc.number} was ${doc.status === "cancelled" ? "cancelled already" : "delivered"}.`,
    );
  await assertOrderUnpaid(actor.businessId, doc);
  doc.status = "cancelled";
  await doc.save();
  await syncOrderEggs(actor, { ...doc.toObject(), trays: 0 });
  await syncOrderChicks(actor, { ...doc.toObject(), chicks: 0 });
  await dropOrderInvoice(actor.businessId, doc, `${doc.number} was cancelled`);
  return (await views(actor.businessId, [doc.toObject() as unknown as Doc]))[0];
}

/**
 * Deletes an order made by mistake, delivered or not, until money is paid on its invoice. Its
 * invoice goes with it (removed, or voided if the customer was sent it), and whatever it changed
 * comes back: delivered birds count as live again, the customer owes nothing for it, a contract's
 * record no longer counts it. Kept hidden in the audit trail.
 */
export async function deleteOrder(actor: CurrentUser, id: string) {
  const doc = await load(actor, id);
  if (doc.status === "invoiced")
    throw new HttpError(
      409,
      "on_invoice",
      `${doc.number} is on an invoice with other orders: take it off there first.`,
    );
  await assertOrderUnpaid(actor.businessId, doc);
  await dropOrderInvoice(actor.businessId, doc, `${doc.number} was deleted`);
  await doc.softDelete();
  // Delivered eggs and chicks come back into stock.
  await syncOrderEggs(actor, { ...doc.toObject(), status: "cancelled", trays: 0 });
  await syncOrderChicks(actor, { ...doc.toObject(), status: "cancelled", chicks: 0 });
}

/** Each line's amount and the total, for showing a delivered order. */
export const amounts = (o: Pick<OrderView, "lines" | "deliveryKobo">) => ({
  lines: o.lines.map(lineAmount),
  totalKobo: orderTotal(o),
});
