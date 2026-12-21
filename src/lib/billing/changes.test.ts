import { Types } from "mongoose";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { cancelPendingChange, changePlan, farmsAllowed, previewChange, whatIsLost } from "./changes";
import { billingOverview, startCheckout } from "./checkout";
import { settleBillingPayment } from "./payments";
import { runBilling } from "./renewals";
import { subscriptionOf } from "./subscriptions";
import { POST as change, DELETE as undo } from "@/app/api/billing/change/route";
import type { CurrentUser } from "@/lib/auth/current-user";
import { plansMigration } from "@/lib/migrations/2026-12-21-plans";
import { currentPlan } from "@/lib/plans/service";
import { BillingPaymentModel } from "@/models/billing-payment";
import { BusinessModel } from "@/models/business";
import { DealModel } from "@/models/deal";
import { FarmModel } from "@/models/farm";
import { SubscriptionModel } from "@/models/subscription";
import { actor, seatActors } from "@/test/actors";
import { setupTestDb } from "@/test/db";
import { mockPaystack, type PaystackCall } from "@/test/paystack";

const session = vi.hoisted(() => ({ user: null as CurrentUser | null }));
vi.mock("@/lib/auth/current-user", () => ({
  getSessionUser: async () => session.user,
  getCurrentUser: async () => session.user,
}));

setupTestDb();

const APP = "https://app.fowlex.com";
const START = new Date("2027-04-01T00:00:00+01:00");
const END = new Date("2027-05-01T00:00:00+01:00");
/** Halfway through April: 15 of its 30 days left. */
const HALFWAY = new Date("2027-04-16T00:00:00+01:00");
const charges = (calls: PaystackCall[]) => calls.filter((c) => c.url.endsWith("/charge_authorization"));
const checkouts = (calls: PaystackCall[]) => calls.filter((c) => c.url.endsWith("/transaction/initialize"));
const refusal = (p: Promise<unknown>) =>
  p.then(
    () => null,
    (e: { status: number; code: string; details?: unknown }) => ({
      status: e.status,
      code: e.code,
      details: e.details,
    }),
  );

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  session.user = null;
});
beforeEach(async () => {
  await plansMigration.up({ dryRun: false, log: () => {} });
});

/** Ada's business, paying for April on `plan`, with a card unless `card: false`, and `farms` open farms. */
async function paying({
  plan = "starter",
  interval = "monthly",
  farmsPaidFor = 1,
  open = 1,
  card = true,
  status = "active",
}: Record<string, unknown> = {}) {
  const ada = actor({ email: `ada+${new Types.ObjectId()}@f.com` });
  await seatActors();
  const p = (await currentPlan(String(plan)))!;
  await SubscriptionModel.create({
    businessId: ada.businessId,
    planId: p.id,
    interval: interval as "monthly" | "yearly",
    farmsPaidFor: Number(farmsPaidFor),
    status: status as "active",
    currentPeriodStart: START,
    currentPeriodEnd: interval === "yearly" ? new Date("2028-04-01T00:00:00+01:00") : END,
    nextChargeAt: END,
    ...(card ? { authorizationCode: "AUTH_abc123", card: { last4: "4081", brand: "visa", email: ada.email } } : {}),
  });
  await BusinessModel.updateOne({ _id: ada.businessId }, { planId: p.id });
  const farms = [String(ada.farmId)];
  for (let i = 1; i < Number(open); i++)
    farms.push(String((await FarmModel.create({ businessId: ada.businessId, name: `Farm ${i + 1}` }))._id));
  return { ada, farms };
}

describe("changing plan", () => {
  it("Starter to Growth halfway through the month charges half the difference, on the saved card, now", async () => {
    const calls = mockPaystack({ paidAt: "2027-04-16T09:00:00.000Z" });
    const { ada } = await paying();
    const input = { plan: "growth", interval: "monthly", farms: 2 };
    const preview = await previewChange(ada, input, HALFWAY);
    expect(preview).toMatchObject({ kind: "now", daysLeft: 15, daysInPeriod: 30, mustClose: 0 });
    // Growth ₦60,000 and Starter ₦25,000 a month: half the ₦35,000 difference, plus VAT.
    expect(preview.charge).toMatchObject({ afterDeal: 1_750_000, vat: 131_250, total: 1_881_250 });
    expect(preview.charge!.lines).toEqual([
      { kind: "plan", label: "Growth, monthly: 15 of 30 days", amount: 3_000_000 },
      { kind: "credit", label: "Less Starter, monthly: 15 of 30 days unused", amount: -1_250_000 },
      { kind: "vat", label: "VAT (7.5%)", amount: 131_250 },
    ]);

    expect(await changePlan(ada, input, APP, HALFWAY)).toMatchObject({ done: "now" });
    expect(charges(calls)).toHaveLength(1);
    expect(charges(calls)[0].body).toMatchObject({ amount: 1_881_250, authorization_code: "AUTH_abc123" });
    expect(String(charges(calls)[0].body!.reference)).toMatch(new RegExp(`^chg_${ada.businessId}_[0-9a-f]{10}$`));
    const sub = (await subscriptionOf(ada.businessId))!;
    const growth = (await currentPlan("growth"))!;
    expect(String(sub.planId)).toBe(growth.id);
    expect(sub).toMatchObject({ status: "active", farmsPaidFor: 2, interval: "monthly" });
    // The period stays as it was: the next renewal is Growth's full price on 1 May.
    expect(sub.currentPeriodStart).toEqual(START);
    expect(sub.currentPeriodEnd).toEqual(END);
    expect(String((await BusinessModel.findOne({ _id: ada.businessId }).lean())!.planId)).toBe(growth.id);
    expect(await BillingPaymentModel.findOne({ businessId: ada.businessId }).lean()).toMatchObject({
      method: "change",
      status: "success",
      amountKobo: 1_881_250,
      baseKobo: 3_000_000,
      discountKobo: 1_250_000,
      vatKobo: 131_250,
    });
  });

  it("a downgrade with 3 farms asks which to close, closes them, and switches at the renewal", async () => {
    const calls = mockPaystack({ paidAt: "2027-05-01T09:00:00.000Z" });
    const { ada, farms } = await paying({ plan: "growth", farmsPaidFor: 3, open: 3 });
    const input = { plan: "starter", interval: "monthly", farms: 1 };
    const preview = await previewChange(ada, input, HALFWAY);
    expect(preview).toMatchObject({ kind: "at_renewal", charge: null, allowedFarms: 1, mustClose: 2 });
    expect(preview.effectiveAt).toBe(END.toISOString());
    expect(preview.openFarms.map((f) => f.id)).toEqual(farms);
    // What switches off: Growth's features, and lower limits.
    expect(preview.lose.features.map((f) => f.label)).toContain("Payroll");
    expect(preview.lose.limits).toContainEqual({ key: "team", from: 15, to: 5 });
    expect(preview.lose.limits).toContainEqual({ key: "farms", from: null, to: 1 });

    expect(await refusal(changePlan(ada, input, APP, HALFWAY))).toMatchObject({
      status: 409,
      code: "choose_farms",
      details: { mustClose: 2 },
    });
    // Naming only one, or a farm that isn't theirs, isn't enough.
    expect(
      await refusal(
        changePlan(ada, { ...input, closeFarmIds: [farms[1], String(new Types.ObjectId())] }, APP, HALFWAY),
      ),
    ).toMatchObject({ code: "choose_farms" });
    expect(await FarmModel.countDocuments({ businessId: ada.businessId, status: "closed" })).toBe(0);

    const done = await changePlan(ada, { ...input, closeFarmIds: [farms[1], farms[2], farms[2]] }, APP, HALFWAY);
    expect(done).toMatchObject({ done: "at_renewal", effectiveAt: END.toISOString() });
    expect(charges(calls)).toHaveLength(0);
    const closed = await FarmModel.find({ businessId: ada.businessId, status: "closed" }, { _id: 1 }).lean();
    expect(closed.map((f) => String(f._id)).sort()).toEqual([farms[1], farms[2]].sort());
    // Still Growth until 1 May.
    const growth = (await currentPlan("growth"))!;
    expect(String((await subscriptionOf(ada.businessId))!.planId)).toBe(growth.id);
    expect((await billingOverview(ada.businessId, HALFWAY)).pending).toEqual({
      plan: "Starter",
      interval: "monthly",
      farms: 1,
      at: END.toISOString(),
    });

    // The renewal moves it, at Starter's price.
    await runBilling(new Date("2027-05-01T05:30:00Z"), APP);
    expect(charges(calls)[0].body!.amount).toBe(2_687_500);
    const sub = (await subscriptionOf(ada.businessId))!;
    expect(sub).toMatchObject({ farmsPaidFor: 1, pendingFarms: null, pendingInterval: null });
    expect(String(sub.planId)).toBe((await currentPlan("starter"))!.id);
    expect((await billingOverview(ada.businessId)).pending).toBeNull();
  });

  it("fewer farms waits for the renewal, and can be taken back", async () => {
    mockPaystack();
    const { ada } = await paying({ plan: "growth", farmsPaidFor: 3, open: 2 });
    const done = await changePlan(ada, { plan: "growth", interval: "monthly", farms: 2 }, APP, HALFWAY);
    expect(done).toMatchObject({ done: "at_renewal" });
    expect(await subscriptionOf(ada.businessId)).toMatchObject({ farmsPaidFor: 3, pendingFarms: 2 });
    expect((await BusinessModel.findOne({ _id: ada.businessId }).lean())!.pendingPlanId).toBeNull();
    expect((await billingOverview(ada.businessId, HALFWAY)).pending).toMatchObject({ plan: "Growth", farms: 2 });
    await cancelPendingChange(ada);
    expect(await subscriptionOf(ada.businessId)).toMatchObject({ pendingFarms: null, pendingInterval: null });
  });

  it("monthly to yearly starts a new year now, less the unused days of the month", async () => {
    const calls = mockPaystack({ paidAt: "2027-04-16T09:00:00.000Z" });
    const { ada } = await paying();
    const input = { plan: "starter", interval: "yearly", farms: 1 };
    const preview = await previewChange(ada, input, HALFWAY);
    // ₦250,000 a year, less ₦12,500 for 15 unused days of ₦25,000: ₦237,500, plus VAT.
    expect(preview).toMatchObject({ kind: "yearly_now", effectiveAt: HALFWAY.toISOString() });
    expect(preview.charge).toMatchObject({ afterDeal: 23_750_000, total: 25_531_250 });
    expect(preview.charge!.lines[0]).toEqual({
      kind: "plan",
      label: "Starter, yearly, from today",
      amount: 25_000_000,
    });
    await changePlan(ada, input, APP, HALFWAY);
    expect(charges(calls)[0].body!.amount).toBe(25_531_250);
    const sub = (await subscriptionOf(ada.businessId))!;
    expect(sub).toMatchObject({ interval: "yearly" });
    expect(sub.currentPeriodStart).toEqual(HALFWAY);
    expect(sub.currentPeriodEnd!.toISOString()).toBe("2028-04-15T23:00:00.000Z");
  });

  it("yearly to monthly waits for the year's end", async () => {
    mockPaystack();
    const { ada } = await paying({ interval: "yearly" });
    const preview = await previewChange(ada, { plan: "starter", interval: "monthly", farms: 1 }, HALFWAY);
    expect(preview).toMatchObject({ kind: "at_renewal", effectiveAt: "2028-03-31T23:00:00.000Z" });
  });

  it("a refused card, or none, pays the difference at checkout instead", async () => {
    const calls = mockPaystack({ charge: () => ({ status: "failed", gateway_response: "Declined" }) });
    const { ada } = await paying();
    const input = { plan: "growth", interval: "monthly", farms: 2 };
    const first = await changePlan(ada, input, APP, HALFWAY);
    expect(first).toMatchObject({ url: expect.stringMatching(/^https:\/\/checkout\.paystack\.com\/chg_/) });
    expect(checkouts(calls)[0].body).toMatchObject({ amount: 1_881_250, callback_url: `${APP}/settings/billing` });
    // Paid at checkout: applied once.
    const reference = String(checkouts(calls)[0].body!.reference);
    expect(await settleBillingPayment(reference, HALFWAY)).toBe("success");
    expect((await subscriptionOf(ada.businessId))!.farmsPaidFor).toBe(2);

    const cardless = await paying({ card: false });
    expect(await changePlan(cardless.ada, input, APP, HALFWAY)).toMatchObject({ url: expect.any(String) });
    expect(charges(calls)).toHaveLength(1);
  });

  it("a charge Paystack hasn't settled waits for the webhook", async () => {
    mockPaystack({ charge: () => ({ status: "pending" }) });
    const { ada } = await paying();
    expect(await changePlan(ada, { plan: "growth", interval: "monthly", farms: 2 }, APP, HALFWAY)).toMatchObject({
      done: "pending",
    });
  });

  it("nothing to pay under a 100% deal applies at once, without Paystack", async () => {
    const calls = mockPaystack();
    const { ada } = await paying({ card: false });
    await DealModel.create({
      businessId: ada.businessId,
      kind: "percent",
      value: 100,
      startsAt: new Date("2027-01-01T00:00:00Z"),
      reason: "On Fowlex before billing started",
    });
    expect(
      await changePlan(
        ada,
        { plan: "growth", interval: "monthly", farms: 2 },
        APP,
        new Date("2027-04-16T00:00:00+01:00"),
      ),
    ).toMatchObject({ done: "now" });
    expect(calls).toHaveLength(0);
    expect(await BillingPaymentModel.findOne({ businessId: ada.businessId }).lean()).toMatchObject({
      amountKobo: 0,
      channel: "deal",
      method: "change",
    });
  });

  it("checkout that changes nothing is refused and records nothing, however often it's clicked", async () => {
    const calls = mockPaystack();
    const { ada } = await paying({ card: false });
    await DealModel.create({
      businessId: ada.businessId,
      kind: "percent",
      value: 100,
      startsAt: new Date("2026-01-01T00:00:00Z"),
      reason: "On Fowlex before billing started",
    });
    const same = { plan: "starter", interval: "monthly", farms: 1 };
    for (let i = 0; i < 3; i++)
      expect(await refusal(startCheckout(ada, same, APP))).toMatchObject({ status: 409, code: "nothing_to_change" });
    expect(await BillingPaymentModel.countDocuments({ businessId: ada.businessId })).toBe(0);

    // A real change through checkout is a change: applied once, the period kept, not started again.
    const up = { plan: "growth", interval: "monthly", farms: 2 };
    expect(await startCheckout(ada, up, APP)).toMatchObject({ paid: true, change: { kind: "now" } });
    expect(await refusal(startCheckout(ada, up, APP))).toMatchObject({ code: "nothing_to_change" });
    expect(await BillingPaymentModel.countDocuments({ businessId: ada.businessId })).toBe(1);
    const sub = (await subscriptionOf(ada.businessId))!;
    expect(sub.currentPeriodStart).toEqual(START);
    expect(sub.currentPeriodEnd).toEqual(END);
    expect(sub.farmsPaidFor).toBe(2);
    expect(calls).toHaveLength(0);

    // With a card to charge, an upgrade at checkout goes to Paystack's checkout when the card is refused.
    mockPaystack({ charge: () => ({ status: "failed" }) });
    const carded = await paying();
    expect(await startCheckout(carded.ada, up, APP)).toMatchObject({ paid: false, url: expect.any(String) });
    // A trial on the same plan is refused too.
    const trial = await paying({ status: "trialing" });
    expect(await refusal(startCheckout(trial.ada, same, APP))).toMatchObject({ code: "nothing_to_change" });
  });

  it("lets a trial that only reads (over with no card, or waiting for one) pay for its own plan", async () => {
    mockPaystack();
    const same = { plan: "starter", interval: "monthly", farms: 1 };
    const ended = await paying({ status: "trialing", card: false });
    await SubscriptionModel.updateOne({ businessId: ended.ada.businessId }, { trialEndsAt: new Date(Date.now() - 1) });
    expect(await startCheckout(ended.ada, same, APP)).toMatchObject({ paid: false, url: expect.any(String) });
    const waiting = await paying({ status: "trialing", card: false });
    await SubscriptionModel.updateOne({ businessId: waiting.ada.businessId }, { trialAwaitingCard: true });
    expect(await startCheckout(waiting.ada, same, APP)).toMatchObject({ paid: false, url: expect.any(String) });
  });

  it("on a trial, the trial carries on with the new choice, charging nothing", async () => {
    const calls = mockPaystack();
    const { ada } = await paying({ status: "trialing" });
    expect(await changePlan(ada, { plan: "pro", interval: "yearly", farms: 5 }, APP, HALFWAY)).toMatchObject({
      done: "now",
    });
    expect(calls).toHaveLength(0);
    const sub = (await subscriptionOf(ada.businessId))!;
    expect(sub).toMatchObject({ status: "trialing", interval: "yearly", farmsPaidFor: 5 });
    expect(String(sub.planId)).toBe((await currentPlan("pro"))!.id);
  });

  it("refuses no change, a business that owes, and one with no subscription", async () => {
    mockPaystack();
    const { ada } = await paying();
    expect(
      await refusal(previewChange(ada, { plan: "starter", interval: "monthly", farms: 1 }, HALFWAY)),
    ).toMatchObject({
      status: 409,
      code: "nothing_to_change",
    });
    const owing = await paying({ status: "past_due" });
    expect(await refusal(previewChange(owing.ada, { plan: "growth", interval: "monthly", farms: 2 }))).toMatchObject({
      status: 409,
      code: "pay_first",
    });
    const fresh = actor({ email: "new@f.com" });
    await seatActors();
    expect(await refusal(previewChange(fresh, { plan: "growth", interval: "monthly", farms: 2 }))).toMatchObject({
      status: 409,
      code: "no_subscription",
    });
  });

  it("the route: previews, changes and takes back, for owners", async () => {
    mockPaystack();
    const { ada } = await paying({ plan: "growth", farmsPaidFor: 3, open: 1 });
    session.user = ada;
    const post = (body: unknown) =>
      change(new Request(`${APP}/api/billing/change`, { method: "POST", body: JSON.stringify(body) }));
    const preview = await post({ plan: "growth", interval: "monthly", farms: 2, preview: true });
    expect(preview.status).toBe(200);
    expect((await preview.json()).preview).toMatchObject({ kind: "at_renewal" });
    expect(await subscriptionOf(ada.businessId)).toMatchObject({ pendingFarms: null });
    const made = await post({ plan: "growth", interval: "monthly", farms: 2 });
    expect(await made.json()).toMatchObject({ done: "at_renewal" });
    expect(await subscriptionOf(ada.businessId)).toMatchObject({ pendingFarms: 2 });
    expect((await undo()).status).toBe(200);
    expect(await subscriptionOf(ada.businessId)).toMatchObject({ pendingFarms: null });
    session.user = { ...ada, role: "manager" };
    expect((await post({ plan: "growth", interval: "monthly", farms: 2, preview: true })).status).toBe(403);
  });
});

describe("what a change takes away, and the farms it allows", () => {
  it("lists the features and lower limits, and the farms a plan allows", () => {
    const from = {
      features: ["broilers", "payroll"] as const,
      limits: { farms: null, team: 15, houses: null, active_batches: 5 },
    };
    const to = { features: ["broilers"] as const, limits: { farms: 1, team: 15, houses: 10, active_batches: null } };
    expect(whatIsLost({ ...from, features: [...from.features] }, { ...to, features: [...to.features] })).toEqual({
      features: [{ key: "payroll", label: "Payroll" }],
      limits: [
        { key: "farms", from: null, to: 1 },
        { key: "houses", from: null, to: 10 },
      ],
    });
    expect(farmsAllowed({ limits: { ...to.limits, farms: 1 }, farmsIncluded: 1, extraFarmKobo: null }, 3)).toBe(1);
    expect(farmsAllowed({ limits: { ...to.limits, farms: null }, farmsIncluded: 2, extraFarmKobo: 2_000_000 }, 3)).toBe(
      3,
    );
    expect(
      farmsAllowed({ limits: { ...to.limits, farms: null }, farmsIncluded: null, extraFarmKobo: null }, 3),
    ).toBeNull();
  });
});
