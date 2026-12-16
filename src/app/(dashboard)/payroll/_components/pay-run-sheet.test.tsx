// @vitest-environment jsdom
import * as React from "react";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { PayRunSheet, type PayRunPreview } from "./pay-run-sheet";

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

const PREVIEW: PayRunPreview = {
  people: [
    { name: "Bola", amountKobo: 5_400_000 },
    { name: "Musa", amountKobo: 3_000_000 },
  ],
  charges: {
    kind: "payout",
    feePaidBy: "business",
    currency: "NGN",
    amount: 8_400_000,
    paystackFee: 10_000,
    fowlexCharge: 0,
    net: 8_400_000,
    total: 8_410_000,
    lines: [],
  },
  availableKobo: 10_000_000,
  enough: true,
};

function server(answer: unknown, status = 200) {
  const asked: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path: string, init?: RequestInit) => {
      // The sheet's "How this works" asks for its guide: not part of paying.
      if (path.startsWith("/api/help/")) return new Response(JSON.stringify({ screens: {} }), { status: 200 });
      asked.push(`${init?.method ?? "GET"} ${path}`);
      return new Response(JSON.stringify(answer), { status });
    }),
  );
  return asked;
}

describe("confirming a month's pay", () => {
  it("shows who gets what, the charges and the wallet, and sends only on Send", async () => {
    const asked = server(PREVIEW);
    const onConfirm = vi.fn();
    render(<PayRunSheet runId="r1" month="November 2026" onClose={vi.fn()} onConfirm={onConfirm} />);
    const list = await screen.findByRole("list", { name: "Who gets paid" });
    expect(within(list).getByText("Bola")).toBeTruthy();
    expect(within(list).getByText("₦54,000.00")).toBeTruthy();
    const charges = screen.getByLabelText("Charges");
    expect(within(charges).getByText("+₦100.00")).toBeTruthy();
    expect(within(charges).getByText("₦84,100.00")).toBeTruthy();
    expect(screen.getByText("₦100,000.00")).toBeTruthy();
    expect(asked).toEqual(["GET /api/payroll/r1/pay"]);
    fireEvent.click(screen.getByRole("button", { name: "Send ₦84,100.00" }));
    expect(onConfirm).toHaveBeenCalledOnce();
  });

  it("says when the wallet doesn't cover it, and won't send", async () => {
    server({ ...PREVIEW, availableKobo: 8_000_000, enough: false });
    const onConfirm = vi.fn();
    render(<PayRunSheet runId="r1" month="November 2026" onClose={vi.fn()} onConfirm={onConfirm} />);
    expect(await screen.findByText("Your wallet doesn't cover all of it.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Send ₦84,100.00" }));
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it("says what went wrong when the charges can't be worked out", async () => {
    server({ error: { code: "draft", message: "Approve this pay first." } }, 409);
    render(<PayRunSheet runId="r1" month="November 2026" onClose={vi.fn()} onConfirm={vi.fn()} />);
    expect(await screen.findByText("Approve this pay first.")).toBeTruthy();
  });
});
