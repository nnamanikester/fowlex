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

type When = Date | string | null | undefined;

export type Standing = {
  status: SubscriptionStatus;
  currentPeriodEnd?: When;
  /** A trial that needs a card, still waiting for one (src/lib/billing/trials.ts). */
  trialAwaitingCard?: boolean | null;
  /** When a trial ends, and whether a card is on file to charge then (its authorization). */
  trialEndsAt?: When;
  authorizationCode?: string | null;
  /** A trial or period set to stop at its end. */
  cancelAtPeriodEnd?: boolean | null;
  /** The last of the grace days after a refused charge. */
  graceEndsAt?: When;
  /** Since when a charge was refused (kept once it turns read-only). */
  pastDueSince?: When;
};

const passed = (at: When, now: Date) => !!at && new Date(at).getTime() <= now.getTime();

/**
 * Why a business only reads, in one word for the screen:
 * - no_card: its trial waits for a card before it starts;
 * - trial_ended: the trial is over and nothing was paid;
 * - card_failed: a payment didn't go through, and its retries and grace days are over;
 * - cancelled: it stopped, and the period it paid for is over;
 * - unpaid: its plan has no trial and it hasn't paid yet (or Fowlex set it read-only).
 */
export type ReadOnlyReason = "no_card" | "trial_ended" | "card_failed" | "cancelled" | "unpaid";

/** What happened, in one line, for the read-only modal and banner. */
export const READ_ONLY_REASONS: Record<ReadOnlyReason, string> = {
  no_card: "Your free trial starts when you add a card.",
  trial_ended: "Your free trial has ended.",
  card_failed: "We couldn't charge your card for the subscription.",
  cancelled: "Your subscription has ended.",
  unpaid: "Your plan starts once it's paid for.",
};

/**
 * Why a business with this subscription only reads (ReadOnlyReason), or null when it doesn't:
 * read_only; cancelled once the period it paid for is over; a trial that needs a card before it
 * starts. A business with no subscription at all (none made yet) is never read-only.
 *
 * The daily job (src/lib/billing/renewals.ts) moves a subscription when its day comes, but it runs
 * once a day: until it does, a trial that ended with no card to charge (or set to stop) and grace
 * days that are over already read only, so nobody keeps working for free in between.
 */
export function readOnlyReason(sub: Standing | null | undefined, now = new Date()): ReadOnlyReason | null {
  if (!sub) return null;
  switch (sub.status) {
    case "trialing":
      if (sub.trialAwaitingCard) return "no_card";
      return passed(sub.trialEndsAt, now) && (!sub.authorizationCode || sub.cancelAtPeriodEnd) ? "trial_ended" : null;
    case "grace":
      return passed(sub.graceEndsAt, now) ? "card_failed" : null;
    case "cancelled":
      return !sub.currentPeriodEnd || passed(sub.currentPeriodEnd, now) ? "cancelled" : null;
    case "read_only":
      return sub.pastDueSince ? "card_failed" : sub.trialEndsAt ? "trial_ended" : "unpaid";
    default:
      return null;
  }
}

/** Whether a business with this subscription only reads (readOnlyReason). */
export function isReadOnly(sub: Standing | null | undefined, now = new Date()) {
  return readOnlyReason(sub, now) !== null;
}

/** The end of a period that starts at `start`: a month on (the same day, or the month's last), or a year. */
export function periodEnd(start: Date, interval: Interval) {
  return monthsOn(start, interval === "yearly" ? 12 : 1);
}

/** `months` months after `start`, counted in one go: the same day, or that month's last (31 January plus two is 31 March). */
export function monthsOn(start: Date, months: number) {
  const end = new Date(start);
  const day = end.getUTCDate();
  end.setUTCDate(1);
  end.setUTCMonth(end.getUTCMonth() + months);
  // 31 January plus a month is the last of February, not 3 March.
  const last = new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth() + 1, 0)).getUTCDate();
  end.setUTCDate(Math.min(day, last));
  return end;
}
