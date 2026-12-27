// @vitest-environment jsdom
import * as React from "react";
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { renderWithQueries as render } from "@/test/query-client";
import { afterEach, describe, expect, it, vi } from "vitest";

import { BusinessPage } from "./business-page";
import { ConsoleProvider } from "../../../_components/console-context";
import { CORE_FEATURES } from "@/lib/plans/features";

const push = vi.hoisted(() => vi.fn());
const nav = vi.hoisted(() => ({ query: "tab=usage", replace: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, replace: nav.replace }),
  usePathname: () => "/businesses/b1",
  useSearchParams: () => new URLSearchParams(nav.query),
}));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  nav.query = "tab=usage";
});
HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
  this.open = true;
};
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
  this.open = false;
};
Element.prototype.scrollIntoView ??= function () {};

type Call = { method: string; path: string; body: unknown };

/** Harbour Birds on Starter, with payroll switched on for it by Ada until changed. */
function business(overrides = true) {
  return {
    business: { id: "b1", name: "Harbour Birds", slug: "harbour-birds", status: "active" },
    entitlements: {
      plan: { id: "p1", key: "starter", name: "Starter", version: 1 },
      features: overrides ? [...CORE_FEATURES, "payroll"] : CORE_FEATURES,
      limits: { farms: 1, team: 5, houses: 10, active_batches: 10 },
      everything: false,
      // Fowlex has paused the what-if planner for everyone.
      paused: ["what_if"],
    },
    planFeatures: CORE_FEATURES,
    planLimits: { farms: 1, team: 5, houses: 10, active_batches: 10 },
    overrides: overrides
      ? [
          {
            id: "o1",
            kind: "feature",
            key: "payroll",
            on: true,
            value: null,
            reason: "Trying payroll for a month",
            byName: "Ada Obi",
            endsAt: null,
            setAt: "2026-12-14T08:00:00.000Z",
            ended: false,
          },
        ]
      : [],
  };
}

const BILLING = {
  subscription: {
    status: "active",
    interval: "monthly",
    farmsPaidFor: 1,
    trialEndsAt: null,
    nextChargeAt: "2027-01-15T00:00:00.000Z",
    currentPeriodEnd: "2027-01-15T00:00:00.000Z",
    pausedAt: null,
    cancelAtPeriodEnd: false,
    card: null,
  },
  plan: { name: "Starter", version: 1 },
  price: null,
  deal: null,
  deals: [],
  plans: [{ key: "starter", name: "Starter" }],
  payments: [
    {
      id: "p1",
      reference: "bill_abc",
      kind: "subscription",
      status: "success",
      amountKobo: 2_687_500,
      refundedKobo: 0,
      paidAt: "2026-12-15T09:00:00.000Z",
      createdAt: "2026-12-15T09:00:00.000Z",
    },
  ],
};
const PROFILE = {
  business: {
    id: "b1",
    name: "Harbour Birds",
    slug: "harbour-birds",
    status: "active",
    createdAt: "2026-03-03T09:00:00.000Z",
    countryCode: "NG",
    currency: "NGN",
  },
  people: [
    { id: "u1", name: "Chika Eze", email: "chika@harbour.ng", role: "owner", status: "active", since: null },
    { id: "u2", name: "Bola Staff", email: "bola@harbour.ng", role: "staff", status: "disabled", since: null },
  ],
  farms: [
    { id: "f1", name: "North Farm", status: "active", houses: 2 },
    { id: "f2", name: "Old Farm", status: "closed", houses: 1 },
  ],
  usage: [
    { key: "farms", label: "Farms", used: 1, limit: 1 },
    { key: "team", label: "Team", used: 4, limit: 5 },
    { key: "houses", label: "Houses", used: 2, limit: 10 },
    { key: "active_batches", label: "Active batches", used: 3, limit: null },
  ],
  habits: {
    today: "2026-12-23",
    farms: [
      {
        farmId: "f1",
        farmName: "North Farm",
        businessId: "b1",
        businessName: "Harbour Birds",
        birds: true,
        week: 5,
        month: 19,
        lastLogged: "2026-12-23",
        quietDays: 0,
      },
    ],
    owners: [{ accountId: "a1", name: "Chika Eze", week: 3, month: 10, lastOpened: "2026-12-22" }],
  },
  plan: { name: "Starter", version: 1 },
  wallet: {
    currency: "NGN",
    mode: "test",
    balance: 9_800_000,
    held: 200_000,
    available: 9_600_000,
    lines: [
      {
        id: "l1",
        at: "2026-12-10T09:00:00.000Z",
        direction: "credit",
        amount: 10_000_000,
        charge: 200_000,
        category: "payment",
        status: "success",
        reference: "pay_1",
        purpose: "",
      },
    ],
  },
  withdrawals: {
    frozen: { at: "2026-12-12T09:00:00.000Z", byName: "Bola", reason: "Checking a disputed payment" },
    financeMayWithdraw: false,
    approvalAboveKobo: 50_000_000,
    bank: "GTBank ••••••4081",
  },
  support: [
    {
      id: "s1",
      number: "S-0001",
      topic: "Money, payments or the wallet",
      status: "open",
      from: "Chika Eze",
      lastMessageAt: "2026-12-13T09:00:00.000Z",
    },
  ],
  notes: [{ id: "n1", text: "Owner prefers WhatsApp", byName: "Ada Obi", at: "2026-12-14T09:00:00.000Z" }],
  invoices: [
    {
      id: "i1",
      number: "FWX-2026-000001",
      totalKobo: 2_687_500,
      issuedAt: "2026-12-15T09:00:00.000Z",
      planName: "Starter",
    },
  ],
};
const EVENTS = [
  {
    id: "e1",
    at: "2026-12-14T09:00:00.000Z",
    title: "Renewals paused",
    detail: "Asked by the owner",
    actor: "Ada Obi (Fowlex)",
    tone: "info",
    kind: "console",
  },
  {
    id: "e2",
    at: "2026-12-13T09:00:00.000Z",
    title: "Paid ₦26,875.00",
    detail: "bill_abc",
    actor: "Paystack",
    tone: "success",
    kind: "payment",
  },
];

function server(reply: (call: Call) => Response = () => new Response("{}")) {
  const calls: Call[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path: string, init?: RequestInit) => {
      const call = {
        method: init?.method ?? "GET",
        path,
        body: init?.body ? JSON.parse(String(init.body)) : undefined,
      };
      calls.push(call);
      if (call.method === "GET" && path.endsWith("/billing")) return new Response(JSON.stringify(BILLING));
      if (call.method === "GET" && path.endsWith("/profile")) return new Response(JSON.stringify(PROFILE));
      if (call.method === "GET" && /\/timeline(\?|$)/.test(path)) {
        const page = Number(new URL(path, "https://x").searchParams.get("page") ?? 1);
        return new Response(JSON.stringify({ rows: EVENTS, total: page > 1 ? 120 : EVENTS.length, page, size: 50 }));
      }
      if (call.method === "GET" && path.endsWith("/visit")) return new Response(JSON.stringify({ visits: [] }));
      if (call.method === "GET") return new Response(JSON.stringify(business()));
      return reply(call);
    }),
  );
  return calls;
}

describe("a business's features and limits", () => {
  it("shows what's on, who switched what and why, and the limits", async () => {
    server();
    render(<BusinessPage businessId="b1" canOverride />);
    const panel = await screen.findByRole("region", { name: "Features and limits" });
    expect(screen.getByRole("heading", { name: "Harbour Birds" })).toBeTruthy();
    expect(within(panel).getByText(/On Starter \(version 1\)/)).toBeTruthy();
    expect(
      within(panel).getByText(/Switched by Ada Obi on 14 Dec 2026, until changed: “Trying payroll for a month”/),
    ).toBeTruthy();
    expect(within(panel).getAllByText("Off").length).toBeGreaterThan(0);
    expect(within(panel).getAllByText("Paused by Fowlex")).toHaveLength(1);
  });

  it("switches the hatchery on until a date, with a reason, and reads the business again", async () => {
    const calls = server();
    render(<BusinessPage businessId="b1" canOverride />);
    const panel = await screen.findByRole("region", { name: "Features and limits" });
    fireEvent.click(within(panel).getByRole("button", { name: "Change Hatchery" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("radio", { name: "On" }));
    fireEvent.click(within(dialog).getByRole("radio", { name: "Until a date" }));
    fireEvent.change(within(dialog).getByLabelText("Ends on"), { target: { value: "2027-01-31" } });
    fireEvent.change(within(dialog).getByLabelText("Why"), { target: { value: "Trying it before buying Pro" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(calls.filter((c) => c.method === "GET" && c.path.endsWith("/features")).length).toBe(2));
    expect(calls.find((c) => c.method === "POST")).toEqual({
      method: "POST",
      path: "/api/businesses/b1/features",
      body: { key: "hatchery", on: true, endsAt: "2027-01-31T23:59:59+01:00", reason: "Trying it before buying Pro" },
    });
  });

  it("sets a limit to unlimited, and shows a refusal under its field", async () => {
    const calls = server((call) =>
      (call.body as { reason: string }).reason === "short"
        ? new Response(JSON.stringify({ error: { code: "reason_required", message: "Say why.", field: "reason" } }), {
            status: 400,
          })
        : new Response("{}"),
    );
    render(<BusinessPage businessId="b1" canOverride />);
    const panel = await screen.findByRole("region", { name: "Features and limits" });
    fireEvent.click(within(panel).getByRole("button", { name: "Change Team" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText("Team allowed"), { target: { value: "" } });
    fireEvent.change(within(dialog).getByLabelText("Why"), { target: { value: "short" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    expect(await within(dialog).findByText("Say why.")).toBeTruthy();
    fireEvent.change(within(dialog).getByLabelText("Why"), { target: { value: "Growing team this year" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(calls.filter((c) => c.method === "POST").length).toBe(2));
    expect(calls.filter((c) => c.method === "POST")[1].body).toEqual({
      key: "team",
      value: null,
      endsAt: null,
      reason: "Growing team this year",
    });
  });

  it("takes a switch off with a reason", async () => {
    const calls = server();
    render(<BusinessPage businessId="b1" canOverride />);
    const panel = await screen.findByRole("region", { name: "Features and limits" });
    fireEvent.click(within(panel).getByRole("button", { name: "Take the switch off Payroll" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText("Why"), { target: { value: "Month is over now" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Take it off" }));
    await waitFor(() =>
      expect(calls.find((c) => c.method === "DELETE")).toEqual({
        method: "DELETE",
        path: "/api/businesses/b1/features/payroll",
        body: { reason: "Month is over now" },
      }),
    );
  });

  it("is read-only for staff who can't switch features", async () => {
    server();
    render(<BusinessPage businessId="b1" canOverride={false} />);
    const panel = await screen.findByRole("region", { name: "Features and limits" });
    expect(within(panel).queryByRole("button", { name: /Change/ })).toBeNull();
  });
});

describe("a business's page (plan step 7.3)", () => {
  it("says who it is and where it stands, with tabs in the address and a facts rail", async () => {
    nav.query = "";
    server();
    render(<BusinessPage businessId="b1" canOverride />);
    expect(await screen.findByRole("heading", { level: 1, name: "Harbour Birds" })).toBeTruthy();
    expect(await screen.findByText("chika@harbour.ng")).toBeTruthy();
    const tabs = within(screen.getByRole("navigation", { name: "Sections" }));
    expect(tabs.getByRole("link", { name: "Overview" }).getAttribute("aria-current")).toBe("page");
    expect(tabs.getByRole("link", { name: "Timeline" }).getAttribute("href")).toBe("/businesses/b1?tab=timeline");
    const rail = within(screen.getByRole("complementary", { name: "Facts" }));
    expect(rail.getByText("Chika Eze (chika@harbour.ng)")).toBeTruthy();
    expect(rail.getByText("NG · NGN")).toBeTruthy();
    expect(rail.getByText("Frozen")).toBeTruthy();
    // The overview: where each part stands, the freeze, and what happened lately.
    expect(await screen.findByText(/Withdrawals are frozen by Bola: Checking a disputed payment/)).toBeTruthy();
    expect(screen.getByText("1 farm · 2 people")).toBeTruthy();
    expect(within(screen.getByRole("region", { name: "Lately" })).getByText("Renewals paused")).toBeTruthy();
  });

  it("shows on its overview how often its farms are logged and its owners open Fowlex", async () => {
    nav.query = "";
    server();
    render(<BusinessPage businessId="b1" canOverride />);
    const panel = await screen.findByRole("region", { name: "How often it uses Fowlex" });
    const farm = within(within(panel).getByRole("list", { name: "Farms" })).getByRole("listitem");
    expect(farm.textContent).toBe("North FarmLogged 5/7 days · 19/28 · last 23 Dec");
    const owner = within(within(panel).getByRole("list", { name: "Owners" })).getByRole("listitem");
    expect(owner.textContent).toBe("Chika EzeOpened Fowlex 3 of the last 7 days · 10 of 28Last 22 Dec");
  });

  it("shows its features, profile and timeline while billing is slow, then billing (17.12)", async () => {
    nav.query = "";
    let landBilling!: () => void;
    const billingLands = new Promise<void>((resolve) => (landBilling = resolve));
    server();
    const answer = vi.mocked(fetch).getMockImplementation()!;
    vi.mocked(fetch).mockImplementation(async (path, init) => {
      if (String(path).endsWith("/billing")) await billingLands;
      return answer(path, init);
    });
    render(<BusinessPage businessId="b1" canOverride />);
    expect(await screen.findByRole("heading", { name: "Harbour Birds" })).toBeTruthy();
    expect(await screen.findByText("1 farm · 2 people")).toBeTruthy();
    expect(within(screen.getByRole("region", { name: "Lately" })).getByText("Renewals paused")).toBeTruthy();
    await act(async () => landBilling());
  });

  it("never states a fact it hasn't loaded: skeletons while the profile and billing are on their way", async () => {
    nav.query = "";
    server();
    const answer = vi.mocked(fetch).getMockImplementation()!;
    vi.mocked(fetch).mockImplementation(async (path, init) =>
      /\/(profile|billing)$/.test(String(path)) ? new Promise<Response>(() => {}) : answer(path, init),
    );
    render(<BusinessPage businessId="b1" canOverride />);
    expect(await screen.findByRole("heading", { name: "Harbour Birds" })).toBeTruthy();
    const page = document.body.textContent!;
    for (const guess of ["Not set", "No plan", "…", "None"]) expect(page, guess).not.toContain(guess);
    expect(within(screen.getByRole("region", { name: "Facts" })).getByText("Business ID")).toBeTruthy();
  });

  it("says Not set and No plan only once the profile has loaded and really is empty", async () => {
    nav.query = "";
    server();
    const answer = vi.mocked(fetch).getMockImplementation()!;
    vi.mocked(fetch).mockImplementation(async (path, init) =>
      String(path).endsWith("/profile")
        ? new Response(JSON.stringify({ ...PROFILE, plan: null, people: [] }))
        : answer(path, init),
    );
    render(<BusinessPage businessId="b1" canOverride />);
    expect(await screen.findByText("No plan")).toBeTruthy();
    expect(within(screen.getByRole("region", { name: "Facts" })).getAllByText("Not set").length).toBe(2);
  });

  it("says billing didn't load in its own place, the rest carrying on", async () => {
    nav.query = "tab=billing";
    server();
    const answer = vi.mocked(fetch).getMockImplementation()!;
    vi.mocked(fetch).mockImplementation(async (path, init) =>
      String(path).endsWith("/billing")
        ? new Response(JSON.stringify({ error: { code: "x", message: "Away." } }), { status: 500 })
        : answer(path, init),
    );
    vi.spyOn(console, "warn").mockImplementation(() => {});
    render(<BusinessPage businessId="b1" canOverride />);
    expect(await screen.findByText("Billing didn't load.")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Harbour Birds" })).toBeTruthy();
  });

  it("offers every subscription action on its billing tab, and its invoices", async () => {
    nav.query = "tab=billing";
    server();
    render(<BusinessPage businessId="b1" canOverride canDeal canChange canRefund />);
    for (const name of [
      "Change plan, interval or farms",
      "Move a date",
      "Give free months",
      "Pause renewals",
      "Cancel the subscription",
      "New deal",
    ])
      expect(await screen.findByRole("button", { name })).toBeTruthy();
    expect(screen.getAllByRole("button", { name: /Refund/ }).length).toBeGreaterThan(0);
    expect(within(screen.getByRole("region", { name: "Invoices" })).getByText("FWX-2026-000001")).toBeTruthy();
  });

  it("shows farms and houses, and people with their roles", async () => {
    nav.query = "tab=people";
    server();
    render(<BusinessPage businessId="b1" canOverride />);
    const farms = within(await screen.findByRole("region", { name: "Farms" }));
    expect(farms.getByText("2 houses")).toBeTruthy();
    expect(farms.getByText("1 house")).toBeTruthy();
    expect(farms.getByText("Closed")).toBeTruthy();
    const people = within(screen.getByRole("region", { name: "People" }));
    expect(people.getByText("Owner")).toBeTruthy();
    expect(people.getByText("Off")).toBeTruthy();
  });

  it("measures usage against the plan's limits", async () => {
    server();
    render(<BusinessPage businessId="b1" canOverride />);
    const usage = within(await screen.findByRole("region", { name: "Usage" }));
    expect(usage.getByRole("meter", { name: "Farms: 1 of 1" })).toBeTruthy();
    expect(usage.getByRole("meter", { name: "Active batches: 3 of unlimited" })).toBeTruthy();
  });

  it("shows the wallet, its latest movements and how withdrawals work", async () => {
    nav.query = "tab=wallet";
    server();
    render(<BusinessPage businessId="b1" canOverride />);
    expect(await screen.findByText("₦96,000.00")).toBeTruthy();
    const withdrawals = within(screen.getByRole("region", { name: "Withdrawals" }));
    expect(withdrawals.getByText("GTBank ••••••4081")).toBeTruthy();
    expect(withdrawals.getByText("No, owners only")).toBeTruthy();
    expect(withdrawals.getByText(/Frozen .* by Bola: Checking a disputed payment/)).toBeTruthy();
    expect(within(screen.getByRole("region", { name: "Wallet lines" })).getByText("+₦100,000.00")).toBeTruthy();
    // Funding it is for treasury and super admins: locked, and says who can.
    const fund = screen.getByRole("button", { name: "Fund the wallet" });
    expect(fund.getAttribute("aria-disabled")).toBe("true");
  });

  it("treasury funds the wallet from its tab, and the page reads the wallet again", async () => {
    nav.query = "tab=wallet";
    const calls = server(() => new Response(JSON.stringify({ amountKobo: 5_000_000, again: false })));
    render(
      <ConsoleProvider role="treasury">
        <BusinessPage businessId="b1" canOverride />
      </ConsoleProvider>,
    );
    await screen.findByText("₦96,000.00");
    fireEvent.click(screen.getByRole("button", { name: "Fund the wallet" }));
    const sheet = screen.getByRole("dialog", { name: "Fund Harbour Birds's wallet" });
    fireEvent.change(within(sheet).getByLabelText("Amount"), { target: { value: "50000" } });
    fireEvent.change(within(sheet).getByLabelText("Why"), { target: { value: "Making up for the outage" } });
    fireEvent.change(within(sheet).getByLabelText("Type Harbour Birds to confirm"), {
      target: { value: "Harbour Birds" },
    });
    fireEvent.click(within(sheet).getByRole("button", { name: "Add ₦50,000.00" }));
    await waitFor(() =>
      expect(calls.some((c) => c.path === "/api/businesses/b1/wallet" && c.method === "POST")).toBe(true),
    );
    await waitFor(() => expect(calls.filter((c) => c.path === "/api/businesses/b1/profile").length).toBe(2));
  });

  it("lists support messages and adds a private note, then reads the timeline again", async () => {
    nav.query = "tab=support";
    const calls = server(() => new Response(JSON.stringify({ note: {} }), { status: 201 }));
    render(
      <ConsoleProvider role="support">
        <BusinessPage businessId="b1" canOverride />
      </ConsoleProvider>,
    );
    const support = within(await screen.findByRole("region", { name: "Support messages" }));
    expect(support.getByRole("link", { name: /Money, payments or the wallet/ }).getAttribute("href")).toBe(
      "/support/s1",
    );
    const notes = within(screen.getByRole("region", { name: "Private notes" }));
    expect(notes.getByText("Owner prefers WhatsApp")).toBeTruthy();
    fireEvent.change(notes.getByLabelText("A private note"), { target: { value: "Called about the freeze" } });
    fireEvent.click(notes.getByRole("button", { name: "Add note" }));
    await waitFor(() =>
      expect(calls.find((c) => c.method === "POST")).toEqual({
        method: "POST",
        path: "/api/businesses/b1/notes",
        body: { text: "Called about the freeze" },
      }),
    );
    await waitFor(() => expect(calls.filter((c) => c.path.endsWith("/timeline")).length).toBe(2));
  });

  it("locks the note for a role that can't write one, and says who can", async () => {
    nav.query = "tab=support";
    server();
    render(<BusinessPage businessId="b1" canOverride />);
    const notes = within(await screen.findByRole("region", { name: "Private notes" }));
    fireEvent.change(notes.getByLabelText("A private note"), { target: { value: "Hello" } });
    expect(notes.getByRole("button", { name: "Add note" }).getAttribute("aria-disabled")).toBe("true");
    expect(notes.getByRole("tooltip", { hidden: true }).textContent).toMatch(/can do this\. You're Read only\./);
  });

  it("shows everything that happened on its timeline", async () => {
    nav.query = "tab=timeline";
    server();
    render(<BusinessPage businessId="b1" canOverride />);
    const panel = within(await screen.findByRole("region", { name: "Timeline" }));
    expect(await panel.findByText("Renewals paused")).toBeTruthy();
    expect(panel.getByText("Ada Obi (Fowlex)")).toBeTruthy();
    expect(panel.getByText("Asked by the owner")).toBeTruthy();
    expect(panel.getByText("Paid ₦26,875.00")).toBeTruthy();
  });

  it("pages its timeline, keeping the page in the address", async () => {
    nav.query = "tab=timeline&timelinePage=2";
    const calls = server();
    render(<BusinessPage businessId="b1" canOverride />);
    const panel = within(await screen.findByRole("region", { name: "Timeline" }));
    expect(await panel.findByText("51–100")).toBeTruthy();
    expect(calls.some((c) => c.path === "/api/businesses/b1/timeline?page=2")).toBe(true);
    fireEvent.click(panel.getByRole("button", { name: /Next/ }));
    expect(nav.replace).toHaveBeenLastCalledWith("/businesses/b1?tab=timeline&timelinePage=3", { scroll: false });
    fireEvent.click(panel.getByRole("button", { name: /Previous/ }));
    expect(nav.replace).toHaveBeenLastCalledWith("/businesses/b1?tab=timeline", { scroll: false });
  });

  it("says what went wrong when the business can't be read", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(JSON.stringify({ error: { code: "not_found", message: "That business doesn't exist." } }), {
            status: 404,
          }),
      ),
    );
    render(<BusinessPage businessId="nope" canOverride />);
    expect(await screen.findByText("That business doesn't exist.")).toBeTruthy();
  });
});
