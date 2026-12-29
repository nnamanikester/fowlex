import "server-only";

import { Types } from "mongoose";

import { ORDER_STATUSES, type OrderSort, type OrderStatus } from "../rules";
import { connectDb } from "@/lib/db";
import { type PageAsk, type Paged, pagedOf, skipOf, type SortAsk } from "@/lib/paging";
import { BatchModel } from "@/models/batch";
import { CustomerModel } from "@/models/customer";
import { InvoiceModel } from "@/models/invoice";
import { SalesOrderModel } from "@/models/sales-order";

import { type Doc, type OrderView, views } from "./views";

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
