import { describe, expect, it } from "vitest";

import { readOnlyOffer } from "./offer";
import { createPlan } from "@/lib/plans/service";
import { BusinessModel } from "@/models/business";
import { SubscriptionModel } from "@/models/subscription";
import { actor, seatActors } from "@/test/actors";
import { setupTestDb } from "@/test/db";

setupTestDb();

async function business(fields: Record<string, unknown>) {
  const ada = actor({ email: "ada@f.com" });
  await seatActors();
  const starter = await createPlan({ name: "Starter", monthlyKobo: 2_500_000, yearlyKobo: 25_000_000, limits: {} });
  await createPlan({ name: "Growth", monthlyKobo: 5_000_000, yearlyKobo: 50_000_000, limits: {} });
  await SubscriptionModel.create({ businessId: ada.businessId, planId: starter.id, ...fields });
  await BusinessModel.updateOne({ _id: ada.businessId }, { planId: starter.id });
  return ada;
}

describe("the read-only modal's offer", () => {
  it("is nothing for a business that can change things, or has no subscription yet", async () => {
    const ada = await business({ status: "active", currentPeriodEnd: new Date(Date.now() + 86_400_000) });
    expect(await readOnlyOffer(ada.businessId)).toBeNull();
    const fresh = actor({ email: "new@f.com" });
    await seatActors();
    expect(await readOnlyOffer(fresh.businessId)).toBeNull();
  });

  it("says why it only reads, and offers the plans as the billing page does, without its payments or card", async () => {
    const ada = await business({
      status: "trialing",
      interval: "yearly",
      farmsPaidFor: 2,
      trialEndsAt: new Date(Date.now() - 60_000),
    });
    const offer = (await readOnlyOffer(ada.businessId))!;
    expect(offer).toMatchObject({
      reason: "trial_ended",
      current: "starter",
      interval: "yearly",
      farmsPaidFor: 2,
      activeFarms: 1,
      deal: null,
    });
    expect(offer.plans.map((p) => p.key).sort()).toEqual(["growth", "starter"]);
    expect(offer).not.toHaveProperty("payments");
    expect(offer).not.toHaveProperty("subscription");
  });
});
