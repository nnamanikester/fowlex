// @vitest-environment jsdom
import * as React from "react";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { FeesPanel } from "./fees-panel";
import { LedgerExplorer } from "./ledger-explorer";
import type { LedgerRow } from "@/lib/wallets/explorer";

const nav = vi.hoisted(() => ({ query: "", replace: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: nav.replace }),
  usePathname: () => "/treasury",
  useSearchParams: () => new URLSearchParams(nav.query),
}));
beforeEach(() => {
  window.localStorage.clear();
  nav.query = "";
  nav.replace.mockReset();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const line = (fields: Partial<LedgerRow> & { id: string }): LedgerRow => ({
  at: "2026-12-15T09:00:00.000Z",
  owner: "business",
  ownerName: "Harbour Birds",
  businessId: "b1",
  direction: "credit",
  amountKobo: 10_000_000,
  chargeKobo: 200_000,
  netKobo: 9_800_000,
  category: "payment",
  status: "success",
  reference: "pay_inv_1",
  purpose: "Invoice INV-1",
  counterparty: "",
  failure: "",
  ...fields,
});

function server(pages: Record<string, unknown>) {
  const asked: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path: string) => {
      asked.push(path);
      const key = Object.keys(pages).find((k) => path === k) ?? "*";
      return new Response(JSON.stringify(pages[key]));
    }),
  );
  return asked;
}

describe("the treasury's ledger (plan step 7.6)", () => {
  it("lists every wallet's lines, finds by what's typed and the filters, and loads older ones", async () => {
    const asked = server({
      "/api/treasury/ledger": {
        rows: [
          line({ id: "1" }),
          line({ id: "2", owner: "platform", ownerName: "Fowlex", businessId: null, netKobo: 9_850_000 }),
        ],
        next: "2026-12-15T09:00:00.000Z",
      },
      "/api/treasury/ledger?before=2026-12-15T09%3A00%3A00.000Z": {
        rows: [line({ id: "3", direction: "debit", netKobo: -2_005_000, category: "payout", purpose: "Feed" })],
        next: null,
      },
      "*": { rows: [], next: null },
    });
    render(<LedgerExplorer />);
    const table = await screen.findByRole("table", { name: "Ledger" });
    expect(within(table).getByRole("link", { name: "Harbour Birds" }).getAttribute("href")).toBe(
      "/businesses/b1?tab=wallet",
    );
    expect(within(table).getByText("Platform")).toBeTruthy();
    expect(within(table).getAllByText("+₦98,000.00").length).toBe(1);

    fireEvent.click(screen.getByRole("button", { name: "Show older" }));
    expect(await within(table).findByText("−₦20,050.00")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Show older" })).toBeNull();

    fireEvent.change(screen.getByRole("searchbox", { name: "Search the ledger" }), { target: { value: "harbour" } });
    await waitFor(() => expect(asked).toContain("/api/treasury/ledger?q=harbour"));
    fireEvent.click(screen.getByRole("button", { name: "Wallet: Any" }));
    fireEvent.click(screen.getByRole("menuitem", { name: /Platform \(Paystack\)/ }));
    await waitFor(() => expect(asked).toContain("/api/treasury/ledger?q=harbour&owner=platform"));
    expect((await screen.findAllByText(/Nothing matches these filters/)).length).toBeGreaterThan(0);
  });

  it("teaches what goes here when no money has moved", async () => {
    server({ "*": { rows: [], next: null } });
    render(<LedgerExplorer />);
    expect(await screen.findByText("No money has moved yet")).toBeTruthy();
  });

  it("says what went wrong when the ledger can't be read", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(JSON.stringify({ error: { code: "forbidden", message: "Your role can't do this." } }), {
            status: 403,
          }),
      ),
    );
    render(<LedgerExplorer />);
    expect(await screen.findByText("Your role can't do this.")).toBeTruthy();
  });
});

describe("Paystack's real fees and failed transfers", () => {
  it("shows the rate by kind and each failed transfer with why", async () => {
    server({
      "*": {
        from: "2026-11-17",
        to: "2026-12-16",
        rates: [{ category: "payment", count: 3, amountKobo: 30_000_000, feeKobo: 450_000, ratePercent: 1.5 }],
        failed: {
          rows: [
            line({
              id: "9",
              category: "withdrawal",
              status: "failed",
              amountKobo: 3_000_000,
              failure: "Account name didn't match",
            }),
          ],
          total: 1,
          page: 1,
          size: 25,
        },
      },
    });
    render(<FeesPanel />);
    const fees = within(await screen.findByRole("region", { name: "Paystack's real fees" }));
    // Both the phone cards and the table carry it.
    expect(fees.getAllByText("1.5%").length).toBe(2);
    expect(fees.getByText("₦4,500.00")).toBeTruthy();
    expect(fees.getByText(/₦4,500.00 kept of ₦300,000.00 · 3 moved/)).toBeTruthy();
    expect(fees.getByText(/17 Nov to 16 Dec/)).toBeTruthy();
    const failed = within(screen.getByRole("region", { name: "Transfers that failed" }));
    expect(failed.getByText("Harbour Birds · Withdrawal of ₦30,000.00")).toBeTruthy();
    expect(failed.getByText("Account name didn't match")).toBeTruthy();
  });

  it("is calm with nothing to show", async () => {
    server({
      "*": { from: "2026-11-17", to: "2026-12-16", rates: [], failed: { rows: [], total: 0, page: 1, size: 25 } },
    });
    render(<FeesPanel />);
    expect(await screen.findByText(/No money moved through Paystack/)).toBeTruthy();
    expect(screen.getByText(/No failed transfers in a while/)).toBeTruthy();
  });

  it("pages the failed transfers, keeping the page in the address", async () => {
    nav.query = "tab=fees&failedPage=2";
    const asked = server({
      "*": {
        from: "2026-11-17",
        to: "2026-12-16",
        rates: [],
        failed: {
          rows: [line({ id: "9", category: "payout", status: "failed", failure: "" })],
          total: 60,
          page: 2,
          size: 25,
        },
      },
    });
    render(<FeesPanel />);
    const failed = within(await screen.findByRole("region", { name: "Transfers that failed" }));
    expect(asked[0]).toBe("/api/treasury/fees?page=2&size=25");
    expect(failed.getByText("Paystack gave no reason.")).toBeTruthy();
    expect(failed.getByText("26–50")).toBeTruthy();
    fireEvent.click(failed.getByRole("button", { name: /Next/ }));
    expect(nav.replace).toHaveBeenLastCalledWith("/treasury?tab=fees&failedPage=3", { scroll: false });
    fireEvent.click(failed.getByRole("button", { name: /Previous/ }));
    expect(nav.replace).toHaveBeenLastCalledWith("/treasury?tab=fees", { scroll: false });
  });

  it("says what went wrong", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(JSON.stringify({ error: { code: "x", message: "Paystack didn't answer." } }), { status: 502 }),
      ),
    );
    render(<FeesPanel />);
    expect(await screen.findByText("Paystack didn't answer.")).toBeTruthy();
  });
});
