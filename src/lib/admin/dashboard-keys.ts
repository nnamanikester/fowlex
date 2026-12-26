/**
 * What the dashboard's screen needs from its numbers, safe in the browser (src/lib/admin/metrics.ts
 * works them out on the server).
 */
import type { MetricKey, VisibleMetrics } from "./metrics";

export type { BusinessHabits, FarmHabit, FowlexHabits, Metric, MetricKey, OwnerHabit, VisibleMetrics } from "./metrics";

/** The number the dashboard opens on: monthly revenue, or new sign-ups for a role that can't see money. */
export const defaultMetricOf = (data: Pick<VisibleMetrics, "money">): MetricKey => (data.money ? "mrr" : "signUps");

/** How often farms use Fowlex (plan step 12.5): a farm logging on this many of the last 7 days logs steadily. */
export const STEADY_LOG_DAYS = 6;
/** An owner opening Fowlex on this many of the last 7 days comes back steadily. */
export const STEADY_OPEN_DAYS = 3;
/** A farm with no log for this many days is worth a call. */
export const QUIET_DAYS = 3;
