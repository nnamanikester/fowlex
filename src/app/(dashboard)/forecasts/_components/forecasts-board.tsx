"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";

import { ForecastChart, StackChart, TrendChart } from "@/components/charts";
import { EmptyState, Panel, StatCard } from "@/components/kit";
import { type Column, DataTable } from "@/components/tables/data-table";
import { Badge } from "@/components/ui/badge";
import { Segmented } from "@/components/ui/segmented";
import { COST_KIND_LABELS, COST_KINDS } from "@/lib/finance/kinds";
import type { CostMonth } from "@/lib/forecast/breakdown";
import type { BatchProjection, Projections } from "@/lib/forecast/projections";
import { runningTotal } from "@/lib/forecast/running";
import type { BusinessForecast } from "@/lib/forecast/series";
import type { Accuracy } from "@/lib/forecast/snapshots";
import { type Measure, MEASURE_LABELS as NAMES, MEASURES } from "@/lib/forecast/view";
import { AheadPicker } from "./ahead-picker";
import { formatRange } from "@/lib/dates";
import { formatNaira } from "@/lib/money";
import { Figure } from "../../reports/_components/reports-board";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "Nov 26": short, and the year tells months a year apart from each other. */
const short = (month: string) => `${MONTHS[Number(month.slice(5, 7)) - 1]} ${month.slice(2, 4)}`;
const long = (month: string) => `${MONTHS[Number(month.slice(5, 7)) - 1]} ${month.slice(0, 4)}`;
const day = (d: string) => formatRange({ from: d, to: d });
const n = (x: number) => x.toLocaleString("en-NG");

const METHODS = {
  line: "a straight line through the months so far",
  holt: "Holt's trend over the months so far",
  "holt-winters": "Holt-Winters: the trend, and the year's ups and downs",
} as const;

/**
 * The forecasts: income, costs or profit by month carried on by the trend, profit added up to the
 * month the farm is paid back, where the money goes, and each growing batch's sale.
 */
export function ForecastsBoard({
  measure,
  ahead,
  current,
  forecast,
  projections,
  costs,
  accuracy,
  farm,
}: {
  /** Whose forecast it is: the farm in view, or "All farms". */
  farm?: string;
  /** This month, "YYYY-MM": the forecast's first. */
  current: string;
  /** Each past month's forecast from its 1st, against what happened (9.5). */
  accuracy: Accuracy;
  measure: Measure;
  ahead: number;
  forecast: BusinessForecast;
  projections: Projections;
  costs: CostMonth[];
}) {
  const router = useRouter();
  const path = usePathname();
  const [, start] = React.useTransition();
  const go = (next: { measure?: Measure; ahead?: number }) =>
    start(() =>
      router.replace(
        `${path}?${new URLSearchParams({ measure: next.measure ?? measure, ahead: String(next.ahead ?? ahead) })}`,
        { scroll: false },
      ),
    );

  const chosen = forecast[measure];
  const coming = (m: Measure) =>
    forecast[m].points
      .filter((p) => p.actualKobo === null)
      .slice(0, 3)
      .reduce((s, p) => s + (p.forecastKobo ?? 0), 0);
  const profitAhead = forecast.profit.points.filter((p) => p.actualKobo === null);
  const running = runningTotal([
    ...forecast.history.map((h) => ({ month: h.month, kobo: h.profitKobo, forecast: false })),
    ...profitAhead.map((p) => ({ month: p.month, kobo: p.forecastKobo ?? 0, forecast: true })),
  ]);
  const paidBack =
    running.breakEven === "since"
      ? { value: "Since the start", hint: "Profit has never dipped below nothing" }
      : running.breakEven
        ? {
            value: long(running.breakEven.month),
            hint: running.breakEven.forecast ? "When the trend pays everything back" : "Everything spent is paid back",
          }
        : { value: "Not in view", hint: `Not within the next ${ahead} months, on the trend` };
  const growing = projections.batches.reduce((s, b) => s + b.salesKobo, 0);
  const priced = projections.batches.length > 0 && !!projections.price;
  const forecastNothing = !chosen.method;

  return (
    <div className="space-y-4">
      {farm && (
        <p className="text-sm text-fg-muted">
          Forecasts for <span className="font-semibold text-fg">{farm}</span>
          {farm === "All farms" ? ", every farm together." : ", with its share of the costs every farm shares."}
        </p>
      )}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard
          label="Income, next 3 months"
          value={forecastNothing ? "–" : <Figure kobo={coming("revenue")} />}
          hint="This month and the next two"
        />
        <StatCard
          label="Profit, next 3 months"
          value={forecastNothing ? "–" : <Figure kobo={coming("profit")} />}
          hint={`Costs ${formatNaira(coming("costs"))}`}
        />
        <StatCard label="Paid back" value={paidBack.value} hint={paidBack.hint} />
        <StatCard
          label="Growing batches"
          value={priced ? <Figure kobo={growing} /> : "–"}
          hint={
            projections.batches.length && !priced
              ? "Add a price on Sales to see their sales"
              : `${n(projections.batches.length)} batch${projections.batches.length === 1 ? "" : "es"} to sell`
          }
        />
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <Segmented
          label="Measure"
          value={measure}
          onChange={(m) => go({ measure: m })}
          options={MEASURES.map((m) => ({ value: m, label: NAMES[m] }))}
        />
        <AheadPicker ahead={ahead} current={current} onChange={(a) => go({ ahead: a })} />
      </div>

      <Panel
        title={`${NAMES[measure]} by month`}
        description={
          chosen.method
            ? `What happened, then the next ${ahead} months by ${METHODS[chosen.method]}.${
                chosen.lowConfidence ? " A rough guide until there are six months behind it." : ""
              }`
            : "Once a whole month is behind you, the forecast shows here."
        }
        actions={chosen.lowConfidence ? <Badge tone="warning">Low confidence</Badge> : null}
      >
        {chosen.points.length ? (
          <ForecastChart
            title={`${NAMES[measure]} by month, and the next ${ahead}`}
            measure={NAMES[measure]}
            data={chosen.points.map((p) => ({
              label: short(p.month),
              actual: p.actualKobo,
              forecast: p.forecastKobo,
              low: p.lowKobo,
              high: p.highKobo,
            }))}
          />
        ) : (
          <EmptyState title="Nothing to forecast yet" description="The forecast starts after your first whole month." />
        )}
      </Panel>

      <div className="grid gap-4 lg:grid-cols-2">
        <Panel
          title="Profit added up"
          description={
            running.breakEven && running.breakEven !== "since"
              ? `Everything spent is paid back in ${long(running.breakEven.month)}${running.breakEven.forecast ? ", on the trend" : ""}.`
              : "Each month's profit, added to the ones before."
          }
        >
          {running.points.length ? (
            <TrendChart
              title="Profit added up, month by month"
              data={running.points.map((p, i) => ({
                label: short(p.month),
                actual: p.forecast ? null : p.kobo,
                // The trend carries on from the last month so far, so the two lines join.
                forecast: p.forecast || running.points[i + 1]?.forecast ? p.kobo : null,
              }))}
              series={[
                // One month so far is a point, not a line: mark it.
                { key: "actual", label: "So far", dots: forecast.history.length === 1 },
                { key: "forecast", label: "Ahead" },
              ]}
              marker={
                running.breakEven && running.breakEven !== "since"
                  ? { at: short(running.breakEven.month), label: "Paid back" }
                  : undefined
              }
            />
          ) : (
            <EmptyState title="No months yet" description="Profit adds up here after your first whole month." />
          )}
        </Panel>
        <Panel title="Where the money goes" description="Each month's costs by kind, this month so far.">
          <StackChart
            title="Costs by kind, month by month"
            data={costs.map((m) => ({
              label: short(m.month),
              ...Object.fromEntries(COST_KINDS.map((k) => [k, m[k]])),
              shared: m.sharedKobo,
            }))}
            series={[
              ...COST_KINDS.map((k) => ({ key: k, label: COST_KIND_LABELS[k] })),
              { key: "shared", label: "Shared costs" },
            ]}
          />
        </Panel>
      </div>

      <HowItDid
        rows={measure === "profit" ? accuracy.profit : accuracy.income}
        what={measure === "profit" ? "Profit" : "Income"}
      />

      <Panel title="Batches heading to sale" description="Each growing batch, if it carries on as it is." flush>
        <DataTable
          label="Batches heading to sale"
          rows={projections.batches}
          columns={COLUMNS}
          getRowId={(b) => b.batchId}
          searchPlaceholder="Search batches"
          initialSort={{ id: "sale", dir: "asc" }}
          onRowClick={(b) => router.push(`/batches/${b.batchId}`)}
          empty={
            <EmptyState
              title="No batches growing"
              description="Place a batch and its sale shows here."
              action={
                <Link href="/batches?new=1" className="focus-ring rounded-md text-sm font-semibold text-brand-fg">
                  New batch
                </Link>
              }
            />
          }
        />
      </Panel>
    </div>
  );
}

/**
 * How far to trust the forecast: each past month's forecast, as it stood on the month's 1st,
 * against what happened, and how often it landed inside its likely range.
 */
function HowItDid({ rows, what }: { rows: Accuracy["income"]; what: "Income" | "Profit" }) {
  const last = rows.at(-1);
  const inside = rows.filter((r) => r.inRange).length;
  return (
    <Panel
      title="How the forecast did"
      description={
        last
          ? `${inside} of ${rows.length} month${rows.length === 1 ? "" : "s"} came in inside the likely range.`
          : "The forecast is saved on the 1st of each month. Once that month is over, it's checked here against what happened."
      }
    >
      {last ? (
        <div className="space-y-4">
          <p className="text-sm text-fg">
            In {long(last.month)}, {what.toLowerCase()} came in at{" "}
            <span className="num font-semibold">{formatNaira(last.actualKobo)}</span> against a forecast of{" "}
            <span className="num font-semibold">{formatNaira(last.forecastKobo)}</span>
            {last.errorPct === null || last.errorPct === 0
              ? ""
              : `, ${Math.abs(last.errorPct)}% ${last.errorPct > 0 ? "lower" : "higher"} than forecast`}
            , {last.inRange ? "inside" : "outside"} its likely range.
          </p>
          <TrendChart
            title={`${what}: the forecast on each month's 1st, and what happened`}
            data={rows.map((r) => ({ label: short(r.month), forecast: r.forecastKobo, actual: r.actualKobo }))}
            series={[
              { key: "forecast", label: "Forecast on the 1st", dots: true },
              { key: "actual", label: "What happened", dots: true },
            ]}
          />
        </div>
      ) : (
        <EmptyState
          title="Nothing to check yet"
          description="The first check shows a month after the first forecast is saved."
        />
      )}
    </Panel>
  );
}

const COLUMNS: Column<BatchProjection>[] = [
  {
    id: "batch",
    header: "Batch",
    cell: (b) => (
      <span>
        <span className="font-semibold text-fg">{b.code}</span>
        <span className="block text-xs text-fg-subtle">{b.houseName}</span>
      </span>
    ),
    sortValue: (b) => b.code,
    csv: (b) => b.code,
  },
  {
    id: "sale",
    header: "Sells around",
    cell: (b) => (
      <span className="whitespace-nowrap">
        {day(b.saleOn)}
        <span className="block text-xs text-fg-subtle">{b.daysLeft ? `In ${b.daysLeft} days` : "Ready now"}</span>
      </span>
    ),
    sortValue: (b) => b.saleOn,
    csv: (b) => b.saleOn,
  },
  {
    id: "birds",
    header: "Birds at sale",
    align: "right",
    cell: (b) => n(b.birdsAtSale),
    sortValue: (b) => b.birdsAtSale,
    csv: (b) => b.birdsAtSale,
    hideBelow: "sm",
  },
  {
    id: "weight",
    header: "Weight",
    align: "right",
    cell: (b) => `${(b.weightAtSaleGrams / 1000).toFixed(2)} kg`,
    sortValue: (b) => b.weightAtSaleGrams,
    csv: (b) => b.weightAtSaleGrams / 1000,
    hideBelow: "md",
  },
  {
    id: "sales",
    header: "Sales to come",
    align: "right",
    className: "whitespace-nowrap",
    cell: (b) => (b.price ? formatNaira(b.salesKobo) : "–"),
    sortValue: (b) => b.salesKobo,
    csv: (b) => b.salesKobo / 100,
    hideBelow: "md",
  },
  {
    id: "profit",
    header: "Profit at sale",
    align: "right",
    className: "whitespace-nowrap",
    cell: (b) => (b.missing.length ? "–" : formatNaira(b.profitKobo)),
    sortValue: (b) => b.profitKobo,
    csv: (b) => b.profitKobo / 100,
  },
];
