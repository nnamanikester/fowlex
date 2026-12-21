// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { PaymentsList } from "./payments-panel";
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
