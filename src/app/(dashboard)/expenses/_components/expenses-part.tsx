import { ExpensesBoard } from "./expenses-board";
import { ExpensesTabs } from "./expenses-tabs";
import { readView } from "@/components/analytics";
import { readRange } from "@/lib/analytics/period";
import { can } from "@/lib/auth/permissions";
import { listIncubators } from "@/lib/hatchery/service";
import { EXPENSE_SHOWS, expensesForInsights, getExpense, pageExpenses } from "@/lib/expenses/service";
import { loadBatches, loadCategories, loadItems, loadRecurring, loadSuppliers } from "@/lib/page-data";
import { EXPENSE_SORTS } from "@/lib/expenses/rules";
import { oneParam, PAGE_MAX, PAGE_SIZE, pageParam, sortParam } from "@/lib/paging";
import type { CurrentUser } from "@/lib/auth/current-user";

/**
 * The expenses (a part, 17.8): the tabs and the board, its analytics or a page of the list, with what
 * spending chooses from.
 */
export async function ExpensesPart({
  user,
  now,
  params,
}: {
  user: CurrentUser;
  now: string;
  params: Record<string, string | string[] | undefined>;
}) {
  const one = oneParam;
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
