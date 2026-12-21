// @vitest-environment jsdom
import * as React from "react";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { SettingsDesk } from "./settings-desk";
import { SWITCHES } from "@/lib/plans/switches";

const nav = vi.hoisted(() => ({ query: "", replace: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: nav.replace }),
  usePathname: () => "/settings",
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
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  nav.query = "";
  nav.replace.mockReset();
  toast.success.mockReset();
});

const OVERVIEW = {
  can: { billing: true, support: true },
  company: {
    values: {
      companyName: "Fowlex Technologies Ltd",
      address: "12 Allen Avenue",
      taxNumber: "",
      vatOn: true,
      vatRate: 7.5,
    },
    lastChanged: { companyName: { byName: "Sade", at: "2026-12-03T10:00:00.000Z" } },
    history: [
      {
        id: "h1",
        at: "2026-12-03T10:00:00.000Z",
        byName: "Sade",
        kind: "company_tax",
        reason: "We registered the company",
        fields: ["companyName", "address"],
      },
    ],
  },
  billing: {
    values: { graceDays: 7, retryDays: [1, 3, 5], retentionDays: 365 },
    lastChanged: {},
    history: [],
  },
  fees: {
    history: [
      {
        id: "f1",
        at: "2026-12-01T10:00:00.000Z",
        byName: "Tunde",
        kind: "fee_schedule",
        reason: "Paystack's new fees",
        fields: [],
      },
    ],
  },
  support: {
    contacts: { whatsapp: "2348012345678", email: "help@fowlex.com" },
    macros: 3,
    lastChanged: {},
    history: [],
  },
  email: { from: "Fowlex <hello@fowlex.com>", replyTo: "", sending: false },
  security: { idleMinutes: 30, rememberDays: 30 },
  features: {
    rows: [
      {
        ...SWITCHES.find((s) => s.key === "payroll")!,
        on: true,
        plans: ["Growth", "Pro"],
        businesses: 12,
        everyone: false,
      },
      { ...SWITCHES.find((s) => s.key === "hatchery")!, on: true, plans: ["Pro"], businesses: 1, everyone: false },
      { ...SWITCHES.find((s) => s.key === "what_if")!, on: true, plans: [], businesses: 0, everyone: false },
      { ...SWITCHES.find((s) => s.key === "market")!, on: false, plans: [], businesses: 14, everyone: true },
    ],
    values: { payroll: true, hatchery: true, what_if: true, market: false },
    lastChanged: { market: { byName: "Tunde", at: "2026-12-21T10:00:00.000Z" } },
    history: [
      {
        id: "s1",
        at: "2026-12-21T10:00:00.000Z",
        byName: "Tunde",
        kind: "feature_switches",
        reason: "The market isn't built yet",
        fields: ["market"],
        turned: { market: false },
      },
    ],
  },
};

type Call = { path: string; method: string; body?: unknown };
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
        (path === "/api/settings"
          ? OVERVIEW
          : path.startsWith("/api/settings/sections/")
            ? {
                ...OVERVIEW,
                billing: {
                  ...OVERVIEW.billing,
                  values: (c.body as { values: unknown }).values,
                  lastChanged: { retryDays: { byName: "You", at: "2026-12-20T10:00:00.000Z" } },
                },
              }
            : path === "/api/settings/email/test"
              ? { sentTo: "sade@fowlex.com" }
              : path === "/api/settings/support"
                ? { contacts: OVERVIEW.support.contacts }
                : path === "/api/settings/support/sla"
                  ? { targets: { urgent: 1, high: 4, normal: 8, low: 24 } }
                  : path === "/api/settings/fees"
                    ? { schedules: [], plans: [] }
                    : {});
      return new Response(JSON.stringify(out));
    }),
  );
  return calls;
}

describe("Settings (the settings redo)", () => {
  it("shows sections down the side; each value says who changed it last; the section's history", async () => {
    api();
    render(<SettingsDesk />);
    const navList = within(await screen.findByRole("navigation", { name: "Sections" }));
    expect(navList.getAllByRole("button").map((b) => b.textContent?.trim())).toEqual([
      "Company and tax",
      "Billing",
      "Fees",
      "Support",
      "Email",
      "Security",
      "Features1 paused",
    ]);
    expect(screen.getByText("Changed by Sade, 3 Dec 2026")).toBeTruthy();
    expect(screen.getAllByText("Not changed yet").length).toBeGreaterThan(0);
    const history = within(screen.getByRole("region", { name: "History" }));
    expect(history.getByText(/changed company name, address/)).toBeTruthy();
    expect(history.getByText("“We registered the company”")).toBeTruthy();
    fireEvent.click(navList.getByRole("button", { name: /Billing/ }));
    expect(nav.replace).toHaveBeenLastCalledWith("/settings?section=billing", { scroll: false });
  });

  it("saves Billing on its own with a reason, edits retries, and discards", async () => {
    const calls = api();
    nav.query = "section=billing";
    render(<SettingsDesk />);
    const retries = within(await screen.findByRole("list", { name: "Retries" }));
    expect(screen.queryByText("Changes not saved")).toBeNull();
    fireEvent.change(retries.getByLabelText("Try 3, day"), { target: { value: "4" } });
    fireEvent.click(retries.getByRole("button", { name: "Remove try 4" }));
    fireEvent.click(screen.getByRole("button", { name: /Add a try/ }));
    fireEvent.change(screen.getByLabelText("Grace days after the last try"), { target: { value: "10" } });
    expect(screen.getByText("Changes not saved")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Discard changes" }));
    expect(screen.queryByText("Changes not saved")).toBeNull();
    fireEvent.change(within(screen.getByRole("list", { name: "Retries" })).getByLabelText("Try 3, day"), {
      target: { value: "4" },
    });
    fireEvent.change(screen.getByLabelText("Why"), { target: { value: "Gentler retries for farms" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Saved", expect.anything()));
    expect(calls.find((c) => c.path === "/api/settings/sections/billing")!.body).toEqual({
      values: { graceDays: 7, retryDays: [1, 4, 5], retentionDays: 365 },
      reason: "Gentler retries for farms",
    });
    expect(await screen.findByText("Changed by You, 20 Dec 2026")).toBeTruthy();
    // Clearing a number leaves it empty, not zero.
    fireEvent.change(screen.getByLabelText("Days data is kept once it only reads"), { target: { value: "" } });
    expect((screen.getByLabelText("Days data is kept once it only reads") as HTMLInputElement).value).toBe("");
  });

  it("asks before leaving a section with changes, and shows refusals beside their field", async () => {
    api((c) =>
      c.path === "/api/settings/sections/company"
        ? new Response(
            JSON.stringify({
              error: { code: "invalid", message: "Enter VAT's rate as a percentage, from 0 to 100.", field: "vatRate" },
            }),
            { status: 400 },
          )
        : undefined,
    );
    render(<SettingsDesk />);
    const name = await screen.findByLabelText("Company name");
    fireEvent.change(name, { target: { value: "Fowlex Ltd" } });
    fireEvent.click(screen.getByRole("switch", { name: "Charge VAT on subscriptions" }));
    fireEvent.click(screen.getByRole("switch", { name: "Charge VAT on subscriptions" }));
    fireEvent.change(screen.getByLabelText("VAT rate (%)"), { target: { value: "150" } });
    fireEvent.change(screen.getByLabelText("Address"), { target: { value: "1 New Road" } });
    fireEvent.change(screen.getByLabelText("Tax number"), { target: { value: "123" } });
    fireEvent.change(screen.getByLabelText("Why"), { target: { value: "New registration" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("Enter VAT's rate as a percentage, from 0 to 100.")).toBeTruthy();

    // Leaving: asked; keep editing stays; leave goes.
    const unload = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(unload);
    expect(unload.defaultPrevented).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: /Email/ }));
    const ask = within(screen.getByRole("dialog", { name: "Leave without saving?" }));
    fireEvent.click(ask.getByRole("button", { name: "Keep editing" }));
    expect(nav.replace).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: /Email/ }));
    fireEvent.click(
      within(screen.getByRole("dialog", { name: "Leave without saving?" })).getByRole("button", {
        name: "Leave without saving",
      }),
    );
    expect(nav.replace).toHaveBeenLastCalledWith("/settings?section=email", { scroll: false });
    fireEvent.click(screen.getByRole("button", { name: /Company and tax/ }));
  });

  it("shows Email with a test, Security, Fees and Support; hides what the role can't change", async () => {
    const calls = api();
    nav.query = "section=email";
    const { rerender } = render(<SettingsDesk />);
    expect(await screen.findByText("Off: emails are only logged")).toBeTruthy();
    expect(screen.getByText("The sender")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Send me a test email/ }));
    await waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith("Test email sent to sade@fowlex.com", expect.anything()),
    );
    nav.query = "section=security";
    rerender(<SettingsDesk />);
    expect(await screen.findByText("30 minutes without using the console")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Staff" }).getAttribute("href")).toBe("/staff");
    nav.query = "section=fees";
    rerender(<SettingsDesk />);
    expect(await screen.findByText(/changed fee schedule/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
    nav.query = "section=support";
    rerender(<SettingsDesk />);
    expect(await screen.findByText(/3 saved replies/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Manage them in Support" }).getAttribute("href")).toBe(
      "/support?tab=replies",
    );
    expect(calls.filter((c) => c.path === "/api/settings").length).toBeGreaterThan(1);
    cleanup();

    api((c) =>
      c.path === "/api/settings"
        ? { ...OVERVIEW, can: { billing: false, support: true }, support: { ...OVERVIEW.support, macros: 1 } }
        : c.path === "/api/settings/email/test"
          ? new Response(JSON.stringify({ error: { code: "x", message: "It didn't send." } }), { status: 500 })
          : undefined,
    );
    nav.query = "section=company";
    render(<SettingsDesk />);
    const sections = within(await screen.findByRole("navigation", { name: "Sections" }));
    expect(sections.queryByRole("button", { name: /Company/ })).toBeNull();
    expect(sections.queryByRole("button", { name: /Features/ })).toBeNull();
    expect(await screen.findByText(/1 saved reply\./)).toBeTruthy();
    fireEvent.click(sections.getByRole("button", { name: /Email/ }));
    cleanup();
    nav.query = "section=email";
    api((c) =>
      c.path === "/api/settings/email/test"
        ? new Response(JSON.stringify({ error: { code: "x", message: "It didn't send." } }), { status: 500 })
        : c.path === "/api/settings"
          ? { ...OVERVIEW, email: { ...OVERVIEW.email, sending: true, replyTo: "help@fowlex.com" } }
          : undefined,
    );
    render(<SettingsDesk />);
    expect(await screen.findByText("On (Resend)")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Send me a test email/ }));
    expect(await screen.findByText("It didn't send.")).toBeTruthy();
    cleanup();
    api(() => new Response(JSON.stringify({ error: { code: "forbidden", message: "Not for you." } }), { status: 403 }));
    render(<SettingsDesk />);
    expect(await screen.findByText("Not for you.")).toBeTruthy();
  });

  it("Features: in plans and Fowlex-wide, each with its effect, its reach and who changed it last", async () => {
    api();
    nav.query = "section=features";
    render(<SettingsDesk />);
    const inPlans = within(await screen.findByRole("region", { name: "In plans" }));
    const wide = within(screen.getByRole("region", { name: "Fowlex-wide" }));
    expect(inPlans.getByRole("switch", { name: "Payroll for every business" }).getAttribute("aria-checked")).toBe(
      "true",
    );
    expect(inPlans.getByText(/^On Growth and Pro: 12 businesses/)).toBeTruthy();
    expect(inPlans.getByText(/^On Pro: 1 business ·/)).toBeTruthy();
    expect(inPlans.getByText(/^In no plan yet/)).toBeTruthy();
    expect(inPlans.getByText(/Off: Payroll and attendance show as paused/)).toBeTruthy();
    expect(inPlans.queryByRole("switch", { name: /Market/ })).toBeNull();
    expect(wide.getByRole("switch", { name: "Market for every business" }).getAttribute("aria-checked")).toBe("false");
    expect(wide.getByText("Paused")).toBeTruthy();
    expect(wide.getByText("Every business: 14 businesses · Changed by Tunde, 21 Dec 2026")).toBeTruthy();
    const history = within(screen.getByRole("region", { name: "History" }));
    expect(history.getByText(/turned Market off/)).toBeTruthy();
    expect(history.getByText("“The market isn't built yet”")).toBeTruthy();
  });

  it("turning one off asks first, says what businesses will see, needs why, and saves at once", async () => {
    const calls = api((c) =>
      c.path === "/api/settings/sections/features"
        ? {
            ...OVERVIEW,
            features: {
              ...OVERVIEW.features,
              rows: OVERVIEW.features.rows.map((r) => (r.key === "payroll" ? { ...r, on: false } : r)),
              values: { ...OVERVIEW.features.values, payroll: false },
              lastChanged: { payroll: { byName: "You", at: "2026-12-21T12:00:00.000Z" } },
            },
          }
        : undefined,
    );
    nav.query = "section=features";
    render(<SettingsDesk />);
    fireEvent.click(await screen.findByRole("switch", { name: "Payroll for every business" }));
    const ask = within(screen.getByRole("dialog", { name: "Pause Payroll?" }));
    expect(ask.getByText(/12 businesses on Growth and Pro will see/)).toBeTruthy();
    expect(ask.getByText(/Fowlex has paused this for now\. Your records are safe\./)).toBeTruthy();
    expect(ask.getByText(/nobody can work out or pay a month's pay/)).toBeTruthy();
    // Nothing saved yet, and leaving asks.
    const unload = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(unload);
    expect(unload.defaultPrevented).toBe(true);

    // Keep it on: nothing changes.
    fireEvent.click(ask.getByRole("button", { name: "Keep it on" }));
    expect(screen.getByRole("switch", { name: "Payroll for every business" }).getAttribute("aria-checked")).toBe(
      "true",
    );
    expect(calls.some((c) => c.method === "PATCH")).toBe(false);

    // Again, with too short a why: refused before it's sent.
    fireEvent.click(screen.getByRole("switch", { name: "Payroll for every business" }));
    const again = within(screen.getByRole("dialog", { name: "Pause Payroll?" }));
    fireEvent.change(again.getByLabelText("Why"), { target: { value: "outage" } });
    fireEvent.click(again.getByRole("button", { name: "Pause for every business" }));
    expect(await again.findByText("Say why, in at least 10 characters.")).toBeTruthy();
    expect(calls.some((c) => c.method === "PATCH")).toBe(false);

    fireEvent.change(again.getByLabelText("Why"), { target: { value: "Paystack transfers are failing" } });
    fireEvent.click(again.getByRole("button", { name: "Pause for every business" }));
    await waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith("Payroll paused for every business", expect.anything()),
    );
    expect(calls.find((c) => c.path === "/api/settings/sections/features")!.body).toEqual({
      values: { payroll: false },
      reason: "Paystack transfers are failing",
    });
    expect(screen.getByRole("switch", { name: "Payroll for every business" }).getAttribute("aria-checked")).toBe(
      "false",
    );
    expect(await screen.findByText(/Changed by You, 21 Dec 2026/)).toBeTruthy();
    expect(screen.queryByText("Changes not saved")).toBeNull();
  });

  it("turning one back on is a change to save with why; a refusal shows in the confirm", async () => {
    const calls = api((c) =>
      c.path === "/api/settings/sections/features" &&
      (c.body as { values: Record<string, boolean> }).values.hatchery === false
        ? new Response(JSON.stringify({ error: { code: "x", message: "Something went wrong." } }), { status: 500 })
        : undefined,
    );
    nav.query = "section=features";
    render(<SettingsDesk />);
    const market = await screen.findByRole("switch", { name: "Market for every business" });
    fireEvent.click(market);
    expect(screen.queryByRole("dialog", { name: /Pause/ })).toBeNull();
    expect(screen.getByText("Not saved")).toBeTruthy();
    expect(screen.getByText("Changes not saved")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Discard changes" }));
    expect(screen.queryByText("Not saved")).toBeNull();
    fireEvent.click(screen.getByRole("switch", { name: "Market for every business" }));
    // Off again before saving: back as it was, with no question.
    fireEvent.click(screen.getByRole("switch", { name: "Market for every business" }));
    expect(screen.queryByRole("dialog", { name: /Pause/ })).toBeNull();
    expect(screen.queryByText("Changes not saved")).toBeNull();
    fireEvent.click(screen.getByRole("switch", { name: "Market for every business" }));
    fireEvent.change(screen.getByLabelText("Why"), { target: { value: "The market is ready to launch" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Saved", expect.anything()));
    expect(calls.find((c) => c.path === "/api/settings/sections/features")!.body).toEqual({
      values: { payroll: true, hatchery: true, what_if: true, market: true },
      reason: "The market is ready to launch",
    });

    // A refusal from the server stays in the confirm.
    fireEvent.click(screen.getByRole("switch", { name: "Hatchery for every business" }));
    const ask = within(screen.getByRole("dialog", { name: "Pause Hatchery?" }));
    expect(ask.getByText(/1 business on Pro will see/)).toBeTruthy();
    fireEvent.change(ask.getByLabelText("Why"), { target: { value: "Reminders are misfiring" } });
    fireEvent.click(ask.getByRole("button", { name: "Pause for every business" }));
    expect(await ask.findByText("Something went wrong.")).toBeTruthy();
  });

  it("says who a pause reaches when no plan has it, or when there are no plans", async () => {
    api((c) =>
      c.path === "/api/settings"
        ? {
            ...OVERVIEW,
            features: {
              ...OVERVIEW.features,
              rows: [
                ...OVERVIEW.features.rows.slice(2),
                { ...SWITCHES.find((s) => s.key === "layers")!, on: true, plans: [], businesses: 3, everyone: true },
              ],
              values: { what_if: true, market: false, layers: true },
              history: [],
            },
          }
        : undefined,
    );
    nav.query = "section=features";
    render(<SettingsDesk />);
    expect(await screen.findByText(/^No plans yet, so every business has it: 3 businesses/)).toBeTruthy();
    fireEvent.click(screen.getByRole("switch", { name: "What-if planner for every business" }));
    expect(
      within(screen.getByRole("dialog", { name: "Pause What-if planner?" })).getByText(
        /No business has it in its plan now; any that gets it will see/,
      ),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Keep it on" }));
    fireEvent.click(screen.getByRole("switch", { name: "Layers and eggs for every business" }));
    expect(
      within(screen.getByRole("dialog", { name: "Pause Layers and eggs?" })).getByText(
        /Every business \(3 businesses\) will see/,
      ),
    ).toBeTruthy();
  });
});
