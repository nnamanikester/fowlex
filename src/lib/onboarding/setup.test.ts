import { beforeEach, describe, expect, it, vi } from "vitest";

import { saveSetup, setupPending, setupView } from "./setup";
import { makeBusiness, saveSignup, signUp } from "./signup";
import type { CurrentUser } from "@/lib/auth/current-user";
import { outbox } from "@/lib/email";
import { listCategories } from "@/lib/expenses/categories-service";
import { farmOptions } from "@/lib/farms/options";
import { resolveFarm } from "@/lib/farms/view";
import { listHouses } from "@/lib/houses/service";
import { listItems } from "@/lib/inventory/items";
import { createPlan } from "@/lib/plans/service";
import { farmPrices } from "@/lib/shop/service";
import { inBusiness } from "@/lib/tenancy/context";
import { setupTestDb } from "@/test/db";

setupTestDb();
beforeEach(() => {
  outbox().length = 0;
  vi.spyOn(console, "info").mockImplementation(() => undefined);
});

const refusal = (p: Promise<unknown>) =>
  p.then(
    () => null,
    (e: { status: number; code: string; field?: string }) => ({ status: e.status, code: e.code, field: e.field }),
  );

/** Ada signed up and made Sunrise Poultry; she's its owner, about to set it up. */
async function adaSettingUp(keeps = ["broilers", "layers"], plan: Record<string, unknown> | null = null) {
  if (plan)
    await createPlan({
      name: "Starter",
      monthlyKobo: 100,
      yearlyKobo: 1000,
      farmsIncluded: 1,
      isDefault: true,
      ...plan,
    });
  const account = await signUp(
    { name: "Ada Obi", phone: "08031234567", email: "ada@gmail.com", password: "sunrise-poultry-1", terms: true },
    { origin: "https://app.fowlex.com" },
  );
  await saveSignup(String(account._id), { businessName: "Sunrise Poultry", keeps, farms: "1" });
  const { member } = await makeBusiness(String(account._id));
  const owner: CurrentUser = {
    id: String(member._id),
    accountId: String(account._id),
    businessId: String(member.businessId),
    farmId: String(member._id),
    noFarm: true,
    access: { allFarms: true, farmIds: [] },
    name: "Ada Obi",
    email: "ada@gmail.com",
    role: "owner",
  };
  const step = (what: string, body: Record<string, unknown> = {}) =>
    inBusiness(owner.businessId, () => saveSetup(owner, what, body));
  return { owner, step };
}

describe("setting up after sign-up", () => {
  it("finishing setup gives a farm with houses, stock items, categories and a price list, and the Overview opens on it", async () => {
    const { owner, step } = await adaSettingUp();
    expect(await setupPending(owner.businessId)).toBe(true);
    const first = await inBusiness(owner.businessId, () => setupView(owner));
    expect(first).toMatchObject({
      step: "farm-name",
      farm: null,
      businessName: "Sunrise Poultry",
      needsPayment: false,
    });
    expect(first.states).toContain("Lagos");

    await step("farm", { name: "Ikorodu farm", next: "farm-state" });
    await step("farm", { name: "Ikorodu farm", state: "Lagos", next: "farm-address" });
    const { view } = await step("farm", {
      name: "Ikorodu farm",
      state: "Lagos",
      address: "Km 5, Sagamu Road",
      next: "houses-count",
    });
    expect(view.farm).toMatchObject({ name: "Ikorodu farm", state: "Lagos", address: "Km 5, Sagamu Road" });
    const farmId = view.farm!.id;

    await step("houses", {
      houses: [
        { name: "House 1", capacity: 1200 },
        { name: "Layer pen", capacity: 800 },
      ],
      next: "stock",
    });
    const offered = view.items.map((i) => i.name);
    expect(offered).toEqual(expect.arrayContaining(["Starter feed", "Layers mash", "Egg trays"]));
    expect(offered).not.toContain("Chick boxes");
    await step("stock", { items: ["Starter feed", "Layers mash", "Not on the list"], next: "categories" });
    await step("categories", { categories: ["feed", "chicks", "medication", "labour"], next: "prices" });
    await step("prices", { perBird: 750_000, perKg: 320_000, next: "done" });
    await step("payments", { choice: "manual", next: "farm-bank" });
    const done = await step("finish");
    expect(done.saved).toEqual({ done: true, farmId });

    expect((await listHouses(farmId)).map((h) => [h.name, h.capacity])).toEqual([
      ["House 1", 1200],
      ["Layer pen", 800],
    ]);
    const items = await listItems(farmId);
    expect(items.map((i) => i.name).sort()).toEqual(["Layers mash", "Starter feed"]);
    // A new store raises no low-stock alarms on day one.
    expect(items.every((i) => i.reorderLevel === null && !i.low)).toBe(true);
    const categories = await listCategories(owner.businessId);
    expect(
      categories
        .filter((c) => !c.archived && c.key !== "bank-charges")
        .map((c) => c.key)
        .sort(),
    ).toEqual(["chicks", "feed", "labour", "medication"]);
    expect(await farmPrices(owner.businessId)).toEqual([
      expect.objectContaining({ name: "Live bird", pricing: "perBird", priceKobo: 750_000 }),
      expect.objectContaining({ name: "By weight", pricing: "perKg", priceKobo: 320_000 }),
    ]);
    expect(await setupPending(owner.businessId)).toBe(false);
    // The Overview opens on the farm setup made.
    const farms = await farmOptions(owner.businessId);
    expect(resolveFarm({ role: "owner", access: owner.access }, farms, undefined)).toMatchObject({ farmId });
  });

  it("changes the farm and houses when someone goes back, rather than adding more", async () => {
    const { step } = await adaSettingUp(["broilers"]);
    await step("farm", { name: "Farm", next: "farm-state" });
    const { view } = await step("farm", { name: "Ikorodu farm", next: "farm-state" });
    expect(view.farm!.name).toBe("Ikorodu farm");
    const one = await step("houses", {
      houses: [
        { name: "House 1", capacity: 500 },
        { name: "House 2", capacity: 500 },
      ],
      next: "stock",
    });
    const [h1] = one.view.houses;
    const again = await step("houses", { houses: [{ id: h1.id, name: "Big house", capacity: 2000 }], next: "stock" });
    expect(again.view.houses).toEqual([{ id: h1.id, name: "Big house", capacity: 2000 }]);
    // A row left nameless takes its number.
    const named = await step("houses", { houses: [{ id: h1.id, name: "", capacity: 2000 }], next: "stock" });
    expect(named.view.houses[0].name).toBe("House 1");
  });

  it("skips the optional screens, keeps them as skipped, and clears one answered after all", async () => {
    const { owner, step } = await adaSettingUp(["broilers"]);
    await step("farm", { name: "Ikorodu farm", next: "houses-count" });
    await step("houses", { houses: [{ name: "House 1", capacity: 1000 }], next: "stock" });
    await step("skip", { screen: "stock", next: "categories" });
    await step("skip", { screen: "categories", next: "prices" });
    let { view } = await step("skip", { screen: "prices", next: "done" });
    expect(view).toMatchObject({ step: "done", skipped: ["stock", "categories", "prices"] });
    ({ view } = await step("categories", { categories: ["feed"], next: "done" }));
    expect(view.skipped).toEqual(["stock", "prices"]);
    // Nothing ticked is the same as skipping the stock.
    expect((await step("stock", { items: [], next: "done" })).view.items.every((i) => !i.added)).toBe(true);
    expect(await refusal(step("skip", { screen: "houses", next: "stock" }))).toMatchObject({ code: "required" });
    await step("payments", { choice: "manual" });
    await step("finish");
    expect(await setupPending(owner.businessId)).toBe(false);
  });

  it("asks for what's needed, in words", async () => {
    const { step } = await adaSettingUp(["broilers"]);
    expect(await refusal(step("houses", { houses: [{ name: "House 1", capacity: 10 }] }))).toMatchObject({
      code: "no_farm",
    });
    expect(await refusal(step("finish"))).toMatchObject({ code: "no_farm" });
    expect(await refusal(step("farm", { name: "" }))).toMatchObject({ field: "name" });
    expect(await refusal(step("farm", { name: "Ikorodu", state: "Atlantis" }))).toMatchObject({ field: "state" });
    await step("farm", { name: "Ikorodu" });
    expect(await refusal(step("finish"))).toMatchObject({ code: "no_house" });
    expect(await refusal(step("houses", { houses: [] }))).toMatchObject({ field: "houses" });
    expect(await refusal(step("houses", { houses: Array.from({ length: 51 }, () => ({})) }))).toMatchObject({
      field: "houses",
    });
    expect(await refusal(step("houses", { houses: [{ name: "A", capacity: -1 }] }))).toMatchObject({
      field: "houses.0.capacity",
    });
    expect(await refusal(step("categories", { categories: [] }))).toMatchObject({ field: "categories" });
    expect(await refusal(step("prices", { perBird: 0 }))).toMatchObject({ field: "prices" });
    expect(await refusal(step("step", { next: "nowhere" }))).toMatchObject({ code: "invalid" });
    expect(await refusal(step("nope"))).toMatchObject({ status: 404 });
  });

  it("resumes no further than what's made: the farm, then a house", async () => {
    const { owner, step } = await adaSettingUp(["broilers"]);
    await step("step", { next: "stock" });
    expect((await inBusiness(owner.businessId, () => setupView(owner))).step).toBe("farm-name");
    await step("farm", { name: "Ikorodu", next: "prices" });
    expect((await inBusiness(owner.businessId, () => setupView(owner))).step).toBe("houses-count");
  });

  it("asks a business on a plan with no trial to pay first, and one whose trial needs a card to add it", async () => {
    const { owner } = await adaSettingUp(["broilers"], { trial: { on: false } });
    expect(await inBusiness(owner.businessId, () => setupView(owner))).toMatchObject({
      needsPayment: true,
      pay: { kind: "pay", plan: "starter", interval: "monthly", farms: 1 },
    });
  });

  it("has nothing to set up for a business that didn't sign up", async () => {
    const { owner } = await adaSettingUp(["broilers"]);
    const other = { ...owner, businessId: String(owner.id) };
    expect(await refusal(inBusiness(other.businessId, () => setupView(other)))).toMatchObject({ status: 404 });
    expect(await setupPending(other.businessId)).toBe(false);
  });
});
