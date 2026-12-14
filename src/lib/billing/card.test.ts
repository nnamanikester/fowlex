import { afterEach, describe, expect, it, vi } from "vitest";

import { applyCardCheck, refundCardCheck } from "./card";
import type { Verified } from "./paystack";
import { subscriptionOf } from "./subscriptions";
import { withTransaction } from "@/lib/db";
import { createPlan } from "@/lib/plans/service";
import { BillingPaymentModel } from "@/models/billing-payment";
import { SubscriptionModel } from "@/models/subscription";
import { actor, seatActors } from "@/test/actors";
import { setupTestDb } from "@/test/db";

setupTestDb();
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const verified = (reusable = true): Verified => ({
  status: "success",
  amountKobo: 5_000,
  feeKobo: 75,
  paidAt: new Date(),
  channel: "card",
  email: "ada@f.com",
  message: "",
  authorization: {
    code: "AUTH_new",
    reusable,
    last4: "1234",
    brand: "mastercard",
    expMonth: "01",
    expYear: "2031",
    bank: "Zenith",
    channel: "card",
  },
});

async function business(fields: Record<string, unknown> | null) {
  const ada = actor();
  await seatActors();
  if (fields) {
    const plan = await createPlan({ name: "Starter", monthlyKobo: 2_500_000, yearlyKobo: 25_000_000, limits: {} });
    await SubscriptionModel.create({ businessId: ada.businessId, planId: plan.id, ...fields });
  }
  return { businessId: ada.businessId as never };
}

const apply = (payment: { businessId: never }, v: Verified) =>
  withTransaction((session) => applyCardCheck(payment, v, new Date(), session));

describe("a card check", () => {
  it("replaces the card on a paid subscription, charged next at its period's end", async () => {
    const end = new Date("2027-02-15T09:00:00Z");
    const payment = await business({ status: "active", currentPeriodEnd: end, authorizationCode: "AUTH_old" });
    await apply(payment, verified());
    const sub = (await subscriptionOf(payment.businessId))!;
    expect(sub).toMatchObject({ authorizationCode: "AUTH_new", nextChargeAt: end });
    expect(sub.card).toMatchObject({ last4: "1234", brand: "mastercard", bank: "Zenith", email: "ada@f.com" });
  });

  it("saves nothing for a card that can't be charged again, or a business with no subscription", async () => {
    const payment = await business({ status: "active" });
    await apply(payment, verified(false));
    expect((await subscriptionOf(payment.businessId))!.authorizationCode).toBeNull();
    const none = await business(null);
    await apply(none, verified());
    expect(await subscriptionOf(none.businessId)).toBeNull();
  });

  it("is refunded, and Paystack's trouble refunding is logged for staff, not thrown", async () => {
    vi.stubEnv("PAYSTACK_SECRET_KEY", "sk_test_secret");
    const { businessId } = await business({ status: "active" });
    await BillingPaymentModel.create({ businessId, reference: "bill_x", kind: "card_check", status: "success" });
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({ status: true, data: {} }))),
    );
    await refundCardCheck("bill_x");
    expect((await BillingPaymentModel.findOne({ reference: "bill_x" }).lean())!.status).toBe("refunded");
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({ status: false }), { status: 500 })),
    );
    await refundCardCheck("bill_x");
    expect(error).toHaveBeenCalled();
  });
});
