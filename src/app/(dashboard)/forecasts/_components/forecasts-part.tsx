import { ForecastsOnPhone } from "./forecasts-on-phone";
import { moneyScopeOf } from "@/lib/farms/service";
import { reportFarm } from "@/lib/reports/build";
import { costsByKind } from "@/lib/forecast/breakdown";
import { addMonths } from "@/lib/forecast/points";
import { batchProjections } from "@/lib/forecast/projections";
import { businessForecast } from "@/lib/forecast/series";
import { forecastAccuracy } from "@/lib/forecast/snapshots";
import { type Measure, MEASURES, readAhead } from "@/lib/forecast/view";
import type { CurrentUser } from "@/lib/auth/current-user";

/** The business forecast, batch projections, the cost mix and how right past forecasts were (a part, 17.8). */
export async function ForecastsPart({
  user,
  today,
  params,
}: {
  user: CurrentUser;
  today: string;
  params: Record<string, string | string[] | undefined>;
}) {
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
    <ForecastsOnPhone
      farmKey={user.allFarms ? null : user.farmId}
      at={new Date().toISOString()}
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
