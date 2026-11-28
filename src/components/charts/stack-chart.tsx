"use client";

import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

import {
  ChartPlaceholder,
  formatValue,
  Legend,
  MAX_SERIES,
  TableView,
  TooltipCard,
  type Unit,
  useChartTheme,
  valueDomain,
} from "./chart-kit";

export type StackRow = { label: string } & Record<string, number | string>;
export type StackSeries = { key: string; label: string };

/**
 * Parts of a whole over time (costs by kind, month by month): a bar a period, its parts stacked
 * with a 2px surface gap between them, the top one rounded. Up to six parts, in a fixed order so
 * each keeps its colour. Hover a bar for its parts and total; the legend and table carry the rest.
 */
export function StackChart({
  title,
  data,
  series,
  unit = "kobo",
  height = 260,
}: {
  title: string;
  data: StackRow[];
  series: StackSeries[];
  unit?: Unit;
  height?: number;
}) {
  const theme = useChartTheme();
  if (series.length > MAX_SERIES) throw new Error(`StackChart takes up to ${MAX_SERIES} parts; fold the rest.`);
  const color = (i: number) => theme.series[i];
  const total = (row: StackRow) => series.reduce((n, s) => n + Number(row[s.key] ?? 0), 0);

  return (
    <figure className="space-y-3">
      <Legend items={series.map((s, i) => ({ label: s.label, color: color(i), key: "block" }))} />
      <div role="img" aria-label={title} style={{ height }}>
        {theme.mounted ? (
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }} barCategoryGap="28%">
              <CartesianGrid vertical={false} stroke={theme.grid} strokeWidth={1} />
              <XAxis
                dataKey="label"
                tickLine={false}
                axisLine={{ stroke: theme.axis }}
                tick={{ fill: theme.muted, fontSize: 12 }}
                tickMargin={8}
                minTickGap={8}
              />
              <YAxis
                width={64}
                domain={valueDomain(unit)}
                tickLine={false}
                axisLine={false}
                tick={{ fill: theme.muted, fontSize: 12 }}
                tickFormatter={(v: number) => formatValue(v, unit, true)}
              />
              <Tooltip
                cursor={{ fill: theme.grid, opacity: 0.5 }}
                isAnimationActive={false}
                content={({ active, label, payload }) => {
                  const row = payload?.[0]?.payload as StackRow | undefined;
                  if (!active || !row) return null;
                  return (
                    <TooltipCard
                      title={`${label}: ${formatValue(total(row), unit)}`}
                      rows={series
                        .map((s, i) => ({ s, i, v: Number(row[s.key] ?? 0) }))
                        .filter(({ v }) => v > 0)
                        .reverse()
                        .map(({ s, i, v }) => ({
                          label: s.label,
                          value: formatValue(v, unit),
                          color: color(i),
                          kind: "block",
                        }))}
                    />
                  );
                }}
              />
              {series.map((s, i) => (
                <Bar
                  key={s.key}
                  dataKey={s.key}
                  stackId="all"
                  fill={color(i)}
                  stroke={theme.surface}
                  strokeWidth={2}
                  radius={i === series.length - 1 ? [4, 4, 0, 0] : 0}
                  maxBarSize={32}
                  isAnimationActive={false}
                />
              ))}
            </BarChart>
          </ResponsiveContainer>
        ) : (
          <ChartPlaceholder height={height} />
        )}
      </div>
      <TableView
        caption={title}
        columns={["", ...series.map((s) => s.label), "Total"]}
        rows={data.map((row) => [
          row.label,
          ...series.map((s) => formatValue(Number(row[s.key] ?? 0), unit)),
          formatValue(total(row), unit),
        ])}
      />
    </figure>
  );
}
