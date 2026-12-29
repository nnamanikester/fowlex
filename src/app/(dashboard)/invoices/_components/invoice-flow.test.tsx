// @vitest-environment jsdom
import * as React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { InvoiceFlow, orderWords } from "./invoice-flow";
import type { OrderView } from "@/lib/sales/service";

HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
  this.open = true;
};
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
  this.open = false;
};

const TODAY = "2026-12-24";
const order = (id: string, number: string, customerId: string, totalKobo: number, birds = 100) =>
  ({
    id,
    number,
    customerId,
    status: "delivered",
    locked: false,
    deliveryDate: "2026-12-20",
    deliveredOn: "2026-12-21",
    lines: [{ batchId: "b1", birds, weightGrams: 0, priceKobo: 1, pricing: "perBird", weighed: true }],
    eggLines: [],
    chickLines: [],
    totalKobo,
  }) as unknown as OrderView;

const CUSTOMERS = [
  { id: "c1", name: "The Grill", email: "grill@x.ng" },
  { id: "c2", name: "Mama Chi", email: "" },
  { id: "c3", name: "Suya Spot", email: "suya@x.ng" },
];
const ORDERS = [
  order("o1", "SO-2026-0001", "c1", 10_000_000),
  order("o2", "SO-2026-0002", "c1", 5_000_000, 50),
  order("o3", "SO-2026-0003", "c2", 2_000_000, 20),
];

let rows: OrderView[] = [];
let total: number | null = null;
let sendFails = false;
let sent: { url: string; method: string; body?: Record<string, unknown> }[] = [];
beforeEach(() => {
  rows = ORDERS;
  total = null;
  sendFails = false;
  sent = [];
  window.localStorage.clear();
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : undefined;
      sent.push({ url, method: init?.method ?? "GET", body });
      if (url.startsWith("/api/help")) return Response.json({});
      if (url.startsWith("/api/sales")) {
        const who = new URL(url, "http://x").searchParams.get("customerId");
        const page = rows.filter((o) => !who || o.customerId === who);
        return Response.json({ rows: page, total: total ?? page.length, page: 1, size: 200 });
      }
      if (url.endsWith("/send")) {
        if (sendFails)
          return Response.json({ error: { code: "email", message: "The email didn't go." } }, { status: 502 });
        return Response.json({ id: "i1", number: "INV-2026-0006", sentTo: "grill@x.ng" });
      }
      return Response.json({ id: "i1", number: "INV-2026-0006", customerName: "The Grill" }, { status: 201 });
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const tap = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
function show(over: Partial<React.ComponentProps<typeof InvoiceFlow>> = {}) {
  const calls = { onSaved: vi.fn(), onClose: vi.fn() };
  render(<InvoiceFlow customers={CUSTOMERS} vatRateBps={null} today={TODAY} {...calls} {...over} />);
  return calls;
}
const pick = async (name: string) =>
  fireEvent.click(await screen.findByRole("button", { name: new RegExp(`^${name}`) }));
const asked = () => sent.filter((r) => r.url.startsWith("/api/sales")).map((r) => r.url);
const posts = () => sent.filter((r) => r.method === "POST");

describe("billing a customer, one question at a time", () => {
  it("bills all of a customer's unbilled orders and sends it in two taps", async () => {
    const { onSaved } = show();
    expect(screen.getByRole("heading", { name: "Who are you billing?" })).toBeTruthy();
    // Only customers with something to bill, and what's waiting.
    expect((await screen.findByRole("button", { name: /^The Grill/ })).textContent).toBe(
      "The Grill2 orders to bill · ₦150,000",
    );
    expect(screen.getByRole("button", { name: /^Mama Chi/ }).textContent).toBe("Mama Chi1 order to bill · ₦20,000");
    expect(screen.queryByRole("button", { name: /Suya Spot/ })).toBeNull();
    expect(asked()).toEqual(["/api/sales?billable=1&size=200"]);

    await pick("The Grill");
    expect(screen.getByRole("heading", { name: "Bill The Grill for these?" })).toBeTruthy();
    expect(screen.getByText("Step 2 of 2")).toBeTruthy();
    expect(screen.getByRole("button", { name: "SO-2026-0001, ₦100,000" }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByText("100 birds · delivered 21 Dec · SO‑2026‑0001")).toBeTruthy();
    expect(screen.getByText("Bill The Grill ₦150,000 for 2 orders, and email it to grill@x.ng.")).toBeTruthy();
    tap("Send the invoice");

    await waitFor(() => expect(onSaved).toHaveBeenCalledWith("INV-2026-0006 sent to grill@x.ng.", expect.anything()));
    expect(posts()).toEqual([
      {
        url: "/api/invoices",
        method: "POST",
        body: {
          id: expect.stringMatching(/^[0-9a-f]{24}$/),
          orderIds: ["o1", "o2"],
          discountKobo: 0,
          issueDate: TODAY,
          notes: "",
          requestId: expect.any(String),
        },
      },
      { url: "/api/invoices/i1/send", method: "POST", body: { requestId: expect.any(String) } },
    ]);
    // The customer billed is the usual next time.
    cleanup();
    show();
    expect((await screen.findByRole("button", { name: /^The Grill/ })).textContent).toContain("Usually this");
  });

  it("leaves an unticked order for later, and puts a discount, the date and a note in More detail", async () => {
    show({ vatRateBps: 750 });
    await pick("The Grill");
    tap("SO-2026-0002, ₦50,000");
    tap(/More detail/);
    fireEvent.change(screen.getByLabelText("Discount"), { target: { value: "10000" } });
    fireEvent.change(screen.getByLabelText("Invoice date"), { target: { value: "2026-12-22" } });
    fireEvent.change(screen.getByLabelText(/^Note on the invoice/), { target: { value: "Thank you" } });
    expect(
      screen.getByText(
        "Bill The Grill ₦96,750 for 1 order, less a ₦10,000 discount, with VAT, dated 22 Dec, and email it to grill@x.ng.",
      ),
    ).toBeTruthy();
    expect(screen.getByText("VAT 7.5%").nextSibling?.textContent).toBe("₦6,750");
    tap("Save it to check first, without sending");
    await waitFor(() => expect(posts()).toHaveLength(1));
    expect(posts()[0].body).toEqual({
      id: expect.stringMatching(/^[0-9a-f]{24}$/),
      requestId: expect.any(String),
      orderIds: ["o1"],
      discountKobo: 1_000_000,
      issueDate: "2026-12-22",
      notes: "Thank you",
    });
  });

  it("won't bill nothing, or a discount bigger than the bill", async () => {
    show();
    await pick("The Grill");
    tap(/More detail/);
    fireEvent.change(screen.getByLabelText("Discount"), { target: { value: "200000" } });
    tap("Send the invoice");
    expect(screen.getByRole("alert").textContent).toBe("The discount is more than the invoice.");
    fireEvent.change(screen.getByLabelText("Discount"), { target: { value: "" } });
    tap("SO-2026-0001, ₦100,000");
    tap("SO-2026-0002, ₦50,000");
    tap("Send the invoice");
    expect(screen.getByRole("alert").textContent).toBe("Tick at least one order.");
    expect(posts()).toEqual([]);
  });

  it("saves it to send later for a customer with no email", async () => {
    const { onSaved } = show();
    await pick("Mama Chi");
    expect(screen.getByText("Bill Mama Chi ₦20,000 for 1 order.")).toBeTruthy();
    expect(screen.getByText(/Mama Chi has no email yet/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Send the invoice" })).toBeNull();
    tap("Save the invoice");
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(posts().map((p) => p.url)).toEqual(["/api/invoices"]);
  });

  it("keeps it as a draft when the email can't go", async () => {
    sendFails = true;
    const { onSaved } = show();
    await pick("The Grill");
    tap("Send the invoice");
    await waitFor(() =>
      expect(onSaved).toHaveBeenCalledWith(
        "INV-2026-0006 is saved, but it couldn't be sent: The email didn't go.",
        expect.anything(),
      ),
    );
  });

  it("from a customer's page asks only which orders, ticking the ones it was given", async () => {
    show({ customerId: "c1", orderIds: ["o2"] });
    expect(await screen.findByRole("heading", { name: "Bill The Grill for these?" })).toBeTruthy();
    expect(screen.getByText("Step 1 of 1")).toBeTruthy();
    expect(asked()).toEqual(["/api/sales?billable=1&size=200&customerId=c1"]);
    expect(await screen.findByText("Bill The Grill ₦50,000 for 1 order, and email it to grill@x.ng.")).toBeTruthy();
  });

  it("says when there's nothing to bill", async () => {
    rows = [];
    show();
    expect(await screen.findByText(/Nothing to bill yet/)).toBeTruthy();
    cleanup();
    show({ customerId: "c3" });
    expect(await screen.findByText(/Nothing to bill yet/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Send the invoice" })).toBeNull();
  });

  it("with more waiting than a page holds, offers everyone and asks for the customer's own", async () => {
    total = 999;
    show();
    // Suya Spot may have orders past the page: offered too.
    await pick("Suya Spot");
    await waitFor(() => expect(sent.some((r) => r.url.endsWith("&customerId=c3"))).toBe(true));
    expect(await screen.findByText(/Nothing to bill yet/)).toBeTruthy();
  });

  it("says what an order holds", () => {
    expect(
      orderWords({
        lines: [{ birds: 40 }, { birds: 2 }],
        eggLines: [{ trays: 1 }],
        chickLines: [{ chicks: 50 }],
      } as unknown as OrderView),
    ).toBe("42 birds, 1 tray of eggs and 50 day-old chicks");
    expect(orderWords({ lines: [{ birds: 1 }], eggLines: [{ trays: 2 }] } as unknown as OrderView)).toBe(
      "1 bird and 2 trays of eggs",
    );
  });
});

describe("billing a customer with no signal", () => {
  const setOnline = (on: boolean) => Object.defineProperty(navigator, "onLine", { configurable: true, get: () => on });
  afterEach(() => setOnline(true));

  it("bills from what this phone last saw, keeps the invoice and its email on the phone, and says the number comes when it sends", async () => {
    const { keptFor, newPhone } = await import("@/test/outbox");
    const { setOutboxOwner } = await import("@/lib/offline/outbox");
    newPhone({ indexedDB: false });
    const ADA = { accountId: "acc-ada", businessId: "biz-1", farmId: "farm-1" };
    setOutboxOwner(ADA);
    // Seen once with a signal: the orders to bill are kept on the phone.
    show();
    await screen.findByRole("button", { name: /^The Grill/ });
    cleanup();
    setOnline(false);
    const { onSaved } = show();
    await pick("The Grill");
    tap("Send the invoice");
    await waitFor(() =>
      expect(onSaved).toHaveBeenCalledWith(
        "Invoice for The Grill saved on this phone. It gets its number when it sends, and will be emailed to The Grill when you're online.",
        expect.objectContaining({ number: "Invoice (number when it sends)", customerName: "The Grill" }),
      ),
    );
    const [made, email] = (await keptFor(ADA)).queued;
    expect(made).toMatchObject({ url: "/api/invoices", body: { orderIds: ["o1", "o2"] } });
    expect(email).toMatchObject({
      url: `/api/invoices/${made.body.id as string}/send`,
      after: [{ requestId: made.requestId, field: "invoiceId" }],
    });
    setOutboxOwner(null);
  });
});
