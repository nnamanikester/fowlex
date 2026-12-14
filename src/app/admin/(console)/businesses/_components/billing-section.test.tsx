// @vitest-environment jsdom
import * as React from "react";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { type BillingData, BillingSection } from "./billing-section";
import { priceOf } from "@/lib/billing/price";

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

const GROWTH = {
  name: "Growth",
  monthlyKobo: 6_000_000,
  yearlyKobo: 60_000_000,
  farmsIncluded: 2,
  extraFarmKobo: 2_000_000,
};
const DEAL = {
  id: "d1",
  kind: "percent" as const,
  value: 20,
  applies: "both" as const,
  startsAt: "2027-01-01T00:00:00.000Z",
  endsAt: "2027-03-31T22:59:59.000Z",
  endedAt: null,
  reason: "Agreed at the expo",
  byName: "Ada Obi",
};
const DATA: BillingData = {
  subscription: {
    status: "active",
    interval: "yearly",
    farmsPaidFor: 3,
    currentPeriodEnd: "2028-01-15T05:00:00.000Z",
    trialEndsAt: null,
    nextChargeAt: "2028-01-15T05:00:00.000Z",
    cancelAtPeriodEnd: false,
    card: { last4: "4081", brand: "visa" },
  },
  plan: { name: "Growth", version: 1 },
  price: priceOf({ plan: GROWTH, interval: "yearly", farms: 3, deal: DEAL, settings: { vatOn: true, vatRate: 7.5 } }),
  deal: DEAL,
  deals: [DEAL],
};

function server() {
  const calls: { method: string; path: string; body: unknown }[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path: string, init?: RequestInit) => {
      calls.push({ method: init?.method ?? "GET", path, body: init?.body ? JSON.parse(String(init.body)) : undefined });
      return init?.method === "DELETE" ? new Response(null, { status: 204 }) : new Response(JSON.stringify({}));
    }),
  );
  return calls;
}

describe("a business's billing in the console", () => {
  it("shows its status, the price line by line and the total, to the kobo, and its deal", () => {
    render(<BillingSection path="/api/businesses/b1" canDeal={false} data={DATA} onChange={async () => {}} />);
    const panel = screen.getByRole("region", { name: "Billing" });
    expect(within(panel).getByText("Growth (version 1), yearly, for 3 farms.")).toBeTruthy();
    expect(within(panel).getByText("Active")).toBeTruthy();
    expect(within(panel).getByText("visa ending 4081")).toBeTruthy();
    const price = within(panel).getByRole("table", { name: "Price" });
    expect(within(price).getByRole("row", { name: /Growth, yearly ₦600,000/ })).toBeTruthy();
    expect(within(price).getByRole("row", { name: /1 extra farm ₦200,000/ })).toBeTruthy();
    expect(within(price).getByRole("row", { name: /Deal: 20% off -₦160,000/ })).toBeTruthy();
    expect(within(price).getByRole("row", { name: /VAT \(7.5%\) ₦48,000/ })).toBeTruthy();
    expect(within(price).getByRole("row", { name: /Total, yearly ₦688,000/ })).toBeTruthy();
    expect(within(panel).getAllByText("Deal: 20% off")).toHaveLength(2);
    expect(within(panel).getByText(/Agreed by Ada Obi .* until 31 Mar 2027: “Agreed at the expo”/)).toBeTruthy();
    expect(within(panel).queryByRole("button", { name: "New deal" })).toBeNull();
  });

  it("agrees a deal with a reason, and ends one", async () => {
    const calls = server();
    const onChange = vi.fn(async () => {});
    render(<BillingSection path="/api/businesses/b1" canDeal data={DATA} onChange={onChange} />);
    fireEvent.click(screen.getByRole("button", { name: "New deal" }));
    const dialog = screen.getByRole("dialog");
    fireEvent.click(within(dialog).getByRole("radio", { name: "Fixed price" }));
    fireEvent.change(within(dialog).getByLabelText("Price for the period (₦)"), { target: { value: "500,000" } });
    fireEvent.click(within(dialog).getByRole("radio", { name: "Yearly" }));
    fireEvent.click(within(dialog).getByRole("radio", { name: "Until a date" }));
    fireEvent.change(within(dialog).getByLabelText("Ends on"), { target: { value: "2027-12-31" } });
    fireEvent.change(within(dialog).getByLabelText("Why"), { target: { value: "Cooperative price" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Agree deal" }));
    await waitFor(() => expect(onChange).toHaveBeenCalled());
    expect(calls[0]).toEqual({
      method: "POST",
      path: "/api/businesses/b1/deal",
      body: {
        kind: "fixed",
        value: 50_000_000,
        applies: "yearly",
        endsAt: "2027-12-31T23:59:59+01:00",
        reason: "Cooperative price",
      },
    });

    fireEvent.click(screen.getByRole("button", { name: "End deal" }));
    const end = screen.getByRole("dialog");
    fireEvent.change(within(end).getByLabelText("Why"), { target: { value: "Offer withdrawn" } });
    fireEvent.click(within(end).getByRole("button", { name: "End deal" }));
    await waitFor(() => expect(calls).toHaveLength(2));
    expect(calls[1]).toEqual({
      method: "DELETE",
      path: "/api/businesses/b1/deal",
      body: { reason: "Offer withdrawn" },
    });
  });

  it("extends a running trial, for staff who change subscriptions", async () => {
    const calls = server();
    const onChange = vi.fn(async () => {});
    const trial = {
      ...DATA,
      subscription: { ...DATA.subscription!, status: "trialing" as const, trialEndsAt: "2027-01-29T09:00:00.000Z" },
    };
    const { rerender } = render(
      <BillingSection path="/api/businesses/b1" canDeal={false} data={trial} onChange={onChange} />,
    );
    expect(screen.queryByRole("button", { name: "Extend trial" })).toBeNull();
    expect(screen.getByText("Trial ends")).toBeTruthy();
    rerender(<BillingSection path="/api/businesses/b1" canDeal={false} canChange data={trial} onChange={onChange} />);
    fireEvent.click(screen.getByRole("button", { name: "Extend trial" }));
    const dialog = screen.getByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText("Days more"), { target: { value: "10" } });
    fireEvent.change(within(dialog).getByLabelText("Why"), { target: { value: "Harvest week, they asked" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Extend trial" }));
    await waitFor(() => expect(onChange).toHaveBeenCalled());
    expect(calls).toEqual([
      { method: "POST", path: "/api/businesses/b1/trial", body: { days: 10, reason: "Harvest week, they asked" } },
    ]);
  });

  it("says when there's no subscription and no deal", () => {
    render(
      <BillingSection
        path="/x"
        canDeal={false}
        data={{ subscription: null, plan: null, price: null, deal: null, deals: [] }}
        onChange={async () => {}}
      />,
    );
    expect(screen.getByText("No subscription yet.")).toBeTruthy();
    expect(screen.getByText("No deal: the plan's price.")).toBeTruthy();
  });
});
