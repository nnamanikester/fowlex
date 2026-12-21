// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { CustomersBoard } from "./customers-board";
import { periodRange } from "@/lib/analytics/period";
import type { CustomerAnalytics, CustomerRow } from "@/lib/customers/analytics";

const replace = vi.fn();
const push = vi.fn();
const query = { params: "view=list" };
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace, push, refresh: vi.fn() }),
  usePathname: () => "/customers",
  useSearchParams: () => new URLSearchParams(query.params),
}));

beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
});
beforeEach(() => {
  query.params = "view=list";
  window.localStorage.clear();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const TODAY = "2026-11-28";
const period = periodRange("month", TODAY);
const totals = {
  boughtKobo: 0,
  buying: 0,
  newCustomers: 0,
  orders: 0,
  averageOrderKobo: null,
  daysToPay: null,
  owesKobo: 0,
  overdueKobo: 0,
};
const data: CustomerAnalytics = {
  customers: 120,
  top: [],
  owing: [],
  byType: { restaurant: 0, lounge: 0, hotel: 0, retailer: 0, individual: 0, other: 0 },
  totals,
  previous: totals,
  months: [],
};
const row = (i: number): CustomerRow => ({
  id: String(i).padStart(24, "c"),
  version: 0,
  name: `Customer ${i}`,
  type: "restaurant",
  contactName: "",
  phone: "",
  email: "",
  address: "",
  creditLimitKobo: null,
  termsDays: 7,
  notes: "",
  status: "active",
  hasLogin: false,
  invited: false,
  walkIn: false,
  boughtKobo: i * 100,
  orders: 1,
  birds: 0,
  averageOrderKobo: null,
  daysToPay: null,
  owesKobo: 0,
  overdueKobo: 0,
  oldest: null,
  lastOrder: null,
  isNew: false,
});

/** Every customer the filters match, more than the page shows (the server's aggregate). */
const SUMS = { boughtKobo: 123_456_789, orders: 2_345, owesKobo: 45_600_000 };

const board = (page = 2) =>
  render(
    <CustomersBoard
      data={data}
      list={{
        rows: Array.from({ length: 50 }, (_, i) => row((page - 1) * 50 + i + 1)),
        total: 120,
        page,
        size: 50,
        sums: SUMS,
      }}
      period={period}
      view="list"
      query={{ view: "list" }}
      defaultTermsDays={7}
      canWrite={false}
      seesMoney
    />,
  );

describe("the customer list, a page at a time", () => {
  it("shows the server's page and moves between pages in the address", () => {
    query.params = "view=list&type=hotel&page=2";
    board();
    expect(screen.getAllByText("Customer 51").length).toBeGreaterThan(0);
    expect(screen.queryByText("Customer 1")).toBeNull();
    expect(screen.getByText("51–100")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Next/ }));
    expect(replace).toHaveBeenLastCalledWith("/customers?view=list&type=hotel&page=3", { scroll: false });
    fireEvent.click(screen.getByRole("button", { name: /Previous/ }));
    expect(replace).toHaveBeenLastCalledWith("/customers?view=list&type=hotel", { scroll: false });
  });

  it("totals every customer the filters match, not just the page shown", () => {
    board();
    const footer = screen.getAllByRole("row").at(-1)!;
    expect(footer.textContent).toContain("₦1,234,567.89");
    expect(footer.textContent).toContain("2,345");
    expect(footer.textContent).toContain("₦456,000.00");
  });

  it("keeps its filters in the address, active customers unless asked, from page 1", () => {
    query.params = "view=list&page=2";
    board();
    fireEvent.click(screen.getByRole("button", { name: "Status: Active" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "All" }));
    expect(replace).toHaveBeenLastCalledWith("/customers?view=list&status=all", { scroll: false });
    fireEvent.click(screen.getByRole("button", { name: "Show: Everyone" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Owes money" }));
    expect(replace).toHaveBeenLastCalledWith("/customers?view=list&show=owes", { scroll: false });
  });

  it("reads its filters from the address", () => {
    query.params = "view=list&status=archived&show=overdue&type=lounge";
    board(1);
    expect(screen.getByRole("button", { name: "Status: Archived" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Show: Past due" })).toBeTruthy();
    expect(screen.getByRole("button", { name: /^Kind: Lounge/ })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Status: Archived" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Active" }));
    expect(replace).toHaveBeenLastCalledWith("/customers?view=list&show=overdue&type=lounge", { scroll: false });
  });

  it("searches on the server, and opens a customer's page", () => {
    vi.useFakeTimers();
    board(1);
    fireEvent.change(screen.getByRole("searchbox", { name: "Search customers" }), { target: { value: "grill" } });
    act(() => vi.advanceTimersByTime(300));
    expect(replace).toHaveBeenLastCalledWith("/customers?view=list&q=grill", { scroll: false });
    const table = screen.getByRole("table");
    fireEvent.click(within(table).getByRole("row", { name: "Open Customer 3" }));
    expect(push).toHaveBeenCalledWith(`/customers/${row(3).id}`);
  });

  it("sorts the whole list on the server by what's kept, not by worked-out figures", () => {
    query.params = "view=list&type=hotel&page=2";
    board();
    const table = screen.getByRole("table");
    // The server's order stays: Customer 51 first, though it bought least.
    expect(within(table).getAllByRole("row")[1].textContent).toContain("Customer 51");
    for (const figure of ["Bought", "Orders", "Owes", "Last order"])
      expect(within(table).queryByRole("button", { name: new RegExp(`^${figure}`) })).toBeNull();
    fireEvent.click(within(table).getByRole("button", { name: /^Terms/ }));
    expect(replace).toHaveBeenLastCalledWith("/customers?view=list&type=hotel&sort=terms&dir=asc", { scroll: false });
    fireEvent.click(within(table).getByRole("button", { name: /^Customer/ }));
    expect(replace).toHaveBeenLastCalledWith("/customers?view=list&type=hotel&sort=name&dir=asc", { scroll: false });
  });

  it("shows the order it was opened with, and turns it around", () => {
    query.params = "view=list&sort=name&dir=asc";
    board(1);
    const table = screen.getByRole("table");
    expect(
      within(table)
        .getByRole("columnheader", { name: /Customer/ })
        .getAttribute("aria-sort"),
    ).toBe("ascending");
    fireEvent.click(within(table).getByRole("button", { name: /^Customer/ }));
    expect(replace).toHaveBeenLastCalledWith("/customers?view=list&sort=name&dir=desc", { scroll: false });
  });

  it("exports every customer the filters, search and order match, from the server", () => {
    query.params = "view=list&type=hotel&q=grill&sort=terms&dir=desc&page=2";
    const clicked: string[] = [];
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
      clicked.push(this.getAttribute("href")!);
    });
    board();
    fireEvent.click(screen.getAllByRole("button", { name: /Export CSV/ })[0]);
    expect(clicked).toEqual(["/api/customers/csv?view=list&type=hotel&q=grill&sort=terms&dir=desc"]);
    click.mockRestore();
  });
});
