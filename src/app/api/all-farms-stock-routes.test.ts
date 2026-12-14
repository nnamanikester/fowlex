import { beforeEach, describe, expect, it, vi } from "vitest";

import { POST as createIncubator } from "./incubators/route";
import { GET as listItems, POST as createItem } from "./inventory/items/route";
import type { CurrentUser } from "@/lib/auth/current-user";
import { createFarm } from "@/lib/businesses/service";
import { IncubatorModel } from "@/models/incubator";
import { InventoryItemModel } from "@/models/inventory-item";
import { actor, seatActors } from "@/test/actors";
import { setupTestDb } from "@/test/db";

const session = vi.hoisted(() => ({ user: null as CurrentUser | null, farm: null as string | null }));
vi.mock("@/lib/auth/current-user", () => ({
  getSessionUser: async () => session.user,
  getCurrentUser: async () => session.user,
}));
// The farm a request names, as the browser sends it (x-fowlex-farm).
vi.mock("next/headers", () => ({
  headers: async () => new Headers(session.farm ? { "x-fowlex-farm": session.farm } : {}),
}));

setupTestDb();
beforeEach(() => {
  session.user = null;
  session.farm = null;
});

const post = (body: unknown) => new Request("https://app.fowlex.com/x", { method: "POST", body: JSON.stringify(body) });

/** An owner looking at every farm of a business with two, and a farm of another business. */
async function everyFarm() {
  const owner = actor();
  const stranger = actor();
  await seatActors();
  const south = String((await createFarm(owner.businessId, { name: "South site" }))._id);
  return { owner: { ...owner, allFarms: true }, south, stranger };
}

describe("adding to a farm while every farm is in view", () => {
  it("puts a stock item on the farm chosen, and refuses a farm that isn't theirs", async () => {
    const { owner, south, stranger } = await everyFarm();
    session.user = owner;
    session.farm = south;
    const made = await createItem(post({ name: "Litter", category: "other", unit: "bag" }));
    expect(made.status).toBe(201);
    const saved = await InventoryItemModel.findOne({ businessId: owner.businessId, name: "Litter" }).lean();
    expect(String(saved?.farmId)).toBe(south);
    // Reading follows the farm named too.
    expect((await (await listItems()).json()).map((i: { name: string }) => i.name)).toEqual(["Litter"]);

    session.farm = stranger.farmId;
    const refused = await createItem(post({ name: "Diesel", category: "other", unit: "litre" }));
    expect(refused.status).toBe(404);
    expect((await refused.json()).error).toMatchObject({ field: "farmId", message: "That farm isn't one of yours." });
    expect(await InventoryItemModel.countDocuments({ businessId: owner.businessId, name: "Diesel" })).toBe(0);
  });

  it("puts an incubator on the farm chosen, and refuses someone on another farm", async () => {
    const { owner, south } = await everyFarm();
    session.user = owner;
    session.farm = south;
    expect((await createIncubator(post({ name: "Incubator 1", capacity: 500 }))).status).toBe(201);
    const saved = await IncubatorModel.findOne({ businessId: owner.businessId }).lean();
    expect(String(saved?.farmId)).toBe(south);

    // A manager on the first farm only can't reach the second, by naming it.
    session.user = {
      ...owner,
      role: "manager",
      allFarms: false,
      access: { allFarms: false, farmIds: [owner.farmId] },
    };
    expect((await createIncubator(post({ name: "Incubator 2", capacity: 500 }))).status).toBe(404);
    expect(await IncubatorModel.countDocuments({ businessId: owner.businessId })).toBe(1);
  });
});
