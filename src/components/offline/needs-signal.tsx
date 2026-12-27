"use client";

import * as React from "react";
import { CloudOff } from "lucide-react";

import { useOnline } from "@/lib/offline/online";

/**
 * Something that can't wait on a phone (real money, proving who someone is, reaching someone
 * else): with no signal it's calmly disabled, says "Needs a signal" and why, and offers what can be
 * saved instead. With a signal it's the button as it is.
 */
export function NeedsSignal({
  reason,
  instead,
  children,
}: {
  /** Why, in a few words: "Paying through Paystack needs a signal." */
  reason: string;
  /** What can be done now instead ("Save it as owed"), if anything. */
  instead?: React.ReactNode;
  /** The button, given whether it's disabled. */
  children: (disabled: boolean) => React.ReactNode;
}) {
  const online = useOnline();
  if (online) return <>{children(false)}</>;
  return (
    <div className="space-y-2">
      {children(true)}
      <p className="flex items-start gap-1.5 text-sm text-fg-muted">
        <CloudOff className="mt-0.5 size-4 shrink-0" aria-hidden />
        <span>
          <span className="font-semibold text-fg">Needs a signal.</span> {reason}
        </span>
      </p>
      {instead}
    </div>
  );
}
