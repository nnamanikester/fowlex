import * as React from "react";
import Link from "next/link";
import { ArrowDownRight, ArrowRight, ArrowUpRight, Minus } from "lucide-react";

import { Sparkline } from "./sparkline";
import { FIGURE_TYPE, figureStyle } from "./stat-card";
import { cn } from "@/lib/utils";

/**
 * A headline number on the Overview: what it is, the number, how it moved against the period before
 * (green when that's good, red when not; `invert` when down is good, like expenses or deaths), a line of
 * context and an optional trend line. With `href` the whole card opens the page where it's
 * explained (`selected` marks the one a chart beside it shows); without, it's a plain card.
 */
export function MetricCard({
  label,
  icon,
  value,
  delta,
  invert,
  comparedTo,
  hint,
  spark,
  href,
  action,
  valueText,
  selected,
  scroll,
  dense,
}: {
  /** The value in words for screen readers, when `value` isn't plain text (a compact figure). */
  valueText?: string;
  label: string;
  icon: React.ReactNode;
  value: React.ReactNode;
  delta?: { value: string; direction: "up" | "down" | "flat" } | null;
  invert?: boolean;
  /** "vs yesterday": what the delta compares against. */
  comparedTo?: string;
  hint?: React.ReactNode;
  spark?: number[];
  href?: string;
  /** Screen-reader and hover name of where the card goes, e.g. "Open reports". */
  action?: string;
  /** The card whose trend is on show (the console's dashboard): marked, and read out as current. */
  selected?: boolean;
  /** False keeps the page where it is when the card's link only changes what's shown. */
  scroll?: boolean;
  /** Two to a row on phones: the label, the number, its change and a small trend; no icon or context. */
  dense?: boolean;
}) {
  const good = delta && delta.direction !== "flat" && (delta.direction === "up") !== !!invert;
  const Arrow = !delta || delta.direction === "flat" ? Minus : delta.direction === "up" ? ArrowUpRight : ArrowDownRight;
  const body = (
    <>
      <div className="flex items-center justify-between gap-3">
        <p
          className={cn(
            "flex min-w-0 items-center gap-2 text-sm font-semibold text-fg-muted",
            dense && "max-sm:text-xs",
          )}
        >
          <span
            aria-hidden
            className={cn(
              "grid size-8 shrink-0 place-items-center rounded-lg bg-brand-subtle text-brand-fg [&_svg]:size-4",
              dense && "max-sm:hidden",
            )}
          >
            {icon}
          </span>
          <span className="truncate">{label}</span>
        </p>
        {href && (
          <ArrowRight
            aria-hidden
            className="size-4 shrink-0 -translate-x-1 text-fg-subtle opacity-0 transition-all group-hover:translate-x-0 group-hover:opacity-100"
          />
        )}
      </div>
      <p
        className={cn(
          "mt-3 font-extrabold leading-tight tracking-tight tabular-nums text-fg-heading",
          FIGURE_TYPE.metric,
          dense && cn("max-sm:mt-1.5", FIGURE_TYPE.dense),
        )}
        style={figureStyle(value)}
      >
        {value}
      </p>
      <p className="mt-1 flex min-h-5 flex-wrap items-center gap-x-1.5 text-xs text-fg-subtle">
        {delta && (
          <span
            className={cn(
              "inline-flex items-center gap-0.5 font-semibold tabular-nums",
              delta.direction === "flat" ? "text-fg-muted" : good ? "text-success-fg" : "text-danger-fg",
            )}
          >
            <Arrow className="size-3.5" aria-hidden />
            {delta.value}
          </span>
        )}
        {delta && comparedTo && <span className={cn(dense && "max-sm:hidden")}>{comparedTo}</span>}
        {hint && (
          <span className={cn("min-w-0 truncate", dense && "max-sm:hidden")}>
            {delta ? "· " : ""}
            {hint}
          </span>
        )}
      </p>
      {spark && (
        <div className={cn("mt-auto pt-3", dense && "max-sm:pt-2")}>
          <Sparkline values={spark} className={cn(dense && "max-sm:h-7")} />
        </div>
      )}
    </>
  );
  // As tall as the tallest card in its row, so a row reads as one.
  const frame = cn(
    // A size container: its figure shrinks to fit it (FIGURE_TYPE).
    "relative flex h-full min-w-0 flex-col rounded-xl border bg-surface p-5 shadow-card [container-type:inline-size]",
    dense && "max-sm:p-3.5",
  );
  if (!href) return <div className={cn(frame, "border-line")}>{body}</div>;
  return (
    <Link
      href={href}
      scroll={scroll}
      aria-current={selected ? "true" : undefined}
      aria-label={`${label}: ${valueText ?? (typeof value === "string" ? value : "")}. ${action ?? ""}`.trim()}
      className={cn(
        frame,
        "focus-ring group transition-[border-color,box-shadow] duration-200",
        selected ? "border-brand ring-1 ring-brand/30" : "border-line hover:border-line-strong",
      )}
    >
      {body}
    </Link>
  );
}
