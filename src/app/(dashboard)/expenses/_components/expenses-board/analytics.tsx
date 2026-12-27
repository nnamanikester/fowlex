"use client";

import { Clock, Plus, Receipt, TrendingUp, Wallet } from "lucide-react";

import { BudgetsPanel } from "../budget-bars";
import { RepeatsPanel } from "../repeats-panel";
import { BarList, StackChart } from "@/components/charts";
import { EmptyState, MetricCard, Panel } from "@/components/kit";
import { Button } from "@/components/ui/button";
import { type CategoryView, categoryName } from "@/lib/expenses/categories";
import { budgetRows } from "@/lib/expenses/budget";
import type { ExpenseView } from "@/lib/expenses/service";
import type { RecurringPage } from "@/lib/recurring/service";
import { formatNaira } from "@/lib/money";
import { expenseInsights } from "@/lib/expenses/insights";
import { delta } from "@/lib/analytics/change";

import { day, n, short } from "./helpers";

export function Analytics({
  insights: i,
  expenses,
  categories,
  recurring,
  today,
  canWrite,
  onOpen,
  onSpend,
}: {
  insights: ReturnType<typeof expenseInsights<ExpenseView>>;
  expenses: ExpenseView[];
  categories: CategoryView[];
  recurring: RecurringPage;
  today: string;
  canWrite: boolean;
  onOpen: (e: ExpenseView) => void;
  onSpend: () => void;
}) {
  if (!expenses.length)
    return (
      <>
        <Panel>
          <EmptyState
            icon={<Receipt />}
            title="No expenses yet"
            description="Record stock you buy and every other cost, paid or owed. Receipts are optional."
            action={
              canWrite ? (
                <Button size="sm" onClick={onSpend}>
                  <Plus /> Spend money
                </Button>
              ) : undefined
            }
          />
        </Panel>
        <RepeatsPanel recurring={recurring} categories={categories} canWrite={canWrite} />
      </>
    );
  const vs = "vs the period before";
  const budgets = budgetRows(categories, expenses, today.slice(0, 7));
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <MetricCard
          label="Spent"
          icon={<Receipt />}
          value={formatNaira(i.spentKobo)}
          delta={delta(i.spentKobo, i.previousKobo)}
          invert
          comparedTo={vs}
          hint={`${n(i.count)} expense${i.count === 1 ? "" : "s"}, approved`}
          spark={i.months.map((m) => i.series.reduce((s, x) => s + (m[x.key] ?? 0), 0))}
          href="/expenses?view=list"
          action="Open the expense list"
        />
        <MetricCard
          label="Owed"
          icon={<Wallet />}
          value={formatNaira(i.owedKobo)}
          hint={`${n(i.owedCount)} not paid yet${i.sendingKobo ? `, ${formatNaira(i.sendingKobo)} on its way` : ""}`}
          href="/expenses?view=list"
          action="Open the expense list"
        />
        <MetricCard
          label="At this pace"
          icon={<TrendingUp />}
          value={formatNaira(i.monthProjectedKobo)}
          delta={delta(i.monthProjectedKobo, i.lastMonthKobo)}
          invert
          comparedTo="vs last month"
          hint={`${formatNaira(i.monthSoFarKobo)} so far`}
          href="/expenses?view=list&period=month"
          action="Open this month's expenses"
        />
        <MetricCard
          label="Awaiting approval"
          icon={<Clock />}
          value={formatNaira(i.waitingKobo)}
          hint={i.waitingCount ? `${n(i.waitingCount)} not in the totals until approved` : "Nothing waiting"}
          href="/expenses?view=list"
          action="Open the expense list"
        />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title="Spend by category" description="Approved spending each month, by what it was for.">
          {i.series.length ? (
            <StackChart
              title="Spend by category, by month"
              data={i.months.map((m) => ({ ...m, label: short(m.month) }))}
              series={i.series}
            />
          ) : (
            <EmptyState title="Nothing spent" description="Nothing approved in this period." />
          )}
        </Panel>
        <Panel title="Categories" description="What the period's money went on, biggest first.">
          <BarList
            title="Spending by category"
            otherLabel="Everything else"
            items={i.categories.map((c) => ({ label: c.name, value: c.kobo }))}
          />
        </Panel>
      </div>

      <div className={budgets.length ? "grid gap-4 lg:grid-cols-2" : "grid gap-4"}>
        <BudgetsPanel rows={budgets} />
        <Panel
          title="Batch and shared costs"
          description={`${formatNaira(i.batchKobo)} charged to batches, ${formatNaira(i.sharedKobo)} shared across the farm.`}
        >
          <StackChart
            title="Batch and shared costs, by month"
            data={i.split.map((m) => ({ label: short(m.month), batch: m.batchKobo, shared: m.sharedKobo }))}
            series={[
              { key: "batch", label: "Charged to a batch" },
              { key: "shared", label: "Shared" },
            ]}
          />
        </Panel>
      </div>

      <Panel title="Largest expenses" description="The period's biggest, approved." flush>
        {i.largest.length ? (
          <ul className="divide-y divide-line">
            {i.largest.map((e) => (
              <li key={e.id}>
                <button
                  type="button"
                  onClick={() => onOpen(e)}
                  className="focus-ring flex w-full items-center gap-3 px-5 py-3 text-left hover:bg-surface-subtle"
                >
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-semibold text-fg">
                      {e.description || categoryName(categories, e.category)}
                    </span>
                    <span className="block truncate text-xs text-fg-muted">
                      {e.number} · {day(e.date)} · {categoryName(categories, e.category)}
                    </span>
                  </span>
                  <span className="num font-semibold text-fg">{formatNaira(e.amountKobo)}</span>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState title="Nothing spent" description="Nothing approved in this period." />
        )}
      </Panel>
      <RepeatsPanel recurring={recurring} categories={categories} canWrite={canWrite} />
    </div>
  );
}
