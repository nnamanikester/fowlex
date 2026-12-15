// @vitest-environment jsdom
import * as React from "react";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { BusinessList } from "./business-list";
import { BusinessPage } from "./business-page";
import { CORE_FEATURES } from "@/lib/plans/features";

const push = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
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
      if (call.method === "GET" && path.startsWith("/api/businesses?"))
        return new Response(
          JSON.stringify({
            businesses: [
              {
                id: "b1",
                name: "Harbour Birds",
                slug: "harbour-birds",
                status: "active",
                plan: { name: "Starter", version: 1 },
              },
              { id: "b2", name: "Green Acres", slug: "green-acres", status: "suspended", plan: null },
            ],
          }),
        );
      if (call.method === "GET" && path.endsWith("/billing"))
        return new Response(JSON.stringify({ subscription: null, plan: null, price: null, deal: null, deals: [] }));
      if (call.method === "GET") return new Response(JSON.stringify(business()));
      return reply(call);
    }),
  );
  return calls;
}

describe("the businesses list", () => {
  it("shows each business with its plan, searches by name on the server, and opens one", async () => {
    const calls = server();
    render(<BusinessList />);
    const table = await screen.findByRole("table", { name: "Businesses" });
    expect(within(table).getByText("Starter (v1)")).toBeTruthy();
    expect(within(table).getByText("Default plan")).toBeTruthy();
    fireEvent.change(screen.getByRole("searchbox", { name: "Search businesses by name" }), {
      target: { value: "harb" },
    });
    await waitFor(() => expect(calls.some((c) => c.path === "/api/businesses?q=harb")).toBe(true));
    fireEvent.click(within(table).getAllByRole("row", { name: "Open Green Acres" })[0]);
    expect(push).toHaveBeenCalledWith("/businesses/b2");
  });
});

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
