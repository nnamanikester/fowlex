"use client";

import * as React from "react";
import Link from "next/link";

import { formatValue, TableView, type Unit, useChartTheme } from "./chart-kit";
import { cn } from "@/lib/utils";

export type BarItem = { label: string; value: number; href?: string };

/** How many bars before the rest fold into one. */
const SHOWN = 8;
const OTHER = "Everyone else";

/**
 * A ranking (top customers by revenue, suppliers by spend): one bar each, longest first, every
 * value and share written beside it so it reads without hovering. Past eight, the rest fold into
 * one gray bar. A bar with a link opens its record. One colour: the labels say who's who.
 */
export function BarList({
  title,
  items,
  unit = "kobo",
  otherLabel = OTHER,
}: {
  title: string;
  items: BarItem[];
  unit?: Unit;
  otherLabel?: string;
}) {
  const theme = useChartTheme();
  const sorted = items.filter((i) => i.value > 0).sort((a, b) => b.value - a.value);
  const shown = sorted.length > SHOWN + 1 ? sorted.slice(0, SHOWN) : sorted;
  const rest = sorted.slice(shown.length);
  const rows: (BarItem & { other?: boolean })[] = rest.length
    ? [...shown, { label: `${otherLabel} (${rest.length})`, value: rest.reduce((n, i) => n + i.value, 0), other: true }]
    : shown;
  const total = sorted.reduce((n, i) => n + i.value, 0);
  const top = Math.max(...rows.map((r) => r.value), 1);
  const share = (v: number) => `${total ? ((v / total) * 100).toFixed(1) : "0.0"}%`;

  if (!total) return <p className="text-sm text-fg-muted">Nothing recorded for this period.</p>;
  return (
    <figure className="space-y-3" aria-label={title}>
      <ul className="space-y-2.5">
        {rows.map((r) => {
          const name = r.href ? (
            <Link href={r.href} className="focus-ring truncate rounded-md font-medium text-fg hover:underline">
              {r.label}
            </Link>
          ) : (
            <span className={cn("truncate font-medium", r.other ? "text-fg-muted" : "text-fg")}>{r.label}</span>
          );
          return (
            <li
              key={r.label}
              title={`${r.label}: ${formatValue(r.value, unit)}, ${share(r.value)}`}
              className="space-y-1"
            >
              <div className="flex items-baseline justify-between gap-3 text-sm">
                {name}
                <span className="num shrink-0 text-fg">
                  {formatValue(r.value, unit)}
                  <span className="ml-2 text-xs text-fg-subtle">{share(r.value)}</span>
                </span>
              </div>
              <div className="h-2 rounded-full bg-surface-subtle">
                <div
                  className="h-2 rounded-full"
                  style={{
                    width: `${Math.max(1, (r.value / top) * 100)}%`,
                    background: theme.mounted ? (r.other ? theme.other : theme.series[0]) : undefined,
                  }}
                />
              </div>
            </li>
          );
        })}
      </ul>
      <TableView
        caption={title}
        columns={["", "Amount", "Share"]}
        rows={rows.map((r) => [r.label, formatValue(r.value, unit), share(r.value)])}
      />
    </figure>
  );
}
