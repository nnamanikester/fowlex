// @vitest-environment jsdom
import * as React from "react";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ReconcilePanel } from "./reconcile-panel";
import { formatMoney } from "@/lib/money";
import type { TreasuryView } from "@/lib/wallets/treasury";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const money = (m: number) => formatMoney(m, "NGN");
const RECONCILED: NonNullable<TreasuryView["reconcile"]> = {
  at: "2026-12-15T04:45:00Z",
  mode: "test",
  paystackKobo: 96_800_000,
  platformKobo: 100_000_000,
  differenceKobo: -3_200_000,
  matched: 4,
  ledgerMatches: true,
  differences: [
    {
      key: "row:41",
      label: "Transfer from the Dashboard",
      paystackKobo: -3_000_000,
      platformKobo: 0,
      differenceKobo: -3_000_000,
      paystackRows: [
        { id: "41", at: "2026-12-14T09:00:00Z", differenceKobo: -3_000_000, reason: "Transfer from the Dashboard" },
      ],
      platformLines: [],
    },
    {
      key: "ref:manual-1",
      label: "Owner's transfer",
      paystackKobo: 0,
      platformKobo: -3_000_000,
      differenceKobo: 3_000_000,
      paystackRows: [],
      platformLines: [
        {
          id: "l9",
          at: "2026-12-14T10:00:00Z",
          netKobo: -3_000_000,
          purpose: "Owner's transfer",
          reference: "manual-1",
        },
      ],
    },
  ],
};
const VIEW = {
  reconcile: RECONCILED,
  can: { open: false, change: true, testMoney: false, check: true },
} as TreasuryView;

function server() {
  const sent: { path: string; body: Record<string, unknown> }[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path: string, init?: RequestInit) => {
      sent.push({ path, body: JSON.parse(String(init?.body ?? "{}")) });
      return Response.json({});
    }),
  );
  return sent;
}

describe("reconciling on the treasury page", () => {
  it("raises each difference with both sides, and puts it right with a reason: correct, link or reverse", async () => {
    const sent = server();
    const done = vi.fn(async () => undefined);
    render(<ReconcilePanel view={VIEW} money={money} onDone={done} />);
    const panel = screen.getByRole("region", { name: "Reconcile" });
    expect(within(panel).getByText("2 differences")).toBeTruthy();
    const dashboard = within(panel).getByRole("listitem", { name: "Transfer from the Dashboard" });
    expect(dashboard.textContent).toContain("None: Fowlex never booked this.");
    fireEvent.change(within(dashboard).getByLabelText("Why"), { target: { value: "Paystack's service charge" } });
    fireEvent.click(within(dashboard).getByRole("button", { name: /Correct by/ }));
    await waitFor(() =>
      expect(sent.find((s) => s.path === "/api/treasury/correct")?.body).toEqual({
        key: "row:41",
        reason: "Paystack's service charge",
      }),
    );
    const owner = within(panel).getByRole("listitem", { name: "Owner's transfer" });
    fireEvent.change(within(owner).getByLabelText("Why"), { target: { value: "Booked twice by mistake" } });
    fireEvent.click(within(owner).getByRole("button", { name: "Reverse" }));
    await waitFor(() =>
      expect(sent.find((s) => s.path === "/api/treasury/reverse")?.body).toEqual({
        lineId: "l9",
        reason: "Booked twice by mistake",
      }),
    );
    fireEvent.click(within(panel).getByRole("button", { name: "Reconcile now" }));
    await waitFor(() => expect(sent.some((s) => s.path === "/api/treasury/reconcile")).toBe(true));
    expect(done).toHaveBeenCalled();
  });

  it("says when it matches, or hasn't run", () => {
    render(
      <ReconcilePanel
        view={{ ...VIEW, reconcile: { ...RECONCILED, differences: [] } }}
        money={money}
        onDone={async () => {}}
      />,
    );
    expect(screen.getByText("Matches")).toBeTruthy();
    cleanup();
    render(<ReconcilePanel view={{ ...VIEW, reconcile: null }} money={money} onDone={async () => {}} />);
    expect(screen.getByText(/Not reconciled yet/)).toBeTruthy();
  });
});
