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
const schedule: FeeSchedule = {
  ...defaultSchedule({ countryCode: "NG", currency: "NGN" }),
  fowlex: { growth: { payment: { percentBps: 100, flatMinor: 0 }, payout: { percentBps: 0, flatMinor: N(20) } } },
};
const payment = (planKey?: string) => chargesFor({ kind: "payment", amount: N(50_000), schedule, planKey });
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

  it("keeps it to the slip for the payer", () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify(account))),
    );
    render(<TransferAccount collection={account} checkUrl={(id) => `/api/collections/${id}`} />);
    expect(rows()).toEqual([]);
  });
});
