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
  row({ id: "b2", name: "Green Acres", status: "suspended", subscription: null, mrrKobo: 0, plan: null }),
];
const COUNTS = { all: 2, past_due: 1, trialing: 0, at_risk: 1, suspended: 1 };

function server(rows = ROWS) {
  const asked: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path: string) => {
      asked.push(path);
      return new Response(JSON.stringify({ businesses: rows, counts: COUNTS, plans: ["Growth"] }));
    }),
  );
  return asked;
}

describe("the console's businesses list (plan step 7.2)", () => {
  it("lists each business with owner, plan, status, activity, monthly amount and health, and opens one", async () => {
    const asked = server();
    render(<BusinessList />);
    const table = await screen.findByRole("table", { name: "Businesses" });
    expect(asked).toEqual(["/api/businesses"]);
    const harbour = within(table).getAllByRole("row", { name: "Open Harbour Birds" })[0];
    expect(within(harbour).getByText("chika@harbour.ng")).toBeTruthy();
    expect(within(harbour).getByText("Payment due")).toBeTruthy();
    expect(within(harbour).getByText("Payments failing")).toBeTruthy();
    expect(within(harbour).getByText("Use falling")).toBeTruthy();
    expect(within(harbour).getByText("3 days ago")).toBeTruthy();
    expect(within(harbour).getByText("₦50,000.00")).toBeTruthy();
    const green = within(table).getAllByRole("row", { name: "Open Green Acres" })[0];
    expect(within(green).getByText("Suspended")).toBeTruthy();
    expect(within(green).getByText("No subscription")).toBeTruthy();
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
    await waitFor(() => expect(asked).toEqual(["/api/businesses?view=past_due&status=grace"]));
    expect(await screen.findAllByText("Nothing matches these filters.")).toBeTruthy();
    expect(screen.getByRole("button", { name: /^Past due/ }).getAttribute("aria-pressed")).toBe("false");
    // The status filter shows what it's set to.
    expect(screen.getByRole("button", { name: "Subscription: Payment overdue" })).toBeTruthy();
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
