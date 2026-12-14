import { beforeEach, describe, expect, it, vi } from "vitest";

import { POST as closeFarm } from "./farms/[id]/close/route";
import { POST as reopenFarm } from "./farms/[id]/reopen/route";
import { PATCH as updateFarm } from "./farms/[id]/route";
import { POST as chooseFarm } from "./farms/current/route";
import { GET as listFarms, POST as addFarm } from "./farms/route";
import { POST as createLog } from "./logs/route";
import type { CurrentUser } from "@/lib/auth/current-user";
import { createBatch } from "@/lib/batches/service";
import { createFarm } from "@/lib/businesses/service";
import { overview } from "@/lib/finance/overview";
import { wholeBusiness } from "@/lib/finance/scope";
import { scopeOf } from "@/lib/farms/service";
import { createHouse } from "@/lib/houses/service";
import { DailyLogModel } from "@/models/daily-log";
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

const TODAY = "2026-12-01";
const req = (body: unknown) => new Request("https://app.fowlex.com/x", { method: "POST", body: JSON.stringify(body) });
const params = (id: string) => ({ params: Promise.resolve({ id }) });

/** One business, two farms, a batch on each: 1,000 birds on the north site, 500 on the south. */
async function twoFarms() {
  const north = actor();
  await seatActors();
  const southFarm = await createFarm(north.businessId, { name: "South site" });
  const south: CurrentUser = { ...north, farmId: String(southFarm._id) };
  const batches = [];
  for (const [who, birds] of [
    [north, 1000],
    [south, 500],
  ] as const) {
    const house = await createHouse(who, { name: "House 1", capacity: 5000 });
    const { batch } = await createBatch(
      who,
      {
        houseId: house.id,
        placedOn: "2026-11-10",
        breed: "Ross 308",
        delivered: birds,
        pricePerChickKobo: 85_000,
        targetSellAgeDays: 42,
        targetWeightGrams: 2200,
      },
      {},
      TODAY,
    );
    batches.push(batch);
  }
  return { north, south, northBatch: batches[0], southBatch: batches[1] };
}

describe("choosing a farm", () => {
  it("remembers a farm, or every farm, for those who may; refuses everyone else", async () => {
    const { north, south } = await twoFarms();
    expect((await chooseFarm(req({ farm: "all" }))).status).toBe(401);

    session.user = north;
    const all = await chooseFarm(req({ farm: "all" }));
    expect(all.status).toBe(200);
    expect(all.headers.get("set-cookie")).toMatch(/^fowlex_farm=all;.*HttpOnly/i);
    expect((await chooseFarm(req({ farm: south.farmId }))).headers.get("set-cookie")).toContain(
      `fowlex_farm=${south.farmId}`,
    );

    // A farm of another business is nowhere to be found.
    const stranger = actor();
    await seatActors();
    expect((await chooseFarm(req({ farm: stranger.farmId }))).status).toBe(404);

    session.user = { ...north, role: "staff", access: { allFarms: false, farmIds: [north.farmId] } };
    // Staff on the north farm only: the south farm isn't one of theirs.
    expect((await chooseFarm(req({ farm: south.farmId }))).status).toBe(404);
    session.user = { ...north, role: "manager" };
    expect((await chooseFarm(req({ farm: "all" }))).status).toBe(403);
  });
});

describe("two farms in one business", () => {
  it("shows each farm its own birds, and every farm their sum", async () => {
    const { north, south } = await twoFarms();
    expect((await overview(scopeOf(north), TODAY)).live.birds).toBe(1000);
    expect((await overview(scopeOf(south), TODAY)).live.birds).toBe(500);
    expect((await overview(scopeOf({ ...north, allFarms: true }), TODAY)).live.birds).toBe(1500);
    expect((await overview(wholeBusiness(north.businessId), TODAY)).live.birds).toBe(1500);
  });

  it("never lets someone on one farm log on another farm's batch by its id", async () => {
    const { north, northBatch, southBatch } = await twoFarms();
    session.user = { ...north, role: "staff" };
    const day = { date: TODAY, deaths: 1, feedKg: 80 };
    // Their farm has no such batch: refused as an unknown batch, saying nothing about the other farm.
    const refused = await createLog(req({ ...day, batchId: southBatch.id }));
    expect(refused.status).toBe(400);
    expect((await refused.json()).error).toMatchObject({ field: "batchId", message: "Choose a batch on the farm." });
    expect(await DailyLogModel.countDocuments({ businessId: north.businessId })).toBe(0);
    // The same day on their own farm's batch is fine.
    expect((await createLog(req({ ...day, batchId: northBatch.id }))).status).toBe(201);
  });
});

describe("the Farms page's routes", () => {
  it("are for owners only", async () => {
    const { north } = await twoFarms();
    const calls = [
      () => listFarms(),
      () => addFarm(req({ name: "East site" })),
      () => updateFarm(req({ name: "East site" }), params(north.farmId)),
      () => closeFarm(req({}), params(north.farmId)),
      () => reopenFarm(req({}), params(north.farmId)),
    ];
    for (const call of calls) expect((await call()).status).toBe(401);
    for (const role of ["manager", "finance", "staff"] as const) {
      session.user = { ...north, role };
      for (const call of calls) expect((await call()).status).toBe(403);
    }
  });

  it("list, add, rename, close and reopen the business's farms", async () => {
    const { north, south } = await twoFarms();
    session.user = north;
    const listed = await (await listFarms()).json();
    expect(listed.map((f: { liveBirds: number }) => f.liveBirds)).toEqual([1000, 500]);

    const added = await addFarm(req({ name: "East site", state: "Ogun" }));
    expect(added.status).toBe(201);
    const east = await added.json();
    expect(east).toMatchObject({ name: "East site", state: "Ogun", status: "active" });
    expect((await addFarm(req({ name: "" }))).status).toBe(400);

    const renamed = await updateFarm(req({ name: "East farm" }), params(east.id));
    expect(await renamed.json()).toMatchObject({ name: "East farm" });

    // Birds on the south site: it stays open, and says why.
    const refused = await closeFarm(req({}), params(south.farmId));
    expect(refused.status).toBe(409);
    expect((await refused.json()).error.message).toBe(
      "South site still has 500 live birds. Sell or close its batches first.",
    );
    expect(await (await closeFarm(req({}), params(east.id))).json()).toMatchObject({ status: "closed" });
    // A closed farm can't be chosen in the switcher until it's open again.
    expect((await chooseFarm(req({ farm: east.id }))).status).toBe(404);
    expect(await (await reopenFarm(req({}), params(east.id))).json()).toMatchObject({ status: "active" });
    expect((await chooseFarm(req({ farm: east.id }))).status).toBe(200);
  });

  it("can't touch another business's farm", async () => {
    const { north } = await twoFarms();
    const stranger = actor();
    await seatActors();
    session.user = north;
    expect((await updateFarm(req({ name: "Mine" }), params(stranger.farmId))).status).toBe(404);
    expect((await closeFarm(req({}), params(stranger.farmId))).status).toBe(404);
    expect((await reopenFarm(req({}), params(stranger.farmId))).status).toBe(404);
  });
});
