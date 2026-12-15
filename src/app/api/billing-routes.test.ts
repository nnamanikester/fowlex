import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { GET as overview } from "./billing/route";
import { POST as checkout } from "./billing/checkout/route";
import { POST as verify } from "./billing/verify/route";
import type { CurrentUser } from "@/lib/auth/current-user";
import { businessBilling } from "@/lib/billing/console";
import { settleBillingPayment } from "@/lib/billing/payments";
import { quoteFor } from "@/lib/billing/quote";
import { periodEnd } from "@/lib/billing/status";
import { subscriptionOf } from "@/lib/billing/subscriptions";
import { plansMigration } from "@/lib/migrations/2026-12-21-plans";
import { handleWebhook } from "@/lib/paystack/webhook";
import { currentPlan } from "@/lib/plans/service";
import { BillingPaymentModel } from "@/models/billing-payment";
import { BusinessModel } from "@/models/business";
import { DealModel } from "@/models/deal";
import { SubscriptionModel } from "@/models/subscription";
import { platformWallet } from "@/lib/wallets/service";
import { actor, seatActors } from "@/test/actors";
import { setupTestDb } from "@/test/db";

const session = vi.hoisted(() => ({ user: null as CurrentUser | null }));
vi.mock("@/lib/auth/current-user", () => ({
  getSessionUser: async () => session.user,
  getCurrentUser: async () => session.user,
}));

setupTestDb();

const APP = "https://app.fowlex.com";
const post = (path: string, body: unknown) =>
  new Request(`${APP}${path}`, { method: "POST", body: JSON.stringify(body) });
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });

const PAID_AT = "2027-01-15T09:00:00.000Z";
const CARD = {
  authorization_code: "AUTH_abc123",
  reusable: true,
  last4: "4081",
  card_type: "visa ",
  exp_month: "12",
  exp_year: "2030",
  bank: "TEST BANK",
  channel: "card",
};

type Call = { url: string; body: Record<string, unknown> | null };
/** Paystack, mocked: checkouts open, and a verify answers as `paid` says. */
function paystack(paid: (reference: string) => Record<string, unknown> = () => ({})) {
  const calls: Call[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const body = init?.body ? JSON.parse(String(init.body)) : null;
      calls.push({ url, body });
      if (url.endsWith("/transaction/initialize"))
        return json(200, {
          status: true,
          data: { authorization_url: `https://checkout.paystack.com/${body.reference}` },
        });
      const verified = /\/transaction\/verify\/(.+)$/.exec(url);
      if (verified) {
        const reference = decodeURIComponent(verified[1]);
        const sent = calls.find((c) => c.body?.reference === reference)?.body;
        return json(200, {
          status: true,
          data: {
            status: "success",
            amount: sent?.amount,
            fees: 5_000,
            paid_at: PAID_AT,
            channel: "card",
            customer: { email: "ada@f.com" },
            authorization: CARD,
            ...paid(reference),
          },
        });
      }
      return json(404, { status: false, message: "Not found" });
    }),
  );
  return calls;
}

let ada: CurrentUser;
beforeEach(async () => {
  vi.stubEnv("PAYSTACK_SECRET_KEY", "sk_test_secret");
  ada = actor({ email: "ada@f.com" });
  session.user = ada;
  await seatActors();
  await plansMigration.up({ dryRun: false, log: () => {} });
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

async function pay(body: Record<string, unknown>) {
  const res = await checkout(post("/api/billing/checkout", body));
  expect(res.status).toBe(200);
  const started = await res.json();
  const done = await verify(post("/api/billing/verify", { reference: started.reference }));
  return { started, verified: await done.json() };
}

describe("paying Fowlex by card or transfer", () => {
  it("pays for Starter: Paystack checkout for the right amount, then active, a month on, card saved", async () => {
    const calls = paystack();
    const res = await checkout(post("/api/billing/checkout", { plan: "starter", interval: "monthly", farms: 1 }));
    const started = await res.json();
    expect(started.url).toBe(`https://checkout.paystack.com/${started.reference}`);
    // ₦25,000 and 7.5% VAT.
    expect(started.price).toMatchObject({ base: 2_500_000, vat: 187_500, total: 2_687_500 });
    const init = calls[0].body!;
    expect(init).toMatchObject({
      email: "ada@f.com",
      amount: 2_687_500,
      reference: started.reference,
      callback_url: `${APP}/settings/billing`,
      channels: ["card", "bank_transfer"],
      metadata: { purpose: "fowlex_subscription", businessId: ada.businessId, plan: "starter", interval: "monthly" },
    });
    // Waiting until Paystack says it's paid.
    expect(await BillingPaymentModel.findOne({ reference: started.reference }).lean()).toMatchObject({
      status: "pending",
      amountKobo: 2_687_500,
      vatKobo: 187_500,
    });

    const { verified } = {
      verified: await (await verify(post("/api/billing/verify", { reference: started.reference }))).json(),
    };
    expect(verified).toEqual({ status: "success" });
    const sub = (await subscriptionOf(ada.businessId))!;
    const starter = (await currentPlan("starter"))!;
    expect(sub).toMatchObject({
      status: "active",
      interval: "monthly",
      farmsPaidFor: 1,
      authorizationCode: "AUTH_abc123",
    });
    expect(String(sub.planId)).toBe(starter.id);
    expect(sub.currentPeriodStart!.toISOString()).toBe(PAID_AT);
    expect(sub.nextChargeAt!.toISOString()).toBe("2027-02-15T09:00:00.000Z");
    expect(sub.card).toMatchObject({
      last4: "4081",
      brand: "visa",
      expMonth: "12",
      expYear: "2030",
      email: "ada@f.com",
    });
    expect(String((await BusinessModel.findOne({ _id: ada.businessId }).lean())!.planId)).toBe(starter.id);
    const payment = (await BillingPaymentModel.findOne({ reference: started.reference }).lean())!;
    expect(payment).toMatchObject({ status: "success", feeKobo: 5_000, channel: "card", postedAt: expect.any(Date) });
    // Fowlex's income, posted to the platform wallet at what Paystack kept.
    expect((await platformWallet({ countryCode: "NG", currency: "NGN" })).balance).toBe(payment.amountKobo - 5_000);
    expect(payment.periodEnd!.toISOString()).toBe("2027-02-15T09:00:00.000Z");

    // The webhook arriving after changes nothing more.
    expect(
      await handleWebhook({ event: "charge.success", data: { reference: started.reference, status: "success" } }),
    ).toBe("handled");
    expect(await BillingPaymentModel.countDocuments({ businessId: ada.businessId, status: "success" })).toBe(1);
  });

  it("yearly runs a year on", async () => {
    paystack();
    await pay({ plan: "starter", interval: "yearly", farms: 1 });
    const sub = (await subscriptionOf(ada.businessId))!;
    expect(sub.interval).toBe("yearly");
    expect(sub.nextChargeAt!.toISOString()).toBe(periodEnd(new Date(PAID_AT), "yearly").toISOString());
    expect(sub.nextChargeAt!.toISOString()).toBe("2028-01-15T09:00:00.000Z");
  });

  it("settles by webhook alone, once, when the owner never comes back", async () => {
    paystack();
    const started = await (
      await checkout(post("/api/billing/checkout", { plan: "starter", interval: "monthly", farms: 1 }))
    ).json();
    const event = { event: "charge.success", data: { reference: started.reference, status: "success" } };
    await handleWebhook(event);
    expect((await subscriptionOf(ada.businessId))!.status).toBe("active");
    expect(await handleWebhook(event)).toBe("duplicate");
  });

  it("checkout, the billing page and the console show the same total: Growth, 3 farms, yearly, 20% off → ₦688,000", async () => {
    const calls = paystack();
    await DealModel.create({
      businessId: ada.businessId,
      kind: "percent",
      value: 20,
      startsAt: new Date(Date.now() - 1000),
      reason: "Agreed at the expo",
    });
    const { started } = await pay({ plan: "growth", interval: "yearly", farms: 3 });
    expect(started.price).toMatchObject({ base: 80_000_000, afterDeal: 64_000_000, vat: 4_800_000, total: 68_800_000 });
    expect(calls[0].body!.amount).toBe(68_800_000);
    const page = await (await overview()).json();
    expect(page.price.total).toBe(68_800_000);
    expect(page.deal).toMatchObject({ kind: "percent", value: 20 });
    expect((await businessBilling(ada.businessId)).price!.total).toBe(68_800_000);
  });

  it("keeps a plan that can't add farms to its own, and offers the business its own plan's version", async () => {
    paystack();
    const { started } = await pay({ plan: "starter", interval: "monthly", farms: 4 });
    expect(started.price.farms).toBe(1);
    const page = await (await overview()).json();
    expect(page.plans.map((p: { key: string; current: boolean }) => [p.key, p.current])).toEqual([
      ["starter", true],
      ["growth", false],
      ["pro", false],
    ]);
    expect(page.payments).toHaveLength(1);
  });

  it("records a refused payment and changes nothing else", async () => {
    paystack(() => ({ status: "failed", gateway_response: "Declined" }));
    const { verified, started } = await pay({ plan: "starter", interval: "monthly", farms: 1 });
    expect(verified).toEqual({ status: "failed" });
    expect(await subscriptionOf(ada.businessId)).toBeNull();
    expect(await BillingPaymentModel.findOne({ reference: started.reference }).lean()).toMatchObject({
      status: "failed",
      failure: "Declined",
    });
  });

  it("waits on a transfer not yet landed, and on one for less than due", async () => {
    let answer: Record<string, unknown> = { status: "ongoing" };
    paystack(() => answer);
    const { verified, started } = await pay({ plan: "starter", interval: "monthly", farms: 1 });
    expect(verified).toEqual({ status: "pending" });
    answer = { amount: 100 };
    expect(await (await verify(post("/api/billing/verify", { reference: started.reference }))).json()).toEqual({
      status: "pending",
    });
    expect(await subscriptionOf(ada.businessId)).toBeNull();
  });

  it("doesn't save a card it can't charge again (a transfer)", async () => {
    paystack(() => ({
      channel: "bank_transfer",
      authorization: { ...CARD, reusable: false, channel: "bank_transfer" },
    }));
    await pay({ plan: "starter", interval: "monthly", farms: 1 });
    const sub = (await subscriptionOf(ada.businessId))!;
    expect(sub.status).toBe("active");
    expect(sub.authorizationCode).toBeNull();
  });

  it("needs nothing from Paystack when a deal leaves nothing to pay", async () => {
    const calls = paystack();
    await DealModel.create({
      businessId: ada.businessId,
      kind: "percent",
      value: 100,
      startsAt: new Date(Date.now() - 1000),
      reason: "On Fowlex before billing started",
    });
    const res = await (
      await checkout(post("/api/billing/checkout", { plan: "pro", interval: "monthly", farms: 2 }))
    ).json();
    expect(res).toMatchObject({ paid: true, price: { total: 0 } });
    expect(calls).toHaveLength(0);
    expect((await subscriptionOf(ada.businessId))!.status).toBe("active");
  });

  it("lets a read-only business pay, and turns it back on", async () => {
    paystack();
    const starter = (await currentPlan("starter"))!;
    await SubscriptionModel.create({ businessId: ada.businessId, planId: starter.id, status: "read_only" });
    await pay({ plan: "starter", interval: "monthly", farms: 1 });
    expect((await subscriptionOf(ada.businessId))!.status).toBe("active");
  });

  it.each([
    [{ plan: "enterprise" }, "plan"],
    [{ plan: "nope" }, "plan"],
    [{ interval: "weekly" }, "interval"],
    [{ farms: 0 }, "farms"],
    [{ farms: 1.5 }, "farms"],
  ])("refuses %j on %s", async (patch, field) => {
    paystack();
    const res = await checkout(
      post("/api/billing/checkout", { plan: "growth", interval: "monthly", farms: 2, ...patch }),
    );
    expect(res.status).toBe(400);
    expect((await res.json()).error.field).toBe(field);
  });

  it("treats a body that isn't JSON as empty", async () => {
    paystack();
    const raw = (path: string) => new Request(`${APP}${path}`, { method: "POST", body: "not json" });
    expect((await (await checkout(raw("/api/billing/checkout"))).json()).error.field).toBe("plan");
    expect((await verify(raw("/api/billing/verify"))).status).toBe(404);
  });

  it("settles a reference once: a second look returns what it became; one not Fowlex's is left alone", async () => {
    paystack();
    const { started } = await pay({ plan: "starter", interval: "monthly", farms: 1 });
    expect(await settleBillingPayment(started.reference)).toBe("success");
    expect(await settleBillingPayment("fwx-pay-inv-1")).toBe("not_billing");
    await expect(quoteFor(ada.businessId, { planId: "nope", interval: "monthly", farms: 1 })).rejects.toMatchObject({
      status: 404,
    });
  });

  it("is for owners, and a reference that isn't theirs is not found", async () => {
    paystack();
    expect((await verify(post("/api/billing/verify", { reference: "bill_someone_else" }))).status).toBe(404);
    expect((await verify(post("/api/billing/verify", {}))).status).toBe(404);
    session.user = actor({ role: "finance", farmId: ada.farmId });
    expect((await overview()).status).toBe(403);
    expect(
      (await checkout(post("/api/billing/checkout", { plan: "starter", interval: "monthly", farms: 1 }))).status,
    ).toBe(403);
  });
});
