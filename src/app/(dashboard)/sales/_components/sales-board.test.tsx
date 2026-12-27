// @vitest-environment jsdom
import * as React from "react";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { OrderTable, SalesAnalytics, SalesBoard } from "./sales-board";
import { periodRange } from "@/lib/analytics/period";
import { salesInsights } from "@/lib/sales/insights";
import type { OrderView } from "@/lib/sales/service";
import { WorkspaceProvider } from "@/lib/workspace";

const replace = vi.fn();
const query = vi.hoisted(() => ({ params: "" }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace, refresh: vi.fn(), push: vi.fn() }),
  usePathname: () => "/sales",
  useSearchParams: () => new URLSearchParams(query.params),
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
  this.open = true;
};
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
  this.open = false;
};

const FARMS = [
  { id: "f1", name: "North site", state: "Ogun" },
  { id: "f2", name: "South site", state: "Oyo" },
];
const TODAY = "2026-12-02";

const inWorkspace = (ui: React.ReactNode, farms = FARMS) =>
  render(
    <WorkspaceProvider
      me={{ id: "u1", name: "Ada", email: "ada@farm.ng", role: "owner" }}
      farms={farms}
      farmId="f1"
      allFarms
      canSeeAll
      batches={[]}
    >
      {ui}
    </WorkspaceProvider>,
  );

beforeEach(() => {
  query.params = "";
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response("{}", { status: 200 })),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

/** The rows the table shows (its body), as text. */
const rows = () => [...screen.getByRole("table").querySelectorAll("tbody tr")].map((r) => r.textContent ?? "");

const order = (number: string, customerName: string, farmIds: string[], over: Partial<OrderView> = {}) =>
  ({
    id: number,
    number,
    customerId: "c1",
    customerName,
    farmIds,
    status: "delivered",
    deliveryDate: "2026-12-01",
    deliveredOn: "2026-12-01",
    lines: [],
    eggLines: [],
    chickLines: [],
    batchCodes: {},
    deliveryKobo: 0,
    totalKobo: 100_000,
    contract: null,
    source: "farm",
    notes: "",
    locked: false,
    invoiceId: null,
    contact: null,
    version: 0,
    ...over,
  }) as unknown as OrderView;

/** Every order the filters match, more than the page shows (the server's aggregate). */
const SUMS = { birds: 4_321, totalKobo: 987_654_321 };
const ORDERS = [order("SO-1", "Mama Chi", ["f1", "f2"]), order("SO-2", "Bisi", ["f2"]), order("SO-3", "Eggs only", [])];
const table = (filters = {}, farms = FARMS) =>
  inWorkspace(
    <OrderTable
      orders={ORDERS}
      sums={SUMS}
      walkIn={new Set()}
      onOpen={vi.fn()}
      empty={<p>No orders yet</p>}
      filters={filters}
    />,
    farms,
  );

describe("the Sales list, a page at a time", () => {
  it("shows the server's page in its order, and says whose birds each sells", () => {
    table();
    expect(within(screen.getByRole("table")).getByRole("columnheader", { name: /Farm/ })).toBeTruthy();
    const all = rows();
    expect(all.map((r) => r.slice(0, 8))).toEqual(["Mama Chi", "BisiSO-2", "Eggs onl"]);
    expect(all[0]).toContain("North site, South site");
    expect(all[2]).toContain("–");
  });

  it("keeps its filters in the address, each from page 1", async () => {
    query.params = "view=list&page=3";
    table();
    fireEvent.click(screen.getByRole("button", { name: "Farm: All farms" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: /North site/ }));
    expect(replace).toHaveBeenLastCalledWith("/sales?view=list&farm=f1", { scroll: false });
    fireEvent.click(screen.getByRole("button", { name: "Status: Any" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: /Delivered/ }));
    expect(replace).toHaveBeenLastCalledWith("/sales?view=list&status=delivered", { scroll: false });
    fireEvent.click(screen.getByRole("button", { name: "Came in: Any" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: /Order page/ }));
    expect(replace).toHaveBeenLastCalledWith("/sales?view=list&channel=online", { scroll: false });
  });

  it("shows the filters the address has on, and says when nothing matches them", () => {
    query.params = "status=cancelled&farm=f2";
    inWorkspace(
      <OrderTable
        orders={[]}
        sums={{ birds: 0, totalKobo: 0 }}
        walkIn={new Set()}
        onOpen={vi.fn()}
        empty={<p>No orders yet</p>}
        filters={{ status: "cancelled", farm: "f2" }}
      />,
    );
    expect(screen.getByRole("button", { name: "Status: Cancelled" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Farm: South site" })).toBeTruthy();
    expect(screen.getAllByText("Nothing matches these filters.").length).toBeGreaterThan(0);
    expect(screen.queryByText("No orders yet")).toBeNull();
  });

  it("sorts every order on the server by the columns the database can order, keeping the filters", () => {
    query.params = "view=list&status=delivered&page=3";
    table();
    const header = (name: RegExp) => within(screen.getByRole("table")).getByRole("columnheader", { name });
    // Worked-out columns (the customer, birds, how it came in, the farm) don't sort.
    for (const name of [/^Order/, /^Birds/, /^Came in/, /^Farm/])
      expect(within(header(name)).queryByRole("button")).toBeNull();
    fireEvent.click(within(header(/^Total/)).getByRole("button"));
    expect(replace).toHaveBeenLastCalledWith("/sales?view=list&status=delivered&sort=total&dir=asc", {
      scroll: false,
    });
    fireEvent.click(within(header(/^Delivery/)).getByRole("button"));
    expect(replace).toHaveBeenLastCalledWith("/sales?view=list&status=delivered&sort=date&dir=asc", {
      scroll: false,
    });
    for (const name of [/^Number/, /^Status/])
      if (screen.queryByRole("columnheader", { name })) expect(within(header(name)).getByRole("button")).toBeTruthy();
  });

  it("shows the order the address asks for, turns it around, and exports every order that matches", () => {
    query.params = "status=delivered&q=grill&sort=total&dir=asc&page=2";
    const clicked: string[] = [];
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
      clicked.push(this.getAttribute("href")!);
    });
    table({ status: "delivered", q: "grill" });
    const total = within(screen.getByRole("table")).getByRole("columnheader", { name: /^Total/ });
    expect(total.getAttribute("aria-sort")).toBe("ascending");
    fireEvent.click(within(total).getByRole("button"));
    expect(replace).toHaveBeenLastCalledWith("/sales?status=delivered&q=grill&sort=total&dir=desc", {
      scroll: false,
    });
    fireEvent.click(screen.getAllByRole("button", { name: /Export CSV/ })[0]);
    expect(clicked).toEqual(["/api/sales/csv?status=delivered&q=grill&sort=total&dir=asc"]);
    click.mockRestore();
  });

  it("totals every order the filters match, not just the page shown", () => {
    table();
    const footer = screen.getAllByRole("row").at(-1)!;
    expect(footer.textContent).toContain("Total");
    expect(footer.textContent).toContain("4,321");
    expect(footer.textContent).toContain("₦9,876,543.21");
  });

  it("has no farm column or filter with one farm", () => {
    table({}, FARMS.slice(0, 1));
    expect(within(screen.getByRole("table")).queryByRole("columnheader", { name: /Farm/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /^Farm:/ })).toBeNull();
  });
});

const board = (over: Partial<React.ComponentProps<typeof SalesBoard>> = {}) => {
  const period = periodRange("6m", TODAY);
  return inWorkspace(
    <SalesBoard
      orders={{ rows: ORDERS, total: 120, page: 2, size: 50 }}
      sums={SUMS}
      anyOrders
      filters={{}}
      walkInIds={[]}
      period={period}
      view="list"
      query={{ view: "list" }}
      customers={[{ id: "c1", name: "Mama Chi" }]}
      batches={[{ id: "b1", code: "B-1", liveBirds: 500 }]}
      today={TODAY}
      canWrite
      {...over}
    />,
  );
};

describe("the Sales page's list", () => {
  it("pages from the server, keeping the address's filters", () => {
    query.params = "view=list&status=delivered&page=2";
    board();
    const pages = screen.getByRole("navigation", { name: "Pages" });
    expect(pages.textContent).toContain("51–100");
    expect(pages.textContent).toContain("120");
    fireEvent.click(within(pages).getByRole("button", { name: /Next/ }));
    expect(replace).toHaveBeenLastCalledWith("/sales?view=list&status=delivered&page=3", { scroll: false });
    fireEvent.click(within(pages).getByRole("button", { name: /Previous/ }));
    expect(replace).toHaveBeenLastCalledWith("/sales?view=list&status=delivered", { scroll: false });
  });

  it("opens the order the address names, fetched on its own", () => {
    board({ opened: order("SO-77", "Far away", [], { status: "pending" }) });
    expect(within(screen.getByRole("dialog")).getAllByText(/SO-77/).length).toBeGreaterThan(0);
  });

  it("says there are no orders yet, or none in the period", () => {
    board({ orders: { rows: [], total: 0, page: 1, size: 50 }, anyOrders: false });
    expect(screen.getByText("No orders yet")).toBeTruthy();
    cleanup();
    board({ orders: { rows: [], total: 0, page: 1, size: 50 } });
    expect(screen.getByText("No orders in this period")).toBeTruthy();
    expect(screen.queryByRole("navigation", { name: "Pages" })).toBeNull();
  });
});

describe("the Sales page's lists", () => {
  it("gives every item a key of its own: no React key warning in either view or an open order", () => {
    const err = vi.spyOn(console, "error");
    const period = periodRange("12m", TODAY);
    const lines = [
      { batchId: "b1", birds: 10, pricing: "perBird", priceKobo: 700_000, weightGrams: 0 },
      { batchId: "b1", birds: 5, pricing: "perKg", priceKobo: 300_000, weightGrams: 9_000 },
    ];
    const sold = order("SO-9", "Mama Chi", ["f1"], {
      lines,
      eggLines: [{ trays: 2, priceKobo: 300_000 }],
      chickLines: [{ chicks: 3, priceKobo: 50_000 }],
      batchCodes: { b1: "B-1" },
      totalKobo: 9_000_000,
    } as never);
    board({
      view: "analytics",
      query: {},
      period,
      analytics: (
        <SalesAnalytics
          insights={salesInsights([sold] as never, [], period)}
          methods={{ cash: 0, transfer: 0, pos: 0, paystack: 0 } as never}
          coming={[
            { batchId: "b1", code: "B-1", saleOn: "2026-12-10", daysLeft: 8, birds: 10, salesKobo: 100 },
            { batchId: "b2", code: "B-2", saleOn: "2026-12-12", daysLeft: 10, birds: 10, salesKobo: null },
          ]}
        />
      ),
      opened: sold,
    });
    cleanup();
    board({ orders: { rows: [...ORDERS, sold], total: 4, page: 1, size: 50 } });
    const keyWarnings = err.mock.calls.filter((c) => /unique "key"|same key/.test(c.map(String).join(" ")));
    expect(keyWarnings).toEqual([]);
  });
});
