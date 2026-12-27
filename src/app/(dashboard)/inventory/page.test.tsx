import { beforeEach, describe, expect, it, vi } from "vitest";

import InventoryPage from "./page";
import { slowly, streamPage } from "@/test/stream";

const user = { role: "owner", businessId: "b1", farmId: "f1", allFarms: false };
vi.mock("@/lib/auth/current-user", () => ({ requireUser: async () => user }));
vi.mock("@/lib/farms/service", () => ({
  pageFarm: async (u: unknown) => ({ user: u, farms: null }),
  farmsInView: async () => [{ id: "f1", name: "Green Acres" }],
}));
vi.mock("@/components/on-farm", () => ({ OnFarm: ({ children }: { children: React.ReactNode }) => children }));
vi.mock("@/components/farm-choice", () => ({ FarmTabs: () => null }));
vi.mock("@/components/help/help-link", () => ({ HelpLink: () => null }));
vi.mock("./_components/inventory-tabs", () => ({ InventoryTabs: () => null }));
const data = vi.hoisted(() => ({
  requestToday: async () => "2026-12-21",
  loadItems: vi.fn(async () => [{ id: "i1", name: "Grower mash" }]),
  loadBatches: vi.fn(async () => []),
  loadSuppliers: vi.fn(async () => []),
  loadCategories: vi.fn(async () => []),
}));
vi.mock("@/lib/page-data", () => data);
const analytics = vi.hoisted(() => vi.fn());
vi.mock("@/lib/inventory/analytics", () => ({ inventoryAnalytics: analytics }));
vi.mock("@/lib/inventory/counts", () => ({ waitingCounts: async () => ({ rows: [], total: 0 }) }));
vi.mock("@/lib/inventory/store-check", () => ({ openStoreChecks: async () => [] }));
// Each part's drawing is tested on its own; here, only what shows when.
vi.mock("./_components/store-checks", () => ({ StoreChecks: () => <p>Store checks</p> }));
vi.mock("./_components/counts-to-check", () => ({ CountsToCheck: () => <p>Counts to check</p> }));
vi.mock("./_components/used-not-bought", () => ({ UsedNotBought: () => <p>Used and never bought</p> }));
vi.mock("./_components/inventory-analytics", () => ({
  InventoryAnalyticsView: ({ data }: { data: { daysLeft: number } }) => <p>{`Feed lasts ${data.daysLeft} days`}</p>,
}));
vi.mock("./_components/inventory-board", () => ({
  InventoryBoard: ({ items }: { items: { name: string }[] }) => <p>{`Stock: ${items.map((i) => i.name)}`}</p>,
}));

const page = (query: Record<string, string> = {}) => (
  <InventoryPage searchParams={Promise.resolve(query)} params={Promise.resolve({})} />
);

beforeEach(() => {
  analytics.mockResolvedValue({ daysLeft: 9 });
});

describe("Inventory, part by part (17.5)", () => {
  it("draws the checks, used-not-bought and the analytics, each in its own place", async () => {
    analytics.mockImplementation(() => slowly({ daysLeft: 9 }, 30));
    const { html } = await streamPage(page());
    for (const part of ["Counts to check", "Used and never bought", "Feed lasts 9 days"]) expect(html).toContain(part);
    // Each in its own boundary, so one slow or failing never holds the others.
    expect(html.match(/<!--\$/g)!.length).toBeGreaterThanOrEqual(4);
  });

  it("shows the stock table on its own tab, never waiting for the analytics", async () => {
    const { html } = await streamPage(page({ view: "stock" }));
    expect(html).toContain("Stock: Grower mash");
    expect(analytics).not.toHaveBeenCalled();
  });

  it("keeps the rest when the analytics fail", async () => {
    analytics.mockImplementation(async () => {
      throw new Error("away");
    });
    const { html, errors } = await streamPage(page());
    expect(html).toContain("Used and never bought");
    expect(html).not.toContain("Feed lasts");
    expect(errors).toHaveLength(1);
  });
});
