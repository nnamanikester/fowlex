// @vitest-environment jsdom
import * as React from "react";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { BusinessList, type BusinessRow, lastSeen } from "./business-list";

const nav = vi.hoisted(() => ({ query: "", push: vi.fn(), replace: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: nav.push, replace: nav.replace }),
  usePathname: () => "/businesses",
  useSearchParams: () => new URLSearchParams(nav.query),
}));

beforeEach(() => window.localStorage.clear());
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  nav.query = "";
});

const NOW = Date.now();
const row = (fields: Partial<BusinessRow> & { id: string; name: string }): BusinessRow => ({
  slug: fields.name.toLowerCase().replace(/\s/g, "-"),
  status: "active",
  owner: null,
  plan: { name: "Growth", version: 1 },
  subscription: { status: "active", interval: "monthly", trialEndsAt: null, nextChargeAt: null, paused: false },
  mrrKobo: 5_000_000,
  farms: 1,
  people: 2,
  lastActiveAt: new Date(NOW - 3 * 86_400_000).toISOString(),
  lastCharge: "paid",
  health: [],
  createdAt: null,
  ...fields,
});
const ROWS = [
  row({
    id: "b1",
    name: "Harbour Birds",
    owner: { name: "Chika Eze", email: "chika@harbour.ng" },
    lastCharge: "failed",
    subscription: { status: "past_due", interval: "monthly", trialEndsAt: null, nextChargeAt: null, paused: false },
    health: ["payment_failing", "use_falling"],
  }),
  // Suspended while on trial: suspension wins in Status.
  row({
    id: "b2",
    name: "Green Acres",
    status: "suspended",
    subscription: { status: "trialing", interval: "monthly", trialEndsAt: null, nextChargeAt: null, paused: false },
    mrrKobo: 0,
    plan: null,
  }),
];
const COUNTS = { all: 2, past_due: 1, trialing: 0, at_risk: 1, suspended: 1 };

function server(rows = ROWS, total = rows.length) {
  const asked: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path: string) => {
      asked.push(path);
      return new Response(
        JSON.stringify({
          businesses: rows,
          total,
          page: Number(new URL(path, "http://console").searchParams.get("page") ?? 1),
          size: 50,
          counts: COUNTS,
          plans: ["Growth"],
          totals: { mrrKobo: 600_000_000 },
        }),
      );
    }),
  );
  return asked;
}

describe("the console's businesses list (plan step 7.2)", () => {
  it("lists each business with owner, plan, status, activity, monthly amount and health, and opens one", async () => {
    const asked = server();
    render(<BusinessList />);
    const table = await screen.findByRole("table", { name: "Businesses" });
    // People and Last active wait under Columns below xl, so the list fits at 1280.
    for (const name of ["People", "Last active"])
      expect(within(table).getByRole("columnheader", { name }).className).toContain("hidden xl:table-cell");
    expect(asked).toEqual(["/api/businesses?size=50"]);
    const harbour = within(table).getAllByRole("row", { name: "Open Harbour Birds" })[0];
    expect(within(harbour).getByText("chika@harbour.ng")).toBeTruthy();
    expect(within(harbour).getByText("Payment due")).toBeTruthy();
    expect(within(harbour).getByText("Payments failing")).toBeTruthy();
    expect(within(harbour).getByText("Use falling")).toBeTruthy();
    expect(within(harbour).getByText("3 days ago")).toBeTruthy();
    expect(within(harbour).getByText("₦50,000.00")).toBeTruthy();
    const green = within(table).getAllByRole("row", { name: "Open Green Acres" })[0];
    // Only "Suspended": the trial is in its tooltip, not a second badge.
    const suspended = within(green).getByText("Suspended");
    expect(within(green).queryByText("On trial")).toBeNull();
    expect(suspended.closest("[title]")!.getAttribute("title")).toMatch(/^Subscription: /);
    expect(suspended.closest("[title]")!.getAttribute("title")).not.toBe("Subscription: Suspended");
    expect(within(green).getByText("Fine")).toBeTruthy();
    fireEvent.click(green);
    expect(nav.push).toHaveBeenCalledWith("/businesses/b2");
  });

  it("shows each view with its count, and puts the chosen view and filters in the address", async () => {
    server();
    render(<BusinessList />);
    await screen.findByRole("table", { name: "Businesses" });
    const views = within(screen.getByRole("group", { name: "Views" }));
    expect(views.getByRole("button", { name: /^All/ }).getAttribute("aria-pressed")).toBe("true");
    expect(within(views.getByRole("button", { name: /^Past due/ })).getByText("1")).toBeTruthy();
    fireEvent.click(views.getByRole("button", { name: /^Past due/ }));
    expect(nav.replace).toHaveBeenCalledWith("/businesses?view=past_due", { scroll: false });
    fireEvent.click(screen.getByRole("button", { name: "Plan: Any" }));
    fireEvent.click(screen.getByRole("menuitem", { name: /Growth/ }));
    expect(nav.replace).toHaveBeenLastCalledWith("/businesses?plan=Growth", { scroll: false });
  });

  it("asks the server for the view in the address, and says when nothing matches it", async () => {
    nav.query = "view=past_due&status=grace";
    const asked = server([]);
    render(<BusinessList />);
    await waitFor(() => expect(asked).toEqual(["/api/businesses?view=past_due&status=grace&size=50"]));
    expect(await screen.findAllByText("Nothing matches these filters.")).toBeTruthy();
    expect(screen.getByRole("button", { name: /^Past due/ }).getAttribute("aria-pressed")).toBe("false");
    // The status filter shows what it's set to.
    expect(screen.getByRole("button", { name: "Subscription: Payment overdue" })).toBeTruthy();
  });

  it("reads a page at a time: the page in the address, Next and Previous, and how many in all", async () => {
    nav.query = "view=at_risk&page=2";
    const asked = server(ROWS, 120);
    render(<BusinessList />);
    await waitFor(() => expect(asked).toEqual(["/api/businesses?view=at_risk&page=2&size=50"]));
    const pages = await screen.findByRole("navigation", { name: "Pages" });
    expect(within(pages).getByText("51–100")).toBeTruthy();
    // The totals row is all 120 that match, from the server, not the two on this page.
    expect(within(screen.getByRole("table", { name: "Businesses" })).getByText("₦6,000,000.00")).toBeTruthy();
    expect(within(pages).getByText("120")).toBeTruthy();
    fireEvent.click(within(pages).getByRole("button", { name: /Next/ }));
    expect(nav.replace).toHaveBeenLastCalledWith("/businesses?view=at_risk&page=3", { scroll: false });
    fireEvent.click(within(pages).getByRole("button", { name: /Previous/ }));
    expect(nav.replace).toHaveBeenLastCalledWith("/businesses?view=at_risk", { scroll: false });
    // A new filter starts again at the first page, keeping the view.
    fireEvent.click(screen.getByRole("button", { name: "Plan: Any" }));
    fireEvent.click(screen.getByRole("menuitem", { name: /Growth/ }));
    expect(nav.replace).toHaveBeenLastCalledWith("/businesses?view=at_risk&plan=Growth", { scroll: false });
  });

  it("searches on the server, the search kept in the address with the view", async () => {
    nav.query = "view=trialing&q=harb";
    const asked = server();
    render(<BusinessList />);
    await waitFor(() => expect(asked).toEqual(["/api/businesses?view=trialing&q=harb&size=50"]));
    const box = screen.getByRole("searchbox", { name: "Search businesses" }) as HTMLInputElement;
    expect(box.value).toBe("harb");
    fireEvent.change(box, { target: { value: "chika " } });
    await waitFor(() =>
      expect(nav.replace).toHaveBeenLastCalledWith("/businesses?view=trialing&q=chika", { scroll: false }),
    );
    // Choosing a view keeps the search.
    fireEvent.click(within(screen.getByRole("group", { name: "Views" })).getByRole("button", { name: /^All/ }));
    expect(nav.replace).toHaveBeenLastCalledWith("/businesses?q=harb", { scroll: false });
    fireEvent.change(box, { target: { value: "" } });
    await waitFor(() => expect(nav.replace).toHaveBeenLastCalledWith("/businesses?view=trialing", { scroll: false }));
  });

  it("sorts the whole list on the server from the headers it can, and exports everything that matches", async () => {
    nav.query = "view=at_risk&q=harb&sort=joined&dir=desc&page=2";
    const asked = server(ROWS, 120);
    render(<BusinessList />);
    await waitFor(() =>
      expect(asked).toEqual(["/api/businesses?view=at_risk&q=harb&sort=joined&dir=desc&page=2&size=50"]),
    );
    const table = await screen.findByRole("table", { name: "Businesses" });
    // Only what the database orders can be sorted: name and when it joined, not worked-out columns.
    expect(within(table).getByRole("button", { name: /Business/ })).toBeTruthy();
    expect(within(table).queryByRole("button", { name: /Monthly/ })).toBeNull();
    expect(within(table).queryByRole("button", { name: /Health/ })).toBeNull();
    fireEvent.click(within(table).getByRole("button", { name: /Business/ }));
    expect(nav.replace).toHaveBeenLastCalledWith("/businesses?view=at_risk&q=harb&sort=name", {
      scroll: false,
    });
    // The export is the server's: every business in the view, search and order, not this page.
    const links: string[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
      links.push(String(this.getAttribute("href")));
    });
    fireEvent.click(screen.getByRole("button", { name: /Export CSV/ }));
    expect(links).toEqual(["/api/businesses/export?view=at_risk&q=harb&sort=joined&dir=desc"]);
  });

  it("says what went wrong when the list can't be read", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(JSON.stringify({ error: { code: "x", message: "Fowlex didn't answer." } }), { status: 500 }),
      ),
    );
    render(<BusinessList />);
    expect(await screen.findByText("Fowlex didn't answer.")).toBeTruthy();
  });
});

describe("when a business was last used", () => {
  it("reads as a person would say it", () => {
    const at = (days: number) => new Date(NOW - days * 86_400_000).toISOString();
    expect(lastSeen(null, NOW)).toBe("Never");
    expect(lastSeen(at(0), NOW)).toBe("Today");
    expect(lastSeen(at(1), NOW)).toBe("Yesterday");
    expect(lastSeen(at(5), NOW)).toBe("5 days ago");
    expect(lastSeen(at(21), NOW)).toBe("3 weeks ago");
    expect(lastSeen("2026-01-02T10:00:00Z", Date.parse("2026-12-16"))).toBe("2 Jan 2026");
  });
});
