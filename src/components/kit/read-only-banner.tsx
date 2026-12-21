"use client";

import Link from "next/link";
import { Eye } from "lucide-react";

import type { ReadOnlyReason } from "@/lib/billing/status";
import { useShowPlans } from "@/lib/read-only";
import { cn } from "@/lib/utils";

/** Where a read-only business pays: its billing page (owners only). */
export const BILLING_PAGE = "/settings/billing";

/** The banner's first words: what happened, as short as the modal's line. */
const BANNER_LINES: Record<ReadOnlyReason, string> = {
  no_card: "Read-only until a card is added.",
  trial_ended: "Your trial has ended: read-only until it's paid.",
  card_failed: "The payment didn't go through: read-only until it's paid.",
  cancelled: "Your subscription has ended: read-only until it's paid.",
  unpaid: "Read-only until the subscription is paid.",
};

/**
 * Across the top of every page while the business only reads (its subscription isn't paid), once
 * the modal (src/components/read-only) is closed: calm, not an alarm. What happened, that nothing
 * is lost, and "See plans" to open the modal again; outside the shell's gate, owners get a link to
 * pay. Everyone else is told who can.
 */
export function ReadOnlyBanner({
  canPay,
  reason = "unpaid",
  className,
}: {
  canPay: boolean;
  reason?: ReadOnlyReason;
  className?: string;
}) {
  const showPlans = useShowPlans();
  const action = "focus-ring shrink-0 rounded font-bold underline underline-offset-2";
  return (
    <div
      role="status"
      aria-label="Read-only"
      className={cn(
        "flex h-8 items-center justify-center gap-2.5 border-b border-info-line bg-info-subtle px-4 text-xs font-medium text-info-fg",
        className,
      )}
    >
      <Eye className="size-3.5 shrink-0" aria-hidden />
      <span className="truncate">
        {BANNER_LINES[reason]}
        <span className="hidden sm:inline"> Everything you recorded is here.</span>
        {!canPay && <span className="hidden sm:inline"> An owner can pay.</span>}
      </span>
      {showPlans ? (
        <button type="button" onClick={showPlans} className={action}>
          See plans
        </button>
      ) : (
        canPay && (
          <Link href={BILLING_PAGE} className={action}>
            Pay now
          </Link>
        )
      )}
    </div>
  );
}

const lagosDay = (iso: string) =>
  new Intl.DateTimeFormat("en-NG", { day: "numeric", month: "short", timeZone: "Africa/Lagos" }).format(new Date(iso));

/**
 * Across the top while a subscription payment is due (a refused charge being retried, or its grace
 * days): when the card is tried again, or the day it turns read-only, and, for owners, the way to
 * pay now. Shown every day until it's paid.
 */
export function PaymentDueBanner({
  canPay,
  due,
  className,
}: {
  canPay: boolean;
  due: { status: "past_due" | "grace"; nextRetryAt: string | null; graceEndsAt: string | null };
  className?: string;
}) {
  const next =
    due.status === "grace"
      ? due.graceEndsAt
        ? ` Read-only from ${lagosDay(due.graceEndsAt)} unless it's paid.`
        : " Read-only soon unless it's paid."
      : due.nextRetryAt
        ? ` We'll try the card again on ${lagosDay(due.nextRetryAt)}.`
        : "";
  return (
    <div
      role="status"
      aria-label="Payment due"
      className={cn(
        "flex h-8 items-center justify-center gap-2.5 border-b border-warning-line bg-warning-subtle px-4 text-xs font-medium text-warning-fg",
        className,
      )}
    >
      <span className="truncate">
        The subscription payment didn&apos;t go through.
        <span className="hidden sm:inline">{next}</span>
        {!canPay && <span className="hidden sm:inline"> An owner can pay.</span>}
      </span>
      {canPay && (
        <Link href={BILLING_PAGE} className="focus-ring shrink-0 rounded font-bold underline underline-offset-2">
          Pay now
        </Link>
      )}
    </div>
  );
}
