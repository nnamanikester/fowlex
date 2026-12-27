import { Suspense } from "react";
import { ScanSearch } from "lucide-react";
import type { Metadata } from "next";

import { ExpensesPart } from "./_components/expenses-part";
import { PageSkeleton, RequirePermission } from "../_components/require-permission";
import { PageHeader, Part } from "@/components/kit";
import { LinkButton } from "@/components/ui/button";
import { requireUser } from "@/lib/auth/current-user";
import { requestToday } from "@/lib/page-data";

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
  const user = await requireUser();
  const now = await requestToday();
  return (
    <Part fallback={<PageSkeleton title={false} />} label="The expenses">
      <ExpensesPart user={user} now={now} params={params} />
    </Part>
  );
}
