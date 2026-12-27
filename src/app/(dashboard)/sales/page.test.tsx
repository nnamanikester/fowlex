import { beforeEach, describe, expect, it, vi } from "vitest";

import SalesPage from "./page";
import { slowly, streamPage } from "@/test/stream";

const user = { role: "owner", businessId: "b1", farmId: "f1", allFarms: false };
vi.mock("@/lib/auth/current-user", () => ({ requireUser: async () => user }));
vi.mock("@/lib/page-data", () => ({ requestToday: async () => "2026-12-21" }));
vi.mock("@/components/help/help-link", () => ({ HelpLink: () => null }));
const sales = vi.hoisted(() => ({
  pageOrders: vi.fn(async () => ({ rows: [], total: 3, page: 1, size: 50 })),
  orderSums: vi.fn(async () => ({})),
  ordersForInsights: vi.fn(),
  getOrder: vi.fn(),
}));
vi.mock("@/lib/sales/service", () => sales);
vi.mock("@/lib/sales/analytics", () => ({ paymentMix: async () => ({}), comingSales: async () => [] }));
vi.mock("@/lib/customers/service", () => ({ listCustomers: async () => [] }));
vi.mock("@/lib/batches/service", () => ({ listBatches: async () => [] }));
vi.mock("@/lib/batches/costs", () => ({ breakEvens: async () => ({}) }));
vi.mock("@/lib/shop/service", () => ({ sellable: async () => [], shopSettings: async () => ({ prices: [] }) }));
vi.mock("@/lib/inventory/movements", () => ({ eggTraysInStock: async () => 0, chicksInStock: async () => 0 }));
vi.mock("@/lib/layers/price", () => ({ eggTrayPrice: async () => null }));
vi.mock("@/lib/paystack/client", () => ({ paystackMode: () => "test" }));
// Each part's drawing is tested on its own; here, only what shows when.
vi.mock("./_components/sales-board", () => ({
  SalesBoard: ({ orders, top, analytics, bottom }: Record<string, React.ReactNode> & { orders: { total: number } }) => (
    <main>
      {top}
      <p>{`${orders.total} orders`}</p>
      {analytics}
      {bottom}
    </main>
  ),
  SalesAnalytics: () => <p>Sales insights</p>,
}));
vi.mock("./_components/sell-now", () => ({ SellNow: () => <p>Sell now</p> }));
vi.mock("./_components/shop-panel", () => ({ ShopPanel: () => <p>The order page</p> }));

const page = (query: Record<string, string> = {}) => (
  <SalesPage searchParams={Promise.resolve(query)} params={Promise.resolve({})} />
);

beforeEach(() => {
  sales.ordersForInsights.mockImplementation(async () => []);
});

describe("Sales, part by part (17.6)", () => {
  it("shows Sell now and the orders while slow insights keep their skeleton", async () => {
    sales.ordersForInsights.mockImplementation(() => slowly([], 80));
    const { when } = await streamPage(page({ view: "analytics" }));
    const slow = when("Sales insights");
    expect(slow).toBeGreaterThan(0);
    for (const part of ["Sell now", "3 orders", "The order page"]) expect(when(part), part).toBeLessThan(slow);
  });

  it("never asks for the insights on the order list", async () => {
    const { html } = await streamPage(page({ view: "list" }));
    expect(html).toContain("3 orders");
    expect(sales.ordersForInsights).not.toHaveBeenCalled();
  });
});
