import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { periodReference } from "./charge";
import { subscriptionOf } from "./subscriptions";
import { endTrials, sendTrialReminders } from "./trials";
import { createBusiness } from "@/lib/businesses/service";
import { outbox } from "@/lib/email";
import { plansMigration } from "@/lib/migrations/2026-12-21-plans";
import { BillingPaymentModel } from "@/models/billing-payment";
import { SubscriptionModel } from "@/models/subscription";
import { actor, seatMember } from "@/test/actors";
import { setupTestDb } from "@/test/db";
import { mockPaystack } from "@/test/paystack";

setupTestDb();

const DAY = 86_400_000;
const APP = "https://app.fowlex.com";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});
beforeEach(async () => {
  await plansMigration.up({ dryRun: false, log: () => {} });
  outbox().length = 0;
});

/** A business on a Starter trial, with Ada as owner; a card on file when `card`. */
async function onTrial({ card = false } = {}) {
  const business = await createBusiness({ name: "Harbour Birds", plan: "starter" });
  const businessId = String(business._id);
  await seatMember(actor({ businessId, email: "ada@f.com" }));
  if (card)
    await SubscriptionModel.updateOne(
      { businessId },
      { authorizationCode: "AUTH_abc123", card: { last4: "4081", brand: "visa", email: "ada@f.com" } },
    );
  return { businessId, ends: (await subscriptionOf(businessId))!.trialEndsAt! };
}

describe("a trial's end", () => {
  it("charges the saved card for the first month, from the trial's end, once", async () => {
    const { businessId, ends } = await onTrial({ card: true });
    const calls = mockPaystack();
    const now = new Date(ends.getTime() + 3_600_000);
    expect(await endTrials(now, APP)).toBe(1);
    const charge = calls.find((c) => c.url.endsWith("/charge_authorization"))!;
    expect(charge.body).toMatchObject({
      authorization_code: "AUTH_abc123",
      email: "ada@f.com",
      amount: 2_687_500,
      reference: periodReference(businessId, ends),
    });
    const sub = (await subscriptionOf(businessId))!;
    expect(sub).toMatchObject({ status: "active", trialEndsAt: null });
    expect(sub.currentPeriodStart).toEqual(ends);
    expect(sub.nextChargeAt!.getTime() - ends.getTime()).toBeGreaterThanOrEqual(28 * DAY);
    const payment = (await BillingPaymentModel.findOne({ businessId }).lean())!;
    expect(payment).toMatchObject({ method: "trial_end", status: "success", amountKobo: 2_687_500 });
    // The job again: no longer trialing, nothing charged.
    expect(await endTrials(now, APP)).toBe(0);
    expect(calls.filter((c) => c.url.endsWith("/charge_authorization"))).toHaveLength(1);
  });

  it("a refused card leaves it past due, for the retries", async () => {
    const { businessId, ends } = await onTrial({ card: true });
    mockPaystack({ charge: () => ({ status: "failed", gateway_response: "Insufficient funds" }) });
    await endTrials(new Date(ends.getTime() + 1), APP);
    expect(await subscriptionOf(businessId)).toMatchObject({ status: "past_due", nextChargeAt: null });
    expect(await BillingPaymentModel.findOne({ businessId }).lean()).toMatchObject({
      status: "failed",
      failure: "Insufficient funds",
    });
  });
});

describe("trial reminders", () => {
  it("reminds the owners 7, 3 and 1 days before the end, once each, saying what happens", async () => {
    const { ends } = await onTrial();
    const at = (daysLeft: number) => new Date(ends.getTime() - daysLeft * DAY + 3_600_000);
    expect(await sendTrialReminders(at(8), APP)).toBe(0);
    expect(await sendTrialReminders(at(7), APP)).toBe(1);
    expect(await sendTrialReminders(at(7), APP)).toBe(0);
    expect(await sendTrialReminders(at(5), APP)).toBe(0);
    expect(await sendTrialReminders(at(3), APP)).toBe(1);
    expect(await sendTrialReminders(at(1), APP)).toBe(1);
    expect(outbox().map((m) => m.subject)).toEqual([
      "Your Fowlex trial ends in 7 days",
      "Your Fowlex trial ends in 3 days",
      "Your Fowlex trial ends tomorrow",
    ]);
    expect(outbox()[0].text).toContain("Choose a plan and pay by card or transfer");
    expect(outbox()[0].text).toContain(`${APP}/settings/billing`);
  });

  it("tells an owner with a card that it's charged then", async () => {
    const { ends } = await onTrial({ card: true });
    await sendTrialReminders(new Date(ends.getTime() - 3 * DAY + 60_000), APP);
    expect(outbox()[0].text).toContain("Your card on file is charged then");
  });
});
