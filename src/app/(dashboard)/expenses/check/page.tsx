import { Suspense } from "react";
import type { Metadata } from "next";

import { MoneyCheck } from "./_components/money-check";
import { PageSkeleton, RequirePermission } from "../../_components/require-permission";
import { PageHeader } from "@/components/kit";
import { requireUser } from "@/lib/auth/current-user";
import { findGaps } from "@/lib/money-check/service";
import { loadCategories, requestToday } from "@/lib/page-data";

export const metadata: Metadata = { title: "Money check" };

export default function MoneyCheckPage() {
  return (
    <RequirePermission permission="expense.write">
      <PageHeader
        title="Money check"
        description="Everything on the farm that cost money but isn't in spending yet. Put each right, and the books add up."
      />
      <Suspense fallback={<PageSkeleton />}>
        <Check />
      </Suspense>
    </RequirePermission>
  );
}

async function Check() {
  const user = await requireUser();
  const now = await requestToday();
  const [gaps, categories] = await Promise.all([findGaps(user.farmId), loadCategories(user.farmId)]);
  return (
    <MoneyCheck
      gaps={gaps}
      today={now}
      categories={categories.filter((c) => !c.archived).map((c) => ({ key: c.key, name: c.name }))}
    />
  );
}
