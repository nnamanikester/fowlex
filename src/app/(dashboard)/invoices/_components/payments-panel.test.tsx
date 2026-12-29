// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { PaymentFlow, PaymentsList } from "./payments-panel";
import type { InvoiceView } from "@/lib/invoices/service";
import type { PaymentView } from "@/lib/payments/service";

HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
  this.open = true;
};
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
  this.open = false;
};

const INVOICE = { id: "i1", number: "INV-2026-0001", paidKobo: 6_000_000 } as InvoiceView;
const payment = (n: number) =>
  ({
    id: `p${n}`,
    invoiceId: "i1",
    invoiceNumber: "INV-2026-0001",
    customerId: "c1",
    amountKobo: n * 100_000,
    method: "cash",
    reference: "",
    date: "2026-12-01",
    notes: "",
  }) as PaymentView;

/** A server with 60 payments on the invoice, answering a page of 50 at a time. */
function server() {
  const asked: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      asked.push(url);
      const page = Number(new URL(url, "http://x").searchParams.get("page"));
      const all = Array.from({ length: 60 }, (_, i) => payment(i + 1));
      const rows = all.slice((page - 1) * 50, page * 50);
      return new Response(JSON.stringify({ rows, total: 60, page, size: 50 }), { status: 200 });
    }),
  );
  return asked;
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("an invoice's payments", () => {
  it("lists a page of them and moves between pages", async () => {
    const asked = server();
    render(<PaymentsList invoice={INVOICE} canPay={false} onChanged={vi.fn()} />);
    expect(await screen.findByText("₦1,000.00")).toBeTruthy();
    expect(asked).toEqual(["/api/invoices/i1/payments?page=1&size=50"]);
    expect(screen.getByText("1–50")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Next/ }));
    expect(await screen.findByText("₦51,000.00")).toBeTruthy();
    expect(asked.at(-1)).toBe("/api/invoices/i1/payments?page=2&size=50");
    expect(screen.queryByText("₦1,000.00")).toBeNull();
  });

  it("says when they can't be loaded, and tries again", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(JSON.stringify({ error: { code: "x", message: "Payments didn't load." } }), { status: 500 }),
      ),
    );
    render(<PaymentsList invoice={INVOICE} canPay={false} onChanged={vi.fn()} />);
    expect((await screen.findByRole("alert")).textContent).toContain("Payments didn't load.");
    expect(screen.queryByRole("navigation", { name: "Pages" })).toBeNull();
  });
});

describe("recording a payment, one question at a time", () => {
  const OWING = { id: "i2", number: "INV-2026-0012", balanceKobo: 3_400_000 } as InvoiceView;
  let sent: Record<string, unknown>[] = [];
  function payServer() {
    sent = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init?: RequestInit) => {
        const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
        sent.push(body);
        return new Response(JSON.stringify({ id: "p1", ...body }), { status: 201 });
      }),
    );
  }
  const tap = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));

  it("records the full balance in two taps: how it came, then Save; never Paystack", async () => {
    payServer();
    window.localStorage.clear();
    const onSaved = vi.fn();
    render(<PaymentFlow invoice={OWING} today="2026-12-07" onClose={vi.fn()} onSaved={onSaved} />);
    expect(screen.getByRole("heading", { name: "How did the ₦34,000 come?" })).toBeTruthy();
    // Paystack payments land by themselves: never offered here.
    expect(screen.queryByRole("button", { name: /Paystack/ })).toBeNull();
    tap(/^Bank transfer/);
    expect(screen.getByText("INV-2026-0012: ₦34,000 paid by transfer today. It's paid in full.")).toBeTruthy();
    tap(/^Save ₦34,000/);
    await vi.waitFor(() => expect(onSaved).toHaveBeenCalledWith("₦34,000 recorded: INV-2026-0012 is paid in full."));
    // What the old form sent for the same payment.
    expect(sent).toEqual([
      {
        amountKobo: 3_400_000,
        method: "bank-transfer",
        date: "2026-12-07",
        reference: "",
        requestId: expect.any(String),
      },
    ]);
    // Next time a transfer is the usual way.
    cleanup();
    render(<PaymentFlow invoice={OWING} today="2026-12-07" onClose={vi.fn()} onSaved={vi.fn()} />);
    expect(screen.getByRole("button", { name: /^Bank transfer/ }).textContent).toContain("Usually this");
  });

  it("records part of it, with the day and the reference under More detail", async () => {
    payServer();
    const onSaved = vi.fn();
    render(<PaymentFlow invoice={OWING} today="2026-12-07" onClose={vi.fn()} onSaved={onSaved} />);
    tap("They paid only part of it");
    expect(screen.getByRole("heading", { name: "How did they pay?" })).toBeTruthy();
    tap(/^Cash/);
    expect(screen.getByRole("heading", { name: "How much did they pay?" })).toBeTruthy();
    tap(/^Next/);
    expect(screen.getByRole("alert").textContent).toBe("Type how much they paid.");
    fireEvent.change(screen.getByLabelText("Amount paid"), { target: { value: "40000" } });
    tap(/^Next/);
    expect(screen.getByRole("alert").textContent).toBe("Only ₦34,000 is left to pay.");
    fireEvent.change(screen.getByLabelText("Amount paid"), { target: { value: "10000" } });
    tap(/^Next/);
    tap(/More detail/);
    fireEvent.change(screen.getByLabelText("Paid on"), { target: { value: "2026-12-05" } });
    fireEvent.change(screen.getByLabelText(/^Reference/), { target: { value: "R-77" } });
    expect(screen.getByText("INV-2026-0012: ₦10,000 paid in cash on 5 Dec. ₦24,000 will be left to pay.")).toBeTruthy();
    tap(/^Save ₦10,000/);
    await vi.waitFor(() => expect(onSaved).toHaveBeenCalledWith("₦10,000 recorded: ₦24,000 left on INV-2026-0012."));
    expect(sent[0]).toEqual({
      amountKobo: 1_000_000,
      method: "cash",
      date: "2026-12-05",
      reference: "R-77",
      requestId: expect.any(String),
    });
  });
});
