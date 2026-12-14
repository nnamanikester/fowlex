import { beforeEach, describe, expect, it, vi } from "vitest";

import { POST as recordCandling } from "./hatchery/settings/[id]/candling/route";
import { POST as recordHatch } from "./hatchery/settings/[id]/hatch/route";
import { GET as hatchCost } from "./hatchery/settings/[id]/hatch-cost/route";
import { DELETE as deleteSetting } from "./hatchery/settings/[id]/route";
import { POST as recordTransfer } from "./hatchery/settings/[id]/transfer/route";
import { POST as createSetting } from "./hatchery/settings/route";
import { DELETE as deleteIncubator, PATCH as updateIncubator } from "./incubators/[id]/route";
import { POST as createIncubator } from "./incubators/route";
import type { CurrentUser } from "@/lib/auth/current-user";
import { createBatch } from "@/lib/batches/service";
import { addDays, today as lagosToday } from "@/lib/dates";
import { createHouse } from "@/lib/houses/service";
import { createLog } from "@/lib/logs/service";
import { makeFarm } from "@/test/farm";
import { makeMember } from "@/test/actors";
import { setupTestDb } from "@/test/db";

const session = vi.hoisted(() => ({ user: null as CurrentUser | null }));
vi.mock("@/lib/auth/current-user", () => ({
  getSessionUser: async () => session.user,
  getCurrentUser: async () => session.user,
}));
vi.mock("next/server", async (original) => ({
  ...(await original<typeof import("next/server")>()),
  connection: async () => undefined,
}));

setupTestDb();
beforeEach(() => {
  session.user = null;
});

const BASE = "https://app.fowlex.com";
const req = (method: string, path: string, body?: unknown) =>
  new Request(`${BASE}${path}`, { method, body: body === undefined ? undefined : JSON.stringify(body) });
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const as = (role: CurrentUser["role"]) => {
  session.user = { ...session.user!, role };
};

/** An owner's farm with a breeder flock that laid 900 good eggs 22 days ago. */
async function farm() {
  const f = await makeFarm({ name: "Fowlex Farms" });
  const user = await makeMember({ farmId: f._id, email: "owner@fowlex.com", name: "Ada", role: "owner" });
  session.user = {
    id: user.id,
    accountId: String(user.accountId),
    access: { allFarms: true, farmIds: [] },
    businessId: String(f.businessId),
    farmId: String(f._id),
    name: user.name,
    email: user.email,
    role: "owner",
  };
  const today = lagosToday();
  const house = await createHouse(session.user, { name: "Breeders", capacity: 5000 });
  const { batch } = await createBatch(
    session.user,
    {
      type: "layer",
      houseId: house.id,
      placedOn: addDays(today, -230),
      breed: "Isa Brown",
      delivered: 1000,
      pricePerChickKobo: 70_000,
      pointOfLayAgeDays: 126,
      layWeeks: 52,
      breeder: true,
      cocks: 100,
    },
    { confirm: true },
    today,
  );
  await createLog(
    session.user,
    { batchId: batch.id, date: addDays(today, -22), feedKg: 110, eggs: { collected: 900, cracked: 0 } },
    {},
    today,
  );
  return { today, flock: batch, house };
}

describe("hatchery routes", () => {
  it("manage incubators for managers, not staff", async () => {
    await farm();
    as("staff");
    expect((await createIncubator(req("POST", "/api/incubators", { name: "I1", capacity: 500 }))).status).toBe(403);
    as("manager");
    const made = await createIncubator(req("POST", "/api/incubators", { name: "I1", capacity: 500 }));
    expect(made.status).toBe(201);
    const incubator = await made.json();
    const saved = await updateIncubator(
      req("PATCH", `/api/incubators/${incubator.id}`, { ...incubator, capacity: 600 }),
      ctx(incubator.id),
    );
    expect(await saved.json()).toMatchObject({ capacity: 600, version: 1 });
    expect((await deleteIncubator(req("DELETE", `/api/incubators/${incubator.id}`), ctx(incubator.id))).status).toBe(
      204,
    );
  });

  it("set, candle, move and hatch for whoever keeps the log; placing a batch takes more", async () => {
    const { today, flock, house } = await farm();
    const incubator = await (
      await createIncubator(req("POST", "/api/incubators", { name: "Incubator 1", capacity: 5000 }))
    ).json();
    as("staff");
    const made = await createSetting(
      req("POST", "/api/hatchery/settings", {
        flockId: flock.id,
        incubatorId: incubator.id,
        collectedOn: addDays(today, -22),
        setOn: addDays(today, -21),
        eggs: 600,
      }),
    );
    expect(made.status).toBe(201);
    let setting = await made.json();
    const candled = await recordCandling(
      req("POST", `/api/hatchery/settings/${setting.id}/candling`, {
        on: addDays(today, -13),
        clear: 48,
        earlyDead: 0,
        clearsTo: "sold",
        version: setting.version,
      }),
      ctx(setting.id),
    );
    setting = await candled.json();
    expect(setting.fertility).toBe(92);
    const moved = await recordTransfer(
      req("POST", `/api/hatchery/settings/${setting.id}/transfer`, {
        on: addDays(today, -3),
        lateDead: 10,
        version: setting.version,
      }),
      ctx(setting.id),
    );
    setting = await moved.json();
    expect(setting.eggsIn).toBe(542);

    const cost = await hatchCost(req("GET", `/api/hatchery/settings/${setting.id}/hatch-cost`), ctx(setting.id));
    expect(await cost.json()).toEqual({ eggValueKobo: 0, hatcheryKobo: 0 });
    expect((await hatchCost(req("GET", "/api/hatchery/settings/x/hatch-cost"), ctx("nope"))).status).toBe(404);

    // Staff can't place a batch, only put the chicks in stock.
    const hatch = (body: Record<string, unknown>) =>
      recordHatch(
        req("POST", `/api/hatchery/settings/${setting.id}/hatch`, { hatched: 500, version: setting.version, ...body }),
        ctx(setting.id),
      );
    expect((await hatch({ to: "batch", batch: { houseId: house.id } })).status).toBe(403);
    as("manager");
    // The house is in use: asked first.
    expect((await (await hatch({ to: "batch", batch: { houseId: house.id } })).json()).error.code).toBe(
      "needs_confirmation",
    );
    const placed = await hatch({ to: "batch", batch: { houseId: house.id }, confirm: true });
    expect(placed.status).toBe(200);
    expect((await placed.json()).hatch).toMatchObject({ good: 500, to: "batch" });

    // A hatched setting can't be taken back; a fresh one can.
    expect((await deleteSetting(req("DELETE", "/x"), ctx(setting.id))).status).toBe(409);
    const another = await (
      await createSetting(
        req("POST", "/api/hatchery/settings", {
          flockId: flock.id,
          incubatorId: incubator.id,
          collectedOn: addDays(today, -22),
          setOn: addDays(today, -21),
          eggs: 100,
        }),
      )
    ).json();
    expect((await deleteSetting(req("DELETE", "/x"), ctx(another.id))).status).toBe(204);
  });
});
