// @vitest-environment jsdom
import * as React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ExpenseSheet } from "./expense-sheet";
import type { ExpenseView } from "@/lib/expenses/service";
import type { PayoutView } from "@/lib/payouts/service";
import { WorkspaceProvider } from "@/lib/workspace";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }) }));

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

const wrapper = ({ children }: { children: React.ReactNode }) => (
  <WorkspaceProvider me={{ id: "u1", name: "Ada", email: "ada@farm.ng", role: "owner" }} batches={[]}>
    {children}
  </WorkspaceProvider>
);

const EXPENSE = {
  id: "e1",
  farmId: null,
  version: 0,
  number: "EXP-0001",
  date: "2026-12-01",
  category: "utilities",
  description: "Diesel",
  supplierId: null,
  payeeName: "Chioma",
  payeeBank: null,
  batchId: null,
  lines: [],
  deliveryKobo: 0,
  amountKobo: 500_000,
  method: "transfer",
  notes: "",
  receipt: null,
  paymentStatus: "failed",
  paidOn: null,
  approval: "approved",
  approvalNote: "",
  automatic: false,
  fromBatch: false,
  fromHealth: false,
  capital: false,
  fromSubscription: false,
  createdAt: "2026-12-01T09:00:00.000Z",
} as unknown as ExpenseView;

const payout = (n: number): PayoutView => ({
  id: `p${n}`,
  expenseId: "e1",
  reference: `fwx-${n}`,
  amountKobo: 500_000,
  feeKobo: 0,
  status: "failed",
  recipient: { accountName: "CHIOMA EZE", bankName: "GTBank", accountNumber: "••••6781" },
  failure: `try ${n}`,
  createdAt: `2026-12-${String(20 - n).padStart(2, "0")}T09:00:00.000Z`,
  settledAt: null,
});

describe("an expense's transfers", () => {
  it("shows the latest, and pages through the earlier ones from the server", async () => {
    const asked: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        asked.push(url);
        const page = Number(new URL(url, "http://x").searchParams.get("page"));
        const rows = page === 1 ? Array.from({ length: 10 }, (_, i) => payout(i + 1)) : [payout(11), payout(12)];
        return new Response(JSON.stringify({ rows, total: 12, page, size: 10 }));
      }),
    );
    render(
      <ExpenseSheet
        expense={EXPENSE}
        categories={[]}
        suppliers={[]}
        items={[]}
        batches={[]}
        canWrite={false}
        canPay={false}
        onClose={vi.fn()}
      />,
      { wrapper },
    );
    expect(await screen.findByText("Earlier transfers")).toBeTruthy();
    expect(asked[0]).toBe("/api/expenses/e1/payouts?page=1&size=10");
    // The latest (p1) isn't repeated among the earlier ones.
    expect(screen.queryByText(/\(try 1\)/)).toBeNull();
    expect(screen.getByText(/\(try 2\)/)).toBeTruthy();
    expect(screen.getByText("1–10")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /Next/ }));
    expect(await screen.findByText(/\(try 12\)/)).toBeTruthy();
    expect(asked.at(-1)).toBe("/api/expenses/e1/payouts?page=2&size=10");
    expect(screen.queryByText(/\(try 2\)/)).toBeNull();
    expect(screen.getByText("11–12")).toBeTruthy();
    await waitFor(() => expect(screen.getByRole("button", { name: /Next/ })).toHaveProperty("disabled", true));
  });

  it("shows no earlier transfers with one, and says when they can't load", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({ rows: [payout(1)], total: 1, page: 1, size: 10 }))),
    );
    const props = {
      expense: EXPENSE,
      categories: [],
      suppliers: [],
      items: [],
      batches: [],
      canWrite: false,
      canPay: false,
      onClose: vi.fn(),
    };
    render(<ExpenseSheet {...props} />, { wrapper });
    await waitFor(() => expect(fetch).toHaveBeenCalled());
    expect(screen.queryByText("Earlier transfers")).toBeNull();
    cleanup();

    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(JSON.stringify({ error: { code: "server", message: "Couldn't load the transfers." } }), {
            status: 500,
          }),
      ),
    );
    render(<ExpenseSheet {...props} />, { wrapper });
    expect(await screen.findByText(/Couldn't load the transfers/)).toBeTruthy();
  });
});
