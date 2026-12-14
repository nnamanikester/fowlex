// @vitest-environment jsdom
import * as React from "react";
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { DealsList } from "./deals-list";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const serve = (body: unknown, status = 200) =>
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(JSON.stringify(body), { status })),
  );

describe("the deals page", () => {
  it("lists each deal in force with its business, what it is and until when", async () => {
    serve({
      deals: [
        {
          id: "d1",
          kind: "percent",
          value: 30,
          applies: "both",
          startsAt: "2027-01-01T00:00:00.000Z",
          endsAt: "2027-03-31T22:59:59.000Z",
          reason: "Launch partner",
          byName: "Ada Obi",
          business: { id: "b1", name: "Harbour Birds" },
        },
        {
          id: "d2",
          kind: "fixed",
          value: 50_000_000,
          applies: "yearly",
          startsAt: "2027-01-01T00:00:00.000Z",
          endsAt: null,
          reason: "Cooperative price",
          byName: "",
          business: { id: "b2", name: "Green Acres" },
        },
      ],
    });
    render(<DealsList />);
    const list = await screen.findByRole("region", { name: "Deals in force" });
    const harbour = within(list).getByRole("link", { name: "Harbour Birds" });
    expect(harbour.getAttribute("href")).toBe("/businesses/b1");
    const first = harbour.closest("li")!;
    expect(within(first).getByText("30% off")).toBeTruthy();
    expect(within(first).getByText("Until 31 Mar 2027")).toBeTruthy();
    expect(within(first).getByText("Agreed by Ada Obi: “Launch partner”")).toBeTruthy();
    const second = within(list).getByRole("link", { name: "Green Acres" }).closest("li")!;
    expect(within(second).getByText("an agreed price of ₦500,000, yearly payments")).toBeTruthy();
    expect(within(second).getByText("Until changed")).toBeTruthy();
  });

  it("says calmly when there are none, and shows a refusal", async () => {
    serve({ deals: [] });
    render(<DealsList />);
    expect(await screen.findByText("No deals in force")).toBeTruthy();
    cleanup();
    serve({ error: { code: "forbidden", message: "Your role can't do this." } }, 403);
    render(<DealsList />);
    expect(await screen.findByText("Your role can't do this.")).toBeTruthy();
  });
});
