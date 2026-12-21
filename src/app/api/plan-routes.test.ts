import { Types } from "mongoose";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { PATCH as updateCategory } from "./expense-categories/[key]/route";
import { POST as addCategory } from "./expense-categories/route";
import { POST as addFarm } from "./farms/route";
import { POST as addHouse } from "./houses/route";
import { GET as listRuns, POST as startRun } from "./payroll/route";
import { POST as topUp } from "./wallet/top-up/route";
import { GET as walletLines } from "./wallet/transactions/route";
import { GET as withdrawals } from "./wallet/withdrawals/route";
import { POST as invite } from "./users/invites/route";
import type { CurrentUser } from "@/lib/auth/current-user";
import { createEmployee } from "@/lib/people/service";
import { FEATURE_KEYS } from "@/lib/plans/features";
import { createPlan } from "@/lib/plans/service";
import { PlatformSettingsModel } from "@/models/platform-settings";
import { actor, seatActors } from "@/test/actors";
import { setupTestDb } from "@/test/db";

const session = vi.hoisted(() => ({ user: null as CurrentUser | null }));
vi.mock("@/lib/auth/current-user", () => ({
  getSessionUser: async () => session.user,
  getCurrentUser: async () => session.user,
}));

setupTestDb();

const BASE = "https://app.fowlex.com";
const req = (method: string, body?: unknown) =>
  new Request(`${BASE}/x`, { method, body: body === undefined ? undefined : JSON.stringify(body) });
const PLAN = {
  monthlyKobo: 2_500_000,
  yearlyKobo: 25_000_000,
  limits: { team: 5, houses: 10, active_batches: 10 },
};
const CORE_ONLY = { ...PLAN, name: "Starter", farmsIncluded: 1, extraFarmKobo: null, features: [], isDefault: true };
const GROWTH = {
  ...PLAN,
  name: "Growth",
  farmsIncluded: 2,
  extraFarmKobo: 2_000_000,
  features: ["online_payments", "payroll", "contracts", "analytics", "recurring", "layers", "branding"],
  isDefault: true,
};

beforeEach(async () => {
  session.user = actor({ email: "ada@f.com" });
  await seatActors();
});

/**
 * Every route a feature outside the core owns: its file says so with requireFeature,
 * requireFeatureOrPaused (the wallet's own money) or requireSessionWith.
 */
const SOURCES = import.meta.glob<string>("./**/route.ts", { query: "?raw", import: "default", eager: true });
const MODULES = import.meta.glob<Record<string, unknown>>("./**/route.ts");
const OWNED = Object.entries(SOURCES)
  .filter(
    ([, text]) =>
      /await require(Feature|FeatureOrPaused|SessionWith)\("/.test(text) && !text.includes("monthlyBudgetKobo"),
  )
  .map(([path, text]) => ({
    path,
    features: [...text.matchAll(/require(?:FeatureOrPaused|Feature|SessionWith)\("(\w+)"\)/g)].map((m) => m[1]),
  }));
const anyId = String(new Types.ObjectId());
const context = { params: Promise.resolve(new Proxy({}, { get: () => anyId })) };
const METHODS = ["GET", "POST", "PATCH", "PUT", "DELETE"];

describe("the app obeys the plan", () => {
  it("covers every part of the app a feature owns", () => {
    const paths = OWNED.map((o) => o.path);
    for (const owned of [
      "./payroll/route.ts",
      "./advances/route.ts",
      "./attendance/route.ts",
      "./hatchery/settings/route.ts",
      "./incubators/route.ts",
      "./contracts/route.ts",
      "./contract-templates/route.ts",
      "./portal/route.ts",
      "./customers/[id]/invite/route.ts",
      "./recurring/route.ts",
      "./forecasts/scenarios/route.ts",
      "./settings/brand/route.ts",
      "./wallet/top-up/route.ts",
      "./wallet/withdrawals/route.ts",
      "./invoices/[id]/pay-link/route.ts",
      "./invoices/[id]/collect/route.ts",
      "./payouts/[id]/check/route.ts",
      "./expenses/[id]/pay/route.ts",
    ])
      expect(paths).toContain(owned);
    expect(OWNED.flatMap((o) => o.features).every((f) => (FEATURE_KEYS as string[]).includes(f))).toBe(true);
  });

  it("answers 403 feature_locked, naming the feature, from every one of them on a core-only plan", async () => {
    await createPlan(CORE_ONLY);
    const answers: string[] = [];
    for (const { path, features } of OWNED) {
      const route = await MODULES[path]();
      for (const method of METHODS) {
        const handler = route[method] as ((r: Request, c: unknown) => Promise<Response>) | undefined;
        if (!handler) continue;
        const response = await handler(req(method, method === "GET" ? undefined : {}), context);
        const { error } = await response.json();
        answers.push(`${method} ${path}: ${response.status} ${error?.code} ${error?.details?.feature}`);
        expect(`${method} ${path}: ${response.status} ${error?.code} ${error?.details?.feature}`).toBe(
          `${method} ${path}: 403 feature_locked ${features[0]}`,
        );
      }
    }
    expect(answers.length).toBeGreaterThan(55);
  });

  it("a Starter business gets 403 from the payroll API; on Growth the same calls work", async () => {
    await createEmployee(
      session.user!,
      { name: "Bola", payType: "monthly", rateKobo: 6_000_000, startDate: "2026-01-05" },
      "2026-11-27",
    );
    const starter = await createPlan(CORE_ONLY);
    const locked = await listRuns(req("GET"));
    expect(locked.status).toBe(403);
    expect((await locked.json()).error).toMatchObject({
      code: "feature_locked",
      message: expect.stringMatching(/^Payroll isn't in your plan\./),
      details: { feature: "payroll" },
    });
    expect((await startRun(req("POST", { period: "2026-11" }))).status).toBe(403);

    // The business moves to Growth.
    const { assignPlan } = await import("@/lib/plans/service");
    await createPlan({ ...GROWTH, isDefault: false });
    const { currentPlan } = await import("@/lib/plans/service");
    await assignPlan(session.user!.businessId, (await currentPlan("growth"))!.id);
    expect((await listRuns(req("GET"))).status).toBe(200);
    expect((await startRun(req("POST", { period: "2026-11" }))).status).toBe(201);
    expect(starter.key).toBe("starter");
  });

  it("a feature Fowlex paused answers 403 feature_paused on Growth, and works again once it's back on", async () => {
    await createPlan(GROWTH);
    const turn = (on: boolean) =>
      PlatformSettingsModel.updateOne(
        { key: "platform" },
        { $set: { "featureSwitches.payroll": { on } } },
        { upsert: true },
      );
    await turn(false);
    const paused = await listRuns(req("GET"));
    expect(paused.status).toBe(403);
    expect((await paused.json()).error).toMatchObject({
      code: "feature_paused",
      message: "Fowlex has paused this for now. Your records are safe.",
      details: { feature: "payroll" },
    });
    expect((await startRun(req("POST", { period: "2026-11" }))).status).toBe(403);
    await turn(true);
    expect((await listRuns(req("GET"))).status).toBe(200);
  });

  it("with online payments paused, the wallet's own money can still be seen and withdrawn; top-ups wait", async () => {
    await createPlan(GROWTH);
    await PlatformSettingsModel.updateOne(
      { key: "platform" },
      { $set: { "featureSwitches.online_payments": { on: false } } },
      { upsert: true },
    );
    expect((await walletLines(new Request(`${BASE}/api/wallet/transactions`))).status).toBe(200);
    expect((await withdrawals(new Request(`${BASE}/api/wallet/withdrawals`))).status).toBe(200);
    const topUpAsked = await topUp(req("POST", { amount: 100_000, channel: "card" }));
    expect(topUpAsked.status).toBe(403);
    expect((await topUpAsked.json()).error.code).toBe("feature_paused");
  });

  it("refuses a second farm on Starter with a clear message, and allows it on Growth", async () => {
    await createPlan(CORE_ONLY);
    const refused = await addFarm(req("POST", { name: "South site" }));
    expect(refused.status).toBe(403);
    expect((await refused.json()).error).toMatchObject({
      code: "limit_reached",
      message: "Your plan allows 1 farm, and you have 1. See plans for more.",
      details: { limit: "farms", max: 1, count: 1 },
    });
    await createPlan({ ...GROWTH, name: "Growth" });
    expect((await addFarm(req("POST", { name: "South site" }))).status).toBe(201);
  });

  it("refuses an eleventh house, and a sixth person, on Starter", async () => {
    await createPlan({ ...CORE_ONLY, limits: { team: 1, houses: 1, active_batches: 1 } });
    expect((await addHouse(req("POST", { name: "House 1", capacity: 5000 }))).status).toBe(201);
    const house = await addHouse(req("POST", { name: "House 2", capacity: 5000 }));
    expect((await house.json()).error).toMatchObject({ code: "limit_reached", details: { limit: "houses" } });
    const { makeMember } = await import("@/test/actors");
    await makeMember({ businessId: session.user!.businessId, email: "ada@f.com", name: "Ada", role: "owner" });
    const person = await invite(req("POST", { email: "musa@f.com", role: "staff", allFarms: true }));
    expect(person.status).toBe(403);
    expect((await person.json()).error.details).toEqual({ limit: "team", max: 1, count: 1 });
  });

  it("keeps budgets for plans with recurring expenses; a category without one is for every plan", async () => {
    await createPlan(CORE_ONLY);
    expect((await addCategory(req("POST", { name: "Diesel" }))).status).toBe(201);
    const budget = await addCategory(req("POST", { name: "Gas", monthlyBudgetKobo: 5_000_000 }));
    expect((await budget.json()).error).toMatchObject({ code: "feature_locked", details: { feature: "recurring" } });
    const set = await updateCategory(req("PATCH", { monthlyBudgetKobo: 5_000_000 }), {
      params: Promise.resolve({ key: "feed" }),
    });
    expect(set.status).toBe(403);
    expect(
      (await updateCategory(req("PATCH", { name: "Feed and water" }), { params: Promise.resolve({ key: "feed" }) }))
        .status,
    ).toBe(200);
  });
});
