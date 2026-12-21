import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { POST as addCard } from "./billing/card/route";
import { POST as checkout } from "./billing/checkout/route";
import { POST as verify } from "./billing/verify/route";
import { GET as listCustomers, POST as addCustomer } from "./customers/route";
import type { CurrentUser } from "@/lib/auth/current-user";
import { subscriptionOf } from "@/lib/billing/subscriptions";
import { endTrials } from "@/lib/billing/trials";
import { createBusiness, createFarm } from "@/lib/businesses/service";
import { outbox } from "@/lib/email";
import { plansMigration } from "@/lib/migrations/2026-12-21-plans";
import { BillingPaymentModel } from "@/models/billing-payment";
import { PlanModel } from "@/models/plan";
import { actor, seatMember } from "@/test/actors";
import { setupTestDb } from "@/test/db";
import { mockPaystack } from "@/test/paystack";

const session = vi.hoisted(() => ({ user: null as CurrentUser | null }));
vi.mock("@/lib/auth/current-user", () => ({
  getSessionUser: async () => session.user,
  getCurrentUser: async () => session.user,
}));

setupTestDb();

const APP = "https://app.fowlex.com";
const post = (path: string, body: unknown) =>
  new Request(`${APP}${path}`, { method: "POST", body: JSON.stringify(body) });
const DAY = 86_400_000;

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

/** A new business that chose `plan` at sign-up, with Ada as its owner. */
async function signUp(plan: string) {
  const business = await createBusiness({ name: "Harbour Birds", plan });
  const farm = await createFarm(business._id, { name: "Epe" });
  const ada = actor({ businessId: String(business._id), farmId: String(farm._id), email: "ada@f.com" });
  await seatMember(ada);
  session.user = ada;
  return ada;
}

beforeEach(async () => {
  await plansMigration.up({ dryRun: false, log: () => {} });
  outbox().length = 0;
});

describe("a free trial", () => {
  it("14 days without a card: read-only on day 15, and paying turns everything back on with nothing lost", async () => {
    const ada = await signUp("starter");
    const start = (await subscriptionOf(ada.businessId))!;
    expect(start).toMatchObject({ status: "trialing", trialAwaitingCard: false, nextChargeAt: null });
    const ends = start.trialEndsAt!;
    expect(ends.getTime() - start.statusChangedAt!.getTime()).toBe(14 * DAY);

    // During the trial, everything works.
    const made = await addCustomer(post("/api/customers", { name: "Mama Chidi", type: "individual" }));
    expect(made.status).toBe(201);

    // Day 14: still on trial.
    expect(await endTrials(new Date(ends.getTime() - 60_000), APP)).toBe(0);
    expect((await subscriptionOf(ada.businessId))!.status).toBe("trialing");

    // Day 15: no card, so read-only, and the owner is told how to pay.
    expect(await endTrials(new Date(ends.getTime() + 5 * 3_600_000), APP)).toBe(1);
    expect((await subscriptionOf(ada.businessId))!.status).toBe("read_only");
    expect(outbox().map((m) => [m.to, m.subject])).toEqual([["ada@f.com", "Your Fowlex trial has ended"]]);
    const refused = await addCustomer(post("/api/customers", { name: "Baba Tunde", type: "individual" }));
    expect(refused.status).toBe(403);
    expect((await refused.json()).error.code).toBe("read_only");
    // Nothing is lost: it all still reads.
    const listed = await (await listCustomers(new Request("https://app.fowlex.com/api/customers"))).json();
    expect(listed.rows.map((c: { name: string }) => c.name)).toContain("Mama Chidi");

    // Paying turns it all back on.
    mockPaystack();
    const started = await (
      await checkout(post("/api/billing/checkout", { plan: "starter", interval: "monthly", farms: 1 }))
    ).json();
    expect((await (await verify(post("/api/billing/verify", { reference: started.reference }))).json()).status).toBe(
      "success",
    );
    expect((await subscriptionOf(ada.businessId))!.status).toBe("active");
    expect((await addCustomer(post("/api/customers", { name: "Baba Tunde", type: "individual" }))).status).toBe(201);
    const after = await (await listCustomers(new Request("https://app.fowlex.com/api/customers"))).json();
    expect(after.rows.map((c: { name: string }) => c.name)).toEqual(
      expect.arrayContaining(["Mama Chidi", "Baba Tunde"]),
    );
  });

  it("needing a card: read-only until the ₦50 card check, then the days start and the check is refunded", async () => {
    await PlanModel.updateOne({ key: "growth", current: true }, { "trial.cardNeeded": true });
    const ada = await signUp("growth");
    expect(await subscriptionOf(ada.businessId)).toMatchObject({
      status: "trialing",
      trialAwaitingCard: true,
      trialEndsAt: null,
    });
    expect((await addCustomer(post("/api/customers", { name: "Mama Chidi", type: "individual" }))).status).toBe(403);

    const calls = mockPaystack();
    const card = await (await addCard(post("/api/billing/card", {}))).json();
    expect(card.url).toBe(`https://checkout.paystack.com/${card.reference}`);
    expect(calls[0].body).toMatchObject({ amount: 5_000, channels: ["card"], callback_url: `${APP}/settings/billing` });
    const before = Date.now();
    expect((await (await verify(post("/api/billing/verify", { reference: card.reference }))).json()).status).toBe(
      "success",
    );
    const sub = (await subscriptionOf(ada.businessId))!;
    expect(sub).toMatchObject({ status: "trialing", trialAwaitingCard: false, authorizationCode: "AUTH_abc123" });
    expect(sub.trialEndsAt!.getTime()).toBeGreaterThanOrEqual(before + 14 * DAY);
    expect(sub.nextChargeAt).toEqual(sub.trialEndsAt);
    expect(calls.at(-1)).toMatchObject({ method: "POST", body: { transaction: card.reference } });
    expect(await BillingPaymentModel.findOne({ reference: card.reference }).lean()).toMatchObject({
      kind: "card_check",
      status: "refunded",
    });
    expect((await addCustomer(post("/api/customers", { name: "Mama Chidi", type: "individual" }))).status).toBe(201);
  });

  it("no trial on the plan: nothing is free, so it reads only until the first payment", async () => {
    const ada = await signUp("enterprise");
    expect((await subscriptionOf(ada.businessId))!.status).toBe("read_only");
    await expect(createBusiness({ name: "Nowhere", plan: "nope" })).rejects.toThrow("There's no plan called nope.");
  });

  it("a card check is for owners", async () => {
    const ada = await signUp("starter");
    session.user = actor({ role: "finance", businessId: ada.businessId, farmId: ada.farmId });
    expect((await addCard(post("/api/billing/card", {}))).status).toBe(403);
  });
});
