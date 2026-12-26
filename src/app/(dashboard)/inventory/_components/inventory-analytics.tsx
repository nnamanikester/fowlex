"use client";

import Link from "next/link";
import { AlertTriangle, ChevronRight, Package, Timer, Wheat } from "lucide-react";

import { PeriodPicker } from "@/components/analytics";
import { StackChart, TrendChart } from "@/components/charts";
import { EmptyState, MetricCard, Panel } from "@/components/kit";
import { Badge } from "@/components/ui/badge";
import { delta } from "@/lib/analytics/change";
import { type PeriodRange } from "@/lib/analytics/period";
import type { InventoryAnalytics } from "@/lib/inventory/analytics";
import { formatNaira } from "@/lib/money";
import { Figure } from "../../reports/_components/reports-board";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const short = (month: string) => `${MONTHS[Number(month.slice(5, 7)) - 1]} ${month.slice(2, 4)}`;
const dayLabel = (d: string) => `${Number(d.slice(8))} ${MONTHS[Number(d.slice(5, 7)) - 1]}`;
const n = (x: number) => x.toLocaleString("en-NG");
const daysTone = (days: number | null) =>
  days === null ? "neutral" : days <= 3 ? "danger" : days <= 7 ? "warning" : "success";

/**
 * The store at a glance: how long the feed lasts at the last week's pace, feed used day by day,
 * what to reorder, and (for those who see money) stock's worth and what feed costs a bag.
 */
export function InventoryAnalyticsView({
  data,
  period,
  money,
}: {
  data: InventoryAnalytics;
  period: PeriodRange;
  money: boolean;
}) {
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <PeriodPicker period={period} />
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <MetricCard
          label="Feed left"
          icon={<Timer />}
          value={data.daysLeft === null ? "–" : `${n(data.daysLeft)} days`}
          hint={
            data.daysLeft === null
              ? "No feed used this week"
              : data.lastCount
                ? `About, at ${n(data.dailyKg)} kg a day, from the count on ${dayLabel(data.lastCount)}`
                : data.about
                  ? `About, at ${n(data.dailyKg)} kg a day for the birds' age, until the store is counted`
                  : `At ${n(data.dailyKg)} kg a day, the last 7 days`
          }
          href="/inventory?view=stock"
          action="Open the stock"
        />
        <MetricCard
          label="Feed in stock"
          icon={<Wheat />}
          value={data.about && data.lastCount ? `About ${n(data.leftKg)} kg` : `${n(data.feedKg)} kg`}
          hint={
            data.about && data.lastCount
              ? `${n(data.feedKg)} kg at the count on ${dayLabel(data.lastCount)}`
              : `${n(data.feeds.length)} feed${data.feeds.length === 1 ? "" : "s"}`
          }
          spark={data.usage.map((u) => u.kg)}
          href="/inventory?view=stock"
          action="Open the stock"
        />
        {money && (
          <MetricCard
            label="Stock value"
            icon={<Package />}
            value={<Figure kobo={data.valueKobo} />}
            valueText={formatNaira(data.valueKobo)}
            delta={delta(data.valueKobo, data.startValueKobo)}
            comparedTo="since the period began"
            spark={data.values.map((v) => v.kobo)}
            href="/inventory?view=stock"
            action="Open the stock"
          />
        )}
        <MetricCard
          label="To reorder"
          icon={<AlertTriangle />}
          value={n(data.reorder.length)}
          hint={data.reorder.length ? "At or under their reorder level" : "Everything above its reorder level"}
          href="/inventory?view=stock"
          action="Open the stock"
        />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Panel
          title="Feed used a day"
          description="Kilograms of feed used each day, the last 30 days: logged, and each count spread over the days it covers."
        >
          <StackChart
            title="Feed used a day, last 30 days"
            unit="count"
            data={data.usage.map((u) => ({ label: dayLabel(u.day), kg: u.kg }))}
            series={[{ key: "kg", label: "Kg of feed" }]}
          />
        </Panel>
        <Panel
          title="How long each feed lasts"
          description="What's left, at what each was used a day: between its counts, or over the last week when it's logged."
          flush
        >
          {data.feeds.length ? (
            <ul className="divide-y divide-line">
              {data.feeds.map((f) => (
                <li key={f.id}>
                  <Link
                    href={`/inventory/${f.id}`}
                    className="focus-ring flex items-center gap-3 px-5 py-3 hover:bg-surface-subtle"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-semibold text-fg">{f.name}</span>
                      <span className="block text-xs text-fg-muted">
                        {f.about ? `about ${n(f.leftKg)} kg left` : `${n(f.onHand)} ${f.unit}s, ${n(f.kg)} kg`} ·{" "}
                        {f.dailyKg
                          ? `${n(f.dailyKg)} kg a day${f.lastCount ? `, counted ${dayLabel(f.lastCount)}` : ""}`
                          : f.lastCount
                            ? `counted ${dayLabel(f.lastCount)}`
                            : "not used this week"}
                      </span>
                    </span>
                    <Badge tone={daysTone(f.daysLeft)}>
                      {f.daysLeft === null ? "Not in use" : `${n(f.daysLeft)} days`}
                    </Badge>
                    <ChevronRight className="size-4 text-fg-subtle" aria-hidden />
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState
              title="No feed in the store"
              description="Add feed to the store and log what's used each day."
            />
          )}
        </Panel>
      </div>

      {money && (
        <div className="grid gap-4 lg:grid-cols-2">
          <Panel title="Stock value" description="What everything in the store was worth at the end of each month.">
            <TrendChart
              title="Stock value by month"
              data={data.values.map((v) => ({ label: short(v.month), value: v.kobo }))}
              series={[{ key: "value", label: "Stock value" }]}
            />
          </Panel>
          <Panel title="Feed cost a bag" description="What a unit of feed cost each month it was bought, on average.">
            <TrendChart
              title="Feed cost a unit, by month"
              data={data.feedCost.map((c) => ({ label: short(c.month), cost: c.kobo }))}
              series={[{ key: "cost", label: "A unit of feed", dots: true }]}
            />
          </Panel>
        </div>
      )}

      <Panel title="To reorder" description="At or under the level you set for each." flush>
        {data.reorder.length ? (
          <ul className="divide-y divide-line">
            {data.reorder.map((r) => (
              <li key={r.id}>
                <Link
                  href={`/inventory/${r.id}`}
                  className="focus-ring flex items-center gap-3 px-5 py-3 hover:bg-surface-subtle"
                >
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-semibold text-fg">{r.name}</span>
                    <span className="block text-xs text-fg-muted">
                      Reorder at {n(r.reorderLevel)} {r.unit}s
                    </span>
                  </span>
                  <Badge tone={r.onHand <= 0 ? "danger" : "warning"}>{n(r.onHand)} left</Badge>
                  <ChevronRight className="size-4 text-fg-subtle" aria-hidden />
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState title="Nothing to reorder" description="Every item is above its reorder level." />
        )}
      </Panel>
    </div>
  );
}
