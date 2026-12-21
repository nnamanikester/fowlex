import "server-only";

import { Types } from "mongoose";

import { SUPPLIES, type Supply } from "./rules";
import type { SupplierSort } from "./sorts";
import { pageSuppliers, type SupplierFilters, supplierFilter, type SupplierView } from "./service";
import type { PeriodRange } from "@/lib/analytics/period";
import { daysBetween } from "@/lib/batches/rules";
import { connectDb } from "@/lib/db";
import type { PAYMENT_STATUSES } from "@/lib/expenses/rules";
import { HttpError } from "@/lib/auth/guard";
import { type PageAsk, type Paged, pagedOf, type SortAsk } from "@/lib/paging";
import { ExpenseModel } from "@/models/expense";
import { InventoryItemModel } from "@/models/inventory-item";
import { PayoutModel } from "@/models/payout";
import { SupplierModel } from "@/models/supplier";

type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

/** Unpaid: not paid yet, or a payout that failed. On its way: a payout sent, not yet confirmed. */
const UNPAID: string[] = ["unpaid", "failed"] satisfies PaymentStatus[];
const SENDING: string[] = ["paying", "otp"] satisfies PaymentStatus[];
const OWING: PaymentStatus[] = ["unpaid", "failed", "paying", "otp"];

export type SupplierRow = SupplierView & {
  /** Bought from them in the period (expenses, not rejected), and how many purchases. */
  spentKobo: number;
  purchases: number;
  /** Paid them in the period, by the day it was paid. */
  paidKobo: number;
  /** Unpaid purchases, and payouts on their way to them. */
  owedKobo: number;
  sendingKobo: number;
  /** Days since their oldest unpaid purchase. */
  oldestDays: number | null;
  lastPurchase: string | null;
};

export type PriceChange = {
  itemId: string;
  name: string;
  unit: string;
  /** The latest unit cost paid, and the last one paid before the period: how it moved over it. */
  latestKobo: number;
  latestOn: string;
  supplierName: string;
  previousKobo: number | null;
  changePct: number | null;
};

export type SupplierPayout = {
  id: string;
  supplierName: string;
  amountKobo: number;
  status: string;
  on: string;
};

/** A supplier the farm owes, for "What you owe, and how long". */
export type Owing = {
  id: string;
  name: string;
  owedKobo: number;
  sendingKobo: number;
  oldestDays: number | null;
  payable: boolean;
};

export type SupplierAnalytics = {
  /** Suppliers not archived. */
  onList: number;
  /** Suppliers bought from in the period. */
  used: number;
  spentKobo: number;
  previousSpentKobo: number;
  purchases: number;
  previousPurchases: number;
  owedKobo: number;
  sendingKobo: number;
  paidKobo: number;
  previousPaidKobo: number;
  /** Spend each month, by supplier: the five biggest in the period, the rest together. */
  months: ({ month: string } & Record<string, number>)[];
  /** The suppliers in `months`, biggest first, with "other" last when there are more. */
  series: { key: string; label: string }[];
  /** Every supplier bought from in the period, with what was spent: the bar list. */
  biggest: { id: string; name: string; spentKobo: number }[];
  /** Those owed money or with money on its way, oldest bill first: the first eight. */
  owing: Owing[];
  prices: PriceChange[];
  payouts: SupplierPayout[];
};

/** The supplier list's own filters on top of the service's: owed money, bought from this period, no bank. */
export type SupplierShow = "owed" | "bought" | "nobank";
export type SupplierListFilters = SupplierFilters & { show?: SupplierShow };

/** A page of the supplier list, with what the whole filtered list spent, bought and owes. */
export type SupplierListPage = Paged<SupplierRow> & {
  sums: { spentKobo: number; purchases: number; owedKobo: number };
};

const SHOWS: SupplierShow[] = ["owed", "bought", "nobank"];

/**
 * The supplier list's filters from the page's address: `q`, `supply`, `status` (active unless it
 * says archived or all) and `show`; anything it doesn't know is left out.
 */
/**
 * The supplier list's filters an API is asked for (`q`, `supply`, `status`, `show`): 400 on one
 * that can't be, on its field.
 */
export function askSupplierFilters(params: URLSearchParams): SupplierListFilters {
  const supply = params.get("supply") || undefined;
  if (supply && !SUPPLIES.includes(supply as Supply))
    throw new HttpError(400, "invalid", "Choose something suppliers supply.", "supply");
  const status = params.get("status") || "active";
  if (status !== "active" && status !== "archived" && status !== "all")
    throw new HttpError(400, "invalid", "Choose active, archived or all.", "status");
  const show = params.get("show") || undefined;
  if (show && !SHOWS.includes(show as SupplierShow))
    throw new HttpError(400, "invalid", "Choose owed, bought or nobank.", "show");
  return { q: (params.get("q") ?? "").trim(), supply, status, show: show as SupplierShow | undefined };
}

export function readSupplierFilters(query: Record<string, string | string[] | undefined>): SupplierListFilters {
  const one = (k: string) => (typeof query[k] === "string" ? (query[k] as string) : "");
  const status = one("status");
  return {
    q: one("q").trim(),
    supply: SUPPLIES.includes(one("supply") as Supply) ? one("supply") : undefined,
    status: status === "archived" || status === "all" ? status : "active",
    show: SHOWS.includes(one("show") as SupplierShow) ? (one("show") as SupplierShow) : undefined,
  };
}

const sum = (xs: { amountKobo: number }[]) => xs.reduce((n, x) => n + x.amountKobo, 0);
const bought = (businessId: string) => ({
  businessId,
  supplierId: { $ne: null },
  approval: { $ne: "rejected" as const },
});

/** Bought in the period and owed now, by supplier: one row a supplier with any, from MongoDB. */
async function bySupplier(businessId: string, period: PeriodRange) {
  const business = new Types.ObjectId(businessId);
  const match = { businessId: business, supplierId: { $ne: null }, approval: { $ne: "rejected" } };
  const [spent, owing] = await Promise.all([
    ExpenseModel.aggregate<{ _id: Types.ObjectId; spentKobo: number; purchases: number }>([
      { $match: { ...match, date: { $gte: period.from, $lte: period.to } } },
      { $group: { _id: "$supplierId", spentKobo: { $sum: "$amountKobo" }, purchases: { $sum: 1 } } },
    ]),
    ExpenseModel.aggregate<{ _id: Types.ObjectId; owedKobo: number; sendingKobo: number; oldest: string | null }>([
      { $match: { ...match, paymentStatus: { $in: OWING } } },
      {
        $group: {
          _id: "$supplierId",
          owedKobo: { $sum: { $cond: [{ $in: ["$paymentStatus", UNPAID] }, "$amountKobo", 0] } },
          sendingKobo: { $sum: { $cond: [{ $in: ["$paymentStatus", SENDING] }, "$amountKobo", 0] } },
          oldest: { $min: { $cond: [{ $in: ["$paymentStatus", UNPAID] }, "$date", null] } },
        },
      },
    ]),
  ]);
  return {
    spent: new Map(spent.map((s) => [String(s._id), s])),
    owing: new Map(owing.map((o) => [String(o._id), o])),
  };
}

export async function supplierAnalytics(
  businessId: string,
  period: PeriodRange,
  today: string,
): Promise<SupplierAnalytics> {
  await connectDb();
  const business = new Types.ObjectId(businessId);
  const [onList, by, inPeriod, before, paid, paidBefore, lines, payouts] = await Promise.all([
    SupplierModel.countDocuments({ businessId, archived: { $ne: true } }),
    bySupplier(businessId, period),
    ExpenseModel.find(
      { ...bought(businessId), date: { $gte: period.from, $lte: period.to } },
      { supplierId: 1, amountKobo: 1, date: 1 },
    ).lean(),
    ExpenseModel.find(
      { ...bought(businessId), date: { $gte: period.previous.from, $lte: period.previous.to } },
      { amountKobo: 1 },
    ).lean(),
    ExpenseModel.find(
      { ...bought(businessId), paymentStatus: "paid", paidOn: { $gte: period.from, $lte: period.to } },
      { amountKobo: 1 },
    ).lean(),
    ExpenseModel.find(
      {
        ...bought(businessId),
        paymentStatus: "paid",
        paidOn: { $gte: period.previous.from, $lte: period.previous.to },
      },
      { amountKobo: 1 },
    ).lean(),
    // Every stock line bought, newest first, for prices.
    ExpenseModel.aggregate<{
      itemId: Types.ObjectId;
      unitCostKobo: number;
      date: string;
      supplierId: Types.ObjectId | null;
    }>([
      {
        $match: { businessId: business, deletedAt: null, approval: { $ne: "rejected" }, "lines.0": { $exists: true } },
      },
      { $unwind: "$lines" },
      {
        $project: {
          itemId: "$lines.itemId",
          unitCostKobo: "$lines.unitCostKobo",
          date: 1,
          supplierId: 1,
          createdAt: 1,
        },
      },
      { $sort: { date: -1, createdAt: -1 } },
    ]),
    PayoutModel.find(
      { businessId, supplierId: { $ne: null } },
      { supplierId: 1, amountKobo: 1, status: 1, createdAt: 1 },
    )
      .sort({ createdAt: -1 })
      .limit(10)
      .lean(),
  ]);

  // Only the suppliers something names: bought from, owed, paid out to, or on a price.
  const named = [
    ...new Set([
      ...by.spent.keys(),
      ...by.owing.keys(),
      ...payouts.map((p) => String(p.supplierId)),
      ...lines.flatMap((l) => (l.supplierId ? [String(l.supplierId)] : [])),
    ]),
  ];
  const suppliers = named.length
    ? await SupplierModel.find({ businessId, _id: { $in: named } }, { name: 1, bank: 1 }).lean()
    : [];
  const names = new Map(suppliers.map((s) => [String(s._id), s.name]));
  const payable = new Map(suppliers.map((s) => [String(s._id), !!s.bank?.recipientCode]));

  // The five biggest suppliers in the period get their own colour; the rest share one.
  const biggest = [...by.spent.values()]
    .filter((s) => names.has(String(s._id)) && s.spentKobo > 0)
    .map((s) => ({ id: String(s._id), name: names.get(String(s._id))!, spentKobo: s.spentKobo }))
    .sort((a, b) => b.spentKobo - a.spentKobo);
  const top = biggest.slice(0, biggest.length > 6 ? 5 : 6);
  const others = biggest.length > top.length;
  const months = period.months.map((month) => {
    const row: { month: string } & Record<string, number> = { month } as never;
    const ofMonth = inPeriod.filter((e) => e.date.startsWith(month));
    for (const t of top) row[t.id] = sum(ofMonth.filter((e) => String(e.supplierId) === t.id));
    if (others) row.other = sum(ofMonth.filter((e) => !top.some((t) => t.id === String(e.supplierId))));
    return row;
  });

  const owingRows = [...by.owing.values()].filter((o) => names.has(String(o._id)));
  const owing = owingRows
    .filter((o) => o.owedKobo + o.sendingKobo > 0)
    .map((o): Owing => ({
      id: String(o._id),
      name: names.get(String(o._id))!,
      owedKobo: o.owedKobo,
      sendingKobo: o.sendingKobo,
      oldestDays: o.oldest ? daysBetween(o.oldest, today) : null,
      payable: payable.get(String(o._id)) ?? false,
    }))
    .sort((a, b) => (b.oldestDays ?? 0) - (a.oldestDays ?? 0))
    .slice(0, 8);

  // Each item's latest price and the one before it.
  const itemIds = [...new Set(lines.map((l) => String(l.itemId)))];
  const items = await InventoryItemModel.find({ businessId, _id: { $in: itemIds } }, { name: 1, unit: 1 })
    .setOptions({ withDeleted: true })
    .lean();
  const prices = items
    .map((item): PriceChange => {
      const mine = lines.filter((l) => String(l.itemId) === String(item._id));
      // Newest first: the latest price, against the last one paid before the period began.
      const [latest] = mine;
      const earlier = mine.find((l) => l.date < period.from);
      const prev = earlier && earlier !== latest ? earlier.unitCostKobo : null;
      return {
        itemId: String(item._id),
        name: item.name,
        unit: item.unit,
        latestKobo: latest.unitCostKobo,
        latestOn: latest.date,
        supplierName: (latest.supplierId && names.get(String(latest.supplierId))) || "",
        previousKobo: prev,
        changePct: prev ? Math.round(((latest.unitCostKobo - prev) / prev) * 1000) / 10 : null,
      };
    })
    .sort((a, b) => Math.abs(b.changePct ?? 0) - Math.abs(a.changePct ?? 0) || a.name.localeCompare(b.name));

  return {
    onList,
    used: biggest.length,
    spentKobo: sum(inPeriod),
    previousSpentKobo: sum(before),
    purchases: inPeriod.length,
    previousPurchases: before.length,
    owedKobo: owingRows.reduce((n, o) => n + o.owedKobo, 0),
    sendingKobo: owingRows.reduce((n, o) => n + o.sendingKobo, 0),
    paidKobo: sum(paid),
    previousPaidKobo: sum(paidBefore),
    months,
    series: [
      ...top.map((t) => ({ key: t.id, label: t.name })),
      ...(others ? [{ key: "other", label: "Everyone else" }] : []),
    ],
    biggest,
    owing,
    prices,
    payouts: payouts.map((p) => ({
      id: String(p._id),
      supplierName: names.get(String(p.supplierId)) ?? "A removed supplier",
      amountKobo: p.amountKobo,
      status: p.status,
      on: p.createdAt.toISOString().slice(0, 10),
    })),
  };
}

const NOTHING = { spentKobo: 0, purchases: 0, paidKobo: 0, owedKobo: 0, sendingKobo: 0 };

/**
 * A page of the supplier list, read from the database: owed most first (then A to Z) when `money`,
 * A to Z without. Each row carries what it was bought and paid in the period and what it's owed;
 * `sums` are the whole filtered list's. Without `money`, no spending leaves the server.
 */
export async function supplierList(
  businessId: string,
  {
    period,
    today,
    money,
    filters,
    ask,
    sort,
  }: {
    period: PeriodRange;
    today: string;
    money: boolean;
    filters: SupplierListFilters;
    ask: PageAsk;
    /** A column's order for the whole list; without one, owed most first, then A to Z. */
    sort?: SortAsk<SupplierSort>;
  },
): Promise<SupplierListPage> {
  await connectDb();
  if (!money) {
    const page = await pageSuppliers(businessId, filters, ask, { sort });
    return {
      ...page,
      rows: page.rows.map((s) => ({ ...s, ...NOTHING, oldestDays: null, lastPurchase: null })),
      sums: { spentKobo: 0, purchases: 0, owedKobo: 0 },
    };
  }
  const by = await bySupplier(businessId, period);
  const owedFirst = [...by.owing.values()]
    .filter((o) => o.owedKobo > 0)
    .sort((a, b) => b.owedKobo - a.owedKobo || String(a._id).localeCompare(String(b._id)))
    .map((o) => String(o._id));
  const extra =
    filters.show === "owed"
      ? { _id: { $in: [...by.owing.values()].filter((o) => o.owedKobo + o.sendingKobo > 0).map((o) => o._id) } }
      : filters.show === "bought"
        ? { _id: { $in: [...by.spent.values()].filter((s) => s.purchases > 0).map((s) => s._id) } }
        : filters.show === "nobank"
          ? { $or: [{ bank: null }, { "bank.recipientCode": null }] }
          : undefined;

  // The whole filtered list's sums: only suppliers with something to add can add to them.
  const counted = [...new Set([...by.spent.keys(), ...by.owing.keys()])];
  const filter = supplierFilter(businessId, filters);
  const [page, matching] = await Promise.all([
    pageSuppliers(businessId, filters, ask, { first: owedFirst, extra, sort }),
    counted.length
      ? SupplierModel.find({ ...filter, $and: [...(extra ? [extra] : []), { _id: { $in: counted } }] } as never, {
          _id: 1,
        }).lean()
      : Promise.resolve([]),
  ]);
  const sums = { spentKobo: 0, purchases: 0, owedKobo: 0 };
  for (const m of matching) {
    const id = String(m._id);
    sums.spentKobo += by.spent.get(id)?.spentKobo ?? 0;
    sums.purchases += by.spent.get(id)?.purchases ?? 0;
    sums.owedKobo += by.owing.get(id)?.owedKobo ?? 0;
  }

  // What the page's suppliers were paid in the period, and when each was last bought from.
  const ids = page.rows.map((r) => new Types.ObjectId(r.id));
  const business = new Types.ObjectId(businessId);
  const [paid, last] = ids.length
    ? await Promise.all([
        ExpenseModel.aggregate<{ _id: Types.ObjectId; paidKobo: number }>([
          {
            $match: {
              businessId: business,
              supplierId: { $in: ids },
              approval: { $ne: "rejected" },
              paymentStatus: "paid",
              paidOn: { $gte: period.from, $lte: period.to },
            },
          },
          { $group: { _id: "$supplierId", paidKobo: { $sum: "$amountKobo" } } },
        ]),
        ExpenseModel.aggregate<{ _id: Types.ObjectId; last: string }>([
          { $match: { businessId: business, supplierId: { $in: ids }, approval: { $ne: "rejected" } } },
          { $group: { _id: "$supplierId", last: { $max: "$date" } } },
        ]),
      ])
    : [[], []];
  const paidOf = new Map(paid.map((p) => [String(p._id), p.paidKobo]));
  const lastOf = new Map(last.map((l) => [String(l._id), l.last]));
  const rows = page.rows.map((s): SupplierRow => {
    const spent = by.spent.get(s.id);
    const owing = by.owing.get(s.id);
    return {
      ...s,
      spentKobo: spent?.spentKobo ?? 0,
      purchases: spent?.purchases ?? 0,
      paidKobo: paidOf.get(s.id) ?? 0,
      owedKobo: owing?.owedKobo ?? 0,
      sendingKobo: owing?.sendingKobo ?? 0,
      oldestDays: owing?.oldest ? daysBetween(owing.oldest, today) : null,
      lastPurchase: lastOf.get(s.id) ?? null,
    };
  });
  return { ...pagedOf(rows, page.total, ask), sums };
}
