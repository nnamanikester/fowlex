// @vitest-environment jsdom
import * as React from "react";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { TreasuryBoard } from "./treasury-board";
import type { TreasuryView } from "@/lib/wallets/treasury";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const VIEW: TreasuryView = {
  mode: "test",
  paystack: "simulated",
  currency: "NGN",
  paystackKobo: 50_000_000,
  paystackError: null,
  platformKobo: 4_915_000,
  differenceKobo: 45_085_000,
  heldKobo: 4_915_000,
  oursKobo: 0,
  inFlightKobo: 0,
  reconcile: null,
  opening: null,
  syncedAt: null,
  funding: null,
  paystackLedger: [
    {
      id: "1",
      at: "2026-12-01T09:00:00Z",
      differenceKobo: 10_000_000,
      balanceKobo: 50_000_000,
      reason: "Balance top-up",
    },
  ],
  platformLedger: [
    {
      id: "l1",
      at: "2026-12-01T09:00:00Z",
      direction: "credit",
      amountKobo: 5_000_000,
      chargeKobo: 85_000,
      category: "payment",
      status: "success",
      purpose: "Payment for INV-2026-0001",
      reference: "fwx-pay-1",
    },
  ],
  waiting: [
    {
      kind: "top_up",
      id: "c1",
      reference: "fwx-top-1",
      businessId: "b1",
      businessName: "Green Acres",
      amountKobo: 500_000,
      about: "Top-up by transfer",
      status: "waiting",
      createdAt: "2026-12-01T09:00:00Z",
    },
  ],
  can: { open: true, change: true, testMoney: true, check: true },
};

/** Fowlex's own withdrawal, as its panel loads it. */
const OWN = {
  currency: "NGN",
  oursKobo: 12_500_000,
  setAsideKobo: 0,
  largestKobo: 12_495_000,
  bank: null,
  bankReadyAt: null,
  pinSet: false,
  can: false,
  withdrawals: [],
};

function server(answers: Record<string, unknown>) {
  const sent: { path: string; method: string; body: Record<string, unknown> }[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path: string, init?: RequestInit) => {
      sent.push({ path, method: init?.method ?? "GET", body: JSON.parse(String(init?.body ?? "{}")) });
      return new Response(JSON.stringify(answers[path] ?? (path === "/api/treasury/own" ? OWN : VIEW)), {
        status: 200,
      });
    }),
  );
  return sent;
}

describe("the console's treasury page", () => {
  it("shows Paystack beside the platform wallet, both ledgers, and what's waiting", async () => {
    server({});
    render(<TreasuryBoard />);
    const balances = await screen.findByRole("region", { name: "Balances" });
    expect(within(balances).getByText("₦500,000.00")).toBeTruthy();
    expect(within(balances).getByText("They don't match")).toBeTruthy();
    expect(screen.getByRole("region", { name: "Paystack's ledger" }).textContent).toContain("Balance top-up");
    expect(screen.getByRole("region", { name: "Platform wallet's ledger" }).textContent).toContain("₦49,150.00");
    expect(screen.getByRole("region", { name: "Waiting for Paystack" }).textContent).toContain("Green Acres");
  });

  it("checks one, or all, and says what each came to", async () => {
    const sent = server({
      "/api/treasury/check": { checked: [{ kind: "top_up", id: "c1", reference: "fwx-top-1", status: "paid" }] },
    });
    render(<TreasuryBoard />);
    fireEvent.click(await screen.findByRole("button", { name: "Check fwx-top-1" }));
    expect(await screen.findByText(/Paid: settled/)).toBeTruthy();
    expect(sent.find((s) => s.path === "/api/treasury/check")?.body).toEqual({ kind: "top_up", id: "c1" });
    fireEvent.click(screen.getByRole("button", { name: "Check all" }));
    await waitFor(() => expect(sent.filter((s) => s.path === "/api/treasury/check").at(-1)?.body).toEqual({}));
  });

  it("opens the wallets with a reason, and saves the funding account", async () => {
    const sent = server({ "/api/treasury/open": { mode: "test" }, "/api/treasury/funding": { funding: {} } });
    render(<TreasuryBoard />);
    const opening = await screen.findByRole("region", { name: "Open the wallets" });
    fireEvent.change(within(opening).getByLabelText("Why"), { target: { value: "Go-live of wallets" } });
    fireEvent.click(within(opening).getByRole("button", { name: "Open the wallets" }));
    await waitFor(() =>
      expect(sent.find((s) => s.path === "/api/treasury/open")?.body).toEqual({ reason: "Go-live of wallets" }),
    );
    const funding = screen.getByRole("region", { name: "Funding account" });
    fireEvent.change(within(funding).getByLabelText("Bank"), { target: { value: "Wema Bank" } });
    fireEvent.change(within(funding).getByLabelText("Why"), { target: { value: "From the Dashboard" } });
    fireEvent.click(within(funding).getByRole("button", { name: "Save the account" }));
    await waitFor(() =>
      expect(sent.find((s) => s.path === "/api/treasury/funding")?.body).toMatchObject({
        bankName: "Wema Bank",
        reason: "From the Dashboard",
      }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Check Paystack now" }));
    await waitFor(() => expect(sent.some((s) => s.path === "/api/treasury/sync")).toBe(true));
  });

  it("after opening, says so; without the right role, shows no actions", async () => {
    server({
      "/api/treasury": {
        ...VIEW,
        differenceKobo: 0,
        opening: {
          at: "2026-12-01T09:00:00Z",
          byName: "Ada",
          paystackKobo: 50_000_000,
          businessId: "b1",
          businessKobo: 45_085_000,
        },
        funding: { bankName: "Wema Bank", accountNumber: "0123456789", accountName: "Fowlex" },
        can: { open: false, change: false, testMoney: false, check: false },
      },
    });
    render(<TreasuryBoard />);
    expect(await screen.findByText(/opened .* by Ada/)).toBeTruthy();
    expect(screen.getByText("They match")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Check all" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Check fwx-top-1" })).toBeNull();
    expect(screen.getByText("0123456789")).toBeTruthy();
  });
});
