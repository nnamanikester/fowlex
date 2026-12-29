import { Suspense } from "react";
import type { Metadata } from "next";

import { SupplierPart } from "./_components/supplier-part";
import { RequirePermission } from "../../_components/require-permission";
import { DetailSkeleton, Part } from "@/components/kit";
import { requireUser } from "@/lib/auth/current-user";
import { requestToday } from "@/lib/page-data";

export const metadata: Metadata = { title: "Supplier" };

export default function SupplierPage({ params }: PageProps<"/suppliers/[id]">) {
  return (
    <RequirePermission permission="supplier.read">
      <Suspense fallback={<DetailSkeleton />}>
        <Supplier params={params} />
      </Suspense>
    </RequirePermission>
  );
}

async function Supplier({ params }: Pick<PageProps<"/suppliers/[id]">, "params">) {
  const user = await requireUser();
  const today = await requestToday();
  const { id } = await params;
  return (
    <Part fallback={<DetailSkeleton />} label="The supplier">
      <SupplierPart user={user} id={id} today={today} />
    </Part>
  );
}
