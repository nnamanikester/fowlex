"use client";

import { cn } from "@/lib/utils";

const TONES = {
  neutral: "bg-brand",
  good: "bg-success",
  watch: "bg-warning",
  bad: "bg-danger",
} as const;

export function Kpi({
  label,
  value,
  detail,
  bar,
  tone = "neutral",
}: {
  label: string;
  value: string;
  detail: string;
  bar?: number | null;
  tone?: keyof typeof TONES;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-2 rounded-xl border border-line bg-surface p-5 shadow-card">
      <p className="flex items-center gap-2 text-sm text-fg-muted">
        <span aria-hidden className={cn("size-2 rounded-full", TONES[tone])} />
        {label}
      </p>
      <p className="num text-2xl font-extrabold tracking-tight text-fg-heading [overflow-wrap:anywhere]">{value}</p>
      {bar !== undefined && bar !== null && (
        <div
          className="h-1.5 overflow-hidden rounded-full bg-surface-muted"
          role="meter"
          aria-label={`${label}: ${bar}%`}
          aria-valuenow={bar}
          aria-valuemin={0}
          aria-valuemax={100}
        >
          <div className={cn("h-full rounded-full", TONES[tone])} style={{ width: `${bar}%` }} />
        </div>
      )}
      <p className="text-sm text-fg-muted">{detail}</p>
    </div>
  );
}
