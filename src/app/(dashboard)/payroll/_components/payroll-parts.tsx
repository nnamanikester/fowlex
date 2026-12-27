import { notFound } from "next/navigation";

import { RunOnPhone, RunsOnPhone } from "./payroll-on-phone";
import type { CurrentUser } from "@/lib/auth/current-user";
import { can } from "@/lib/auth/permissions";
import { listExpenses } from "@/lib/expenses/service";
import { loadBatches, loadCategories, loadItems, loadSuppliers } from "@/lib/page-data";
import { pageOfQuery } from "@/lib/paging";
import { getRun, listRuns, startablePeriods } from "@/lib/payroll/service";
import { peopleSummary } from "@/lib/people/service";

/** Payroll's runs, with the months a run can start for (a part, 17.9). */
export async function RunsPart({
  user,
  today,
  query,
}: {
  user: CurrentUser;
  today: string;
  query: Record<string, string | string[] | undefined>;
}) {
  const [runs, startable, people] = await Promise.all([
    listRuns(user.businessId, pageOfQuery(query)),
    startablePeriods(user.businessId, today),
    peopleSummary(user.businessId),
  ]);
  return (
    <RunsOnPhone
      at={new Date().toISOString()}
      runs={runs}
      startable={startable}
      hasPeople={people.working > 0}
      canStart={can(user.role, "people.write")}
    />
  );
}

/** One run (a part, 17.9): its lines, and its payslips for those who see money. Not found when missing. */
export async function RunPart({ user, id, pay }: { user: CurrentUser; id: string; pay: boolean }) {
  const run = await getRun(user.businessId, id);
  if (!run) notFound();
  const showMoney = can(user.role, "expense.read");
  const mine = run.lines.map((l) => l.expense?.id).filter((x): x is string => !!x);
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
    <RunOnPhone
      at={new Date().toISOString()}
      run={run}
      payslips={payslips}
      context={{ suppliers, items, categories, batches: batches.map((b) => ({ id: b.id, code: b.code })) }}
      canAdjust={can(user.role, "people.write")}
      canApprove={can(user.role, "payroll.run")}
      canPay={can(user.role, "payout.send")}
      canMarkPaid={can(user.role, "expense.write")}
      ask={pay}
    />
  );
}
