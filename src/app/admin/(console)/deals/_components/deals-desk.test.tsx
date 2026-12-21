// @vitest-environment jsdom
import * as React from "react";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { DealsDesk } from "./deals-desk";
import { fromInputDay, inputDay } from "./words";
import type { DealRow } from "@/lib/billing/deal-desk";

const nav = vi.hoisted(() => ({ query: "", replace: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: nav.replace }),
  usePathname: () => "/deals",
  useSearchParams: () => new URLSearchParams(nav.query),
}));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("sonner", () => ({ toast }));
HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
  this.open = true;
};
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
  this.open = false;
};
Element.prototype.scrollIntoView ??= function () {};
beforeEach(() => {
  window.localStorage.clear();
  URL.createObjectURL = vi.fn(() => "blob:x");
  URL.revokeObjectURL = vi.fn();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  nav.query = "";
  nav.replace.mockReset();
  toast.success.mockReset();
});

const row = (f: Partial<DealRow> & { id: string; business: string }): DealRow => ({
  kind: "percent",
  value: 20,
  applies: "both",
  startsAt: "2026-12-01T00:00:00.000Z",
  endsAt: null,
  endedAt: null,
  reason: "Expo offer",
  byName: "Sade Admin",
  businessId: `b-${f.id}`,
  state: "active",
  stoppedAt: null,
  plan: "Pro",
  interval: "monthly",
  forgoneMonthlyKobo: 2_400_000,
  forgoneTotalKobo: 4_800_000,
  ...f,
});
const ROWS = [
  row({ id: "d1", business: "Harbour Birds", endsAt: "2026-12-30T00:00:00.000Z" }),
  row({
    id: "d2",
    business: "Kano Hatchery",
    kind: "fixed",
    value: 5_000_000,
    applies: "yearly",
    state: "scheduled",
    startsAt: "2027-01-20T00:00:00.000Z",
    forgoneMonthlyKobo: 1_000_000,
    forgoneTotalKobo: 0,
  }),
  row({
    id: "d3",
    business: "Owerri Broilers",
    value: 100,
    state: "ended",
    endedAt: "2026-12-10T00:00:00.000Z",
    forgoneMonthlyKobo: 0,
    forgoneTotalKobo: 24_000_000,
  }),
];
const months = Array.from({ length: 12 }, (_, i) => ({
  month: `2026-${String(i + 1).padStart(2, "0")}`,
  kobo: i === 11 ? 14_400_000 : i === 10 ? 12_000_000 : 0,
}));
const DESK = {
  rows: ROWS,
  page: 1,
  size: 50,
  total: 3,
  counts: { all: 3, active: 1, scheduled: 1, ending: 1, ended: 1 },
  // Over every deal in the view (more than this page), so not what the rows shown add up to.
  sums: { forgoneMonthlyKobo: 2_400_000, forgoneTotalKobo: 99_000_000 },
  strip: { active: 1, forgoneMonthlyKobo: 2_400_000, forgoneTotalKobo: 28_800_000, endingSoon: 1, byMonth: months },
};
const TERMS = {
  business: { id: "b-green", name: "Green Acres" },
  plan: {
    name: "Pro",
    version: 1,
    monthlyKobo: 12_000_000,
    yearlyKobo: 120_000_000,
    farmsIncluded: 3,
    extraFarmKobo: 2_000_000,
  },
  interval: "monthly",
  farms: 1,
  status: "active",
  current: { kind: "percent", value: 100, applies: "both" },
  vat: { vatOn: true, vatRate: 7.5 },
};
const STORY = {
  deal: ROWS[0],
  business: { id: "b-d1", name: "Harbour Birds" },
  state: "active",
  hasSubscription: true,
  events: [
    {
      id: "e2",
      at: "2026-12-05T09:00:00.000Z",
      title: "Dates moved",
      reason: "Extended for the dry season",
      actor: "Tola (Fowlex)",
    },
    {
      id: "e1",
      at: "2026-12-01T09:00:00.000Z",
      title: "Agreed, replacing the deal before",
      reason: "Expo offer",
      actor: "Sade Admin (Fowlex)",
    },
  ],
  payments: [
    {
      id: "p1",
      reference: "sub_b1_20261201",
      status: "success",
      amountKobo: 10_320_000,
      discountKobo: 2_400_000,
      at: "2026-12-01T05:30:00.000Z",
    },
  ],
};

type Call = { path: string; method: string; body?: Record<string, unknown> };
function api(handle: (c: Call) => unknown = () => undefined) {
  const calls: Call[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path: string, init: RequestInit = {}) => {
      const c = { path, method: init.method ?? "GET", body: init.body ? JSON.parse(String(init.body)) : undefined };
      calls.push(c);
      const own = handle(c);
      if (own instanceof Response) return own;
      const out =
        own ??
        (c.path.startsWith("/api/deals?")
          ? DESK
          : c.path.startsWith("/api/deals/terms")
            ? {
                ...TERMS,
                business: { id: c.path.split("=")[1], name: c.path.includes("b-d1") ? "Harbour Birds" : "Green Acres" },
              }
            : c.path === "/api/deals/d1"
              ? STORY
              : c.path.startsWith("/api/businesses?q=")
                ? { businesses: [{ id: "b-green", name: "Green Acres" }] }
                : c.method === "DELETE"
                  ? null
                  : { id: "new" });
      return out === null ? new Response(null, { status: 204 }) : new Response(JSON.stringify(out));
    }),
  );
  return calls;
}

describe("the Deals desk (the deals redo)", () => {
  it("shows what deals cost, month by month, views with counts, and each deal in words", async () => {
    const calls = api();
    render(<DealsDesk canChange />);
    const strip = within(await screen.findByRole("region", { name: "What deals cost" }));
    expect(strip.getByText("₦24,000")).toBeTruthy();
    expect(strip.getByText("₦288,000")).toBeTruthy();
    const chart = within(screen.getByRole("region", { name: "Forgone by month" }));
    expect(chart.getByText("₦264,000")).toBeTruthy();
    expect(chart.getByText("Dec: ₦144,000")).toBeTruthy();
    expect(calls[0].path).toBe("/api/deals?size=50");

    const table = within(screen.getByRole("table", { name: "Deals" }));
    expect(table.getByText("₦50,000 a period")).toBeTruthy();
    expect(table.getByText("from 20 Jan 2027")).toBeTruthy();
    // With a scheduled deal present (₦10,000 from 20 Jan), the table's total counts only the deal in
    // force, and equals the strip's Forgone a month.
    const scheduled = table.getByText("from 20 Jan 2027").parentElement!;
    expect(scheduled.textContent).toBe("₦10,000from 20 Jan 2027");
    expect(scheduled.className).toContain("text-fg-muted");
    const totals = document.querySelector("tfoot")!;
    const stripMonth = strip.getByText("Forgone a month").parentElement!.querySelector(".num")!.textContent;
    expect(stripMonth).toBe("₦24,000");
    expect(within(totals).getByText(stripMonth!)).toBeTruthy();
    expect(within(totals).queryByText("₦34,000")).toBeNull();
    // Forgone in all: the server's total over the whole view, not the page's rows added up.
    expect(within(totals).getByText("₦990,000")).toBeTruthy();
    expect(table.getByText("Yearly payments")).toBeTruthy();
    expect(table.getByText("1 Dec 2026 – 30 Dec 2026")).toBeTruthy();
    expect(table.getByText(/ended 10 Dec 2026/)).toBeTruthy();
    expect(within(screen.getByRole("button", { name: /^Ending in 14 days/ })).getByText("1")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /^Scheduled/ }));
    expect(nav.replace).toHaveBeenCalledWith("/deals?view=scheduled", { scroll: false });
    fireEvent.click(table.getByLabelText("Open 20% off for Harbour Birds"));
    expect(nav.replace).toHaveBeenLastCalledWith("/deals?open=d1", { scroll: false });
  });

  it("filters and searches on the server, in the address, with chips to take them off", async () => {
    const calls = api();
    nav.query = "kind=fixed&applies=yearly&view=ended&page=2";
    render(<DealsDesk canChange />);
    await screen.findByRole("table", { name: "Deals" });
    expect(calls[0].path).toBe("/api/deals?view=ended&kind=fixed&applies=yearly&page=2&size=50");
    const chips = within(screen.getByRole("list", { name: "Filters on" }));
    fireEvent.click(chips.getByRole("button", { name: "Remove Fixed price" }));
    expect(nav.replace).toHaveBeenLastCalledWith("/deals?view=ended&applies=yearly", { scroll: false });
    fireEvent.click(chips.getByRole("button", { name: "Remove Yearly payments" }));
    fireEvent.change(screen.getByLabelText("Search deals"), { target: { value: "harb" } });
    await waitFor(() =>
      expect(nav.replace).toHaveBeenLastCalledWith("/deals?view=ended&kind=fixed&applies=yearly&q=harb", {
        scroll: false,
      }),
    );
  });

  it("agrees a deal: find the business, choose the terms, see before and after, confirm with a reason", async () => {
    const calls = api();
    nav.query = "agree=1";
    render(<DealsDesk canChange />);
    const sheet = within(await screen.findByRole("dialog", { name: "Agree a deal" }));
    expect(sheet.getByRole("button", { name: "Agree the deal" }).getAttribute("aria-disabled")).toBe("true");
    fireEvent.change(sheet.getByLabelText("Business"), { target: { value: "gre" } });
    fireEvent.click(await sheet.findByRole("button", { name: "Green Acres" }, { timeout: 2000 }));
    expect(await sheet.findByText(/Pro v1 · monthly · 1 farm · now 100% off/)).toBeTruthy();
    fireEvent.click(sheet.getByRole("button", { name: "Choose another business" }));
    fireEvent.change(sheet.getByLabelText("Business"), { target: { value: "gree" } });
    fireEvent.click(await sheet.findByRole("button", { name: "Green Acres" }, { timeout: 2000 }));
    expect(await sheet.findByText(/Pro v1 · monthly/)).toBeTruthy();

    fireEvent.change(sheet.getByLabelText("Percent off"), { target: { value: "25" } });
    const table = within(sheet.getByRole("region", { name: "Before and after" }));
    // ₦120,000 + 7.5% VAT = ₦129,000; 25% off = ₦96,750; now free.
    expect(table.getByText("₦129,000")).toBeTruthy();
    expect(table.getByText("₦96,750")).toBeTruthy();
    expect(table.getByText("₦96,750 more")).toBeTruthy();
    expect(sheet.getByText("Green Acres pays ₦96,750 a month from their next charge, instead of ₦0.")).toBeTruthy();
    expect(sheet.getByText("It replaces their deal now (100% off), which ends at once.")).toBeTruthy();

    fireEvent.click(sheet.getByRole("radio", { name: "Yearly" }));
    // Yearly only: their monthly payments lose the 100% deal it replaces, and go back to full.
    expect(sheet.getByText("Green Acres pays ₦129,000 a month from their next charge, instead of ₦0.")).toBeTruthy();
    expect(sheet.getByText("Yearly payments only.")).toBeTruthy();
    fireEvent.click(sheet.getByRole("radio", { name: "Fixed price" }));
    fireEvent.change(sheet.getByLabelText("Price for each period"), { target: { value: "1000000" } });
    fireEvent.click(sheet.getByRole("radio", { name: "Until a date" }));
    expect(sheet.getByRole("button", { name: "Agree the deal" }).getAttribute("aria-disabled")).toBe("true");
    fireEvent.change(sheet.getByLabelText("Ends on"), { target: { value: "2027-06-30" } });
    fireEvent.change(sheet.getByLabelText("Starts"), { target: { value: "2027-01-01" } });
    fireEvent.change(sheet.getByLabelText("Why"), { target: { value: "Co-op price agreed for the year" } });
    fireEvent.click(sheet.getByRole("button", { name: "Agree the deal" }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Deal agreed with Green Acres", expect.anything()));
    expect(calls.find((c) => c.path === "/api/businesses/b-green/deal")!.body).toEqual({
      kind: "fixed",
      value: 100_000_000,
      applies: "yearly",
      startsAt: "2026-12-31T23:00:00.000Z",
      endsAt: "2027-06-29T23:00:00.000Z",
      reason: "Co-op price agreed for the year",
    });
  });

  it("opens a deal: its terms, payments and history; moves its end and ends it, each with a reason", async () => {
    const calls = api();
    nav.query = "open=d1";
    render(<DealsDesk canChange />);
    const panel = within(await screen.findByRole("dialog", { name: "20% off for Harbour Birds" }));
    expect(await panel.findByText("“Expo offer”")).toBeTruthy();
    expect(panel.getByText("₦24,000 off")).toBeTruthy();
    expect(panel.getByText("Agreed, replacing the deal before")).toBeTruthy();
    expect(panel.getByText("Extended for the dry season")).toBeTruthy();

    fireEvent.click(panel.getByRole("button", { name: /Change dates/ }));
    const move = within(screen.getByRole("dialog", { name: "Change the deal's dates" }));
    expect(move.getByRole("button", { name: "Save the dates" }).getAttribute("aria-disabled")).toBe("true");
    fireEvent.click(move.getByRole("radio", { name: "Until changed" }));
    expect(move.getByText("It runs until someone changes or ends it.")).toBeTruthy();
    fireEvent.change(move.getByLabelText("Why"), { target: { value: "Until we review it in March" } });
    fireEvent.click(move.getByRole("button", { name: "Save the dates" }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Deal's dates changed", expect.anything()));
    expect(calls.find((c) => c.path === "/api/deals/d1" && c.method === "PATCH")!.body).toEqual({
      endsAt: null,
      reason: "Until we review it in March",
    });

    fireEvent.click(panel.getByRole("button", { name: /End now/ }));
    const end = within(screen.getByRole("dialog", { name: "End 20% off for Harbour Birds" }));
    // Without it: ₦129,000 a month; with it 20% off: ₦103,200.
    expect(
      end.getByText("From their next charge they pay ₦129,000 a month, the plan's price, instead of ₦103,200."),
    ).toBeTruthy();
    fireEvent.change(end.getByLabelText("Why"), { target: { value: "They asked to pay full price" } });
    fireEvent.click(end.getByRole("button", { name: "End the deal" }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Deal ended for Harbour Birds", expect.anything()));
    expect(calls.find((c) => c.method === "DELETE")).toMatchObject({
      path: "/api/businesses/b-d1/deal",
      body: { reason: "They asked to pay full price" },
    });
  });

  it("moves a scheduled deal's start; an ended one can't change; read-only without the permission", async () => {
    const scheduled = {
      ...STORY,
      deal: ROWS[1],
      business: { id: "b-d2", name: "Kano Hatchery" },
      state: "scheduled",
      events: [],
      payments: [],
      hasSubscription: false,
    };
    const ended = { ...STORY, deal: ROWS[2], business: { id: "b-d3", name: "Owerri Broilers" }, state: "ended" };
    const calls = api((c) =>
      c.path === "/api/deals/d2" && c.method === "GET" ? scheduled : c.path === "/api/deals/d3" ? ended : undefined,
    );
    nav.query = "open=d2";
    const { rerender } = render(<DealsDesk canChange />);
    const panel = within(await screen.findByRole("dialog", { name: "₦50,000 a period for Kano Hatchery" }));
    expect(await panel.findByText("None yet: it applies once they subscribe.")).toBeTruthy();
    expect(panel.getByText("Agreed before the console kept a history.")).toBeTruthy();
    fireEvent.click(panel.getByRole("button", { name: /Change dates/ }));
    const move = within(screen.getByRole("dialog", { name: "Change the deal's dates" }));
    fireEvent.change(move.getByLabelText("Starts"), { target: { value: "2027-01-10" } });
    fireEvent.click(move.getByRole("radio", { name: "Until a date" }));
    fireEvent.change(move.getByLabelText("Ends on"), { target: { value: "2027-12-31" } });
    expect(move.getByText(/It starts on 10 Jan 2027/)).toBeTruthy();
    fireEvent.change(move.getByLabelText("Why"), { target: { value: "They pay their year early" } });
    fireEvent.click(move.getByRole("button", { name: "Save the dates" }));
    await waitFor(() =>
      expect(calls.find((c) => c.path === "/api/deals/d2" && c.method === "PATCH")!.body).toEqual({
        startsAt: "2027-01-09T23:00:00.000Z",
        endsAt: "2027-12-30T23:00:00.000Z",
        reason: "They pay their year early",
      }),
    );

    nav.query = "open=d3";
    rerender(<DealsDesk canChange />);
    const old = within(await screen.findByRole("dialog", { name: "100% off for Owerri Broilers" }));
    expect(await old.findByText("Ended 10 Dec 2026")).toBeTruthy();
    expect(old.queryByRole("button", { name: /End now/ })).toBeNull();

    cleanup();
    nav.query = "open=d1";
    api();
    render(<DealsDesk canChange={false} />);
    const ro = within(await screen.findByRole("dialog", { name: "20% off for Harbour Birds" }));
    await ro.findByText("“Expo offer”");
    expect(ro.queryByRole("button", { name: /Change dates/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /Agree a deal/ })).toBeNull();
  });

  it("pages, sorts, exports, and says when it can't load", async () => {
    const files: string[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
      files.push(this.download);
    });
    api((c) => (c.path.startsWith("/api/deals?") ? { ...DESK, total: 120 } : undefined));
    render(<DealsDesk canChange />);
    const table = within(await screen.findByRole("table", { name: "Deals" }));
    for (const name of ["Business", "Deal", "Dates", "State", "Forgone a month", "Forgone in all"])
      fireEvent.click(table.getByRole("button", { name: new RegExp(`^${name}`) }));
    fireEvent.click(screen.getByRole("button", { name: "More for deals" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Export CSV" }));
    expect(files).toEqual(["fowlex-deals.csv"]);
    fireEvent.click(within(screen.getByRole("navigation", { name: "Pages" })).getByRole("button", { name: /Next/ }));
    expect(nav.replace).toHaveBeenLastCalledWith("/deals?page=2", { scroll: false });
    expect(
      within(screen.getByRole("navigation", { name: "Pages" }))
        .getByRole("button", { name: /Previous/ })
        .hasAttribute("disabled"),
    ).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: /Agree a deal/ }));
    expect(nav.replace).toHaveBeenLastCalledWith("/deals?agree=1", { scroll: false });
    cleanup();

    api(() => new Response(JSON.stringify({ error: { code: "forbidden", message: "Not for you." } }), { status: 403 }));
    nav.query = "open=d9&agree=b-x";
    render(<DealsDesk canChange />);
    expect((await screen.findAllByText("Not for you.")).length).toBeGreaterThan(0);
  });

  it("reads and writes days in Lagos", () => {
    expect(inputDay("2026-12-31T23:00:00.000Z")).toBe("2027-01-01");
    expect(inputDay(null)).toBe("");
    expect(fromInputDay("2027-01-01")).toBe("2026-12-31T23:00:00.000Z");
    expect(fromInputDay("")).toBeNull();
  });
});
