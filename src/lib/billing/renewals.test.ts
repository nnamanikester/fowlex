import { Types } from "mongoose";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { periodReference } from "./charge";
import { renewDue, runBilling } from "./renewals";
import { subscriptionOf } from "./subscriptions";
import { GET as cron } from "@/app/api/cron/billing/route";
import { outbox } from "@/lib/email";
import { plansMigration } from "@/lib/migrations/2026-12-21-plans";
import { currentPlan } from "@/lib/plans/service";
import { BillingPaymentModel } from "@/models/billing-payment";
import { BusinessModel } from "@/models/business";
import { DealModel } from "@/models/deal";
import { SubscriptionModel } from "@/models/subscription";
import { actor, seatActors, seatMember } from "@/test/actors";
import { setupTestDb } from "@/test/db";
import { mockPaystack, type PaystackCall } from "@/test/paystack";

setupTestDb();

const APP = "https://app.fowlex.com";
const charges = (calls: PaystackCall[]) => calls.filter((c) => c.url.endsWith("/transaction/charge_authorization"));

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});
beforeEach(async () => {
  await plansMigration.up({ dryRun: false, log: () => {} });
  outbox().length = 0;
});

/** A business paying monthly for `plan`, its period ending at `end`, with a card unless `card: false`. */
async function paying(
  end: string,
  { plan = "growth", farms = 2, card = true, ...fields }: Record<string, unknown> = {},
) {
  const ada = actor({ email: `ada+${new Types.ObjectId()}@f.com` });
  await seatActors();
  const p = (await currentPlan(String(plan)))!;
  const endsAt = new Date(end);
  await SubscriptionModel.create({
    businessId: ada.businessId,
    planId: p.id,
    interval: "monthly",
    farmsPaidFor: Number(farms),
    status: "active",
    currentPeriodStart: new Date(endsAt.getTime() - 30 * 86_400_000),
    currentPeriodEnd: endsAt,
    nextChargeAt: endsAt,
    ...(card ? { authorizationCode: "AUTH_abc123", card: { last4: "4081", brand: "visa", email: ada.email } } : {}),
    ...fields,
  });
  await BusinessModel.updateOne({ _id: ada.businessId }, { planId: p.id });
  return ada;
}

describe("renewals", () => {
  it("running the job twice on the same day charges each due business once", async () => {
    const calls = mockPaystack();
    const one = await paying("2027-03-15T05:00:00Z");
    const two = await paying("2027-03-15T04:00:00Z");
    const later = await paying("2027-03-20T05:00:00Z");
    const now = new Date("2027-03-15T05:30:00Z");

    expect(await runBilling(now, APP)).toMatchObject({ renewed: 2 });
    expect(await runBilling(now, APP)).toMatchObject({ renewed: 0 });
    expect(await renewDue(new Date("2027-03-15T18:00:00Z"))).toBe(0);

    expect(charges(calls)).toHaveLength(2);
    expect(
      charges(calls)
        .map((c) => String(c.body!.reference))
        .sort(),
    ).toEqual(
      [
        periodReference(one.businessId, new Date("2027-03-15T05:00:00Z")),
        periodReference(two.businessId, new Date("2027-03-15T04:00:00Z")),
      ].sort(),
    );
    expect(periodReference(one.businessId, new Date("2027-03-15T05:00:00Z"))).toBe(`sub_${one.businessId}_20270315`);
    const renewedSub = (await subscriptionOf(one.businessId))!;
    expect(renewedSub).toMatchObject({ status: "active" });
    expect(renewedSub.currentPeriodStart!.toISOString()).toBe("2027-03-15T05:00:00.000Z");
    expect(renewedSub.currentPeriodEnd!.toISOString()).toBe("2027-04-15T05:00:00.000Z");
    expect(renewedSub.nextChargeAt).toEqual(renewedSub.currentPeriodEnd);
    expect(await BillingPaymentModel.countDocuments({ businessId: one.businessId, status: "success" })).toBe(1);
    expect((await subscriptionOf(later.businessId))!.currentPeriodEnd!.toISOString()).toBe("2027-03-20T05:00:00.000Z");
  });

  it("a payment Paystack hasn't settled is checked, not charged again, on the next run", async () => {
    let pending = true;
    const calls = mockPaystack({
      charge: () => ({ status: "pending" }),
      verify: () => (pending ? { status: "pending" } : {}),
    });
    const ada = await paying("2027-03-15T05:00:00Z");
    const now = new Date("2027-03-15T05:30:00Z");
    await runBilling(now, APP);
    expect((await subscriptionOf(ada.businessId))!.currentPeriodEnd!.toISOString()).toBe("2027-03-15T05:00:00.000Z");
    pending = false;
    await runBilling(now, APP);
    expect(charges(calls)).toHaveLength(1);
    expect((await subscriptionOf(ada.businessId))!.currentPeriodEnd!.toISOString()).toBe("2027-04-15T05:00:00.000Z");
  });

  it("a 30% deal ending 31 March: the March renewal is discounted, the April one full", async () => {
    const calls = mockPaystack();
    const ada = await paying("2027-03-15T05:00:00Z");
    await DealModel.create({
      businessId: ada.businessId,
      kind: "percent",
      value: 30,
      startsAt: new Date("2027-01-01T00:00:00+01:00"),
      endsAt: new Date("2027-03-31T23:59:59+01:00"),
      reason: "Launch partner pricing",
    });
    await runBilling(new Date("2027-03-15T05:30:00Z"), APP);
    await runBilling(new Date("2027-04-15T05:30:00Z"), APP);
    // Growth, 2 farms: ₦60,000; 30% off is ₦42,000; with VAT, ₦45,150 then ₦64,500.
    expect(charges(calls).map((c) => c.body!.amount)).toEqual([4_515_000, 6_450_000]);
    const payments = await BillingPaymentModel.find({ businessId: ada.businessId }).sort({ periodStart: 1 }).lean();
    expect(payments.map((p) => [p.discountKobo, p.vatKobo])).toEqual([
      [1_800_000, 315_000],
      [0, 450_000],
    ]);
  });

  it("moves to the plan set for its renewal, and charges that plan's price", async () => {
    const calls = mockPaystack();
    const ada = await paying("2027-03-15T05:00:00Z", { plan: "starter", farms: 1 });
    const pro = (await currentPlan("pro"))!;
    await BusinessModel.updateOne({ _id: ada.businessId }, { pendingPlanId: pro.id });
    await runBilling(new Date("2027-03-15T05:30:00Z"), APP);
    expect(charges(calls)[0].body!.amount).toBe(12_900_000);
    expect(String((await subscriptionOf(ada.businessId))!.planId)).toBe(pro.id);
    const business = (await BusinessModel.findOne({ _id: ada.businessId }).lean())!;
    expect(String(business.planId)).toBe(pro.id);
    expect(business.pendingPlanId).toBeNull();
  });

  it("renews a 100% deal without Paystack, and a business without a card goes past due", async () => {
    const calls = mockPaystack();
    const free = await paying("2027-03-15T05:00:00Z", { card: false });
    await DealModel.create({
      businessId: free.businessId,
      kind: "percent",
      value: 100,
      startsAt: new Date("2026-12-22T00:00:00Z"),
      reason: "On Fowlex before billing started",
    });
    const cardless = await paying("2027-03-15T05:00:00Z", { card: false });
    await runBilling(new Date("2027-03-15T05:30:00Z"), APP);
    expect(charges(calls)).toHaveLength(0);
    expect(await subscriptionOf(free.businessId)).toMatchObject({ status: "active" });
    expect((await subscriptionOf(free.businessId))!.currentPeriodEnd!.toISOString()).toBe("2027-04-15T05:00:00.000Z");
    expect(await BillingPaymentModel.findOne({ businessId: free.businessId }).lean()).toMatchObject({
      status: "success",
      amountKobo: 0,
      channel: "deal",
    });
    expect(await subscriptionOf(cardless.businessId)).toMatchObject({ status: "past_due", nextChargeAt: null });
    expect(await BillingPaymentModel.findOne({ businessId: cardless.businessId }).lean()).toMatchObject({
      status: "failed",
      failure: "No card on file",
    });
    // The next day the cardless one is tried again (the dunning's first retry, its own reference); the paid one isn't.
    await runBilling(new Date("2027-03-16T05:30:00Z"), APP);
    expect(await BillingPaymentModel.countDocuments({ businessId: cardless.businessId })).toBe(2);
    expect(await BillingPaymentModel.countDocuments({ businessId: free.businessId })).toBe(1);
  });

  it("cancels at the period's end when asked to, charging nothing", async () => {
    const calls = mockPaystack();
    const ada = await paying("2027-03-15T05:00:00Z", { cancelAtPeriodEnd: true });
    await runBilling(new Date("2027-03-15T05:30:00Z"), APP);
    expect(charges(calls)).toHaveLength(0);
    expect(await subscriptionOf(ada.businessId)).toMatchObject({ status: "cancelled", nextChargeAt: null });
  });

  it("refused by Paystack: past due", async () => {
    mockPaystack({
      charge: () => new Response(JSON.stringify({ status: false, message: "Invalid authorization" }), { status: 400 }),
    });
    const ada = await paying("2027-03-15T05:00:00Z");
    await runBilling(new Date("2027-03-15T05:30:00Z"), APP);
    expect(await subscriptionOf(ada.businessId)).toMatchObject({ status: "past_due" });
  });

  it("sends the deal-ending notice with the job", async () => {
    mockPaystack();
    const ada = await paying("2027-04-15T05:00:00Z");
    await seatMember(ada);
    await DealModel.create({
      businessId: ada.businessId,
      kind: "percent",
      value: 30,
      startsAt: new Date("2027-01-01T00:00:00+01:00"),
      endsAt: new Date("2027-03-31T23:59:59+01:00"),
      reason: "Launch partner pricing",
    });
    expect(await runBilling(new Date("2027-03-25T05:30:00Z"), APP)).toEqual({
      trialsEnded: 0,
      renewed: 0,
      retried: 0,
      readOnly: 0,
      trialReminders: 0,
      dealNotices: 1,
      expensesBooked: 0,
      invoicesSent: 0,
      deletionsScheduled: 0,
      posted: 0,
      health: expect.any(Number),
      // And the day's snapshot for the console's dashboard.
      snapshot: "2027-03-25",
    });
  });
});

describe("the billing cron route", () => {
  it("answers only Vercel's cron, then runs the job", async () => {
    vi.stubEnv("CRON_SECRET", "cron-secret");
    expect((await cron(new Request(`${APP}/api/cron/billing`))).status).toBe(401);
    const res = await cron(
      new Request(`${APP}/api/cron/billing`, { headers: { authorization: "Bearer cron-secret" } }),
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      trialsEnded: 0,
      renewed: 0,
      retried: 0,
      readOnly: 0,
      trialReminders: 0,
      dealNotices: 0,
      expensesBooked: 0,
      invoicesSent: 0,
      deletionsScheduled: 0,
      posted: 0,
      health: expect.any(Number),
      snapshot: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
    });
  });
});
