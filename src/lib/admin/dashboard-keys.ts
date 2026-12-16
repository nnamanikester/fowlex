/**
 * What the dashboard's screen needs from its numbers, safe in the browser (src/lib/admin/metrics.ts
 * works them out on the server).
 */
import type { MetricKey, VisibleMetrics } from "./metrics";

export type { Metric, MetricKey, VisibleMetrics } from "./metrics";

/** The number the dashboard opens on: monthly revenue, or new sign-ups for a role that can't see money. */
export const defaultMetricOf = (data: Pick<VisibleMetrics, "money">): MetricKey => (data.money ? "mrr" : "signUps");
