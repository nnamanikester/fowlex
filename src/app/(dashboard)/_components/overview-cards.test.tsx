// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { LowStockCard } from "./low-stock-card";
import { OverviewBoardSkeleton } from "./overview-board-skeleton";
import { PickupCard } from "./pickup-card";
import type { BatchView } from "@/lib/batches/service";
import type { ItemView } from "@/lib/inventory/items";

afterEach(cleanup);

// Each Overview card draws alone from its own part's data (17.2).
describe("the Overview's cards, alone", () => {
  it("lists what's running low, each a tap from buying more, and nothing when nothing is", () => {
    const items = [
      { id: "i1", name: "Grower mash", unit: "bag", onHand: 3, reorderLevel: 10, low: true },
      { id: "i2", name: "Charcoal", unit: "bag", onHand: 0, reorderLevel: 2, low: true },
    ] as ItemView[];
    render(<LowStockCard items={items} />);
    expect(screen.getByRole("link", { name: /Grower mash/ }).getAttribute("href")).toBe("/inventory/i1?buy=1");
    expect(screen.getByRole("link", { name: /Charcoal/ }).textContent).toContain("Out");
    cleanup();
    const { container } = render(<LowStockCard items={[]} />);
    expect(container.innerHTML).toBe("");
  });

  it("lists chicks to pick up, today's and late ones marked", () => {
    const batches = [
      { id: "b1", code: "B-2026-05", houseName: "House 2", placedOn: "2026-12-21", placed: 0, bookedChicks: 1_000 },
      { id: "b2", code: "B-2026-06", houseName: "House 3", placedOn: "2026-12-28", placed: 0, bookedChicks: 500 },
    ] as unknown as BatchView[];
    render(<PickupCard batches={batches} today="2026-12-21" />);
    const first = screen.getByRole("link", { name: /1,000 chicks/ });
    expect(first.getAttribute("href")).toBe("/batches?pickup=b1");
    expect(first.textContent).toContain("Today");
    expect(screen.getByRole("link", { name: /500 chicks/ }).textContent).toContain("B-2026-06 → House 3");
  });

  it("holds the money board's place while it loads", () => {
    render(<OverviewBoardSkeleton />);
    expect(screen.getByRole("status", { name: "Loading the money board" })).toBeTruthy();
  });
});
