import { Suspense } from "react";
import { ScanSearch } from "lucide-react";
import type { Metadata } from "next";

import { ExpensesBoard } from "./_components/expenses-board";
import { ExpensesTabs } from "./_components/expenses-tabs";
import { PageSkeleton, RequirePermission } from "../_components/require-permission";
import { readView } from "@/components/analytics";
import { PageHeader } from "@/components/kit";
import { LinkButton } from "@/components/ui/button";
import { readRange } from "@/lib/analytics/period";
import { requireUser } from "@/lib/auth/current-user";
import { can } from "@/lib/auth/permissions";
import { listIncubators } from "@/lib/hatchery/service";
import { EXPENSE_SHOWS, expensesForInsights, getExpense, pageExpenses } from "@/lib/expenses/service";
import { loadBatches, loadCategories, loadItems, loadRecurring, loadSuppliers, requestToday } from "@/lib/page-data";
import { EXPENSE_SORTS } from "@/lib/expenses/rules";
import { oneParam, PAGE_MAX, PAGE_SIZE, pageParam, sortParam } from "@/lib/paging";

export const metadata: Metadata = { title: "Expenses" };

export default function ExpensesPage({ searchParams }: PageProps<"/expenses">) {
  return (
    <RequirePermission permission="expense.read">
      <PageHeader
        help="/expenses"
        title="Expenses"
        description="What the farm spends and on what, against budgets and the period before: then every expense."
        actions={
          <LinkButton href="/expenses/check" variant="secondary" size="sm">
            <ScanSearch /> Money check
          </LinkButton>
        }
      />
      <Suspense fallback={<PageSkeleton />}>
        <Expenses searchParams={searchParams} />
      </Suspense>
    </RequirePermission>
  );
}

async function Expenses({ searchParams }: Pick<PageProps<"/expenses">, "searchParams">) {
  const params = await searchParams;
  const one = oneParam;
  const user = await requireUser();
  const now = await requestToday();
  const view = readView(params.view);
  const period = readRange(params, now);
  const show = one(params.show);
  const openId = one(params.open);
  const canApprove = can(user.role, "expense.approve");
  const [list, counted, waiting, open, suppliers, items, batches, categories, recurring, incubators] =
    await Promise.all([
      pageExpenses(
        user.businessId,
        {
          from: period.from,
          to: period.to,
          show: EXPENSE_SHOWS.find((s) => s === show),
          category: one(params.category),
          batch: one(params.inBatch),
          farm: one(params.farm),
          q: one(params.q),
          sort: sortParam(params.sort, params.dir, EXPENSE_SORTS),
        },
        { page: pageParam(params.page), size: PAGE_SIZE },
      ),
      // The analytics count the period and what's still owed, not every expense ever.
      view === "analytics" ? expensesForInsights(user.businessId, period, now) : [],
      canApprove ? pageExpenses(user.businessId, { show: "waiting" }, { page: 1, size: PAGE_MAX }) : null,
      // An expense opened from a link is found on its own, wherever it is in the list.
      openId ? getExpense(user.businessId, openId) : null,
      loadSuppliers(user.businessId),
      loadItems(user.farmId),
      loadBatches(user.farmId),
      loadCategories(user.businessId),
      loadRecurring(user.businessId),
      listIncubators(user.farmId),
    ]);
  return (
    <>
      <ExpensesTabs current={view} query={params} />
      <ExpensesBoard
        period={period}
        view={view}
        list={list}
        counted={counted}
        waiting={waiting?.rows ?? []}
        recurring={recurring}
        open={open}
        payNow={one(params.pay) === "1"}
        spendForBatch={one(params.spend) ? (one(params.batch) ?? "") : undefined}
        categories={categories}
        suppliers={suppliers}
        items={items}
        batches={batches.filter((b) => b.phase !== "closed").map((b) => ({ id: b.id, code: b.code }))}
        allBatches={batches.map((b) => ({ id: b.id, code: b.code }))}
        hatchery={incubators.length > 0}
        today={now}
        canWrite={can(user.role, "expense.write")}
        canPay={can(user.role, "payout.send")}
        canApprove={can(user.role, "expense.approve")}
      />
    </>
  );
}
