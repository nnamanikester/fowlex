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
  limits: { farms: 1, team: 5, houses: 10, active_batches: 10 },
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
  limits: { farms: null, team: 15, houses: 40, active_batches: 40 },
  current: false,
};
const PRO = {
  ...GROWTH,
  id: "p3",
  key: "pro",
  name: "Pro",
  description: "Five farms.",
  monthlyKobo: 12_000_000,
  yearlyKobo: 120_000_000,
  farmsIncluded: 5,
  extraFarmKobo: 1_500_000,
  features: [...GROWTH.features, "hatchery" as const],
  limits: { farms: null, team: null, houses: null, active_batches: null },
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
              refundedKobo: 1_000_000,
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
    expect(screen.getByText("₦10,000 refunded")).toBeTruthy();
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

  describe("the plans", () => {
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
      usage: [
        { key: "farms", used: 1, limit: 1 },
        { key: "team", used: 2, limit: 5 },
        { key: "houses", used: 3, limit: 10 },
        { key: "active_batches", used: 1, limit: 10 },
      ],
    };
    const card = (name: string) => screen.getByRole("listitem", { name });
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
        base: 3_000_000,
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

    it("shows what they use, and recommends the plan with room for the limit they've reached", () => {
      render(<BillingPage data={ACTIVE} />);
      const uses = screen.getByRole("list", { name: "What you use" });
      expect(within(uses).getByText("1 of 1")).toBeTruthy();
      expect(within(uses).getByText("2 of 5")).toBeTruthy();
      expect(screen.getByRole("meter", { name: "Farms" }).getAttribute("aria-valuenow")).toBe("1");
      expect(screen.getByRole("note").textContent).toBe("You've reached your plan's 1 farm. Growth has room for more.");
      const growth = card("Growth");
      expect(within(growth).getByText("Recommended")).toBeTruthy();
      expect(within(growth).getByText("Everything in Starter, plus:")).toBeTruthy();
      expect(within(growth).getByText("Payroll")).toBeTruthy();
      expect(within(growth).getByText("No limit on farms")).toBeTruthy();
      expect(within(growth).getByRole("button", { name: "Upgrade to Growth" })).toBeTruthy();
      // Their own plan: marked, and its action off.
      const starter = card("Starter");
      expect(within(starter).getByText("Your plan")).toBeTruthy();
      const own = within(starter).getByRole("button", { name: "Your current plan" }) as HTMLButtonElement;
      expect(own.disabled).toBe(true);
      expect(within(starter).queryByText("Recommended")).toBeNull();
    });

    it("with room to spare, the next plan up; a locked feature they opened highlights the plan that unlocks it", () => {
      const calm = { ...ACTIVE, usage: [{ key: "farms" as const, used: 1, limit: 3 }], plans: [STARTER, GROWTH, PRO] };
      render(<BillingPage data={calm} />);
      expect(within(card("Growth")).getByText("The next step up from Starter.")).toBeTruthy();
      expect(screen.queryByRole("note")).toBeNull();
      cleanup();
      render(<BillingPage data={calm} feature="hatchery" />);
      expect(within(card("Pro")).getByText("Recommended")).toBeTruthy();
      expect(within(card("Pro")).getByText("Unlocks Hatchery.")).toBeTruthy();
      expect(within(card("Growth")).queryByText("Recommended")).toBeNull();
      cleanup();
      // A limit reached comes first; the plan that unlocks the feature still says so.
      render(<BillingPage data={{ ...calm, usage: ACTIVE.usage }} feature="hatchery" />);
      expect(within(card("Growth")).getByText("Recommended")).toBeTruthy();
      expect(within(card("Pro")).getByText("Unlocks Hatchery")).toBeTruthy();
    });

    it("on Pro with no subscription: their plan marked, and nothing to recommend for a feature they have", () => {
      render(
        <BillingPage
          data={{
            ...ACTIVE,
            subscription: null,
            onPlan: true,
            plan: { key: "pro", name: "Pro" },
            plans: [STARTER, GROWTH, PRO],
            features: PRO.features,
            extras: ["layers"],
            usage: [
              { key: "farms", used: 1, limit: null },
              { key: "team", used: 6, limit: null },
            ],
          }}
          feature="payroll"
        />,
      );
      expect(screen.getByRole("heading", { name: "Your plan: Pro" })).toBeTruthy();
      const pro = card("Pro");
      expect(within(pro).getByText("Your plan")).toBeTruthy();
      expect((within(pro).getByRole("button", { name: "Your current plan" }) as HTMLButtonElement).disabled).toBe(true);
      expect(screen.queryByText("Recommended")).toBeNull();
      expect(screen.queryByText(/Unlocks/)).toBeNull();
      expect(within(card("Growth")).getByRole("button", { name: "Downgrade" })).toBeTruthy();
      const includes = screen.getByRole("list", { name: "What your plan includes" });
      expect(includes.textContent).toContain("Hatchery");
      expect(includes.textContent).toContain("Layers and eggs · included by Fowlex");
      expect(screen.getByText("1 of 5 included · + ₦15,000 each more")).toBeTruthy();
      expect(screen.getByText("6 · unlimited")).toBeTruthy();
      // The plan's price as the headline, VAT apart.
      expect(within(pro).getByText("₦120,000")).toBeTruthy();
      expect(within(pro).getByText("+ VAT")).toBeTruthy();
    });

    it("the yearly toggle shows the saving, and their plan offers the switch", async () => {
      server((_path, body) => (body.preview ? { preview: { ...UP, kind: "yearly_now", interval: "yearly" } } : {}));
      render(<BillingPage data={ACTIVE} />);
      fireEvent.click(screen.getByRole("radio", { name: "Yearly, save 17%" }));
      // Starter: ₦26,875 a month is ₦322,500 a year; yearly is ₦268,750.
      const starter = card("Starter");
      expect(within(starter).getByText("₦250,000")).toBeTruthy();
      fireEvent.click(within(starter).getByRole("button", { name: "Switch to yearly — save ₦50,000" }));
      const confirm = await screen.findByRole("region", { name: "Confirm the change" });
      expect(within(confirm).getByRole("heading", { name: "Switch to yearly" })).toBeTruthy();
      expect(await within(confirm).findByText(/A new year starts today/)).toBeTruthy();
      fireEvent.click(within(confirm).getByRole("button", { name: "Back" }));
      expect(screen.queryByRole("region", { name: "Confirm the change" })).toBeNull();
    });

    it("an upgrade: the price, what's due today (prorated), then paid on confirming", async () => {
      const sent = server((_path, body) => (body.preview ? { preview: UP } : { done: "now" }));
      render(<BillingPage data={ACTIVE} />);
      fireEvent.click(within(card("Growth")).getByRole("button", { name: "Upgrade to Growth" }));
      const confirm = await screen.findByRole("region", { name: "Confirm the change" });
      expect(within(confirm).getByRole("heading", { name: "Upgrade to Growth" })).toBeTruthy();
      expect(within(confirm).getByRole("table", { name: "Growth, monthly" })).toBeTruthy();
      expect(await within(confirm).findAllByText("₦18,812.50")).not.toHaveLength(0);
      expect(within(confirm).getByText(/for the 15 days left in this period/)).toBeTruthy();
      expect(within(confirm).getByText("Less Starter, monthly: 15 of 30 days unused")).toBeTruthy();
      // More farms: priced again on the server.
      fireEvent.click(within(confirm).getByRole("button", { name: "One more farms" }));
      await waitFor(() => expect(sent.filter((s) => s.body.preview)).toHaveLength(2));
      fireEvent.click(await within(confirm).findByRole("button", { name: "Pay ₦18,812.50" }));
      expect(await screen.findByText("Done: you're on Growth, monthly.")).toBeTruthy();
      expect(refresh).toHaveBeenCalled();
      expect(sent.at(-1)).toEqual({
        path: "/api/billing/change",
        body: { plan: "growth", interval: "monthly", farms: 3, closeFarmIds: [] },
      });
    });

    it("a 100% deal: covered, ₦0; confirming once records once, and the button comes back", async () => {
      const deal = { kind: "percent" as const, value: 100, applies: "both" as const, endsAt: null };
      const free = { ...UP, charge: { ...UP.charge, base: 1_750_000, total: 0, lines: [] } };
      let calls = 0;
      const sent = server((_path, body) => {
        if (body.preview) return { preview: free };
        calls++;
        return { done: "now" };
      });
      render(<BillingPage data={{ ...ACTIVE, deal }} />);
      expect(within(card("Growth")).getByText("Covered by your deal — ₦0")).toBeTruthy();
      fireEvent.click(within(card("Growth")).getByRole("button", { name: "Upgrade to Growth" }));
      const confirm = await screen.findByRole("region", { name: "Confirm the change" });
      expect(await within(confirm).findByText("Covered by your deal — ₦0")).toBeTruthy();
      fireEvent.click(within(confirm).getByRole("button", { name: "Confirm — covered by your deal" }));
      expect(
        await screen.findByText("Done: you're on Growth, monthly. Covered by your deal — nothing to pay."),
      ).toBeTruthy();
      expect(calls).toBe(1);
      expect(sent.filter((s) => !s.body.preview)).toHaveLength(1);
      // The confirm step closes; every button can be pressed again (nothing left spinning).
      expect(screen.queryByRole("region", { name: "Confirm the change" })).toBeNull();
      expect(
        (within(card("Growth")).getByRole("button", { name: "Upgrade to Growth" }) as HTMLButtonElement).disabled,
      ).toBe(false);
    });

    it("a refusal ends the busy state and says why", async () => {
      vi.stubGlobal(
        "fetch",
        vi.fn(async (_path: string, init?: RequestInit) => {
          const body = JSON.parse(String(init?.body ?? "{}"));
          if (body.preview) return new Response(JSON.stringify({ preview: UP }));
          return new Response(
            JSON.stringify({ error: { code: "nothing_to_change", message: "That's your plan now." } }),
            { status: 409 },
          );
        }),
      );
      render(<BillingPage data={ACTIVE} />);
      fireEvent.click(within(card("Growth")).getByRole("button", { name: "Upgrade to Growth" }));
      const pay = await screen.findByRole("button", { name: "Pay ₦18,812.50" });
      fireEvent.click(pay);
      expect(await screen.findByText("That's your plan now.")).toBeTruthy();
      expect((pay as HTMLButtonElement).disabled).toBe(false);
    });

    it("a downgrade says what switches off and asks which farms to close", async () => {
      const DOWN = {
        ...UP,
        kind: "at_renewal",
        plan: { key: "starter", name: "Starter" },
        farms: 1,
        charge: null,
        effectiveAt: "2027-04-30T23:00:00.000Z",
        lose: {
          features: [{ key: "payroll", label: "Payroll" }],
          limits: [
            { key: "team", from: 15, to: 5 },
            { key: "houses", from: null, to: 40 },
          ],
        },
        allowedFarms: 1,
        openFarms: [
          { id: "f1", name: "Home farm" },
          { id: "f2", name: "River farm" },
          { id: "f3", name: "Hill farm" },
        ],
        mustClose: 2,
      };
      const sent = server((_path, body) =>
        body.preview ? { preview: DOWN } : { done: "at_renewal", effectiveAt: "2027-04-30T23:00:00.000Z" },
      );
      render(
        <BillingPage
          data={{
            ...ACTIVE,
            plan: { key: "growth", name: "Growth" },
            usage: [],
            subscription: { ...ACTIVE.subscription!, farmsPaidFor: 3 },
          }}
        />,
      );
      const down = within(card("Starter")).getByRole("button", { name: "Downgrade" });
      fireEvent.click(down);
      const confirm = await screen.findByRole("region", { name: "Confirm the change" });
      expect(within(confirm).getByRole("heading", { name: "Downgrade to Starter" })).toBeTruthy();
      const lost = await within(confirm).findByRole("list", { name: "What switches off" });
      expect(lost.textContent).toContain("Payroll");
      expect(lost.textContent).toContain("Team: 15 people → 5 people");
      expect(lost.textContent).toContain("Houses: unlimited → 40");
      expect(within(confirm).getByText(/Starter starts on 1 May 2027/)).toBeTruthy();
      const go = within(confirm).getByRole("button", { name: "Confirm the change" }) as HTMLButtonElement;
      expect(go.disabled).toBe(true);
      fireEvent.click(within(confirm).getByRole("checkbox", { name: "Close River farm" }));
      fireEvent.click(within(confirm).getByRole("checkbox", { name: "Close Hill farm" }));
      fireEvent.click(within(confirm).getByRole("checkbox", { name: "Close Hill farm" }));
      expect(go.disabled).toBe(true);
      fireEvent.click(within(confirm).getByRole("checkbox", { name: "Close Hill farm" }));
      fireEvent.click(go);
      expect(await screen.findByText("Done. Starter starts on 1 May 2027; until then nothing changes.")).toBeTruthy();
      expect(sent.at(-1)!.body).toMatchObject({ plan: "starter", closeFarmIds: ["f2", "f3"] });
    });

    it("on a trial, choosing a plan pays for it at checkout; their own plan can't be chosen again", async () => {
      const assign = vi.fn();
      vi.stubGlobal("location", { ...window.location, assign, search: "", pathname: "/settings/billing" });
      const sent = server(() => ({ paid: false, url: "https://checkout.paystack.com/abc" }));
      render(<BillingPage data={DATA} />);
      expect(
        (within(card("Starter")).getByRole("button", { name: "Your current plan" }) as HTMLButtonElement).disabled,
      ).toBe(true);
      fireEvent.click(screen.getByRole("radio", { name: "Yearly, save 17%" }));
      fireEvent.click(within(card("Growth")).getByRole("button", { name: "Upgrade to Growth" }));
      const confirm = screen.getByRole("region", { name: "Confirm the change" });
      fireEvent.click(within(confirm).getByRole("button", { name: "One more farms" }));
      const price = within(confirm).getByRole("table", { name: "Growth, yearly" });
      expect(within(price).getByRole("row", { name: /1 extra farm ₦200,000/ })).toBeTruthy();
      expect(within(price).getByRole("row", { name: /Deal: 20% off -₦160,000/ })).toBeTruthy();
      expect(within(price).getByRole("row", { name: /Total ₦688,000/ })).toBeTruthy();
      expect(
        within(confirm).getByText("You pay now, and Growth starts today, yearly. Your deal counts in these prices."),
      ).toBeTruthy();
      fireEvent.click(within(confirm).getByRole("button", { name: "Pay ₦688,000" }));
      await waitFor(() => expect(assign).toHaveBeenCalledWith("https://checkout.paystack.com/abc"));
      expect(sent).toEqual([{ path: "/api/billing/checkout", body: { plan: "growth", interval: "yearly", farms: 3 } }]);
    });

    it("with no subscription yet, each plan can be chosen; read-only pays for its own plan", async () => {
      server(() => ({ paid: true }));
      render(<BillingPage data={{ ...DATA, subscription: null, plan: null, deal: null }} />);
      expect(screen.getByText("No subscription yet: everything is open to you.")).toBeTruthy();
      fireEvent.click(within(card("Starter")).getByRole("button", { name: "Choose Starter" }));
      const confirm = screen.getByRole("region", { name: "Confirm the change" });
      expect(within(confirm).getByRole("heading", { name: "Move to Starter" })).toBeTruthy();
      fireEvent.click(within(confirm).getByRole("button", { name: "Pay ₦26,875" }));
      expect(await screen.findByText("Done: you're on Starter, monthly.")).toBeTruthy();
      cleanup();
      render(
        <BillingPage
          data={{ ...ACTIVE, readOnly: true, subscription: { ...ACTIVE.subscription!, status: "read_only" } }}
        />,
      );
      fireEvent.click(within(card("Starter")).getByRole("button", { name: "Pay for Starter" }));
      expect(screen.getByRole("heading", { name: "Pay for Starter" })).toBeTruthy();
    });

    it("says Paystack's fee is added when Fowlex's Paystack passes it on, with what's paid in all", async () => {
      const paystackFee = {
        region: { countryCode: "NG", currency: "NGN" },
        schedule: { percentBps: 150, flatMinor: 10_000, flatFromMinor: 250_000, capMinor: 200_000 },
      };
      server(() => ({ paid: true }));
      render(<BillingPage data={{ ...DATA, subscription: null, plan: null, deal: null, paystackFee }} />);
      fireEvent.click(within(card("Starter")).getByRole("button", { name: "Choose Starter" }));
      const confirm = screen.getByRole("region", { name: "Confirm the change" });
      expect(
        within(confirm).getByText("Paystack's fee of ₦510.79 is added when you pay: ₦27,385.79 in all."),
      ).toBeTruthy();
      expect(within(confirm).getByRole("button", { name: "Pay ₦26,875" })).toBeTruthy();
      cleanup();
      // A running subscription's change: added when it's paid at Paystack's checkout.
      server((_path, body) => (body.preview ? { preview: UP } : {}));
      render(<BillingPage data={{ ...ACTIVE, paystackFee }} />);
      fireEvent.click(within(card("Growth")).getByRole("button", { name: "Upgrade to Growth" }));
      expect(
        await screen.findByText("Paid at Paystack's checkout, Paystack's fee of ₦388.01 is added: ₦19,200.51 in all."),
      ).toBeTruthy();
      cleanup();
      // Not passed on: nothing said.
      render(<BillingPage data={{ ...DATA, subscription: null, plan: null, deal: null, paystackFee: null }} />);
      fireEvent.click(within(card("Starter")).getByRole("button", { name: "Choose Starter" }));
      expect(screen.queryByText(/Paystack's fee/)).toBeNull();
    });

    it("their own plan's farms can be changed where it sells them", async () => {
      server((_path, body) => (body.preview ? { preview: UP } : {}));
      const growthData = {
        ...ACTIVE,
        usage: [],
        plan: { key: "growth", name: "Growth" },
        subscription: { ...ACTIVE.subscription!, farmsPaidFor: 2 },
      };
      render(<BillingPage data={growthData} />);
      fireEvent.click(within(card("Growth")).getByRole("button", { name: "Change farms" }));
      const confirm = screen.getByRole("region", { name: "Confirm the change" });
      expect(within(confirm).getByRole("heading", { name: "Change your farms" })).toBeTruthy();
      expect((within(confirm).getByRole("button", { name: "Your current plan" }) as HTMLButtonElement).disabled).toBe(
        true,
      );
      fireEvent.click(within(confirm).getByRole("button", { name: "One more farms" }));
      expect(await within(confirm).findByRole("button", { name: "Pay ₦18,812.50" })).toBeTruthy();
    });

    it("a preview the server refuses says why", async () => {
      vi.stubGlobal(
        "fetch",
        vi.fn(
          async () =>
            new Response(JSON.stringify({ error: { code: "pay_first", message: "Pay what's due first." } }), {
              status: 409,
            }),
        ),
      );
      render(<BillingPage data={ACTIVE} />);
      fireEvent.click(within(card("Growth")).getByRole("button", { name: "Upgrade to Growth" }));
      expect(await screen.findByText("Pay what's due first.")).toBeTruthy();
    });

    it("cancels at the period's end, saying what happens, and can be taken back", async () => {
      const sent = server(() => ({ ok: true }));
      render(<BillingPage data={ACTIVE} />);
      const section = screen.getByRole("region", { name: "Cancel your subscription" });
      fireEvent.click(within(section).getByRole("button", { name: "Cancel your subscription" }));
      expect(section.textContent).toContain("Everything keeps working until 1 May 2027");
      expect(section.textContent).toContain("you can open and export all of it");
      fireEvent.click(within(section).getByRole("button", { name: "Keep it" }));
      fireEvent.click(within(section).getByRole("button", { name: "Cancel your subscription" }));
      fireEvent.click(within(section).getByRole("button", { name: "Cancel on 1 May 2027" }));
      await waitFor(() => expect(refresh).toHaveBeenCalled());
      expect(sent).toEqual([{ path: "/api/billing/cancel", body: {} }]);
      cleanup();
      refresh.mockClear();
      const again = server(() => ({ ok: true }));
      render(<BillingPage data={{ ...ACTIVE, subscription: { ...ACTIVE.subscription!, cancelAtPeriodEnd: true } }} />);
      expect(screen.getByText("Your subscription ends on 1 May 2027.")).toBeTruthy();
      fireEvent.click(screen.getByRole("button", { name: "Keep my subscription" }));
      await waitFor(() => expect(refresh).toHaveBeenCalled());
      expect(again).toEqual([{ path: "/api/billing/cancel", body: {} }]);
      cleanup();
      vi.stubGlobal(
        "fetch",
        vi.fn(
          async () =>
            new Response(JSON.stringify({ error: { code: "not_running", message: "Only a running one." } }), {
              status: 409,
            }),
        ),
      );
      render(<BillingPage data={{ ...ACTIVE, subscription: { ...ACTIVE.subscription!, cancelAtPeriodEnd: true } }} />);
      fireEvent.click(screen.getByRole("button", { name: "Keep my subscription" }));
      expect(await screen.findByText("Only a running one.")).toBeTruthy();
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
