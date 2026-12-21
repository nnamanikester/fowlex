// @vitest-environment jsdom
import * as React from "react";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ReadOnlyGate, SHOWN_KEY } from "./read-only-gate";
import { Fab, ReadOnlyBanner } from "@/components/kit";
import { Button } from "@/components/ui/button";
import { Menu, MenuItem } from "@/components/ui/menu";
import { ToggleSwitch } from "@/components/ui/toggle-switch";
import { authRequest } from "@/lib/auth/client";
import type { ReadOnlyOffer } from "@/lib/billing/offer";

const nav = vi.hoisted(() => ({ path: "/batches", refresh: vi.fn() }));
vi.mock("next/navigation", () => ({
  usePathname: () => nav.path,
  useRouter: () => ({ refresh: nav.refresh, push: vi.fn(), replace: vi.fn() }),
}));

HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
  this.open = true;
};
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
  this.open = false;
};

const plan = (key: string, name: string, monthlyKobo: number, features: string[] = []) => ({
  id: key,
  key,
  name,
  description: `${name} for a farm.`,
  monthlyKobo,
  yearlyKobo: monthlyKobo * 10,
  farmsIncluded: 1,
  extraFarmKobo: null,
  features: features as ReadOnlyOffer["features"],
  limits: { farms: null, team: null, active_batches: null, houses: key === "starter" ? 2 : null },
  current: key === "starter",
});

/** A business whose trial ended with no card: on Starter, using all its houses. */
const ENDED: ReadOnlyOffer = {
  reason: "trial_ended",
  plans: [plan("growth", "Growth", 5_000_000), plan("starter", "Starter", 2_500_000)],
  current: "starter",
  interval: "monthly",
  farmsPaidFor: 1,
  activeFarms: 1,
  deal: null,
  settings: { vatOn: false, vatRate: 0 },
  usage: [{ key: "houses", used: 2, limit: 2 }],
  features: [],
};

const saved = vi.fn();
const assign = vi.fn();
let fetched: { url: string; method: string; body: unknown }[] = [];

beforeEach(() => {
  nav.path = "/batches";
  saved.mockReset();
  assign.mockReset();
  fetched = [];
  vi.stubGlobal("location", { ...window.location, assign });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit) => {
      fetched.push({ url, method: init.method ?? "GET", body: init.body ? JSON.parse(String(init.body)) : null });
      if (url === "/api/customers")
        return new Response(JSON.stringify({ error: { code: "read_only", message: "Read-only." } }), { status: 403 });
      return new Response(JSON.stringify({ url: "https://checkout.paystack.com/abc" }), { status: 200 });
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  sessionStorage.clear();
});

/** A page of the app: things that change records, and things that only read. */
function Page() {
  return (
    <main>
      <Button onClick={saved}>New batch</Button>
      <Button variant="ghost" changes onClick={saved}>
        Delete record
      </Button>
      <Button variant="secondary" onClick={saved}>
        Filters
      </Button>
      <Button changes={false} onClick={saved}>
        Show these days
      </Button>
      <a href="/api/reports/sales?format=csv" download>
        Export CSV
      </a>
      <Fab label="Add a customer" icon={null} onClick={saved} />
      <ToggleSwitch checked={false} onChange={saved} ariaLabel="Remind me" />
      <Menu label="Batch actions" trigger={(p) => <button {...p}>More</button>}>
        <MenuItem changes onSelect={saved}>
          Edit batch
        </MenuItem>
      </Menu>
    </main>
  );
}

function App({
  offer = ENDED,
  canPay = true,
  waiting = false,
}: {
  offer?: ReadOnlyOffer | null;
  canPay?: boolean;
  waiting?: boolean;
}) {
  return (
    <ReadOnlyGate offer={offer} canPay={canPay} waiting={waiting}>
      {offer && <ReadOnlyBanner canPay={canPay} reason={offer.reason} />}
      <Page />
    </ReadOnlyGate>
  );
}

const modal = () => screen.queryByRole("dialog", { name: "Fowlex is read-only for now" });
const closeModal = () => fireEvent.click(within(modal()!).getByRole("button", { name: "Keep looking around" }));

describe("a business whose trial ended without a card", () => {
  it("sees the modal on the page: what happened, and the plans with the recommended one marked", () => {
    render(<App />);
    const dialog = modal()!;
    expect(dialog).not.toBeNull();
    expect(dialog.textContent).toContain("Your free trial has ended.");
    expect(dialog.textContent).toContain("Everything you recorded is safe");
    const plans = within(dialog)
      .getAllByRole("listitem")
      .map((li) => li.getAttribute("aria-label"));
    expect(plans).toEqual(["Starter", "Growth"]);
    // Every house is used: Growth has room, so it's the one recommended.
    const growth = within(dialog).getByRole("listitem", { name: "Growth" });
    expect(within(growth).getByText("Recommended")).toBeTruthy();
    expect(within(growth).getByRole("button", { name: "Pay ₦50,000 for Growth" })).toBeTruthy();
    expect(within(dialog).getByRole("button", { name: "Pay ₦25,000 for Starter" })).toBeTruthy();
  });

  it("on the top plan, recommends carrying on with it", () => {
    render(<App offer={{ ...ENDED, current: "growth", usage: [] }} />);
    const growth = within(modal()!).getByRole("listitem", { name: "Growth" });
    expect(within(growth).getByText("Recommended")).toBeTruthy();
    expect(growth.textContent).toContain("everything carries on just as it was");
  });

  it("after closing it, nothing that changes a record works, and tapping one reopens the modal", async () => {
    render(<App />);
    closeModal();
    expect(modal()).toBeNull();

    for (const name of ["New batch", "Delete record", "Add a customer", "Remind me"]) {
      const control = screen.getByRole(name === "Remind me" ? "switch" : "button", { name });
      expect(control.getAttribute("aria-disabled")).toBe("true");
      fireEvent.click(control);
      expect(saved).not.toHaveBeenCalled();
      const dialog = modal()!;
      expect(dialog).not.toBeNull();
      expect(within(dialog).getByRole("note").textContent).toContain("That would change your records");
      closeModal();
    }

    fireEvent.click(screen.getByRole("button", { name: "More" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Edit batch" }));
    expect(saved).not.toHaveBeenCalled();
    expect(modal()).not.toBeNull();
  });

  it("still reads, filters and exports", () => {
    render(<App />);
    closeModal();
    fireEvent.click(screen.getByRole("button", { name: "Filters" }));
    fireEvent.click(screen.getByRole("button", { name: "Show these days" }));
    expect(saved).toHaveBeenCalledTimes(2);
    const exportLink = screen.getByRole("link", { name: "Export CSV" });
    expect(exportLink.getAttribute("href")).toBe("/api/reports/sales?format=csv");
    expect(exportLink.hasAttribute("download")).toBe(true);
    expect(modal()).toBeNull();
  });

  it("opens once a visit: not again on the next page, only on a blocked tap or a change the server refuses", async () => {
    const { rerender } = render(<App />);
    closeModal();
    nav.path = "/customers";
    rerender(<App />);
    expect(modal()).toBeNull();
    nav.path = "/sales";
    rerender(<App />);
    expect(modal()).toBeNull();

    await act(() => authRequest("/api/customers", "POST", { name: "Mama Chidi" }).catch(() => undefined));
    expect(within(modal()!).getByRole("note")).toBeTruthy();
  });

  it("once per browser session: a reload doesn't show it again, a new visit does", () => {
    render(<App />);
    expect(modal()).not.toBeNull();
    expect(sessionStorage.getItem(SHOWN_KEY)).toBe("1");
    closeModal();
    cleanup();
    // The app opened again in the same visit (a reload): not again.
    render(<App />);
    expect(modal()).toBeNull();
    cleanup();
    // A new visit (the session's storage is gone): once more.
    sessionStorage.clear();
    render(<App />);
    expect(modal()).not.toBeNull();
  });

  it("waits for the two-step setup: one ask after the other, and the setup's own buttons work", () => {
    // The two-step setup is showing in place of the page.
    const { rerender } = render(<App waiting />);
    expect(modal()).toBeNull();
    expect(sessionStorage.getItem(SHOWN_KEY)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "New batch" }));
    expect(saved).toHaveBeenCalledTimes(1);
    // Done or put off ("Not now"): the plans come next, once.
    rerender(<App />);
    expect(modal()).not.toBeNull();
    closeModal();
    rerender(<App />);
    expect(modal()).toBeNull();
  });

  it("opens on the first page it can, when the visit starts on billing", () => {
    nav.path = "/settings/billing";
    const { rerender } = render(<App />);
    expect(modal()).toBeNull();
    nav.path = "/batches";
    rerender(<App />);
    expect(modal()).not.toBeNull();
  });

  it("the banner says what happened, and opens the plans again", () => {
    render(<App />);
    closeModal();
    const banner = screen.getByRole("status", { name: "Read-only" });
    expect(banner.textContent).toContain("Your trial has ended: read-only until it's paid.");
    fireEvent.click(within(banner).getByRole("button", { name: "See plans" }));
    expect(modal()).not.toBeNull();
    expect(within(modal()!).queryByRole("note")).toBeNull();
  });

  it("an owner pays from it: Paystack's checkout for the plan chosen", async () => {
    render(<App />);
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Pay ₦50,000 for Growth" })));
    expect(fetched).toEqual([
      { url: "/api/billing/checkout", method: "POST", body: { plan: "growth", interval: "monthly", farms: 1 } },
    ]);
    expect(assign).toHaveBeenCalledWith("https://checkout.paystack.com/abc");
  });

  it("is paid for yearly too, at the yearly price", async () => {
    render(<App />);
    fireEvent.click(screen.getByRole("radio", { name: /Yearly/ }));
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Pay ₦250,000 for Starter" })));
    expect(fetched[0].body).toEqual({ plan: "starter", interval: "yearly", farms: 1 });
  });

  it("staff who aren't the owner are asked to tell the owner, with nothing to pay", () => {
    render(<App canPay={false} />);
    const dialog = modal()!;
    expect(within(dialog).queryByRole("button", { name: /^Pay/ })).toBeNull();
    expect(within(dialog).getAllByText("Ask the owner to upgrade")).toHaveLength(2);
    expect(dialog.textContent).toContain("When an owner pays");
  });

  it("paying lifts it at once: once the business is paid up, everything works", () => {
    const { rerender } = render(<App />);
    closeModal();
    rerender(<App offer={null} />);
    expect(modal()).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "New batch" }));
    fireEvent.click(screen.getByRole("button", { name: "Add a customer" }));
    expect(saved).toHaveBeenCalledTimes(2);
  });

  it("leaves the billing page and help open: no modal there, and their buttons work", () => {
    nav.path = "/settings/billing";
    render(<App />);
    expect(modal()).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "New batch" }));
    expect(saved).toHaveBeenCalledTimes(1);
  });
});

describe("a trial waiting for its card", () => {
  it("adds a card for its own plan, and pays for another", async () => {
    render(<App offer={{ ...ENDED, reason: "no_card" }} />);
    const dialog = modal()!;
    expect(dialog.textContent).toContain("Your free trial starts when you add a card.");
    await act(async () => fireEvent.click(within(dialog).getByRole("button", { name: "Add a card" })));
    expect(fetched[0]).toMatchObject({ url: "/api/billing/card", method: "POST" });
    expect(assign).toHaveBeenCalledWith("https://checkout.paystack.com/abc");
  });
});

describe("with a deal that covers it", () => {
  it("starts the plan with nothing to pay, and refreshes", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({ paid: true }), { status: 200 })),
    );
    render(<App offer={{ ...ENDED, deal: { kind: "percent", value: 100, applies: "both" } }} />);
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Start Growth, covered by your deal" })));
    expect(nav.refresh).toHaveBeenCalled();
    expect(modal()).toBeNull();
  });

  it("shows why a payment couldn't start", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(JSON.stringify({ error: { code: "invalid", message: "Choose a plan." } }), { status: 400 }),
      ),
    );
    render(<App />);
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Pay ₦25,000 for Starter" })));
    expect(modal()!.textContent).toContain("Choose a plan.");
  });
});
