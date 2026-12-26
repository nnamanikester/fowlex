"use client";

import { TrendChart } from "@/components/charts/trend-chart";
import { Panel } from "@/components/kit";
import { endOfLayOn } from "@/lib/batches/rules";
import type { BatchView } from "@/lib/batches/service";
import { trays } from "@/lib/logs/rules";
import { eggForecast, layerKpis } from "@/lib/layers/kpis";
import type { LogView } from "@/lib/logs/service";
import { formatNaira } from "@/lib/money";

import { day, n } from "./helpers";
import { Kpi } from "./kpi";

/**
 * A laying flock's numbers (hen-day %, feed per dozen, eggs per hen housed, cracked eggs) with its
 * laying against the breed curve, and the eggs (and money, at the farm's tray price) still to come.
 */
export function Laying({
  batch,
  logs,
  today,
  trayKobo,
}: {
  batch: BatchView;
  logs: LogView[];
  today: string;
  trayKobo: number | null;
}) {
  const k = layerKpis(batch, logs, today);
  const f = eggForecast(batch, logs, batch.liveBirds, today, trayKobo);
  const pct = (v: number | null) => (v === null ? "–" : `${v.toLocaleString("en-NG")}%`);
  const gap = k.henDay !== null && k.standard ? Math.round((k.henDay - k.standard) * 10) / 10 : null;
  return (
    <Panel
      title="Egg production"
      description={
        k.eggs
          ? `${n(k.eggs)} eggs logged so far (${trays(k.eggs)}).`
          : "Log the eggs collected each day to see how the flock is laying."
      }
    >
      <div className="space-y-5">
        <dl className="grid grid-cols-2 gap-x-4 gap-y-4 sm:grid-cols-4">
          <Kpi
            label="Hen-day"
            value={pct(k.henDay)}
            hint={
              gap === null
                ? "Eggs ÷ hens, last 7 days"
                : `Standard ${pct(k.standard)}${gap === 0 ? "" : `, ${Math.abs(gap)} ${gap > 0 ? "above" : "below"}`}`
            }
          />
          <Kpi
            label="Feed per dozen"
            value={k.feedPerDozen === null ? "–" : `${k.feedPerDozen.toLocaleString("en-NG")} kg`}
            hint="Feed while laying ÷ dozens laid"
          />
          <Kpi
            label="Eggs per hen housed"
            value={k.eggsPerHenHoused.toLocaleString("en-NG")}
            hint={`${pct(k.henDayToDate)} hen-day to date`}
          />
          <Kpi label="Cracked" value={pct(k.crackedPct)} hint="Of eggs collected" />
        </dl>
        {k.rows.length > 1 && (
          <TrendChart
            title={`Hen-day % of this ${batch.breed} flock against the brown-layer standard`}
            unit="count"
            height={220}
            data={k.rows}
            series={[
              { key: "standard", label: "Standard" },
              { key: "actual", label: "Actual", dots: true },
            ]}
          />
        )}
        {f.weeks.length > 0 && (
          <div className="rounded-xl bg-surface-subtle p-4">
            <p className="text-sm font-semibold text-fg">Eggs to come</p>
            <p className="num mt-1 text-2xl font-semibold text-fg">
              {n(f.trays)} trays
              {f.incomeKobo !== null && <span className="text-fg-muted"> · about {formatNaira(f.incomeKobo)}</span>}
            </p>
            <p className="mt-1 text-xs text-fg-muted">
              To the end of lay on {day(endOfLayOn(batch))}, over {f.weeks.length} week
              {f.weeks.length === 1 ? "" : "s"}, from the breed&apos;s laying curve
              {f.ratio === 1
                ? ""
                : ` (this flock lays ${Math.round(Math.abs(f.ratio - 1) * 100)}% ${f.ratio > 1 ? "above" : "below"} it)`}{" "}
              and its own losses.{" "}
              {trayKobo === null
                ? "Sell eggs on an order to see what they'd bring in."
                : `At ${formatNaira(trayKobo)} a tray, the farm's price over the last 90 days.`}
            </p>
          </div>
        )}
      </div>
    </Panel>
  );
}
