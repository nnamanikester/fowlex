import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { RunDetail } from "../_components/run-detail";
import { PageSkeleton, RequirePermission } from "../../_components/require-permission";
import { RequireFeature } from "../../_components/require-feature";
import { requireUser } from "@/lib/auth/current-user";
import { can } from "@/lib/auth/permissions";
import { listExpenses } from "@/lib/expenses/service";
import { loadBatches, loadCategories, loadItems, loadSuppliers } from "@/lib/page-data";
import { getRun } from "@/lib/payroll/service";

export const metadata: Metadata = { title: "Pay" };

export default function RunPage({ params, searchParams }: PageProps<"/payroll/[id]">) {
  return (
    <RequirePermission permission="payroll.read">
      <RequireFeature feature="payroll">
        <Suspense fallback={<PageSkeleton />}>
          <Run params={params} searchParams={searchParams} />
        </Suspense>
      </RequireFeature>
    </RequirePermission>
  );
}

async function Run({ params, searchParams }: Pick<PageProps<"/payroll/[id]">, "params" | "searchParams">) {
  const user = await requireUser();
  const { id } = await params;
  const { pay } = await searchParams;
  const run = await getRun(user.businessId, id);
  if (!run) notFound();
  const showMoney = can(user.role, "expense.read");
  const mine = run.lines.map((l) => l.expense?.id).filter((id): id is string => !!id);
  const [payslips, suppliers, items, batches, categories] = showMoney
    ? await Promise.all([
        // The run's own pay expenses only.
        listExpenses(user.businessId, { ids: mine }),
        loadSuppliers(user.businessId),
        loadItems(user.farmId),
        loadBatches(user.farmId),
        loadCategories(user.businessId),
      ])
    : [[], [], [], [], []];
  return (
    <RunDetail
      run={run}
      payslips={payslips}
      context={{ suppliers, items, categories, batches: batches.map((b) => ({ id: b.id, code: b.code })) }}
      canAdjust={can(user.role, "people.write")}
      canApprove={can(user.role, "payroll.run")}
      canPay={can(user.role, "payout.send")}
      canMarkPaid={can(user.role, "expense.write")}
      ask={pay === "1"}
    />
  );
}
