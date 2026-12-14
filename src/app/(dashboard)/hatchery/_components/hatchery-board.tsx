"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Bird, Egg, Percent, ReceiptText } from "lucide-react";

import { HatcheryCalendar } from "./calendar";
import { PeriodPicker, type View, ViewTabs } from "@/components/analytics";
import { TrendChart } from "@/components/charts";
import { EmptyState, FilterMenu, MetricCard, Panel } from "@/components/kit";
import { type Column, DataTable } from "@/components/tables/data-table";
import { Badge } from "@/components/ui/badge";
import { delta } from "@/lib/analytics/change";
import { type PeriodRange } from "@/lib/analytics/period";
import { formatRange } from "@/lib/dates";
import type { HatcheryAnalytics } from "@/lib/hatchery/analytics";
import type { SettingView } from "@/lib/hatchery/settings";
import { formatNaira } from "@/lib/money";
import { useAnalyticsView } from "@/components/analytics/use-analytics-view";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const short = (month: string) => `${MONTHS[Number(month.slice(5, 7)) - 1]} ${month.slice(2, 4)}`;
const day = (d: string) => formatRange({ from: d, to: d });
const n = (x: number) => x.toLocaleString("en-NG");
const pct = (v: number | null) => (v === null ? "–" : `${v}%`);

/**
 * The Hatchery: first how it's going (eggs set and chicks hatched against the period before, how
 * well they hatched and what each chick cost, the calendar of work coming up, the eggs in the
 * incubators and each setting against the breeder standard), then every setting in a table.
 * `children` is the day-to-day work: the eggs in the incubators, hatches and the incubators.
 */
export function HatcheryBoard({
  data,
  period,
  view,
  query,
  today,
  children,
}: {
  data: HatcheryAnalytics;
  period: PeriodRange;
  view: View;
  query: Record<string, string | string[] | undefined>;
  today: string;
  children: React.ReactNode;
}) {
  // Without analytics in the plan, the list is the page.
  view = useAnalyticsView(view);
  return (
    <div className="space-y-4">
      <ViewTabs view={view} listLabel="Settings" path="/hatchery" query={query} />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <PeriodPicker period={period} />
      </div>
      {view === "analytics" ? (
        <Analytics data={data} today={today}>
          {children}
        </Analytics>
      ) : (
        <SettingsTable rows={data.settings} />
      )}
    </div>
  );
}

function Analytics({ data, today, children }: { data: HatcheryAnalytics; today: string; children: React.ReactNode }) {
  const vs = "vs the period before";
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <MetricCard
          label="Eggs set"
          icon={<Egg />}
          value={n(data.eggsSet)}
          delta={delta(data.eggsSet, data.previousEggsSet)}
          comparedTo={vs}
          hint={data.fertility === null ? "Fertility once candled" : `${data.fertility}% fertile`}
          href="/hatchery?view=list"
          action="Open the settings"
        />
        <MetricCard
          label="Chicks hatched"
          icon={<Bird />}
          value={n(data.chicks)}
          delta={delta(data.chicks, data.previousChicks)}
          comparedTo={vs}
          hint="Good chicks, culls taken out"
          spark={data.months.map((m) => m.chicks)}
          href="/hatchery?view=list"
          action="Open the settings"
        />
        <MetricCard
          label="Hatch of set"
          icon={<Percent />}
          value={pct(data.ofSet)}
          delta={data.ofSet === null ? null : delta(data.ofSet, data.previousOfSet)}
          comparedTo={vs}
          hint={data.ofFertile === null ? "Of fertile once candled" : `${data.ofFertile}% of fertile eggs`}
          href="/hatchery?view=list"
          action="Open the settings"
        />
        <MetricCard
          label="Cost per chick"
          icon={<ReceiptText />}
          value={data.costPerChickKobo === null ? "–" : formatNaira(data.costPerChickKobo)}
          delta={data.costPerChickKobo === null ? null : delta(data.costPerChickKobo, data.previousCostPerChickKobo)}
          invert
          comparedTo={vs}
          hint="The eggs, and running the incubators"
          href="/hatchery?view=list"
          action="Open the settings"
        />
      </div>

      <HatcheryCalendar events={data.events} today={today} />

      {children}

      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title="Chicks hatched" description="Good chicks out of the incubators, month by month.">
          <TrendChart
            title="Chicks hatched by month"
            unit="count"
            height={220}
            data={data.months.map((m) => ({ label: short(m.month), chicks: m.chicks }))}
            series={[{ key: "chicks", label: "Chicks" }]}
          />
        </Panel>
        <Panel title="Cost per chick" description="The eggs' value and running the incubators, per good chick.">
          <TrendChart
            title="Cost per chick by month"
            height={220}
            data={data.months.map((m) => ({ label: short(m.month), cost: m.costPerChickKobo }))}
            series={[{ key: "cost", label: "Cost per chick", dots: true }]}
          />
        </Panel>
      </div>

      <Panel
        title="Against the breeder standard"
        description="Each setting's fertility and hatch of fertile eggs, by its flock's age, against what a breeder flock that age usually does."
      >
        {data.byAge.length ? (
          <div className="grid gap-6 lg:grid-cols-2">
            <TrendChart
              title="Fertility by flock age, against the standard"
              unit="count"
              height={220}
              data={data.byAge.map((r) => ({
                label: `Wk ${r.weeks} ${r.number}`,
                actual: r.fertility,
                standard: r.standardFertility,
              }))}
              series={[
                { key: "standard", label: "Standard" },
                { key: "actual", label: "Fertility", dots: true },
              ]}
            />
            <TrendChart
              title="Hatch of fertile by flock age, against the standard"
              unit="count"
              height={220}
              data={data.byAge.map((r) => ({
                label: `Wk ${r.weeks} ${r.number}`,
                actual: r.ofFertile,
                standard: r.standardOfFertile,
              }))}
              series={[
                { key: "standard", label: "Standard" },
                { key: "actual", label: "Hatch of fertile", dots: true },
              ]}
            />
          </div>
        ) : (
          <EmptyState
            icon={<Percent />}
            title="Nothing candled yet"
            description="Candle the eggs set in the period, and how fertile they are shows here against the standard."
          />
        )}
      </Panel>
    </div>
  );
}

const STATUS = [
  { value: "incubating", label: "In the incubators" },
  { value: "hatched", label: "Hatched" },
] as const;

function SettingsTable({ rows }: { rows: SettingView[] }) {
  const router = useRouter();
  const [status, setStatus] = React.useState<"incubating" | "hatched" | "">("");
  const shown = rows.filter((r) => !status || r.status === status);
  const columns: Column<SettingView>[] = [
    {
      id: "number",
      header: "Setting",
      cell: (r) => (
        <span className="block min-w-0">
          <span className="flex items-center gap-2">
            <span className="font-semibold text-fg">{r.number}</span>
            {r.status === "hatched" ? (
              <Badge tone="success">Hatched</Badge>
            ) : (
              <Badge tone="info">Day {Math.max(0, r.day)}</Badge>
            )}
          </span>
          <span className="block truncate text-xs font-normal text-fg-muted">
            {r.flockCode} · {r.incubatorName}
          </span>
        </span>
      ),
      sortValue: (r) => r.number,
      csv: (r) => r.number,
    },
    {
      id: "setOn",
      header: "Set",
      cell: (r) => <span className="whitespace-nowrap">{day(r.setOn)}</span>,
      sortValue: (r) => r.setOn,
      csv: (r) => r.setOn,
      hideBelow: "md",
    },
    {
      id: "hatchOn",
      header: "Hatch",
      cell: (r) => <span className="whitespace-nowrap">{day(r.hatch?.on ?? r.hatchOn)}</span>,
      sortValue: (r) => r.hatch?.on ?? r.hatchOn,
      csv: (r) => r.hatch?.on ?? r.hatchOn,
    },
    {
      id: "eggs",
      header: "Eggs",
      align: "right",
      cell: (r) => n(r.eggs),
      sortValue: (r) => r.eggs,
      csv: (r) => r.eggs,
      total: (rs) => n(rs.reduce((t, r) => t + r.eggs, 0)),
      totalCsv: (rs) => rs.reduce((t, r) => t + r.eggs, 0),
    },
    {
      id: "fertility",
      header: "Fertile",
      align: "right",
      cell: (r) => pct(r.fertility),
      sortValue: (r) => r.fertility ?? -1,
      csv: (r) => r.fertility ?? "",
      hideBelow: "md",
    },
    {
      id: "chicks",
      header: "Chicks",
      align: "right",
      cell: (r) =>
        r.hatch ? (
          <span>
            {n(r.hatch.good)}
            <span className="block text-xs text-fg-muted">{pct(r.hatch.ofSet)} of set</span>
          </span>
        ) : (
          <span className="text-fg-subtle">–</span>
        ),
      sortValue: (r) => r.hatch?.good ?? -1,
      csv: (r) => r.hatch?.good ?? "",
      total: (rs) => n(rs.reduce((t, r) => t + (r.hatch?.good ?? 0), 0)),
      totalCsv: (rs) => rs.reduce((t, r) => t + (r.hatch?.good ?? 0), 0),
    },
    {
      id: "cost",
      header: "A chick",
      align: "right",
      className: "whitespace-nowrap",
      cell: (r) =>
        r.hatch?.costPerChickKobo != null ? (
          formatNaira(r.hatch.costPerChickKobo)
        ) : (
          <span className="text-fg-subtle">–</span>
        ),
      sortValue: (r) => r.hatch?.costPerChickKobo ?? -1,
      csv: (r) => (r.hatch?.costPerChickKobo != null ? r.hatch.costPerChickKobo / 100 : ""),
      hideBelow: "lg",
    },
    {
      id: "to",
      header: "Chicks went",
      cell: (r) => (r.hatch ? (r.hatch.batchCode ?? "In stock to sell") : <span className="text-fg-subtle">–</span>),
      csv: (r) => (r.hatch ? (r.hatch.batchCode ?? "In stock to sell") : ""),
      hideBelow: "lg",
      onPhone: false,
    },
  ];
  return (
    <DataTable
      label="Settings"
      rows={shown}
      columns={columns}
      getRowId={(r) => r.id}
      searchPlaceholder="Search by setting, flock or incubator"
      initialSort={{ id: "setOn", dir: "desc" }}
      csv={{ filename: "fowlex-hatchery" }}
      onRowClick={(r) => r.hatch?.batchId && router.push(`/batches/${r.hatch.batchId}`)}
      rowLabel={(r) => (r.hatch?.batchId ? `Open ${r.hatch.batchCode}` : r.number)}
      filtered={shown.length < rows.length}
      empty={<EmptyState icon={<Egg />} title="No eggs set yet" description="Settings show here once eggs are set." />}
      toolbar={<FilterMenu label="Status" value={status} onChange={setStatus} options={STATUS} anyLabel="All" />}
    />
  );
}
