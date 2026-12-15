import { Suspense } from "react";
import type { Metadata } from "next";

import { ForecastsBoard } from "./_components/forecasts-board";
import { PageSkeleton, RequirePermission } from "../_components/require-permission";
import { RequireFeature } from "../_components/require-feature";
import { PageHeader } from "@/components/kit";
import { LinkButton } from "@/components/ui/button";
import { requireUser } from "@/lib/auth/current-user";
import { moneyScopeOf } from "@/lib/farms/service";
import { reportFarm } from "@/lib/reports/build";
import { costsByKind } from "@/lib/forecast/breakdown";
import { addMonths } from "@/lib/forecast/points";
import { batchProjections } from "@/lib/forecast/projections";
import { businessForecast } from "@/lib/forecast/series";
import { forecastAccuracy } from "@/lib/forecast/snapshots";
import { type Measure, MEASURES, readAhead } from "@/lib/forecast/view";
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
  const measure: Measure = MEASURES.includes(params.measure as Measure) ? (params.measure as Measure) : "revenue";
  const ahead = readAhead(params.ahead);
  const current = today.slice(0, 7);
  // The farm in view, or every farm (a business with one farm: the whole business).
  const scope = await moneyScopeOf(user);
  const [forecast, projections, costs, accuracy, farm] = await Promise.all([
    businessForecast(scope, today, ahead),
    batchProjections(scope, today),
    costsByKind(
      scope,
      Array.from({ length: 12 }, (_, i) => addMonths(current, i - 11)),
      today,
    ),
    forecastAccuracy(scope, today),
    reportFarm(scope),
  ]);
  return (
    <ForecastsBoard
      farm={farm}
      measure={measure}
      ahead={ahead}
      current={current}
      forecast={forecast}
      projections={projections}
      accuracy={accuracy}
      costs={costs.filter((m, i) => i === costs.length - 1 || forecast.history.some((h) => h.month === m.month))}
    />
  );
}
