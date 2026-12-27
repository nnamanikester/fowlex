import { notFound } from "next/navigation";

import { EmployeeDetail } from "./employee-detail";
import type { CurrentUser } from "@/lib/auth/current-user";
import { can } from "@/lib/auth/permissions";
import { loadBatches } from "@/lib/page-data";
import { pageOfQuery } from "@/lib/paging";
import { listPayslips } from "@/lib/payroll/payslips";
import { advanceBalances, listAdvances } from "@/lib/people/advances";
import { getEmployee } from "@/lib/people/service";

/** One person (a part, 17.9): who they are, their advances and payslips. Not found when missing. */
export async function PersonPart({
  user,
  id,
  today,
  query,
}: {
  user: CurrentUser;
  id: string;
  today: string;
  query: Record<string, string | string[] | undefined>;
}) {
  const [employee, batches, advances, owing, payslips] = await Promise.all([
    getEmployee(user.businessId, id),
    loadBatches(user.farmId),
    listAdvances(user.businessId, pageOfQuery(query), { employeeId: id }),
    advanceBalances(user.businessId, [id]),
    can(user.role, "payroll.read") ? listPayslips(user.businessId, id) : [],
  ]);
  if (!employee) notFound();
  return (
    <EmployeeDetail
      employee={employee}
      advances={advances}
      owing={owing[id] ?? 0}
      payslips={payslips}
      batches={batches
        .filter((b) => b.phase !== "closed" || employee.batchIds.includes(b.id))
        .map((b) => ({ id: b.id, code: b.code }))}
      today={today}
      canWrite={can(user.role, "people.write")}
      canInvite={can(user.role, "settings.manage")}
      canPay={can(user.role, "payout.send")}
    />
  );
}
