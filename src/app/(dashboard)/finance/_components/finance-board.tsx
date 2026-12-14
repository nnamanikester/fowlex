"use client";

import Link from "next/link";
import { ArrowDownLeft, ArrowUpRight, Percent, Receipt, TrendingUp, Wallet } from "lucide-react";

import { PeriodPicker } from "@/components/analytics";
import { BreakdownBar, ForecastChart, StackChart, TrendChart } from "@/components/charts";
import { EmptyState, MetricCard, Panel } from "@/components/kit";
import { delta, pointsDelta } from "@/lib/analytics/change";
import { type DayRange, periodWords } from "@/lib/analytics/period";
import { formatRange } from "@/lib/dates";
import type { FinanceAnalytics } from "@/lib/finance/analytics";
import { COST_KIND_LABELS, COST_KINDS } from "@/lib/finance/kinds";
import { AGING_BANDS, AGING_LABELS } from "@/lib/statements/rules";
import { formatNaira } from "@/lib/money";
import { Figure, margin } from "../../reports/_components/reports-board";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const short = (month: string) => `${MONTHS[Number(month.slice(5, 7)) - 1]} ${month.slice(2, 4)}`;

/**
 * The farm's money for a period: profit and loss and cash against the period before, each month's
 * profit and loss and cash, where the money goes, the Paystack balance month by month, who owes
 * the farm and whom it owes, and the cash the next three months are likely to bring. With one farm
 * in view, profit and loss and costs are that farm's; money in and out, the Paystack balance and
 * money owed are the whole business's, and the page says so.
 */
export function FinanceBoard({
  data,
  asked = null,
  farmName = null,
}: {
  data: FinanceAnalytics;
  /** The days chosen, when they had to be widened to whole months. */
  asked?: DayRange | null;
  /** The farm in view; null for the whole business. */
  farmName?: string | null;
}) {
  // Cash moves through the business's accounts, whichever farm is in view.
  const business = (words: string) => (farmName ? `Whole business: ${words.toLowerCase()}` : words);
  const { pnl, previousPnl: was, cashTotals: cash, previousCash: cashWas } = data;
  const vs = `vs the ${data.period.period === "month" ? "same days last month" : "period before"}`;
  const net = cash.inKobo - cash.outKobo;
  const cashed = data.cash.some((m) => m.inKobo || m.outKobo);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <PeriodPicker period={asked ? { ...data.period, ...asked } : data.period} />
        {asked && (
          <p className="text-sm text-fg-muted">
            Money is counted in whole months, so this is {formatRange(data.period)}.
          </p>
        )}
      </div>
      {farmName && (
        <p className="text-sm text-fg-muted">
          Profit, costs and where the money goes are {farmName}&apos;s, with its share of the costs every farm shares.
          Money in and out, the Paystack balance and money owed are the whole business&apos;s.
        </p>
      )}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
        <MetricCard
          label="Income"
          icon={<TrendingUp />}
          value={<Figure kobo={pnl.incomeKobo} />}
          valueText={formatNaira(pnl.incomeKobo)}
          delta={delta(pnl.incomeKobo, was.incomeKobo)}
          comparedTo={vs}
          spark={data.months.map((m) => m.incomeKobo)}
          href="/reports"
          action="Open reports"
        />
        <MetricCard
          label="Costs"
          icon={<Receipt />}
          value={<Figure kobo={pnl.costKobo} />}
          valueText={formatNaira(pnl.costKobo)}
          delta={delta(pnl.costKobo, was.costKobo)}
          invert
          comparedTo={vs}
          spark={data.months.map((m) => m.costKobo)}
          href="/expenses"
          action="Open expenses"
        />
        <MetricCard
          label="Net profit"
          icon={<Wallet />}
          value={<Figure kobo={pnl.profitKobo} />}
          valueText={formatNaira(pnl.profitKobo)}
          delta={delta(pnl.profitKobo, was.profitKobo)}
          comparedTo={vs}
          hint={`Margin ${margin(pnl)}`}
          spark={data.months.map((m) => m.profitKobo)}
          href="/reports"
          action="Open reports"
        />
        <MetricCard
          label="Money in"
          icon={<ArrowDownLeft />}
          value={<Figure kobo={cash.inKobo} />}
          valueText={formatNaira(cash.inKobo)}
          delta={delta(cash.inKobo, cashWas.inKobo)}
          comparedTo={vs}
          hint={business("What customers paid")}
          spark={data.cash.map((m) => m.inKobo)}
          href="/invoices"
          action="Open invoices"
        />
        <MetricCard
          label="Money out"
          icon={<ArrowUpRight />}
          value={<Figure kobo={cash.outKobo} />}
          valueText={formatNaira(cash.outKobo)}
          delta={delta(cash.outKobo, cashWas.outKobo)}
          invert
          comparedTo={vs}
          hint={business("Expenses paid")}
          spark={data.cash.map((m) => m.outKobo)}
          href="/expenses"
          action="Open expenses"
        />
        <MetricCard
          label="Margin"
          icon={<Percent />}
          value={margin(pnl)}
          delta={pointsDelta(pnl.marginPct, was.marginPct)}
          comparedTo={vs}
          hint={`Net cash ${formatNaira(net)}`}
          href="/reports"
          action="Open reports"
        />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title="Profit and loss" description="Income and costs each month, as invoiced; this month so far.">
          <TrendChart
            title="Income, costs and profit by month"
            data={data.months.map((m) => ({
              label: short(m.month),
              income: m.incomeKobo,
              costs: m.costKobo,
              profit: m.profitKobo,
            }))}
            series={[
              { key: "income", label: "Income" },
              { key: "costs", label: "Costs" },
              { key: "profit", label: "Profit" },
            ]}
          />
        </Panel>
        <Panel
          title="Money in and out"
          description={business("What customers paid, and expenses paid, by the day the money moved.")}
        >
          {cashed ? (
            <TrendChart
              title="Money in and out by month"
              data={data.cash.map((m) => ({ label: short(m.month), in: m.inKobo, out: m.outKobo }))}
              series={[
                { key: "in", label: "Money in" },
                { key: "out", label: "Money out" },
              ]}
            />
          ) : (
            <EmptyState title="No money moved yet" description="Payments and paid expenses show here." />
          )}
        </Panel>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title="Where the money goes" description="The period's costs by kind; they add up to its costs.">
          <BreakdownBar
            title={`Costs by kind, ${periodWords(asked ? { ...data.period, ...asked } : data.period)}`}
            parts={[
              ...COST_KINDS.map((k) => ({
                label: COST_KIND_LABELS[k],
                value: data.costs.reduce((n, m) => n + m[k], 0),
              })),
              { label: "Shared costs", value: data.costs.reduce((n, m) => n + m.sharedKobo, 0) },
            ]}
          />
        </Panel>
        <Panel
          title="Cash ahead"
          description={business(
            data.cashAhead.method
              ? `Net cash each month, and the next three by the trend.${data.cashAhead.lowConfidence ? " A rough guide until there are six months behind it." : ""}`
              : "Once money has moved, the next three months show here.",
          )}
        >
          {data.cashAhead.method ? (
            <ForecastChart
              title="Net cash by month, and the next three"
              measure="Net cash"
              data={data.cashAhead.points.map((p) => ({
                label: short(p.month),
                actual: p.actualKobo,
                forecast: p.forecastKobo,
                low: p.lowKobo,
                high: p.highKobo,
              }))}
            />
          ) : (
            <EmptyState title="Nothing to carry on yet" description="Payments and paid expenses make the trend." />
          )}
        </Panel>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Panel
          title="Who owes the farm"
          description={business(`${formatNaira(data.receivables.totalKobo)} unpaid on invoices, by days past due.`)}
          actions={
            <Link href="/reports?report=aging" className="focus-ring rounded-md text-sm font-semibold text-brand-fg">
              Aging report
            </Link>
          }
        >
          <BreakdownBar
            title="Money owed to the farm, by days past due"
            parts={AGING_BANDS.map((b) => ({ label: AGING_LABELS[b], value: data.receivables.bands[b] }))}
          />
        </Panel>
        <Panel
          title="What the farm owes"
          description={business(`${formatNaira(data.payables.totalKobo)} unpaid on expenses, by days since the bill.`)}
        >
          <BreakdownBar
            title="Money the farm owes, by days since the bill"
            parts={AGING_BANDS.map((b) => ({ label: AGING_LABELS[b], value: data.payables.bands[b] }))}
          />
        </Panel>
      </div>

      {data.book && (
        <Panel
          title="Paystack balance"
          description={business("What came in and went out each month; the difference is the change in the balance.")}
          actions={
            <Link href="/balance" className="focus-ring rounded-md text-sm font-semibold text-brand-fg">
              Balance book
            </Link>
          }
          flush
        >
          <div className="space-y-4 p-5">
            <StackChart
              title="Paystack money in and out by month"
              data={data.book.map((m) => ({ label: short(m.month), in: m.inKobo, out: m.outKobo }))}
              series={[
                { key: "in", label: "In" },
                { key: "out", label: "Out" },
              ]}
            />
          </div>
          <div className="overflow-x-auto border-t border-line">
            <table className="w-full text-sm">
              <caption className="sr-only">Paystack balance by month</caption>
              <thead className="bg-surface-subtle text-xs font-semibold text-fg-muted">
                <tr>
                  <th className="px-5 py-2.5 text-left">Month</th>
                  <th className="px-3 py-2.5 text-right">In</th>
                  <th className="px-3 py-2.5 text-right">Out</th>
                  <th className="px-3 py-2.5 text-right">Change</th>
                  <th className="px-5 py-2.5 text-right">Balance</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {data.book.map((m) => (
                  <tr key={m.month}>
                    <th scope="row" className="px-5 py-2.5 text-left font-medium text-fg">
                      {short(m.month)}
                    </th>
                    <td className="num px-3 py-2.5 text-right">{formatNaira(m.inKobo)}</td>
                    <td className="num px-3 py-2.5 text-right">{formatNaira(m.outKobo)}</td>
                    <td className="num px-3 py-2.5 text-right">{formatNaira(m.inKobo - m.outKobo)}</td>
                    <td className="num px-5 py-2.5 text-right font-semibold">{formatNaira(m.balanceKobo)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>
      )}
    </div>
  );
}
