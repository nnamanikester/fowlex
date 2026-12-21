// @vitest-environment jsdom
import * as React from "react";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { SubscriptionsDesk } from "./subscriptions-desk";
import type { DeskRow } from "@/lib/billing/desk";

const nav = vi.hoisted(() => ({ query: "", push: vi.fn(), replace: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: nav.push, replace: nav.replace }),
  usePathname: () => "/subscriptions",
  useSearchParams: () => new URLSearchParams(nav.query),
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
  this.open = true;
};
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
  this.open = false;
};
Element.prototype.scrollIntoView ??= function () {};
const saved = vi.hoisted(() => ({ files: [] as string[] }));
beforeEach(() => {
  window.localStorage.clear();
  saved.files = [];
  URL.createObjectURL = vi.fn(() => "blob:x");
  URL.revokeObjectURL = vi.fn();
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
    saved.files.push(this.download || String(this.getAttribute("href")));
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  nav.query = "";
  nav.push.mockReset();
  nav.replace.mockReset();
});

const row = (fields: Partial<DeskRow> & { businessId: string; business: string }): DeskRow => ({
  plan: { key: "growth", name: "Growth", version: 1 },
  status: "active",
  paused: false,
  cancelAtPeriodEnd: false,
  interval: "monthly",
  farms: 1,
  totalKobo: 6_450_000,
  monthlyKobo: 6_000_000,
  nextChargeAt: "2027-01-10T05:30:00.000Z",
  trialEndsAt: null,
  hasCard: true,
  deal: null,
  pending: null,
  ...fields,
});
const ROWS = [
  row({
    businessId: "b1",
    business: "Harbour Birds",
    pending: "Pro v2",
    deal: { kind: "percent", value: 20, endsAt: null },
  }),
  row({
    businessId: "b2",
    business: "Green Acres",
    status: "trialing",
    trialEndsAt: "2026-12-20T09:00:00.000Z",
    monthlyKobo: 0,
    hasCard: false,
  }),
  row({
    businessId: "b3",
    business: "Kano Hatchery",
    status: "grace",
    paused: true,
    cancelAtPeriodEnd: true,
    plan: { key: "pro", name: "Pro", version: 2 },
  }),
];
const DESK = {
  total: 3,
  page: 1,
  size: 50,
  rows: ROWS,
  counts: {
    all: 3,
    active: 1,
    trialing: 1,
    trial_ending: 1,
    past_due: 1,
    grace: 1,
    read_only: 0,
    paused: 1,
    cancelling: 1,
    cancelled: 0,
    deal_ending: 0,
  },
  strip: { subscriptions: 3, paying: 2, mrrKobo: 12_000_000, arpuKobo: 6_000_000, trialing: 1 },
  plans: [
    { key: "growth", name: "Growth", versions: [1] },
    { key: "pro", name: "Pro", versions: [2, 1] },
  ],
};
const PANEL = {
  business: "Harbour Birds",
  subscription: {
    status: "active",
    interval: "monthly",
    farmsPaidFor: 1,
    trialEndsAt: null,
    nextChargeAt: "2027-01-10T05:30:00.000Z",
    pausedAt: null,
    currentPeriodEnd: "2027-01-10T05:30:00.000Z",
    cancelAtPeriodEnd: false,
    card: { last4: "4081", brand: "visa" },
  },
  plan: { name: "Growth", version: 1 },
  plans: [{ key: "growth", name: "Growth" }],
  payments: [
    {
      id: "p1",
      reference: "sub_b1_20261210",
      kind: "subscription",
      status: "success",
      amountKobo: 5_160_000,
      refundedKobo: 0,
      paidAt: "2026-12-10T05:30:00.000Z",
      createdAt: "2026-12-10T05:30:00.000Z",
    },
  ],
  deal: { kind: "percent", value: 20, endsAt: "2027-03-01T00:00:00.000Z" },
  monthlyKobo: 4_800_000,
  upcoming: {
    at: "2027-01-10T05:30:00.000Z",
    plan: "Pro v2",
    interval: "monthly",
    farms: 1,
    totalKobo: 11_610_000,
    lines: [
      { label: "Pro, monthly", amount: 13_500_000 },
      { label: "Deal", amount: -2_700_000 },
      { label: "VAT", amount: 810_000 },
    ],
  },
  invoices: [{ id: "i1", number: "FWX-2026-000001", totalKobo: 5_160_000, issuedAt: "2026-12-10T05:30:00.000Z" }],
  history: [
    {
      id: "h1",
      at: "2026-12-01T09:00:00.000Z",
      title: "Plan, interval or farms changed",
      reason: "Upgrade agreed on a call",
      actor: "Sade Admin (Fowlex)",
    },
  ],
};

type Call = { path: string; method: string; body?: Record<string, unknown> };
function api(handle: (c: Call) => unknown) {
  const calls: Call[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path: string, init: RequestInit = {}) => {
      const c = { path, method: init.method ?? "GET", body: init.body ? JSON.parse(String(init.body)) : undefined };
      calls.push(c);
      const out = handle(c);
      return out instanceof Response ? out : new Response(JSON.stringify(out));
    }),
  );
  return calls;
}
const fromServer = (c: Call) =>
  c.path === "/api/subscriptions/bulk"
    ? { changed: 1, skipped: [{ business: "Kano Hatchery", why: "Not on a trial." }] }
    : c.path.startsWith("/api/subscriptions/desk")
      ? DESK
      : c.path.startsWith("/api/subscriptions/b")
        ? PANEL
        : {};

describe("the subscriptions desk (the subscriptions redo)", () => {
  it("shows what's shown at a glance, views with counts, and each subscription's terms", async () => {
    api(fromServer);
    render(<SubscriptionsDesk canChange canRefund canCheck />);
    const strip = within(await screen.findByRole("region", { name: "What's shown, at a glance" }));
    expect(strip.getByText("₦120,000")).toBeTruthy();
    expect(within(screen.getByRole("button", { name: /^Trials ending in 7 days/ })).getByText("1")).toBeTruthy();
    const table = within(screen.getByRole("table", { name: "Subscriptions" }));
    expect(table.getByText("→ Pro v2 at renewal")).toBeTruthy();
    expect(table.getByText("deal 20% off")).toBeTruthy();
    expect(table.getByText(/Trial ends 20 Dec 2026/)).toBeTruthy();
    expect(table.getByText("Cancelling")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /^Past due/ }));
    expect(nav.replace).toHaveBeenCalledWith("/subscriptions?view=past_due", { scroll: false });
  });

  it("filters in the address, shows the filters on as chips, and takes them off", async () => {
    const calls = api(fromServer);
    nav.query = "plan=pro&min=50000&card=no";
    render(<SubscriptionsDesk canChange canRefund canCheck />);
    await screen.findByRole("table", { name: "Subscriptions" });
    expect(calls[0].path).toBe("/api/subscriptions/desk?plan=pro&min=50000&card=no&size=50");
    // A phone: one Filters button with the count, opening the filters in a sheet; CSV under More.
    fireEvent.click(screen.getByRole("button", { name: "Filters (3)" }));
    const sheet = screen.getByRole("dialog", { name: "Filters" });
    expect(within(sheet).getByRole("button", { name: /^Plan/ })).toBeTruthy();
    fireEvent.click(within(sheet).getByRole("button", { name: /^Show / }));
    fireEvent.click(screen.getByRole("button", { name: "More for subscriptions" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Export CSV" }));
    // Every subscription the filters match, from the server, not the page shown.
    expect(saved.files).toEqual(["/api/subscriptions/desk/export?plan=pro&min=50000&card=no"]);
    const chips = within(screen.getByRole("list", { name: "Filters on" }));
    expect(chips.getByText("Plan: Pro")).toBeTruthy();
    expect(chips.getByText("From ₦50,000 a month")).toBeTruthy();
    fireEvent.click(chips.getByRole("button", { name: "Remove Plan: Pro" }));
    expect(nav.replace).toHaveBeenLastCalledWith("/subscriptions?min=50000&card=no", { scroll: false });
    fireEvent.click(chips.getByRole("button", { name: "Clear all" }));
    expect(nav.replace).toHaveBeenLastCalledWith("/subscriptions", { scroll: false });
    // A plan with versions offers them.
    fireEvent.click(screen.getByRole("button", { name: "Version: Any" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "v2" }));
    expect(nav.replace).toHaveBeenLastCalledWith("/subscriptions?plan=pro&min=50000&card=no&version=2", {
      scroll: false,
    });
    // More filters: next charge and amount.
    fireEvent.click(screen.getByRole("button", { name: /^More \(2\)/ }));
    fireEvent.change(screen.getByLabelText("From"), { target: { value: "2027-01-01" } });
    fireEvent.change(screen.getByLabelText("At most"), { target: { value: "₦200k" } });
    fireEvent.change(screen.getByRole("combobox", { name: "Deal" }), { target: { value: "yes" } });
    fireEvent.click(screen.getByRole("button", { name: "Apply" }));
    expect(nav.replace).toHaveBeenLastCalledWith(
      "/subscriptions?plan=pro&min=50000&card=no&from=2027-01-01&max=200&deal=yes",
      { scroll: false },
    );
  });

  it("opens a subscription beside the list: its next charge priced with its parts, actions, payments, invoices, history", async () => {
    api(fromServer);
    render(<SubscriptionsDesk canChange canRefund canCheck />);
    const table = await screen.findByRole("table", { name: "Subscriptions" });
    fireEvent.click(within(table).getAllByRole("row", { name: "Open Harbour Birds" })[0]);
    expect(nav.replace).toHaveBeenLastCalledWith("/subscriptions?open=b1", { scroll: false });
    cleanup();
    nav.query = "open=b1";
    api(fromServer);
    render(<SubscriptionsDesk canChange canRefund canCheck />);
    const panel = await screen.findByRole("dialog", { name: "Harbour Birds" });
    const next = within(within(panel).getByRole("region", { name: "Next charge" }));
    expect(await next.findByText("₦116,100")).toBeTruthy();
    expect(next.getByText(/Pro v2, monthly, 1 farm · card ending 4081/)).toBeTruthy();
    expect(next.getByText("−₦27,000")).toBeTruthy();
    expect(within(panel).getByText("20% off, to 1 Mar 2027")).toBeTruthy();
    expect(within(panel).getByRole("button", { name: "Change plan, interval or farms" })).toBeTruthy();
    expect(within(panel).getByText("FWX-2026-000001")).toBeTruthy();
    expect(within(panel).getByText("Upgrade agreed on a call")).toBeTruthy();
    expect(
      within(panel)
        .getByRole("link", { name: /Open the business/ })
        .getAttribute("href"),
    ).toBe("/businesses/b1");
  });

  it("ticks rows with the keyboard or boxes, exports them, extends trials and moves charges with a reason", async () => {
    const calls = api(fromServer);
    render(<SubscriptionsDesk canChange canRefund canCheck />);
    const table = await screen.findByRole("table", { name: "Subscriptions" });
    // The rows are there before any key is pressed (on a busy machine they can come a moment later).
    await within(table).findAllByRole("row", { name: "Open Harbour Birds" });
    // j moves to the first row, j again to the next, x ticks it; / goes to the search.
    act(() => {
      fireEvent.keyDown(document.body, { key: "j" });
      fireEvent.keyDown(document.body, { key: "j" });
    });
    // In the server's order: Harbour Birds, then Green Acres.
    await waitFor(() => expect(document.activeElement?.getAttribute("aria-label")).toBe("Open Green Acres"));
    fireEvent.keyDown(document.activeElement!, { key: "x" });
    fireEvent.keyDown(document.body, { key: "k" });
    fireEvent.click(within(table).getByRole("checkbox", { name: "Tick Kano Hatchery" }));
    const bar = within(screen.getByRole("region", { name: "Ticked rows" }));
    expect(bar.getByText("2 ticked")).toBeTruthy();
    fireEvent.click(bar.getByRole("button", { name: "Export" }));
    expect(saved.files).toEqual(["fowlex-subscriptions-ticked.csv"]);
    fireEvent.click(bar.getByRole("button", { name: "Tick all 3" }));
    expect(bar.getByText("3 ticked")).toBeTruthy();

    // One of the three is on trial: the action says how many it changes, and the sheet leads with it.
    fireEvent.click(bar.getByRole("button", { name: "Extend trials (1)" }));
    const s = screen.getByRole("dialog", { name: "Extend 1 trial" });
    expect(s.textContent).toContain("1 trial ends 7 days later");
    expect(s.textContent).toContain("2 other ticked subscriptions not on trial are left as they are");
    fireEvent.change(within(s).getByLabelText("Extend by (days)"), { target: { value: "14" } });
    fireEvent.change(within(s).getByLabelText("Why"), { target: { value: "Paystack was down for them" } });
    fireEvent.click(within(s).getByRole("button", { name: "Extend them" }));
    await waitFor(() => expect(s.textContent).toContain("couldn't be changed: Kano Hatchery (Not on a trial.)"));
    expect(calls.find((c) => c.path === "/api/subscriptions/bulk")!.body).toEqual({
      action: "extend_trial",
      businessIds: ["b2"],
      reason: "Paystack was down for them",
      days: 14,
    });
    fireEvent.click(within(s).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("region", { name: "Ticked rows" })).toBeNull());

    fireEvent.click(within(table).getByRole("checkbox", { name: "Tick this page" }));
    fireEvent.click(screen.getByRole("button", { name: /Move next charge \(1\)/ }));
    const m = screen.getByRole("dialog", { name: "Move 1 next charge" });
    fireEvent.change(within(m).getByLabelText("Next charge on"), { target: { value: "2027-01-31" } });
    expect(m.textContent).toContain(
      "1 subscription is next charged on 2027-01-31, on the morning run (about 6:30am Lagos time)",
    );
    fireEvent.keyDown(document.body, { key: "/" });
  });

  it("gives readers no bulk changes, only export, and switches to the renewals tab", async () => {
    const handler = (c: Call) =>
      c.path.startsWith("/api/subscriptions/forecast")
        ? {
            from: "2026-12-16",
            to: "2027-01-15",
            totalKobo: 19_350_000,
            count: 3,
            noCard: 1,
            days: [
              {
                date: "2026-12-20",
                count: 2,
                totalKobo: 12_900_000,
                items: [
                  {
                    businessId: "b1",
                    business: "Harbour Birds",
                    plan: "Growth",
                    amountKobo: 6_450_000,
                    withCard: true,
                  },
                  { businessId: "b2", business: "Green Acres", plan: "Growth", amountKobo: 6_450_000, withCard: false },
                ],
              },
              {
                date: "2027-01-02",
                count: 1,
                totalKobo: 6_450_000,
                items: [
                  { businessId: "b3", business: "Kano Hatchery", plan: "Pro", amountKobo: 6_450_000, withCard: true },
                ],
              },
            ],
          }
        : fromServer(c);
    const calls = api(handler);
    render(<SubscriptionsDesk canChange={false} canRefund={false} canCheck={false} />);
    const table = await screen.findByRole("table", { name: "Subscriptions" });
    fireEvent.click(within(table).getByRole("checkbox", { name: "Tick Harbour Birds" }));
    const bar = within(screen.getByRole("region", { name: "Ticked rows" }));
    expect(bar.queryByRole("button", { name: "Extend trials" })).toBeNull();
    cleanup();
    // Nothing ticked can change: the button says why.
    api(handler);
    render(<SubscriptionsDesk canChange canRefund canCheck />);
    const t2 = await screen.findByRole("table", { name: "Subscriptions" });
    fireEvent.click(within(t2).getByRole("checkbox", { name: "Tick Harbour Birds" }));
    // None ticked is on trial: no sheet opens; the action is locked, saying why.
    const locked = screen.getByRole("button", { name: /^Extend trials/ });
    expect(locked.getAttribute("aria-disabled")).toBe("true");
    expect(document.body.textContent).toContain("None of the 1 ticked is on trial.");
    fireEvent.click(locked);
    expect(screen.queryByRole("dialog", { name: /^Extend/ })).toBeNull();
    cleanup();
    nav.query = "tab=forecast";
    api(handler);
    render(<SubscriptionsDesk canChange={false} canRefund={false} canCheck={false} />);
    const glance = within(await screen.findByRole("region", { name: "The next 30 days" }));
    expect(glance.getByText("₦193,500")).toBeTruthy();
    expect(glance.getByText("1")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Sat 2 Jan: 1 renewal/ }));
    expect(screen.queryByRole("region", { name: "Sun 20 Dec" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Kano Hatchery/ }));
    expect(nav.replace).toHaveBeenLastCalledWith("/subscriptions?tab=forecast&open=b3", { scroll: false });
    expect(calls.length).toBeGreaterThan(0);
  });

  it("reads a page at a time with the strip for everything shown, and searches on the server", async () => {
    const calls = api((c) =>
      c.path.startsWith("/api/subscriptions/desk")
        ? { ...DESK, total: 130, page: 2, strip: { ...DESK.strip, subscriptions: 130, mrrKobo: 650_000_000 } }
        : fromServer(c),
    );
    nav.query = "view=active&q=farm&page=2";
    render(<SubscriptionsDesk canChange canRefund canCheck />);
    await screen.findByRole("table", { name: "Subscriptions" });
    expect(calls[0].path).toBe("/api/subscriptions/desk?view=active&q=farm&page=2&size=50");
    // The strip counts every subscription shown, not the page's three.
    const strip = within(screen.getByRole("region", { name: "What's shown, at a glance" }));
    expect(strip.getByText("130")).toBeTruthy();
    expect(strip.getByText("₦6,500,000")).toBeTruthy();
    // So is the table's totals row.
    expect(within(screen.getByRole("table", { name: "Subscriptions" })).getByText("₦6,500,000")).toBeTruthy();
    const pages = screen.getByRole("navigation", { name: "Pages" });
    expect(within(pages).getByText("51–100")).toBeTruthy();
    fireEvent.click(within(pages).getByRole("button", { name: /Next/ }));
    expect(nav.replace).toHaveBeenLastCalledWith("/subscriptions?view=active&q=farm&page=3", { scroll: false });
    // Opening one keeps the page; a new filter starts again at the first.
    fireEvent.click(screen.getAllByRole("row", { name: "Open Harbour Birds" })[0]);
    expect(nav.replace).toHaveBeenLastCalledWith("/subscriptions?view=active&q=farm&page=2&open=b1", {
      scroll: false,
    });
    fireEvent.click(screen.getByRole("button", { name: "Interval: Any" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Yearly" }));
    expect(nav.replace).toHaveBeenLastCalledWith("/subscriptions?view=active&q=farm&interval=yearly", {
      scroll: false,
    });
    const box = screen.getByRole("searchbox", { name: "Search subscriptions" }) as HTMLInputElement;
    expect(box.value).toBe("farm");
    fireEvent.change(box, { target: { value: "harbour" } });
    await waitFor(() =>
      expect(nav.replace).toHaveBeenLastCalledWith("/subscriptions?view=active&q=harbour", { scroll: false }),
    );
  });

  it("sorts the whole desk on the server from the columns the database orders", async () => {
    const calls = api(fromServer);
    nav.query = "view=active&sort=next&dir=desc&page=3";
    render(<SubscriptionsDesk canChange canRefund canCheck />);
    const table = within(await screen.findByRole("table", { name: "Subscriptions" }));
    expect(calls[0].path).toBe("/api/subscriptions/desk?view=active&sort=next&dir=desc&page=3&size=50");
    expect(table.getByRole("columnheader", { name: /Next charge/ }).getAttribute("aria-sort")).toBe("descending");
    // Worked-out amounts can't be sorted in the database, so they aren't offered.
    expect(table.queryByRole("button", { name: /A month/ })).toBeNull();
    expect(table.queryByRole("button", { name: /Each period/ })).toBeNull();
    fireEvent.click(table.getByRole("button", { name: /Status/ }));
    expect(nav.replace).toHaveBeenLastCalledWith("/subscriptions?view=active&sort=status", { scroll: false });
  });

  it("is calm when empty, and says why it can't load", async () => {
    api((c) =>
      c.path.startsWith("/api/subscriptions/forecast")
        ? { from: "2026-12-16", to: "2027-01-15", totalKobo: 0, count: 0, noCard: 0, days: [] }
        : { ...DESK, rows: [] },
    );
    render(<SubscriptionsDesk canChange canRefund canCheck />);
    expect(await screen.findByText("No subscriptions yet")).toBeTruthy();
    cleanup();
    nav.query = "tab=forecast";
    render(<SubscriptionsDesk canChange canRefund canCheck />);
    expect(await screen.findByText("Nothing to charge in the next 30 days")).toBeTruthy();
    cleanup();
    nav.query = "open=b9";
    api((c) =>
      c.path === "/api/subscriptions/b9"
        ? new Response(JSON.stringify({ error: { code: "not_found", message: "That business doesn't exist." } }), {
            status: 404,
          })
        : new Response(JSON.stringify({ error: { code: "x", message: "Down." } }), { status: 500 }),
    );
    render(<SubscriptionsDesk canChange canRefund canCheck />);
    expect(await screen.findByText("Down.")).toBeTruthy();
    expect(await screen.findByText("That business doesn't exist.")).toBeTruthy();
  });
});
