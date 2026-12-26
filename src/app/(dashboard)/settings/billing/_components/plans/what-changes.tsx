"use client";

import type { BillingPageData, ChangePreviewData, PlanChoiceData } from "../billing-page";
import type { Interval } from "@/lib/billing/status";

import { day } from "./helpers";

/** In plain words, what happens when it's confirmed. */
export function WhatChanges({
  data,
  plan,
  interval,
  preview,
  changing,
}: {
  data: BillingPageData;
  plan: PlanChoiceData;
  interval: Interval;
  preview: ChangePreviewData | null;
  changing: boolean;
}) {
  let text: string;
  if (!changing) text = `You pay now, and ${plan.name} starts today, ${interval}.`;
  else if (!preview) return null;
  else if (preview.kind === "now")
    text = `${plan.name} starts now. You pay the difference for the ${preview.daysLeft} days left in this period, then the full price at each renewal.`;
  else if (preview.kind === "yearly_now")
    text = "A new year starts today, less the days of this month you've paid for and not used.";
  else if (preview.kind === "trial") text = `Your trial carries on with ${plan.name}. Nothing is charged now.`;
  else
    text = `${plan.name} starts on ${day(preview.effectiveAt)}. Until then everything stays as it is, and nothing is refunded.`;
  return (
    <p className="text-sm text-fg">
      {text}
      {data.deal && " Your deal counts in these prices."}
    </p>
  );
}
