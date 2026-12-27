import { Dashboard } from "./dashboard";
import { FarmHabits } from "./farm-habits";
import type { PeriodRange } from "@/lib/analytics/period";
import { defaultMetricOf } from "@/lib/admin/dashboard-keys";
import { companyMetrics, fowlexHabits, isMetricKey, metricsFor } from "@/lib/admin/metrics";
import type { AdminRole } from "@/lib/admin/permissions";

/** The console home's parts (17.12): the company's metrics, and how often farms use Fowlex, each on its own. */
export async function MetricsPart({
  role,
  period,
  now,
  asked,
  keep,
  comparedTo,
}: {
  role: AdminRole;
  period: PeriodRange;
  now: Date;
  /** The metric asked for in the address. */
  asked: unknown;
  /** The period's own address, kept when a metric is chosen. */
  keep: Record<string, string>;
  comparedTo: string;
}) {
  // Only what this role may see leaves the server: no revenue or money for support or sales.
  const data = metricsFor(role, await companyMetrics(period, now));
  const metric = isMetricKey(asked) && data.metrics[asked] ? asked : defaultMetricOf(data);
  return <Dashboard data={data} metric={metric} query={keep} comparedTo={comparedTo} />;
}

/** How often farms use Fowlex: always the last 7 and 28 days, whatever the period. */
export async function HabitsPart({ now }: { now: Date }) {
  return <FarmHabits habits={await fowlexHabits(now)} />;
}
