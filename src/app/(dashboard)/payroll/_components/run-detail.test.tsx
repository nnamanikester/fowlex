// @vitest-environment jsdom
import * as React from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { RunDetail } from "./run-detail";
import { totals } from "@/lib/payroll/rules";
import type { RunLine, RunView } from "@/lib/payroll/service";
import { WorkspaceProvider } from "@/lib/workspace";

const nav = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => nav,
  usePathname: () => "/payroll/r1",
  useSearchParams: () => new URLSearchParams(),
}));
HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
  this.open = true;
};
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
  this.open = false;
};
beforeEach(() => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(JSON.stringify({ screens: {} }), { status: 200 })),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  nav.replace.mockReset();
});

const LINE: RunLine = {
  id: "l1",
  employeeId: "e".repeat(24),
  name: "Ade",
  job: "",
  payType: "monthly",
  rateKobo: 6_000_000,
  units: 1,
  basis: "Monthly salary",
  grossKobo: 6_000_000,
  advances: [],
  advanceKobo: 0,
  netKobo: 6_000_000,
  hasBank: true,
  batchIds: [],
  bonusKobo: 0,
  deductionKobo: 0,
  deductionNote: "",
  excluded: false,
  expense: null,
};
const RUN: RunView = {
  id: "r1",
  version: 1,
  number: "PAY-2026-12",
  period: "2026-12",
  status: "draft",
  payState: "draft",
  lines: [LINE],
  totals: totals([LINE]),
  approvedAt: null,
};
const APPROVED: RunView = {
  ...RUN,
  status: "approved",
  payState: "to-pay",
  lines: [{ ...LINE, expense: { id: "x1", number: "EXP-1", paymentStatus: "unpaid", approval: "approved" } }],
};

function show(props: Partial<React.ComponentProps<typeof RunDetail>> = {}, features?: string[]) {
  const detail = (
    <RunDetail
      run={RUN}
      payslips={[]}
      context={{ suppliers: [], items: [], categories: [], batches: [] }}
      canAdjust
      canApprove
      canPay
      canMarkPaid
      {...props}
    />
  );
  return render(
    features ? (
      <WorkspaceProvider me={{ role: "owner" } as never} batches={[]} features={features as never}>
        {detail}
      </WorkspaceProvider>
    ) : (
      detail
    ),
  );
}

describe("a month's pay page", () => {
  it("says what was taken off in lower case mid-line: − ₦2,500 broken feeder", () => {
    const docked = { ...LINE, bonusKobo: 500_000, deductionKobo: 250_000, deductionNote: "Broken feeder" };
    show({ run: { ...RUN, lines: [docked], totals: totals([docked]) } });
    expect(screen.getByText("+ ₦5,000.00 bonus · − ₦2,500.00 broken feeder")).toBeTruthy();
    expect(screen.queryByText(/Broken feeder/)).toBeNull();
  });

  it("asks 'Pay everyone as usual?' from its main button, and straight away when just worked out", () => {
    show();
    expect(screen.queryByRole("heading", { name: "Pay everyone as usual?" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Pay everyone: ₦60,000/ }));
    expect(screen.getByRole("heading", { name: "Pay everyone as usual?" })).toBeTruthy();
    cleanup();
    show({ ask: true });
    expect(screen.getByRole("heading", { name: "Pay everyone as usual?" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(nav.replace).toHaveBeenCalledWith("/payroll/r1", { scroll: false });
  });

  it("changes one person's pay as a flow, and asks no one who can't approve", () => {
    show({ canApprove: false, ask: true });
    expect(screen.queryByRole("heading", { name: "Pay everyone as usual?" })).toBeNull();
    expect(screen.getByText("An owner approves the pay before anyone is paid.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /^Ade/ }));
    expect(screen.getByRole("heading", { name: "What's different for Ade this month?" })).toBeTruthy();
  });

  it("sends an approved month through Paystack only with online payments", () => {
    show({ run: APPROVED });
    fireEvent.click(screen.getByRole("button", { name: /Pay everyone through Paystack/ }));
    expect(screen.getByRole("heading", { name: "Send it from the wallet?" })).toBeTruthy();
    cleanup();
    show({ run: APPROVED }, ["payroll"]);
    expect(screen.queryByRole("button", { name: /Pay everyone through Paystack/ })).toBeNull();
  });
});
