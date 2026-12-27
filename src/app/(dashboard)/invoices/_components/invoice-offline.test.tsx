// @vitest-environment jsdom
import * as React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { InvoiceSheet } from "./invoice-sheet";
import { PaymentFlow } from "./payments-panel";
import { WaitingRecords } from "@/components/offline/waiting-records";
import { invoiceOnPhone } from "@/lib/invoices/on-phone";
import type { InvoiceView } from "@/lib/invoices/service";
import { enqueue, setOutboxOwner } from "@/lib/offline/outbox";
import { WorkspaceProvider } from "@/lib/workspace";
import { keptFor, newPhone } from "@/test/outbox";

/*
 * Invoices with no signal (18.9), on screen: a payment on an invoice made on this phone waits behind
 * it; Paystack's checkout and pay link need a signal and say so; a waiting invoice is listed with its
 * number to come.
 */
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }) }));
HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
  this.open = true;
};
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
  this.open = false;
};

const ADA = { accountId: "acc-ada", businessId: "biz-1", farmId: "farm-1" };
const setOnline = (on: boolean) => Object.defineProperty(navigator, "onLine", { configurable: true, get: () => on });
const tap = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));

beforeEach(() => {
  newPhone({ indexedDB: false });
  setOnline(false);
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => {
      throw new TypeError("Failed to fetch");
    }),
  );
  setOutboxOwner(ADA);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  setOnline(true);
  setOutboxOwner(null);
});

describe("an invoice with no signal", () => {
  it("keeps a cash payment on an invoice made on this phone, behind it", async () => {
    const waiting = invoiceOnPhone({
      id: "a".repeat(24),
      queued: "inv-0001-abcd",
      customerName: "Mama Ngozi",
      totalKobo: 5_000_000,
    });
    // The invoice itself, made on this phone a moment ago.
    enqueue({
      requestId: "inv-0001-abcd",
      url: "/api/invoices",
      body: { id: "a".repeat(24), orderIds: ["o1"] },
      label: "Invoice for Mama Ngozi",
      savedAt: new Date().toISOString(),
    });
    const onSaved = vi.fn();
    render(<PaymentFlow invoice={waiting} today="2026-12-27" onClose={vi.fn()} onSaved={onSaved} />);
    tap(/^Cash/);
    tap(/^Save ₦50,000/);
    await waitFor(() =>
      expect(onSaved).toHaveBeenCalledWith(
        "₦50,000 paid on Invoice (number when it sends): saved on this phone. It sends by itself when you're online.",
      ),
    );
    expect((await keptFor(ADA)).queued).toMatchObject([
      { requestId: "inv-0001-abcd" },
      {
        url: `/api/invoices/${"a".repeat(24)}/payments`,
        body: { amountKobo: 5_000_000, method: "cash" },
        after: [{ requestId: "inv-0001-abcd", field: "invoiceId" }],
      },
    ]);
  });

  it("says Paystack's transfer account and pay link need a signal, and still records a payment", () => {
    const invoice = {
      id: "i1",
      version: 0,
      number: "INV-2026-0006",
      customerName: "The Grill",
      customerEmail: "grill@x.ng",
      state: "sent",
      status: "sent",
      dueDate: "2026-12-30",
      issueDate: "2026-12-20",
      lines: [],
      totalKobo: 1_000_000,
      paidKobo: 0,
      balanceKobo: 1_000_000,
      discountKobo: 0,
      vatKobo: 0,
      subtotalKobo: 1_000_000,
      notes: "",
      sentAt: "2026-12-20T09:00:00Z",
    } as unknown as InvoiceView;
    render(
      <WorkspaceProvider
        me={{ id: "u", name: "Ada", email: "a@f.ng", role: "owner" }}
        batches={[]}
        features={["online_payments"] as never}
      >
        <InvoiceSheet invoice={invoice} canWrite canPay today="2026-12-27" onClose={vi.fn()} onSaved={vi.fn()} />
      </WorkspaceProvider>,
    );
    const transfer = screen.getByRole("button", { name: /Pay by transfer/ });
    expect(transfer.getAttribute("aria-disabled")).toBe("true");
    fireEvent.click(transfer);
    expect(screen.getByRole("tooltip").textContent).toBe(
      "Needs a signal. Real money moves through Paystack, so it happens with a signal.",
    );
    expect(screen.getByRole("button", { name: /Send pay link/ }).getAttribute("aria-disabled")).toBe("true");
    expect(screen.getByRole("button", { name: /Record a payment/ }).getAttribute("aria-disabled")).not.toBe("true");
  });

  it("lists an invoice made on this phone with its number to come", () => {
    enqueue({
      requestId: "inv-0002-abcd",
      url: "/api/invoices",
      body: { id: "b".repeat(24), orderIds: ["o1"] },
      label: "Invoice for Mama Ngozi",
      savedAt: new Date().toISOString(),
    });
    render(
      <WaitingRecords url="/api/invoices" noun="Invoice" behind={() => ["It will be emailed when you're online."]} />,
    );
    expect(screen.getByText("Invoice (number when it sends)")).toBeTruthy();
    expect(screen.getByText("Invoice for Mama Ngozi")).toBeTruthy();
    expect(screen.getByText("It will be emailed when you're online.")).toBeTruthy();
    expect(screen.getAllByText("On this phone")).toHaveLength(2);
  });
});

describe("a contract with no signal", () => {
  it("ends early on the phone, and says it sends when online", async () => {
    const { ContractSheet } = await import("@/app/(dashboard)/contracts/_components/contract-sheet");
    const contract = {
      id: "k1",
      version: 3,
      number: "CON-2026-0002",
      customerId: "c1",
      customerName: "The Grill",
      status: "active",
      terminatedOn: null,
      pendingChange: null,
      pricing: "perKg",
      priceKobo: 320_000,
      minBirds: null,
      minPer: "week",
      deliveryEvery: "week",
      termsDays: 7,
      startDate: "2026-12-01",
      endDate: "2027-11-30",
      reviewOn: null,
      notes: "",
      document: null,
    } as never;
    const onSaved = vi.fn();
    render(
      <WorkspaceProvider me={{ id: "u", name: "Ada", email: "a@f.ng", role: "owner" }} batches={[]}>
        <ContractSheet contract={contract} today="2026-12-27" canWrite canApprove onClose={vi.fn()} onSaved={onSaved} />
      </WorkspaceProvider>,
    );
    tap("End it early");
    tap("End contract");
    await waitFor(() =>
      expect(onSaved).toHaveBeenCalledWith(
        "Ending CON-2026-0002: saved on this phone. It sends by itself when you're online.",
      ),
    );
    expect((await keptFor(ADA)).queued).toMatchObject([{ url: "/api/contracts/k1/end", body: { on: "2026-12-27" } }]);
  });
});
