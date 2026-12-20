import * as React from "react";

import { Panel } from "@/components/kit/panel";
import { FEATURES, type FeatureKey } from "@/lib/plans/features";
import { counted } from "@/lib/words";

export type UsageData = {
  from: string;
  to: string;
  areas: { area: string; label: string; feature: string | null; businesses: number; uses: number }[];
};

const day = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
const short = (iso: string) => day.format(new Date(`${iso}T12:00:00Z`));

/**
 * Each part of Fowlex, most used first: how many businesses used it in the window, as a bar against
 * the most-used part, and how many uses that was. The plan feature it belongs to, in small print.
 */
export function FeatureUsage({ usage }: { usage: UsageData }) {
  const top = Math.max(1, ...usage.areas.map((a) => a.businesses));
  return (
    <Panel
      label="Feature usage"
      title={`${short(usage.from)} to ${short(usage.to)}`}
      description="Businesses that used each part at least once."
      flush
    >
      <ul className="divide-y divide-line">
        {usage.areas.map((a) => (
          <li
            key={a.area}
            className="grid gap-2 px-5 py-3 sm:grid-cols-[minmax(0,14rem)_1fr_auto] sm:items-center sm:gap-4"
          >
            <span className="min-w-0">
              <span className="block truncate font-semibold text-fg">{a.label}</span>
              {a.feature && (
                <span className="block truncate text-xs text-fg-subtle">
                  {FEATURES[a.feature as FeatureKey]?.label ?? a.feature}
                </span>
              )}
            </span>
            <span className="h-2 rounded-full bg-surface-muted" aria-hidden>
              <span
                className="block h-2 rounded-full bg-brand"
                style={{ width: `${Math.round((a.businesses / top) * 100)}%` }}
              />
            </span>
            <span className="num text-sm text-fg sm:text-right">
              <span className="font-bold">{counted(a.businesses, "business", "businesses")}</span>
              <span className="text-fg-subtle"> · {counted(a.uses, "use")}</span>
            </span>
          </li>
        ))}
      </ul>
    </Panel>
  );
}
