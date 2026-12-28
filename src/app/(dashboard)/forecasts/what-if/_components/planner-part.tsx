import { WhatIfOnPhone } from "./what-if-on-phone";
import { plannerBaseline } from "@/lib/forecast/baseline";
import { addMonths } from "@/lib/forecast/points";
import { listScenarios, MAX_SCENARIOS } from "@/lib/forecast/scenarios";
import { businessForecast } from "@/lib/forecast/series";
import { moneyScopeOf } from "@/lib/farms/service";
import { pageOfQuery } from "@/lib/paging";
import type { CurrentUser } from "@/lib/auth/current-user";

/** The what-if planner: where the farm stands, and the scenarios saved (a part, 17.8). */
export async function PlannerPart({
  user,
  today,
  query,
}: {
  user: CurrentUser;
  today: string;
  query: Record<string, string | string[] | undefined>;
}) {
  // Starting from the farm in view, or every farm.
  const scope = await moneyScopeOf(user);
  const [baseline, scenarios, forecast] = await Promise.all([
    plannerBaseline(scope, today),
    listScenarios(user.businessId, pageOfQuery(query, { size: MAX_SCENARIOS })),
    businessForecast(scope, today, 1),
  ]);
  const current = today.slice(0, 7);
  return (
    <WhatIfOnPhone
      farm={user.allFarms ? null : user.farmId}
      at={new Date().toISOString()}
      baseline={baseline}
      scenarios={scenarios}
      startKobo={forecast.history.reduce((n, m) => n + m.profitKobo, 0)}
      months={Array.from({ length: 24 }, (_, i) => addMonths(current, i))}
    />
  );
}
