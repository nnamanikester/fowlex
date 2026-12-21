import { Suspense } from "react";
import type { Metadata } from "next";

import { PayrollBoard } from "./_components/payroll-board";
import { PageSkeleton, RequirePermission } from "../_components/require-permission";
import { RequireFeature } from "../_components/require-feature";
import { PageHeader } from "@/components/kit";
import { requireUser } from "@/lib/auth/current-user";
import { can } from "@/lib/auth/permissions";
import { listRuns, startablePeriods } from "@/lib/payroll/service";
import { requestToday } from "@/lib/page-data";
import { pageOfQuery } from "@/lib/paging";
import { peopleSummary } from "@/lib/people/service";

export const metadata: Metadata = { title: "Payroll" };

export default function PayrollPage({ searchParams }: PageProps<"/payroll">) {
  return (
    <RequirePermission permission="payroll.read">
      <RequireFeature feature="payroll">
        <PageHeader
          help="/payroll"
          title="Payroll"
          description="Each month's pay, worked out from attendance, batches and advances."
        />
        <Suspense fallback={<PageSkeleton />}>
          <Payroll searchParams={searchParams} />
        </Suspense>
      </RequireFeature>
    </RequirePermission>
  );
}

async function Payroll({ searchParams }: Pick<PageProps<"/payroll">, "searchParams">) {
  const query = await searchParams;
  const user = await requireUser();
  const now = await requestToday();
  const [runs, startable, people] = await Promise.all([
    listRuns(user.businessId, pageOfQuery(query)),
    startablePeriods(user.businessId, now),
    peopleSummary(user.businessId),
  ]);
  return (
    <PayrollBoard
      runs={runs}
      startable={startable}
      hasPeople={people.working > 0}
      canStart={can(user.role, "people.write")}
    />
  );
}
