import "server-only";

import { Types } from "mongoose";

import { listSuppliers, type SupplierView } from "./service";
import type { PeriodRange } from "@/lib/analytics/period";
import { daysBetween } from "@/lib/batches/rules";
import { connectDb } from "@/lib/db";
import type { PAYMENT_STATUSES } from "@/lib/expenses/rules";
import { ExpenseModel } from "@/models/expense";
import { InventoryItemModel } from "@/models/inventory-item";
import { PayoutModel } from "@/models/payout";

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

export type SupplierAnalytics = {
  rows: SupplierRow[];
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
  prices: PriceChange[];
  payouts: SupplierPayout[];
};

const sum = (xs: { amountKobo: number }[]) => xs.reduce((n, x) => n + x.amountKobo, 0);

export async function supplierAnalytics(
  businessId: string,
  period: PeriodRange,
  today: string,
): Promise<SupplierAnalytics> {
  await connectDb();
  const business = new Types.ObjectId(businessId);
  const bought = { businessId, supplierId: { $ne: null }, approval: { $ne: "rejected" as const } };
  const [suppliers, inPeriod, before, unpaid, paid, paidBefore, lastBuys, lines, payouts] = await Promise.all([
    listSuppliers(businessId),
    ExpenseModel.find(
      { ...bought, date: { $gte: period.from, $lte: period.to } },
      { supplierId: 1, amountKobo: 1, date: 1 },
    ).lean(),
    ExpenseModel.find(
      { ...bought, date: { $gte: period.previous.from, $lte: period.previous.to } },
      { amountKobo: 1 },
    ).lean(),
    ExpenseModel.find(
      { ...bought, paymentStatus: { $in: OWING } },
      { supplierId: 1, amountKobo: 1, date: 1, paymentStatus: 1 },
    ).lean(),
    ExpenseModel.find(
      { ...bought, paymentStatus: "paid", paidOn: { $gte: period.from, $lte: period.to } },
      { supplierId: 1, amountKobo: 1 },
    ).lean(),
    ExpenseModel.find(
      { ...bought, paymentStatus: "paid", paidOn: { $gte: period.previous.from, $lte: period.previous.to } },
      { amountKobo: 1 },
    ).lean(),
    ExpenseModel.aggregate<{ _id: Types.ObjectId; last: string }>([
      { $match: { businessId: business, deletedAt: null, supplierId: { $ne: null }, approval: { $ne: "rejected" } } },
      { $group: { _id: "$supplierId", last: { $max: "$date" } } },
    ]),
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
  const of = <T extends { supplierId?: unknown }>(xs: T[], id: string) => xs.filter((x) => String(x.supplierId) === id);
  const lastOf = new Map(lastBuys.map((l) => [String(l._id), l.last]));
  const names = new Map(suppliers.map((s) => [s.id, s.name]));

  const rows = suppliers.map((s): SupplierRow => {
    const owing = of(unpaid, s.id);
    const open = owing.filter((e) => UNPAID.includes(e.paymentStatus));
    const oldest = open.map((e) => e.date).sort()[0];
    return {
      ...s,
      spentKobo: sum(of(inPeriod, s.id)),
      purchases: of(inPeriod, s.id).length,
      paidKobo: sum(of(paid, s.id)),
      owedKobo: sum(open),
      sendingKobo: sum(owing.filter((e) => SENDING.includes(e.paymentStatus))),
      oldestDays: oldest ? daysBetween(oldest, today) : null,
      lastPurchase: lastOf.get(s.id) ?? null,
    };
  });

  // The five biggest suppliers in the period get their own colour; the rest share one.
  const ranked = rows.filter((r) => r.spentKobo > 0).sort((a, b) => b.spentKobo - a.spentKobo);
  const top = ranked.slice(0, ranked.length > 6 ? 5 : 6);
  const others = ranked.length > top.length;
  const months = period.months.map((month) => {
    const row: { month: string } & Record<string, number> = { month } as never;
    for (const t of top) row[t.id] = sum(of(inPeriod, t.id).filter((e) => e.date.startsWith(month)));
    if (others)
      row.other = sum(
        inPeriod.filter((e) => e.date.startsWith(month) && !top.some((t) => t.id === String(e.supplierId))),
      );
    return row;
  });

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
      const before = mine.find((l) => l.date < period.from);
      const prev = before && before !== latest ? before.unitCostKobo : null;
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
    rows,
    spentKobo: sum(inPeriod),
    previousSpentKobo: sum(before),
    purchases: inPeriod.length,
    previousPurchases: before.length,
    owedKobo: rows.reduce((n, r) => n + r.owedKobo, 0),
    sendingKobo: rows.reduce((n, r) => n + r.sendingKobo, 0),
    paidKobo: sum(paid),
    previousPaidKobo: sum(paidBefore),
    months,
    series: [
      ...top.map((t) => ({ key: t.id, label: t.name })),
      ...(others ? [{ key: "other", label: "Everyone else" }] : []),
    ],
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
