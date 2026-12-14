import mongoose, { Types } from "mongoose";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { POST as chooseFarm } from "./farms/current/route";
import { SESSION_COOKIE, signSession } from "@/lib/auth/jwt";
import { createFarm } from "@/lib/businesses/service";
import { FARM_COOKIE } from "@/lib/farms/view";
import { makeMember } from "@/test/actors";
import { makeFarm } from "@/test/farm";
import { setupTestDb } from "@/test/db";

// The request's cookies: the session, and the farm the switcher remembers. Signed in for real, so
// the farm each request works on comes from the person's membership, not from the test.
const jar = vi.hoisted(() => new Map<string, string>());
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (name: string) => (jar.has(name) ? { name, value: jar.get(name) } : undefined) }),
}));
vi.mock("next/server", async (original) => ({
  ...(await original<typeof import("next/server")>()),
  connection: async () => undefined,
}));

setupTestDb();
process.env.JWT_SECRET = "test-secret-that-is-at-least-32-characters-long";

/** Every route that takes a farm record's id (a batch, a log, stock, a house), and its collection. */
const ROUTES: [route: string, collection: string][] = [
  ["batches/[id]/chicks", "batches"],
  ["batches/[id]/close", "batches"],
  ["batches/[id]/pickup", "batches"],
  ["batches/[id]/reopen", "batches"],
  ["batches/[id]", "batches"],
  ["batches/[id]/status", "batches"],
  ["hatchery/settings/[id]", "eggsettings"],
  ["health/[id]", "healthevents"],
  ["houses/[id]", "houses"],
  ["incubators/[id]", "incubators"],
  ["inventory/counts/[id]/apply", "stockcounts"],
  ["inventory/counts/[id]/discard", "stockcounts"],
  ["inventory/items/[id]", "inventoryitems"],
  ["inventory/movements/[id]", "stockmovements"],
  ["logs/[id]", "dailylogs"],
];
const METHODS = ["GET", "POST", "PATCH", "DELETE"] as const;
const db = () => mongoose.connection;

/**
 * One business with three farms. A manager works on the first two; on the third there's one of
 * everything (a batch, a log, stock), all under one id.
 */
async function threeFarms() {
  const north = await makeFarm({ name: "North site" });
  const businessId = String(north.businessId);
  const south = await createFarm(businessId, { name: "South site" });
  const east = await createFarm(businessId, { name: "East site" });
  const manager = await makeMember({
    businessId,
    email: "musa@fowlex.com",
    name: "Musa",
    role: "manager",
    allFarms: false,
    farmIds: [north._id, south._id],
  });
  const owner = await makeMember({ businessId, email: "ada@fowlex.com", name: "Ada", role: "owner" });
  const eastId = new Types.ObjectId();
  for (const name of new Set(ROUTES.map(([, c]) => c)))
    await db().collection(name).insertOne({
      _id: eastId,
      businessId: north.businessId,
      farmId: east._id,
      houseId: new Types.ObjectId(),
      deletedAt: null,
      name: "East's",
      code: "E-1",
      status: "active",
      date: "2026-12-01",
    });
  return { manager, owner, east: String(east._id), south: String(south._id), eastId: String(eastId) };
}

async function signIn(member: Awaited<ReturnType<typeof makeMember>>, farm?: string) {
  jar.clear();
  jar.set(
    SESSION_COOKIE,
    await signSession({
      userId: member.id,
      accountId: String(member.accountId),
      sessionVersion: 0,
      memberVersion: 0,
      role: member.role,
    }),
  );
  if (farm) jar.set(FARM_COOKIE, farm);
}

const snapshot = async () =>
  JSON.stringify(
    await Promise.all([...new Set(ROUTES.map(([, c]) => c))].map((c) => db().collection(c).find({}).toArray())),
  );

async function call(route: string, method: (typeof METHODS)[number], id: string) {
  const file = new URL(`./${route}/route.ts`, import.meta.url).pathname;
  const mod = (await import(/* @vite-ignore */ file)) as Partial<
    Record<(typeof METHODS)[number], (request: Request, context: unknown) => Promise<Response>>
  >;
  const handler = mod[method];
  if (!handler) return null;
  return handler(
    new Request(`https://app.fowlex.com/api/${route}`, {
      method,
      body: method === "GET" ? undefined : JSON.stringify({}),
    }),
    { params: Promise.resolve({ id }) },
  );
}

beforeEach(() => {
  jar.clear();
  vi.spyOn(console, "info").mockImplementation(() => undefined);
});

describe("a manager on two of three farms", () => {
  it("can't move to the third farm, nor see every farm at once", async () => {
    const { manager, east, south } = await threeFarms();
    await signIn(manager);
    const req = (farm: string) =>
      new Request("https://app.fowlex.com/api/farms/current", { method: "POST", body: JSON.stringify({ farm }) });
    expect((await chooseFarm(req(east))).status).toBe(404);
    expect((await chooseFarm(req("all"))).status).toBe(403);
    expect((await chooseFarm(req(south))).status).toBe(200);
  });

  it("never finds, changes or deletes the third farm's batch, log or stock by its id, whatever the cookie says", async () => {
    const { manager, east, eastId } = await threeFarms();
    // The switcher's cookie names the third farm: it's ignored, they're on their first.
    await signIn(manager, east);
    const before = await snapshot();
    const reached: string[] = [];
    for (const [route] of ROUTES)
      for (const method of METHODS) {
        const response = await call(route, method, eastId);
        if (!response) continue;
        const body = await response.text();
        const shows = body.includes(eastId) || body.includes("East's");
        if (![400, 403, 404].includes(response.status) && (response.status >= 500 || shows))
          reached.push(`${method} ${route}: ${response.status} ${body.slice(0, 80)}`);
        if (response.status === 200) expect(JSON.parse(body)).toEqual([]);
      }
    expect(reached).toEqual([]);
    expect(await snapshot()).toBe(before);
  }, 120_000);

  it("is the wall, not a broken record: an owner on every farm, on the third, reaches it", async () => {
    const { owner, east, eastId } = await threeFarms();
    await signIn(owner, east);
    const response = (await call("batches/[id]", "PATCH", eastId))!;
    expect(response.status).not.toBe(404);
  });
});
