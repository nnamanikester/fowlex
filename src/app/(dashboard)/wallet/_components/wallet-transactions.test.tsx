// @vitest-environment jsdom
import * as React from "react";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { WalletTransactions } from "./wallet-transactions";
import type { WalletLine } from "@/lib/wallets/statement";

const replace = vi.fn();
const query = { params: "" };
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace }),
  usePathname: () => "/wallet",
  useSearchParams: () => new URLSearchParams(query.params),
}));

beforeEach(() => {
  query.params = "";
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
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

const show = (props: Partial<React.ComponentProps<typeof WalletTransactions>> = {}) =>
  render(
    <WalletTransactions
      currency="NGN"
      lines={{ rows: LINES, total: LINES.length, page: 1, size: 50 }}
      range={{ from: "2026-12-01", to: "2026-12-10" }}
      kind=""
      direction=""
      {...props}
    />,
  );

describe("the wallet's transactions", () => {
  it("lists a page of movements with their charges, and links the statement for the days", () => {
    show();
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
    expect(within(panel).getByRole("link", { name: "Statement CSV" }).getAttribute("href")).toContain("format=csv");
    // One page: no pager.
    expect(within(panel).queryByRole("navigation", { name: "Pages" })).toBeNull();
  });

  it("keeps the kind, direction and search in the address, from page 1", () => {
    vi.useFakeTimers();
    query.params = "from=2026-12-01&to=2026-12-10&page=2";
    show({ lines: { rows: LINES, total: 120, page: 2, size: 50 } });
    const panel = screen.getByRole("region", { name: "Transactions" });
    fireEvent.click(within(panel).getByRole("button", { name: /^Kind:/ }));
    fireEvent.click(screen.getByRole("menuitem", { name: /Withdrawals/ }));
    expect(replace).toHaveBeenLastCalledWith("/wallet?from=2026-12-01&to=2026-12-10&kind=withdrawal", {
      scroll: false,
    });
    fireEvent.click(within(panel).getByRole("button", { name: /^In or out:/ }));
    fireEvent.click(screen.getByRole("menuitem", { name: /Money out/ }));
    expect(replace).toHaveBeenLastCalledWith("/wallet?from=2026-12-01&to=2026-12-10&direction=debit", {
      scroll: false,
    });
    fireEvent.change(within(panel).getByRole("searchbox", { name: "Search wallet transactions" }), {
      target: { value: "GTBank" },
    });
    act(() => vi.advanceTimersByTime(300));
    expect(replace).toHaveBeenLastCalledWith("/wallet?from=2026-12-01&to=2026-12-10&q=GTBank", { scroll: false });
  });

  it("shows the filters it was opened with, and pages", () => {
    query.params = "kind=withdrawal&direction=debit&page=2";
    show({ kind: "withdrawal", direction: "debit", lines: { rows: LINES, total: 120, page: 2, size: 50 } });
    const panel = screen.getByRole("region", { name: "Transactions" });
    expect(within(panel).getByRole("button", { name: /^Kind:/ }).textContent).toContain("Withdrawals");
    expect(within(panel).getByRole("button", { name: /^In or out:/ }).textContent).toContain("Money out");
    const pages = within(panel).getByRole("navigation", { name: "Pages" });
    expect(pages.textContent).toContain("51–100");
    expect(pages.textContent).toContain("120");
    fireEvent.click(within(pages).getByRole("button", { name: /Next/ }));
    expect(replace).toHaveBeenLastCalledWith("/wallet?kind=withdrawal&direction=debit&page=3", { scroll: false });
    fireEvent.click(within(pages).getByRole("button", { name: /Previous/ }));
    expect(replace).toHaveBeenLastCalledWith("/wallet?kind=withdrawal&direction=debit", { scroll: false });
  });

  it("sorts the whole list by the columns the server can, from page 1, in the server's order", () => {
    query.params = "kind=payout&page=2";
    show();
    const panel = screen.getByRole("region", { name: "Transactions" });
    // The rows as the server sent them, not re-sorted here.
    expect(within(panel).getAllByRole("row")[1].textContent).toContain("Withdrawal to GTBank");
    for (const name of ["What", "When", "Amount", "Charges"])
      expect(within(panel).getByRole("button", { name: new RegExp(`^${name}`) })).toBeTruthy();
    // Worked-out columns have no sort.
    expect(within(panel).queryByRole("button", { name: /^Balance after/ })).toBeNull();
    expect(within(panel).getByRole("columnheader", { name: "In or out" }).querySelector("button")).toBeNull();
    fireEvent.click(within(panel).getByRole("button", { name: /^Amount/ }));
    expect(replace).toHaveBeenLastCalledWith("/wallet?kind=payout&sort=amount&dir=asc", { scroll: false });
  });

  it("marks the order it was opened in", () => {
    query.params = "sort=amount&dir=desc";
    show();
    const header = screen.getByRole("columnheader", { name: /^Amount/ });
    expect(header.getAttribute("aria-sort")).toBe("descending");
    fireEvent.click(within(header).getByRole("button"));
    expect(replace).toHaveBeenLastCalledWith("/wallet", { scroll: false });
  });

  it("exports every movement the days, filters, search and order match", () => {
    query.params = "from=2026-12-01&to=2026-12-10&kind=payout&q=mill&sort=when&dir=desc&page=3";
    const clicked: string[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
      clicked.push(this.getAttribute("href")!);
    });
    show();
    fireEvent.click(screen.getAllByRole("button", { name: /Export CSV/ })[0]);
    expect(clicked).toEqual([
      "/api/wallet/transactions/csv?from=2026-12-01&to=2026-12-10&kind=payout&q=mill&sort=when&dir=desc",
    ]);
  });
});
