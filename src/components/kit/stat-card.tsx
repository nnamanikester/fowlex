import * as React from "react";

import { cn } from "@/lib/utils";

/**
 * A card's headline figure: never broken inside a number (₦72,500. then 00), and sized by its
 * length against the card, with no measuring in JavaScript. The card is a size container (cqi: a
 * hundredth of its width) and the figure carries its character count (`--chars`, figureStyle):
 * its size is about the card's width over that count, capped at the old full size. "2,196" and
 * "₦0" stay full size; ₦12,345,678.90 shrinks to fit a phone's half-width card.
 */
export const FIGURE_TYPE = {
  /** StatCard: up to text-3xl. */
  stat: "overflow-hidden text-ellipsis whitespace-nowrap text-[length:clamp(0.875rem,calc(182*1cqi/var(--chars,8)),1.875rem)]",
  /** MetricCard: up to 1.75rem. */
  metric:
    "overflow-hidden text-ellipsis whitespace-nowrap text-[length:clamp(0.875rem,calc(182*1cqi/var(--chars,8)),1.75rem)]",
  /** MetricCard, dense on a phone: up to text-xl. */
  dense: "max-sm:text-[length:clamp(0.75rem,calc(182*1cqi/var(--chars,8)),1.25rem)]",
} as const;

/**
 * The figure's character count for FIGURE_TYPE, from its text. A drawn figure (Figure: at most
 * "₦999,999", else "₦12.4M") goes by the default of 8.
 */
export function figureStyle(value: React.ReactNode): React.CSSProperties | undefined {
  if (typeof value !== "string" && typeof value !== "number") return undefined;
  return { "--chars": Math.max(String(value).length, 1) } as React.CSSProperties;
}

/** One headline number. Three or four in a row at most: show what someone acts on. */
export function StatCard({
  label,
  value,
  hint,
  trend,
  className,
}: {
  label: React.ReactNode;
  value: React.ReactNode;
  hint?: React.ReactNode;
  /** A change against the previous period, e.g. "+12%"; up is good unless `invert`. */
  trend?: {
    value: string;
    direction: "up" | "down" | "flat";
    invert?: boolean;
  };
  className?: string;
}) {
  const good = trend && trend.direction !== "flat" && (trend.direction === "up") !== !!trend.invert;
  return (
    // min-w-0: a long amount never widens its column (on a phone that zooms the whole page out).
    // The card is a size container, so its figure can shrink to fit it (FIGURE_TYPE).
    <div
      className={cn(
        "min-w-0 rounded-xl border border-line bg-surface p-5 shadow-card [container-type:inline-size]",
        className,
      )}
    >
      <p className="text-sm text-fg-muted">{label}</p>
      <p
        className={cn("num mt-1.5 font-extrabold tracking-tight text-fg-heading", FIGURE_TYPE.stat)}
        style={figureStyle(value)}
      >
        {value}
      </p>
      {(hint || trend) && (
        <p className="mt-1 flex items-center gap-1.5 text-xs text-fg-subtle">
          {trend && (
            <span
              className={cn(
                "font-medium tabular-nums",
                trend.direction === "flat" ? "text-fg-muted" : good ? "text-success-fg" : "text-danger-fg",
              )}
            >
              {trend.value}
            </span>
          )}
          {hint}
        </p>
      )}
    </div>
  );
}
