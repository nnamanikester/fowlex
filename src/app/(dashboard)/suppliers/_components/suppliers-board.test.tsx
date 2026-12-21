// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { SuppliersBoard } from "./suppliers-board";
import { periodRange } from "@/lib/analytics/period";
import type { SupplierAnalytics, SupplierListPage, SupplierRow } from "@/lib/suppliers/analytics";

const nav = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), search: "view=list&supply=feed" }));
vi.mock("next/navigation", () => ({
  useRouter: () => nav,
  usePathname: () => "/suppliers",
  useSearchParams: () => new URLSearchParams(nav.search),
}));
// Charts need a real browser's layout: the bar list's names are enough here.
vi.mock("@/components/charts", () => ({
  StackChart: () => null,
  BarList: ({ items }: { items: { label: string }[] }) => (
    <ul aria-label="Biggest">
      {items.map((i) => (
        <li key={i.label}>{i.label}</li>
      ))}
    </ul>
  ),
}));

afterEach(() => {
  cleanup();
  nav.push.mockReset();
  nav.replace.mockReset();
});

const TODAY = "2026-11-28";
const period = periodRange("month", TODAY);
const row = (id: string, name: string, extra: Partial<SupplierRow> = {}): SupplierRow => ({
  id,
  version: 0,
  name,
  supplies: ["feed"],
  contactName: "",
  phone: "",
  email: "",
  address: "",
  notes: "",
  archived: false,
  bank: null,
  spentKobo: 0,
  purchases: 0,
  paidKobo: 0,
  owedKobo: 0,
  sendingKobo: 0,
  oldestDays: null,
  lastPurchase: null,
  ...extra,
});
const LIST: SupplierListPage = {
  rows: [row("s1", "Top Feeds", { owedKobo: 19_800_000, oldestDays: 27, spentKobo: 29_700_000, purchases: 2 })],
  total: 120,
  page: 1,
  size: 50,
  sums: { spentKobo: 116_200_000, purchases: 4, owedKobo: 21_300_000 },
};
const ANALYTICS: SupplierAnalytics = {
  onList: 3,
  used: 2,
  spentKobo: 116_200_000,
  previousSpentKobo: 18_000_000,
  purchases: 4,
  previousPurchases: 1,
  owedKobo: 21_300_000,
  sendingKobo: 85_000_000,
  paidKobo: 9_900_000,
  previousPaidKobo: 0,
  months: [{ month: "2026-11" } as never],
  series: [],
  biggest: [
    { id: "s2", name: "Amo Hatchery", spentKobo: 85_000_000 },
    { id: "s1", name: "Top Feeds", spentKobo: 29_700_000 },
  ],
  owing: [
    { id: "s1", name: "Top Feeds", owedKobo: 19_800_000, sendingKobo: 0, oldestDays: 27, payable: false },
    { id: "s2", name: "Amo Hatchery", owedKobo: 0, sendingKobo: 85_000_000, oldestDays: null, payable: true },
  ],
  prices: [],
  payouts: [],
};

const show = (props: Partial<React.ComponentProps<typeof SuppliersBoard>> = {}) =>
  render(
    <SuppliersBoard
      analytics={null}
      list={LIST}
      count={3}
      filters={{ q: "", supply: "feed", status: "active" }}
      period={period}
      view="list"
      query={{ view: "list", supply: "feed" }}
      canWrite={false}
      money
      {...props}
    />,
  );

describe("the supplier list", () => {
  it("shows the server's page with the whole list's totals, and moves page in the address", () => {
    show();
    const table = screen.getByRole("table", { name: "Suppliers" });
    expect(within(table).getByText("Top Feeds")).toBeTruthy();
    // The totals row is every supplier the filters keep, not this page's one.
    expect(within(table).getByText("₦1,162,000.00")).toBeTruthy();
    expect(within(table).getByText("₦213,000.00")).toBeTruthy();
    expect(screen.getByRole("navigation", { name: "Pages" }).textContent).toContain("1–50 of 120");
    fireEvent.click(screen.getByRole("button", { name: /Next/ }));
    expect(nav.replace).toHaveBeenCalledWith("/suppliers?view=list&supply=feed&page=2", { scroll: false });
  });

  it("sorts the whole list by name in the address, and exports every supplier the filters keep", () => {
    nav.search = "view=list&supply=feed&page=2";
    show();
    const table = screen.getByRole("table", { name: "Suppliers" });
    // Worked-out columns don't sort: no button on their headers.
    expect(within(table).queryByRole("button", { name: /^Owed/ })).toBeNull();
    expect(within(table).queryByRole("button", { name: /^Spent/ })).toBeNull();
    fireEvent.click(within(table).getByRole("button", { name: /^Supplier/ }));
    expect(nav.replace).toHaveBeenLastCalledWith("/suppliers?view=list&supply=feed&sort=name&dir=asc", {
      scroll: false,
    });
    const clicked: string[] = [];
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
      clicked.push(this.getAttribute("href")!);
    });
    fireEvent.click(screen.getAllByRole("button", { name: /Export CSV/ })[0]);
    expect(clicked).toEqual(["/api/suppliers/csv?view=list&supply=feed"]);
    click.mockRestore();
    nav.search = "view=list&supply=feed";
  });

  it("puts filters and the search in the address, back on the first page", async () => {
    nav.search = "view=list&supply=feed&page=3";
    show();
    fireEvent.click(screen.getByRole("button", { name: "Supplies: Feed" }));
    fireEvent.click(screen.getByRole("menuitem", { name: /Day-old chicks/ }));
    expect(nav.replace).toHaveBeenLastCalledWith("/suppliers?view=list&supply=chicks", { scroll: false });

    fireEvent.click(screen.getByRole("button", { name: "Status: Active" }));
    fireEvent.click(screen.getByRole("menuitem", { name: /^All/ }));
    expect(nav.replace).toHaveBeenLastCalledWith("/suppliers?view=list&supply=feed&status=all", { scroll: false });

    fireEvent.click(screen.getByRole("button", { name: "Show: Everyone" }));
    fireEvent.click(screen.getByRole("menuitem", { name: /Owed money/ }));
    expect(nav.replace).toHaveBeenLastCalledWith("/suppliers?view=list&supply=feed&show=owed", { scroll: false });

    fireEvent.change(screen.getByRole("searchbox", { name: "Search suppliers" }), { target: { value: "amo " } });
    await waitFor(() =>
      expect(nav.replace).toHaveBeenLastCalledWith("/suppliers?view=list&supply=feed&q=amo", { scroll: false }),
    );
    nav.search = "view=list&supply=feed";
  });

  it("sets status back to active by leaving it out", () => {
    nav.search = "view=list&status=archived";
    show({ filters: { status: "archived" } });
    fireEvent.click(screen.getByRole("button", { name: "Status: Archived" }));
    fireEvent.click(screen.getByRole("menuitem", { name: /^Active/ }));
    expect(nav.replace).toHaveBeenLastCalledWith("/suppliers?view=list", { scroll: false });
    nav.search = "view=list&supply=feed";
  });

  it("says when the filters keep nobody, and hides money from those who can't see it", () => {
    show({ list: { ...LIST, rows: [], total: 0 }, money: false });
    expect(screen.queryByRole("button", { name: /^Show/ })).toBeNull();
    expect(screen.queryByText("Spent")).toBeNull();
    expect(screen.queryByRole("button", { name: /Next/ })).toBeNull();
  });

  it("asks for the first supplier when there are none", () => {
    show({ list: { ...LIST, rows: [], total: 0 }, count: 0, canWrite: true });
    expect(screen.getByText("No suppliers yet")).toBeTruthy();
  });
});

describe("the supplier analysis", () => {
  it("shows who's used, the biggest and who's owed longest, from the server's summary", () => {
    show({ analytics: ANALYTICS, list: null, view: "analytics" });
    expect(screen.getByText("Of 3 on the list")).toBeTruthy();
    expect(within(screen.getByRole("list", { name: "Biggest" })).getAllByRole("listitem")).toHaveLength(2);
    expect(screen.getByText("Oldest bill 27 days ago")).toBeTruthy();
    expect(screen.getByText("No bank")).toBeTruthy();
    expect(screen.getByText(/Paid, money on its way/)).toBeTruthy();
  });
});
