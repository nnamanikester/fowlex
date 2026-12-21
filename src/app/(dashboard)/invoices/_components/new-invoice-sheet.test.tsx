// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { NewInvoiceSheet } from "./new-invoice-sheet";
import type { OrderView } from "@/lib/sales/service";

HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
  this.open = true;
};
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
  this.open = false;
};

const order = (id: string, number: string, totalKobo: number) =>
  ({
    id,
    number,
    status: "delivered",
    locked: false,
    deliveryDate: "2026-12-01",
    deliveredOn: "2026-12-01",
    lines: [{ batchId: "b1", birds: 100, weightGrams: 0, priceKobo: 1, pricing: "perBird", weighed: true }],
    totalKobo,
  }) as unknown as OrderView;

const CUSTOMERS = [
  { id: "c1", name: "The Grill", email: "grill@x.ng" },
  { id: "c2", name: "Mama Chi", email: "" },
];

/** A server answering a page of billable orders, and saving the invoice. */
function server(rows: OrderView[]) {
  const sent: { url: string; method: string; body: unknown }[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const body = init?.body ? JSON.parse(String(init.body)) : undefined;
      sent.push({ url, method: init?.method ?? "GET", body });
      const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status });
      if (url.startsWith("/api/sales")) return json({ rows, total: rows.length, page: 1, size: 200 });
      if (url.startsWith("/api/help")) return json({});
      return json({ id: "i1", number: "INV-2026-0001" }, 201);
    }),
  );
  return sent;
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("NewInvoiceSheet", () => {
  it("asks the server only for the customer's orders a new invoice can bill, and bills those ticked", async () => {
    const sent = server([order("o1", "SO-1", 100_000), order("o2", "SO-2", 50_000)]);
    const onSaved = vi.fn();
    render(
      <NewInvoiceSheet
        customers={CUSTOMERS}
        customerId="c1"
        vatRateBps={null}
        today="2026-12-02"
        onClose={vi.fn()}
        onSaved={onSaved}
      />,
    );
    expect(await screen.findByText("SO-1")).toBeTruthy();
    expect(sent.find((r) => r.url.startsWith("/api/sales"))).toMatchObject({
      url: "/api/sales?customerId=c1&billable=1&size=200",
      method: "GET",
    });
    expect(screen.getByText("Total").nextSibling?.textContent).toBe("₦1,500.00");

    fireEvent.click(screen.getAllByRole("checkbox")[1]);
    fireEvent.click(screen.getByRole("button", { name: "Save as draft" }));
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(sent.at(-1)).toMatchObject({ url: "/api/invoices", method: "POST", body: { orderIds: ["o1"] } });
  });

  it("says when there's nothing to bill", async () => {
    server([]);
    render(
      <NewInvoiceSheet
        customers={CUSTOMERS}
        customerId="c2"
        vatRateBps={null}
        today="2026-12-02"
        onClose={vi.fn()}
        onSaved={vi.fn()}
      />,
    );
    expect(await screen.findByText(/Nothing to bill/)).toBeTruthy();
  });
});
