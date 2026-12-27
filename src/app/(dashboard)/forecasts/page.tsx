import { Suspense } from "react";
import type { Metadata } from "next";

import { ForecastsPart } from "./_components/forecasts-part";
import { PageSkeleton, RequirePermission } from "../_components/require-permission";
import { RequireFeature } from "../_components/require-feature";
import { PageHeader, Part } from "@/components/kit";
import { LinkButton } from "@/components/ui/button";
import { requireUser } from "@/lib/auth/current-user";
import { requestToday } from "@/lib/page-data";

export const metadata: Metadata = { title: "Forecasts" };

export default function ForecastsPage({ searchParams }: PageProps<"/forecasts">) {
  return (
    <RequirePermission permission="finance.read">
      <RequireFeature feature="analytics">
        <PageHeader
          help="/forecasts"
          title="Forecasts"
          description="What the farm in view (or every farm) is likely to earn: from the batches growing now, and from the trend so far."
          actions={
            <LinkButton href="/forecasts/what-if" variant="secondary">
              What if…
            </LinkButton>
          }
        />
        <Suspense fallback={<PageSkeleton />}>
          <Forecasts searchParams={searchParams} />
        </Suspense>
      </RequireFeature>
    </RequirePermission>
  );
}

async function Forecasts({ searchParams }: Pick<PageProps<"/forecasts">, "searchParams">) {
  const params = await searchParams;
  const user = await requireUser();
  const today = await requestToday();
  return (
    <Part fallback={<PageSkeleton title={false} chart />} label="The forecasts">
      <ForecastsPart user={user} today={today} params={params} />
    </Part>
  );
}
