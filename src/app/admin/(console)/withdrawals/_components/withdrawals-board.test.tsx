// @vitest-environment jsdom
import * as React from "react";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { WithdrawalsBoard } from "./withdrawals-board";
import type { QueueRow, WithdrawalQueue } from "@/lib/wallets/withdrawals";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const ROW: QueueRow = {
  id: "w1",
  reference: "fwx-wd-1",
  amountKobo: 2_500_000,
  currency: "NGN",
  charges: { paystackFee: 2_500, fowlexCharge: 0, total: 2_502_500 },
  status: "review",
  requestedBy: { id: "u1", name: "Ada" },
  bank: { bankName: "GTBank", accountNumber: "••••6781", accountName: "CHIOMA EZE" },
  approval: null,
  reviewReasons: ["first", "new_device"],
  decision: null,
  failure: "",
  createdAt: "2026-12-15T09:00:00.000Z",
  settledAt: null,
  businessId: "b1",
  businessName: "Green Acres",
  frozen: false,
};
const QUEUE: WithdrawalQueue = {
  review: [ROW],
  recent: [
    { ...ROW, id: "w0", status: "rejected", decision: { by: "Tola", approved: false, reason: "Owner said no" } },
  ],
  frozenAll: null,
  frozenBusinesses: [
    {
      businessId: "b2",
      businessName: "Hill Farm",
      at: "2026-12-15T09:00:00.000Z",
      byName: "Tola",
      reason: "Stolen phone",
    },
  ],
  rules: [
    {
      countryCode: "NG",
      currency: "NGN",
      minMinor: 100_000,
      maxPerWithdrawalMinor: 500_000_000,
      maxPerDayMinor: 1_000_000_000,
      reviewAboveMinor: 200_000_000,
      maxPerHour: 3,
    },
  ],
  can: { review: true, freeze: true },
};

function server(queue: WithdrawalQueue = QUEUE, failing: Record<string, unknown> = {}) {
  const sent: { path: string; method: string; body: Record<string, unknown> }[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path: string, init?: RequestInit) => {
      sent.push({ path, method: init?.method ?? "GET", body: JSON.parse(String(init?.body ?? "{}")) });
      if (failing[path]) return Response.json({ error: failing[path] }, { status: 400 });
      return Response.json(queue);
    }),
  );
  return sent;
}

describe("the console's withdrawals page", () => {
  it("approves or rejects one waiting for review, with a reason", async () => {
    const sent = server(QUEUE, {
      "/api/withdrawals/w1": {
        code: "reason_required",
        message: "Say why, in at least 10 characters.",
        field: "reason",
      },
    });
    render(<WithdrawalsBoard />);
    const review = await screen.findByRole("region", { name: "Waiting for review" });
    expect(review.textContent).toContain("Green Acres");
    expect(within(review).getByText("First withdrawal")).toBeTruthy();
    expect(within(review).getByText("New device")).toBeTruthy();
    fireEvent.click(within(review).getByRole("button", { name: "Approve" }));
    expect(await within(review).findByText("Say why, in at least 10 characters.")).toBeTruthy();
    cleanup();
    const ok = server();
    render(<WithdrawalsBoard />);
    const again = await screen.findByRole("region", { name: "Waiting for review" });
    fireEvent.change(within(again).getByLabelText("Why"), { target: { value: "Called the owner to check" } });
    fireEvent.click(within(again).getByRole("button", { name: "Reject" }));
    await waitFor(() =>
      expect(ok.find((s) => s.path === "/api/withdrawals/w1")?.body).toEqual({
        approve: false,
        reason: "Called the owner to check",
      }),
    );
    expect(sent.some((s) => s.path === "/api/withdrawals/w1")).toBe(true);
    expect(screen.getByRole("region", { name: "Latest withdrawals" }).textContent).toContain("Owner said no");
  });

  it("freezes every business or one, unfreezes, and saves a country's limits", async () => {
    const sent = server();
    render(<WithdrawalsBoard />);
    const freeze = await screen.findByRole("region", { name: "Freeze" });
    fireEvent.change(within(freeze).getByLabelText("Why"), { target: { value: "Paystack incident today" } });
    fireEvent.click(within(freeze).getByRole("button", { name: "Freeze every business" }));
    await waitFor(() =>
      expect(sent.find((s) => s.path === "/api/withdrawals/freeze")?.body).toEqual({
        frozen: true,
        reason: "Paystack incident today",
      }),
    );
    fireEvent.change(within(freeze).getByLabelText(/Business id/), { target: { value: "b3" } });
    fireEvent.change(within(freeze).getByLabelText("Why"), { target: { value: "Owner reported fraud" } });
    fireEvent.click(within(freeze).getByRole("button", { name: "Freeze this business" }));
    await waitFor(() =>
      expect(sent.filter((s) => s.path === "/api/withdrawals/freeze").at(-1)?.body).toEqual({
        businessId: "b3",
        frozen: true,
        reason: "Owner reported fraud",
      }),
    );
    fireEvent.click(within(freeze).getByRole("button", { name: "Unfreeze Hill Farm" }));
    await waitFor(() =>
      expect(sent.filter((s) => s.path === "/api/withdrawals/freeze").at(-1)?.body).toMatchObject({
        businessId: "b2",
        frozen: false,
      }),
    );
    const limits = screen.getByRole("region", { name: "Limits (NG, NGN)" });
    fireEvent.change(within(limits).getByLabelText("Reviewed after this many in an hour"), { target: { value: "5" } });
    fireEvent.change(within(limits).getByLabelText("Why"), { target: { value: "More room for busy farms" } });
    fireEvent.click(within(limits).getByRole("button", { name: "Save the limits" }));
    await waitFor(() =>
      expect(sent.find((s) => s.path === "/api/withdrawals/rules")?.body).toMatchObject({
        maxPerHour: 5,
        minMinor: 100_000,
        reason: "More room for busy farms",
      }),
    );
  });

  it("with everything frozen it offers to unfreeze; read-only staff see no actions", async () => {
    server({
      ...QUEUE,
      review: [],
      frozenAll: { at: "2026-12-15T09:00:00.000Z", byName: "Tola", reason: "Paystack incident" },
      can: { review: false, freeze: false },
    });
    render(<WithdrawalsBoard />);
    expect(await screen.findByText(/Every business's withdrawals are frozen/)).toBeTruthy();
    expect(screen.getByText("Nothing is waiting for review.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Unfreeze/ })).toBeNull();
    expect(screen.queryByRole("button", { name: "Save the limits" })).toBeNull();
  });
});
