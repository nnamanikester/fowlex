// @vitest-environment jsdom
import * as React from "react";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { PlanEditor } from "./plan-editor";
import { type PlanDetail, PlanRecord } from "./plan-record";
import { PlansCatalog } from "./plans-catalog";
import type { CatalogPlan } from "@/lib/plans/catalog";
import { FEATURE_KEYS } from "@/lib/plans/features";

const nav = vi.hoisted(() => ({ query: "", push: vi.fn(), replace: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: nav.push, replace: nav.replace }),
  usePathname: () => "/plans",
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
beforeEach(() => window.localStorage.clear());
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  nav.query = "";
  nav.push.mockReset();
  nav.replace.mockReset();
});

const CORE = FEATURE_KEYS.slice(0, 6);
const plan = (fields: Partial<CatalogPlan> & { key: string; name: string }): CatalogPlan => ({
  id: `${fields.key}-id`,
  version: 1,
  description: `${fields.name} plan`,
  monthlyKobo: 2_500_000,
  yearlyKobo: 25_000_000,
  yearlySavingPercent: 17,
  farmsIncluded: 1,
  extraFarmKobo: null,
  limits: { farms: null, team: 5, houses: 10, active_batches: 10 },
  features: CORE,
  trial: { on: true, days: 14, cardNeeded: false },
  public: true,
  sortOrder: 1,
  isDefault: false,
  current: true,
  createdAt: "2026-11-16T09:00:00.000Z",
  archivedAt: null,
  subscribers: 0,
  businesses: 0,
  byVersion: [],
  trialing: 0,
  paying: 0,
  movingAtRenewal: 0,
  mrrKobo: 0,
  ...fields,
});
const STARTER = plan({
  key: "starter",
  name: "Starter",
  isDefault: true,
  subscribers: 6,
  paying: 5,
  byVersion: [{ version: 1, subscribers: 6 }],
  mrrKobo: 12_500_000,
  trialing: 1,
});
const PRO = plan({
  key: "pro",
  name: "Pro",
  version: 2,
  monthlyKobo: 13_500_000,
  yearlyKobo: 135_000_000,
  farmsIncluded: 5,
  extraFarmKobo: 1_500_000,
  features: [...FEATURE_KEYS],
  subscribers: 7,
  byVersion: [
    { version: 2, subscribers: 3 },
    { version: 1, subscribers: 4 },
  ],
  movingAtRenewal: 2,
  mrrKobo: 61_500_000,
});
const ENTERPRISE = plan({
  key: "enterprise",
  name: "Enterprise",
  monthlyKobo: 0,
  yearlyKobo: 0,
  public: false,
  trial: { on: false, days: 0, cardNeeded: false },
});
const OLD = plan({ key: "old", name: "Old Starter", archivedAt: "2026-12-01T09:00:00.000Z", public: false });
const VAT = { vatOn: true, vatRate: 7.5 };

type Call = { path: string; method: string; body?: Record<string, unknown> };
function api(handle: (c: Call) => unknown) {
  const calls: Call[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path: string, init: RequestInit = {}) => {
      const c = { path, method: init.method ?? "GET", body: init.body ? JSON.parse(String(init.body)) : undefined };
      calls.push(c);
      const out = handle(c);
      return out instanceof Response
        ? out
        : out === undefined
          ? new Response(null, { status: 204 })
          : new Response(JSON.stringify(out));
    }),
  );
  return calls;
}
const CATALOG = {
  plans: [STARTER, PRO, ENTERPRISE, OLD],
  totals: { plans: 3, subscribers: 13, paying: 11, mrrKobo: 74_000_000 },
  vat: VAT,
};
const sheet = (name: string) => screen.getByRole("dialog", { name });

describe("the plans catalog (the plans redo)", () => {
  it("shows what plans earn, each plan as a card opening its record, and views with counts", async () => {
    api(() => CATALOG);
    render(<PlansCatalog canEdit />);
    const strip = within(await screen.findByRole("region", { name: "Plans at a glance" }));
    expect(await strip.findByText("₦740,000")).toBeTruthy();
    expect(strip.getByText("2 on trial, free or paused")).toBeTruthy();
    const plans = within(screen.getByRole("list", { name: "Plans" }));
    // In use: archived ones are left out.
    expect(plans.getAllByRole("link").map((a) => a.getAttribute("href"))).toEqual([
      "/plans/starter",
      "/plans/pro",
      "/plans/enterprise",
    ]);
    const pro = within(plans.getByRole("link", { name: "Open Pro" }));
    expect(pro.getByText("v2: 3 · v1: 4")).toBeTruthy();
    expect(pro.getByText("₦615,000")).toBeTruthy();
    expect(pro.getByText("2 businesses moving at renewal")).toBeTruthy();
    expect(within(plans.getByRole("link", { name: "Open Enterprise" })).getByText("By deal")).toBeTruthy();
    expect(within(plans.getByRole("link", { name: "Open Starter" })).getByText("Default")).toBeTruthy();
    // On it, and how many of them pay: nobody reads the first as paying.
    expect(within(plans.getByRole("link", { name: "Open Starter" })).getByText("(5 paying)")).toBeTruthy();
    expect(screen.getByRole("link", { name: /Add a plan/ }).getAttribute("href")).toBe("/plans/new");

    fireEvent.click(screen.getByRole("button", { name: /^Archived/ }));
    expect(nav.replace).toHaveBeenCalledWith("/plans?view=archived", { scroll: false });
  });

  it("shows only the archived, the hidden, or a calm empty view", async () => {
    api(() => CATALOG);
    nav.query = "view=archived";
    render(<PlansCatalog canEdit={false} />);
    expect(await screen.findByRole("link", { name: "Open Old Starter" })).toBeTruthy();
    expect(screen.getAllByText("Archived").length).toBeGreaterThan(1);
    // Readers see no Add or Reorder.
    expect(screen.queryByRole("link", { name: /Add a plan/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /Reorder/ })).toBeNull();
    cleanup();
    api(() => ({ ...CATALOG, plans: [STARTER] }));
    nav.query = "view=hidden";
    render(<PlansCatalog canEdit />);
    expect(await screen.findByText("None here")).toBeTruthy();
  });

  it("compares every plan feature by feature in the matrix", async () => {
    api(() => CATALOG);
    nav.query = "tab=matrix";
    render(<PlansCatalog canEdit />);
    const matrix = await screen.findByRole("table", { name: "Feature matrix" });
    const row = (name: RegExp) => within(within(matrix).getByRole("row", { name })).getAllByRole("cell");
    expect(row(/^Monthly/).map((c) => c.textContent)).toEqual(["₦25,000", "₦135,000", "By deal"]);
    expect(row(/^Each extra farm/).map((c) => c.textContent)).toEqual(["None", "₦15,000", "None"]);
    expect(row(/^Payroll/).map((c) => c.querySelector("svg")!.getAttribute("aria-label"))).toEqual([
      "Not included",
      "Included",
      "Not included",
    ]);
    expect(within(matrix).getByRole("link", { name: "Pro" }).getAttribute("href")).toBe("/plans/pro");
    // Switching view keeps the tab.
    fireEvent.click(screen.getByRole("button", { name: /^All/ }));
    expect(nav.replace).toHaveBeenCalledWith("/plans?view=all&tab=matrix", { scroll: false });
  });

  it("reorders by drag, buttons or Alt+arrows, and saves the order once with a reason", async () => {
    const calls = api((c) => (c.method === "POST" ? {} : CATALOG));
    render(<PlansCatalog canEdit />);
    fireEvent.click(await screen.findByRole("button", { name: /Reorder/ }));
    const list = within(screen.getByRole("region", { name: "Reorder plans" }));
    fireEvent.click(list.getByRole("button", { name: "Move Pro up" }));
    fireEvent.keyDown(list.getByRole("listitem", { name: "3. Enterprise" }), { key: "ArrowUp", altKey: true });
    // Without Alt, arrows do nothing.
    fireEvent.keyDown(list.getByRole("listitem", { name: "1. Pro" }), { key: "ArrowDown" });
    fireEvent.dragStart(list.getByRole("listitem", { name: "3. Starter" }));
    fireEvent.dragOver(list.getByRole("listitem", { name: "1. Pro" }));
    fireEvent.dragEnd(list.getByRole("listitem", { name: "1. Starter" }));
    expect(list.getAllByRole("listitem").map((li) => li.getAttribute("aria-label"))).toEqual([
      "1. Starter",
      "2. Pro",
      "3. Enterprise",
    ]);
    fireEvent.click(list.getByRole("button", { name: "Save the order" }));
    const s = sheet("Save the order");
    expect(s.textContent).toContain("Starter, Pro, Enterprise");
    fireEvent.change(within(s).getByLabelText("Why"), { target: { value: "Enterprise is asked about more now" } });
    fireEvent.click(within(s).getByRole("button", { name: "Save the order" }));
    await waitFor(() => expect(calls.some((c) => c.path === "/api/plans/order")).toBe(true));
    expect(calls.find((c) => c.path === "/api/plans/order")!.body).toEqual({
      keys: ["starter", "pro", "enterprise", "old"],
      reason: "Enterprise is asked about more now",
    });
    await waitFor(() => expect(screen.queryByRole("region", { name: "Reorder plans" })).toBeNull());

    fireEvent.click(screen.getByRole("button", { name: /Reorder/ }));
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("region", { name: "Reorder plans" })).toBeNull();
  });

  it("says why it can't load", async () => {
    api(
      () =>
        new Response(JSON.stringify({ error: { code: "forbidden", message: "Your role can't do this." } }), {
          status: 403,
        }),
    );
    render(<PlansCatalog canEdit />);
    expect(await screen.findByText("Your role can't do this.")).toBeTruthy();
  });
});

const V1 = {
  ...PRO,
  id: "pro-v1",
  version: 1,
  current: false,
  monthlyKobo: 12_000_000,
  yearlyKobo: 120_000_000,
  limits: { ...PRO.limits, team: null },
  features: [...FEATURE_KEYS].filter((k) => k !== "priority_support"),
  subscribers: 4,
  createdByName: null,
};
const DETAIL: PlanDetail = {
  plan: PRO,
  versions: [{ ...PRO, subscribers: 3, createdByName: "Sade Admin" }, V1],
  subscribers: [
    {
      businessId: "b1",
      business: "Harbour Birds",
      version: 2,
      status: "active",
      interval: "monthly",
      farms: 6,
      paused: false,
      totalKobo: 16_125_000,
      monthlyKobo: 15_000_000,
      hasDeal: false,
      nextChargeAt: "2026-12-26T09:00:00.000Z",
      movingTo: null,
    },
    {
      businessId: "b2",
      business: "Sunrise Poultry",
      version: 1,
      status: "past_due",
      interval: "yearly",
      farms: 5,
      paused: true,
      totalKobo: 129_000_000,
      monthlyKobo: 0,
      hasDeal: true,
      nextChargeAt: null,
      movingTo: 2,
    },
    {
      businessId: "b3",
      business: "Green Acres",
      version: 1,
      status: "none",
      interval: null,
      farms: null,
      paused: false,
      totalKobo: null,
      monthlyKobo: 0,
      hasDeal: false,
      nextChargeAt: null,
      movingTo: null,
    },
  ],
  history: [
    {
      id: "h1",
      at: "2026-11-16T09:00:00.000Z",
      title: "Prices changed",
      reason: "New season's prices",
      actor: "Sade Admin (Fowlex)",
      tone: "warning",
    },
  ],
  vat: VAT,
};

describe("a plan's record", () => {
  it("shows its terms, what a business pays by priceOf, and its facts", async () => {
    api(() => DETAIL);
    render(<PlanRecord planKey="pro" canEdit />);
    expect(await screen.findByRole("heading", { name: "Pro" })).toBeTruthy();
    const pays = within(screen.getByRole("table", { name: "What a business pays" }));
    // Five farms included, seven with two extra at ₦15,000; VAT 7.5%.
    expect(pays.getByRole("row", { name: /^5 farms, monthly/ }).textContent).toContain("₦145,125.00");
    expect(pays.getByRole("row", { name: /^7 farms, monthly/ }).textContent).toContain("₦177,375.00");
    expect(screen.getByText("2 businesses")).toBeTruthy();
    // The key in the facts, to copy.
    expect(screen.getByText("pro", { selector: "code" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Copy the key" })).toBeTruthy();
    expect(screen.getByRole("link", { name: /Edit/ }).getAttribute("href")).toBe("/plans/pro/edit");
  });

  it("lists who's on it, by version, each opening its business", async () => {
    api(() => DETAIL);
    nav.query = "tab=subscribers";
    render(<PlanRecord planKey="pro" canEdit />);
    const table = await screen.findByRole("table", { name: "Subscribers" });
    expect(within(table).getByText("No subscription")).toBeTruthy();
    expect(within(table).getByText("Paused")).toBeTruthy();
    expect(within(table).getByText("₦1,290,000")).toBeTruthy();
    fireEvent.click(within(table).getAllByRole("row", { name: "Open Harbour Birds" })[0]);
    expect(nav.push).toHaveBeenCalledWith("/businesses/b1");
    fireEvent.click(screen.getByRole("button", { name: "Version: Any" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "v2 (3)" }));
    await waitFor(() =>
      expect(within(screen.getByRole("table", { name: "Subscribers" })).queryByText("Sunrise Poultry")).toBeNull(),
    );
  });

  it("compares versions, and shows the history", async () => {
    api(() => DETAIL);
    nav.query = "tab=versions";
    render(<PlanRecord planKey="pro" canEdit />);
    const diff = await screen.findByRole("table", { name: "Changes from v1 to v2" });
    expect(within(diff).getByRole("row", { name: /^Monthly/ }).textContent).toContain("₦120,000₦135,000");
    expect(within(diff).getByRole("row", { name: /^Team/ }).textContent).toContain("Unlimited5");
    expect(within(diff).getByRole("row", { name: /^Features added/ }).textContent).toContain("Priority support");
    expect(screen.getByText(/by Sade Admin/)).toBeTruthy();
    fireEvent.click(screen.getByRole("combobox", { name: "From version" }));
    fireEvent.click(screen.getByRole("option", { name: "v2" }));
    expect(await screen.findByText("No difference between these two.")).toBeTruthy();
    cleanup();
    api(() => DETAIL);
    nav.query = "tab=history";
    render(<PlanRecord planKey="pro" canEdit />);
    expect(await screen.findByText("Prices changed")).toBeTruthy();
    expect(screen.getByText("New season's prices")).toBeTruthy();
  });

  it("hides and archives with a reason, showing who stays; restores; and can't archive the default", async () => {
    let p = PRO;
    const calls = api((c) => {
      if (c.method === "POST") {
        if (c.path.endsWith("/archive")) p = { ...p, archivedAt: c.body!.archived ? "2026-12-16T09:00:00.000Z" : null };
        if (c.path.endsWith("/shown")) p = { ...p, public: c.body!.public as boolean };
        return undefined;
      }
      return { ...DETAIL, plan: p };
    });
    render(<PlanRecord planKey="pro" canEdit />);
    fireEvent.click(await screen.findByRole("button", { name: /Hide/ }));
    let s = sheet("Hide Pro");
    expect(s.textContent).toContain("The 7 businesses on it keep it");
    fireEvent.change(within(s).getByLabelText("Why"), { target: { value: "Only by request from now on" } });
    fireEvent.click(within(s).getByRole("button", { name: "Hide it" }));
    expect(await screen.findByText("Hidden")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Archive/ }));
    s = sheet("Archive Pro");
    expect(s.textContent).toContain("2 businesses set to move to it at renewal will stay where they are");
    fireEvent.change(within(s).getByLabelText("Why"), { target: { value: "Replaced by Pro Plus this year" } });
    fireEvent.click(within(s).getByRole("button", { name: "Archive it" }));
    expect(await screen.findByText("Archived")).toBeTruthy();
    expect(screen.queryByRole("link", { name: /Edit/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Restore/ }));
    s = sheet("Restore Pro");
    fireEvent.change(within(s).getByLabelText("Why"), { target: { value: "Customers still want it" } });
    fireEvent.click(within(s).getByRole("button", { name: "Restore it" }));
    await waitFor(() => expect(screen.queryByText("Archived")).toBeNull());
    expect(calls.filter((c) => c.method === "POST").map((c) => [c.path, c.body!.reason])).toEqual([
      ["/api/plans/pro/shown", "Only by request from now on"],
      ["/api/plans/pro/archive", "Replaced by Pro Plus this year"],
      ["/api/plans/pro/archive", "Customers still want it"],
    ]);
    cleanup();
    api(() => ({ ...DETAIL, plan: { ...STARTER, public: false } }));
    render(<PlanRecord planKey="starter" canEdit />);
    const archive = await screen.findByRole("button", { name: /Archive/ });
    expect(archive.getAttribute("aria-disabled")).toBe("true");
    expect(screen.getByRole("button", { name: /Show/ })).toBeTruthy();
  });

  it("shows readers no actions, and says when it can't be found", async () => {
    api(() => ({ ...DETAIL, plan: ENTERPRISE, subscribers: [] }));
    nav.query = "tab=subscribers";
    render(<PlanRecord planKey="enterprise" canEdit={false} />);
    expect(await screen.findByText("Nobody on it yet")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Archive/ })).toBeNull();
    cleanup();
    nav.query = "";
    api(() => ({ ...DETAIL, plan: ENTERPRISE }));
    render(<PlanRecord planKey="enterprise" canEdit={false} />);
    expect(await screen.findByText("Priced by deal, for each business.")).toBeTruthy();
    cleanup();
    api(
      () =>
        new Response(JSON.stringify({ error: { code: "not_found", message: "That plan doesn't exist." } }), {
          status: 404,
        }),
    );
    render(<PlanRecord planKey="gold" canEdit />);
    expect(await screen.findByText("That plan doesn't exist.")).toBeTruthy();
  });
});

describe("the plan editor", () => {
  it("edits with a live price, shows what's changed, then who it affects and what each pays, and saves with when they move", async () => {
    const preview = {
      newVersion: true,
      changesTerms: true,
      monthlyChangeKobo: 2_000_000,
      businesses: [
        {
          id: "b1",
          name: "Harbour Birds",
          version: 2,
          status: "active",
          interval: "monthly",
          farms: 6,
          hasDeal: false,
          nowKobo: 16_125_000,
          afterKobo: 18_275_000,
        },
        {
          id: "b3",
          name: "Green Acres",
          version: 1,
          status: "none",
          interval: null,
          farms: null,
          hasDeal: true,
          nowKobo: null,
          afterKobo: null,
        },
      ],
    };
    const calls = api((c) => (c.path.endsWith("/preview") ? preview : c.method === "PATCH" ? { plan: PRO } : DETAIL));
    render(<PlanEditor planKey="pro" />);
    const name = (await screen.findByLabelText("Name")) as HTMLInputElement;
    expect(name.value).toBe("Pro");
    // Nothing changed: no save bar at all.
    expect(screen.queryByRole("button", { name: "Save" })).toBeNull();
    // Limits left empty say so in the field; money is grouped as typed, and pasted commas are read.
    expect((screen.getByLabelText("Houses") as HTMLInputElement).placeholder).toBe("Unlimited");
    fireEvent.change(screen.getByLabelText("Monthly price"), { target: { value: "155000" } });
    expect((screen.getByLabelText("Monthly price") as HTMLInputElement).value).toBe("155,000");
    fireEvent.change(screen.getByLabelText("Yearly price"), { target: { value: "1,350,000" } });
    expect((screen.getByLabelText("Yearly price") as HTMLInputElement).value).toBe("1,350,000");
    // The preview follows: five farms, monthly, now ₦155,000 + VAT.
    const pays = within(screen.getByRole("list", { name: "What a business pays" }));
    expect(pays.getAllByText("₦166,625.00").length).toBeGreaterThan(0);
    const changed = within(screen.getByRole("region", { name: "What's changed" }));
    expect(changed.getByText("₦155,000")).toBeTruthy();
    fireEvent.click(screen.getByRole("checkbox", { name: /Priority support/ }));
    expect(changed.getByText("− Priority support")).toBeTruthy();
    expect(screen.getByText("Unsaved changes.")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    const s = await screen.findByRole("dialog", { name: "Save Pro" });
    expect(s.textContent).toContain("saved as version 3");
    expect(s.textContent).toContain("2 businesses are on Pro. Each moves at its next renewal.");
    expect(s.textContent).toContain("+₦20,000");
    const who = within(within(s).getByRole("table", { name: "Who this affects" }));
    expect(who.getByRole("row", { name: /Harbour Birds/ }).textContent).toContain("₦161,250₦182,750");
    expect(who.getByText(/no subscription yet · deal/)).toBeTruthy();
    fireEvent.click(within(s).getByRole("radio", { name: "Now" }));
    expect(s.textContent).toContain("They move to it now.");
    fireEvent.change(within(s).getByLabelText("Why"), { target: { value: "Raising Pro for next year" } });
    fireEvent.click(within(s).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(nav.push).toHaveBeenCalledWith("/plans/pro"));
    const sent = calls.find((c) => c.method === "PATCH")!.body!;
    expect(sent).toMatchObject({ reason: "Raising Pro for next year", move: "now", plan: { monthlyKobo: 15_500_000 } });
    expect((sent.plan as { features: string[] }).features).not.toContain("priority_support");
  });

  it("saves a change nobody's terms depend on without asking when, and says what's wrong", async () => {
    let refuse = true;
    const calls = api((c) => {
      if (c.path.endsWith("/preview"))
        return refuse
          ? new Response(
              JSON.stringify({
                error: {
                  code: "invalid_plan",
                  message: "Enter the monthly price as a whole amount.",
                  field: "monthlyKobo",
                },
              }),
              { status: 400 },
            )
          : {
              newVersion: false,
              changesTerms: false,
              monthlyChangeKobo: 0,
              businesses: [{ id: "b1", name: "Harbour Birds" }],
            };
      return c.method === "PATCH" ? { plan: PRO } : DETAIL;
    });
    render(<PlanEditor planKey="pro" />);
    fireEvent.change(await screen.findByLabelText("Description"), { target: { value: "Everything Fowlex does." } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("Enter the monthly price as a whole amount.")).toBeTruthy();
    refuse = false;
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    const s = await screen.findByRole("dialog", { name: "Save Pro" });
    expect(s.textContent).toContain("the 1 business on it see it at once");
    expect(within(s).queryByRole("radio")).toBeNull();
    fireEvent.change(within(s).getByLabelText("Why"), { target: { value: "Clearer words for sign-up" } });
    fireEvent.click(within(s).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(calls.find((c) => c.method === "PATCH")!.body).toMatchObject({ move: "never" }));
    // Leaving the page while changes are unsaved asks first.
    cleanup();
    api(() => DETAIL);
    render(<PlanEditor planKey="pro" />);
    fireEvent.change(await screen.findByLabelText("Name"), { target: { value: "Pro Plus" } });
    const leave = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(leave);
    expect(leave.defaultPrevented).toBe(true);
  });

  it("adds a plan: a trial, hidden or not, the default, and a price by deal", async () => {
    const calls = api((c) => (c.method === "POST" ? { ...PRO, key: "pro-plus", name: "Pro Plus" } : CATALOG));
    render(<PlanEditor planKey={null} />);
    fireEvent.change(await screen.findByLabelText("Name"), { target: { value: "Pro Plus" } });
    expect(screen.getByText(/Enter a monthly price to see it/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Monthly price"), { target: { value: "200000" } });
    fireEvent.change(screen.getByLabelText("Yearly price"), { target: { value: "2000000" } });
    expect(screen.getByText("Saves 17% against monthly.")).toBeTruthy();
    fireEvent.click(screen.getByRole("switch", { name: "Offer a free trial" }));
    fireEvent.click(screen.getByRole("switch", { name: "Card needed to start" }));
    fireEvent.click(screen.getByRole("switch", { name: "Offered at sign-up" }));
    fireEvent.click(screen.getByRole("switch", { name: "The default plan" }));
    fireEvent.click(screen.getByRole("button", { name: "Add the plan" }));
    const s = sheet("Add Pro Plus");
    expect(s.textContent).toContain("Hidden: Fowlex gives it by hand.");
    expect(s.textContent).toContain("New businesses get it");
    fireEvent.change(within(s).getByLabelText("Why"), { target: { value: "Big farms asked for more" } });
    fireEvent.click(within(s).getByRole("button", { name: "Add the plan" }));
    await waitFor(() => expect(nav.push).toHaveBeenCalledWith("/plans/pro-plus"));
    expect(calls.find((c) => c.method === "POST")!.body).toMatchObject({
      reason: "Big farms asked for more",
      plan: {
        name: "Pro Plus",
        monthlyKobo: 20_000_000,
        public: false,
        isDefault: true,
        trial: { on: true, days: 14, cardNeeded: true },
      },
    });
    cleanup();
    api(() => CATALOG);
    render(<PlanEditor planKey={null} />);
    fireEvent.change(await screen.findByLabelText("Name"), { target: { value: "Bespoke" } });
    fireEvent.click(screen.getByRole("button", { name: "Add the plan" }));
    expect(sheet("Add Bespoke").textContent).toContain("Priced by deal.");
    fireEvent.click(within(sheet("Add Bespoke")).getByRole("button", { name: "Cancel" }));
  });

  it("says why it can't load", async () => {
    api(
      () =>
        new Response(JSON.stringify({ error: { code: "not_found", message: "That plan doesn't exist." } }), {
          status: 404,
        }),
    );
    render(<PlanEditor planKey="gold" />);
    expect(await screen.findByText("That plan doesn't exist.")).toBeTruthy();
  });
});
