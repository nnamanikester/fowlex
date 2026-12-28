// @vitest-environment jsdom
import * as React from "react";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { EquipmentBoard } from "./equipment-board";
import type { AssetPage, AssetView } from "@/lib/assets/service";
import { WorkspaceProvider } from "@/lib/workspace";

const replace = vi.fn();
const refresh = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh, replace }),
  usePathname: () => "/inventory/equipment",
  useSearchParams: () => new URLSearchParams("farm=f2"),
}));

afterEach(() => {
  cleanup();
  replace.mockReset();
  vi.unstubAllGlobals();
});
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
  this.open = true;
};
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
  this.open = false;
};
Element.prototype.scrollIntoView ??= () => undefined;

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

describe("equipment, for those who record spending", () => {
  const one: AssetPage = {
    rows: [piece(1)],
    total: 1,
    page: 1,
    size: 50,
    totals: { worthKobo: 1, inUse: 1, monthlyKobo: 1 },
  };
  const board = () =>
    render(<EquipmentBoard assets={one} today="2026-12-21" canWrite spending={SPENDING} />, { wrapper });

  it("buys equipment, or adds what the farm has, through the same questions", () => {
    board();
    fireEvent.click(screen.getAllByRole("button", { name: /Buy equipment/ })[0]);
    expect(within(screen.getByRole("dialog")).getByRole("heading", { name: "What did you buy?" })).toBeTruthy();
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Close" }));
    fireEvent.click(screen.getByRole("button", { name: /Add what you already have/ }));
    expect(within(screen.getByRole("dialog")).getByText("Add equipment you have")).toBeTruthy();
    expect(within(screen.getByRole("dialog")).getByRole("heading", { name: "What is it?" })).toBeTruthy();
  });

  it("fixes a piece in the full form, and marks it sold one question at a time", async () => {
    const sent: { url: string; body: unknown }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        sent.push({ url, body: JSON.parse(String(init?.body)) });
        return new Response(JSON.stringify({ id: "a1" }), { status: 200 });
      }),
    );
    board();
    fireEvent.click(screen.getByRole("button", { name: /Generator 1/ }));
    expect(screen.getByText("Change Generator 1")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Sold or scrapped" }));
    expect(screen.getByRole("heading", { name: "What happened to Generator 1?" })).toBeTruthy();
    expect(screen.getByText("It's worth ₦325,000 on the books now.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /^Sold/ }));
    fireEvent.click(screen.getByRole("button", { name: /Next/ }));
    expect(screen.getByText("Type what it sold for.")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Sold for"), { target: { value: "150000" } });
    fireEvent.click(screen.getByRole("button", { name: /Next/ }));
    expect(screen.getByRole("heading", { name: "When was it sold?" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Next/ }));
    expect(
      screen.getByText("Sold Generator 1 for ₦150,000 today. It stops costing the farm after December."),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(refresh).toHaveBeenCalled());
    expect(sent[0]).toEqual({
      url: "/api/assets/a1/dispose",
      body: { status: "sold", disposedOn: "2026-12-21", proceedsKobo: 15_000_000, requestId: expect.any(String) },
    });
  });

  it("saves a fix to a piece's name and life", async () => {
    const sent: { url: string; method?: string; body: unknown }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        sent.push({ url, method: init?.method, body: JSON.parse(String(init?.body)) });
        return new Response(JSON.stringify({ id: "a1" }), { status: 200 });
      }),
    );
    board();
    fireEvent.click(screen.getByRole("button", { name: /Generator 1/ }));
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Perkins generator" } });
    fireEvent.change(screen.getByLabelText("Lasts (months)"), { target: { value: "36" } });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(refresh).toHaveBeenCalled());
    expect(sent[0]).toMatchObject({
      url: "/api/assets/a1",
      method: "PATCH",
      body: { name: "Perkins generator", usefulLifeMonths: 36, version: 0 },
    });
  });

  it("scraps a piece without asking a price, and shows a refusal", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(JSON.stringify({ error: { code: "disposed", message: "Generator 1 is already sold." } }), {
            status: 409,
          }),
      ),
    );
    board();
    fireEvent.click(screen.getByRole("button", { name: /Generator 1/ }));
    fireEvent.click(screen.getByRole("button", { name: "Sold or scrapped" }));
    fireEvent.click(screen.getByRole("button", { name: /^Scrapped/ }));
    expect(screen.getByRole("heading", { name: "When did it go?" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Next/ }));
    expect(screen.getByText("Generator 1 scrapped today. It stops costing the farm after December.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("Generator 1 is already sold.")).toBeTruthy();
  });
});
