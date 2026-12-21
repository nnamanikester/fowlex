import { Types } from "mongoose";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { periodReference, retryReference } from "./charge";
import { startCheckout } from "./checkout";
import { lagosDayStart, onChargeFailed, runDunning } from "./dunning";
import { settleBillingPayment } from "./payments";
import { runBilling } from "./renewals";
import { businessReadOnly, paymentDue, subscriptionOf, subscriptionView } from "./subscriptions";
import { outbox } from "@/lib/email";
import { plansMigration } from "@/lib/migrations/2026-12-21-plans";
import { currentPlan } from "@/lib/plans/service";
import { BillingPaymentModel } from "@/models/billing-payment";
import { BusinessModel } from "@/models/business";
import { PlatformSettingsModel } from "@/models/platform-settings";
import { SubscriptionModel } from "@/models/subscription";
import { actor, seatMember } from "@/test/actors";
import { setupTestDb } from "@/test/db";
import { mockPaystack, type PaystackCall } from "@/test/paystack";

setupTestDb();

const APP = "https://app.fowlex.com";
const charges = (calls: PaystackCall[]) => calls.filter((c) => c.url.endsWith("/transaction/charge_authorization"));
/** The daily job's time on a day in March 2027: 05:30 UTC, 06:30 in Lagos. */
const on = (day: number) => new Date(`2027-03-${String(day).padStart(2, "0")}T05:30:00Z`);

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});
beforeEach(async () => {
  await plansMigration.up({ dryRun: false, log: () => {} });
  outbox().length = 0;
});

/** Ada's business on Growth, monthly, 2 farms, its period ending 15 March, with a card unless `card: false`. */
async function paying({ card = true } = {}) {
  const ada = actor({ email: `ada+${new Types.ObjectId()}@f.com` });
  await seatMember(ada);
  const growth = (await currentPlan("growth"))!;
  const end = new Date("2027-03-15T05:00:00Z");
  await SubscriptionModel.create({
    businessId: ada.businessId,
    planId: growth.id,
    interval: "monthly",
    farmsPaidFor: 2,
    status: "active",
    currentPeriodStart: new Date("2027-02-15T05:00:00Z"),
    currentPeriodEnd: end,
    nextChargeAt: end,
    ...(card ? { authorizationCode: "AUTH_abc123", card: { last4: "4081", brand: "visa", email: ada.email } } : {}),
  });
  await BusinessModel.updateOne({ _id: ada.businessId }, { planId: growth.id });
  return { ada, end };
}

const declined = () =>
  mockPaystack({
    charge: () => ({ status: "failed", gateway_response: "Declined" }),
    paidAt: "2027-03-28T09:00:00.000Z",
  });
const mailTo = (email: string) => outbox().filter((m) => m.to === email);

describe("failed payments, with the console's retries", () => {
  it("tries again on the days Settings gives (2 then 4), then grace", async () => {
    declined();
    const { ada } = await paying();
    await PlatformSettingsModel.updateOne({ key: "platform" }, { $set: { retryDays: [2, 4] } }, { upsert: true });
    await runBilling(on(15), APP);
    expect((await subscriptionOf(ada.businessId))!.nextRetryAt).toEqual(lagosDayStart("2027-03-17"));
    expect(await runBilling(on(16), APP)).toMatchObject({ retried: 0 });
    await runBilling(on(17), APP);
    expect((await subscriptionOf(ada.businessId))!).toMatchObject({ status: "past_due", retriesDone: 1 });
    expect((await subscriptionOf(ada.businessId))!.nextRetryAt).toEqual(lagosDayStart("2027-03-19"));
    await runBilling(on(19), APP);
    expect((await subscriptionOf(ada.businessId))!).toMatchObject({ status: "grace", retriesDone: 2 });
  });
});

describe("failed payments", () => {
  it("a declined card: past due, retried after 1, 3 and 5 days, grace, then read-only; paying restores it", async () => {
    const calls = declined();
    const { ada, end } = await paying();

    // 15 March: the renewal is refused.
    await runBilling(on(15), APP);
    let sub = (await subscriptionOf(ada.businessId))!;
    expect(sub).toMatchObject({ status: "past_due", retriesDone: 0, nextChargeAt: null });
    expect(sub.nextRetryAt).toEqual(lagosDayStart("2027-03-16"));
    expect(await paymentDue(ada.businessId)).toEqual({
      status: "past_due",
      nextRetryAt: "2027-03-15T23:00:00.000Z",
      graceEndsAt: null,
    });
    const first = mailTo(ada.email);
    expect(first).toHaveLength(1);
    expect(first[0].subject).toBe("Your Fowlex payment didn't go through");
    expect(first[0].text).toContain("₦64,500.00");
    expect(first[0].text).toContain("(Declined)");
    expect(first[0].text).toContain("16 March 2027");
    expect(first[0].text).toContain(`${APP}/settings/billing`);

    // 16 March: the first retry, once however often the job runs.
    expect(await runBilling(on(16), APP)).toMatchObject({ retried: 1 });
    expect(await runBilling(on(16), APP)).toMatchObject({ retried: 0 });
    expect((await subscriptionOf(ada.businessId))!).toMatchObject({ status: "past_due", retriesDone: 1 });
    expect((await subscriptionOf(ada.businessId))!.nextRetryAt).toEqual(lagosDayStart("2027-03-18"));
    // 17 March: nothing.
    expect(await runBilling(on(17), APP)).toMatchObject({ retried: 0 });
    // 18 March: the second; 20 March: the third and last, then grace for 7 days.
    await runBilling(on(18), APP);
    expect((await subscriptionOf(ada.businessId))!.nextRetryAt).toEqual(lagosDayStart("2027-03-20"));
    await runBilling(on(19), APP);
    await runBilling(on(20), APP);
    sub = (await subscriptionOf(ada.businessId))!;
    expect(sub).toMatchObject({ status: "grace", retriesDone: 3, nextRetryAt: null });
    expect(sub.graceEndsAt).toEqual(lagosDayStart("2027-03-27"));
    expect(await businessReadOnly(ada.businessId, on(20))).toBe(false);
    const overdue = mailTo(ada.email).at(-1)!;
    expect(overdue.subject).toBe("Your Fowlex subscription is overdue");
    expect(overdue.text).toContain("Pay by 27 March 2027");

    // Each try charged once, with its own reference.
    expect(charges(calls).map((c) => c.body!.reference)).toEqual([
      periodReference(ada.businessId, end),
      retryReference(ada.businessId, end, 1),
      retryReference(ada.businessId, end, 2),
      retryReference(ada.businessId, end, 3),
    ]);
    expect(retryReference(ada.businessId, end, 2)).toBe(`sub_${ada.businessId}_20270315_r2`);
    expect(await BillingPaymentModel.countDocuments({ businessId: ada.businessId, status: "failed" })).toBe(4);

    // 26 March: still grace. 27 March: read-only.
    expect(await runBilling(on(26), APP)).toMatchObject({ readOnly: 0 });
    expect((await subscriptionOf(ada.businessId))!.status).toBe("grace");
    expect(await runBilling(on(27), APP)).toMatchObject({ readOnly: 1 });
    expect(await runBilling(on(27), APP)).toMatchObject({ readOnly: 0 });
    expect((await subscriptionOf(ada.businessId))!.status).toBe("read_only");
    expect(await businessReadOnly(ada.businessId, on(27))).toBe(true);
    expect(await paymentDue(ada.businessId)).toBeNull();
    expect(mailTo(ada.email).at(-1)!.subject).toBe("Fowlex is read-only until your subscription is paid");
    // Emailed each time: the refusal, each retry, then read-only.
    expect(mailTo(ada.email)).toHaveLength(5);

    // Ada pays on the billing page: active at once, everything cleared.
    const { reference } = await startCheckout(ada, { plan: "growth", interval: "monthly", farms: 2 }, APP);
    expect(await settleBillingPayment(reference!, on(28))).toBe("success");
    const paid = (await subscriptionView(ada.businessId))!;
    expect(paid).toMatchObject({
      status: "active",
      retriesDone: 0,
      pastDueSince: null,
      nextRetryAt: null,
      graceEndsAt: null,
    });
    expect(await businessReadOnly(ada.businessId, on(28))).toBe(false);
    // Nothing more is tried.
    await runBilling(on(29), APP);
    expect(charges(calls)).toHaveLength(4);
  });

  it("a retry that goes through makes it active for the period it was for", async () => {
    let refuse = true;
    const calls = mockPaystack({ charge: () => (refuse ? { status: "failed", gateway_response: "Declined" } : {}) });
    const { ada } = await paying();
    await runBilling(on(15), APP);
    refuse = false;
    await runBilling(on(16), APP);
    const sub = (await subscriptionOf(ada.businessId))!;
    expect(sub).toMatchObject({ status: "active", retriesDone: 0, pastDueSince: null, nextRetryAt: null });
    expect(sub.currentPeriodStart!.toISOString()).toBe("2027-03-15T05:00:00.000Z");
    expect(sub.currentPeriodEnd!.toISOString()).toBe("2027-04-15T05:00:00.000Z");
    expect(charges(calls)).toHaveLength(2);
  });

  it("with no grace days, the last refusal turns it read-only at once", async () => {
    declined();
    await PlatformSettingsModel.create({ key: "platform", graceDays: 0 });
    const { ada } = await paying({ card: false });
    for (const day of [15, 16, 18, 20]) await runBilling(on(day), APP);
    expect((await subscriptionOf(ada.businessId))!).toMatchObject({ status: "read_only", graceEndsAt: null });
    expect(await BillingPaymentModel.countDocuments({ businessId: ada.businessId, failure: "No card on file" })).toBe(
      4,
    );
    expect(mailTo(ada.email).at(-1)!.subject).toBe("Fowlex is read-only until your subscription is paid");
  });

  it("each step is taken once, and only from where it belongs", async () => {
    mockPaystack();
    const { ada } = await paying();
    const now = on(15);
    expect(await onChargeFailed(new Types.ObjectId(), { now })).toBeNull();
    // A retry for a subscription that isn't past due does nothing.
    expect(await onChargeFailed(ada.businessId, { now, attempt: 1 })).toBeNull();
    expect(await onChargeFailed(ada.businessId, { now })).not.toBeNull();
    expect(await onChargeFailed(ada.businessId, { now })).toBeNull();
    expect(await onChargeFailed(ada.businessId, { now, attempt: 1 })).not.toBeNull();
    expect(await onChargeFailed(ada.businessId, { now, attempt: 1 })).toBeNull();
    expect(mailTo(ada.email)).toHaveLength(2);
    // An email that can't be sent never stops the move.
    vi.stubEnv("RESEND_API_KEY", "re_test");
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("down", { status: 500 })),
    );
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await onChargeFailed(ada.businessId, { now, attempt: 2 })).not.toBeNull();
    expect((await subscriptionOf(ada.businessId))!.retriesDone).toBe(2);
    log.mockRestore();
  });

  it("one business's trouble is logged and never stops the rest", async () => {
    mockPaystack();
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const one = await paying();
    const two = await paying();
    await SubscriptionModel.updateMany(
      { businessId: { $in: [one.ada.businessId, two.ada.businessId] } },
      { status: "past_due", nextRetryAt: on(1), pastDueSince: on(1) },
    );
    const tried: string[] = [];
    const result = await runDunning(
      async (id) => {
        tried.push(String(id));
        if (tried.length === 1) throw new Error("Paystack is down");
      },
      on(15),
      APP,
    );
    expect(result).toEqual({ retried: 1, readOnly: 0 });
    expect(tried).toHaveLength(2);
    expect(log).toHaveBeenCalledWith(
      expect.stringContaining("billing: retrying failed for business"),
      expect.any(Error),
    );
  });
});
