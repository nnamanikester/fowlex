"use client";

import { Plus } from "lucide-react";

import { NO_REPEATS } from "../repeats-panel";
import { PeriodPicker, type View } from "@/components/analytics";
import { Fab } from "@/components/kit";
import { Button } from "@/components/ui/button";
import type { ExpensePage, ExpenseView } from "@/lib/expenses/service";
import type { RecurringPage } from "@/lib/recurring/service";
import { expenseInsights } from "@/lib/expenses/insights";
import { type PeriodRange } from "@/lib/analytics/period";
import { useAnalyticsView } from "@/components/analytics/use-analytics-view";

import { Analytics } from "./analytics";
import { ApprovalQueue } from "./approval-queue";
import { ExpenseTable } from "./expense-table";
import { type SpendProps, useSpending } from "./use-spending";
import { WaitingExpenses } from "./waiting-expenses";

/**
 * Expenses: first what the farm spends (against the period before, what's owed and waiting, this
 * month at its pace, by category month by month, against budgets, batch and shared costs, and the
 * biggest), then the period's expenses a page at a time in a table to search, filter, sort and export.
 */
export function ExpensesBoard({
  list,
  counted,
  waiting,
  recurring = NO_REPEATS,
  open,
  payNow = false,
  spendForBatch,
  period,
  view,
  ...props
}: SpendProps & {
  /** A page of the period's expenses, as the address's filters ask. */
  list: ExpensePage;
  /** What the analytics count (`expensesForInsights`): empty when the list is shown. */
  counted: ExpenseView[];
  /** Waiting for an owner's approval, whatever their day. */
  waiting: ExpenseView[];
  recurring?: RecurringPage;
  /** Opens this expense (a link from a batch or elsewhere). */
  open?: ExpenseView | null;
  /** And goes straight to paying it (after booking chicks to pay through Paystack). */
  payNow?: boolean;
  /** Opens Spend money charged to this batch. */
  spendForBatch?: string;
  period: PeriodRange;
  view: View;
}) {
  // Without analytics in the plan, the list is the page.
  view = useAnalyticsView(view);
  const { categories } = props;
  const { spend, show, sheets } = useSpending(props, {
    open: open ?? null,
    pay: payNow,
    spend: spendForBatch ? { kind: "other", batchId: spendForBatch } : null,
  });
  const insights = expenseInsights(counted, categories, period, props.today);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <PeriodPicker period={period} />
        <div className="flex items-center gap-3">
          {props.canWrite && (
            <Button size="sm" className="hidden lg:inline-flex" onClick={() => spend({})}>
              <Plus /> Spend money
            </Button>
          )}
        </div>
      </div>

      {props.canApprove && waiting.length > 0 && (
        <ApprovalQueue expenses={waiting} categories={categories} onReview={show} />
      )}

      {/* Spent on this phone with no signal: shown on either view until it's sent. */}
      <WaitingExpenses />

      {view === "analytics" ? (
        <Analytics
          insights={insights}
          expenses={counted}
          categories={categories}
          recurring={recurring}
          today={props.today}
          canWrite={props.canWrite}
          onOpen={show}
          onSpend={() => spend({})}
        />
      ) : (
        <ExpenseTable list={list} props={props} onOpen={show} onSpend={() => spend({})} />
      )}
      {props.canWrite && <Fab label="Spend money" icon={<Plus />} onClick={() => spend({})} />}
      {sheets}
    </div>
  );
}
