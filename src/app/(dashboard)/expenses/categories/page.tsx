import { Suspense } from "react";
import type { Metadata } from "next";

import { CategoriesPart } from "./_components/categories-part";
import { PageSkeleton, RequirePermission } from "../../_components/require-permission";
import { ExpensesTabs } from "../_components/expenses-tabs";
import { PageHeader, Part, TableSkeleton } from "@/components/kit";
import { requireUser } from "@/lib/auth/current-user";
import { requestToday } from "@/lib/page-data";

export const metadata: Metadata = { title: "Expense categories" };

export default function CategoriesPage() {
  return (
    <RequirePermission permission="expense.read">
      <PageHeader title="Expenses" description="What the farm spends on, and how much each month should take." />
      <ExpensesTabs current="categories" />
      <Suspense fallback={<PageSkeleton />}>
        <Categories />
      </Suspense>
    </RequirePermission>
  );
}

async function Categories() {
  const user = await requireUser();
  const now = await requestToday();
  return (
    <Part fallback={<TableSkeleton rows={6} />} label="The categories">
      <CategoriesPart user={user} now={now} />
    </Part>
  );
}
