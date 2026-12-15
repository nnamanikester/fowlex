// @vitest-environment jsdom
import * as React from "react";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ChargeSummary } from "./charge-summary";
import { TransferAccount } from "./transfer-account";
import type { CollectionView } from "@/lib/collections/service";
import { chargesFor, defaultSchedule, type FeeSchedule } from "@/lib/money/charges";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const N = (naira: number) => naira * 100;
// The business paying Paystack's fee (the setting turned that way); `onTop`, the customer paying it.
const onTop: FeeSchedule = {
  ...defaultSchedule({ countryCode: "NG", currency: "NGN" }),
  fowlex: { growth: { payment: { percentBps: 100, flatMinor: 0 }, payout: { percentBps: 0, flatMinor: N(20) } } },
};
const schedule: FeeSchedule = { ...onTop, feePaidBy: "business" };
const payment = (planKey?: string) => chargesFor({ kind: "payment", amount: N(50_000), schedule, planKey });
const paidOnTop = (planKey?: string, amount = N(50_000)) =>
  chargesFor({ kind: "payment", amount, schedule: onTop, planKey });
const note = () => document.querySelector('dl[aria-label="Charges"]')?.previousElementSibling?.textContent ?? null;
const payout = (planKey?: string) => chargesFor({ kind: "payout", amount: N(10_000), schedule, planKey });

/** The summary's rows, as people read them: label, then amount. */
const rows = () =>
  [...document.querySelectorAll('dl[aria-label="Charges"] dt')].map((dt) => [
    dt.textContent,
    dt.nextElementSibling?.textContent,
  ]);

describe("the charge summary", () => {
  it("shows a business what a payment leaves it, each charge on its own line", () => {
    render(<ChargeSummary charges={payment("growth")} />);
    expect(rows()).toEqual([
      ["Amount", "₦50,000.00"],
      ["Paystack's fee", "−₦850.00"],
      ["Fowlex's charge", "−₦500.00"],
      ["You receive", "₦48,650.00"],
    ]);
  });

  it("tells a payer they pay the amount, and who carries the charges", () => {
    render(<ChargeSummary charges={payment()} audience="payer" businessName="Green Acres" />);
    expect(rows()).toEqual([
      ["Amount", "₦50,000.00"],
      ["Paystack's fee, paid by Green Acres", "−₦850.00"],
      ["You pay", "₦50,000.00"],
      ["Green Acres receives", "₦49,150.00"],
    ]);
  });

  it("adds a payout's charges to its total, and leaves out a charge of nothing", () => {
    render(<ChargeSummary charges={payout("growth")} />);
    expect(rows()).toEqual([
      ["Amount", "₦10,000.00"],
      ["Paystack's transfer fee", "+₦25.00"],
      ["Fowlex's charge", "+₦20.00"],
      ["Total", "₦10,045.00"],
    ]);
    cleanup();
    render(<ChargeSummary charges={chargesFor({ kind: "payment", amount: 1, schedule })} audience="payer" />);
    expect(rows()).toEqual([
      ["Amount", "₦0.01"],
      ["You pay", "₦0.01"],
    ]);
  });
});

describe("the charge summary, the customer paying Paystack's fee on top", () => {
  it("tells a payer plainly that Paystack's fee is added on top, the total they pay, and what the farm gets", () => {
    render(<ChargeSummary charges={paidOnTop("growth")} audience="payer" businessName="Green Acres" />);
    expect(note()).toBe("Paystack's fee is added on top of the bill: you pay it, not Green Acres.");
    expect(rows()).toEqual([
      ["Amount", "₦50,000.00"],
      ["Paystack's fee, added on top", "+₦862.95"],
      ["You pay", "₦50,862.95"],
      ["Fowlex's charge, paid by Green Acres", "−₦500.00"],
      ["Green Acres receives", "₦49,500.00"],
    ]);
    cleanup();
    // With no charge of Fowlex's, the farm gets the bill: nothing more to say.
    render(<ChargeSummary charges={paidOnTop()} audience="payer" businessName="Green Acres" />);
    expect(rows()).toEqual([
      ["Amount", "₦50,000.00"],
      ["Paystack's fee, added on top", "+₦862.95"],
      ["You pay", "₦50,862.95"],
    ]);
  });

  it("tells the business its customer pays the fee, what they pay, and what it receives", () => {
    render(<ChargeSummary charges={paidOnTop("growth")} />);
    expect(note()).toBe(
      "Your customer pays Paystack's fee on top of the bill, so it doesn't come off what you receive.",
    );
    expect(rows()).toEqual([
      ["Amount", "₦50,000.00"],
      ["Paystack's fee, paid by the customer on top", "+₦862.95"],
      ["The customer pays", "₦50,862.95"],
      ["Fowlex's charge", "−₦500.00"],
      ["You receive", "₦49,500.00"],
    ]);
  });

  it("tells a business topping up that it pays the fee and the whole amount goes in, or that it comes off", () => {
    render(<ChargeSummary charges={paidOnTop(undefined, N(20_000))} topUp />);
    expect(note()).toBe("You pay Paystack's fee on top, so the whole top-up goes into the wallet.");
    expect(rows()).toEqual([
      ["Top-up", "₦20,000.00"],
      ["Paystack's fee, added on top", "+₦406.10"],
      ["You pay", "₦20,406.10"],
      ["Into the wallet", "₦20,000.00"],
    ]);
    cleanup();
    render(<ChargeSummary charges={chargesFor({ kind: "payment", amount: N(20_000), schedule })} topUp />);
    expect(note()).toBeNull();
    expect(rows()).toEqual([
      ["Top-up", "₦20,000.00"],
      ["Paystack's fee", "−₦400.00"],
      ["Into the wallet", "₦19,600.00"],
    ]);
  });

  it("shows nothing on top of a payment too small for a fee", () => {
    render(<ChargeSummary charges={paidOnTop(undefined, 0)} audience="payer" />);
    expect(note()).toBeNull();
    expect(rows()).toEqual([
      ["Amount", "₦0.00"],
      ["You pay", "₦0.00"],
    ]);
  });
});

describe("a transfer account on the farm's own screens", () => {
  const account: CollectionView = {
    id: "c1",
    reference: "fwx-pay-1",
    invoiceId: "i1",
    invoiceNumber: "INV-2026-0001",
    amountKobo: N(50_000),
    invoiceKobo: N(50_000),
    chargeKobo: 0,
    accountNumber: "9900000002",
    accountName: "Fowlex Farms",
    bankName: "Paystack-Titan",
    expiresAt: new Date(Date.now() + 30 * 60_000).toISOString(),
    status: "waiting",
    paidAt: null,
    charges: payment(),
  };

  it("shows the split of the money under the amount, when asked", () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify(account))),
    );
    render(<TransferAccount collection={account} checkUrl={(id) => `/api/collections/${id}`} showCharges />);
    expect(screen.getByText("For INV-2026-0001, and nothing else")).toBeTruthy();
    expect(rows()).toContainEqual(["You receive", "₦49,150.00"]);
  });

  it("asks the bill and Paystack's fee on top when the customer pays it, and says so", () => {
    const charges = paidOnTop();
    const onTopAccount = {
      ...account,
      amountKobo: charges.total,
      chargeKobo: charges.total - N(50_000),
      charges,
    };
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify(onTopAccount))),
    );
    render(<TransferAccount collection={onTopAccount} checkUrl={(id) => `/api/collections/${id}`} showCharges />);
    expect(screen.getByText("Transfer exactly").nextElementSibling?.textContent).toBe("₦50,862.95");
    expect(screen.getByText("₦50,000 for INV-2026-0001, plus Paystack's ₦862.95 fee on top")).toBeTruthy();
    expect(rows()).toContainEqual(["The customer pays", "₦50,862.95"]);
    expect(rows()).toContainEqual(["You receive", "₦50,000.00"]);
  });

  it("keeps it to the slip for the payer", () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify(account))),
    );
    render(<TransferAccount collection={account} checkUrl={(id) => `/api/collections/${id}`} />);
    expect(rows()).toEqual([]);
  });
});
