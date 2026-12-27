import { Suspense } from "react";
import type { Metadata } from "next";

import { RunsPart } from "./_components/payroll-parts";
import { PageSkeleton, RequirePermission } from "../_components/require-permission";
import { RequireFeature } from "../_components/require-feature";
import { PageHeader, Part } from "@/components/kit";
import { requireUser } from "@/lib/auth/current-user";
import { requestToday } from "@/lib/page-data";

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
        <Suspense fallback={<PageSkeleton title={false} />}>
          <Payroll searchParams={searchParams} />
        </Suspense>
      </RequireFeature>
    </RequirePermission>
  );
}

async function Payroll({ searchParams }: Pick<PageProps<"/payroll">, "searchParams">) {
  const query = await searchParams;
  const user = await requireUser();
  const today = await requestToday();
  return (
    <Part fallback={<PageSkeleton title={false} cards={0} />} label="The pay runs">
      <RunsPart user={user} today={today} query={query} />
    </Part>
  );
}
