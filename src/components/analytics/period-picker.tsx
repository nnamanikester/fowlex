"use client";

import * as React from "react";
import { usePathname, useRouter } from "next/navigation";

import { Segmented } from "@/components/ui/segmented";
import { type Period, PERIOD_LABELS, PERIODS } from "@/lib/analytics/period";

/**
 * The period an analytics page covers, in the address (`?period=`) so a view can be shared and
 * survives a refresh. Other choices in the address are kept.
 */
export function PeriodPicker({
  value,
  options = PERIODS,
  param = "period",
}: {
  value: Period;
  options?: readonly Period[];
  param?: string;
}) {
  const router = useRouter();
  const path = usePathname();
  const [, start] = React.useTransition();
  return (
    // Five choices don't fit a phone's width: they keep their words and scroll sideways instead.
    <div className="-mx-4 overflow-x-auto px-4 sm:mx-0 sm:px-0">
      <Segmented
        label="Period"
        className="whitespace-nowrap"
        value={value}
        onChange={(next) => {
          const query = new URLSearchParams(window.location.search);
          query.set(param, next);
          start(() => router.replace(`${path}?${query}`, { scroll: false }));
        }}
        options={options.map((p) => ({ value: p, label: PERIOD_LABELS[p] }))}
      />
    </div>
  );
}
