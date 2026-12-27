import { beforeEach, describe, expect, it, vi } from "vitest";

import { GET as choicesRoute } from "@/app/api/offline/choices/route";
import type { CurrentUser } from "@/lib/auth/current-user";
import { createBatch } from "@/lib/batches/service";
import { createCustomer } from "@/lib/customers/service";
import { createHouse } from "@/lib/houses/service";
import { createItem } from "@/lib/inventory/items";
import { choicesFor } from "@/lib/offline/choices";
import { createEmployee } from "@/lib/people/service";
import { updateShop } from "@/lib/shop/service";
import { createSupplier } from "@/lib/suppliers/service";
import { actor, seatActors } from "@/test/actors";
import { setupTestDb } from "@/test/db";

const session = vi.hoisted(() => ({ user: null as CurrentUser | null }));
vi.mock("@/lib/auth/current-user", () => ({
  getSessionUser: async () => session.user,
  getCurrentUser: async () => session.user,
}));

setupTestDb();
beforeEach(() => {
  session.user = null;
});

async function farm() {
  const owner = actor({ email: "a@f.com" });
  await seatActors();
  const house = await createHouse(owner, { name: "House 1", capacity: 500 });
  const { batch } = await createBatch(
    owner,
    {
      houseId: house.id,
      placedOn: "2026-11-01",
      breed: "Ross 308",
      delivered: 100,
      pricePerChickKobo: 85_000,
      targetSellAgeDays: 42,
      targetWeightGrams: 2200,
    },
    { confirm: true },
    "2026-11-20",
  );
  await createItem(owner, { name: "Starter", category: "feed", unit: "bag", unitKg: 25 });
  await createCustomer(owner, { name: "The Grill", type: "lounge" });
  await createSupplier(owner, { name: "Feed mill" });
  await createEmployee(owner, { name: "Musa", job: "Farm hand", payType: "daily", rateKobo: 400_000 }, "2026-11-20");
  await updateShop(owner, { enabled: true, prices: [{ name: "Live bird", pricing: "perKg", priceKobo: 320_000 }] });
  return { owner, house, batch };
}

describe("what forms choose from", () => {
  it("gives an owner every list a pick needs, in a few fields each", async () => {
    const { owner, house, batch } = await farm();
    const choices = await choicesFor(owner);
    expect(choices.batches).toEqual([
      expect.objectContaining({ id: batch.id, code: batch.code, houseId: house.id, houseName: "House 1" }),
    ]);
    expect(choices.houses).toEqual([{ id: house.id, name: "House 1", capacity: 500, occupied: 100 }]);
    expect(choices.items).toEqual([
      expect.objectContaining({ name: "Starter", category: "feed", unit: "bag", unitKg: 25, onHand: 0 }),
    ]);
    expect(choices.customers.map((c) => c.name)).toContain("The Grill");
    expect(choices.suppliers.map((s) => s.name)).toEqual(["Feed mill"]);
    expect(choices.categories.length).toBeGreaterThan(0);
    expect(choices.prices).toEqual([{ name: "Live bird", pricing: "perKg", priceKobo: 320_000 }]);
    expect(choices.staff).toEqual([expect.objectContaining({ name: "Musa", job: "Farm hand" })]);
  });

  it("leaves out what the person may not read, and the farm's lists with no farm in hand", async () => {
    const { owner } = await farm();
    const hand = { ...owner, role: "staff" as const };
    const choices = await choicesFor(hand);
    expect(choices.customers).toEqual([]);
    expect(choices.staff).toEqual([]);
    expect(choices.prices).toEqual([]);
    expect(choices.batches.length).toBe(1);
    const none = await choicesFor({ ...owner, noFarm: true });
    expect(none.batches).toEqual([]);
    expect(none.items).toEqual([]);
    expect(none.customers.length).toBeGreaterThan(0);
  });

  it("answers the signed-in person, and nobody else", async () => {
    const { owner } = await farm();
    expect((await choicesRoute()).status).toBe(401);
    session.user = owner;
    const response = await choicesRoute();
    expect(response.status).toBe(200);
    expect((await response.json()).suppliers).toEqual([expect.objectContaining({ name: "Feed mill" })]);
  });
});
