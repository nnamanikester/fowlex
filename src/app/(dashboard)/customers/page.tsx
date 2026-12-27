import { Suspense } from "react";
import type { Metadata } from "next";

import { CustomersPart } from "./_components/customers-part";
import { PageSkeleton, RequirePermission } from "../_components/require-permission";
import { PageHeader, Part } from "@/components/kit";
import { requireUser } from "@/lib/auth/current-user";
import { requestToday } from "@/lib/page-data";

export const metadata: Metadata = { title: "Customers" };

export default function CustomersPage({ searchParams }: PageProps<"/customers">) {
  return (
    <RequirePermission permission="customer.read">
      <PageHeader
        help="/customers"
        title="Customers"
        description="Who buys, how much and how often, how fast they pay and who owes: then every customer."
      />
      <Suspense fallback={<PageSkeleton title={false} />}>
        <Customers searchParams={searchParams} />
      </Suspense>
    </RequirePermission>
  );
}

async function Customers({ searchParams }: Pick<PageProps<"/customers">, "searchParams">) {
  const query = await searchParams;
  const user = await requireUser();
  const today = await requestToday();
  return (
    <Part fallback={<PageSkeleton title={false} />} label="The customers">
      <CustomersPart user={user} today={today} query={query} />
    </Part>
  );
}
