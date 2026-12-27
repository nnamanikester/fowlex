import { Suspense } from "react";
import type { Metadata } from "next";

import { SuppliersPart } from "./_components/suppliers-part";
import { PageSkeleton, RequirePermission } from "../_components/require-permission";
import { PageHeader, Part } from "@/components/kit";
import { requireUser } from "@/lib/auth/current-user";
import { requestToday } from "@/lib/page-data";

export const metadata: Metadata = { title: "Suppliers" };

export default function SuppliersPage({ searchParams }: PageProps<"/suppliers">) {
  return (
    <RequirePermission permission="supplier.read">
      <PageHeader
        help="/suppliers"
        title="Suppliers"
        description="What the farm buys and from whom, what it owes and what prices are doing: then every supplier."
      />
      <Suspense fallback={<PageSkeleton title={false} />}>
        <Suppliers searchParams={searchParams} />
      </Suspense>
    </RequirePermission>
  );
}

async function Suppliers({ searchParams }: Pick<PageProps<"/suppliers">, "searchParams">) {
  const query = await searchParams;
  const user = await requireUser();
  const today = await requestToday();
  return (
    <Part fallback={<PageSkeleton title={false} />} label="The suppliers">
      <SuppliersPart user={user} today={today} query={query} />
    </Part>
  );
}
