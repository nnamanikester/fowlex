// @vitest-environment jsdom
import * as React from "react";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { type BillingPageData, BillingPage } from "./billing-page";
import { CORE_FEATURES } from "@/lib/plans/features";

const refresh = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.history.replaceState(null, "", "/settings/billing");
});

const STARTER = {
  id: "p1",
  key: "starter",
  name: "Starter",
  description: "One farm.",
  monthlyKobo: 2_500_000,
  yearlyKobo: 25_000_000,
  farmsIncluded: 1,
  extraFarmKobo: null,
  features: CORE_FEATURES,
  current: true,
};
const GROWTH = {
  id: "p2",
  key: "growth",
  name: "Growth",
  description: "Two farms.",
  monthlyKobo: 6_000_000,
  yearlyKobo: 60_000_000,
  farmsIncluded: 2,
  extraFarmKobo: 2_000_000,
  features: [...CORE_FEATURES, "payroll" as const, "online_payments" as const],
  current: false,
};
const DATA: BillingPageData = {
  subscription: {
    status: "trialing",
    interval: "monthly",
    farmsPaidFor: 1,
    currentPeriodEnd: null,
    trialEndsAt: "2027-01-29T09:00:00.000Z",
    nextChargeAt: null,
    cancelAtPeriodEnd: false,
    card: null,
  },
  readOnly: false,
  plan: { key: "starter", name: "Starter" },
  price: null,
  deal: { kind: "percent", value: 20, applies: "both", endsAt: "2027-03-31T22:59:59.000Z" },
  settings: { vatOn: true, vatRate: 7.5 },
  plans: [STARTER, GROWTH],
  payments: [],
  activeFarms: 1,
};

function server(reply: (path: string, body: Record<string, unknown>) => unknown) {
  const sent: { path: string; body: Record<string, unknown> }[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path: string, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body ?? "{}"));
      sent.push({ path, body });
      return new Response(JSON.stringify(reply(path, body)));
    }),
  );
  return sent;
}

beforeEach(() => {
  refresh.mockClear();
});

describe("the billing page", () => {
  it("shows the trial, the deal and its end, then prices Growth for 3 farms yearly as chosen, and pays", async () => {
    const assign = vi.fn();
    vi.stubGlobal("location", { ...window.location, assign, search: "", pathname: "/settings/billing" });
    const sent = server(() => ({ paid: false, url: "https://checkout.paystack.com/abc" }));
    render(<BillingPage data={DATA} />);
    const yours = screen.getByRole("region", { name: "Your subscription" });
    expect(within(yours).getByText("On trial")).toBeTruthy();
    expect(within(yours).getByText("29 Jan 2027")).toBeTruthy();
    expect(within(yours).getByText("Your deal: 20% off")).toBeTruthy();
    expect(within(yours).getByText(", until 31 Mar 2027.")).toBeTruthy();

    const choose = screen.getByRole("region", { name: "Choose and pay" });
    // Starter: one farm, the core.
    expect(within(choose).getByText("1 farm.")).toBeTruthy();
    fireEvent.click(within(choose).getByRole("radio", { name: /Growth/ }));
    fireEvent.click(within(choose).getByRole("radio", { name: "Yearly" }));
    fireEvent.change(within(choose).getByLabelText("Farms"), { target: { value: "3" } });
    const includes = within(choose).getByRole("list", { name: "What Growth includes" });
    expect(within(includes).getByText("Payroll")).toBeTruthy();
    const price = within(choose).getByRole("table", { name: "Price" });
    expect(within(price).getByRole("row", { name: /Growth, yearly ₦600,000/ })).toBeTruthy();
    expect(within(price).getByRole("row", { name: /1 extra farm ₦200,000/ })).toBeTruthy();
    expect(within(price).getByRole("row", { name: /Deal: 20% off -₦160,000/ })).toBeTruthy();
    expect(within(price).getByRole("row", { name: /VAT \(7.5%\) ₦48,000/ })).toBeTruthy();
    expect(within(price).getByRole("row", { name: /Total, yearly ₦688,000/ })).toBeTruthy();

    fireEvent.click(within(choose).getByRole("button", { name: "Pay ₦688,000" }));
    await waitFor(() => expect(assign).toHaveBeenCalledWith("https://checkout.paystack.com/abc"));
    expect(sent).toEqual([{ path: "/api/billing/checkout", body: { plan: "growth", interval: "yearly", farms: 3 } }]);
  });

  it("checks the payment on the way back from Paystack, and says it's paid", async () => {
    window.history.replaceState(null, "", "/settings/billing?reference=bill_1&trxref=bill_1");
    const sent = server(() => ({ status: "success" }));
    render(<BillingPage data={{ ...DATA, deal: null }} />);
    expect(await screen.findByText("Paid, thank you. Your subscription is active.")).toBeTruthy();
    expect(sent).toEqual([{ path: "/api/billing/verify", body: { reference: "bill_1" } }]);
    expect(refresh).toHaveBeenCalled();
    expect(window.location.search).toBe("");
  });

  it("says calmly when a transfer is still on its way", async () => {
    window.history.replaceState(null, "", "/settings/billing?reference=bill_2");
    server(() => ({ status: "ongoing" }));
    render(<BillingPage data={DATA} />);
    expect(await screen.findByText(/Waiting for Paystack to confirm the payment/)).toBeTruthy();
  });

  it("shows an active subscription: renewal, next charge, card, price now and payments; read-only says so", () => {
    render(
      <BillingPage
        data={{
          ...DATA,
          readOnly: true,
          deal: null,
          subscription: {
            ...DATA.subscription!,
            status: "active",
            trialEndsAt: null,
            currentPeriodEnd: "2027-02-15T09:00:00.000Z",
            nextChargeAt: "2027-02-15T09:00:00.000Z",
            card: { last4: "4081", brand: "visa", expMonth: "12", expYear: "2030" },
          },
          price: {
            interval: "monthly",
            farms: 1,
            extraFarmCount: 0,
            planPrice: 2_500_000,
            extraFarms: 0,
            base: 2_500_000,
            discount: 0,
            afterDeal: 2_500_000,
            vat: 187_500,
            vatRate: 7.5,
            total: 2_687_500,
            lines: [
              { kind: "plan", label: "Starter, monthly", amount: 2_500_000 },
              { kind: "vat", label: "VAT (7.5%)", amount: 187_500 },
            ],
          },
          payments: [
            {
              id: "x",
              status: "success",
              interval: "monthly",
              farms: 1,
              amountKobo: 2_687_500,
              paidAt: "2027-01-15T09:00:00.000Z",
              createdAt: "2027-01-15T08:59:00.000Z",
              channel: "card",
            },
            {
              id: "y",
              status: "failed",
              interval: "monthly",
              farms: 1,
              amountKobo: 2_687_500,
              paidAt: null,
              createdAt: "2027-01-14T08:59:00.000Z",
              channel: "card",
            },
          ],
          invoices: [
            {
              id: "inv1",
              number: "FWX-2027-000001",
              paymentId: "x",
              issuedAt: "2027-01-15T09:00:00.000Z",
              totalKobo: 2_687_500,
            },
          ],
        }}
      />,
    );
    const invoice = screen.getByRole("link", { name: "FWX-2027-000001" });
    expect(invoice.getAttribute("href")).toBe("/api/billing/invoices/inv1/pdf");
    expect(screen.getAllByRole("link", { name: /FWX-/ })).toHaveLength(1);
    expect(screen.getByText(/read-only for your business until the subscription is paid/)).toBeTruthy();
    const yours = screen.getByRole("region", { name: "Your subscription" });
    expect(within(yours).getByText("₦26,875 on 15 Feb 2027")).toBeTruthy();
    expect(within(yours).getByText("visa ending 4081")).toBeTruthy();
    expect(within(yours).getByRole("row", { name: /Total, monthly ₦26,875/ })).toBeTruthy();
    const payments = screen.getByRole("table", { name: "Payments to Fowlex" });
    expect(within(payments).getByRole("row", { name: /15 Jan 2027 A month, 1 farm Paid ₦26,875/ })).toBeTruthy();
  });

  it("adds a card: a trial waiting for one says it starts then, and goes to Paystack's card check", async () => {
    const assign = vi.fn();
    vi.stubGlobal("location", { ...window.location, assign, search: "", pathname: "/settings/billing" });
    const sent = server(() => ({ url: "https://checkout.paystack.com/card" }));
    render(
      <BillingPage
        data={{ ...DATA, subscription: { ...DATA.subscription!, trialEndsAt: null, trialAwaitingCard: true } }}
      />,
    );
    const yours = screen.getByRole("region", { name: "Your subscription" });
    expect(within(yours).getByText("Starts when a card is added")).toBeTruthy();
    expect(within(yours).getByText(/Your trial starts when you add a card/)).toBeTruthy();
    fireEvent.click(within(yours).getByRole("button", { name: "Add a card" }));
    await waitFor(() => expect(assign).toHaveBeenCalledWith("https://checkout.paystack.com/card"));
    expect(sent).toEqual([{ path: "/api/billing/card", body: {} }]);
  });

  it("shows a refusal from checkout", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(JSON.stringify({ error: { code: "paystack_off", message: "Payments aren't set up yet." } }), {
            status: 503,
          }),
      ),
    );
    render(<BillingPage data={{ ...DATA, subscription: null, plan: null, deal: null }} />);
    expect(screen.getByText("No subscription yet: everything is open to you.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Pay ₦26,875" }));
    expect(await screen.findByText("Payments aren't set up yet.")).toBeTruthy();
  });

  describe("changing a running subscription", () => {
    const ACTIVE: BillingPageData = {
      ...DATA,
      deal: null,
      subscription: {
        ...DATA.subscription!,
        status: "active",
        trialEndsAt: null,
        currentPeriodEnd: "2027-04-30T23:00:00.000Z",
        nextChargeAt: "2027-04-30T23:00:00.000Z",
      },
    };
    const PRICE = {
      interval: "monthly" as const,
      farms: 2,
      extraFarmCount: 0,
      planPrice: 0,
      extraFarms: 0,
      base: 0,
      discount: 0,
      afterDeal: 0,
      vat: 0,
      vatRate: 7.5,
    };
    const UP = {
      kind: "now",
      plan: { key: "growth", name: "Growth" },
      interval: "monthly",
      farms: 2,
      charge: {
        ...PRICE,
        total: 1_881_250,
        lines: [
          { kind: "plan", label: "Growth, monthly: 15 of 30 days", amount: 3_000_000 },
          { kind: "credit", label: "Less Starter, monthly: 15 of 30 days unused", amount: -1_250_000 },
          { kind: "vat", label: "VAT (7.5%)", amount: 131_250 },
        ],
      },
      price: { ...PRICE, total: 6_450_000, lines: [] },
      effectiveAt: "2027-04-15T23:00:00.000Z",
      daysLeft: 15,
      daysInPeriod: 30,
      lose: { features: [], limits: [] },
      allowedFarms: 2,
      openFarms: [{ id: "f1", name: "Home farm" }],
      mustClose: 0,
    };

    it("an upgrade shows the prorated charge, then pays it on confirming", async () => {
      const sent = server((_path, body) => (body.preview ? { preview: UP } : { done: "now" }));
      render(<BillingPage data={ACTIVE} />);
      expect((screen.getByRole("button", { name: "That's your plan now" }) as HTMLButtonElement).disabled).toBe(true);
      fireEvent.click(screen.getByRole("radio", { name: /Growth/ }));
      fireEvent.change(screen.getByLabelText(/Farms/), { target: { value: "2" } });
      fireEvent.click(screen.getByRole("button", { name: "Review the change" }));
      const review = await screen.findByRole("region", { name: "Review the change" });
      expect(review.textContent).toContain("Growth, monthly, 2 farms starts now");
      expect(review.textContent).toContain("for the 15 days left");
      expect(within(review).getByText("Less Starter, monthly: 15 of 30 days unused")).toBeTruthy();
      fireEvent.click(within(review).getByRole("button", { name: "Pay ₦18,812.50 and change" }));
      await waitFor(() => expect(refresh).toHaveBeenCalled());
      expect(sent).toEqual([
        { path: "/api/billing/change", body: { plan: "growth", interval: "monthly", farms: 2, preview: true } },
        { path: "/api/billing/change", body: { plan: "growth", interval: "monthly", farms: 2, closeFarmIds: [] } },
      ]);
    });

    it("a downgrade with 3 farms says what switches off and asks which 2 to close", async () => {
      const assign = vi.fn();
      vi.stubGlobal("location", { ...window.location, assign, search: "" });
      const DOWN = {
        ...UP,
        kind: "at_renewal",
        plan: { key: "starter", name: "Starter" },
        farms: 1,
        charge: null,
        effectiveAt: "2027-04-30T23:00:00.000Z",
        lose: {
          features: [{ key: "payroll", label: "Payroll" }],
          limits: [{ key: "team", from: 15, to: 5 }],
        },
        allowedFarms: 1,
        openFarms: [
          { id: "f1", name: "Home farm" },
          { id: "f2", name: "River farm" },
          { id: "f3", name: "Hill farm" },
        ],
        mustClose: 2,
      };
      const sent = server((_path, body) => (body.preview ? { preview: DOWN } : { done: "at_renewal" }));
      const growth = { ...GROWTH, current: true };
      render(
        <BillingPage
          data={{
            ...ACTIVE,
            plan: { key: "growth", name: "Growth" },
            plans: [{ ...STARTER, current: false }, growth],
            subscription: { ...ACTIVE.subscription!, farmsPaidFor: 3 },
          }}
        />,
      );
      fireEvent.click(screen.getByRole("radio", { name: /Starter/ }));
      fireEvent.click(screen.getByRole("button", { name: "Review the change" }));
      const review = await screen.findByRole("region", { name: "Review the change" });
      expect(review.textContent).toContain("Starter, monthly, 1 farm starts on 1 May 2027");
      const lost = within(review).getByRole("list", { name: "What switches off" });
      expect(lost.textContent).toContain("Payroll");
      expect(lost.textContent).toContain("Team: 15 down to 5");
      expect(review.textContent).toContain("Starter allows 1 open farm. Choose 2 to close");
      const go = within(review).getByRole("button", { name: "Confirm the change" }) as HTMLButtonElement;
      expect(go.disabled).toBe(true);
      fireEvent.click(within(review).getByRole("checkbox", { name: "Close River farm" }));
      expect(go.disabled).toBe(true);
      fireEvent.click(within(review).getByRole("checkbox", { name: "Close Hill farm" }));
      fireEvent.click(within(review).getByRole("checkbox", { name: "Close Hill farm" }));
      fireEvent.click(within(review).getByRole("checkbox", { name: "Close Hill farm" }));
      expect(go.disabled).toBe(false);
      fireEvent.click(go);
      await waitFor(() => expect(refresh).toHaveBeenCalled());
      expect(sent[1].body).toMatchObject({ plan: "starter", closeFarmIds: ["f2", "f3"] });
    });

    it("a change paid at checkout goes there; Back drops the review; a refusal shows", async () => {
      const assign = vi.fn();
      vi.stubGlobal("location", { ...window.location, assign, search: "" });
      let refuse = false;
      vi.stubGlobal(
        "fetch",
        vi.fn(async (_path: string, init?: RequestInit) => {
          const body = JSON.parse(String(init?.body ?? "{}"));
          if (refuse)
            return new Response(JSON.stringify({ error: { code: "pay_first", message: "Pay what's due first." } }), {
              status: 409,
            });
          return new Response(
            JSON.stringify(body.preview ? { preview: UP } : { url: "https://checkout.paystack.com/chg" }),
          );
        }),
      );
      render(<BillingPage data={ACTIVE} />);
      fireEvent.click(screen.getByRole("radio", { name: /Growth/ }));
      fireEvent.click(screen.getByRole("button", { name: "Review the change" }));
      const review = await screen.findByRole("region", { name: "Review the change" });
      fireEvent.click(within(review).getByRole("button", { name: "Back" }));
      expect(screen.queryByRole("region", { name: "Review the change" })).toBeNull();
      fireEvent.click(screen.getByRole("button", { name: "Review the change" }));
      fireEvent.click(await screen.findByRole("button", { name: "Pay ₦18,812.50 and change" }));
      await waitFor(() => expect(assign).toHaveBeenCalledWith("https://checkout.paystack.com/chg"));
      cleanup();
      refuse = true;
      render(<BillingPage data={ACTIVE} />);
      fireEvent.click(screen.getByRole("radio", { name: /Growth/ }));
      fireEvent.click(screen.getByRole("button", { name: "Review the change" }));
      expect(await screen.findByText("Pay what's due first.")).toBeTruthy();
    });

    it("shows a change waiting for the renewal, and takes it back", async () => {
      const sent = server(() => ({ ok: true }));
      render(
        <BillingPage
          data={{
            ...ACTIVE,
            pending: { plan: "Starter", interval: "monthly", farms: 1, at: "2027-04-30T23:00:00.000Z" },
          }}
        />,
      );
      expect(screen.getByText("Changing to Starter, monthly, 1 farm")).toBeTruthy();
      expect(screen.getByText(/on 1 May 2027/)).toBeTruthy();
      fireEvent.click(screen.getByRole("button", { name: "Keep my plan" }));
      await waitFor(() => expect(refresh).toHaveBeenCalled());
      expect(sent).toEqual([{ path: "/api/billing/change", body: {} }]);
    });
  });

  it("a refused payment says when the card is tried again, then when it turns read-only", () => {
    const due = { ...DATA.subscription!, status: "past_due" as const, trialEndsAt: null };
    render(<BillingPage data={{ ...DATA, subscription: { ...due, nextRetryAt: "2027-03-15T23:00:00.000Z" } }} />);
    expect(screen.getByRole("alert").textContent).toContain("We'll try your card again on 16 Mar 2027.");
    cleanup();
    render(<BillingPage data={{ ...DATA, subscription: { ...due, nextRetryAt: null } }} />);
    expect(screen.getByRole("alert").textContent).toContain("try your card again soon");
    cleanup();
    const grace = { ...due, status: "grace" as const };
    render(<BillingPage data={{ ...DATA, subscription: { ...grace, graceEndsAt: "2027-03-26T23:00:00.000Z" } }} />);
    expect(screen.getByRole("alert").textContent).toContain("read-only on 27 Mar 2027 unless it's paid");
    cleanup();
    render(<BillingPage data={{ ...DATA, subscription: grace }} />);
    expect(screen.getByRole("alert").textContent).toContain("read-only soon");
  });
});
