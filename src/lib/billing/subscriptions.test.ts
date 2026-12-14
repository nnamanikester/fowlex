import { Types } from "mongoose";
import { describe, expect, it } from "vitest";

import { IllegalMove } from "./status";
import {
  businessReadOnly,
  moveSubscription,
  setSubscriptionPlan,
  subscriptionOf,
  subscriptionView,
} from "./subscriptions";
import { workOutEntitlements } from "@/lib/plans/entitlements";
import { assignPlan, createPlan } from "@/lib/plans/service";
import { inBusiness } from "@/lib/tenancy/context";
import { AuditLogModel } from "@/models/audit-log";
import { BusinessModel } from "@/models/business";
import { SubscriptionModel } from "@/models/subscription";
import { actor, seatActors } from "@/test/actors";
import { setupTestDb } from "@/test/db";

setupTestDb();

const PLAN = { monthlyKobo: 2_500_000, yearlyKobo: 25_000_000, limits: {}, farmsIncluded: 1 };

async function business() {
  const ada = actor();
  await seatActors();
  return ada.businessId;
}

async function subscribe(businessId: string, fields: Record<string, unknown> = {}) {
  const plan = await createPlan({ ...PLAN, name: `Plan ${new Types.ObjectId()}` });
  await SubscriptionModel.create({ businessId, planId: plan.id, ...fields });
  await BusinessModel.updateOne({ _id: businessId }, { planId: plan.id });
  return plan;
}

describe("a business's subscription", () => {
  it("is one per business", async () => {
    const id = await business();
    await subscribe(id);
    const plan = await createPlan({ ...PLAN, name: "Another" });
    await expect(SubscriptionModel.create({ businessId: id, planId: plan.id })).rejects.toThrow(/duplicate key/);
  });

  it("is shown without the card's authorization code, which the audit log never holds", async () => {
    const id = await business();
    await subscribe(id, {
      status: "active",
      authorizationCode: "AUTH_secret",
      card: { last4: "4081", brand: "visa", expMonth: "12", expYear: "2030", bank: "Test Bank", email: "a@b.ng" },
    });
    const view = (await subscriptionView(id))!;
    expect(view).toMatchObject({ status: "active", interval: "monthly", farmsPaidFor: 1 });
    expect(view.card).toEqual({ last4: "4081", brand: "visa", expMonth: "12", expYear: "2030", bank: "Test Bank" });
    expect(JSON.stringify(view)).not.toContain("AUTH_secret");
    const logged = await AuditLogModel.find({ model: "Subscription" }).setOptions({ allBusinesses: true }).lean();
    expect(JSON.stringify(logged)).not.toContain("AUTH_secret");
    expect(await subscriptionView(String(new Types.ObjectId()))).toBeNull();
  });

  it("has no card to show without an authorization", async () => {
    const id = await business();
    await subscribe(id, { card: { last4: "4081" } });
    expect((await subscriptionView(id))!.card).toBeNull();
  });
});

describe("moveSubscription", () => {
  it("makes a legal move, with other changes, once", async () => {
    const id = await business();
    await subscribe(id);
    const now = new Date("2027-01-15T05:00:00Z");
    const moved = await moveSubscription(id, "active", { nextChargeAt: now }, { now });
    expect(moved).toMatchObject({ status: "active", statusChangedAt: now, nextChargeAt: now });
    // Staying active moves nothing, and keeps when it last moved.
    const again = await moveSubscription(id, "active", {}, { now: new Date("2027-02-01") });
    expect(again!.statusChangedAt).toEqual(now);
  });

  it("refuses a move the table doesn't allow", async () => {
    const id = await business();
    await subscribe(id, { status: "read_only" });
    await expect(moveSubscription(id, "trialing")).rejects.toThrow(IllegalMove);
    expect((await subscriptionOf(id))!.status).toBe("read_only");
  });

  it("does nothing for a business with no subscription", async () => {
    expect(await moveSubscription(await business(), "active")).toBeNull();
  });
});

describe("the plan, in one place", () => {
  it("moves the subscription and the business together, and what the business may use follows", async () => {
    const id = await business();
    await subscribe(id);
    const growth = await createPlan({ ...PLAN, name: "Growth", features: ["payroll"] });
    await BusinessModel.updateOne({ _id: id }, { pendingPlanId: growth.id });
    await setSubscriptionPlan(id, growth.id);
    expect(String((await subscriptionOf(id))!.planId)).toBe(growth.id);
    const b = await BusinessModel.findOne({ _id: id }).lean();
    expect(String(b!.planId)).toBe(growth.id);
    expect(b!.pendingPlanId).toBeNull();
    expect((await workOutEntitlements(id)).features).toContain("payroll");
  });

  it("assignPlan keeps the subscription's plan with the business's", async () => {
    const id = await business();
    await subscribe(id);
    const pro = await createPlan({ ...PLAN, name: "Pro" });
    await inBusiness(id, () => assignPlan(id, pro.id));
    expect(String((await subscriptionOf(id))!.planId)).toBe(pro.id);
    expect(String((await BusinessModel.findOne({ _id: id }).lean())!.planId)).toBe(pro.id);
  });
});

describe("businessReadOnly", () => {
  it("is false with no subscription, true once read_only", async () => {
    const id = await business();
    expect(await businessReadOnly(id)).toBe(false);
    await subscribe(id, { status: "read_only" });
    expect(await businessReadOnly(id)).toBe(true);
  });
});
