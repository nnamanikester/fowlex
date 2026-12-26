// @vitest-environment jsdom
import * as React from "react";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { FlowHost } from "./host";
import { CostsTab } from "@/app/(dashboard)/batches/[id]/_components/costs-tab";
import { InvoicesList } from "@/app/(dashboard)/invoices/_components/invoices-list";
import { NeedRow } from "@/app/(dashboard)/today/_components/need-row";
import { CommandPalette } from "@/components/shell/command-palette";
import type { BatchCosts } from "@/lib/batches/costs";
import type { BatchView } from "@/lib/batches/service";
import { DEFAULT_CATEGORIES } from "@/lib/expenses/categories";
import type { InvoiceView } from "@/lib/invoices/service";
import type { Paged } from "@/lib/paging";
import type { OrderView } from "@/lib/sales/service";
import { WorkspaceProvider } from "@/lib/workspace";

const refresh = vi.fn();
const push = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh, push, replace: vi.fn() }),
  usePathname: () => "/customers/c1",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("next-themes", () => ({ useTheme: () => ({ setTheme: vi.fn() }) }));

HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
  this.open = true;
};
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
  this.open = false;
};
Element.prototype.scrollIntoView ??= () => undefined;

const TODAY = "2026-12-26";
const GRILL = { id: "c1", name: "The Grill", email: "grill@x.ng" };
const ORDER = {
  id: "o1",
  number: "SO-2026-0001",
  customerId: "c1",
  status: "delivered",
  deliveryDate: "2026-12-20",
  deliveredOn: "2026-12-21",
  lines: [{ batchId: "b1", birds: 100, weightGrams: 0, priceKobo: 1, pricing: "perBird", weighed: true }],
  eggLines: [],
  chickLines: [],
  totalKobo: 10_000_000,
} as unknown as OrderView;
const INVOICE = {
  id: "i1",
  number: "INV-2026-0006",
  customerName: "The Grill",
  status: "sent",
  issueDate: TODAY,
  dueDate: "2027-01-09",
  totalKobo: 10_000_000,
  balanceKobo: 10_000_000,
} as unknown as InvoiceView;
const FEED = { id: "f".repeat(24), name: "Starter feed", category: "feed", unit: "bag", archived: false };
const BATCH = "b".repeat(24);

let sent: { url: string; method: string; body: Record<string, unknown> }[] = [];
beforeEach(() => {
  sent = [];
  refresh.mockReset();
  push.mockReset();
  window.localStorage.clear();
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const method = init?.method ?? "GET";
      if (url === "/api/flows/invoice") return Response.json({ customers: [GRILL], vatRateBps: null });
      if (url === "/api/flows/expense")
        return Response.json({
          categories: DEFAULT_CATEGORIES,
          suppliers: [],
          items: [FEED],
          batches: [{ id: BATCH, code: "B-2026-07" }],
          allBatches: [{ id: BATCH, code: "B-2026-07" }],
          hatchery: false,
          canWrite: true,
          canPay: false,
          canApprove: false,
        });
      if (url.startsWith("/api/sales")) return Response.json({ rows: [ORDER], total: 1, page: 1, size: 200 });
      if (method === "GET") return Response.json({});
      const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
      sent.push({ url, method, body });
      if (url.endsWith("/send")) return Response.json({ ...INVOICE, sentTo: "grill@x.ng" });
      if (url === "/api/invoices") return Response.json({ ...INVOICE, status: "draft" }, { status: 201 });
      return Response.json({ id: "e".repeat(24), number: "EXP-2026-0009", ...body }, { status: 201 });
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const tap = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
const ALL = ["invoice.write", "expense.write", "contract.write", "customer.write"];
const shell = (node: React.ReactNode, allowed = ALL) => (
  <WorkspaceProvider
    me={{ id: "u", name: "Ada", email: "ada@farm.ng", role: "owner" }}
    batches={[{ id: BATCH, code: "B-2026-07", house: "House 1" } as never]}
  >
    <FlowHost allowed={allowed} termsDays={14}>
      {node}
    </FlowHost>
  </WorkspaceProvider>
);

const page = (rows: InvoiceView[]): Paged<InvoiceView> => ({ rows, total: rows.length, page: 1, size: 10 });
const theirInvoices = (rows: InvoiceView[]) => (
  <InvoicesList
    invoices={page(rows)}
    anyInvoices={rows.length > 0}
    owedKobo={0}
    customers={[GRILL]}
    customerId="c1"
    vatRateBps={null}
    today={TODAY}
    canWrite
    showCustomer={false}
  />
);

describe("a customer's page", () => {
  it("writes an invoice with the customer chosen, and comes back to their page with it listed", async () => {
    const view = render(shell(theirInvoices([])));
    tap(/Write an invoice/);
    // The customer is known: straight to their orders.
    expect(await screen.findByRole("heading", { name: "Bill The Grill for these?" })).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "Who are you billing?" })).toBeNull();
    // Their delivered orders load, every one ticked.
    fireEvent.click(await screen.findByRole("button", { name: /Send the invoice/ }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(sent.map((s) => s.url)).toEqual(["/api/invoices", "/api/invoices/i1/send"]);
    // Back on their page, fetched again: the new invoice is listed.
    expect(refresh).toHaveBeenCalled();
    expect(push).not.toHaveBeenCalled();
    view.rerender(shell(theirInvoices([INVOICE])));
    expect(screen.getByText("INV-2026-0006")).toBeTruthy();
  });

  it("writes it on its own outside the shell's flow host", async () => {
    render(
      <WorkspaceProvider me={{ id: "u", name: "Ada", email: "ada@farm.ng", role: "owner" }} batches={[]}>
        {theirInvoices([])}
      </WorkspaceProvider>,
    );
    tap(/Write an invoice/);
    expect(await screen.findByRole("heading", { name: "Bill The Grill for these?" })).toBeTruthy();
  });
});

describe("the command menu", () => {
  it("records an expense over the page it was opened on, and comes back to it", async () => {
    const onClose = vi.fn();
    const view = render(shell(<CommandPalette open onClose={onClose} />));
    fireEvent.click(within(screen.getByRole("dialog")).getByText("Record an expense"));
    expect(onClose).toHaveBeenCalled();
    view.rerender(shell(<CommandPalette open={false} onClose={onClose} />));
    expect(await screen.findByRole("heading", { name: "What was it for?" })).toBeTruthy();
    tap(/^A running cost/);
    tap(/^Transport/);
    fireEvent.change(screen.getByLabelText("Amount"), { target: { value: "1500" } });
    tap(/^Next/);
    tap(/^Paid in cash/);
    tap(/^Next/);
    // The batch in view is the expense's batch to start with (More detail opens to show it).
    expect(screen.getByRole("button", { name: "B-2026-07" }).getAttribute("aria-pressed")).toBe("true");
    tap(/^Save/);
    await waitFor(() => expect(screen.queryByRole("heading", { name: /Spend money|Is this right/ })).toBeNull());
    expect(sent[0]).toMatchObject({ url: "/api/expenses", body: { category: "transport", batchId: BATCH } });
    // Never sent anywhere else: the page it was opened on, fetched again.
    expect(push).not.toHaveBeenCalled();
    expect(refresh).toHaveBeenCalled();
  });

  it("offers only the flows the role may start", () => {
    render(shell(<CommandPalette open onClose={vi.fn()} />, ["expense.write"]));
    const menu = within(screen.getByRole("dialog"));
    expect(menu.getByText("Record an expense")).toBeTruthy();
    expect(menu.queryByText("Write an invoice")).toBeNull();
    expect(menu.queryByText("Write a contract")).toBeNull();
  });
});

describe("a batch's page", () => {
  it("records an expense for the batch from its costs", async () => {
    render(
      shell(
        <CostsTab
          batch={
            {
              id: BATCH,
              code: "B-2026-07",
              phase: "growing",
              type: "broiler",
              placed: 1000,
              liveBirds: 990,
              totals: { deaths: 10, feedKg: 0, eggs: 0, sold: 0 },
            } as unknown as BatchView
          }
          costs={{ totalKobo: 0, expenses: [], stock: [], byKind: [] } as unknown as BatchCosts}
          categories={DEFAULT_CATEGORIES}
          canSpend
        />,
      ),
    );
    tap(/Record an expense/);
    expect(await screen.findByRole("heading", { name: "What was it for?" })).toBeTruthy();
  });
});

describe("Today's Needs you", () => {
  it("buys what's running low right here, the item chosen", async () => {
    render(
      shell(
        <NeedRow
          need={{
            key: "stock",
            text: "Starter feed running low",
            href: "/inventory",
            open: { kind: "expense", prefill: { defaults: { kind: "stock", itemId: FEED.id } } },
          }}
        />,
      ),
    );
    tap(/Starter feed running low/);
    expect(await screen.findByRole("heading", { name: "How many bags?" })).toBeTruthy();
  });

  it("is a link where the flow isn't offered", () => {
    render(
      shell(
        <NeedRow
          need={{
            key: "stock",
            text: "Starter feed running low",
            href: "/inventory",
            open: { kind: "expense", prefill: {} },
          }}
        />,
        [],
      ),
    );
    expect(screen.getByRole("link", { name: /Starter feed running low/ }).getAttribute("href")).toBe("/inventory");
  });
});
