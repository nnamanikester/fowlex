// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { OrderTable } from "./sales-board";
import { ExpenseTable, type SpendProps } from "../../expenses/_components/expenses-board";
import { InvoiceTable } from "../../invoices/_components/invoices-board";
import type { ExpenseView } from "@/lib/expenses/service";
import type { InvoiceView } from "@/lib/invoices/service";
import type { OrderView } from "@/lib/sales/service";
import { WorkspaceProvider } from "@/lib/workspace";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/sales",
  useSearchParams: () => new URLSearchParams(),
}));

const FARMS = [
  { id: "f1", name: "North site", state: "Ogun" },
  { id: "f2", name: "South site", state: "Oyo" },
];

const inWorkspace = (ui: React.ReactNode, farms = FARMS) =>
  render(
    <WorkspaceProvider
      me={{ id: "u1", name: "Ada", email: "ada@farm.ng", role: "owner" }}
      farms={farms}
      farmId="f1"
      allFarms
      canSeeAll
      batches={[]}
    >
      {ui}
    </WorkspaceProvider>,
  );

afterEach(cleanup);

/** The rows the table shows (its body), as text. */
const rows = () => [...screen.getByRole("table").querySelectorAll("tbody tr")].map((r) => r.textContent ?? "");

const order = (number: string, customerName: string, farmIds: string[]) =>
  ({
    id: number,
    number,
    customerName,
    farmIds,
    status: "delivered",
    deliveryDate: "2026-12-01",
    deliveredOn: "2026-12-01",
    lines: [],
    eggLines: [],
    chickLines: [],
    batchCodes: {},
    deliveryKobo: 0,
    totalKobo: 100_000,
    contract: null,
    source: "farm",
  }) as unknown as OrderView;

const ORDERS = [order("SO-1", "Mama Chi", ["f1", "f2"]), order("SO-2", "Bisi", ["f2"]), order("SO-3", "Eggs only", [])];

describe("sales orders, with two farms", () => {
  it("say whose birds each sells, and show one farm's", async () => {
    inWorkspace(<OrderTable orders={ORDERS} walkIn={new Set()} onOpen={vi.fn()} empty={null} />);
    expect(within(screen.getByRole("table")).getByRole("columnheader", { name: /Farm/ })).toBeTruthy();
    const all = rows();
    expect(all.find((r) => r.includes("Mama Chi"))).toContain("North site, South site");
    expect(all.find((r) => r.includes("Eggs only"))).toContain("–");

    fireEvent.click(screen.getByRole("button", { name: "Farm: All farms" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: /North site/ }));
    expect(rows().map((r) => r.includes("Mama Chi"))).toEqual([true]);
  });

  it("have no farm column or filter with one farm", () => {
    inWorkspace(<OrderTable orders={ORDERS} walkIn={new Set()} onOpen={vi.fn()} empty={null} />, FARMS.slice(0, 1));
    expect(within(screen.getByRole("table")).queryByRole("columnheader", { name: /Farm/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /^Farm:/ })).toBeNull();
  });
});

const invoice = (number: string, customerName: string, farmIds: string[]) =>
  ({
    id: number,
    number,
    customerName,
    farmIds,
    issueDate: "2026-12-01",
    dueDate: "2026-12-15",
    totalKobo: 100_000,
    paidKobo: 0,
    balanceKobo: 100_000,
    state: "sent",
    status: "sent",
  }) as unknown as InvoiceView;

describe("invoices, with two farms", () => {
  it("say whose birds each bills, and show one farm's", async () => {
    inWorkspace(
      <InvoiceTable
        invoices={[invoice("INV-1", "Mama Chi", ["f1"]), invoice("INV-2", "Bisi", ["f2"])]}
        today="2026-12-02"
        onOpen={vi.fn()}
        empty={null}
      />,
    );
    expect(rows().find((r) => r.includes("Bisi"))).toContain("South site");
    fireEvent.click(screen.getByRole("button", { name: "Farm: All farms" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: /South site/ }));
    expect(rows().map((r) => r.includes("Bisi"))).toEqual([true]);
  });
});

const expense = (number: string, description: string, farmId: string | null) =>
  ({
    id: number,
    number,
    description,
    farmId,
    date: "2026-12-01",
    category: "feed",
    payeeName: "",
    supplierId: null,
    batchId: null,
    lines: [],
    amountKobo: 50_000,
    method: "cash",
    paymentStatus: "paid",
    approval: "approved",
    paidOn: "2026-12-01",
    notes: "",
    receipt: null,
  }) as unknown as ExpenseView;

const SPEND = {
  categories: [{ key: "feed", name: "Feed" }],
  suppliers: [],
  items: [],
  batches: [],
  today: "2026-12-02",
  canWrite: false,
  canPay: false,
} as unknown as SpendProps;
const EXPENSES = [
  expense("EX-1", "North feed", "f1"),
  expense("EX-2", "South feed", "f2"),
  expense("EX-3", "Office rent", null),
];

describe("expenses, with two farms", () => {
  it("show one farm's costs, or those the whole business shares", async () => {
    inWorkspace(<ExpenseTable expenses={EXPENSES} props={SPEND} onOpen={vi.fn()} onSpend={vi.fn()} />);
    expect(rows()).toHaveLength(3);
    fireEvent.click(screen.getByRole("button", { name: "Farm: All farms" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: /South site/ }));
    expect(rows().map((r) => r.includes("South feed"))).toEqual([true]);

    fireEvent.click(screen.getByRole("button", { name: "Farm: South site" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: /Whole business/ }));
    expect(rows().map((r) => r.includes("Office rent"))).toEqual([true]);
  });

  it("have no farm filter with one farm", () => {
    inWorkspace(
      <ExpenseTable expenses={EXPENSES} props={SPEND} onOpen={vi.fn()} onSpend={vi.fn()} />,
      FARMS.slice(0, 1),
    );
    expect(screen.queryByRole("button", { name: /^Farm:/ })).toBeNull();
  });
});
