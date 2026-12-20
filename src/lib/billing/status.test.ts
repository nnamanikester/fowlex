import { describe, expect, it } from "vitest";

import {
  assertMove,
  canMove,
  IllegalMove,
  isReadOnly,
  MOVES,
  monthsOn,
  periodEnd,
  READ_ONLY_REASONS,
  readOnlyReason,
  SUBSCRIPTION_STATUSES,
  type SubscriptionStatus,
} from "./status";

/** Every move the business rules allow, written out once more by hand. */
const LEGAL: [SubscriptionStatus, SubscriptionStatus][] = [
  ["trialing", "active"],
  ["trialing", "past_due"],
  ["trialing", "read_only"],
  ["trialing", "cancelled"],
  ["active", "past_due"],
  ["active", "cancelled"],
  ["past_due", "active"],
  ["past_due", "grace"],
  ["past_due", "cancelled"],
  ["grace", "active"],
  ["grace", "read_only"],
  ["grace", "cancelled"],
  ["read_only", "active"],
  ["read_only", "cancelled"],
  ["cancelled", "active"],
];

describe("the subscription status machine", () => {
  it.each(LEGAL)("allows %s → %s", (from, to) => {
    expect(canMove(from, to)).toBe(true);
    expect(() => assertMove(from, to)).not.toThrow();
  });

  it("refuses every other move, read_only → trialing among them", () => {
    const legal = new Set(LEGAL.map(([a, b]) => `${a}>${b}`));
    let refused = 0;
    for (const from of SUBSCRIPTION_STATUSES)
      for (const to of SUBSCRIPTION_STATUSES) {
        if (from === to || legal.has(`${from}>${to}`)) continue;
        expect(canMove(from, to)).toBe(false);
        expect(() => assertMove(from, to)).toThrow(IllegalMove);
        refused++;
      }
    expect(refused).toBe(6 * 5 - LEGAL.length);
    expect(() => assertMove("read_only", "trialing")).toThrow("A subscription can't move from read_only to trialing.");
    // Nothing goes back to a trial.
    expect(SUBSCRIPTION_STATUSES.filter((s) => MOVES[s].includes("trialing"))).toEqual([]);
  });

  it("treats staying where it is as no move", () => {
    for (const s of SUBSCRIPTION_STATUSES) expect(canMove(s, s)).toBe(true);
  });
});

describe("isReadOnly", () => {
  const now = new Date("2027-03-10T08:00:00Z");
  it("is read-only when read_only, or cancelled after the period paid for, or a trial waiting for a card", () => {
    expect(isReadOnly(null, now)).toBe(false);
    expect(isReadOnly({ status: "read_only" }, now)).toBe(true);
    expect(isReadOnly({ status: "active" }, now)).toBe(false);
    expect(isReadOnly({ status: "past_due" }, now)).toBe(false);
    expect(isReadOnly({ status: "grace" }, now)).toBe(false);
    expect(isReadOnly({ status: "trialing" }, now)).toBe(false);
    expect(isReadOnly({ status: "trialing", trialAwaitingCard: true }, now)).toBe(true);
    expect(isReadOnly({ status: "cancelled", currentPeriodEnd: "2027-03-20T00:00:00Z" }, now)).toBe(false);
    expect(isReadOnly({ status: "cancelled", currentPeriodEnd: new Date("2027-03-01") }, now)).toBe(true);
    expect(isReadOnly({ status: "cancelled", currentPeriodEnd: null }, now)).toBe(true);
  });

  it("reads only as soon as a trial with no card ends, before the daily job moves it", () => {
    const ended = { status: "trialing" as const, trialEndsAt: "2027-03-10T07:00:00Z" };
    expect(isReadOnly(ended, now)).toBe(true);
    expect(isReadOnly({ ...ended, trialEndsAt: "2027-03-11T00:00:00Z" }, now)).toBe(false);
    // A card on file is charged by the job: until then it carries on.
    expect(isReadOnly({ ...ended, authorizationCode: "AUTH_x" }, now)).toBe(false);
    // Set to stop at the trial's end: it stops then, card or not.
    expect(isReadOnly({ ...ended, authorizationCode: "AUTH_x", cancelAtPeriodEnd: true }, now)).toBe(true);
  });

  it("reads only as soon as the grace days are over", () => {
    expect(isReadOnly({ status: "grace", graceEndsAt: "2027-03-10T07:59:00Z" }, now)).toBe(true);
    expect(isReadOnly({ status: "grace", graceEndsAt: "2027-03-12T00:00:00Z" }, now)).toBe(false);
    expect(isReadOnly({ status: "grace", graceEndsAt: null }, now)).toBe(false);
  });

  it("says why, in one line", () => {
    expect(readOnlyReason(null, now)).toBeNull();
    expect(readOnlyReason({ status: "active" }, now)).toBeNull();
    expect(readOnlyReason({ status: "trialing", trialAwaitingCard: true }, now)).toBe("no_card");
    expect(readOnlyReason({ status: "trialing", trialEndsAt: new Date("2027-03-01") }, now)).toBe("trial_ended");
    expect(readOnlyReason({ status: "read_only", trialEndsAt: new Date("2027-03-01") }, now)).toBe("trial_ended");
    expect(
      readOnlyReason({ status: "read_only", trialEndsAt: new Date("2027-03-01"), pastDueSince: new Date() }, now),
    ).toBe("card_failed");
    expect(readOnlyReason({ status: "grace", graceEndsAt: new Date("2027-03-01") }, now)).toBe("card_failed");
    expect(readOnlyReason({ status: "cancelled", currentPeriodEnd: null }, now)).toBe("cancelled");
    expect(readOnlyReason({ status: "read_only" }, now)).toBe("unpaid");
    for (const line of Object.values(READ_ONLY_REASONS)) expect(line).toMatch(/\.$/);
  });

  it("reads the clock when none is given", () => {
    expect(isReadOnly({ status: "cancelled", currentPeriodEnd: new Date(Date.now() + 60_000) })).toBe(false);
  });
});

describe("monthsOn", () => {
  it("counts the months in one go, so a short month on the way never cuts the day", () => {
    expect(monthsOn(new Date("2027-01-31T05:00:00Z"), 2).toISOString()).toBe("2027-03-31T05:00:00.000Z");
    expect(monthsOn(new Date("2026-12-31T05:00:00Z"), 2).toISOString()).toBe("2027-02-28T05:00:00.000Z");
    expect(monthsOn(new Date("2027-12-31T05:00:00Z"), 2).toISOString()).toBe("2028-02-29T05:00:00.000Z");
    expect(monthsOn(new Date("2027-10-15T05:00:00Z"), 24).toISOString()).toBe("2029-10-15T05:00:00.000Z");
  });
});

describe("periodEnd", () => {
  it("is a month on, the same day, or the month's last day when it has fewer", () => {
    expect(periodEnd(new Date("2027-01-15T05:00:00Z"), "monthly").toISOString()).toBe("2027-02-15T05:00:00.000Z");
    expect(periodEnd(new Date("2027-01-31T05:00:00Z"), "monthly").toISOString()).toBe("2027-02-28T05:00:00.000Z");
    expect(periodEnd(new Date("2027-12-31T05:00:00Z"), "monthly").toISOString()).toBe("2028-01-31T05:00:00.000Z");
  });

  it("is a year on for yearly, 29 February landing on the 28th", () => {
    expect(periodEnd(new Date("2027-03-01T05:00:00Z"), "yearly").toISOString()).toBe("2028-03-01T05:00:00.000Z");
    expect(periodEnd(new Date("2028-02-29T05:00:00Z"), "yearly").toISOString()).toBe("2029-02-28T05:00:00.000Z");
  });
});
