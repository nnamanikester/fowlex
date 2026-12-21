import { afterEach, describe, expect, it, vi } from "vitest";

import type { CurrentUser } from "@/lib/auth/current-user";
import { AuditLogModel } from "@/models/audit-log";
import { makeFarm } from "@/test/farm";
import { makeMember } from "@/test/actors";
import { setupTestDb } from "@/test/db";

// cacheLife only works inside Next; here, check the production loaders ask for the session profile.
const cacheLife = vi.hoisted(() => vi.fn());
vi.mock("next/cache", () => ({ cacheLife }));
const connection = vi.hoisted(() => vi.fn(async () => undefined));
vi.mock("next/server", () => ({ connection }));

setupTestDb();
afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

async function owner(): Promise<CurrentUser> {
  const farm = await makeFarm({ name: "Fowlex Farms" });
  const user = await makeMember({ farmId: farm._id, email: "ada@fowlex.com", name: "Ada", role: "owner" });
  return {
    id: user.id,
    accountId: String(user.accountId),
    access: { allFarms: true, farmIds: [] },
    businessId: String(farm.businessId),
    farmId: String(farm._id),
    name: "Ada",
    email: user.email,
    role: "owner",
  };
}

describe.each(["production", "development"])("page data in %s", (env) => {
  it("loads settings, the team and the audit log", async () => {
    vi.stubEnv("NODE_ENV", env);
    const {
      loadAssets,
      loadAudit,
      loadBatch,
      loadBatchCosts,
      loadBatches,
      loadBatchSummaries,
      loadCategories,
      loadEmployees,
      loadExpenses,
      loadHealth,
      loadHouses,
      loadItems,
      loadLogs,
      loadMovements,
      loadRecurring,
      loadSettings,
      loadSupplierBalances,
      loadSuppliers,
      loadTeam,
      loadEntitlements,
    } = await import("./page-data");
    const actor = await owner();
    await AuditLogModel.create({ farmId: actor.farmId, action: "create", model: "User", docId: actor.id });

    expect((await loadSettings(actor.businessId)).invoicePrefix).toBe("INV");
    expect((await loadTeam(actor)).users.map((u) => u.name)).toEqual(["Ada"]);
    expect((await loadAudit(actor)).length).toBeGreaterThan(0);
    expect(await loadHouses(actor.farmId)).toEqual([]);
    expect(await loadBatches(actor.farmId)).toEqual([]);
    expect(await loadBatchSummaries(actor.farmId)).toEqual([]);
    expect(await loadBatch(actor.farmId, actor.id)).toBeNull();
    expect(await loadLogs(actor.farmId, actor.id)).toEqual([]);
    expect(await loadHealth(actor.farmId, actor.id)).toEqual([]);
    expect(await loadItems(actor.farmId)).toEqual([]);
    expect(await loadMovements(actor.farmId, actor.id)).toEqual([]);
    expect(await loadSuppliers(actor.businessId)).toEqual([]);
    expect(await loadExpenses(actor.businessId)).toEqual([]);
    expect(await loadSupplierBalances(actor.businessId)).toEqual(new Map());
    expect(await loadAssets(actor.businessId, 1)).toMatchObject({ rows: [], total: 0, page: 1, size: 50 });
    expect((await loadCategories(actor.businessId)).length).toBe(12);
    expect(await loadRecurring(actor.businessId)).toEqual({ rows: [], total: 0, page: 1, size: 10, monthlyKobo: 0 });
    expect((await loadBatchCosts(actor.businessId, actor.farmId, actor.id)).totalKobo).toBe(0);
    expect(await loadEmployees(actor.businessId)).toEqual([]);
    expect((await loadEntitlements(actor.businessId)).everything).toBe(true);
    expect(cacheLife.mock.calls.length).toBe(env === "production" ? 20 : 0);
    if (env === "production") expect(cacheLife).toHaveBeenCalledWith("session");
    cacheLife.mockClear();
  });
});

describe("requestToday", () => {
  it("waits for the request before reading the clock, then gives Lagos's date", async () => {
    const { requestToday } = await import("./page-data");
    const { today } = await import("@/lib/dates");
    expect(await requestToday()).toBe(today());
    expect(connection).toHaveBeenCalled();
  });
});
