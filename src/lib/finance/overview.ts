import "server-only";

import { balanceSummary } from "@/lib/balance/service";
import { addDays } from "@/lib/dates";
import { connectDb } from "@/lib/db";
import { pendingApprovals, supplierBalances } from "@/lib/expenses/service";
import { type BatchProjection, batchProjections } from "@/lib/forecast/projections";
import { aging } from "@/lib/statements/service";
import { monthsBetween } from "./overhead";
import { addMonths } from "@/lib/forecast/points";
import { businessForecast, type MeasureForecast } from "@/lib/forecast/series";
import { monthPnl, type Pnl, yearPnl } from "./pnl";
import { ContractModel } from "@/models/contract";
import { CustomerModel } from "@/models/customer";
import { InvoiceModel } from "@/models/invoice";

export type Alert = { kind: "overdue" | "contract" | "approval"; title: string; detail: string; href: string };

export type Overview = {
  month: Pnl & { month: string };
  /** Last month up to the same day, to compare this month so far with. */
  lastMonth: Pnl & { month: string };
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
  /** What the farm's Paystack balance holds, by Fowlex's book; null when Paystack isn't set up. */
  paystackKobo: number | null;
  alerts: Alert[];
};

/** Everything the Overview shows, from the same sums the reports use, so the numbers always agree. */
export async function overview(farmId: string, today: string): Promise<Overview> {
  await connectDb();
  const current = today.slice(0, 7);
  const sixAgo = addMonths(current, -5);
  const yearAgo = addMonths(current, -11);
  const before = addMonths(current, -1);
  const lastDay = sameDay(before, today);
  const [year, trendMonths, owed, overdueRows, balance, approvals, ending, ahead, previous, projections, suppliers] =
    await Promise.all([
      yearPnl(farmId, Number(today.slice(0, 4)), "accrual", today),
      Promise.all(monthsBetween(`${yearAgo}-01`, today).map((m) => monthPnl(farmId, m, "accrual", today))),
      aging(farmId, today),
      InvoiceModel.find(
        { farmId, state: "sent", dueDate: { $lt: today }, $expr: { $gt: ["$totalKobo", "$paidKobo"] } },
        { totalKobo: 1, paidKobo: 1 },
      ).lean(),
      balanceSummary(farmId),
      pendingApprovals(farmId),
      ContractModel.find(
        { farmId, status: "active", endDate: { $gte: today, $lte: addDays(today, 30) } },
        { customerId: 1, endDate: 1, number: 1 },
      )
        .sort({ endDate: 1 })
        .lean(),
      businessForecast(farmId, today, 3),
      monthPnl(farmId, before, "accrual", lastDay),
      batchProjections(farmId, today),
      supplierBalances(farmId),
    ]);
  const month = trendMonths.at(-1)!;
  const overdue = { count: overdueRows.length, kobo: overdueRows.reduce((n, i) => n + i.totalKobo - i.paidKobo, 0) };
  const names = new Map(
    (
      await CustomerModel.find({ farmId, _id: { $in: ending.map((c) => c.customerId) } }, { name: 1 })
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
    month: { month: month.month, ...pick(month) },
    lastMonth: { month: previous.month, ...pick(previous) },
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
    paystackKobo: balance.mode === "off" ? null : balance.fowlexKobo,
    alerts,
  };
}

/** The same day of `month` as `today`, or its last day when it's shorter. */
function sameDay(month: string, today: string) {
  const [y, m] = month.split("-").map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return `${month}-${String(Math.min(Number(today.slice(8)), last)).padStart(2, "0")}`;
}

const pick = (p: Pnl): Pnl => ({
  incomeKobo: p.incomeKobo,
  directKobo: p.directKobo,
  sharedKobo: p.sharedKobo,
  costKobo: p.costKobo,
  profitKobo: p.profitKobo,
  marginPct: p.marginPct,
});
