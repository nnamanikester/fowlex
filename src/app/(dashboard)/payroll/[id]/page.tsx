import { Suspense } from "react";
import type { Metadata } from "next";

import { RunPart } from "../_components/payroll-parts";
import { DetailSkeleton, Part } from "@/components/kit";
import { RequirePermission } from "../../_components/require-permission";
import { RequireFeature } from "../../_components/require-feature";
import { requireUser } from "@/lib/auth/current-user";

export const metadata: Metadata = { title: "Pay" };

export default function RunPage({ params, searchParams }: PageProps<"/payroll/[id]">) {
  return (
    <RequirePermission permission="payroll.read">
      <RequireFeature feature="payroll">
        <Suspense fallback={<DetailSkeleton />}>
          <Run params={params} searchParams={searchParams} />
        </Suspense>
      </RequireFeature>
    </RequirePermission>
  );
}

async function Run({ params, searchParams }: Pick<PageProps<"/payroll/[id]">, "params" | "searchParams">) {
  const user = await requireUser();
  const { id } = await params;
  const { pay } = await searchParams;
  return (
    <Part fallback={<DetailSkeleton />} label="This pay run">
      <RunPart user={user} id={id} pay={pay === "1"} />
    </Part>
  );
}
