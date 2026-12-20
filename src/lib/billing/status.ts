/**
 * Where a business's subscription stands, and the moves between them. Kept free of server
 * imports: the billing page and the console read it too.
 *
 * - trialing: on a free trial of its plan;
 * - active: paid up for the period it's in;
 * - past_due: a renewal didn't go through, and it's being retried;
 * - grace: the retries are over, and it has a few days (PlatformSettings.graceDays) to pay;
 * - read_only: it didn't pay (or a trial ended with no card): it sees everything and changes
 *   nothing, until it pays;
 * - cancelled: it stopped; it keeps working to the end of the period it paid for, then reads only.
 *
 * Paying moves any of them to active. Nothing goes back to trialing: a trial is had once.
 */
export const SUBSCRIPTION_STATUSES = ["trialing", "active", "past_due", "grace", "read_only", "cancelled"] as const;
export type SubscriptionStatus = (typeof SUBSCRIPTION_STATUSES)[number];

export const INTERVALS = ["monthly", "yearly"] as const;
export type Interval = (typeof INTERVALS)[number];

/** The one table of legal moves: from each status, where it may go. */
export const MOVES: Record<SubscriptionStatus, readonly SubscriptionStatus[]> = {
  // Paid (or the card charged at the trial's end), the card refused, no card at the end, or stopped.
  trialing: ["active", "past_due", "read_only", "cancelled"],
  // A renewal refused, or stopped.
  active: ["past_due", "cancelled"],
  // Paid on a retry, the retries over, or stopped.
  past_due: ["active", "grace", "cancelled"],
  // Paid in time, or the grace days over.
  grace: ["active", "read_only", "cancelled"],
  // Paying turns everything back on.
  read_only: ["active", "cancelled"],
  // Paying again starts it again.
  cancelled: ["active"],
};

/** Whether a subscription may move from `from` to `to`. Staying where it is is not a move. */
export const canMove = (from: SubscriptionStatus, to: SubscriptionStatus) => from === to || MOVES[from].includes(to);

/** A move the table doesn't allow (read_only → trialing): a bug, never the caller's doing. */
export class IllegalMove extends Error {
  override name = "IllegalMove";
  constructor(
    readonly from: SubscriptionStatus,
    readonly to: SubscriptionStatus,
  ) {
    super(`A subscription can't move from ${from} to ${to}.`);
  }
}

/** Throws IllegalMove unless the table allows it. */
export function assertMove(from: SubscriptionStatus, to: SubscriptionStatus) {
  if (!canMove(from, to)) throw new IllegalMove(from, to);
}

/**
 * Past due, the one way the console counts it (the dashboard, the Businesses view, the
 * Subscriptions filter): a charge didn't go through and the business is being chased to pay, in
 * its retries (past_due) or its grace days after them (grace).
 */
export const PAST_DUE_STATUSES: readonly SubscriptionStatus[] = ["past_due", "grace"];
export const isPastDue = (status: string | null | undefined) =>
  (PAST_DUE_STATUSES as readonly string[]).includes(status ?? "");

/** What each status is called on screen. */
export const STATUS_LABELS: Record<SubscriptionStatus, string> = {
  trialing: "On trial",
  active: "Active",
  past_due: "Payment due",
  grace: "Payment overdue",
  read_only: "Read-only",
  cancelled: "Cancelled",
};

type Standing = {
  status: SubscriptionStatus;
  currentPeriodEnd?: Date | string | null;
  /** A trial that needs a card, still waiting for one (src/lib/billing/trials.ts). */
  trialAwaitingCard?: boolean | null;
};

/**
 * Whether a business with this subscription only reads: read_only; cancelled once the period it
 * paid for is over; or a trial that needs a card before it starts. A business with no
 * subscription at all (none made yet) is never read-only.
 */
export function isReadOnly(sub: Standing | null | undefined, now = new Date()) {
  if (!sub) return false;
  if (sub.status === "read_only") return true;
  if (sub.status === "trialing" && sub.trialAwaitingCard) return true;
  if (sub.status === "cancelled")
    return !sub.currentPeriodEnd || new Date(sub.currentPeriodEnd).getTime() <= now.getTime();
  return false;
}

/** The end of a period that starts at `start`: a month on (the same day, or the month's last), or a year. */
export function periodEnd(start: Date, interval: Interval) {
  const end = new Date(start);
  const day = end.getUTCDate();
  end.setUTCDate(1);
  end.setUTCMonth(end.getUTCMonth() + (interval === "yearly" ? 12 : 1));
  // 31 January plus a month is the last of February, not 3 March.
  const last = new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth() + 1, 0)).getUTCDate();
  end.setUTCDate(Math.min(day, last));
  return end;
}
