import { Suspense } from "react";
import type { Metadata } from "next";

import { WhatIf } from "./_components/what-if";
import { PageSkeleton, RequirePermission } from "../../_components/require-permission";
import { RequireFeature } from "../../_components/require-feature";
import { PageHeader } from "@/components/kit";
import { LinkButton } from "@/components/ui/button";
import { requireUser } from "@/lib/auth/current-user";
import { plannerBaseline } from "@/lib/forecast/baseline";
import { addMonths } from "@/lib/forecast/points";
import { listScenarios, MAX_SCENARIOS } from "@/lib/forecast/scenarios";
import { businessForecast } from "@/lib/forecast/series";
import { moneyScopeOf } from "@/lib/farms/service";
import { requestToday } from "@/lib/page-data";
import { pageOfQuery } from "@/lib/paging";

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
  // Starting from the farm in view, or every farm.
  const scope = await moneyScopeOf(user);
  const [baseline, scenarios, forecast] = await Promise.all([
    plannerBaseline(scope, today),
    listScenarios(user.businessId, pageOfQuery(query, { size: MAX_SCENARIOS })),
    businessForecast(scope, today, 1),
  ]);
  const current = today.slice(0, 7);
  return (
    <WhatIf
      baseline={baseline}
      scenarios={scenarios}
      startKobo={forecast.history.reduce((n, m) => n + m.profitKobo, 0)}
      months={Array.from({ length: 24 }, (_, i) => addMonths(current, i))}
    />
  );
}
