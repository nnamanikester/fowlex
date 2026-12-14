// @vitest-environment jsdom
import * as React from "react";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { type PlanRow, PlansManager } from "./plans-manager";
import { CORE_FEATURES, FEATURE_KEYS } from "@/lib/plans/features";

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

const plan = (fields: Partial<PlanRow>): PlanRow => ({
  id: "p1",
  key: "starter",
  version: 1,
  name: "Starter",
  description: "One farm, the essentials.",
  monthlyKobo: 2_500_000,
  yearlyKobo: 25_000_000,
  yearlySavingPercent: 17,
  farmsIncluded: 1,
  extraFarmKobo: null,
  limits: { farms: 1, team: 5, houses: 10, active_batches: 10 },
  features: CORE_FEATURES,
  trial: { on: true, days: 14, cardNeeded: false },
  public: true,
  sortOrder: 1,
  isDefault: true,
  businesses: 0,
  ...fields,
});
const PLANS = [
  plan({}),
  plan({
    id: "p3",
    key: "pro",
    name: "Pro",
    monthlyKobo: 12_000_000,
    yearlyKobo: 120_000_000,
    yearlySavingPercent: 0,
    farmsIncluded: 5,
    extraFarmKobo: 1_500_000,
    limits: { farms: null, team: null, houses: null, active_batches: null },
    features: FEATURE_KEYS,
    isDefault: false,
    businesses: 2,
    sortOrder: 2,
  }),
];

type Call = { method: string; path: string; body: unknown };
function server(reply: (call: Call) => unknown = () => ({})) {
  const calls: Call[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path: string, init?: RequestInit) => {
      const call = {
        method: init?.method ?? "GET",
        path,
        body: init?.body ? JSON.parse(String(init.body)) : undefined,
      };
      if (call.method === "GET") return new Response(JSON.stringify({ plans: PLANS }));
      calls.push(call);
      const answer = reply(call);
      return answer instanceof Response ? answer : new Response(JSON.stringify(answer));
    }),
  );
  return calls;
}

describe("the plans page", () => {
  it("lists each plan with its prices, farms, limits, trial and how many businesses are on it", async () => {
    server();
    render(<PlansManager canEdit />);
    const pro = await screen.findByRole("region", { name: "Pro" });
    expect(within(pro).getByText("₦120,000 a month")).toBeTruthy();
    expect(within(pro).getByText("₦1,200,000 a year")).toBeTruthy();
    expect(within(pro).getByText("₦15,000 each extra")).toBeTruthy();
    expect(within(pro).getByText("2 businesses on it")).toBeTruthy();
    const starter = screen.getByRole("region", { name: "Starter" });
    expect(within(starter).getByText("Default")).toBeTruthy();
    expect(within(starter).getByText("14 days, no card")).toBeTruthy();
    expect(within(starter).getByText("No extra farms")).toBeTruthy();
  });

  it("turns Pro's trial off: shows the two businesses on it first, then saves with the reason", async () => {
    const calls = server((call) =>
      call.path.endsWith("/preview")
        ? {
            newVersion: false,
            businesses: [
              { id: "b1", name: "Green Acres", version: 1 },
              { id: "b2", name: "Harbour Birds", version: 1 },
            ],
          }
        : { plan: {}, versioned: false, moved: 0 },
    );
    render(<PlansManager canEdit />);
    fireEvent.click(await screen.findByRole("button", { name: "Edit Pro" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("checkbox", { name: "Offer a free trial" }));
    fireEvent.change(within(dialog).getByLabelText("Why"), { target: { value: "No trial on Pro from today" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save plan" }));
    const affected = await within(dialog).findByRole("region", { name: "Who this affects" });
    expect(within(affected).getByText(/2 businesses are on Pro/)).toBeTruthy();
    expect(within(affected).getByText("Harbour Birds")).toBeTruthy();
    expect(within(affected).queryByRole("radiogroup")).toBeNull();
    fireEvent.click(within(dialog).getByRole("button", { name: "Save plan" }));
    await waitFor(() => expect(calls.map((c) => c.method)).toEqual(["POST", "PATCH"]));
    expect(calls[1]).toMatchObject({
      path: "/api/plans/pro",
      body: { reason: "No trial on Pro from today", move: "never", plan: { trial: { on: false, days: 0 } } },
    });
  });

  it("raises a price: a new version, and the businesses move at their renewal", async () => {
    const calls = server((call) =>
      call.path.endsWith("/preview")
        ? { newVersion: true, businesses: [{ id: "b1", name: "Green Acres", version: 1 }] }
        : { plan: {}, versioned: true, moved: 1 },
    );
    render(<PlansManager canEdit />);
    fireEvent.click(await screen.findByRole("button", { name: "Edit Pro" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText("Monthly price (₦)"), { target: { value: "130,000" } });
    fireEvent.change(within(dialog).getByLabelText("Why"), { target: { value: "Prices rise in January" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save plan" }));
    expect(await within(dialog).findByText(/saved as a new version/)).toBeTruthy();
    fireEvent.click(within(dialog).getByRole("radio", { name: "At renewal" }));
    fireEvent.click(within(dialog).getByRole("button", { name: "Save plan" }));
    await waitFor(() => expect(calls.length).toBe(2));
    expect(calls[1].body).toMatchObject({ move: "renewal", plan: { monthlyKobo: 13_000_000 } });
  });

  it("adds a plan, and shows a refusal under its field", async () => {
    const calls = server((call) =>
      (call.body as { plan: { name: string } }).plan.name
        ? { id: "p9" }
        : new Response(
            JSON.stringify({ error: { code: "invalid_plan", message: "Give the plan a name.", field: "name" } }),
            {
              status: 400,
            },
          ),
    );
    render(<PlansManager canEdit />);
    fireEvent.click(await screen.findByRole("button", { name: "Add a plan" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Add plan" }));
    expect(await within(dialog).findByText("Give the plan a name.")).toBeTruthy();
    fireEvent.change(within(dialog).getByLabelText("Name"), { target: { value: "Hatchery only" } });
    fireEvent.click(within(dialog).getByRole("checkbox", { name: "Hatchery" }));
    fireEvent.click(within(dialog).getByRole("button", { name: "Add plan" }));
    await waitFor(() => expect(calls.length).toBe(2));
    expect(calls[1]).toMatchObject({
      path: "/api/plans",
      body: { plan: { name: "Hatchery only", features: ["hatchery"] } },
    });
  });

  it("hides a plan and moves one up, each with a reason", async () => {
    const calls = server();
    render(<PlansManager canEdit />);
    fireEvent.click(await screen.findByRole("button", { name: "Hide Pro" }));
    let dialog = await screen.findByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText("Why"), { target: { value: "Not selling Pro this month" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Hide it" }));
    await waitFor(() => expect(calls.length).toBe(1));
    expect(calls[0]).toEqual({
      method: "POST",
      path: "/api/plans/pro/shown",
      body: { public: false, reason: "Not selling Pro this month" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Move Pro up" }));
    dialog = await screen.findByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText("Why"), { target: { value: "Pro first on the page" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Move it" }));
    await waitFor(() => expect(calls.length).toBe(2));
    expect(calls[1].body).toEqual({ keys: ["pro", "starter"], reason: "Pro first on the page" });
  });

  it("is read-only for billing", async () => {
    server();
    render(<PlansManager canEdit={false} />);
    await screen.findByRole("region", { name: "Pro" });
    expect(screen.queryByRole("button", { name: /Edit|Add a plan|Hide|Move/ })).toBeNull();
  });
});
