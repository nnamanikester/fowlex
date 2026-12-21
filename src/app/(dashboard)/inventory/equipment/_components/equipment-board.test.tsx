// @vitest-environment jsdom
import * as React from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { EquipmentBoard } from "./equipment-board";
import type { AssetPage, AssetView } from "@/lib/assets/service";
import { WorkspaceProvider } from "@/lib/workspace";

const replace = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), replace }),
  usePathname: () => "/inventory/equipment",
  useSearchParams: () => new URLSearchParams("farm=f2"),
}));

afterEach(() => {
  cleanup();
  replace.mockReset();
});

const wrapper = ({ children }: { children: React.ReactNode }) => (
  <WorkspaceProvider me={{ id: "u1", name: "Ada", email: "ada@farm.ng", role: "owner" }} batches={[]}>
    {children}
  </WorkspaceProvider>
);

const piece = (n: number): AssetView => ({
  id: `a${n}`,
  version: 0,
  name: `Generator ${n}`,
  kind: "generator",
  costKobo: 60_000_000,
  salvageKobo: 0,
  purchasedOn: "2026-01-10",
  usefulLifeMonths: 24,
  notes: "",
  status: n === 2 ? "sold" : "in-use",
  disposedOn: null,
  proceedsKobo: 0,
  expenseId: null,
  bookValueKobo: 32_500_000,
  monthlyKobo: 2_500_000,
});
const SPENDING = {
  categories: [],
  suppliers: [],
  items: [],
  batches: [],
  today: "2026-12-21",
  canWrite: false,
  canPay: false,
};

describe("the equipment list", () => {
  it("shows every piece's totals, the server's page, and moves page in the address", () => {
    const assets: AssetPage = {
      rows: [piece(1), piece(2)],
      total: 75,
      page: 1,
      size: 50,
      totals: { worthKobo: 1_234_500, inUse: 70, monthlyKobo: 98_700 },
    };
    render(<EquipmentBoard assets={assets} today="2026-12-21" canWrite={false} spending={SPENDING} />, { wrapper });
    // The totals are every piece's, not the page's two.
    expect(screen.getByText("₦12,345.00")).toBeTruthy();
    expect(screen.getByText("70 in use")).toBeTruthy();
    expect(screen.getByText("₦987.00")).toBeTruthy();
    expect(screen.getByText("Generator 1")).toBeTruthy();
    expect(screen.getByText("Sold")).toBeTruthy();
    expect(screen.getByText("1–50")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Next/ }));
    expect(replace).toHaveBeenCalledWith("/inventory/equipment?farm=f2&page=2", { scroll: false });
  });

  it("asks for the first piece with none, and has no pager when all fit", () => {
    const none: AssetPage = {
      rows: [],
      total: 0,
      page: 1,
      size: 50,
      totals: { worthKobo: 0, inUse: 0, monthlyKobo: 0 },
    };
    render(<EquipmentBoard assets={none} today="2026-12-21" canWrite={false} spending={SPENDING} />, { wrapper });
    expect(screen.getByText("No equipment yet")).toBeTruthy();
    expect(screen.queryByText("Worth now")).toBeNull();
    cleanup();
    render(
      <EquipmentBoard
        assets={{ ...none, rows: [piece(1)], total: 1, totals: { worthKobo: 1, inUse: 1, monthlyKobo: 1 } }}
        today="2026-12-21"
        canWrite={false}
        spending={SPENDING}
      />,
      { wrapper },
    );
    expect(screen.getByText("Worth now")).toBeTruthy();
    expect(screen.queryByRole("navigation", { name: "Pages" })).toBeNull();
  });
});
