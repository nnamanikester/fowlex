"use client";

import { day } from "./helpers";
import { type BillingPageData } from "./types";

/**
 * A refused charge, said plainly: what happens next (the next try, or the day it turns read-only),
 * and that paying below ends it at once.
 */
export function PaymentDue({ sub }: { sub: NonNullable<BillingPageData["subscription"]> }) {
  const next =
    sub.status === "grace"
      ? sub.graceEndsAt
        ? `Fowlex turns read-only on ${day(sub.graceEndsAt)} unless it's paid.`
        : "Fowlex turns read-only soon unless it's paid."
      : sub.nextRetryAt
        ? `We'll try your card again on ${day(sub.nextRetryAt)}.`
        : "We'll try your card again soon.";
  return (
    <p
      role="alert"
      className="rounded-lg border border-warning-line bg-warning-subtle px-4 py-3 text-sm text-warning-fg"
    >
      <span className="font-semibold">Your last payment didn&apos;t go through.</span> {next} Pay below, by card or
      transfer, and everything carries on at once.
    </p>
  );
}
