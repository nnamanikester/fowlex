import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { EmployeeDetail } from "./_components/employee-detail";
import { PageSkeleton, RequirePermission } from "../../_components/require-permission";
import { requireUser } from "@/lib/auth/current-user";
import { can } from "@/lib/auth/permissions";
import { loadBatches, requestToday } from "@/lib/page-data";
import { pageOfQuery } from "@/lib/paging";
import { listPayslips } from "@/lib/payroll/payslips";
import { advanceBalances, listAdvances } from "@/lib/people/advances";
import { getEmployee } from "@/lib/people/service";

export const metadata: Metadata = { title: "Person" };

export default function PersonPage({ params, searchParams }: PageProps<"/people/[id]">) {
  return (
    <RequirePermission permission="people.read">
      <Suspense fallback={<PageSkeleton />}>
        <Person params={params} searchParams={searchParams} />
      </Suspense>
    </RequirePermission>
  );
}

async function Person({ params, searchParams }: Pick<PageProps<"/people/[id]">, "params" | "searchParams">) {
  const user = await requireUser();
  const now = await requestToday();
  const { id } = await params;
  const query = await searchParams;
  const employee = await getEmployee(user.businessId, id);
  if (!employee) notFound();
  const [batches, advances, owing, payslips] = await Promise.all([
    loadBatches(user.farmId),
    listAdvances(user.businessId, pageOfQuery(query), { employeeId: id }),
    advanceBalances(user.businessId, [id]),
    can(user.role, "payroll.read") ? listPayslips(user.businessId, id) : [],
  ]);
  return (
    <EmployeeDetail
      employee={employee}
      advances={advances}
      owing={owing[id] ?? 0}
      payslips={payslips}
      batches={batches
        .filter((b) => b.phase !== "closed" || employee.batchIds.includes(b.id))
        .map((b) => ({ id: b.id, code: b.code }))}
      today={now}
      canWrite={can(user.role, "people.write")}
      canInvite={can(user.role, "settings.manage")}
      canPay={can(user.role, "payout.send")}
    />
  );
}
