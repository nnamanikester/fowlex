import { Suspense } from "react";
import type { Metadata } from "next";

import { CustomersBoard } from "./_components/customers-board";
import { PageSkeleton, RequirePermission } from "../_components/require-permission";
import { readView } from "@/components/analytics";
import { PageHeader } from "@/components/kit";
import { requireUser } from "@/lib/auth/current-user";
import { can } from "@/lib/auth/permissions";
import { periodRange, readPeriod } from "@/lib/analytics/period";
import { customerAnalytics } from "@/lib/customers/analytics";
import { requestToday } from "@/lib/page-data";
import { readSettings } from "@/lib/settings/service";

export const metadata: Metadata = { title: "Customers" };

export default function CustomersPage({ searchParams }: PageProps<"/customers">) {
  return (
    <RequirePermission permission="customer.read">
      <PageHeader
        title="Customers"
        description="Who buys, how much and how often, how fast they pay and who owes: then every customer."
      />
      <Suspense fallback={<PageSkeleton />}>
        <Customers searchParams={searchParams} />
      </Suspense>
    </RequirePermission>
  );
}

async function Customers({ searchParams }: Pick<PageProps<"/customers">, "searchParams">) {
  const query = await searchParams;
  const user = await requireUser();
  const today = await requestToday();
  const period = periodRange(readPeriod(query.period), today);
  const [data, settings] = await Promise.all([
    customerAnalytics(user.farmId, period, today),
    readSettings(user.farmId),
  ]);
  return (
    <CustomersBoard
      data={data}
      period={period}
      view={readView(query.view)}
      query={query}
      defaultTermsDays={settings.paymentTermsDays}
      canWrite={can(user.role, "customer.write")}
      seesMoney={can(user.role, "invoice.read")}
    />
  );
}
