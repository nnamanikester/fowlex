import { beforeEach, describe, expect, it, vi } from "vitest";

import { renderRequest } from "@/test/server-render";

/**
 * Splitting a page into parts must not read the database twice (17.13): the busiest pages are
 * rendered as Next renders them for one request, with every service that reads the database
 * counted, and each may run only once for the same arguments however many parts use it.
 */
vi.mock("next/cache", () => ({ cacheLife: vi.fn() }));
vi.mock("next/server", () => ({ connection: vi.fn(async () => undefined) }));

const USER = {
  id: "m1",
  accountId: "a1",
  businessId: "b1",
  farmId: "f1",
  allFarms: false,
  access: { allFarms: false, farmIds: ["f1"] },
  name: "Ada",
  email: "ada@farm.ng",
  role: "owner",
};
const BATCH = {
  id: "bt1",
  code: "B-2026-05",
  type: "broiler",
  phase: "active",
  placedOn: "2026-12-01",
  houseName: "House 1",
  liveBirds: 1_000,
  totals: { sold: 0, deaths: 0, culls: 0 },
};

/** Every read, by service and arguments. */
const reads = vi.hoisted(() => [] as string[]);
const counted =
  <T,>(name: string, value: T) =>
  async (...args: unknown[]) => {
    reads.push(`${name}(${args.map((a) => (typeof a === "object" ? "…" : String(a))).join(",")})`);
    return value;
  };
const twice = () => {
  const seen = new Map<string, number>();
  for (const read of reads) seen.set(read, (seen.get(read) ?? 0) + 1);
  return [...seen].filter(([, n]) => n > 1).map(([read, n]) => `${read} × ${n}`);
};

vi.mock("@/lib/auth/current-user", () => ({ requireUser: async () => USER, getCurrentUser: async () => USER }));
vi.mock("@/lib/farms/service", () => ({
  farmIdsOf: counted("farmIdsOf", ["f1"]),
  moneyScopeOf: counted("moneyScopeOf", { businessId: "b1", farmId: null }),
  recordFarm: async (u: unknown) => u,
}));
vi.mock("@/lib/batches/service", () => ({
  listBatches: counted("listBatches", [BATCH]),
  getBatch: counted("getBatch", BATCH),
  batchSummaries: counted("batchSummaries", []),
}));
vi.mock("@/lib/inventory/items", () => ({ listItems: counted("listItems", []) }));
vi.mock("@/lib/logs/service", () => ({ listLogs: counted("listLogs", []) }));
vi.mock("@/lib/health/service", () => ({ listHealth: counted("listHealth", []) }));
vi.mock("@/lib/batches/costs", () => ({
  batchCosts: counted("batchCosts", { totalKobo: 0, soldKobo: 0 }),
  breakEvens: counted("breakEvens", {}),
}));
vi.mock("@/lib/finance/overview", () => ({ overview: counted("overview", {}) }));
vi.mock("@/lib/onboarding/checklist", () => ({ checklistFor: counted("checklistFor", null) }));
vi.mock("@/lib/batches/alerts", () => ({ batchAlerts: counted("batchAlerts", []) }));
vi.mock("@/lib/inventory/analytics", () => ({
  inventoryAnalytics: counted("inventoryAnalytics", { leftKg: 0, dailyKg: 0, daysLeft: null }),
}));
vi.mock("@/lib/inventory/store-check", () => ({ openStoreChecks: counted("openStoreChecks", []) }));
vi.mock("@/lib/invoices/analytics", () => ({
  invoiceAnalytics: counted("invoiceAnalytics", { owedKobo: 0, overdue: 0, overdueKobo: 0 }),
}));
vi.mock("@/lib/sales/service", () => ({ orderSums: counted("orderSums", { totalKobo: 0, birds: 0 }) }));
vi.mock("@/models/daily-log", () => ({
  DailyLogModel: { find: () => ({ lean: counted("DailyLogModel.find", []) }) },
}));
vi.mock("@/lib/db", () => ({ connectDb: async () => undefined }));
vi.mock("@/lib/forecast/projections", () => ({ batchProjection: counted("batchProjection", null) }));
vi.mock("@/lib/inventory/batch-feed", () => ({ countedFeed: counted("countedFeed", new Map()) }));
vi.mock("@/lib/layers/price", () => ({ eggTrayPrice: counted("eggTrayPrice", null) }));
vi.mock("@/lib/health/rules", () => ({
  vaccinationPlan: () => [],
  needsAttention: () => [],
  withdrawalUntil: () => null,
}));
vi.mock("@/lib/finance/analytics", () => ({ financeAnalytics: counted("financeAnalytics", {}) }));
vi.mock("@/lib/reports/build", () => ({ reportFarm: counted("reportFarm", "Green Acres") }));
vi.mock("@/lib/wallets/jobs", () => ({ settleWallets: counted("settleWallets", undefined) }));
vi.mock("@/lib/wallets/service", () => ({ walletSummary: counted("walletSummary", {}) }));
vi.mock("@/lib/plans/entitlements", () => ({
  allows: () => true,
  entitlementsOf: counted("entitlementsOf", {}),
  workOutEntitlements: counted("workOutEntitlements", {}),
}));

const { default: OverviewPage } = await import("@/app/(dashboard)/page");
const { default: TodayPage } = await import("@/app/(dashboard)/today/page");
const { default: BatchPage } = await import("@/app/(dashboard)/batches/[id]/page");
const { default: FinancePage } = await import("@/app/(dashboard)/finance/page");

beforeEach(() => {
  reads.length = 0;
});

describe("the busiest pages read each loader once a request", () => {
  it("the Overview: its cards share the farm's batches and stock", async () => {
    await renderRequest(<OverviewPage searchParams={Promise.resolve({})} params={Promise.resolve({})} />);
    expect(reads).toContain("listBatches(f1)");
    expect(reads).toContain("listItems(f1)");
    expect(twice()).toEqual([]);
  });

  it("Today: its tiles share the farm's batches, today's logs and the invoice sums", async () => {
    await renderRequest(<TodayPage />);
    expect(reads).toContain("listBatches(f1)");
    expect(reads.filter((r) => r.startsWith("invoiceAnalytics"))).toHaveLength(1);
    expect(twice()).toEqual([]);
  });

  it("a batch's overview: the break-even and placement share its costs", async () => {
    await renderRequest(<BatchPage params={Promise.resolve({ id: "bt1" })} searchParams={Promise.resolve({})} />);
    expect(reads).toContain("batchCosts(…,bt1)");
    expect(twice()).toEqual([]);
  });

  it("Finance: the wallet's check with Paystack happens once", async () => {
    await renderRequest(<FinancePage searchParams={Promise.resolve({})} params={Promise.resolve({})} />);
    expect(reads.filter((r) => r.startsWith("settleWallets"))).toHaveLength(1);
    expect(twice()).toEqual([]);
  });
});
