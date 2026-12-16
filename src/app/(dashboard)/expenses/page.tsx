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
import {
  loadBatches,
  loadCategories,
  loadExpenses,
  loadItems,
  loadRecurring,
  loadSuppliers,
  requestToday,
} from "@/lib/page-data";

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
  const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : undefined);
  const user = await requireUser();
  const now = await requestToday();
  const [expenses, suppliers, items, batches, categories, recurring, incubators] = await Promise.all([
    loadExpenses(user.businessId),
    loadSuppliers(user.businessId),
    loadItems(user.farmId),
    loadBatches(user.farmId),
    loadCategories(user.businessId),
    loadRecurring(user.businessId),
    listIncubators(user.farmId),
  ]);
  const view = readView(params.view);
  return (
    <>
      <ExpensesTabs current={view} query={params} />
      <ExpensesBoard
        period={readRange(params, now)}
        view={view}
        expenses={expenses}
        recurring={recurring}
        openId={one(params.open)}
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
