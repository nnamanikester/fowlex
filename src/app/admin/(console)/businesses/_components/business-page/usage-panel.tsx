"use client";

import { Panel } from "@/components/kit/panel";
import type { BusinessProfile } from "@/lib/admin/business-profile";
import { cn } from "@/lib/utils";

export function UsagePanel({ usage }: { usage: BusinessProfile["usage"] }) {
  return (
    <Panel label="Usage" title="Usage against its plan" description="What it has now, against what its plan allows.">
      <ul className="grid gap-4 sm:grid-cols-2">
        {usage.map((u) => {
          const share = u.limit ? Math.min(1, u.used / u.limit) : 0;
          const tone = !u.limit ? "bg-brand" : share >= 1 ? "bg-danger" : share >= 0.8 ? "bg-warning" : "bg-brand";
          return (
            <li key={u.key} className="space-y-1.5">
              <div className="flex items-baseline justify-between gap-2 text-sm">
                <span className="font-semibold text-fg">{u.label}</span>
                <span className="num text-fg-muted">
                  {u.used} of {u.limit ?? "unlimited"}
                </span>
              </div>
              <div
                className="h-2 overflow-hidden rounded-full bg-surface-muted"
                role="meter"
                aria-label={`${u.label}: ${u.used} of ${u.limit ?? "unlimited"}`}
                aria-valuemin={0}
                aria-valuemax={u.limit ?? u.used}
                aria-valuenow={u.used}
              >
                <div className={cn("h-full rounded-full", tone)} style={{ width: `${u.limit ? share * 100 : 4}%` }} />
              </div>
            </li>
          );
        })}
      </ul>
    </Panel>
  );
}
