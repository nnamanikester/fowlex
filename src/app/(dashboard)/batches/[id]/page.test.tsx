import { beforeEach, describe, expect, it, vi } from "vitest";

import BatchPage from "./page";
import { slowly, streamPage } from "@/test/stream";

vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("not found");
  },
}));
const user = vi.hoisted(() => ({
  current: { role: "owner", businessId: "b1", farmId: "f1", allFarms: false } as Record<string, unknown>,
}));
vi.mock("@/lib/auth/current-user", () => ({ requireUser: async () => user.current }));
vi.mock("@/lib/farms/service", () => ({ recordFarm: async (u: unknown) => u }));
const BATCH = {
  id: "b1",
  code: "B-2026-05",
  type: "broiler",
  phase: "active",
  placedOn: "2026-12-01",
  totals: { sold: 0 },
};
const data = vi.hoisted(() => ({
  requestToday: async () => "2026-12-21",
  loadBatch: vi.fn(),
  loadLogs: vi.fn(),
  loadHealth: vi.fn(),
  loadBatchCosts: vi.fn(),
  loadCategories: vi.fn(),
  loadItems: vi.fn(),
}));
vi.mock("@/lib/page-data", () => data);
const projection = vi.hoisted(() => vi.fn());
vi.mock("@/lib/forecast/projections", () => ({ batchProjection: projection }));
vi.mock("@/lib/inventory/batch-feed", () => ({ countedFeed: async () => new Map() }));
vi.mock("@/lib/health/rules", () => ({
  vaccinationPlan: () => [],
  needsAttention: () => [],
  withdrawalUntil: () => null,
}));
vi.mock("@/lib/layers/price", () => ({ eggTrayPrice: async () => null }));
const sales = vi.hoisted(() => ({ listOrders: vi.fn(async () => []), listCustomers: vi.fn(async () => []) }));
vi.mock("@/lib/sales/service", () => ({ listOrders: sales.listOrders }));
vi.mock("@/lib/customers/service", () => ({ listCustomers: sales.listCustomers }));
vi.mock("@/components/on-farm", () => ({ OnFarm: ({ children }: { children: React.ReactNode }) => children }));
// The frame and each tab's drawing have their own tests; here, only what loads when.
vi.mock("./_components/batch-detail", () => ({
  BatchDetail: ({ batch, children }: { batch: { code: string }; children: React.ReactNode }) => (
    <main>
      <h1>{batch.code}</h1>
      {children}
    </main>
  ),
}));
vi.mock("./_components/batch-detail/batch-stats", () => ({ BatchStats: () => <p>Live birds</p> }));
vi.mock("@/components/health-alerts", () => ({ HealthAlerts: () => <p>Health alerts</p> }));
vi.mock("./_components/break-even", () => ({ BreakEvenPanel: () => <p>Break-even</p> }));
vi.mock("./_components/batch-detail/performance", () => ({ Performance: () => <p>Growth curve</p> }));
vi.mock("./_components/batch-detail/heading-to-sale", () => ({ HeadingToSale: () => <p>Heading to sale</p> }));
vi.mock("./_components/batch-detail/laying", () => ({ Laying: () => <p>Laying</p> }));
vi.mock("./_components/batch-detail/placement-panels", () => ({ PlacementPanels: () => <p>Placement</p> }));
vi.mock("./_components/batch-detail/daily-logs", () => ({
  DailyLogs: ({ logs }: { logs: unknown[] }) => <p>{`${logs.length} days logged`}</p>,
}));
vi.mock("./_components/health-tab", () => ({ HealthTab: () => <p>Health record</p> }));
vi.mock("./_components/costs-tab", () => ({ CostsTab: () => <p>What it cost</p> }));
vi.mock("../../sales/_components/orders-list", () => ({ OrdersList: () => <p>Its orders</p> }));

const page = (tab?: string) => (
  <BatchPage params={Promise.resolve({ id: "b1" })} searchParams={Promise.resolve(tab ? { tab } : {})} />
);
const READS = ["loadLogs", "loadHealth", "loadBatchCosts", "loadCategories", "loadItems"] as const;
const read = () => READS.filter((name) => data[name].mock.calls.length > 0);

beforeEach(() => {
  user.current = { role: "owner", businessId: "b1", farmId: "f1", allFarms: false };
  data.loadBatch.mockResolvedValue(BATCH);
  data.loadLogs.mockResolvedValue([{ id: "l1" }, { id: "l2" }]);
  data.loadHealth.mockResolvedValue([]);
  data.loadBatchCosts.mockResolvedValue({ totalKobo: 0 });
  data.loadCategories.mockResolvedValue([]);
  data.loadItems.mockResolvedValue([]);
  projection.mockResolvedValue({ growthRatio: 1 });
});

describe("a batch's page, part by part (17.3)", () => {
  it("shows the header and the logs tab at once, reading only the logs", async () => {
    const { when, html } = await streamPage(page("logs"));
    expect(when("B-2026-05")).toBe(0);
    expect(html).toContain("2 days logged");
    expect(read()).toEqual(["loadLogs"]);
    expect(sales.listOrders).not.toHaveBeenCalled();
    expect(projection).not.toHaveBeenCalled();
  });

  it("shows the header while slow costs keep the costs tab's skeleton", async () => {
    data.loadBatchCosts.mockReturnValue(slowly({ totalKobo: 0 }, 80));
    const { when } = await streamPage(page("costs"));
    expect(when("B-2026-05")).toBe(0);
    expect(when("What it cost")).toBeGreaterThan(0);
    expect(read()).toEqual(["loadBatchCosts", "loadCategories"]);
  });

  it("shows the overview's stats and growth while slow costs hold the break-even and placement", async () => {
    data.loadBatchCosts.mockReturnValue(slowly({ totalKobo: 0 }, 80));
    const { when } = await streamPage(page());
    const costs = when("Break-even");
    for (const part of ["B-2026-05", "Live birds", "Health alerts", "Growth curve", "Heading to sale"])
      expect(when(part), part).toBeLessThan(costs);
    expect(when("Placement")).toBeGreaterThanOrEqual(costs);
    // The logs and the costs are each read once, though two cards use them.
    expect(data.loadBatchCosts).toHaveBeenCalledTimes(2);
  });

  it("opens the sales and health tabs on their own data", async () => {
    expect((await streamPage(page("sales"))).html).toContain("Its orders");
    expect(read()).toEqual([]);
    expect((await streamPage(page("health"))).html).toContain("Health record");
    expect(read()).toEqual(["loadHealth", "loadItems"]);
  });

  it("shows the overview for a tab the person can't open", async () => {
    user.current = { ...user.current, role: "staff" };
    const { html } = await streamPage(page("costs"));
    expect(html).toContain("Live birds");
    expect(html).not.toContain("What it cost");
    expect(html).not.toContain("Break-even");
    expect(data.loadBatchCosts).not.toHaveBeenCalled();
  });

  it("is not found when the batch isn't there", async () => {
    data.loadBatch.mockResolvedValue(null);
    const { errors } = await streamPage(page());
    expect(String(errors[0])).toContain("not found");
  });
});
