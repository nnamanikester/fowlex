"use client";

import { FEATURES } from "@/lib/plans/features";

import { type BillingPageData } from "./types";

/** What the plan includes beyond the core, and what Fowlex added for the business on top. */
export function Includes({ data }: { data: BillingPageData }) {
  const own = data.plans.find((p) => p.key === data.plan?.key);
  const extras = (data.extras ?? []).filter((f) => FEATURES[f]);
  const included = (own?.features ?? []).filter((f) => FEATURES[f] && !FEATURES[f].core && !extras.includes(f));
  if (!(data.subscription || data.onPlan) || (!included.length && !extras.length)) return null;
  return (
    <div className="border-t border-line px-5 py-3 text-sm">
      <p className="text-xs text-fg-subtle">Included</p>
      <ul aria-label="What your plan includes" className="mt-1.5 flex flex-wrap gap-1.5">
        {included.map((f) => (
          <li key={f} className="rounded-full bg-surface-subtle px-2.5 py-0.5 text-fg">
            {FEATURES[f].label}
          </li>
        ))}
        {extras.map((f) => (
          <li key={f} className="flex items-center gap-1.5 rounded-full bg-info-subtle px-2.5 py-0.5 text-info-fg">
            {FEATURES[f].label} <span className="text-xs">· included by Fowlex</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
