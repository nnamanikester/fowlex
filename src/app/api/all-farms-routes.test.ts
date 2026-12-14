import { beforeEach, describe, expect, it, vi } from "vitest";

import { POST as createBatch } from "./batches/route";
import type { CurrentUser } from "@/lib/auth/current-user";
import { createFarm } from "@/lib/businesses/service";
import { createHouse } from "@/lib/houses/service";
import { BatchModel } from "@/models/batch";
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

const req = (body: unknown) => new Request("https://app.fowlex.com/x", { method: "POST", body: JSON.stringify(body) });

/** An owner looking at every farm of a business with two, a house on each, and another business's farm. */
async function everyFarm() {
  const owner = actor();
  const stranger = actor();
  await seatActors();
  const south = String((await createFarm(owner.businessId, { name: "South site" }))._id);
  const northHouse = await createHouse(owner, { name: "North house", capacity: 5000 });
  const southHouse = await createHouse({ ...owner, farmId: south }, { name: "South house", capacity: 5000 });
  return { owner: { ...owner, allFarms: true }, stranger, south, northHouse, southHouse };
}

const booking = (houseId: string) => ({
  booking: true,
  type: "broiler",
  houseId,
  placedOn: "2026-12-20",
  breed: "Ross 308",
  delivered: 1000,
  deadOnArrival: 0,
  freeExtras: 0,
  pricePerChickKobo: 85_000,
  supplierName: "Amo Byng",
  ageAtPlacementDays: 0,
  targetSellAgeDays: 42,
  targetWeightGrams: 2200,
  chicksPaidBy: "later",
});

describe("booking a batch while every farm is in view", () => {
  it("goes to the farm chosen in the form", async () => {
    const { owner, south, southHouse } = await everyFarm();
    session.user = owner;
    session.farm = south;
    const res = await createBatch(req(booking(southHouse.id)));
    expect(res.status).toBe(201);
    const saved = await BatchModel.findOne({ businessId: owner.businessId }).lean();
    expect(String(saved?.farmId)).toBe(south);
  });

  it("refuses a farm the person can't reach, and writes nothing", async () => {
    const { owner, stranger, south, northHouse, southHouse } = await everyFarm();
    // Another business's farm is nowhere to be found.
    session.user = owner;
    session.farm = stranger.farmId;
    const other = await createBatch(req(booking(northHouse.id)));
    expect(other.status).toBe(404);
    expect((await other.json()).error).toMatchObject({ field: "farmId", message: "That farm isn't one of yours." });

    // A manager on the north farm only can't book on the south farm, even naming its house.
    session.user = { ...owner, allFarms: false, role: "manager", access: { allFarms: false, farmIds: [owner.farmId] } };
    session.farm = south;
    expect((await createBatch(req(booking(southHouse.id)))).status).toBe(404);
    expect(await BatchModel.countDocuments({ businessId: owner.businessId })).toBe(0);
  });

  it("with no farm named, stays on a farm of theirs: never another's", async () => {
    const { owner, northHouse, southHouse } = await everyFarm();
    session.user = owner;
    // The south house isn't on the farm the request falls back to: refused as an unknown house.
    expect((await createBatch(req(booking(southHouse.id)))).status).toBe(400);
    expect((await createBatch(req(booking(northHouse.id)))).status).toBe(201);
    expect(String((await BatchModel.findOne({ businessId: owner.businessId }).lean())?.farmId)).toBe(owner.farmId);
  });
});
