import "server-only";

import { hasFeature } from "@/lib/plans/guard";
import { walletBalanceOf } from "@/lib/wallets/service";
import { addDays } from "@/lib/dates";
import { connectDb } from "@/lib/db";
import { pendingApprovals, supplierBalances } from "@/lib/expenses/service";
import { type BatchProjection, batchProjections } from "@/lib/forecast/projections";
import { aging } from "@/lib/statements/service";
import { monthsBetween } from "./overhead";
import { addMonths } from "@/lib/forecast/points";
import { businessForecast, type MeasureForecast } from "@/lib/forecast/series";
import { addPnl, monthPnl, type Pnl } from "./pnl";
import type { Scope } from "./scope";
import { type Period, type PeriodRange, periodRange, wholeMonths } from "@/lib/analytics/period";
import { ContractModel } from "@/models/contract";
import { CustomerModel } from "@/models/customer";
import { InvoiceModel } from "@/models/invoice";

export type Alert = { kind: "overdue" | "contract" | "approval"; title: string; detail: string; href: string };

export type Overview = {
  /** The period chosen (whole months: money is shared out month by month), and its days. */
  current: Pnl & { period: Period; from: string; to: string };
  /** The same length just before it, to compare with ("this month" with last month to the same day). */
  previous: Pnl;
  year: Pnl & { year: number };
  /** The last twelve months, this one last, for the trend and the cards' sparklines. */
  trend: { month: string; incomeKobo: number; costKobo: number; profitKobo: number }[];
  /** Birds growing or selling, and what they'd fetch now: today's weight at the price sales are projected at. */
  live: { birds: number; valueKobo: number | null };
  /** What the farm owes suppliers: unpaid, and payouts on their way. */
  owingKobo: number;
  /** Each growing batch's projection to its sale, soonest first (phase 9.1). */
  headingToSale: BatchProjection[];
  /** Income: the last few whole months and the next three, by the trend (phase 9.2). */
  forecast: MeasureForecast;
  owedKobo: number;
  overdue: { count: number; kobo: number };
  /** What the business's wallet holds; null for a business that doesn't take payments online. */
  walletKobo: number | null;
  alerts: Alert[];
};

/**
 * Everything the Overview shows, from the same sums the reports use, so the numbers always agree.
 * Profit and loss, live birds and batches heading to sale are the scope's: one farm, or every farm
 * added up. Money owed, cash, approvals and contracts are the business's, shared by its farms.
 */
export async function overview(
  scope: Scope,
  today: string,
  chosen: PeriodRange = periodRange("month", today),
): Promise<Overview> {
  await connectDb();
  const { businessId } = scope;
  const period = wholeMonths(chosen, today);
  // Each month's profit and loss is worked out once, however many of the cards below show it (the
  // year, the trend, the period and the one before share most months).
  const months = new Map<string, ReturnType<typeof monthPnl>>();
  const monthOf = (month: string, end: string) => {
    const key = `${month}|${end}`;
    if (!months.has(key)) months.set(key, monthPnl(scope, month, "accrual", end));
    return months.get(key)!;
  };
  // Each month's profit and loss, the last one to the period's last day.
  const pnlOf = (list: string[], end: string) =>
    Promise.all(list.map((m, i) => monthOf(m, i === list.length - 1 ? end : today)));
  const thisYear = Number(today.slice(0, 4));
  const current = today.slice(0, 7);
  const sixAgo = addMonths(current, -5);
  const yearAgo = addMonths(current, -11);
  const [year, trendMonths, owed, overdueRows, balance, approvals, ending, ahead, previous, projections, suppliers] =
    await Promise.all([
      Promise.all(monthsBetween(`${thisYear}-01-01`, today).map((m) => monthOf(m, today))).then((list) => ({
        year: thisYear,
        ...addPnl(list),
        months: list,
      })),
      Promise.all(monthsBetween(`${yearAgo}-01`, today).map((m) => monthOf(m, today))),
      aging(businessId, today),
      InvoiceModel.find(
        { businessId, state: "sent", dueDate: { $lt: today }, $expr: { $gt: ["$totalKobo", "$paidKobo"] } },
        { totalKobo: 1, paidKobo: 1 },
      ).lean(),
      hasFeature(businessId, "online_payments").then((on) => (on ? walletBalanceOf(businessId) : null)),
      pendingApprovals(businessId),
      ContractModel.find(
        { businessId, status: "active", endDate: { $gte: today, $lte: addDays(today, 30) } },
        { customerId: 1, endDate: 1, number: 1 },
      )
        .sort({ endDate: 1 })
        .lean(),
      businessForecast(scope, today, 3),
      Promise.all([pnlOf(period.months, period.to), pnlOf(period.previous.months, period.previous.to)]),
      batchProjections(scope, today),
      supplierBalances(businessId),
    ]);
  const overdue = { count: overdueRows.length, kobo: overdueRows.reduce((n, i) => n + i.totalKobo - i.paidKobo, 0) };
  const names = new Map(
    (
      await CustomerModel.find({ businessId, _id: { $in: ending.map((c) => c.customerId) } }, { name: 1 })
        .setOptions({ withDeleted: true })
        .lean()
    ).map((c) => [String(c._id), c.name]),
  );

  const alerts: Alert[] = [];
  if (overdue.count)
    alerts.push({
      kind: "overdue",
      title: `${overdue.count} invoice${overdue.count === 1 ? "" : "s"} overdue`,
      detail: "Past their due date and not yet paid in full.",
      href: "/invoices",
    });
  for (const c of ending)
    alerts.push({
      kind: "contract",
      title: `${names.get(String(c.customerId)) ?? "A customer"}'s contract ends ${c.endDate === today ? "today" : `on ${c.endDate}`}`,
      detail: "Renew it or let it end.",
      href: `/contracts/${String(c._id)}`,
    });
  if (approvals)
    alerts.push({
      kind: "approval",
      title: `${approvals} expense${approvals === 1 ? "" : "s"} waiting for approval`,
      detail: "Above the approval limit: an owner decides.",
      href: "/expenses",
    });

  return {
    current: { period: chosen.period, from: period.from, to: period.to, ...pick(addPnl(previous[0])) },
    previous: pick(addPnl(previous[1])),
    year: { year: year.year, ...pick(year) },
    trend: trendMonths.map((m) => ({
      month: m.month,
      incomeKobo: m.incomeKobo,
      costKobo: m.costKobo,
      profitKobo: m.profitKobo,
    })),
    live: {
      birds: projections.batches.reduce((n, b) => n + b.liveBirds, 0),
      valueKobo: projections.price
        ? projections.batches.reduce(
            (n, b) =>
              n +
              (projections.price!.pricing === "perBird"
                ? b.liveBirds * projections.price!.priceKobo
                : Math.round((b.liveBirds * b.weightNowGrams * projections.price!.priceKobo) / 1000)),
            0,
          )
        : null,
    },
    owingKobo: [...suppliers.values()].reduce((n, s) => n + s.owedKobo + s.sendingKobo, 0),
    headingToSale: projections.batches,
    forecast: { ...ahead.revenue, points: ahead.revenue.points.filter((p) => p.month >= sixAgo) },
    owedKobo: owed.totalKobo,
    overdue,
    walletKobo: balance,
    alerts,
  };
}

const pick = (p: Pnl): Pnl => ({
  incomeKobo: p.incomeKobo,
  directKobo: p.directKobo,
  sharedKobo: p.sharedKobo,
  costKobo: p.costKobo,
  profitKobo: p.profitKobo,
  marginPct: p.marginPct,
});
