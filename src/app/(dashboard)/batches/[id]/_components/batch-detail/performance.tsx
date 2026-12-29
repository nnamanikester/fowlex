"use client";

import { TrendChart } from "@/components/charts/trend-chart";
import { Panel } from "@/components/kit";
import { batchKpis, type CountedFeed, feedWords, growthRows, vsStandard, withCountedFeed } from "@/lib/batches/kpis";
import type { BatchView } from "@/lib/batches/service";
import type { LogView } from "@/lib/logs/service";

import { day } from "./helpers";
import { Kpi } from "./kpi";

/** How the flock is doing: the standard broiler numbers, and growth against the breed standard. */
export function Performance({
  batch,
  logs: logged,
  feed,
  today,
}: {
  batch: BatchView;
  logs: LogView[];
  feed: CountedFeed | null;
  today: string;
}) {
  // Logged feed and what the counts say alike (Phase 14.4).
  const logs = withCountedFeed(logged, feed);
  const k = batchKpis(batch, logs);
  const gap = vsStandard(k.weighed);
  const rows = growthRows(batch, logs, today);
  const fromCounts = feedWords(feed);
  const fmt = (v: number | null, suffix = "") => (v === null ? "–" : `${v.toLocaleString("en-NG")}${suffix}`);
  const needsWeight = k.weighed ? `At day ${k.weighed.age}` : "Weigh birds to see this";
  const needsFeed = k.feedGaps ? `Feed missing for ${k.feedGaps} day${k.feedGaps === 1 ? "" : "s"}` : needsWeight;
  return (
    <Panel
      title="Performance"
      description={
        k.weighed
          ? `Weights from ${day(k.weighed.date)} (day ${k.weighed.age}), ${(k.weighed.grams / 1000).toFixed(2)} kg average${
              gap === null ? "" : `, ${gap >= 0 ? `${gap}% above` : `${Math.abs(gap)}% below`} the Ross 308 standard`
            }.`
          : "Log an average weight to see FCR, daily gain and EPEF."
      }
    >
      <div className="space-y-5">
        <dl className="grid grid-cols-2 gap-x-4 gap-y-4 sm:grid-cols-3">
          <Kpi label="Livability" value={fmt(k.livability, "%")} hint={`Mortality ${fmt(k.mortality, "%")}`} />
          <Kpi
            label={fromCounts?.about && k.feedPerBirdKg !== null ? "Feed per bird, about" : "Feed per bird"}
            value={fmt(k.feedPerBirdKg, " kg")}
            hint={`${fmt(k.feedKg)} kg in all`}
          />
          <Kpi
            label={fromCounts?.about && k.fcr !== null ? "FCR, about" : "FCR"}
            value={fmt(k.fcr)}
            hint={k.fcr === null ? needsFeed : "kg feed per kg gained"}
          />
          <Kpi label="Daily gain" value={fmt(k.adg, " g")} hint={needsWeight} />
          <Kpi label="EPEF" value={fmt(k.epef)} hint={k.epef === null ? needsFeed : "Above 400 is very good"} />
          <Kpi label="Days logged" value={fmt(batch.totals.days)} hint={`Day ${batch.ageDays} of age`} />
        </dl>
        {fromCounts && <p className="text-sm text-fg-muted">{fromCounts.text}</p>}
        <TrendChart
          title={`Average weight (kg) of this ${batch.breed} batch against the Ross 308 standard`}
          unit="count"
          height={220}
          data={rows}
          series={[
            { key: "standard", label: "Standard" },
            { key: "actual", label: "Actual", dots: true },
          ]}
        />
      </div>
    </Panel>
  );
}
