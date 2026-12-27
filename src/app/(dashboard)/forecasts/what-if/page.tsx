import { Suspense } from "react";
import type { Metadata } from "next";

import { PlannerPart } from "./_components/planner-part";
import { PageSkeleton, RequirePermission } from "../../_components/require-permission";
import { RequireFeature } from "../../_components/require-feature";
import { PageHeader, Part } from "@/components/kit";
import { LinkButton } from "@/components/ui/button";
import { requireUser } from "@/lib/auth/current-user";
import { requestToday } from "@/lib/page-data";

export const metadata: Metadata = { title: "What if" };

export default function WhatIfPage({ searchParams }: PageProps<"/forecasts/what-if">) {
  return (
    <RequirePermission permission="finance.read">
      <RequireFeature feature="what_if">
        <PageHeader
          title="What if"
          description="Try other chick and feed prices, death rates, selling prices and batches a month, and see what the farm in view (or every farm) would make."
          actions={
            <LinkButton href="/forecasts" variant="secondary">
              Forecasts
            </LinkButton>
          }
        />
        <Suspense fallback={<PageSkeleton />}>
          <Planner searchParams={searchParams} />
        </Suspense>
      </RequireFeature>
    </RequirePermission>
  );
}

async function Planner({ searchParams }: Pick<PageProps<"/forecasts/what-if">, "searchParams">) {
  const query = await searchParams;
  const user = await requireUser();
  const today = await requestToday();
  return (
    <Part fallback={<PageSkeleton title={false} chart />} label="The planner">
      <PlannerPart user={user} today={today} query={query} />
    </Part>
  );
}
