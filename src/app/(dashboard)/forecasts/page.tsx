import { Suspense } from "react";
import type { Metadata } from "next";

import { ForecastsBoard } from "./_components/forecasts-board";
import { PageSkeleton, RequirePermission } from "../_components/require-permission";
import { PageHeader } from "@/components/kit";
import { LinkButton } from "@/components/ui/button";
import { requireUser } from "@/lib/auth/current-user";
import { costsByKind } from "@/lib/forecast/breakdown";
import { addMonths } from "@/lib/forecast/points";
import { batchProjections } from "@/lib/forecast/projections";
import { businessForecast } from "@/lib/forecast/series";
import { forecastAccuracy } from "@/lib/forecast/snapshots";
import { AHEAD, type Measure, MEASURES } from "@/lib/forecast/view";
import { requestToday } from "@/lib/page-data";

export const metadata: Metadata = { title: "Forecasts" };

export default function ForecastsPage({ searchParams }: PageProps<"/forecasts">) {
  return (
    <RequirePermission permission="finance.read">
      <PageHeader
        title="Forecasts"
        description="What the farm is likely to earn: from the batches growing now, and from the trend so far."
        actions={
          <LinkButton href="/forecasts/what-if" variant="secondary">
            What if…
          </LinkButton>
        }
      />
      <Suspense fallback={<PageSkeleton />}>
        <Forecasts searchParams={searchParams} />
      </Suspense>
    </RequirePermission>
  );
}

async function Forecasts({ searchParams }: Pick<PageProps<"/forecasts">, "searchParams">) {
  const params = await searchParams;
  const user = await requireUser();
  const today = await requestToday();
  const measure: Measure = MEASURES.includes(params.measure as Measure) ? (params.measure as Measure) : "revenue";
  const ahead = AHEAD.includes(Number(params.ahead) as (typeof AHEAD)[number]) ? Number(params.ahead) : 6;
  const current = today.slice(0, 7);
  const [forecast, projections, costs, accuracy] = await Promise.all([
    businessForecast(user.farmId, today, ahead),
    batchProjections(user.farmId, today),
    costsByKind(
      user.farmId,
      Array.from({ length: 12 }, (_, i) => addMonths(current, i - 11)),
      today,
    ),
    forecastAccuracy(user.farmId, today),
  ]);
  return (
    <ForecastsBoard
      measure={measure}
      ahead={ahead}
      forecast={forecast}
      projections={projections}
      accuracy={accuracy}
      costs={costs.filter((m, i) => i === costs.length - 1 || forecast.history.some((h) => h.month === m.month))}
    />
  );
}
