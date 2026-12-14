import { beforeEach, describe, expect, it, vi } from "vitest";

import { POST as moveStock } from "./inventory/transfers/route";
import { DELETE as deleteMovement } from "./inventory/movements/[id]/route";
import type { CurrentUser } from "@/lib/auth/current-user";
import { createFarm } from "@/lib/businesses/service";
import { createItem, listItems } from "@/lib/inventory/items";
import { recordMovement } from "@/lib/inventory/movements";
import { StockMovementModel } from "@/models/stock-movement";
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

const BASE = "https://app.fowlex.com";
const post = (body: unknown) =>
  new Request(`${BASE}/api/inventory/transfers`, { method: "POST", body: JSON.stringify(body) });
const params = (id: string) => ({ params: Promise.resolve({ id }) });

async function twoFarms() {
  const north = actor();
  await seatActors();
  const southFarm = await createFarm(north.businessId, { name: "South site" });
  const south: CurrentUser = { ...north, farmId: String(southFarm._id) };
  const feed = await createItem(north, { name: "Grower feed", category: "feed", unit: "bag", unitKg: 25 });
  await recordMovement(north, {
    itemId: feed.id,
    type: "opening",
    paidBy: "cash",
    quantity: 30,
    unitCostKobo: 1_900_000,
  });
  return { north, south, feed };
}

const onHand = async (farmId: string) => (await listItems(farmId)).find((i) => i.name === "Grower feed")?.onHand;

describe("POST /api/inventory/transfers", () => {
  it("moves stock for owners and managers, and refuses everyone else", async () => {
    const { north, south, feed } = await twoFarms();
    const body = { itemId: feed.id, quantity: 10, toFarmId: south.farmId };
    expect((await moveStock(post(body))).status).toBe(401);
    session.user = { ...north, role: "staff" };
    expect((await moveStock(post(body))).status).toBe(403);
    session.user = { ...north, role: "finance" };
    expect((await moveStock(post(body))).status).toBe(403);

    session.user = { ...north, role: "manager" };
    const moved = await moveStock(post(body));
    expect(moved.status).toBe(201);
    expect(await moved.json()).toMatchObject({ quantity: 10, valueKobo: 19_000_000, toFarm: { name: "South site" } });
    expect(await onHand(north.farmId)).toBe(20);
    expect(await onHand(south.farmId)).toBe(10);
  });

  it("refuses too much, the same farm and a farm of another business", async () => {
    const { north, south, feed } = await twoFarms();
    const stranger = actor();
    await seatActors();
    session.user = north;
    for (const [input, field] of [
      [{ quantity: 31 }, "quantity"],
      [{ toFarmId: north.farmId }, "toFarmId"],
      [{ toFarmId: stranger.farmId }, "toFarmId"],
    ] as [Record<string, unknown>, string][]) {
      const refused = await moveStock(post({ itemId: feed.id, quantity: 5, toFarmId: south.farmId, ...input }));
      expect(refused.status).toBe(400);
      expect((await refused.json()).error).toMatchObject({ code: "invalid_transfer", field });
    }
    expect(await StockMovementModel.countDocuments({ type: "transfer", businessId: north.businessId })).toBe(0);
    expect(await StockMovementModel.countDocuments({ farmId: stranger.farmId })).toBe(0);
  });

  it("is undone on both farms by deleting it on either", async () => {
    const { north, south, feed } = await twoFarms();
    session.user = north;
    const { outId, inId } = await (
      await moveStock(post({ itemId: feed.id, quantity: 10, toFarmId: south.farmId }))
    ).json();
    // Not on the farm in view: someone on the north site can't delete the south site's half by its id.
    expect((await deleteMovement(new Request(BASE), params(inId))).status).toBe(404);
    session.user = south;
    expect((await deleteMovement(new Request(BASE), params(inId))).status).toBe(204);
    expect(await onHand(north.farmId)).toBe(30);
    expect(await onHand(south.farmId)).toBe(0);
    expect((await deleteMovement(new Request(BASE), params(outId))).status).toBe(404);
  });
});
