import { Suspense } from "react";
import type { Metadata } from "next";

import { CheckPart } from "./_components/check-part";
import { PageSkeleton, RequirePermission } from "../../_components/require-permission";
import { ListCardSkeleton, PageHeader, Part } from "@/components/kit";
import { requireUser } from "@/lib/auth/current-user";
import { requestToday } from "@/lib/page-data";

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
  return (
    <Part fallback={<ListCardSkeleton rows={3} />} label="The money check">
      <CheckPart user={user} now={now} />
    </Part>
  );
}
