"use client";

import type { PlanChoiceData } from "../billing-page";
import { type Usage, usageLevel } from "@/lib/billing/recommend";
import { LIMITS } from "@/lib/plans/features";
import { cn } from "@/lib/utils";

import { usageText } from "./helpers";

/**
 * How much of each limit the business uses, as meters, with a calm nudge when one is near or at its
 * limit (and which plan has room).
 */
export function UsageMeters({
  usage,
  nudge,
  plan = null,
}: {
  usage: Usage[];
  nudge: string | null;
  /** The plan it's on: its farms are counted against those it includes, when it sells more. */
  plan?: Pick<PlanChoiceData, "farmsIncluded" | "extraFarmKobo"> | null;
}) {
  const shown = usage.filter((u) => u.limit != null || u.used > 0);
  if (!shown.length) return null;
  return (
    <div className="border-t border-line px-5 py-4">
      <ul aria-label="What you use" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {shown.map((u) => {
          const level = usageLevel(u);
          const share = u.limit ? Math.min(100, Math.round((u.used / u.limit) * 100)) : 0;
          return (
            <li key={u.key} className="space-y-1.5">
              <div className="flex items-baseline justify-between gap-2 text-sm">
                <span className="text-fg-muted">{LIMITS[u.key].label}</span>
                <span className={cn("num font-semibold", level === "ok" ? "text-fg" : "text-warning-fg")}>
                  {usageText(u, plan)}
                </span>
              </div>
              {u.limit != null && (
                <div
                  role="meter"
                  aria-label={LIMITS[u.key].label}
                  aria-valuemin={0}
                  aria-valuemax={u.limit}
                  aria-valuenow={Math.min(u.used, u.limit)}
                  className="h-1.5 overflow-hidden rounded-full bg-surface-muted"
                >
                  <div
                    className={cn("h-full rounded-full", level === "ok" ? "bg-brand" : "bg-warning")}
                    style={{ width: `${share}%` }}
                  />
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {nudge && (
        <p role="note" className="mt-3 text-sm text-warning-fg">
          {nudge}
        </p>
      )}
    </div>
  );
}
