// @vitest-environment jsdom
import * as React from "react";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { WalletTransactions } from "./wallet-transactions";
import type { WalletLine } from "@/lib/wallets/statement";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const LINE: WalletLine = {
  id: "l1",
  at: "2026-12-02T10:00:00.000Z",
  direction: "credit",
  category: "payment",
  purpose: "Payment for INV-2026-0001",
  reference: "pay-1",
  status: "success",
  amount: 5_000_000,
  charge: 85_000,
  net: 4_915_000,
  balanceAfter: 4_915_000,
  counterparty: "",
};
const LINES: WalletLine[] = [
  {
    ...LINE,
    id: "l3",
    at: "2026-12-05T10:00:00.000Z",
    direction: "debit",
    category: "withdrawal",
    purpose: "Withdrawal to GTBank",
    reference: "wd-1",
    status: "processing",
    amount: 1_000_000,
    charge: 1_000,
    net: 0,
    balanceAfter: null,
  },
  {
    ...LINE,
    id: "l2",
    at: "2026-12-03T10:00:00.000Z",
    direction: "debit",
    category: "payout",
    purpose: "To the feed mill",
    reference: "out-1",
    amount: 2_000_000,
    charge: 2_500,
    net: -2_002_500,
    balanceAfter: 2_912_500,
  },
  LINE,
];

describe("the wallet's transactions", () => {
  it("lists every movement with its charges, filters by kind and direction, and links the statement for the days", () => {
    render(<WalletTransactions currency="NGN" initial={LINES} month={{ from: "2026-12-01", to: "2026-12-10" }} />);
    const panel = screen.getByRole("region", { name: "Transactions" });
    expect(panel.textContent).toContain("Payment for INV-2026-0001");
    expect(panel.textContent).toContain("+₦49,150.00");
    expect(panel.textContent).toContain("−₦20,025.00");
    expect(within(panel).getAllByText("Held").length).toBeGreaterThan(0);
    expect(
      within(panel)
        .getByRole("link", { name: /Statement PDF/ })
        .getAttribute("href"),
    ).toBe("/api/wallet/statement?from=2026-12-01&to=2026-12-10");
    expect(within(panel).getByRole("link", { name: "CSV" }).getAttribute("href")).toContain("format=csv");
    fireEvent.click(within(panel).getByRole("button", { name: /Kind/ }));
    fireEvent.click(screen.getByRole("menuitem", { name: /Withdrawals/ }));
    expect(panel.textContent).not.toContain("To the feed mill");
    expect(panel.textContent).toContain("Withdrawal to GTBank");
  });
});
