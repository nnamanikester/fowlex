// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ContractsBoard } from "./contracts-board";
import { TemplatesPanel } from "./templates-panel";

HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
  this.open = true;
};
import { periodRange } from "@/lib/analytics/period";
import type { ContractAnalytics, ContractRow } from "@/lib/contracts/analytics";
import type { Fulfilment } from "@/lib/contracts/fulfilment";
import type { TemplateView } from "@/lib/contracts/service";
import type { Paged } from "@/lib/paging";

const nav = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), search: "view=list" }));
vi.mock("next/navigation", () => ({
  useRouter: () => nav,
  usePathname: () => "/contracts",
  useSearchParams: () => new URLSearchParams(nav.search),
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
// Charts need a real browser's layout: the bar list's names are enough here.
vi.mock("@/components/charts", () => ({
  TrendChart: () => null,
  BarList: ({ items }: { items: { label: string }[] }) => (
    <ul aria-label="Value delivered">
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
  nav.search = "view=list";
});

const TODAY = "2026-11-28";
const period = periodRange("month", TODAY);
const behind = {
  deliveredToDate: 450,
  promisedToDate: 600,
  rate: 75,
  outstandingKobo: 0,
  overdueKobo: 0,
  valueDeliveredKobo: 315_000_000,
  periods: [],
  farm: { state: "keeping", headline: "", reasons: [] },
  customer: { state: "behind", headline: "Ordering under the minimum", reasons: [] },
} as unknown as Fulfilment;
const row = (id: string, customerName: string, extra: Partial<ContractRow> = {}): ContractRow => ({
  id,
  version: 0,
  number: `CON-${id}`,
  customerId: `c-${id}`,
  customerName,
  pricing: "perBird",
  priceKobo: 700_000,
  minBirds: 200,
  minPer: "week",
  deliveryEvery: "weekly",
  termsDays: 14,
  startDate: "2026-11-01",
  endDate: "2027-10-31",
  reviewOn: null,
  notes: "",
  document: null,
  status: "active",
  terminatedOn: null,
  pendingChange: null,
  fulfilment: null,
  atRisk: false,
  endsIn: 337,
  ...extra,
});
const GRILL = row("1", "The Grill", { fulfilment: behind, atRisk: true });
const LIST: Paged<ContractRow> = {
  rows: [GRILL, row("2", "Bukka Hut", { status: "draft" })],
  total: 75,
  page: 1,
  size: 50,
};
const ANALYTICS: ContractAnalytics = {
  active: 1,
  promisedToDate: 600,
  deliveredToDate: 450,
  rate: 75,
  atRisk: [GRILL],
  renewals: [],
  valued: [GRILL],
  months: [{ month: "2026-11", promised: 600, delivered: 450 }],
  delivered: 450,
  previousDelivered: 0,
};

const show = (props: Partial<React.ComponentProps<typeof ContractsBoard>> = {}) =>
  render(
    <ContractsBoard
      analytics={null}
      list={LIST}
      count={3}
      filters={{ q: "" }}
      period={period}
      view="list"
      query={{ view: "list" }}
      customers={[]}
      templates={[]}
      today={TODAY}
      canWrite={false}
      {...props}
    />,
  );

describe("the contract list", () => {
  it("shows the server's page, at risk first, and moves page in the address", () => {
    show();
    const table = screen.getByRole("table", { name: "Contracts" });
    const rows = within(table).getAllByRole("row");
    expect(rows[1].textContent).toContain("The Grill");
    expect(rows[1].textContent).toContain("Ordering under the minimum");
    expect(screen.getByRole("navigation", { name: "Pages" }).textContent).toContain("1–50 of 75");
    fireEvent.click(screen.getByRole("button", { name: /Next/ }));
    expect(nav.replace).toHaveBeenCalledWith("/contracts?view=list&page=2", { scroll: false });
  });

  it("sorts the whole list by a stored column in the address, and exports every contract the filters keep", () => {
    nav.search = "view=list&status=active&sort=price&dir=asc&page=2";
    show();
    const table = screen.getByRole("table", { name: "Contracts" });
    expect(within(table).getByRole("columnheader", { name: /Price/ }).getAttribute("aria-sort")).toBe("ascending");
    expect(within(table).queryByRole("button", { name: /^Contract/ })).toBeNull();
    expect(within(table).queryByRole("button", { name: /^Owed/ })).toBeNull();
    fireEvent.click(within(table).getByRole("button", { name: /^Price/ }));
    expect(nav.replace).toHaveBeenLastCalledWith("/contracts?view=list&status=active&sort=price&dir=desc", {
      scroll: false,
    });
    const clicked: string[] = [];
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
      clicked.push(this.getAttribute("href")!);
    });
    fireEvent.click(screen.getAllByRole("button", { name: /Export CSV/ })[0]);
    expect(clicked).toEqual(["/api/contracts/csv?view=list&status=active&sort=price&dir=asc"]);
    click.mockRestore();
    nav.search = "view=list";
  });

  it("puts filters and the search in the address, back on the first page", async () => {
    nav.search = "view=list&page=2";
    show();
    fireEvent.click(screen.getByRole("button", { name: "Status: Any" }));
    fireEvent.click(screen.getByRole("menuitem", { name: /^Ended$/ }));
    expect(nav.replace).toHaveBeenLastCalledWith("/contracts?view=list&status=expired", { scroll: false });
    fireEvent.click(screen.getByRole("button", { name: "Show: All" }));
    fireEvent.click(screen.getByRole("menuitem", { name: /At risk/ }));
    expect(nav.replace).toHaveBeenLastCalledWith("/contracts?view=list&health=risk", { scroll: false });
    fireEvent.change(screen.getByRole("searchbox", { name: "Search contracts" }), { target: { value: "grill" } });
    await waitFor(() =>
      expect(nav.replace).toHaveBeenLastCalledWith("/contracts?view=list&q=grill", { scroll: false }),
    );
  });

  it("says the filters keep nothing, with the filters still there to change", () => {
    show({ list: { rows: [], total: 0, page: 1, size: 50 }, filters: { status: "expired" } });
    expect(screen.getByRole("button", { name: "Status: Ended" })).toBeTruthy();
    expect(screen.queryByRole("navigation", { name: "Pages" })).toBeNull();
  });

  it("asks for the first contract when there are none", () => {
    show({ list: { rows: [], total: 0, page: 1, size: 50 }, count: 0 });
    expect(screen.getByText("No contracts yet")).toBeTruthy();
  });

  it("lets a contract be written with no customers yet: its first question adds one", () => {
    show({ list: { rows: [], total: 0, page: 1, size: 50 }, count: 0, canWrite: true });
    const write = screen.getAllByRole("button", { name: /Write a contract/ })[0];
    expect(write.hasAttribute("disabled") || write.getAttribute("aria-disabled") === "true").toBe(false);
    fireEvent.click(write);
    expect(screen.getByRole("heading", { name: "Who is the contract with?" })).toBeTruthy();
  });
});

describe("the contract analysis", () => {
  it("shows what's running, at risk and delivered, from the server's summary", () => {
    show({ analytics: ANALYTICS, list: null, view: "analytics" });
    expect(screen.getByText("450 of 600 birds to date")).toBeTruthy();
    expect(within(screen.getByRole("list", { name: "Value delivered" })).getByText("The Grill (CON-1)")).toBeTruthy();
    expect(screen.getByText("None ending soon")).toBeTruthy();
  });
});

describe("the templates", () => {
  const template = (n: number): TemplateView => ({
    id: `t${n}`,
    name: `Template ${n}`,
    pricing: "perBird",
    priceKobo: 700_000,
    minBirds: null,
    minPer: "week",
    deliveryEvery: "weekly",
    termsDays: 14,
    months: 6,
  });

  it("shows the server's page of templates and moves its own page in the address", () => {
    // The contract list's own page stays as it is.
    nav.search = "view=list&page=2&templates=2";
    render(
      <TemplatesPanel templates={{ rows: [template(21), template(22)], total: 22, page: 2, size: 20 }} canWrite />,
    );
    expect(screen.getByText("Template 21")).toBeTruthy();
    expect(screen.getByRole("navigation", { name: "Pages" }).textContent).toContain("21–22 of 22");
    fireEvent.click(screen.getByRole("button", { name: /Previous/ }));
    expect(nav.replace).toHaveBeenCalledWith("/contracts?view=list&page=2", { scroll: false });
  });

  it("shows nothing with no templates", () => {
    const { container } = render(<TemplatesPanel templates={{ rows: [], total: 0, page: 1, size: 20 }} canWrite />);
    expect(container.textContent).toBe("");
  });
});
