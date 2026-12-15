import { Suspense } from "react";
import type { Metadata } from "next";

import { PayrollBoard } from "./_components/payroll-board";
import { PageSkeleton, RequirePermission } from "../_components/require-permission";
import { RequireFeature } from "../_components/require-feature";
import { PageHeader } from "@/components/kit";
import { requireUser } from "@/lib/auth/current-user";
import { can } from "@/lib/auth/permissions";
import { listRuns } from "@/lib/payroll/service";
import { loadEmployees, requestToday } from "@/lib/page-data";

export const metadata: Metadata = { title: "Payroll" };

export default function PayrollPage() {
  return (
    <RequirePermission permission="payroll.read">
      <RequireFeature feature="payroll">
        <PageHeader
          help="/payroll"
          title="Payroll"
          description="Each month's pay, worked out from attendance, batches and advances."
        />
        <Suspense fallback={<PageSkeleton />}>
          <Payroll />
        </Suspense>
      </RequireFeature>
    </RequirePermission>
  );
}

async function Payroll() {
  const user = await requireUser();
  const now = await requestToday();
  const [runs, employees] = await Promise.all([listRuns(user.businessId), loadEmployees(user.businessId)]);
  return (
    <PayrollBoard
      runs={runs}
      hasPeople={employees.some((e) => e.status === "active")}
      today={now}
      canStart={can(user.role, "people.write")}
    />
  );
}
