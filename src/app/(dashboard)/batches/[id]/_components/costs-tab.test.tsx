// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { CostsTab } from "./costs-tab";
import type { BatchCosts } from "@/lib/batches/costs";
import type { BatchView } from "@/lib/batches/service";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }) }));
afterEach(cleanup);

const batch = {
  id: "b".repeat(24),
  code: "B-2026-01",
  type: "broiler",
  phase: "active",
  placed: 1000,
  liveBirds: 1000,
  totals: { lastWeight: null },
  chickExpense: null,
  chickCostKobo: 0,
} as unknown as BatchView;
const costs = (stock: BatchCosts["stock"]): BatchCosts => ({
  expenses: [],
  stock,
  expensesKobo: 0,
  stockKobo: stock.reduce((n, s) => n + s.costKobo, 0),
  totalKobo: stock.reduce((n, s) => n + s.costKobo, 0),
  sharedKobo: 0,
  byKind: { chicks: 0, feed: stock.reduce((n, s) => n + s.costKobo, 0), medication: 0, labour: 0, other: 0 },
  soldKobo: 0,
});

describe("a batch's stock used", () => {
  it("says what was shared from counts, and what was logged", () => {
    render(
      <CostsTab
        batch={batch}
        costs={costs([
          {
            itemId: "f",
            name: "Finisher feed",
            unit: "bag",
            quantity: 8.51,
            sharedQuantity: 8.51,
            costKobo: 17_020_000,
          },
          { itemId: "s", name: "Wood shavings", unit: "bag", quantity: 3, sharedQuantity: 1, costKobo: 300_000 },
          { itemId: "d", name: "Virkon S", unit: "litre", quantity: 2, sharedQuantity: 0, costKobo: 200_000 },
        ])}
        categories={[]}
        canSpend={false}
      />,
    );
    expect(screen.getByText("8.51 bags, shared from counts")).toBeTruthy();
    expect(screen.getByText("3 bags, 1 bag of it shared from counts")).toBeTruthy();
    expect(screen.getByText("2 litres")).toBeTruthy();
  });

  it("says where stock used comes from when there's none yet", () => {
    render(<CostsTab batch={batch} costs={costs([])} categories={[]} canSpend={false} />);
    expect(screen.getByText(/shared from the store counts/)).toBeTruthy();
  });
});
