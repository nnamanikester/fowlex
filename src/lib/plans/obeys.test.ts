import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createPlan } from "./service";
import { createBatch, reopenBatch } from "@/lib/batches/service";
import { payLinkToken, payPage, transferByLink } from "@/lib/collections/service";
import { createCustomer } from "@/lib/customers/service";
import { createHouse } from "@/lib/houses/service";
import { resetSimulator } from "@/lib/paystack/simulator";
import { quickSale } from "@/lib/sales/quick";
import { everyBusiness } from "@/lib/tenancy/jobs";
import { BatchModel } from "@/models/batch";
import { PlatformSettingsModel } from "@/models/platform-settings";
import { actor, seatActors } from "@/test/actors";
import { setupTestDb } from "@/test/db";

setupTestDb();
beforeEach(() => {
  vi.stubEnv("PAYSTACK_SECRET_KEY", "");
  vi.stubEnv("PAYSTACK_SIMULATE", "1");
  resetSimulator();
});
afterEach(() => vi.unstubAllEnvs());

const TODAY = "2026-11-28";
const CORE_ONLY = {
  name: "Starter",
  monthlyKobo: 2_500_000,
  yearlyKobo: 25_000_000,
  farmsIncluded: 1,
  extraFarmKobo: null,
  limits: { team: 5, houses: 10, active_batches: 1 },
  features: [],
  isDefault: true,
};
const refusal = (p: Promise<unknown>) =>
  p.then(
    () => null,
    (e: { status: number; code: string; details?: unknown }) => ({
      status: e.status,
      code: e.code,
      details: e.details,
    }),
  );

async function farm() {
  const owner = actor({ email: "a@f.com" });
  await seatActors();
  const house = await createHouse(owner, { name: "House 1", capacity: 5000 });
  const batch = (input: Record<string, unknown> = {}) =>
    createBatch(
      owner,
      {
        houseId: house.id,
        placedOn: "2026-10-15",
        breed: "Ross 308",
        delivered: 100,
        pricePerChickKobo: 85_000,
        targetSellAgeDays: 42,
        targetWeightGrams: 2200,
        ...input,
      },
      { confirm: true },
      TODAY,
    );
  return { owner, batch };
}

describe("the pay link on a plan without online payments", () => {
  it("still shows the bill, says to pay the farm directly, and refuses to take money online", async () => {
    const { owner, batch } = await farm();
    await batch();
    await createCustomer(owner, { name: "The Grill", type: "lounge", phone: "08031234567", email: "pay@grill.ng" });
    const { invoice } = await quickSale(
      owner,
      { birds: 10, pricing: "perBird", priceKobo: 700_000, paidBy: "later", phone: "0803 123 4567" },
      TODAY,
    );
    const token = await payLinkToken(owner.businessId, invoice.id);
    expect((await payPage(token))!.online).toBe(true);

    await createPlan(CORE_ONLY);
    const page = await payPage(token);
    expect(page).toMatchObject({ online: false, balanceKobo: 7_000_000, number: invoice.number });
    expect(await refusal(transferByLink(token))).toEqual({
      status: 403,
      code: "feature_locked",
      details: { feature: "online_payments" },
    });
  });
});

describe("batches on a plan", () => {
  it("refuse a layer flock without layers, and one more active batch than the plan allows, even reopened", async () => {
    const { owner, batch } = await farm();
    await createPlan(CORE_ONLY);
    expect(await refusal(batch({ type: "layer" }))).toMatchObject({
      code: "feature_locked",
      details: { feature: "layers" },
    });
    const { batch: first } = await batch();
    expect(await refusal(batch())).toMatchObject({ code: "limit_reached", details: { limit: "active_batches" } });
    // Closed (its birds all sold): it no longer counts.
    await BatchModel.updateOne({ _id: first.id }, { status: "closed", closedOn: TODAY });
    await batch();
    expect(await refusal(reopenBatch(owner, first.id, TODAY))).toMatchObject({ code: "limit_reached" });
  });
});

describe("scheduled jobs for a feature", () => {
  it("skip businesses whose plan doesn't include it", async () => {
    await farm();
    const job = vi.fn(async () => 1);
    const all = await everyBusiness(job);
    expect(all).toBeGreaterThan(0);
    expect(await everyBusiness(job, { needs: "recurring" })).toBe(all);
    await createPlan(CORE_ONLY);
    expect(await everyBusiness(job, { needs: "recurring" })).toBe(0);
    expect(await everyBusiness(job)).toBe(all);
  });

  it("skip every business while Fowlex has the feature paused, whatever the plan, and pick them up again", async () => {
    await farm();
    const job = vi.fn(async () => 1);
    const all = await everyBusiness(job, { needs: "hatchery" });
    expect(all).toBeGreaterThan(0);
    const turn = (on: boolean) =>
      PlatformSettingsModel.updateOne(
        { key: "platform" },
        { $set: { "featureSwitches.hatchery": { on } } },
        { upsert: true },
      );
    await turn(false);
    expect(await everyBusiness(job, { needs: "hatchery" })).toBe(0);
    expect(await everyBusiness(job, { needs: "recurring" })).toBe(all);
    expect(await everyBusiness(job)).toBe(all);
    await turn(true);
    expect(await everyBusiness(job, { needs: "hatchery" })).toBe(all);
  });
});
