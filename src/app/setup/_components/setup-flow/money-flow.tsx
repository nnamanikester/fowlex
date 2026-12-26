"use client";

import * as React from "react";
import { CountUp } from "@/components/onboarding/motion";
import { formatMoney } from "@/lib/money";
import type { Charges } from "@/lib/money/charges";

/**
 * The money moving from the customer to you: what they pay counts up, a line carries it across,
 * and what you get counts up after it. The figures are the charges' own (chargesFor).
 */
export function MoneyFlow({ charges }: { charges: Charges }) {
  const money = (minor: number) => formatMoney(minor, charges.currency).replace(/\.00$/, "");
  return (
    <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-3 rounded-2xl border border-line bg-surface-subtle/60 p-4">
      <div className="ob-item min-w-0" style={{ "--ob-i": 4 } as React.CSSProperties}>
        <p className="text-xs font-semibold uppercase tracking-wide text-fg-subtle">Customer pays</p>
        <p className="text-lg font-bold text-fg-heading">
          <CountUp to={charges.total} format={money} />
        </p>
      </div>
      <span aria-hidden className="relative h-0.5 w-10 overflow-hidden rounded-full bg-line">
        <span className="ob-flow absolute inset-y-0 left-0 w-full rounded-full bg-brand" />
      </span>
      <div className="ob-item min-w-0 text-right" style={{ "--ob-i": 6 } as React.CSSProperties}>
        <p className="text-xs font-semibold uppercase tracking-wide text-fg-subtle">You get</p>
        <p className="text-lg font-bold text-success-fg">
          <CountUp to={charges.net} format={money} durationMs={1100} />
        </p>
      </div>
    </div>
  );
}
