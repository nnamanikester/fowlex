// @vitest-environment jsdom
import * as React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { SubscriptionsList } from "./subscriptions-list";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const ROWS = [
  {
    businessId: "b1",
    business: "Harbour Birds",
    plan: "Growth",
    status: "active",
    interval: "monthly",
    farms: 3,
    mrrKobo: 8_000_000,
    nextChargeAt: "2027-04-30T23:00:00.000Z",
    currentPeriodEnd: "2027-04-30T23:00:00.000Z",
    paused: true,
    cancelAtPeriodEnd: true,
  },
  {
    businessId: "b2",
    business: "",
    plan: "Starter",
    status: "trialing",
    interval: "yearly",
    farms: 1,
    mrrKobo: 0,
    nextChargeAt: null,
    currentPeriodEnd: null,
    paused: false,
    cancelAtPeriodEnd: false,
  },
];

describe("the subscriptions page", () => {
  it("shows the monthly revenue and each subscription, and filters by status and name", async () => {
    const asked: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (path: string) => {
        asked.push(path);
        return new Response(
          JSON.stringify({ rows: ROWS, mrrKobo: 8_000_000, counts: { active: 1, trialing: 1, paused: 1 } }),
        );
      }),
    );
    render(<SubscriptionsList />);
    expect(await screen.findByText("₦80,000")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Harbour Birds" }).getAttribute("href")).toBe("/businesses/b1");
    expect(screen.getByRole("link", { name: "A business" })).toBeTruthy();
    expect(screen.getByText("Growth, monthly, 3 farms")).toBeTruthy();
    expect(screen.getByText("Next charge 1 May 2027")).toBeTruthy();
    expect(screen.getByText("No charge due")).toBeTruthy();
    expect(screen.getByText("Ends with its period")).toBeTruthy();
    expect(screen.getByRole("button", { name: "On trial · 1" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Paused · 1" }));
    await waitFor(() => expect(asked.at(-1)).toBe("/api/subscriptions?status=paused"));
    fireEvent.change(screen.getByLabelText("Search"), { target: { value: "harb" } });
    await waitFor(() => expect(asked.at(-1)).toBe("/api/subscriptions?status=paused&q=harb"));
  });

  it("says so when none match, and shows a refusal", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({ rows: [], mrrKobo: 0, counts: {} }))),
    );
    render(<SubscriptionsList />);
    expect(await screen.findByText("No subscriptions here")).toBeTruthy();
    cleanup();
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(JSON.stringify({ error: { code: "forbidden", message: "Your role can't do this." } }), {
            status: 403,
          }),
      ),
    );
    render(<SubscriptionsList />);
    expect(await screen.findByText("Your role can't do this.")).toBeTruthy();
  });
});
