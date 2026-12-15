import "server-only";

import { Types } from "mongoose";

import { type PeriodRange } from "@/lib/analytics/period";
import { project, type Projection } from "@/lib/analytics/projection";
import { hasFeature } from "@/lib/plans/guard";
import { walletMode } from "@/lib/wallets/mode";
import { connectDb } from "@/lib/db";
import { costsByKind, type CostMonth } from "@/lib/forecast/breakdown";
import { addMonths } from "@/lib/forecast/points";
import { AGING_BANDS, type AgingBand, agingBand } from "@/lib/statements/rules";
import { aging } from "@/lib/statements/service";
import { addPnl, monthPnl, type Pnl } from "./pnl";
import { type Scope } from "./scope";
import { WalletTransactionModel } from "@/models/wallet-transaction";
import { ExpenseModel } from "@/models/expense";
import { PaymentModel } from "@/models/payment";

export type CashMonth = { month: string; inKobo: number; outKobo: number; netKobo: number };
export type BookMonth = { month: string; inKobo: number; outKobo: number; balanceKobo: number };

export type FinanceAnalytics = {
  period: PeriodRange;
  /** The farm profit and loss and costs are of; null for the whole business. Cash, the book and money owed are always the business's. */
  farmId: string | null;
  /** The period's profit and loss, and the one before it to compare with. */
  pnl: Pnl;
  previousPnl: Pnl;
  months: (Pnl & { month: string })[];
  /** Money customers paid in, and expenses paid out, by the day it moved. */
  cash: CashMonth[];
  cashTotals: { inKobo: number; outKobo: number };
  previousCash: { inKobo: number; outKobo: number };
  /** Each month's costs by kind, adding up to its profit and loss. */
  costs: CostMonth[];
  /** The business's wallet by month, or null for a business that doesn't take payments online. */
  book: BookMonth[] | null;
  receivables: { bands: Record<AgingBand, number>; totalKobo: number };
  payables: { bands: Record<AgingBand, number>; totalKobo: number };
  /** Net cash by month over the last year, and the next three by the trend. */
  cashAhead: Projection;
};

const zero = () => Object.fromEntries(AGING_BANDS.map((b) => [b, 0])) as Record<AgingBand, number>;

/** Money in (customer payments) and out (expenses paid) by month, between two days. */
export async function cashByMonth(
  businessId: string,
  from: string,
  to: string,
  months: string[],
): Promise<CashMonth[]> {
  await connectDb();
  const business = new Types.ObjectId(businessId);
  const [ins, outs] = await Promise.all([
    PaymentModel.aggregate<{ _id: string; kobo: number }>([
      { $match: { businessId: business, deletedAt: null, date: { $gte: from, $lte: to } } },
      { $group: { _id: { $substrCP: ["$date", 0, 7] }, kobo: { $sum: "$amountKobo" } } },
    ]),
    ExpenseModel.aggregate<{ _id: string; kobo: number }>([
      { $match: { businessId: business, deletedAt: null, paymentStatus: "paid", paidOn: { $gte: from, $lte: to } } },
      { $group: { _id: { $substrCP: ["$paidOn", 0, 7] }, kobo: { $sum: "$amountKobo" } } },
    ]),
  ]);
  const inOf = new Map(ins.map((x) => [x._id, x.kobo]));
  const outOf = new Map(outs.map((x) => [x._id, x.kobo]));
  return months.map((month) => {
    const inKobo = inOf.get(month) ?? 0;
    const outKobo = outOf.get(month) ?? 0;
    return { month, inKobo, outKobo, netKobo: inKobo - outKobo };
  });
}

/**
 * The business's wallet by month: what came in (net of the charges on it), what went out (with
 * its charges), and the balance at the month's end, from its ledger lines that moved the balance.
 * Each month's in less out is the change in the balance, by construction. Null for a business
 * that doesn't take payments online.
 */
export async function bookByMonth(businessId: string, months: string[]): Promise<BookMonth[] | null> {
  await connectDb();
  if (!months.length || !(await hasFeature(businessId, "online_payments"))) return null;
  const rows = await WalletTransactionModel.aggregate<{ _id: string; inKobo: number; outKobo: number }>([
    {
      $match: {
        businessId: new Types.ObjectId(businessId),
        ownerType: "business",
        mode: walletMode(),
        status: { $in: ["success", "reversed"] },
      },
    },
    {
      $project: {
        month: { $dateToString: { date: "$createdAt", format: "%Y-%m", timezone: "Africa/Lagos" } },
        credit: { $eq: ["$direction", "credit"] },
        amount: 1,
        charge: 1,
      },
    },
    {
      $group: {
        _id: "$month",
        inKobo: { $sum: { $cond: ["$credit", { $subtract: ["$amount", "$charge"] }, 0] } },
        outKobo: { $sum: { $cond: ["$credit", 0, { $add: ["$amount", "$charge"] }] } },
      },
    },
  ]);
  const of = new Map(rows.map((r) => [r._id, r]));
  // The balance before the first month shown: everything earlier.
  let balance = rows.filter((r) => r._id < months[0]).reduce((n, r) => n + r.inKobo - r.outKobo, 0);
  return months.map((month) => {
    const r = of.get(month);
    const inKobo = r?.inKobo ?? 0;
    const outKobo = r?.outKobo ?? 0;
    balance += inKobo - outKobo;
    return { month, inKobo, outKobo, balanceKobo: balance };
  });
}

/** What the business owes (unpaid expenses, and payouts on their way), by how long since each bill. */
export async function payables(businessId: string, today: string) {
  await connectDb();
  const unpaid = await ExpenseModel.find(
    {
      businessId,
      approval: { $ne: "rejected" },
      paymentStatus: { $in: ["unpaid", "failed", "paying", "otp"] },
    },
    { date: 1, amountKobo: 1 },
  ).lean();
  const bands = zero();
  for (const e of unpaid) bands[agingBand(e.date, today)] += e.amountKobo;
  return { bands, totalKobo: unpaid.reduce((n, e) => n + e.amountKobo, 0) };
}

/**
 * Everything the Finance page shows for a period, from the reports' own sums. Profit and loss and
 * costs are the scope's (one farm, or the whole business); cash, the wallet and who owes
 * whom are the business's whichever farm is in view: money moves through the business's accounts.
 */
export async function financeAnalytics(scope: Scope, period: PeriodRange, today: string): Promise<FinanceAnalytics> {
  await connectDb();
  const { businessId } = scope;
  const current = today.slice(0, 7);
  const lastYear = Array.from({ length: 12 }, (_, i) => addMonths(current, i - 12));
  const [months, previousMonths, cash, previousCash, costs, book, owed, owing, history] = await Promise.all([
    Promise.all(period.months.map((m) => monthPnl(scope, m, "accrual", today))),
    Promise.all(period.previous.months.map((m) => monthPnl(scope, m, "accrual", period.previous.to))),
    cashByMonth(businessId, period.from, period.to, period.months),
    cashByMonth(businessId, period.previous.from, period.previous.to, period.previous.months),
    costsByKind(scope, period.months, today),
    bookByMonth(businessId, period.months),
    aging(businessId, today),
    payables(businessId, today),
    cashByMonth(businessId, `${lastYear[0]}-01`, `${lastYear.at(-1)}-31`, lastYear),
  ]);
  const sum = (rows: CashMonth[], key: "inKobo" | "outKobo") => rows.reduce((n, r) => n + r[key], 0);
  // Net cash carried on from whole months only, from the first that moved.
  const first = history.findIndex((m) => m.inKobo || m.outKobo);
  const moved = first < 0 ? [] : history.slice(first);
  return {
    period,
    farmId: scope.farmId,
    pnl: addPnl(months),
    previousPnl: addPnl(previousMonths),
    months: months.map((m) => ({
      month: m.month,
      incomeKobo: m.incomeKobo,
      directKobo: m.directKobo,
      sharedKobo: m.sharedKobo,
      costKobo: m.costKobo,
      profitKobo: m.profitKobo,
      marginPct: m.marginPct,
    })),
    cash,
    cashTotals: { inKobo: sum(cash, "inKobo"), outKobo: sum(cash, "outKobo") },
    previousCash: { inKobo: sum(previousCash, "inKobo"), outKobo: sum(previousCash, "outKobo") },
    costs,
    book,
    receivables: { bands: owed.bands, totalKobo: owed.totalKobo },
    payables: owing,
    cashAhead: project(
      moved.map((m) => ({ month: m.month, value: m.netKobo })),
      3,
      false,
    ),
  };
}
